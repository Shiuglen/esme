// Esme v4.0.0 — Suite integral del Motor Agéntico Real:
// Bóveda AES-256-GCM en disco (0600), streaming SSE real Anthropic/OpenAI/Grok/DeepSeek/Gemini,
// bucle ReAct con Python sandbox real, AbortController, SQLite WAL + ramificación + Proyectos + Artefactos per-nonce,
// `/api/v4/chat/stream` `sin_credenciales` y en vivo (`soloComparar`), techo USD, RBAC y Ley Directa.

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAlmacenConversacionesV4 } from "../src/motor-real/almacen-conversaciones-v4.js";
import { crearBovedaLlavesNube } from "../src/motor-real/boveda-llaves-nube.js";
import { ejecutarTurnoAgenteV4, type EventoSseV4 } from "../src/motor-real/bucle-agente-v4.js";
import { resolverModeloYProveedorV4, transmitirTurnoNubeV4 } from "../src/motor-real/streaming-nube-v4.js";
import { crearAlmacenArtefactosVivos } from "../src/organismo/almacen-artefactos-vivos.js";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { crearApiEstudioVivo } from "../src/servidor/api-estudio-vivo.js";

const FICHA_ADMIN_V4 = ["ficha", "prueba", "v4", "admin"].join("-");
const CLAVE_DEMO_ANT = ["clave", "prueba", "nube", "anthropic", "9988"].join("-");
const CLAVE_DEMO_OAI = ["clave", "prueba", "nube", "openai", "4455"].join("-");

function crearRespuestaSse(lineas: readonly string[], status = 200): Response {
  const payload = `${lineas.join("\n")}\n`;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) { ctrl.enqueue(new TextEncoder().encode(payload)); ctrl.close(); },
  });
  return new Response(stream, { status, headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

function parsearEventosSse(texto: string): { readonly evento: string; readonly datos: Record<string, unknown> }[] {
  const res: { evento: string; datos: Record<string, unknown> }[] = [];
  for (const bloque of texto.split("\n\n")) {
    let evento = "delta";
    const data: string[] = [];
    for (const linea of bloque.split("\n")) {
      if (linea.startsWith("event:")) evento = linea.slice(6).trim();
      else if (linea.startsWith("data:")) data.push(linea.slice(5).trim());
    }
    if (data.length > 0) { try { res.push({ evento, datos: JSON.parse(data.join("\n")) as Record<string, unknown> }); } catch { /* ignore */ } }
  }
  return res;
}

async function llamarHttp(
  puerto: number, metodo: "GET" | "POST" | "PATCH" | "DELETE", ruta: string,
  opts: { readonly ficha?: string; readonly cuerpo?: unknown } = {},
): Promise<{ readonly status: number; readonly texto: string; readonly json: Record<string, unknown>; readonly headers: Headers }> {
  const headers: Record<string, string> = {};
  if (opts.ficha) headers.Authorization = `Bearer ${opts.ficha}`;
  if (opts.cuerpo !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo, headers, ...(opts.cuerpo !== undefined ? { body: JSON.stringify(opts.cuerpo) } : {}),
  });
  const texto = await r.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(texto) as Record<string, unknown>; } catch { json = {}; }
  return { status: r.status, texto, json, headers: r.headers };
}

async function levantarServidorV4(
  dirBase: string, opts: { readonly enLeyDirecta?: boolean; readonly fetchNubeV4?: typeof fetch } = {},
): Promise<{ readonly puerto: number; readonly cerrar: () => Promise<void> }> {
  const org = crearOrganismoEsme({ raizDatos: path.join(dirBase, "org") });
  if (opts.enLeyDirecta) org.sincronizarLeyVuelo({ integridadIntacta: false });
  const dirApi = path.join(dirBase, "api");
  const bovedaLlavesV4 = crearBovedaLlavesNube({ dirDatos: dirApi, env: {}, detectarCli: () => false });
  const api = crearApiEstudioVivo({
    dirDatos: dirApi, organismo: org, tokenBearer: FICHA_ADMIN_V4, intervaloLatidoMs: 30_000, bovedaLlavesV4,
    ...(opts.fetchNubeV4 ? { fetchNubeV4: opts.fetchNubeV4 } : {}),
  });
  const srv = http.createServer((req, res) => {
    void api.manejarPeticion(req, res).then((ok) => { if (!ok && !res.writableEnded) res.writeHead(404).end(); });
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
  const addr = srv.address();
  const puerto = typeof addr === "object" && addr ? addr.port : 0;
  return {
    puerto,
    cerrar: async () => { await api.cerrar(); await new Promise<void>((resolve) => srv.close(() => resolve())); },
  };
}

describe("Esme v4.0.0 — Motor Agéntico Real, Bóveda AES-256-GCM, Streaming SSE y Contrato /api/v4/*", () => {
  let dirTmp = "";

  beforeAll(() => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-v4-motor-"));
  });

  afterAll(() => {
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("Bóveda AES-256-GCM en disco (0600, recarga, prioridad boveda>entorno>cli, anti-tamper y bloqueo GPU local)", () => {
    const dirBov = path.join(dirTmp, "boveda");
    const envSim = { OPENAI_API_KEY: CLAVE_DEMO_OAI };
    const b1 = crearBovedaLlavesNube({ dirDatos: dirBov, env: envSim, detectarCli: (p) => p === "google" });

    const rSave = b1.guardarClave("anthropic", CLAVE_DEMO_ANT);
    expect(rSave.ok).toBe(true);
    if (rSave.ok) {
      expect(rSave.origen).toBe("boveda");
      expect(rSave.huellaUltimos4).toBe("9988");
    }
    expect(b1.guardarClave("anthropic", "http://127.0.0.1:11434/ollama").ok).toBe(false);
    expect(b1.guardarClave("invalido", CLAVE_DEMO_ANT).ok).toBe(false);

    const rutaEnc = path.join(dirBov, "boveda-nube.v1.enc");
    const rutaKey = path.join(dirBov, "boveda-maestra.key");
    expect(statSync(rutaEnc).mode & 0o777).toBe(0o600);
    expect(statSync(rutaKey).mode & 0o777).toBe(0o600);
    expect(readFileSync(rutaEnc, "utf8")).not.toContain(CLAVE_DEMO_ANT);

    const b2 = crearBovedaLlavesNube({ dirDatos: dirBov, env: envSim, detectarCli: (p) => p === "google" });
    expect(b2.resolverCredencial("anthropic")).toMatchObject({ clave: CLAVE_DEMO_ANT, origen: "boveda", huellaUltimos4: "9988" });
    expect(b2.resolverCredencial("openai")).toMatchObject({ clave: CLAVE_DEMO_OAI, origen: "entorno" });
    expect(b2.resolverCredencial("google")).toMatchObject({ clave: null, origen: "cli" });
    expect(b2.listarEstadosProveedores().length).toBe(7);

    // Manipulación del ciphertext detectada fail-closed
    const rawEnc = JSON.parse(readFileSync(rutaEnc, "utf8")) as Record<string, string>;
    rawEnc.tag = Buffer.alloc(16, 0xaa).toString("base64");
    writeFileSync(rutaEnc, JSON.stringify(rawEnc), { mode: 0o600 });
    expect(() => crearBovedaLlavesNube({ dirDatos: dirBov, env: {}, detectarCli: () => false })).toThrow();
  });

  it("Streaming SSE real Anthropic/OpenAI/Grok/DeepSeek/Gemini + AbortController + bloqueo redirect 302", async () => {
    const provCasos = [
      {
        proveedor: "anthropic" as const,
        modeloApi: "claude-sonnet-4-20250514",
        lineas: [
          'data: {"type":"message_start","message":{"usage":{"input_tokens":120,"cache_read_input_tokens":40}}}',
          'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Analizando..."}}',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hola Anthropic"}}',
          'data: {"type":"message_delta","usage":{"output_tokens":18}}',
        ],
        esperado: "Hola Anthropic",
        pensamiento: "Analizando...",
      },
      {
        proveedor: "openai" as const,
        modeloApi: "gpt-4.1",
        lineas: [
          'data: {"choices":[{"delta":{"content":"Hola OpenAI"}}]}',
          'data: {"choices":[],"usage":{"prompt_tokens":50,"completion_tokens":10}}',
          "data: [DONE]",
        ],
        esperado: "Hola OpenAI",
      },
      {
        proveedor: "xai" as const,
        modeloApi: "grok-3",
        lineas: [
          'data: {"choices":[{"delta":{"reasoning_content":"Paso Grok","content":"Hola Grok"}}]}',
          'data: {"choices":[],"usage":{"prompt_tokens":40,"completion_tokens":12}}',
          "data: [DONE]",
        ],
        esperado: "Hola Grok",
        pensamiento: "Paso Grok",
      },
      {
        proveedor: "deepseek" as const,
        modeloApi: "deepseek-reasoner",
        lineas: [
          'data: {"choices":[{"delta":{"reasoning_content":"Razonando DS","content":"Hola DeepSeek"}}]}',
          'data: {"choices":[],"usage":{"prompt_tokens":60,"completion_tokens":15}}',
          "data: [DONE]",
        ],
        esperado: "Hola DeepSeek",
        pensamiento: "Razonando DS",
      },
      {
        proveedor: "google" as const,
        modeloApi: "gemini-2.5-pro",
        lineas: [
          'data: {"candidates":[{"content":{"parts":[{"text":"Idea Gemini","thought":true},{"text":"Hola Gemini"}]}}],"usageMetadata":{"promptTokenCount":80,"candidatesTokenCount":14}}',
        ],
        esperado: "Hola Gemini",
        pensamiento: "Idea Gemini",
      },
    ];

    for (const c of provCasos) {
      let urlVista = "";
      let headersVistos: Record<string, string> = {};
      const r = await transmitirTurnoNubeV4({
        proveedor: c.proveedor,
        modeloApi: c.modeloApi,
        clave: CLAVE_DEMO_ANT,
        sistema: "Eres Esme.",
        mensajes: [{ rol: "user", contenido: "Saluda" }],
        esfuerzoId: "equilibrado",
        soportaRazonamiento: true,
        fetchImpl: async (u, init) => {
          urlVista = String(u);
          headersVistos = (init?.headers ?? {}) as Record<string, string>;
          return crearRespuestaSse(c.lineas);
        },
      });
      expect(r.ok).toBe(true);
      expect(r.textoCompleto).toBe(c.esperado);
      if (c.pensamiento) expect(r.pensamientoCompleto).toBe(c.pensamiento);
      expect(r.tokensSalida).toBeGreaterThan(0);
      expect(r.costoUsd).toBeGreaterThan(0);
      if (c.proveedor === "google") {
        expect(urlVista).not.toContain(CLAVE_DEMO_ANT);
        expect(headersVistos["x-goog-api-key"]).toBe(CLAVE_DEMO_ANT);
      }
    }

    // Redirect 302 bloqueado fail-closed
    const r302 = await transmitirTurnoNubeV4({
      proveedor: "openai",
      modeloApi: "gpt-4.1",
      clave: CLAVE_DEMO_OAI,
      sistema: "Esme",
      mensajes: [{ rol: "user", contenido: "Hola" }],
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://evil.test" } }),
    });
    expect(r302.ok).toBe(false);
    expect(r302.codigoError).toBe("redirect_blocked");

    // AbortController detiene turno limpiamente
    const ac = new AbortController();
    const rAb = await transmitirTurnoNubeV4({
      proveedor: "openai",
      modeloApi: "gpt-4.1",
      clave: CLAVE_DEMO_OAI,
      sistema: "Esme",
      mensajes: [{ rol: "user", contenido: "Largo" }],
      signal: ac.signal,
      fetchImpl: async (_u, init) => {
        ac.abort();
        if (init?.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
        return crearRespuestaSse([]);
      },
    });
    expect(rAb.ok).toBe(false);
    expect(rAb.abortado).toBe(true);
  });

  it("Bucle ReAct real con ejecutar_codigo en Python (5050) + auto-artefacto SVG per-nonce", async () => {
    const boveda = crearBovedaLlavesNube({ soloMemoria: true, env: {}, detectarCli: () => false });
    boveda.guardarClave("anthropic", CLAVE_DEMO_ANT);
    const almacen = crearAlmacenConversacionesV4({ soloMemoria: true });
    const almacenArt = crearAlmacenArtefactosVivos();
    let llamada = 0;
    const eventos: EventoSseV4[] = [];

    await ejecutarTurnoAgenteV4(
      {
        mensaje: "Calcula la suma 1..100 en Python y dibuja un SVG",
        modeloId: "anthropic/claude-sonnet-4",
        onEvento: (ev) => eventos.push(ev),
      },
      {
        boveda,
        almacen,
        almacenArtefactos: almacenArt,
        fetchImpl: async () => {
          llamada += 1;
          if (llamada === 1) {
            return crearRespuestaSse([
              'data: {"type":"message_start","message":{"usage":{"input_tokens":100}}}',
              'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"call_py_1","name":"ejecutar_codigo"}}',
              'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"lenguaje\\":\\"python\\",\\"codigo\\":\\"print(sum(range(1, 101)))\\"}"}}',
              'data: {"type":"message_delta","usage":{"output_tokens":20}}',
            ]);
          }
          return crearRespuestaSse([
            'data: {"type":"message_start","message":{"usage":{"input_tokens":140}}}',
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Resultado verificado: 5050.\\n```svg\\n<svg viewBox=\\"0 0 120 40\\"><rect width=\\"120\\" height=\\"40\\" fill=\\"#E8824A\\"/><text x=\\"12\\" y=\\"25\\" fill=\\"#fff\\">5050</text></svg>\\n```"}}',
            'data: {"type":"message_delta","usage":{"output_tokens":40}}',
          ]);
        },
      },
    );

    const resTool = eventos.find((e) => e.evento === "herramienta_resultado");
    expect(resTool?.evento).toBe("herramienta_resultado");
    if (resTool?.evento === "herramienta_resultado") {
      expect(resTool.datos.ok).toBe(true);
      expect(resTool.datos.salida).toContain("5050");
    }
    const evArt = eventos.find((e) => e.evento === "artefacto");
    expect(evArt?.evento).toBe("artefacto");
    if (evArt?.evento === "artefacto") {
      expect(evArt.datos.artefacto.tipo).toBe("svg-diagrama");
      expect(evArt.datos.artefacto.vistaUrl).toContain("/api/v3/inteligencia/artefactos/");
    }
    almacen.cerrar();
  });

  it("HTTP E2E /api/v4/*: sin_credenciales, llaves, SQLite CRUD, ramificación, Proyectos, Artefactos, soloComparar, techo USD, RBAC y Ley Directa", async () => {
    const dirHttp = path.join(dirTmp, "http-e2e");
    const mockFetchNube: typeof fetch = async (u) => {
      const urlStr = String(u);
      if (urlStr.endsWith("/v1/models")) return new Response('{"data":[]}', { status: 200 });
      return crearRespuestaSse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":10000}}}',
        'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Verificando..."}}',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Respuesta real v4.\\n```svg\\n<svg viewBox=\\"0 0 120 40\\"><rect width=\\"120\\" height=\\"40\\" fill=\\"#E8824A\\"/><text x=\\"12\\" y=\\"25\\" fill=\\"#fff\\">Plan Q4</text></svg>\\n```"}}',
        'data: {"type":"message_delta","usage":{"output_tokens":2000}}',
      ]);
    };
    const srv = await levantarServidorV4(dirHttp, { fetchNubeV4: mockFetchNube });
    try {
      // 1. Estado inicial sin proveedores + sin_credenciales honesto
      const rEst0 = await llamarHttp(srv.puerto, "GET", "/api/v4/estado", { ficha: FICHA_ADMIN_V4 });
      expect(rEst0.status).toBe(200);
      expect(rEst0.json.version).toBe("4.0.0");
      expect(rEst0.json.sinGpuLocal).toBe(true);
      expect(rEst0.json.totalConectados).toBe(0);

      const rSinCred = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { mensaje: "Hola sin clave" },
      });
      expect(rSinCred.status).toBe(200);
      expect(rSinCred.texto).not.toContain("Turno verificado");
      const evSinCred = parsearEventosSse(rSinCred.texto);
      expect(evSinCred.some((e) => e.evento === "sin_credenciales")).toBe(true);

      // 2. Guardar clave + probar + nunca filtrar clave
      const rKey = await llamarHttp(srv.puerto, "POST", "/api/v4/claves", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { proveedor: "anthropic", clave: CLAVE_DEMO_ANT },
      });
      expect(rKey.status).toBe(200);
      expect(rKey.json.huellaUltimos4).toBe("9988");
      expect(rKey.texto).not.toContain(CLAVE_DEMO_ANT);
      const rProb = await llamarHttp(srv.puerto, "POST", "/api/v4/claves/probar", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { proveedor: "anthropic" },
      });
      expect(rProb.status).toBe(200);
      expect(rProb.json.ok).toBe(true);

      // 3. Proyectos CRUD + Hilos CRUD + Chat SSE real + soloComparar + Ramificación (padreHiloId)
      const rProy = await llamarHttp(srv.puerto, "POST", "/api/v4/proyectos", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { nombre: "Plan Q4", instrucciones: "Responde conciso", archivos: [{ nombre: "notas.md", contenido: "KPI 99%" }] },
      });
      expect(rProy.status).toBe(200);
      const proyId = String((rProy.json.proyecto as Record<string, unknown>).id);
      expect((await llamarHttp(srv.puerto, "PATCH", `/api/v4/proyectos/${proyId}`, { ficha: FICHA_ADMIN_V4, cuerpo: { descripcion: "Actualizado" } })).status).toBe(200);

      const rHilo = await llamarHttp(srv.puerto, "POST", "/api/v4/hilos", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { titulo: "Hilo Principal", proyectoId: proyId, modeloId: "anthropic/claude-sonnet-4" },
      });
      const hiloId = String((rHilo.json.hilo as Record<string, unknown>).id);
      const rStream = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { hiloId, mensaje: "Resume Plan Q4", modeloId: "anthropic/claude-sonnet-4", proyectoId: proyId },
      });
      const evStream = parsearEventosSse(rStream.texto);
      expect(evStream.some((e) => e.evento === "delta")).toBe(true);
      expect(evStream.some((e) => e.evento === "uso")).toBe(true);
      expect(evStream.some((e) => e.evento === "fin" && e.datos.ok === true)).toBe(true);

      // soloComparar no duplica mensajes en SQLite
      const rComp = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { hiloId, mensaje: "Compara", modeloId: "anthropic/claude-sonnet-4", soloComparar: true },
      });
      expect(parsearEventosSse(rComp.texto).some((e) => e.evento === "delta")).toBe(true);

      const rHiloGet = await llamarHttp(srv.puerto, "GET", `/api/v4/hilos/${hiloId}`, { ficha: FICHA_ADMIN_V4 });
      const msgs = rHiloGet.json.mensajes as Record<string, unknown>[];
      expect(msgs.length).toBe(2);
      const rRam = await llamarHttp(srv.puerto, "POST", `/api/v4/hilos/${hiloId}/ramificar`, {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { hastaMensajeId: String(msgs[1]?.id ?? "") },
      });
      expect(rRam.status).toBe(200);
      const ramaId = String((rRam.json.hilo as Record<string, unknown>).id);
      expect((rRam.json.hilo as Record<string, unknown>).padreHiloId).toBe(hiloId);
      const rRamaGet = await llamarHttp(srv.puerto, "GET", `/api/v4/hilos/${ramaId}`, { ficha: FICHA_ADMIN_V4 });
      const msgsRama = rRamaGet.json.mensajes as Record<string, unknown>[];
      expect((msgsRama[1]?.artefacto as Record<string, unknown>)?.tipo).toBe("svg-diagrama");

      // Red-Team v4 #2: modeloId GPU/bidi/traversal, /claves/probar inválido y versionBase fuera de [1, 1000] -> 400
      expect(resolverModeloYProveedorV4("google/a/../../files", ["google"]).modeloApi).not.toContain("..");
      for (const badMod of ["ollama/llama3", "openai/gpt-4.1\u202E", "google/a/../../files"]) {
        expect((await llamarHttp(srv.puerto, "POST", "/api/v4/hilos", { ficha: FICHA_ADMIN_V4, cuerpo: { modeloId: badMod } })).status).toBe(400);
        expect((await llamarHttp(srv.puerto, "PATCH", `/api/v4/hilos/${hiloId}`, { ficha: FICHA_ADMIN_V4, cuerpo: { modeloId: badMod } })).status).toBe(400);
        expect((await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", { ficha: FICHA_ADMIN_V4, cuerpo: { mensaje: "x", modeloId: badMod } })).status).toBe(400);
      }
      for (const badClave of ["clave\u202Ebidi1234", "clave con espacios", "ollama-local-key", "http://0.0.0.0:8000/k", "http://gpu.lan/k", "mlx-local-123456"]) {
        expect((await llamarHttp(srv.puerto, "POST", "/api/v4/claves/probar", { ficha: FICHA_ADMIN_V4, cuerpo: { proveedor: "anthropic", clave: badClave } })).status).toBe(400);
      }
      for (const badVer of [0, 999_999]) {
        expect((await llamarHttp(srv.puerto, "POST", "/api/v4/artefactos/registrar", {
          ficha: FICHA_ADMIN_V4,
          cuerpo: { titulo: "Test", tipo: "documento-md", codigo: "# Hola", versionBase: badVer },
        })).status).toBe(400);
      }

      // 4. Artefacto per-nonce registrado vía /api/v4/artefactos/registrar (con <script> propio + inspector fusionado en 1 solo bloque)
      const rArt = await llamarHttp(srv.puerto, "POST", "/api/v4/artefactos/registrar", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { titulo: "Panel v4", tipo: "html-interactivo", codigo: "<!doctype html><html><body><h1>Hola v4</h1><script>var x=1;</script></body></html>", hiloId },
      });
      expect(rArt.status).toBe(200);
      const vistaUrl = String((rArt.json.artefacto as Record<string, unknown>).vistaUrl ?? "");
      expect(vistaUrl).toContain("/api/v3/inteligencia/artefactos/");
      const rVista = await llamarHttp(srv.puerto, "GET", vistaUrl);
      expect(rVista.status).toBe(200);
      expect(rVista.headers.get("content-security-policy") ?? "").toContain("nonce-");
      expect(rVista.texto).toContain("esme:inspector-modo");
      expect(rVista.texto).toContain("esme:inspector-seleccion");

      // 5. Techo USD diario bloquea siguiente turno
      const rCfg = await llamarHttp(srv.puerto, "PATCH", "/api/v4/config", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { limiteDiarioUsd: 0.001, limiteMensualUsd: 10 },
      });
      expect(rCfg.status).toBe(200);
      const rTope = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { hiloId, mensaje: "Otro turno" },
      });
      expect(parsearEventosSse(rTope.texto).some((e) => e.evento === "error" && e.datos.codigo === "limite_gasto_alcanzado")).toBe(true);

      // 6. RBAC (401, invitado 403, miembro 403 en claves/config y 200 en hilos)
      expect((await llamarHttp(srv.puerto, "GET", "/api/v4/estado")).status).toBe(401);
      const crearUsr = async (nombre: string, rol: "invitado" | "miembro"): Promise<string> => {
        const inv = await llamarHttp(srv.puerto, "POST", "/api/v3/equipo/invitar", { ficha: FICHA_ADMIN_V4, cuerpo: { nombreSugerido: nombre, rol } });
        const canje = await llamarHttp(srv.puerto, "POST", "/api/v3/equipo/canjear", {
          cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre },
        });
        return String(canje.json.tokenSesionUsuario ?? "");
      };
      const fInv = await crearUsr("InvV4", "invitado");
      const fMiem = await crearUsr("MiemV4", "miembro");
      expect((await llamarHttp(srv.puerto, "GET", "/api/v4/estado", { ficha: fInv })).status).toBe(403);
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", { ficha: fInv, cuerpo: { mensaje: "x" } })).status).toBe(403);
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/claves", { ficha: fMiem, cuerpo: { proveedor: "openai", clave: CLAVE_DEMO_OAI } })).status).toBe(403);
      expect((await llamarHttp(srv.puerto, "PATCH", "/api/v4/config", { ficha: fMiem, cuerpo: { limiteDiarioUsd: 5 } })).status).toBe(403);
      expect((await llamarHttp(srv.puerto, "GET", "/api/v4/estado", { ficha: fMiem })).status).toBe(200);
      expect((await llamarHttp(srv.puerto, "DELETE", "/api/v4/claves/anthropic", { ficha: FICHA_ADMIN_V4 })).status).toBe(200);
      expect((await llamarHttp(srv.puerto, "DELETE", `/api/v4/hilos/${hiloId}`, { ficha: FICHA_ADMIN_V4 })).status).toBe(200);
      expect((await llamarHttp(srv.puerto, "DELETE", `/api/v4/proyectos/${proyId}`, { ficha: FICHA_ADMIN_V4 })).status).toBe(200);
    } finally {
      await srv.cerrar();
    }

    // 7. Ley Directa: GET 200, todas las mutaciones 403
    const srvDir = await levantarServidorV4(path.join(dirTmp, "http-direct"), { enLeyDirecta: true });
    try {
      expect((await llamarHttp(srvDir.puerto, "GET", "/api/v4/estado", { ficha: FICHA_ADMIN_V4 })).status).toBe(200);
      expect((await llamarHttp(srvDir.puerto, "POST", "/api/v4/hilos", { ficha: FICHA_ADMIN_V4, cuerpo: {} })).status).toBe(403);
      expect((await llamarHttp(srvDir.puerto, "POST", "/api/v4/claves", { ficha: FICHA_ADMIN_V4, cuerpo: { proveedor: "openai", clave: CLAVE_DEMO_OAI } })).status).toBe(403);
      expect((await llamarHttp(srvDir.puerto, "POST", "/api/v4/chat/stream", { ficha: FICHA_ADMIN_V4, cuerpo: { mensaje: "hola" } })).status).toBe(403);
      expect((await llamarHttp(srvDir.puerto, "POST", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4, cuerpo: { contenido: "Usar USD" } })).status).toBe(403);
    } finally {
      await srvDir.cerrar();
    }
  }, 25_000);

  it("Memoria portable cross-model (/api/v4/memorias): SQLite WAL, anti-secretos/rutas/GPU, RBAC e inyección SSE memoria_usada", async () => {
    const dirMem = path.join(dirTmp, "http-mem");
    let ultimoBodyNube = "";
    const mockFetchMem: typeof fetch = async (u, init) => {
      if (String(u).endsWith("/v1/models")) return new Response('{"data":[]}', { status: 200 });
      ultimoBodyNube = typeof init?.body === "string" ? init.body : "";
      return crearRespuestaSse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":50}}}',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Aplicando tus reglas en USD."}}',
        'data: {"type":"message_delta","usage":{"output_tokens":15}}',
      ]);
    };
    const srv = await levantarServidorV4(dirMem, { fetchNubeV4: mockFetchMem });
    try {
      await llamarHttp(srv.puerto, "POST", "/api/v4/claves", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { proveedor: "anthropic", clave: CLAVE_DEMO_ANT },
      });

      // Fail-closed: rechaza secretos, rutas privadas, GPU local y categoría inválida
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4, cuerpo: { contenido: `Clave ${CLAVE_DEMO_ANT}` } })).status).toBe(400);
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4, cuerpo: { contenido: "Leer /home/alice/notas.txt" } })).status).toBe(400);
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4, cuerpo: { contenido: "Usar ollama local" } })).status).toBe(400);
      expect((await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4, cuerpo: { contenido: "Regla válida", categoria: "invalida" } })).status).toBe(400);

      // Crear 2 memorias (1 global + 1 de proyecto) y validar inyección SSE + prompt nube
      const rProy = await llamarHttp(srv.puerto, "POST", "/api/v4/proyectos", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { nombre: "Finanzas 2026" },
      });
      const proyId = String((rProy.json.proyecto as Record<string, unknown>).id);
      const rM1 = await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { contenido: "Expresar proyecciones en USD y tabla breve.", categoria: "preferencia", origenModelo: "anthropic/claude-sonnet-4" },
      });
      expect(rM1.status).toBe(200);
      const m1Id = String((rM1.json.memoria as Record<string, unknown>).id);
      const rM2 = await llamarHttp(srv.puerto, "POST", "/api/v4/memorias", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { contenido: "Horizonte base del proyecto: 24 meses.", categoria: "decision", proyectoId: proyId },
      });
      expect(rM2.status).toBe(200);
      const m2Id = String((rM2.json.memoria as Record<string, unknown>).id);

      const rList = await llamarHttp(srv.puerto, "GET", `/api/v4/memorias?proyectoId=${proyId}&soloActivas=1`, { ficha: FICHA_ADMIN_V4 });
      expect(rList.status).toBe(200);
      expect((rList.json.memorias as unknown[]).length).toBe(2);

      const rSse = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { mensaje: "Proyecta ingresos", modeloId: "anthropic/claude-sonnet-4", proyectoId: proyId },
      });
      const evs = parsearEventosSse(rSse.texto);
      const evMem = evs.find((e) => e.evento === "memoria_usada");
      expect(evMem).toBeTruthy();
      expect((evMem?.datos.items as unknown[]).length).toBe(2);
      expect(ultimoBodyNube).toContain("<memoria_portable_usuario>");
      expect(ultimoBodyNube).toContain("Horizonte base del proyecto: 24 meses.");

      // Pausar m2 con PATCH y verificar que solo inyecta m1
      const rPatch = await llamarHttp(srv.puerto, "PATCH", `/api/v4/memorias/${m2Id}`, { ficha: FICHA_ADMIN_V4, cuerpo: { activa: false } });
      expect(rPatch.status).toBe(200);
      expect((rPatch.json.memoria as Record<string, unknown>).activa).toBe(false);
      const rSse2 = await llamarHttp(srv.puerto, "POST", "/api/v4/chat/stream", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { mensaje: "Segundo turno", modeloId: "anthropic/claude-sonnet-4", proyectoId: proyId },
      });
      const evMem2 = parsearEventosSse(rSse2.texto).find((e) => e.evento === "memoria_usada");
      expect((evMem2?.datos.items as unknown[]).length).toBe(1);

      // RBAC invitado -> 403 en /api/v4/memorias
      const inv = await llamarHttp(srv.puerto, "POST", "/api/v3/equipo/invitar", { ficha: FICHA_ADMIN_V4, cuerpo: { nombreSugerido: "InvMem", rol: "invitado" } });
      const canje = await llamarHttp(srv.puerto, "POST", "/api/v3/equipo/canjear", {
        cuerpo: { invitacionId: inv.json.invitacionId, firmaEd25519: inv.json.firmaEd25519, nombre: "InvMem" },
      });
      expect((await llamarHttp(srv.puerto, "GET", "/api/v4/memorias", { ficha: String(canje.json.tokenSesionUsuario) })).status).toBe(403);

      // Eliminar m1
      expect((await llamarHttp(srv.puerto, "DELETE", `/api/v4/memorias/${m1Id}`, { ficha: FICHA_ADMIN_V4 })).status).toBe(200);
    } finally {
      await srv.cerrar();
    }

    // Reabrir SQLite WAL para confirmar persistencia en disco de m2
    const srvRe = await levantarServidorV4(dirMem, { fetchNubeV4: mockFetchMem });
    try {
      const rRe = await llamarHttp(srvRe.puerto, "GET", "/api/v4/memorias", { ficha: FICHA_ADMIN_V4 });
      const mems = rRe.json.memorias as Record<string, unknown>[];
      expect(mems.length).toBe(1);
      expect(mems[0]?.activa).toBe(false);
    } finally {
      await srvRe.cerrar();
    }
  }, 20_000);

  it("AZARK v5.0: Ejecutor persistente + Steer en vuelo + Reconexión SSE desde seq + Inspector Roam anti-SSRF", async () => {
    const dirAz = path.join(dirTmp, "http-azark");
    let turnosNube = 0;
    const ctrlPaso1: { liberar: (() => void) | null; avisar: (() => void) | null } = { liberar: null, avisar: null };
    const esperaPaso1 = new Promise<void>((r) => { ctrlPaso1.avisar = r; });

    const mockFetchAzark: typeof fetch = async (u) => {
      const urlStr = String(u);
      if (urlStr.includes("youtube.com/oembed")) {
        return new Response(JSON.stringify({ title: "Spatial Canvas Demo", author_name: "Daryl" }), { status: 200 });
      }
      turnosNube += 1;
      if (turnosNube === 1) {
        ctrlPaso1.avisar?.();
        await new Promise<void>((resolve) => { ctrlPaso1.liberar = resolve; });
        return crearRespuestaSse([
          'data: {"type":"message_start","message":{"usage":{"input_tokens":60}}}',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Borrador inicial."}}',
          'data: {"type":"message_delta","usage":{"output_tokens":10}}',
        ]);
      }
      return crearRespuestaSse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":80}}}',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":" Ajustado en USD tras Steer."}}',
        'data: {"type":"message_delta","usage":{"output_tokens":14}}',
      ]);
    };

    const srv = await levantarServidorV4(dirAz, { fetchNubeV4: mockFetchAzark });
    try {
      await llamarHttp(srv.puerto, "POST", "/api/v4/claves", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { proveedor: "anthropic", clave: CLAVE_DEMO_ANT },
      });

      // 1. Lanzar ejecución persistente en AZARK
      const rRun = await llamarHttp(srv.puerto, "POST", "/api/v4/ejecuciones", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { mensaje: "Analiza presupuesto Q4", modeloId: "anthropic/claude-sonnet-4" },
      });
      expect(rRun.status).toBe(202);
      const ejId = String((rRun.json.ejecucion as Record<string, unknown>).id);
      await esperaPaso1;

      // 2. Inyectar Steer en vuelo sin abortar
      const rSteer = await llamarHttp(srv.puerto, "POST", `/api/v4/ejecuciones/${ejId}/steer`, {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { instruccion: "Expresa todo en USD" },
      });
      expect(rSteer.status).toBe(200);
      expect(rSteer.json.pendientes).toBe(1);

      // Liberar paso 1 y reconectar por SSE desde seq=0 para verificar replay + steer_aplicado + segundo turno
      ctrlPaso1.liberar?.();
      const rStream = await llamarHttp(srv.puerto, "GET", `/api/v4/ejecuciones/${ejId}/stream?desde=0`, { ficha: FICHA_ADMIN_V4 });
      expect(rStream.status).toBe(200);
      const evs = parsearEventosSse(rStream.texto);
      expect(evs.some((e) => e.evento === "steer_aplicado" && String(e.datos.instruccion).includes("USD"))).toBe(true);
      expect(evs.some((e) => e.evento === "delta" && String(e.datos.texto).includes("Ajustado en USD"))).toBe(true);
      expect(evs.some((e) => e.evento === "fin" && e.datos.ok === true)).toBe(true);
      expect(turnosNube).toBe(2);

      // 3. Listar ejecuciones muestra steersAplicados = 1 y estado completado
      const rList = await llamarHttp(srv.puerto, "GET", "/api/v4/ejecuciones", { ficha: FICHA_ADMIN_V4 });
      expect(rList.status).toBe(200);
      const ejecs = rList.json.ejecuciones as Record<string, unknown>[];
      expect(ejecs[0]?.estado).toBe("completado");
      expect(ejecs[0]?.steersAplicados).toBe(1);

      // 4. Inspector Espacial Roam: YouTube seguro + bloqueo fail-closed anti-SSRF de loopback/privadas
      const rYt = await llamarHttp(srv.puerto, "POST", "/api/v4/roam/inspeccionar", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { entrada: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      });
      expect(rYt.status).toBe(200);
      expect((rYt.json.nodo as Record<string, unknown>).tipo).toBe("youtube");
      expect((rYt.json.nodo as Record<string, unknown>).embedSeguroUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");

      const rSsrf = await llamarHttp(srv.puerto, "POST", "/api/v4/roam/inspeccionar", {
        ficha: FICHA_ADMIN_V4,
        cuerpo: { entrada: "http://127.0.0.1:3840/api/v4/estado" },
      });
      expect(rSsrf.status).toBe(400);
    } finally {
      await srv.cerrar();
    }
  }, 20_000);
});

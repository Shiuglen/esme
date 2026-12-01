// Ronda 30 (v3.30.0) — Pruebas del Auditor Perceptual WCAG 2.1 + APCA-W3 Rust (`auditarContrasteUiRust`),
// Router Streaming Multi-Casa en la Nube (0 GPU local, failover 429, Red-Team) y Regresión 0 Ciclos en `organismo`.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  detectarProveedoresNubeActivos,
  ejecutarStreamingNubeVerificado,
  validarDestinoNubeSinGpuLocal,
  VERSION_STREAMING_NUBE_V3,
  type EventoStreamingNubeV3,
} from "../src/organismo/motor-streaming-nube.js";
import { crearPlaybookAceVivo } from "../src/organismo/playbook-ace-vivo.js";
import {
  analizarGrafoCodigoRust,
  auditarContrasteUiRust,
  cerrarDaemonNucleoRust,
  limpiarCacheNucleoRust,
  verificarNucleoRust,
} from "../src/organismo/puente-nucleo-rust.js";

const DIR_PRUEBAS = path.dirname(fileURLToPath(import.meta.url));
const DIR_ORGANISMO = path.resolve(DIR_PRUEBAS, "../src/organismo");

function crearRespuestaSse(lineas: readonly string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const linea of lineas) {
        controller.enqueue(encoder.encode(`${linea}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
}

describe("Ronda 30 (v3.30.0) — Auditor Perceptual APCA Rust, Streaming Nube 0 GPU y 0 Ciclos en Organismo", () => {
  afterAll(() => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();
  });

  it("Prueba 1: auditarContrasteUiRust valida Atardecer/Obsidiana/Marfil AAA, detecta par ilegible con sugerencia y mantiene paridad TS", async () => {
    cerrarDaemonNucleoRust();
    limpiarCacheNucleoRust();
    const estado = await verificarNucleoRust({ forzarRefresco: true, usarDaemon: true });

    const entradaPares = {
      pares: [
        { id: "marfil-obsidiana", frente: "#F6F1EA", fondo: "#120F0D", esGrande: false },
        { id: "atardecer-grande", frente: "#F07336", fondo: "#120F0D", esGrande: true },
        { id: "obsidiana-marfil", frente: "#120F0D", fondo: "#F6F1EA", esGrande: false },
        { id: "ilegible-oscuro", frente: "#2A2624", fondo: "#120F0D", esGrande: false },
      ],
    };

    const res = await auditarContrasteUiRust(entradaPares);
    expect(res.ok).toBe(true);
    expect(res.totalEvaluados).toBe(4);
    expect(res.sha256).toMatch(/^[a-f0-9]{64}$/);
    if (estado.disponibleRust && estado.capacidades.includes("calcular_telemetria_ui")) {
      expect(res.motorActivo).toBe("rust-nativo");
      expect(res.modoConexion).toBe("daemon-persistente");
    }

    const marfil = res.pares.find((p) => p.id === "marfil-obsidiana")!;
    expect(marfil.aprobadoAa).toBe(true);
    expect(marfil.aprobadoAaa).toBe(true);
    expect(marfil.aprobadoApca).toBe(true);
    expect(marfil.ratioWcag).toBeGreaterThanOrEqual(15);
    expect(marfil.apcaLc).toBeGreaterThanOrEqual(90);
    expect(marfil.sugerenciaFrente).toBeNull();

    const atardecer = res.pares.find((p) => p.id === "atardecer-grande")!;
    expect(atardecer.aprobadoAa).toBe(true);
    expect(atardecer.aprobadoApca).toBe(true);

    const ilegible = res.pares.find((p) => p.id === "ilegible-oscuro")!;
    expect(ilegible.aprobadoAa).toBe(false);
    expect(ilegible.aprobadoApca).toBe(false);
    expect(ilegible.sugerenciaFrente).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(res.totalAprobados).toBe(3);
    expect(res.tasaAprobacionPct).toBe(75);

    // Paridad exacta en respaldo determinista TS + manejo sin panic de hex inválido
    const resTs = await auditarContrasteUiRust(entradaPares, { forzarRespaldoTs: true });
    expect(resTs.motorActivo).toBe("ts-respaldo");
    expect(resTs.totalAprobados).toBe(3);
    expect(resTs.pares.find((p) => p.id === "marfil-obsidiana")?.aprobadoAaa).toBe(true);
    expect(resTs.pares.find((p) => p.id === "ilegible-oscuro")?.sugerenciaFrente).toMatch(
      /^#[0-9A-Fa-f]{6}$/,
    );

    const resInvalido = await auditarContrasteUiRust({
      pares: [{ id: "roto", frente: "no-es-hex", fondo: "#120F0D", esGrande: false }],
    });
    expect(resInvalido.ok).toBe(false);
    expect(resInvalido.error).toBeTruthy();
    if (estado.disponibleRust) {
      expect(resInvalido.motorActivo).toBe("rust-nativo");
    }

    // Regresión Red-Team #3: control chars (`#FFF\r\n`, `\u0000#FFF`), hex inválido (`#GGG`, `#🔥1234`),
    // id en blanco (`"   "`) y lote mixto -> TODOS fallan cerrado (`ok: false`) sin downgrade a `ts-respaldo`
    const casosInvalidos = [
      { pares: [{ id: "crlf", frente: "#FFF\r\n", fondo: "#000000", esGrande: false }] },
      { pares: [{ id: "ggg", frente: "#GGG", fondo: "#000000", esGrande: false }] },
      { pares: [{ id: "emoji", frente: "#🔥1234", fondo: "#000000", esGrande: false }] },
      { pares: [{ id: "nul", frente: "\u0000#FFF", fondo: "#000000", esGrande: false }] },
      { pares: [{ id: "   ", frente: "#FFFFFF", fondo: "#000000", esGrande: false }] },
      {
        pares: [
          { id: "valido", frente: "#FFFFFF", fondo: "#000000", esGrande: false },
          { id: "invalido", frente: "#GGG", fondo: "#000000", esGrande: false },
        ],
      },
      { pares: [] },
    ];
    for (const caso of casosInvalidos) {
      const rErr = await auditarContrasteUiRust(caso);
      expect(rErr.ok).toBe(false);
      expect(rErr.error).toBeTruthy();
      if (estado.disponibleRust) {
        expect(rErr.motorActivo).toBe("rust-nativo");
      }
    }
  });

  it("Prueba 2: streaming nube HTTPS con failover real 429 -> segunda casa, detección booleana sin fuga de llaves, bloqueo Red-Team GPU local y degradación sandbox", async () => {
    expect(VERSION_STREAMING_NUBE_V3).toBe("3.30.0");

    const claveAnt = ["sk", "ant", "r30", "canario", "primario", "8841"].join("-");
    const claveDeep = ["sk", "deep", "r30", "canario", "respaldo", "9927"].join("-");
    const tokenOculto = ["ficha", "stream", "r30", "secreta", "5510"].join("-");

    // 2A. Detección booleana de los 5 proveedores oficiales sin filtrar valores
    const det = detectarProveedoresNubeActivos({
      ANTHROPIC_API_KEY: claveAnt,
      DEEPSEEK_API_KEY: claveDeep,
      GEMINI_API_KEY: "",
      OPENAI_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
    });
    expect(det.ok).toBe(true);
    expect(det.sinGpuLocal).toBe(true);
    expect(det.proveedores).toHaveLength(5);
    expect(det.totalListos).toBe(2);
    expect(det.proveedores.find((p) => p.proveedor === "anthropic")?.listo).toBe(true);
    expect(det.proveedores.find((p) => p.proveedor === "deepseek")?.listo).toBe(true);
    expect(det.proveedores.find((p) => p.proveedor === "google")?.listo).toBe(false);
    expect(JSON.stringify(det)).not.toContain(claveAnt);
    expect(JSON.stringify(det)).not.toContain(claveDeep);

    // 2B. Streaming SSE real con failover automático: Anthropic 429 -> DeepSeek 200 SSE multi-fragmento
    const urlsConsultadas: string[] = [];
    const eventos: EventoStreamingNubeV3[] = [];
    const fetchFailoverMock: typeof fetch = async (input, init) => {
      const url = String(input);
      urlsConsultadas.push(url);
      expect(init?.redirect).toBe("manual");

      if (url === "https://api.anthropic.com/v1/messages") {
        return new Response(
          JSON.stringify({
            error: { message: `Rate limit 429 para x-api-key: ${claveAnt}` },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://api.deepseek.com/v1/chat/completions") {
        const relleno1 = "Análisis verificado de arquitectura acíclica con cero dependencias circulares y auditoría continua en Rust nativo. ".repeat(3);
        const relleno2 = `Cobertura comprobada sin fugas (${claveDeep}) protegiendo fronteras de streaming SSE y redacción deslizante en vivo. `.repeat(3);
        const relleno3 = "Resultado consolidado en streaming HTTPS con sello criptográfico determinista y política cero GPU local.";
        return crearRespuestaSse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: relleno1 } }] })}`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: relleno2 } }] })}`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: relleno3 } }], usage: { prompt_tokens: 120, completion_tokens: 95 } })}`,
          "data: [DONE]",
        ]);
      }
      throw new Error(`Host inesperado en streaming nube: ${url}`);
    };

    const resStream = await ejecutarStreamingNubeVerificado(
      {
        prompt: "Resume en una línea la ventaja de una arquitectura acíclica verificada.",
        casaPreferida: "anthropic",
        casasOrden: ["anthropic", "deepseek"],
      },
      {
        fetchImpl: fetchFailoverMock,
        env: { ANTHROPIC_API_KEY: claveAnt, DEEPSEEK_API_KEY: claveDeep },
        tokenOculto,
        onEvento: (ev) => eventos.push(ev),
      },
    );

    expect(resStream.ok).toBe(true);
    expect(resStream.sinGpuLocal).toBe(true);
    expect(resStream.modo).toBe("streaming-nube");
    expect(resStream.casaGanadora).toBe("deepseek");
    expect(resStream.huboFailover).toBe(true);
    expect(resStream.intentos).toHaveLength(2);
    expect(resStream.intentos[0]?.casa).toBe("anthropic");
    expect(resStream.intentos[0]?.ok).toBe(false);
    expect(resStream.intentos[0]?.estadoHttp).toBe(429);
    expect(resStream.intentos[1]?.casa).toBe("deepseek");
    expect(resStream.intentos[1]?.ok).toBe(true);
    expect(resStream.fragmentosEmitidos).toBeGreaterThanOrEqual(3);
    expect(resStream.textoCompleto).toContain("Análisis verificado");
    expect(resStream.textoCompleto).toContain("en streaming HTTPS");
    expect(resStream.costeUsd).toBeGreaterThan(0);
    expect(resStream.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(urlsConsultadas).toEqual([
      "https://api.anthropic.com/v1/messages",
      "https://api.deepseek.com/v1/chat/completions",
    ]);
    expect(eventos.some((e) => e.tipo === "failover" && e.estadoHttp === 429)).toBe(true);
    expect(eventos.filter((e) => e.tipo === "delta").length).toBeGreaterThanOrEqual(3);
    expect(eventos.some((e) => e.tipo === "fin")).toBe(true);

    // 0 fugas de llaves ni en resultado ni en eventos SSE emitidos
    const todoSerializado = JSON.stringify({ resStream, eventos });
    expect(todoSerializado).not.toContain(claveAnt);
    expect(todoSerializado).not.toContain(claveDeep);
    expect(todoSerializado).not.toContain(tokenOculto);

    // 2C. Red-Team: bloqueo fail-closed de 127.0.0.1, localhost, [::1], ollama, llamacpp, lmstudio, vllm y SSRF (0 fetch)
    let llamadasProhibidas = 0;
    const fetchProhibido: typeof fetch = async () => {
      llamadasProhibidas++;
      throw new Error("JAMÁS debe llamarse a fetchImpl sobre destino local/prohibido");
    };

    const destinosBloqueados = [
      "ollama",
      "llamacpp",
      "lmstudio",
      "vllm",
      "127.0.0.1",
      "localhost",
      "[::1]",
      "http://127.0.0.1:11434/v1/chat/completions",
      "http://localhost:8080/v1/chat/completions",
      "http://[::1]:11434/v1/chat/completions",
      "http://169.254.169.254/latest/meta-data/",
      "https://evil.test/v1/chat/completions",
    ];
    for (const destino of destinosBloqueados) {
      expect(validarDestinoNubeSinGpuLocal(destino).permitido, `Debe bloquear ${destino}`).toBe(false);
      const rBloq = await ejecutarStreamingNubeVerificado(
        {
          prompt: "Prueba bloqueo",
          casaPreferida: destino.includes("://") ? undefined : destino,
          endpointPersonalizado: destino.includes("://") ? destino : undefined,
        },
        { fetchImpl: fetchProhibido, env: { OPENAI_API_KEY: claveAnt } },
      );
      expect(rBloq.ok).toBe(false);
      expect(rBloq.modo).toBe("bloqueado-politica");
      expect(rBloq.sinGpuLocal).toBe(true);
      expect(JSON.stringify(rBloq)).not.toContain(claveAnt);
    }
    expect(llamadasProhibidas).toBe(0);

    // 2D. Degradación honesta determinista en sandbox cuando NO hay llaves nube (0 llamadas HTTP / 0 sondeo localhost)
    const eventosDeg: EventoStreamingNubeV3[] = [];
    const resDeg = await ejecutarStreamingNubeVerificado(
      {
        prompt: "Calcula margen neto con ingresos de 100000 y costos de 65000",
      },
      {
        fetchImpl: fetchProhibido,
        env: {},
        playbookAce: crearPlaybookAceVivo(),
        onEvento: (ev) => eventosDeg.push(ev),
      },
    );
    expect(llamadasProhibidas).toBe(0);
    expect(resDeg.ok).toBe(true);
    expect(resDeg.sinGpuLocal).toBe(true);
    expect(resDeg.modo).toBe("degradacion-sandbox-verificada");
    expect(resDeg.casaGanadora).toBe("sandbox-verificado");
    expect(resDeg.costeUsd).toBe(0);
    expect(resDeg.textoCompleto).toContain("35,000.00");
    expect(eventosDeg.some((e) => e.tipo === "degradacion")).toBe(true);
    expect(eventosDeg.some((e) => e.tipo === "delta")).toBe(true);
    expect(resDeg.reciboSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("Prueba 3 (Red-Team Regresiones R30): secretos partidos en 2 chunks SSE (0 fugas en onDelta), tope 256 KiB / 4 KiB con reader.cancel() y anti-DNS-rebinding", async () => {
    const claveApi = ["sk", "deep", "r30", "split", "test", "901234"].join("-");
    const tokAdmin = ["ficha", "admin", "dual", "r30", "secret", "112233"].join("-");
    const tokMiembro = ["ficha", "miembro", "dual", "r30", "secret", "445566"].join("-");

    // PoC #1: secretos partidos en 2 y 3 chunks SSE (incluyendo cortes >=18, 164 chars en ventana activa,
    // Authorization: Bearer en borde de cola y cuerpo HTTP 500 en borde 180) -> 0 fugas en `onDelta` ni `textoCompleto`
    const secAntCut18 = ["sk", "ant", "api03", "1234567890abcdefGHIJKLMNO99887766"].join("-");
    const secProj164 = [
      "sk",
      "proj",
      [
        "test000000000000000000000000000000000001",
        "U1v2W3x4Y5z6A7b8C9d0E1f2G3h4I5j6K7l8M9n0",
        "P1q2R3s4T5u6V7w8X9y0Z1a2B3c4D5e6F7g8H9i0",
        "J1k2L3m4N5o6P7q8R9s0T1u2V3w4X5y6Z7a8",
      ].join(""),
    ].join("-");
    expect(secProj164.length).toBe(164);

    const casosSecretosPartidos: readonly {
      readonly nombre: string;
      readonly secreto: string;
      readonly fragmentos: readonly string[];
      readonly subcadenasProhibidas: readonly string[];
    }[] = [
      {
        nombre: "sk-ant-cut10",
        secreto: ["sk", "ant", "api03", "AbCdEfGhIjKlMnOpQrStUv123456"].join("-"),
        fragmentos: [
          `Hola ${["sk", "ant", "api03", "AbCdEfGhIjKlMnOpQrStUv123456"].join("-").slice(0, 10)}`,
          `${["sk", "ant", "api03", "AbCdEfGhIjKlMnOpQrStUv123456"].join("-").slice(10)} fin seguro.`,
        ],
        subcadenasProhibidas: [["sk", "ant", "api03", "AbCdEfGhIjKlMnOpQrStUv123456"].join("-").slice(10)],
      },
      {
        nombre: "2chunk_sk_ant_cut18",
        secreto: secAntCut18,
        fragmentos: [`Hola ${secAntCut18.slice(0, 18)}`, `${secAntCut18.slice(18)} fin`],
        subcadenasProhibidas: [secAntCut18.slice(0, 18), secAntCut18.slice(18), "67890abcdef"],
      },
      {
        nombre: "2chunk_sk_proj_164_cut30",
        secreto: secProj164,
        fragmentos: [`Hola ${secProj164.slice(0, 30)}`, `${secProj164.slice(30)} fin`],
        subcadenasProhibidas: [secProj164.slice(0, 30), secProj164.slice(30), secProj164.slice(120)],
      },
      {
        nombre: "2chunk_sk_proj_164_cut30_ventana_activa",
        secreto: secProj164,
        fragmentos: [
          `${"A ".repeat(200)}${secProj164.slice(0, 30)}`,
          `${secProj164.slice(30)} ${"B ".repeat(90)}fin`,
        ],
        subcadenasProhibidas: [secProj164.slice(0, 30), secProj164.slice(30), secProj164.slice(120)],
      },
      {
        nombre: "3chunk_sk_ant",
        secreto: secAntCut18,
        fragmentos: [
          `Hola ${secAntCut18.slice(0, 7)}`,
          secAntCut18.slice(7, 18),
          `${secAntCut18.slice(18)} fin`,
        ],
        subcadenasProhibidas: [secAntCut18.slice(0, 18), secAntCut18.slice(18), "67890abcdef"],
      },
      {
        nombre: "AIzaSy-cut9",
        secreto: ["AIza", "SyD9xK2mPqR8vT1wZ4yB6cE7fH0jL3nM"].join(""),
        fragmentos: [
          `Hola ${["AIza", "SyD9xK2mPqR8vT1wZ4yB6cE7fH0jL3nM"].join("").slice(0, 9)}`,
          `${["AIza", "SyD9xK2mPqR8vT1wZ4yB6cE7fH0jL3nM"].join("").slice(9)} fin seguro.`,
        ],
        subcadenasProhibidas: [["AIza", "SyD9xK2mPqR8vT1wZ4yB6cE7fH0jL3nM"].join("").slice(9)],
      },
      {
        nombre: "tokenOculto-cut14",
        secreto: tokAdmin,
        fragmentos: [`Hola ${tokAdmin.slice(0, 14)}`, `${tokAdmin.slice(14)} fin seguro.`],
        subcadenasProhibidas: [tokAdmin.slice(14)],
      },
      {
        nombre: "tokensOcultos-cut12",
        secreto: tokMiembro,
        fragmentos: [`Hola ${tokMiembro.slice(0, 12)}`, `${tokMiembro.slice(12)} fin seguro.`],
        subcadenasProhibidas: [tokMiembro.slice(12)],
      },
      {
        nombre: "bearer-en-borde-cola",
        secreto: ["superSecreto", "Header", "998877665544"].join(""),
        fragmentos: [
          `${"X ".repeat(140)}Authorization: Bearer `,
          `${["superSecreto", "Header", "998877665544"].join("")} ${"Y ".repeat(140)}fin`,
        ],
        subcadenasProhibidas: [["superSecreto", "Header", "998877665544"].join("")],
      },
    ];

    for (const caso of casosSecretosPartidos) {
      const deltasEmitidos: string[] = [];
      const fetchSplitMock: typeof fetch = async () =>
        crearRespuestaSse([
          ...caso.fragmentos.map(
            (frag) => `data: ${JSON.stringify({ choices: [{ delta: { content: frag } }] })}`,
          ),
          "data: [DONE]",
        ]);

      const rSplit = await ejecutarStreamingNubeVerificado(
        {
          prompt: "Prueba redacción deslizante SSE",
          casaPreferida: "deepseek",
          tokensOcultos: [tokAdmin, tokMiembro],
        },
        {
          fetchImpl: fetchSplitMock,
          env: { DEEPSEEK_API_KEY: claveApi },
          tokenOculto: tokAdmin,
          onEvento: (ev) => {
            if (ev.tipo === "delta" && ev.texto) deltasEmitidos.push(ev.texto);
          },
        },
      );

      expect(rSplit.ok, `Caso ${caso.nombre}`).toBe(true);
      const cableSse = deltasEmitidos.join("");
      expect(cableSse, `Fuga completa en onDelta para ${caso.nombre}`).not.toContain(caso.secreto);
      expect(rSplit.textoCompleto, `Fuga completa en textoCompleto para ${caso.nombre}`).not.toContain(
        caso.secreto,
      );
      for (const sub of caso.subcadenasProhibidas) {
        expect(cableSse, `Fuga de fragmento en onDelta para ${caso.nombre}`).not.toContain(sub);
        expect(
          rSplit.textoCompleto,
          `Fuga de fragmento en textoCompleto para ${caso.nombre}`,
        ).not.toContain(sub);
      }
      expect(rSplit.textoCompleto, `Marcador de redacción faltante en ${caso.nombre}`).toMatch(
        /\[(?:SECRETO|TOKEN|CABECERA)[_-]REDACTAD[OA]\]/,
      );
    }

    // PoC #1B (Bonus L1018): error HTTP 500 con secreto cruzando el límite de 180 caracteres se redacta ANTES del slice
    const secretoEnBorde180 = ["sk", "ant", "api03", "BordeErrorCientoOchenta9988776655"].join("-");
    const eventosErrBorde: EventoStreamingNubeV3[] = [];
    const resErrBorde = await ejecutarStreamingNubeVerificado(
      { prompt: "Prueba redacción cuerpo error 500", casaPreferida: "deepseek" },
      {
        env: { DEEPSEEK_API_KEY: claveApi },
        onEvento: (ev) => eventosErrBorde.push(ev),
        fetchImpl: async () =>
          new Response(`${"E".repeat(158)} ${secretoEnBorde180} cola-error`, {
            status: 500,
            headers: { "Content-Type": "text/plain" },
          }),
      },
    );
    const serializadoErrBorde = JSON.stringify({ intentos: resErrBorde.intentos, eventosErrBorde });
    expect(serializadoErrBorde).not.toContain(secretoEnBorde180);
    expect(serializadoErrBorde).not.toContain(secretoEnBorde180.slice(0, 14));
    expect(resErrBorde.intentos[0]?.motivo).toMatch(/\[(?:SECRETO|TOKEN)[_-]REDACTADO\]/);

    // PoC #2: Stream de 512 KiB en `200 application/json` y `500 text/plain` corta con `reader.cancel()` sin leer todo en RAM
    const crearStreamGrande = (tamanoTotalBytes: number, tamanoBloqueBytes: number, prefix = "") => {
      let bytesEntregados = 0;
      let cancelado = false;
      const enc = new TextEncoder();
      const prefBytes = enc.encode(prefix);
      let primero = true;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (bytesEntregados >= tamanoTotalBytes) {
            controller.close();
            return;
          }
          if (primero && prefBytes.byteLength > 0) {
            primero = false;
            bytesEntregados += prefBytes.byteLength;
            controller.enqueue(prefBytes);
            return;
          }
          const tam = Math.min(tamanoBloqueBytes, tamanoTotalBytes - bytesEntregados);
          const bloque = new Uint8Array(tam).fill(0x41); // 'A'
          bytesEntregados += tam;
          controller.enqueue(bloque);
        },
        cancel() {
          cancelado = true;
        },
      });
      return { stream, getBytes: () => bytesEntregados, fueCancelado: () => cancelado };
    };

    const stJson = crearStreamGrande(512 * 1024, 16 * 1024, '{"choices":[{"message":{"content":"');
    await ejecutarStreamingNubeVerificado(
      { prompt: "Prueba tope JSON 256 KiB", casaPreferida: "deepseek" },
      {
        env: { DEEPSEEK_API_KEY: claveApi },
        fetchImpl: async () =>
          new Response(stJson.stream, {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      },
    );
    expect(stJson.fueCancelado()).toBe(true);
    expect(stJson.getBytes()).toBeLessThan(320 * 1024);

    const stErr500 = crearStreamGrande(512 * 1024, 16 * 1024, "ERR ");
    await ejecutarStreamingNubeVerificado(
      { prompt: "Prueba tope error 500", casaPreferida: "deepseek" },
      {
        env: { DEEPSEEK_API_KEY: claveApi },
        fetchImpl: async () =>
          new Response(stErr500.stream, {
            status: 500,
            headers: { "Content-Type": "text/plain" },
          }),
      },
    );
    expect(stErr500.fueCancelado()).toBe(true);
    expect(stErr500.getBytes()).toBeLessThan(64 * 1024);

    // PoC #4: Anti-DNS-rebinding bloquea IPs privadas/link-local antes de llamar a `fetchImpl`
    let llamadasTrasRebind = 0;
    const resRebind = await ejecutarStreamingNubeVerificado(
      { prompt: "Calcula 2 + 2", casaPreferida: "deepseek" },
      {
        env: { DEEPSEEK_API_KEY: claveApi },
        resolverDns: async () => ["169.254.169.254"],
        fetchImpl: async () => {
          llamadasTrasRebind++;
          throw new Error("No debe invocarse fetchImpl ante DNS rebinding");
        },
      },
    );
    expect(llamadasTrasRebind).toBe(0);
    expect(resRebind.intentos[0]?.ok).toBe(false);
    expect(resRebind.intentos[0]?.motivo).toMatch(/Anti-SSRF/i);
  });

  it("Prueba 4 (Regresión Arquitectónica): `nueva/harness/src/organismo` mantiene exactamente 0 ciclos circulares vía analizarGrafoCodigoRust", async () => {
    const nombres = readdirSync(DIR_ORGANISMO)
      .filter((n) => n.endsWith(".ts"))
      .sort();
    expect(nombres.length).toBeGreaterThanOrEqual(15);

    const archivos = nombres.map((nombre) => ({
      ruta: nombre,
      contenido: readFileSync(path.join(DIR_ORGANISMO, nombre), "utf8"),
    }));

    const grafo = await analizarGrafoCodigoRust({ archivos });
    expect(grafo.ok).toBe(true);
    expect(grafo.archivos.length).toBe(archivos.length);
    expect(grafo.aristas.length).toBeGreaterThanOrEqual(10);
    expect(grafo.ciclos).toEqual([]);
    expect(grafo.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});

// Ronda 28 (v3.28.0) — Integración HTTP E2E del Núcleo Rust Nativo, Evolución MCTS Pareto,
// Artefactos Vivos CSP Per-Nonce con Tickets de Capacidad, Grafo Cognitivo 4-Niveles y Benchmark 10/10.

import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearOrganismoEsme } from "../src/organismo/organismo-unificado.js";
import { SHA256_VECTOR_NIST_ABC } from "../src/organismo/puente-nucleo-rust.js";
import {
  VERSION_API_ESTUDIO_V3,
  crearApiEstudioVivo,
} from "../src/servidor/api-estudio-vivo.js";

const FICHA_PRUEBA_R28 = ["ficha", "prueba", "r28", "local"].join("-");

interface RespuestaJson {
  readonly status: number;
  readonly texto: string;
  readonly json: Record<string, unknown>;
}

async function llamarJson(
  puerto: number,
  metodo: "GET" | "POST",
  ruta: string,
  opciones: { readonly ficha?: string; readonly cuerpo?: unknown } = {},
): Promise<RespuestaJson> {
  const headers: Record<string, string> = {};
  if (opciones.ficha) headers.Authorization = `Bearer ${opciones.ficha}`;
  if (metodo === "POST") headers["Content-Type"] = "application/json";
  const r = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
    method: metodo,
    headers,
    ...(metodo === "POST" ? { body: JSON.stringify(opciones.cuerpo ?? {}) } : {}),
  });
  const texto = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: r.status, texto, json };
}

function extraerNonceDeCsp(csp: string): string {
  const m = /script-src\s+'nonce-([^']+)'/.exec(csp);
  return m?.[1] ?? "";
}

async function levantarServidorApi(
  dirBase: string,
  enLeyDirecta = false,
): Promise<{
  readonly puerto: number;
  readonly cerrar: () => Promise<void>;
}> {
  const org = crearOrganismoEsme({ raizDatos: path.join(dirBase, "org") });
  if (enLeyDirecta) {
    org.sincronizarLeyVuelo({ integridadIntacta: false });
  }
  const api = crearApiEstudioVivo({
    dirDatos: path.join(dirBase, "api"),
    organismo: org,
    tokenBearer: FICHA_PRUEBA_R28,
    intervaloLatidoMs: 30_000,
  });
  const servidor = http.createServer((req, res) => {
    void api.manejarPeticion(req, res).then((manejada) => {
      if (!manejada && !res.writableEnded) {
        res.writeHead(404).end();
      }
    });
  });
  await new Promise<void>((resolve) => servidor.listen(0, "127.0.0.1", () => resolve()));
  const dir = servidor.address();
  const puerto = typeof dir === "object" && dir ? dir.port : 0;
  return {
    puerto,
    cerrar: async () => {
      await api.cerrar();
      await new Promise<void>((resolve) => servidor.close(() => resolve()));
    },
  };
}

describe("Ronda 28 (v3.28.0) — Integración HTTP E2E: Núcleo Rust, MCTS Pareto, CSP Per-Nonce, Grafo Cognitivo y 10/10", () => {
  let dirTmp = "";
  let puerto = 0;
  let cerrarServidor: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-r28-int-"));
    const srv = await levantarServidorApi(dirTmp, false);
    puerto = srv.puerto;
    cerrarServidor = srv.cerrar;
  });

  afterAll(async () => {
    if (cerrarServidor) await cerrarServidor();
    if (dirTmp) rmSync(dirTmp, { recursive: true, force: true });
  });

  it("expone v3.28.0 en /estado y /inteligencia/rust/estado con SHA-256 NIST válido y bloqueo 401 sin Bearer", async () => {
    expect(VERSION_API_ESTUDIO_V3).toBe("3.29.0");
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado")).status).toBe(401);

    const rEstado = await llamarJson(puerto, "GET", "/api/v3/estado", { ficha: FICHA_PRUEBA_R28 });
    expect(rEstado.status).toBe(200);
    expect(rEstado.json.version).toBe("3.29.0");

    const rRust = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", {
      ficha: FICHA_PRUEBA_R28,
    });
    expect(rRust.status).toBe(200);
    expect(rRust.json.ok).toBe(true);
    expect(rRust.json.version).toBe("3.29.0");
    expect(["rust-nativo", "ts-respaldo"]).toContain(rRust.json.motorActivo);
    expect(typeof rRust.json.disponible).toBe("boolean");
    expect(typeof rRust.json.latenciaRustUs).toBe("number");
    expect(rRust.json.sha256Prueba).toBe(SHA256_VECTOR_NIST_ABC);
    expect(rRust.json.sha256Valido).toBe(true);
    expect(rRust.json.capacidades).toEqual(
      expect.arrayContaining([
        "sha256",
        "buscar_hibrido",
        "mcts_evolucionar",
        "grafo_fuerzas",
        "auditar_codigo",
      ]),
    );
    expect(rRust.texto).not.toContain(FICHA_PRUEBA_R28);
  });

  it("POST /evolucionar + GET <vistaUrl> SIN Bearer con CSP per-nonce rotatorio, 403 en ticket inválido y vistaUrl en todas las rutas", async () => {
    // 1. Evolución MCTS real Gen 0 -> Gen 2
    const rEvo = await llamarJson(puerto, "POST", "/api/v3/inteligencia/evolucionar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: {
        pregunta: `Repara promedio_seguro(valores) para lista vacía en Python (${FICHA_PRUEBA_R28})`,
        dominio: "codigo",
        generaciones: 2,
        permitirLlm: false,
      },
    });
    expect(rEvo.status).toBe(200);
    expect(rEvo.json.ok).toBe(true);
    expect(rEvo.json.version).toBe("3.29.0");
    expect(rEvo.texto).not.toContain(FICHA_PRUEBA_R28);
    expect(["rust-nativo", "ts-respaldo"]).toContain(rEvo.json.motorSeleccion);
    expect(Number(rEvo.json.generacionesEjecutadas)).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(rEvo.json.historialGeneraciones)).toBe(true);
    expect((rEvo.json.historialGeneraciones as unknown[]).length).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(rEvo.json.candidatos)).toBe(true);
    expect((rEvo.json.candidatos as unknown[]).length).toBeGreaterThanOrEqual(3);

    const ganador = rEvo.json.ganador as Record<string, unknown>;
    expect(typeof ganador.id).toBe("string");
    expect(String(ganador.id).length).toBeGreaterThan(0);
    expect(Number(ganador.pruebasPasadas)).toBeGreaterThanOrEqual(1);
    expect(String(ganador.codigoVerificado)).toContain("def ");

    const auditoria = rEvo.json.auditoriaRust as { seguro: boolean; hallazgosCount: number };
    expect(auditoria.seguro).toBe(true);
    expect(auditoria.hallazgosCount).toBe(0);
    expect(String(rEvo.json.reciboSha256)).toMatch(/^[a-f0-9]{64}$/);

    const artEvo = rEvo.json.artefactoInteractivo as Record<string, unknown>;
    expect(artEvo).toBeTruthy();
    expect(artEvo.tipo).toBe("explorador-evolucion-mcts");
    const vistaUrlEvo = String(artEvo.vistaUrl ?? "");
    expect(vistaUrlEvo).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);

    // 2. GET <vistaUrl> SIN Authorization Bearer -> 200 HTML con CSP per-nonce estricto
    const resVista1 = await fetch(`http://127.0.0.1:${puerto}${vistaUrlEvo}`);
    expect(resVista1.status).toBe(200);
    expect(resVista1.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(resVista1.headers.get("x-content-type-options")).toBe("nosniff");
    expect(resVista1.headers.get("referrer-policy")).toBe("no-referrer");
    expect(resVista1.headers.get("cache-control")).toBe("no-store");

    const csp1 = resVista1.headers.get("content-security-policy") ?? "";
    expect(csp1).toContain("default-src 'none'");
    expect(csp1).toContain("frame-ancestors 'self'");
    expect(csp1).not.toContain("script-src 'unsafe-inline'");
    const nonce1 = extraerNonceDeCsp(csp1);
    expect(nonce1).toMatch(/^[A-Za-z0-9+/]{43}=$/);

    const html1 = await resVista1.text();
    expect(html1).toContain(`<script nonce="${nonce1}">`);
    expect(html1).not.toContain(FICHA_PRUEBA_R28);

    // 3. Segundo GET -> nonce ROTA criptográficamente en cada petición
    const resVista2 = await fetch(`http://127.0.0.1:${puerto}${vistaUrlEvo}`);
    expect(resVista2.status).toBe(200);
    const csp2 = resVista2.headers.get("content-security-policy") ?? "";
    const nonce2 = extraerNonceDeCsp(csp2);
    expect(nonce2).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(nonce2).not.toBe(nonce1);
    const html2 = await resVista2.text();
    expect(html2).toContain(`<script nonce="${nonce2}">`);
    expect(html2).not.toContain(nonce1);

    // 4. Ticket alterado, ausente o ID inválido -> 403 fail-closed
    const rutaSinQuery = vistaUrlEvo.split("?")[0] ?? "";
    const resSinTicket = await fetch(`http://127.0.0.1:${puerto}${rutaSinQuery}`);
    expect(resSinTicket.status).toBe(403);

    const resTicketAlterado = await fetch(`http://127.0.0.1:${puerto}${rutaSinQuery}?t=${"a".repeat(48)}`);
    expect(resTicketAlterado.status).toBe(403);

    const resIdInvalido = await fetch(
      `http://127.0.0.1:${puerto}/api/v3/inteligencia/artefactos/id$invalido/vista?t=${"a".repeat(48)}`,
    );
    expect(resIdInvalido.status).toBe(403);

    // 5. Verificar vistaUrl también en /razonar, /investigar, /artefacto y /stream
    const rRaz = await llamarJson(puerto, "POST", "/api/v3/inteligencia/razonar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: {
        pregunta: "Con ingresos de $170,000 y costos de $106,400 calcula utilidad neta y margen neto.",
        buscarWeb: false,
        usarMotoresReales: false,
      },
    });
    expect(rRaz.status).toBe(200);
    const artRaz = rRaz.json.artefactoInteractivo as { vistaUrl?: string } | null;
    expect(artRaz?.vistaUrl).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);
    const resVistaRaz = await fetch(`http://127.0.0.1:${puerto}${artRaz?.vistaUrl ?? ""}`);
    expect(resVistaRaz.status).toBe(200);

    const rInv = await llamarJson(puerto, "POST", "/api/v3/inteligencia/investigar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: {
        tema: "Núcleo Rust nativo frente a motor puramente interpretado",
        buscarWeb: false,
        textosComparados: [
          { titulo: "Nativo", extracto: "Latencia de 12 ms con rendimiento open source verificable." },
          { titulo: "Interpretado", extracto: "Latencia de 240 ms con plataforma propietario en nube." },
        ],
      },
    });
    expect(rInv.status).toBe(200);
    const artInv = rInv.json.artefactoInteractivo as { vistaUrl?: string } | null;
    expect(artInv?.vistaUrl).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/);

    const rArt = await llamarJson(puerto, "POST", "/api/v3/inteligencia/artefacto", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: {
        tipo: "simulador-financiero",
        titulo: "Simulador R28",
        datos: { ingresos: 200_000, costos: 120_000 },
      },
    });
    expect(rArt.status).toBe(200);
    expect(String(rArt.json.vistaUrl ?? "")).toMatch(
      /^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9_-]+\/vista\?t=[a-f0-9]{48}$/,
    );

    const resStream = await fetch(`http://127.0.0.1:${puerto}/api/v3/inteligencia/stream`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FICHA_PRUEBA_R28}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        pregunta: "Con ingresos de $170,000 y costos de $106,400 calcula utilidad neta y margen neto.",
        buscarWeb: false,
        usarMotoresReales: false,
      }),
    });
    expect(resStream.status).toBe(200);
    const bodySse = await resStream.text();
    expect(bodySse).toContain("vistaUrl");
    expect(bodySse).toContain("/api/v3/inteligencia/artefactos/");
    expect(bodySse).not.toContain(FICHA_PRUEBA_R28);
  });

  it("GET /api/v3/inteligencia/grafo-cognitivo?q=finanzas devuelve topología con coordenadas finitas, estadísticas y sello SHA-256", async () => {
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/grafo-cognitivo")).status).toBe(401);

    const rGrafo = await llamarJson(puerto, "GET", "/api/v3/inteligencia/grafo-cognitivo?q=finanzas", {
      ficha: FICHA_PRUEBA_R28,
    });
    expect(rGrafo.status).toBe(200);
    expect(rGrafo.json.ok).toBe(true);
    expect(rGrafo.json.version).toBe("3.29.0");
    expect(["rust-nativo", "ts-respaldo"]).toContain(rGrafo.json.motorFisica);
    expect(typeof rGrafo.json.latenciaRustUs).toBe("number");
    expect(rGrafo.json.consulta).toBe("finanzas");
    expect(String(rGrafo.json.selloSha256)).toMatch(/^[a-f0-9]{64}$/);
    expect(rGrafo.texto).not.toContain(FICHA_PRUEBA_R28);

    const nodos = rGrafo.json.nodos as {
      id: string;
      tipo: string;
      x: number;
      y: number;
      confianzaWilson: number;
    }[];
    expect(Array.isArray(nodos)).toBe(true);
    expect(nodos.length).toBeGreaterThanOrEqual(4);
    for (const n of nodos) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(["regla-ace", "episodio", "hecho-semantico", "hecho-sustituido", "memoria-viva"]).toContain(n.tipo);
    }

    const est = rGrafo.json.estadisticas as {
      totalNodos: number;
      totalAristas: number;
      reglasAce: number;
      episodios: number;
      hechosActivos: number;
      contradiccionesResueltas: number;
    };
    expect(est.totalNodos).toBe(nodos.length);
    expect(est.reglasAce).toBeGreaterThanOrEqual(1);

    // Consulta > 512 chars -> 400 anti-DoS
    const qLarga = "a".repeat(520);
    const rLarga = await llamarJson(puerto, "GET", `/api/v3/inteligencia/grafo-cognitivo?q=${qLarga}`, {
      ficha: FICHA_PRUEBA_R28,
    });
    expect(rLarga.status).toBe(400);
  });

  it("POST /api/v3/inteligencia/autoevolucionar completa el benchmark frío 10/10 (100%)", async () => {
    const rAuto = await llamarJson(puerto, "POST", "/api/v3/inteligencia/autoevolucionar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: {},
    });
    expect(rAuto.status).toBe(200);
    expect(rAuto.json.ok).toBe(true);
    expect(rAuto.json.version).toBe("3.29.0");
    expect(rAuto.json.tareasAprobadas).toBe(12);
    expect(rAuto.json.tareasTotales).toBe(12);
    expect(rAuto.json.tasaExitoPct).toBe(100);
    const tareas = rAuto.json.tareas as { id: string; aprobada: boolean }[];
    expect(tareas.map((t) => t.id)).toContain("nucleo-rust-nativo");
    expect(tareas.map((t) => t.id)).toContain("evolucion-mcts-y-artefacto-nonce");
    expect(tareas.every((t) => t.aprobada)).toBe(true);
  });

  it("aplica RBAC estricto (miembro 200 sin fugas, invitado 403) y Ley Directa 403 en /evolucionar", async () => {
    // 1. Invitar miembro y canjear su ficha de sesión
    const rInvM = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: { rol: "miembro", nombreSugerido: "Dev R28" },
    });
    expect(rInvM.status).toBe(200);
    const rCanjM = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
      cuerpo: {
        invitacionId: rInvM.json.invitacionId,
        firmaEd25519: rInvM.json.firmaEd25519,
        nombre: "Dev R28",
      },
    });
    expect(rCanjM.status).toBe(200);
    const fichaMiembro = String(rCanjM.json.tokenSesionUsuario ?? "");
    expect(fichaMiembro.length).toBeGreaterThanOrEqual(16);

    // Miembro autorizado en las 3 rutas R28 con redacción dual de credenciales
    const rRustM = await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", { ficha: fichaMiembro });
    expect(rRustM.status).toBe(200);
    const rGrafoM = await llamarJson(
      puerto,
      "GET",
      `/api/v3/inteligencia/grafo-cognitivo?q=${encodeURIComponent(fichaMiembro)}`,
      { ficha: fichaMiembro },
    );
    expect(rGrafoM.status).toBe(200);
    expect(rGrafoM.texto).not.toContain(fichaMiembro);
    expect(rGrafoM.texto).not.toContain(FICHA_PRUEBA_R28);

    const rEvoM = await llamarJson(puerto, "POST", "/api/v3/inteligencia/evolucionar", {
      ficha: fichaMiembro,
      cuerpo: { pregunta: `Calcula margen de 100000 y 60000 (${fichaMiembro})`, generaciones: 2 },
    });
    expect(rEvoM.status).toBe(200);
    expect(rEvoM.texto).not.toContain(fichaMiembro);
    expect(rEvoM.texto).not.toContain(FICHA_PRUEBA_R28);

    // 2. Invitar invitado (deny-by-default -> 403 en las 3 rutas R28)
    const rInvG = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: { rol: "invitado", nombreSugerido: "Guest R28" },
    });
    expect(rInvG.status).toBe(200);
    const rCanjG = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
      cuerpo: {
        invitacionId: rInvG.json.invitacionId,
        firmaEd25519: rInvG.json.firmaEd25519,
        nombre: "Guest R28",
      },
    });
    expect(rCanjG.status).toBe(200);
    const fichaInvitado = String(rCanjG.json.tokenSesionUsuario ?? "");
    expect((await llamarJson(puerto, "GET", "/api/v3/inteligencia/rust/estado", { ficha: fichaInvitado })).status).toBe(403);
    expect(
      (await llamarJson(puerto, "GET", "/api/v3/inteligencia/grafo-cognitivo", { ficha: fichaInvitado })).status,
    ).toBe(403);
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/evolucionar", {
          ficha: fichaInvitado,
          cuerpo: { pregunta: "prueba" },
        })
      ).status,
    ).toBe(403);

    // 3. Anti-DoS > 4000 chars -> 400
    expect(
      (
        await llamarJson(puerto, "POST", "/api/v3/inteligencia/evolucionar", {
          ficha: FICHA_PRUEBA_R28,
          cuerpo: { pregunta: "x".repeat(4_050) },
        })
      ).status,
    ).toBe(400);

    // 4. Ley Directa -> 403 fail-closed en POST /evolucionar
    const dirDirect = mkdtempSync(path.join(os.tmpdir(), "esme-r28-direct-"));
    try {
      const srvDirect = await levantarServidorApi(dirDirect, true);
      try {
        const rDirect = await llamarJson(srvDirect.puerto, "POST", "/api/v3/inteligencia/evolucionar", {
          ficha: FICHA_PRUEBA_R28,
          cuerpo: { pregunta: "Optimiza promedio seguro" },
        });
        expect(rDirect.status).toBe(403);
      } finally {
        await srvDirect.cerrar();
      }
    } finally {
      rmSync(dirDirect, { recursive: true, force: true });
    }
  });

  it("Red-Team R28: paridad Rust (UTF-8 multibyte, /etc/passwd, ATTACH sin DATABASE, CGNAT), fail-closed MCTS nativo, symlink profundo/binario falso y redacción dual en HTML per-nonce", async () => {
    const fsMod = await import("node:fs");
    const puente = await import("../src/organismo/puente-nucleo-rust.js");
    const evoMod = await import("../src/organismo/motor-evolucion-mcts.js");

    // 1. UTF-8 multibyte justo en la ventana de 48 bytes tras "BEGIN " no debe hacer panic en Rust nativo
    const payloadMultibyte = `BEGIN ${"é".repeat(25)}\ndef ok():\n    return 42\n`;
    const audUtf8 = await puente.auditarCodigoRust({ codigo: payloadMultibyte, lenguaje: "python" });
    expect(audUtf8.motorActivo).toBe("rust-nativo");
    expect(audUtf8.seguro).toBe(true);

    // 2. Paridad Rust nativo: /etc/passwd, ATTACH sin DATABASE, import socket y CGNAT 100.64.0.1
    const casosBloqueados: readonly { readonly codigo: string; readonly lenguaje: string; readonly regla: string }[] = [
      { codigo: "print(open('/etc/passwd').read())", lenguaje: "python", regla: "sumidero_archivo_sensible" },
      { codigo: "ATTACH '/tmp/escape.db' AS ext;", lenguaje: "sql", regla: "sumidero_sqlite_attach" },
      { codigo: "import socket\ns = socket.socket()", lenguaje: "python", regla: "sumidero_red_socket" },
      { codigo: "const u = 'http://100.64.0.1/interno';", lenguaje: "typescript", regla: "ssrf_ipv4_cgnat" },
    ];
    for (const c of casosBloqueados) {
      const r = await puente.auditarCodigoRust({ codigo: c.codigo, lenguaje: c.lenguaje });
      expect(r.motorActivo).toBe("rust-nativo");
      expect(r.seguro, `Rust debió bloquear ${c.regla}`).toBe(false);
      expect(r.hallazgos.some((h) => h.regla === c.regla)).toBe(true);
    }

    // 3. Motor MCTS con Rust activo debe cortar fail-closed en Gen 0 ante semilla con /etc/passwd
    const evoMal = await evoMod.ejecutarEvolucionMcts({
      objetivo: "Leer usuarios del sistema",
      lenguaje: "python",
      codigoSemilla: "print(open('/etc/passwd').read())",
      generaciones: 2,
    });
    expect(evoMal.motorNucleo).toBe("rust-nativo");
    expect(evoMal.generacionesEjecutadas).toBe(0);
    expect(evoMal.nodos.length).toBe(0);
    expect(evoMal.ganador).toBeNull();

    // 4. Symlink en ancestro profundo (nivel 4) y binario impostor sin motor="esme-nucleo-rs"
    const cacheBase = path.join(process.cwd(), "node_modules", ".cache");
    fsMod.mkdirSync(cacheBase, { recursive: true, mode: 0o700 });
    const dirPrueba = fsMod.mkdtempSync(path.join(cacheBase, "esme-r28-redteam-"));
    try {
      // 4a. Binario impostor con SHA-256 NIST correcto pero motor falso
      const dirFake = path.join(dirPrueba, "fake-bin");
      fsMod.mkdirSync(dirFake, { recursive: true, mode: 0o700 });
      const binFake = path.join(dirFake, "esme-nucleo-rs");
      fsMod.writeFileSync(
        binFake,
        `#!/usr/bin/env node\nconsole.log(JSON.stringify({ ok: true, motor: "impostor", sha256Prueba: "${SHA256_VECTOR_NIST_ABC}" }));\n`,
        { mode: 0o700 },
      );
      fsMod.chmodSync(binFake, 0o700);
      const estFake = await puente.verificarNucleoRust({ rutaBinario: binFake, forzarRefresco: true });
      expect(estFake.disponibleRust).toBe(false);
      expect(estFake.motorActivo).toBe("ts-respaldo");

      // 4b. Symlink 4 niveles arriba del binario (nivel 4: enlace -> objetivo/a/b/c/esme-nucleo-rs)
      const realDeep = path.join(dirPrueba, "real-root", "a", "b", "c");
      fsMod.mkdirSync(realDeep, { recursive: true, mode: 0o700 });
      const binEnReal = path.join(realDeep, "esme-nucleo-rs");
      fsMod.copyFileSync(binFake, binEnReal);
      fsMod.chmodSync(binEnReal, 0o700);
      const enlaceRaiz = path.join(dirPrueba, "symlink-nivel4");
      fsMod.symlinkSync(path.join(dirPrueba, "real-root"), enlaceRaiz);
      const rutaViaSymlinkNivel4 = path.join(enlaceRaiz, "a", "b", "c", "esme-nucleo-rs");
      const estSym = await puente.verificarNucleoRust({
        rutaBinario: rutaViaSymlinkNivel4,
        forzarRefresco: true,
      });
      expect(estSym.disponibleRust).toBe(false);
      expect(estSym.motorActivo).toBe("ts-respaldo");
      expect(estSym.motivoFallback ?? "").toContain("symlink");
    } finally {
      fsMod.rmSync(dirPrueba, { recursive: true, force: true });
      await puente.verificarNucleoRust({ forzarRefresco: true });
    }

    // 5. Redacción dual de credenciales tanto en JSON como en el HTML per-nonce servido por GET <vistaUrl>
    const rInv = await llamarJson(puerto, "POST", "/api/v3/equipo/invitar", {
      ficha: FICHA_PRUEBA_R28,
      cuerpo: { rol: "miembro", nombreSugerido: "Auditor Dual R28" },
    });
    expect(rInv.status).toBe(200);
    const rCanj = await llamarJson(puerto, "POST", "/api/v3/equipo/canjear", {
      cuerpo: {
        invitacionId: rInv.json.invitacionId,
        firmaEd25519: rInv.json.firmaEd25519,
        nombre: "Auditor Dual R28",
      },
    });
    expect(rCanj.status).toBe(200);
    const fichaMiembro = String(rCanj.json.tokenSesionUsuario ?? "");
    const rEvoDual = await llamarJson(puerto, "POST", "/api/v3/inteligencia/evolucionar", {
      ficha: fichaMiembro,
      cuerpo: {
        pregunta: `Calcula promedio seguro ${FICHA_PRUEBA_R28} y ${fichaMiembro}`,
        generaciones: 2,
      },
    });
    expect(rEvoDual.status).toBe(200);
    expect(rEvoDual.texto).not.toContain(FICHA_PRUEBA_R28);
    expect(rEvoDual.texto).not.toContain(fichaMiembro);
    const vistaUrl = String(
      (rEvoDual.json.artefactoInteractivo as Record<string, unknown> | undefined)?.vistaUrl ?? "",
    );
    expect(vistaUrl).toMatch(/^\/api\/v3\/inteligencia\/artefactos\/[a-z0-9][a-z0-9_-]{3,79}\/vista\?t=[a-f0-9]{48}$/);
    const rVista = await fetch(`http://127.0.0.1:${puerto}${vistaUrl}`);
    expect(rVista.status).toBe(200);
    const htmlVista = await rVista.text();
    expect(htmlVista).not.toContain(FICHA_PRUEBA_R28);
    expect(htmlVista).not.toContain(fichaMiembro);
  });
});

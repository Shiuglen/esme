// Pruebas E2E y Red-Team de Ronda 5 (Palancas #5 y #10):
//  1. Adaptador ACP v1 `qwen-code` (`src/motores/acp/qwen.ts`): obligatorio en `AislamientoBwrap` (fail-closed sin bwrap),
//     presupuestos duros (`--max-wall-time`, `--max-tool-calls`), guardia loopback anti-SSRF y normalización código `55`.
//  2. Extensión `gemini.ts`: generación de archivo declarativo `--policy` (`0600`) derivado de `politica-real`, paso a
//     `gemini --acp --policy` en `bwrap` y limpieza automática garantizada al finalizar/abortar.
//  3. Bus ACP v1 (`tipos.ts` + `turno.ts`): `session/fork`, `session/resume`, `session/close` y `_meta["opencode/child-session-updates"]`.
//  4. Fábrica (`fabrica.ts`): registro `gemini-cli/*` y `qwen-code/*` con validación estricta anti-inyección de flags.
//  5. Revert en 2 fases (`src/copias/revert-dos-fases.ts`): `stage` sin mutar (SHA-256 intacto) → `commit` atómico / `clear`,
//     ataques de ramas protegidas, symlinks, path traversal, modificación intermedia y carreras de doble commit.
//  6. PTY persistente en `bwrap` (`src/servidor/pty-persistente.ts`) + endpoints autenticados en Cabina (`puente-organismo.ts`):
//     bomba de salida OOM en ring buffer, redacción de secretos (incluso partidos en chunks), token efímero 1-uso/TTL/cross-PTY
//     y bloqueo sin auth/CSRF/traversal.
import http from "node:http";
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AislamientoBwrap } from "../src/aislamiento/bwrap.js";
import { GestorRevertDosFases } from "../src/copias/index.js";
import { huellaIntegridad } from "../src/dirigir/integridad.js";
import { crearSesionFalsa } from "../src/falsos/index.js";
import {
  argumentosGeminiAcp,
  crearArchivoPoliticaGemini,
  generarTextoPoliticaGemini,
  prepararDependenciasGeminiAcp,
} from "../src/motores/acp/gemini.js";
import {
  CODIGO_SALIDA_PRESUPUESTO_QWEN,
  argumentosQwenAcp,
  crearLanzadorQwenObligatorio,
  dependenciasQwenAcp,
  normalizarSalidaQwen,
  prepararDependenciasQwenAcp,
} from "../src/motores/acp/qwen.js";
import { capacidadesSesionAcp, type ActualizacionSesionHija, type CapacidadesSesionAcp } from "../src/motores/acp/tipos.js";
import { ejecutarTurnoAcp } from "../src/motores/acp/turno.js";
import { lanzadorAislado, lanzadorDirecto } from "../src/motores/aislar-motor.js";
import { crearPoliticaReal } from "../src/politica/politica-real.js";
import { ServidorEsme, escucharWs, fabricaPorDefecto } from "../src/servidor/index.js";
import { validarIdModeloMotor } from "../src/servidor/fabrica.js";
import { BufferCircularBytes, GestorPtyPersistente, redactarSecretosPty } from "../src/servidor/pty-persistente.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { escribirTodo, git } from "./ayudas/temporales.js";

const RAIZ_TMP = "/tmp/esme-swarm-r5-remoto";
let tmpBase = "";
let agenteAcpV1Bin = "";
let qwenPresupuesto55Bin = "";

function peticionCruda(o: {
  readonly puerto: number;
  readonly metodo?: string;
  readonly ruta: string;
  readonly cabeceras?: Readonly<Record<string, string>>;
  readonly cuerpo?: string;
}): Promise<{ readonly status: number; readonly headers: http.IncomingHttpHeaders; readonly body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: o.puerto,
        method: o.metodo ?? "GET",
        path: o.ruta,
        headers: o.cabeceras,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d) => { body += d; });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    if (o.cuerpo !== undefined) req.write(o.cuerpo);
    req.end();
  });
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(RAIZ_TMP, { recursive: true, mode: 0o700 });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "suite-"));

  // Agente ACP v1 completo de prueba (soporta fork, resume, close, child-session-updates y lee --policy si llega)
  agenteAcpV1Bin = path.join(tmpBase, "agente-acp-v1.mjs");
  await writeFile(
    agenteAcpV1Bin,
    `#!/usr/bin/env node
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const cwd = process.cwd();
const argv = process.argv.slice(2);
const idxPolicy = argv.indexOf("--policy");
let policyContenido = null;
if (idxPolicy >= 0 && argv[idxPolicy + 1]) {
  try { policyContenido = readFileSync(argv[idxPolicy + 1], "utf8"); } catch (e) { policyContenido = "ERR:" + e.message; }
}
const apunta = (o) => appendFileSync(path.join(cwd, ".acp-v1-r5.log"), JSON.stringify(o) + "\\n");
apunta({ argv, policyLeida: policyContenido ? policyContenido.slice(0, 120) : null });

const di = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\\n");
let sid = "ses-base-1";

for await (const l of createInterface({ input: process.stdin })) {
  let m; try { m = JSON.parse(l); } catch { continue; }
  const ok = (result) => di({ id: m.id, result });
  if (m.method === "initialize") {
    ok({
      protocolVersion: 1,
      agentCapabilities: {
        loadSession: true,
        sessionCapabilities: { fork: {}, resume: {}, close: {}, delete: {}, list: {}, additionalDirectories: {} },
        _meta: { "opencode/child-session-updates": true },
      },
      agentInfo: { name: "AgenteV1R5", version: "1.0" },
    });
  } else if (m.method === "session/new") {
    sid = "ses-base-1";
    apunta({ metodo: "session/new", sid });
    ok({ sessionId: sid });
  } else if (m.method === "session/fork") {
    sid = "ses-fork-" + m.params.sessionId;
    apunta({ metodo: "session/fork", origen: m.params.sessionId, sid });
    ok({ sessionId: sid });
  } else if (m.method === "session/resume") {
    sid = m.params.sessionId;
    apunta({ metodo: "session/resume", sid });
    ok({ sessionId: sid });
  } else if (m.method === "session/set_config_option") {
    apunta({ metodo: "session/set_config_option", modelo: m.params.value });
    ok({ configOptions: [] });
  } else if (m.method === "session/prompt") {
    const texto = m.params.prompt.map((b) => b.text ?? "").join("");
    apunta({ metodo: "session/prompt", sid, texto });
    // Emite una notificación de sesión hija (_meta["opencode/child-session-updates"]) antes de responder
    di({
      method: "session/update",
      params: {
        sessionId: "ses-hija-99",
        _meta: { "opencode/child-session-updates": { parentSessionId: sid, childSessionId: "ses-hija-99" } },
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "PROGRESO_HIJA_OCULTO" } },
      },
    });
    di({
      method: "session/update",
      params: {
        sessionId: sid,
        _meta: { "opencode/child-session-updates": false },
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "OK:" + sid + ":" + texto.slice(-30) } },
      },
    });
    ok({ stopReason: "end_turn", usage: { totalTokens: 15, inputTokens: 10, outputTokens: 5 } });
  } else if (m.method === "session/close") {
    apunta({ metodo: "session/close", sid: m.params.sessionId });
    ok({});
  } else if (m.id !== undefined) {
    di({ id: m.id, error: { code: -32601, message: "no soportado" } });
  }
}
`,
    "utf8",
  );
  await chmod(agenteAcpV1Bin, 0o755);

  // Binario Qwen simulado que aborta con código 55 (presupuesto/herramientas agotados) al recibir prompt
  qwenPresupuesto55Bin = path.join(tmpBase, "qwen-codigo-55.mjs");
  await writeFile(
    qwenPresupuesto55Bin,
    `#!/usr/bin/env node
import { createInterface } from "node:readline";
const di = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\\n");
for await (const l of createInterface({ input: process.stdin })) {
  let m; try { m = JSON.parse(l); } catch { continue; }
  if (m.method === "initialize") di({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  else if (m.method === "session/new") di({ id: m.id, result: { sessionId: "qwen-s1" } });
  else if (m.method === "session/set_config_option") di({ id: m.id, result: { configOptions: [] } });
  else if (m.method === "session/prompt") {
    process.stderr.write("Max tool calls exceeded\\n");
    process.exit(55);
  }
}
`,
    "utf8",
  );
  await chmod(qwenPresupuesto55Bin, 0o755);
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("1. Qwen Code ACP (`qwen.ts`) — bwrap obligatorio fail-closed + código 55 + anti-SSRF", () => {
  it("falla cerrado sin AislamientoBwrap y rechaza lanzador no aislado sin permiso explícito de prueba", async () => {
    const bwrapCaido = new AislamientoBwrap({
      detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "bwrap no instalado" }),
    });
    await expect(crearLanzadorQwenObligatorio(bwrapCaido)).rejects.toThrow(/fail-closed|AislamientoBwrap/i);
    await expect(crearLanzadorQwenObligatorio(bwrapCaido, { lanzador: lanzadorDirecto })).rejects.toThrow(/sin aislamiento/i);

    const politica = crearPoliticaReal({ aislamiento: bwrapCaido });
    expect(() =>
      dependenciasQwenAcp({
        ejecutable: qwenPresupuesto55Bin,
        sesion: crearSesionFalsa(),
        carpeta: tmpBase,
        politica,
        lanzador: lanzadorDirecto,
      }),
    ).toThrow(/sin aislamiento/i);
  });

  it("valida argumentos de Qwen (--max-wall-time, --max-tool-calls, guardia loopback anti-SSRF) y normaliza código 55", () => {
    const args = argumentosQwenAcp({
      modelo: "qwen3-coder-plus",
      maxWallTimeSegundos: 90,
      maxToolCalls: 25,
      guardiaExterna: { modo: "required", endpoint: "http://127.0.0.1:43123/guard" },
    });
    expect(args).toEqual([
      "--acp",
      "--model", "qwen3-coder-plus",
      "--max-wall-time", "90s",
      "--max-tool-calls", "25",
      "--external-tool-guard-mode", "required",
      "--external-tool-guard-endpoint", "http://127.0.0.1:43123/guard",
    ]);

    // Inyección de flags y SSRF bloqueados
    expect(() => argumentosQwenAcp({ modelo: "--yolo" })).toThrow();
    expect(() => argumentosQwenAcp({ modelo: "a/../b" })).toThrow();
    expect(() => argumentosQwenAcp({ maxWallTimeSegundos: 0 })).toThrow();
    expect(() => argumentosQwenAcp({ maxWallTimeSegundos: 0.5 })).toThrow();
    expect(() => argumentosQwenAcp({ maxToolCalls: -1 })).toThrow();
    expect(() =>
      argumentosQwenAcp({ guardiaExterna: { modo: "required", endpoint: "http://169.254.169.254/latest" } }),
    ).toThrow(/SSRF|bucle local/i);
    expect(() =>
      argumentosQwenAcp({ guardiaExterna: { modo: "required", endpoint: "http://user:pass@127.0.0.1:8080/g" } }),
    ).toThrow(/credenciales/i);

    const r55 = normalizarSalidaQwen(CODIGO_SALIDA_PRESUPUESTO_QWEN);
    expect(r55.ok).toBe(false);
    expect(r55.motivo).toBe("presupuesto-excedido");
    expect(r55.presupuestoExcedido).toBe(true);
    expect(r55.resumen).toContain("55");
  });

  itBwrap("ejecuta Qwen dentro de AislamientoBwrap real y normaliza la salida por código 55 en el recibo del turno", async () => {
    const dirCopia = path.join(tmpBase, "copia-qwen-55");
    await mkdir(dirCopia, { recursive: true, mode: 0o700 });
    const bwrap = new AislamientoBwrap();
    const deps = await prepararDependenciasQwenAcp({
      ejecutable: qwenPresupuesto55Bin,
      modelo: "qwen3-coder-plus",
      sesion: crearSesionFalsa(),
      carpeta: dirCopia,
      politica: crearPoliticaReal({ aislamiento: bwrap }),
      aislamiento: bwrap,
      maxWallTimeSegundos: 60,
      maxToolCalls: 5,
    });
    expect(deps.lanzador.aislado).toBe(true);
    expect(deps.argv).toContain("--max-wall-time");
    expect(deps.argv).toContain("60s");
    expect(deps.argv).toContain("--max-tool-calls");
    expect(deps.argv).toContain("5");

    const gen = ejecutarTurnoAcp(deps, "gasta herramientas");
    let step = await gen.next();
    while (!step.done) step = await gen.next();
    expect(step.value.resultado).toBe("error");
    expect(step.value.error).toContain("55");
    expect(step.value.error).toMatch(/presupuesto/i);
  }, 30_000);
});

describe("2. Gemini CLI `--policy` (`0600` + limpieza) y capacidades ACP v1 (`fork`, `resume`, `close`, `child-session-updates`)", () => {
  itBwrap("genera `--policy` 0600 derivado de politica-real, lo pasa a Gemini dentro de bwrap y lo borra al terminar", async () => {
    const texto = generarTextoPoliticaGemini({
      modo: "auto-en-aislamiento",
      reglas: [{ prefijo: ["rm", "-rf", "dist"], accion: "denegar", motivo: "prohibido borrar dist" }],
    });
    expect(texto).toContain('decision = "deny"');
    expect(texto).toContain('commandPrefix = "sudo"');
    expect(texto).toContain('commandPrefix = "rm -rf dist"');
    expect(texto).toContain('argsPattern = "\\\\.ssh"');
    expect(texto).toContain('decision = "ask_user"');

    // Regresión #104 (3A): `modo: "preguntar-siempre"` con `red: true` jamás emite `decision = "allow"`
    const textoPreguntar = generarTextoPoliticaGemini({ modo: "preguntar-siempre", red: true });
    expect(textoPreguntar).not.toContain('decision = "allow"');
    expect(textoPreguntar).toContain('commandPrefix = "curl"');

    // Regresión #104 (3B): si `prepararDependenciasGeminiAcp` falla por modelo inválido, no deja directorios temporales huérfanos
    const dirPolLimpio = path.join(tmpBase, "dir-pol-sin-fuga");
    await mkdir(dirPolLimpio, { recursive: true, mode: 0o700 });
    await expect(
      prepararDependenciasGeminiAcp({
        ejecutable: agenteAcpV1Bin,
        modelo: "--approval-mode=yolo",
        sesion: crearSesionFalsa(),
        carpeta: tmpBase,
        politica: crearPoliticaReal({ aislamiento: new AislamientoBwrap() }),
        lanzador: lanzadorDirecto,
        opcionesPolitica: { dirBase: dirPolLimpio },
      }),
    ).rejects.toThrow(/modelo Gemini no válido/i);
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(dirPolLimpio)).toEqual([]);

    const polTmp = await crearArchivoPoliticaGemini({ dirBase: tmpBase });
    const stPol = await lstat(polTmp.ruta);
    expect(stPol.isSymbolicLink()).toBe(false);
    expect(stPol.mode & 0o777).toBe(0o600);
    const stDir = await lstat(polTmp.directorio);
    expect(stDir.mode & 0o777).toBe(0o700);
    expect(argumentosGeminiAcp("gemini-2.5-pro", { rutaPolitica: polTmp.ruta })).toEqual([
      "--acp", "--model", "gemini-2.5-pro", "--policy", polTmp.ruta,
    ]);
    await polTmp.limpiar();
    await expect(stat(polTmp.ruta)).rejects.toThrow();

    // Flujo completo dentro de AislamientoBwrap real verificando que el agente lee --policy y que se limpia al concluir el turno
    const dirCopia = path.join(tmpBase, "copia-gemini-pol");
    await mkdir(dirCopia, { recursive: true, mode: 0o700 });
    const bwrap = new AislamientoBwrap();
    const { dependencias, politicaTemporal } = await prepararDependenciasGeminiAcp({
      ejecutable: agenteAcpV1Bin,
      modelo: "gemini-2.5-pro",
      sesion: crearSesionFalsa(),
      carpeta: dirCopia,
      politica: crearPoliticaReal({ aislamiento: bwrap }),
      lanzador: lanzadorAislado(bwrap),
      opcionesPolitica: { dirBase: tmpBase },
    });
    expect(await stat(politicaTemporal.ruta).then(() => true, () => false)).toBe(true);
    expect((await lstat(politicaTemporal.ruta)).mode & 0o777).toBe(0o600);

    const gen = ejecutarTurnoAcp(dependencias, "prueba policy gemini");
    let step = await gen.next();
    while (!step.done) step = await gen.next();
    expect(step.value.resultado).toBe("completado");
    // El archivo temporal `--policy` y su directorio deben haber sido eliminados automáticamente
    await expect(stat(politicaTemporal.ruta)).rejects.toThrow();
    await expect(stat(politicaTemporal.directorio)).rejects.toThrow();

    const log = (await readFile(path.join(dirCopia, ".acp-v1-r5.log"), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(log[0]?.argv).toContain("--policy");
    expect(String(log[0]?.policyLeida)).toContain("Política declarativa generada por Esme");
  }, 30_000);

  it("negocia `session/fork`, `session/resume`, `session/close` y `_meta['opencode/child-session-updates']` sin contaminar la sesión padre", async () => {
    const capsPrueba = capacidadesSesionAcp({
      loadSession: true,
      sessionCapabilities: { fork: {}, resume: {}, close: {} },
      _meta: { "opencode/child-session-updates": true },
    });
    expect(capsPrueba).toMatchObject({ loadSession: true, fork: true, resume: true, close: true, childSessionUpdates: true });

    const dirCopia = path.join(tmpBase, "copia-acp-fork");
    await mkdir(dirCopia, { recursive: true, mode: 0o700 });
    const ficheroSesion = path.join(tmpBase, "acp-fork-state.json");
    const politica = crearPoliticaReal({ aislamiento: new AislamientoBwrap() });

    const hijas: ActualizacionSesionHija[] = [];
    let caps1: CapacidadesSesionAcp | undefined;
    let sid1 = "";

    // Turno 1: session/new + notificación hija aislada
    const gen1 = ejecutarTurnoAcp(
      {
        argv: [agenteAcpV1Bin, "acp"],
        nombre: "OpenCode",
        sesion: crearSesionFalsa(),
        carpeta: dirCopia,
        politica,
        lanzador: lanzadorDirecto,
        entorno: { PATH: process.env.PATH ?? "", HOME: tmpBase },
        ficheroDeSesion: ficheroSesion,
        sistema: "INSTRUCCION_BASE",
        alActualizacionHija: (e) => hijas.push(e),
        alCapacidades: (c, s) => { caps1 = c; sid1 = s; },
      },
      "explora el repo",
    );
    let r1 = await gen1.next();
    while (!r1.done) r1 = await gen1.next();
    expect(r1.value.resultado).toBe("completado");
    // Regresión #104 (4): `_meta["opencode/child-session-updates"]: false` en la sesión padre NO se desvía a hija
    expect(r1.value.textoFinal).toContain("OK:ses-base-1:");
    expect(r1.value.textoFinal).not.toContain("PROGRESO_HIJA_OCULTO");
    expect(hijas.length).toBe(1);
    expect(hijas[0]!.childSessionId).toBe("ses-hija-99");
    expect(caps1?.fork).toBe(true);
    expect(sid1).toBe("ses-base-1");

    // Turno 2: session/resume automático sobre el mismo ficheroDeSesion
    const gen2 = ejecutarTurnoAcp(
      {
        argv: [agenteAcpV1Bin, "acp"],
        nombre: "OpenCode",
        sesion: crearSesionFalsa(),
        carpeta: dirCopia,
        politica,
        lanzador: lanzadorDirecto,
        entorno: { PATH: process.env.PATH ?? "", HOME: tmpBase },
        ficheroDeSesion: ficheroSesion,
      },
      "continua analisis",
    );
    let r2 = await gen2.next();
    while (!r2.done) r2 = await gen2.next();
    expect(r2.value.resultado).toBe("completado");

    // Turno 3: session/fork desde `ses-base-1` + session/close al terminar
    let sidFork = "";
    const gen3 = ejecutarTurnoAcp(
      {
        argv: [agenteAcpV1Bin, "acp"],
        nombre: "OpenCode",
        sesion: crearSesionFalsa(),
        carpeta: dirCopia,
        politica,
        lanzador: lanzadorDirecto,
        entorno: { PATH: process.env.PATH ?? "", HOME: tmpBase },
        ficheroDeSesion: path.join(tmpBase, "acp-fork-branch.json"),
        sesionOrigenFork: "ses-base-1",
        exigirFork: true,
        cerrarSesionAlTerminar: true,
        alCapacidades: (_c, s) => { sidFork = s; },
      },
      "estrategia competidora B",
    );
    let r3 = await gen3.next();
    while (!r3.done) r3 = await gen3.next();
    expect(r3.value.resultado).toBe("completado");
    expect(sidFork).toBe("ses-fork-ses-base-1");

    const log = (await readFile(path.join(dirCopia, ".acp-v1-r5.log"), "utf8"))
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(log.some((x) => x.metodo === "session/new")).toBe(true);
    expect(log.some((x) => x.metodo === "session/resume" && x.sid === "ses-base-1")).toBe(true);
    expect(log.some((x) => x.metodo === "session/fork" && x.origen === "ses-base-1" && x.sid === "ses-fork-ses-base-1")).toBe(true);
    expect(log.some((x) => x.metodo === "session/close" && x.sid === "ses-fork-ses-base-1")).toBe(true);
  }, 30_000);
});

describe("3. Fábrica multi-casa (`fabrica.ts`) — registro `gemini-cli/*` y `qwen-code/*` + anti-inyección de flags", () => {
  it("valida estrictamente IDs de modelo y expone `gemini-cli/*` y `qwen-code/*` en catálogo", async () => {
    const fab = fabricaPorDefecto({
      claudeCode: false,
      opencode: false,
      gemini: { ejecutable: agenteAcpV1Bin, lanzador: lanzadorDirecto, modelos: ["gemini-2.5-pro"], dirPoliticaBase: tmpBase },
      qwen: {
        ejecutable: qwenPresupuesto55Bin,
        lanzador: lanzadorDirecto,
        permitirLanzadorPruebas: true,
        modelos: ["qwen3-coder-plus"],
        maxToolCalls: 10,
      },
    });

    expect(fab.validar("gemini-cli/gemini-2.5-pro")).toBeUndefined();
    expect(fab.validar("qwen-code/qwen3-coder-plus")).toBeUndefined();
    // Rechaza inyección de flags, traversal y metacaracteres
    for (const mal of [
      "gemini-cli/--yolo",
      "qwen-code/-m",
      "claude-code/--bare",
      "opencode-cli/a;rm",
      "gemini-cli/../../etc",
      "qwen-code/foo$bar",
    ]) {
      expect(fab.validar(mal), mal).toBeDefined();
    }
    expect(validarIdModeloMotor("qwen-code", "--approval-mode")).toBeDefined();

    const catGm = await fab.catalogo!({ buscar: "gemini-cli/" });
    expect(catGm.map((m) => m.id)).toEqual(["gemini-cli/gemini-2.5-pro"]);
    const catQw = await fab.catalogo!({ buscar: "qwen-code/" });
    expect(catQw.map((m) => m.id)).toEqual(["qwen-code/qwen3-coder-plus"]);
  });
});

describe("4. Revert en 2 fases (`revert-dos-fases.ts`) — stage sin mutar, commit atómico, clear, ramas protegidas, symlinks y carreras", () => {
  async function crearRepoFeature(nombre: string): Promise<string> {
    const dir = path.join(tmpBase, nombre);
    await escribirTodo(dir, {
      "app.ts": "export const v = 1;\n",
      "notas.txt": "base\n",
    });
    git(dir, "init", "-q");
    git(dir, "checkout", "-q", "-b", "feat/experimento");
    git(dir, "config", "user.email", "esme@local");
    git(dir, "config", "user.name", "Esme");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "v1");

    await writeFile(path.join(dir, "app.ts"), "export const v = 2;\n", "utf8");
    await writeFile(path.join(dir, "extra.ts"), "export const extra = true;\n", "utf8");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "v2");
    return dir;
  }

  it("stage() previsualiza diff+SHA-256 con 0 mutaciones, clear() descarta sin mutar y commit() revierte atómicamente", async () => {
    const repo = await crearRepoFeature("repo-2f-ok");
    const gestor = new GestorRevertDosFases();
    const huellaV2 = await huellaIntegridad(repo);

    const staged1 = await gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" });
    expect(staged1.estado).toBe("preparado");
    expect(staged1.huellaArbolAntes).toBe(huellaV2.sha256);
    expect(staged1.huellaDiffSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(staged1.diffTexto).toContain("export const v = 1;");
    expect(staged1.archivos.map((a) => a.ruta)).toEqual(["app.ts", "extra.ts"]);
    // Invariante: stage() no mutó ni un solo byte
    expect((await huellaIntegridad(repo)).sha256).toBe(huellaV2.sha256);

    // clear() descarta sin mutar y bloquea commit posterior
    const cleared = gestor.clear(staged1.stageId);
    expect(cleared.estado).toBe("limpiado");
    expect((await huellaIntegridad(repo)).sha256).toBe(huellaV2.sha256);
    await expect(gestor.commit(staged1.stageId)).rejects.toThrow(/preparado/i);

    // Segundo stage() + commit() atómico
    const staged2 = await gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" });
    const resCommit = await gestor.commit(staged2.stageId);
    expect(resCommit.ok).toBe(true);
    expect(resCommit.huellaArbolAntes).toBe(huellaV2.sha256);
    expect(resCommit.huellaArbolDespues).not.toBe(huellaV2.sha256);
    expect(await readFile(path.join(repo, "app.ts"), "utf8")).toBe("export const v = 1;\n");
    await expect(stat(path.join(repo, "extra.ts"))).rejects.toThrow();
  });

  it("Red-Team: bloquea ramas protegidas, symlinks, path traversal, modificación entre fases y carrera de doble commit", async () => {
    const repo = await crearRepoFeature("repo-2f-redteam");
    const gestor = new GestorRevertDosFases();

    // 1. Rama protegida (`main`) bloqueada en stage()
    git(repo, "checkout", "-q", "-b", "main");
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" })).rejects.toThrow(/rama protegida/i);

    // 2. Volvemos a feat/experimento: probamos path traversal, .git, magic pathspec `:(...)` y flag injection
    git(repo, "checkout", "-q", "feat/experimento");
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "--exec=id" })).rejects.toThrow(/referencia git inválida/i);
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1", archivos: ["../etc/passwd"] })).rejects.toThrow(/traversal|inválida/i);
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1", archivos: [".git/config"] })).rejects.toThrow(/\.git/i);
    // Regresión #104 (2A): git pathspec magic `:(glob)*.txt` rechazado
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1", archivos: [":(glob)*.txt"] })).rejects.toThrow(/inválida/i);

    // Regresión #104 (2B): symlink en historial apuntando a `.git/config` rechazado en stage()
    const repoGitLink = await crearRepoFeature("repo-2f-gitlink");
    await symlink(".git/config", path.join(repoGitLink, "enlace-git-config"));
    git(repoGitLink, "add", "-A");
    git(repoGitLink, "commit", "-q", "-m", "con-enlace-git");
    await rm(path.join(repoGitLink, "enlace-git-config"));
    git(repoGitLink, "add", "-A");
    git(repoGitLink, "commit", "-q", "-m", "sin-enlace-git");
    await expect(gestor.stage({ repoDir: repoGitLink, objetivoRef: "HEAD~1" })).rejects.toThrow(/\.git/i);

    // Regresión #104 (2C): symlink interno legítimo bajo ruta UTF-8 (`café/enlace-valido -> ../ok.txt`) aceptado sin falsos positivos
    const repoUtf8 = await crearRepoFeature("repo-2f-utf8");
    await writeFile(path.join(repoUtf8, "ok.txt"), "seguro\n", "utf8");
    await mkdir(path.join(repoUtf8, "café"), { recursive: true });
    await symlink("../ok.txt", path.join(repoUtf8, "café", "enlace-valido"));
    git(repoUtf8, "add", "-A");
    git(repoUtf8, "commit", "-q", "-m", "con-enlace-utf8");
    await rm(path.join(repoUtf8, "café", "enlace-valido"));
    git(repoUtf8, "add", "-A");
    git(repoUtf8, "commit", "-q", "-m", "sin-enlace-utf8");
    const stUtf8 = await gestor.stage({ repoDir: repoUtf8, objetivoRef: "HEAD~1" });
    expect(stUtf8.estado).toBe("preparado");
    gestor.clear(stUtf8.stageId);

    // 3. Raíz symlink rechazada
    const linkRepo = path.join(tmpBase, "link-repo-2f");
    await symlink(repo, linkRepo);
    await expect(gestor.stage({ repoDir: linkRepo, objetivoRef: "HEAD~1" })).rejects.toThrow(/enlace simbólico/i);

    // 4. Cambio a rama protegida ENTRE stage() y commit() -> bloqueado en commit()
    const stCambioRama = await gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" });
    git(repo, "checkout", "-q", "main");
    await expect(gestor.commit(stCambioRama.stageId)).rejects.toThrow(/protegida/i);
    git(repo, "checkout", "-q", "feat/experimento");

    // 5. Modificación del árbol ENTRE stage() y commit() -> aborta sin mutar
    const stSucio = await gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" });
    await writeFile(path.join(repo, "notas.txt"), "modificado-en-medio\n", "utf8");
    await expect(gestor.commit(stSucio.stageId)).rejects.toThrow(/árbol de trabajo cambió/i);
    expect(await readFile(path.join(repo, "app.ts"), "utf8")).toBe("export const v = 2;\n");
    await writeFile(path.join(repo, "notas.txt"), "base\n", "utf8");

    // 6. Symlink plantado sobre archivo objetivo rechazado
    await rm(path.join(repo, "extra.ts"), { force: true });
    await symlink("/etc/hostname", path.join(repo, "extra.ts"));
    await expect(gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" })).rejects.toThrow(/symlink prohibido/i);
    await rm(path.join(repo, "extra.ts"), { force: true });
    git(repo, "checkout", "-q", "--", "extra.ts");

    // 7. Carrera concurrente de 3 commit() simultáneos sobre el mismo stageId -> exactamente 1 ok y 2 rechazados
    const stCarrera = await gestor.stage({ repoDir: repo, objetivoRef: "HEAD~1" });
    const resultados = await Promise.allSettled([
      gestor.commit(stCarrera.stageId),
      gestor.commit(stCarrera.stageId),
      gestor.commit(stCarrera.stageId),
    ]);
    const okCount = resultados.filter((r) => r.status === "fulfilled").length;
    const errCount = resultados.filter((r) => r.status === "rejected").length;
    expect(okCount).toBe(1);
    expect(errCount).toBe(2);
  });
});

describe("5. PTY Persistente en `bwrap` (`pty-persistente.ts`) + endpoints Cabina (`puente-organismo.ts`)", () => {
  it("BufferCircularBytes y redactarSecretosPty acotan memoria y borran secretos incluso partidos", () => {
    const ring = new BufferCircularBytes(4096);
    const bloque = Buffer.alloc(1024 * 512, 0x41); // 512 KiB
    ring.empujar(bloque);
    ring.empujar(bloque);
    expect(ring.bytesActuales).toBeLessThanOrEqual(4096);
    expect(ring.truncado).toBe(true);
    expect(ring.bytesDescartados).toBeGreaterThan(1_000_000);

    const textoConSecretos = [
      "ANTHROPIC_API_KEY=sk-ant-api03-SECRET_CANARIO_999999999",
      "Authorization: Bearer supersecrettoken123456",
      '{"apiKey": "mySecretKey9999", "OPENAI_API_KEY": "CANARIO_JSON_UPPER_9999", "ANTHROPIC_API_KEY": "CANARIO_ANTH_9999"}',
      "Cookie: session=CANARIO_COOKIE_9999; sid=CANARIO_SID_8888",
      "Set-Cookie: auth=CANARIO_SETCOOKIE_7777; HttpOnly",
      "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAACANARIO_PEM_TRUNCADO_9999\nAAAA",
    ].join("\n");
    const redactado = redactarSecretosPty(textoConSecretos);
    expect(redactado).not.toContain("SECRET_CANARIO_999999999");
    expect(redactado).not.toContain("supersecrettoken123456");
    expect(redactado).not.toContain("mySecretKey9999");
    expect(redactado).not.toContain("CANARIO_JSON_UPPER_9999");
    expect(redactado).not.toContain("CANARIO_ANTH_9999");
    expect(redactado).not.toContain("CANARIO_COOKIE_9999");
    expect(redactado).not.toContain("CANARIO_SID_8888");
    expect(redactado).not.toContain("CANARIO_SETCOOKIE_7777");
    expect(redactado).not.toContain("CANARIO_PEM_TRUNCADO_9999");
  });

  it("defensa en profundidad en GestorPtyPersistente.crear(): bloquea /, homedir, /etc, ancestro symlink y mente_v2 incluso fuera de HTTP", async () => {
    const gestor = new GestorPtyPersistente();
    for (const prohibida of ["/", homedir(), "/etc"]) {
      await expect(gestor.crear({ carpeta: prohibida }), prohibida).rejects.toThrow(/prohibida/i);
    }
    const dirReal = path.join(tmpBase, "pty-ancestro-real", "sub");
    await mkdir(dirReal, { recursive: true, mode: 0o700 });
    const symAncestro = path.join(tmpBase, "pty-ancestro-link");
    await symlink(path.join(tmpBase, "pty-ancestro-real"), symAncestro);
    await expect(gestor.crear({ carpeta: path.join(symAncestro, "sub") })).rejects.toThrow(/enlace simbólico/i);
  });

  it("falla cerrado si AislamientoBwrap no está disponible", async () => {
    const dir = path.join(tmpBase, "pty-no-bwrap");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const gestor = new GestorPtyPersistente({
      aislamiento: new AislamientoBwrap({
        detector: async () => ({ disponible: false, nombre: "bwrap", motivo: "desactivado" }),
      }),
    });
    await expect(gestor.crear({ carpeta: dir })).rejects.toThrow(/fail-closed|AislamientoBwrap/i);
  });

  itBwrap("PTY aislado real en bwrap: bomba de salida (OOM ring buffer), redacción de secretos partidos, token 1-uso/TTL/cross-PTY y rutas HTTP autenticadas", async () => {
    const dirDatos = path.join(tmpBase, "datos-pty");
    const dirTrabajo = path.join(tmpBase, "trabajo-pty");
    await mkdir(dirDatos, { recursive: true, mode: 0o700 });
    await mkdir(dirTrabajo, { recursive: true, mode: 0o700 });

    let relojMs = 1_700_000_000_000;
    const servidor = await ServidorEsme.crear({
      datos: dirDatos,
      fabrica: fabricaPorDefecto({ falso: true }),
      modeloPorDefecto: "falso",
    });
    const wsEsc = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto: 0,
      escribirFicha: false,
      organismo: {
        datos: dirDatos,
        carpetasPermitidas: [dirTrabajo],
        opcionesPty: {
          maxBytesBufferDefecto: 8192,
          ttlTokenDefectoMs: 5_000,
          ahora: () => relojMs,
        },
      },
    });

    try {
      const auth = { Authorization: `Bearer ${wsEsc.ficha}` };

      // 1. Seguridad HTTP en /organismo/pty (sin auth -> 401, Origin ajeno -> 403, Content-Type text/plain -> 415, carpeta prohibida -> 403, traversal -> 400)
      expect((await peticionCruda({ puerto: wsEsc.puerto, metodo: "POST", ruta: "/organismo/pty" })).status).toBe(401);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/organismo/pty",
          cabeceras: { ...auth, Origin: "https://evil.invalid", "Content-Type": "application/json" },
          cuerpo: JSON.stringify({ carpeta: dirTrabajo }),
        })).status,
      ).toBe(403);
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/organismo/pty",
          cabeceras: { ...auth, "Content-Type": "text/plain" },
          cuerpo: JSON.stringify({ carpeta: dirTrabajo }),
        })).status,
      ).toBe(415);
      for (const prohibida of ["/", homedir(), dirDatos, tmpBase]) {
        const rProh = await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/organismo/pty",
          cabeceras: { ...auth, "Content-Type": "application/json" },
          cuerpo: JSON.stringify({ carpeta: prohibida }),
        });
        expect(rProh.status, prohibida).toBe(403);
      }
      expect(
        (await peticionCruda({ puerto: wsEsc.puerto, ruta: "/organismo/pty/../../etc/snapshot", cabeceras: auth })).status,
      ).toBe(400);
      // red: true sin permitirRed habilitado -> 403 fail-closed
      expect(
        (await peticionCruda({
          puerto: wsEsc.puerto,
          metodo: "POST",
          ruta: "/organismo/pty",
          cabeceras: { ...auth, "Content-Type": "application/json" },
          cuerpo: JSON.stringify({ carpeta: dirTrabajo, red: true }),
        })).status,
      ).toBe(403);

      // 2. Bomba de salida (~512 KiB) + secretos partidos en chunks dentro de bwrap (red=false)
      const rCrearA = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/pty",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({
          carpeta: dirTrabajo,
          etiqueta: "bomba-y-secretos",
          maxBytesBuffer: 8192,
          orden: [
            "head -c 524288 /dev/zero | tr '\\0' 'X'",
            "printf '\\nOPENAI_API_KEY=sk-proj-'",
            "printf 'PARTIDO_CANARIO_9988776655443322\\n'",
            'printf \'{"OPENAI_API_KEY": "CANARIO_VIVO_JSON_UPPER_5555"}\\n\'',
            "printf 'Cookie: sid=CANARIO_VIVO_COOKIE_4444\\n'",
            "printf 'LISTO_PTY_A\\n'",
            "sleep 10",
          ].join("; "),
        }),
      });
      expect(rCrearA.status).toBe(201);
      const ptyA = (JSON.parse(rCrearA.body) as { sesion: { id: string; aislado: boolean; red: boolean } }).sesion;
      expect(ptyA.aislado).toBe(true);
      expect(ptyA.red).toBe(false);

      // Espera a que termine la emisión de la bomba + marcador LISTO_PTY_A
      let snapA: {
        contenido: string;
        bytesActuales: number;
        bytesDescartados: number;
        truncado: boolean;
      } | undefined;
      for (let i = 0; i < 40; i++) {
        const rSnap = await peticionCruda({
          puerto: wsEsc.puerto,
          ruta: `/organismo/pty/${ptyA.id}/snapshot`,
          cabeceras: auth,
        });
        expect(rSnap.status).toBe(200);
        const s = (JSON.parse(rSnap.body) as { snapshot: typeof snapA }).snapshot!;
        if (s.contenido.includes("LISTO_PTY_A")) {
          snapA = s;
          break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(snapA).toBeDefined();
      expect(snapA!.bytesActuales).toBeLessThanOrEqual(8192);
      expect(snapA!.truncado).toBe(true);
      expect(snapA!.bytesDescartados).toBeGreaterThan(400_000);
      expect(snapA!.contenido).not.toContain("\0");
      expect(snapA!.contenido).not.toContain("PARTIDO_CANARIO_9988776655443322");
      expect(snapA!.contenido).not.toContain("CANARIO_VIVO_JSON_UPPER_5555");
      expect(snapA!.contenido).not.toContain("CANARIO_VIVO_COOKIE_4444");

      // 3. Crear PTY B para probar que el token de A no sirve en B
      const rCrearB = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: "/organismo/pty",
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ carpeta: dirTrabajo, etiqueta: "pty-b", orden: "echo HOLA_B; sleep 10" }),
      });
      expect(rCrearB.status).toBe(201);
      const ptyB = (JSON.parse(rCrearB.body) as { sesion: { id: string } }).sesion;

      // 4. Token efímero de UN SOLO USO + rechazo cross-PTY + rechazo por reuso + rechazo por expiración TTL
      const rTok1 = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/token`,
        cabeceras: auth,
      });
      expect(rTok1.status).toBe(200);
      const tok1 = (JSON.parse(rTok1.body) as { token: string; unSoloUso: boolean }).token;
      expect(tok1.length).toBeGreaterThanOrEqual(40);

      // GET /organismo/estado expone ptySesiones sin filtrar el token efímero
      const rEst = await peticionCruda({ puerto: wsEsc.puerto, ruta: "/organismo/estado", cabeceras: auth });
      expect(rEst.status).toBe(200);
      expect(rEst.body).not.toContain(tok1);
      const estado = JSON.parse(rEst.body) as { ptySesiones: { id: string }[] };
      expect(estado.ptySesiones.map((s) => s.id)).toContain(ptyA.id);

      // Token de A usado contra PTY B -> 401
      const rCross = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyB.id}/handoff`,
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ token: tok1, consumidor: "atacante-b" }),
      });
      expect(rCross.status).toBe(401);

      // Primer uso legítimo en PTY A -> 200
      const rHandoff1 = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/handoff`,
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ token: tok1, consumidor: "cabina-tui" }),
      });
      expect(rHandoff1.status).toBe(200);
      const h1 = JSON.parse(rHandoff1.body) as { ok: boolean; snapshot: { handoffs: number; contenido: string } };
      expect(h1.ok).toBe(true);
      expect(h1.snapshot.handoffs).toBe(1);
      expect(h1.snapshot.contenido).not.toContain("PARTIDO_CANARIO_9988776655443322");

      // Reuso del mismo token -> 401
      const rReuso = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/handoff`,
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ token: tok1, consumidor: "reuso" }),
      });
      expect(rReuso.status).toBe(401);

      // Expiración por TTL -> 401
      const rTok2 = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/token`,
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ ttlMs: 2_000 }),
      });
      expect(rTok2.status).toBe(200);
      const tok2 = (JSON.parse(rTok2.body) as { token: string }).token;
      relojMs += 5_000;
      const rExp = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/handoff`,
        cabeceras: { ...auth, "Content-Type": "application/json" },
        cuerpo: JSON.stringify({ token: tok2, consumidor: "tarde" }),
      });
      expect(rExp.status).toBe(401);

      // 5. Cierre explícito de sesiones PTY
      const rCerrarA = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyA.id}/cerrar`,
        cabeceras: auth,
      });
      expect(rCerrarA.status).toBe(200);
      expect((JSON.parse(rCerrarA.body) as { sesion: { estado: string } }).sesion.estado).toBe("cerrada");
      const rCerrarB = await peticionCruda({
        puerto: wsEsc.puerto,
        metodo: "POST",
        ruta: `/organismo/pty/${ptyB.id}/cerrar`,
        cabeceras: auth,
      });
      expect(rCerrarB.status).toBe(200);
    } finally {
      await wsEsc.cerrar();
      await servidor.cerrar();
    }
  }, 45_000);
});

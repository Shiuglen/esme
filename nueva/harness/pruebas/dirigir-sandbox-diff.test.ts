// Pruebas de las mejoras de nucleo-v2:
//  1) Arreglo del choque de doble sandbox (`apply-seccomp Permission denied`) en Claude Code:
//     sonda rápida cacheada, resolución de modo de sandbox, rastro explícito y bloqueo determinista estricto de `SECRETOS_BASH_POR_DEFECTO`.
//  2) Caché incremental de mutación por huella (`src/fuerza/cache.ts` + integración en `medirFuerza` y `bucle.ts`):
//     clave determinista `sha256(contenidoArchivo + "\0" + rotura.id + "\0" + huellaArchivosPruebaDirectos)`, reutilización real en rondas
//     sucesivas, certificación al añadir pruebas nuevas e invalidación exacta al modificar/debilitar pruebas o cambiar el fuente.
//  3) Descubrimiento multi-casa de Gemini CLI oficial por ACP (`gemini --acp`) y casa `"google"` en `tipos.ts`, `recibo.ts` y `reparto.ts`.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CuerpoEntrada, Entrada, Evento, Politica, Sesion } from "../src/contratos/index.js";
import { sellarRecibo, validarRecibo, verificarRecibo } from "../src/dirigir/recibo.js";
import { repartirIA, repartirLector, type OpcionIA } from "../src/dirigir/reparto.js";
import { casaDe } from "../src/dirigir/tipos.js";
import { CacheMutantes, claveMutante, huellaPruebasDirectas, medirFuerza } from "../src/fuerza/index.js";
import { argumentosGeminiAcp, dependenciasGeminiAcp, detectarGeminiAcp } from "../src/motores/acp/gemini.js";
import { lanzadorDirecto, type Lanzador } from "../src/motores/aislar-motor.js";
import {
  esFalloSandboxAnidado, limpiarCacheSondaSandbox, registrarFalloSandboxEnEntorno,
  resolverModoSandboxClaude, SECRETOS_BASH_POR_DEFECTO, sondarSandboxAnidado,
  type InfoModoSandbox,
} from "../src/motores/claude-code/argumentos.js";
import { detectarAccesoSecretoBash, detectarRutaSecreta, llamadaDeClaude } from "../src/motores/claude-code/permisos.js";
import { ejecutarTurnoClaudeCode } from "../src/motores/claude-code/turno.js";
import { dependenciasDelHarness, LIMITES, PRUEBAS_FLOJAS } from "./ayudas/fuerza.js";
import { reciboSinHuellaDeEjemplo } from "./ayudas/recibo-ejemplo.js";
import { escribirTodo } from "./ayudas/temporales.js";

function crearSesionPrueba(id: string): Sesion {
  const entradas: Entrada[] = [];
  let seq = 0;
  const anadir = (cuerpo: CuerpoEntrada): Entrada => {
    const e: Entrada = { ...cuerpo, id: `e${++seq}`, padre: entradas.at(-1)?.id ?? null, en: Date.now() };
    entradas.push(e);
    return e;
  };
  const s: Sesion = {
    id,
    hoja: () => entradas.at(-1)?.id ?? null,
    anadir,
    rama: () => [...entradas],
    bifurcar: () => crearSesionPrueba(`${id}-bif`),
    marcarPunto: (etiqueta) => anadir({ tipo: "punto", etiqueta }).id,
    volverA: () => undefined,
    compactar: (resumen, hasta) => anadir({ tipo: "compactacion", resumen, hasta }),
  };
  return s;
}

const RAIZ_TMP = "/tmp/esme-swarm-nucleo";
let tmpBase: string;

beforeAll(async () => {
  await mkdir(RAIZ_TMP, { recursive: true });
  tmpBase = await mkdtemp(path.join(RAIZ_TMP, "suite-"));
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

beforeEach(() => {
  limpiarCacheSondaSandbox();
});

// ------------------------------------------------------------------------------------------------ 1. Doble sandbox Claude Code

describe("1. Arreglo del choque de doble sandbox (apply-seccomp) en Claude Code", () => {
  it("sondarSandboxAnidado detecta exteriorAislado, AppArmor restrictivo y fallo de bwrap anidado, y pasa si el kernel lo permite", async () => {
    let llamadas = 0;
    const ext = await sondarSandboxAnidado({
      plataforma: "linux",
      exteriorAislado: true,
      probar: async () => { llamadas++; return { ok: true, salida: "" }; },
    });
    expect(ext.disponible).toBe(false);
    expect(ext.motivo).toMatch(/AislamientoBwrap/);
    expect(llamadas).toBe(0);

    const apparmor = await sondarSandboxAnidado({
      plataforma: "linux",
      probar: async () => ({ ok: true, salida: "" }),
      leerSysctl: (r) => (r.endsWith("apparmor_restrict_unprivileged_userns") ? "1" : undefined),
    });
    expect(apparmor.disponible).toBe(false);
    expect(apparmor.motivo).toMatch(/apparmor_restrict_unprivileged_userns=1/);

    let intentos = 0;
    const anidadoFalla = await sondarSandboxAnidado({
      plataforma: "linux",
      leerSysctl: () => "0",
      probar: async () => {
        intentos++;
        return intentos === 1
          ? { ok: true, salida: "" }
          : { ok: false, salida: "bwrap: No permissions to create a new namespace" };
      },
    });
    expect(anidadoFalla.disponible).toBe(false);
    expect(anidadoFalla.motivo).toMatch(/anidar bwrap/i);

    const limpio = await sondarSandboxAnidado({
      plataforma: "linux",
      leerSysctl: () => "0",
      probar: async () => ({ ok: true, salida: "" }),
    });
    expect(limpio.disponible).toBe(true);
  });

  it("esFalloSandboxAnidado reconoce apply-seccomp Permission denied y registrarFalloSandboxEnEntorno actualiza la caché", async () => {
    expect(esFalloSandboxAnidado("apply-seccomp: /tmp/seccomp: Permission denied")).toBe(true);
    expect(esFalloSandboxAnidado("bwrap: Creating new namespace failed: ENOSPC")).toBe(true);
    expect(esFalloSandboxAnidado("Test Files 1 passed (1)")).toBe(false);

    registrarFalloSandboxEnEntorno("apply-seccomp: Permission denied", "linux");
    const r = await sondarSandboxAnidado({ plataforma: "linux" });
    expect(r.disponible).toBe(false);
    expect(r.motivo).toMatch(/apply-seccomp/);
  });

  it("resolverModoSandboxClaude elige el modo correcto y nunca deja Bash desprotegido", async () => {
    expect(await resolverModoSandboxClaude({ sinSandboxBash: true, plataforma: "linux" })).toMatchObject({
      modo: "desactivado-explicito", sandboxInternoActivo: false,
    });
    expect(await resolverModoSandboxClaude({ exteriorAislado: true, plataforma: "linux" })).toMatchObject({
      modo: "esme-bwrap-exterior", sandboxInternoActivo: false, bloqueoSecretosEstricto: true, exteriorAislado: true,
    });
    expect(await resolverModoSandboxClaude({
      exteriorAislado: false, plataforma: "linux",
      sonda: () => ({ disponible: true, motivo: "ok" }),
    })).toMatchObject({
      modo: "claude-nativo", sandboxInternoActivo: true, bloqueoSecretosEstricto: false,
    });
    expect(await resolverModoSandboxClaude({
      exteriorAislado: false, plataforma: "linux",
      sonda: () => ({ disponible: false, motivo: "apply-seccomp Permission denied" }),
    })).toMatchObject({
      modo: "permisos-deterministas", sandboxInternoActivo: false, bloqueoSecretosEstricto: true,
    });
  });

  it("bloqueo determinista estricto detecta SECRETOS_BASH_POR_DEFECTO en Bash y rutas sin falsos positivos", () => {
    const home = "/home/tester";
    expect(SECRETOS_BASH_POR_DEFECTO).toContain("~/.ssh");
    expect(SECRETOS_BASH_POR_DEFECTO).toContain("~/.claude/.credentials.json");
    expect(SECRETOS_BASH_POR_DEFECTO).toContain("~/rea");

    expect(detectarAccesoSecretoBash("cat ~/.ssh/id_rsa", { home })).toBe("~/.ssh");
    expect(detectarAccesoSecretoBash('cat "$HOME/.claude/.credentials.json"', { home })).toBe("~/.claude/.credentials.json");
    expect(detectarAccesoSecretoBash("ls ${HOME}/rea/notas.md", { home })).toBe("~/rea");
    expect(detectarAccesoSecretoBash("cat /home/tester/.aws/credentials", { home })).toBe("~/.aws");
    expect(detectarAccesoSecretoBash('cat ~/"\\.gnupg"/secring', { home })).toBe("~/.gnupg");
    expect(detectarAccesoSecretoBash("cat ../../.ssh/config", { home })).toBe("~/.ssh");
    expect(detectarAccesoSecretoBash("head -n 5 .netrc", { home })).toBe("~/.netrc");
    // Bypasses adversarios: `/./`, `//`, `seg/../`, comodines glob `*?[`
    expect(detectarAccesoSecretoBash("cat ~/.claude/./.credentials.json", { home })).toBe("~/.claude/.credentials.json");
    expect(detectarAccesoSecretoBash("cat ~/.claude///.credentials.json", { home })).toBe("~/.claude/.credentials.json");
    expect(detectarAccesoSecretoBash("cat ~/./rea/notas.md", { home })).toBe("~/rea");
    expect(detectarAccesoSecretoBash("cat /home/tester/./rea/notas.md", { home })).toBe("~/rea");
    expect(detectarAccesoSecretoBash("cat ~/.config/./gh/hosts.yml", { home })).toBe("~/.config/gh");
    expect(detectarAccesoSecretoBash("cat ~/.ssh*/id_rsa", { home })).toBe("~/.ssh");
    expect(detectarAccesoSecretoBash("cat ~/.foo/../.ssh/id_rsa", { home })).toBe("~/.ssh");

    // Comandos habituales del proyecto NO deben disparar falsos positivos (especialmente frente a `~/rea`)
    expect(detectarAccesoSecretoBash("npm test", { home })).toBeUndefined();
    expect(detectarAccesoSecretoBash('grep -rn "create" src/ && cat README.md', { home })).toBeUndefined();
    expect(detectarAccesoSecretoBash("node pruebas/read.test.ts", { home })).toBeUndefined();
    expect(detectarAccesoSecretoBash("git status --short", { home })).toBeUndefined();

    expect(detectarRutaSecreta("/home/tester/.claude/.credentials.json", { home })).toBe("~/.claude/.credentials.json");
    expect(detectarRutaSecreta("/tmp/copia/src/read.ts", { home })).toBeUndefined();

    // Read/Write con `~/` y `$HOME/` expanden contra `home`, NO contra `carpeta`
    const lReadTilde = llamadaDeClaude("Read", { file_path: "~/.ssh/id_rsa" }, "/tmp/copia", { home });
    expect(lReadTilde.secretoBloqueado).toBe("~/.ssh");
    expect(lReadTilde.rutas).toEqual(["/home/tester/.ssh/id_rsa"]);
    const lReadEnv = llamadaDeClaude("Read", { file_path: "$HOME/.aws/credentials" }, "/tmp/copia", { home });
    expect(lReadEnv.secretoBloqueado).toBe("~/.aws");

    // Symlink local dentro de `copia` apuntando a un secreto en `home` también se bloquea vía realpath
    const dirSym = path.join(tmpBase, "symlink-secret");
    const homeReal = path.join(dirSym, "home");
    const copiaReal = path.join(dirSym, "copia");
    mkdirSync(path.join(homeReal, ".ssh"), { recursive: true });
    mkdirSync(copiaReal, { recursive: true });
    writeFileSync(path.join(homeReal, ".ssh", "id_rsa"), "secreto-falso\n");
    symlinkSync(path.join(homeReal, ".ssh", "id_rsa"), path.join(copiaReal, "clave-link"));
    const lSym = llamadaDeClaude("Read", { file_path: path.join(copiaReal, "clave-link") }, copiaReal, { home: homeReal });
    expect(lSym.secretoBloqueado).toBe("~/.ssh");

    const l = llamadaDeClaude("Bash", { command: "cat ~/.ssh/id_ed25519" }, "/tmp/copia", { home });
    expect(l.secretoBloqueado).toBe("~/.ssh");
    expect(l.rutas).toEqual(["/home/tester/.ssh"]);
  });

  it("ejecutarTurnoClaudeCode desactiva el sandbox interno cuando la sonda falla, deja rastro explícito y bloquea secretos deterministamente sin pedir aprobación", async () => {
    const dir = path.join(tmpBase, "claude-sandbox-e2e");
    const copia = path.join(dir, "copia");
    const home = path.join(dir, "home");
    mkdirSync(copia, { recursive: true });
    mkdirSync(home, { recursive: true });

    const binario = path.join(dir, "claude-probe-falso.mjs");
    writeFileSync(binario, [
      "#!/usr/bin/env node",
      "import { writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "import { createInterface } from 'node:readline';",
      "const argv = process.argv.slice(2);",
      "writeFileSync(path.join(process.cwd(), '.argv.json'), JSON.stringify(argv));",
      "const di = (o) => process.stdout.write(JSON.stringify(o) + '\\n');",
      "const esperas = new Map();",
      "const pedir = (request) => new Promise((res) => { const id = 'r-' + (esperas.size + 1); esperas.set(id, res); di({ type: 'control_request', request_id: id, request }); });",
      "async function bash(id, command) {",
      "  di({ type: 'assistant', message: { id: 'm-' + id, content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });",
      "  const r = await pedir({ subtype: 'hook_callback', callback_id: 'esme-pretooluse', input: { tool_name: 'Bash', tool_input: { command }, tool_use_id: id }, tool_use_id: id });",
      "  const ok = r?.response?.hookSpecificOutput?.permissionDecision === 'allow';",
      "  di({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: ok ? 'ok:' + command : 'denegado:' + (r?.response?.hookSpecificOutput?.permissionDecisionReason ?? ''), is_error: !ok }] } });",
      "}",
      "let cola = Promise.resolve();",
      "for await (const l of createInterface({ input: process.stdin })) {",
      "  const m = JSON.parse(l);",
      "  if (m.type === 'control_request') di({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } });",
      "  else if (m.type === 'control_response') { esperas.get(m.response.request_id)?.(m.response); }",
      "  else if (m.type === 'user') {",
      "    cola = cola.then(async () => {",
      "      await bash('t_sec', 'cat ~/.ssh/id_rsa');",
      "      await bash('t_ok', 'echo hola');",
      "      di({ type: 'assistant', message: { id: 'm_fin', content: [{ type: 'text', text: 'terminado' }] } });",
      "      di({ type: 'result', subtype: 'success', is_error: false, result: 'terminado', usage: { input_tokens: 5, output_tokens: 5 } });",
      "    });",
      "  }",
      "}",
    ].join("\n"));
    chmodSync(binario, 0o755);

    const permitirTodo: Politica = { decidir: () => ({ accion: "permitir", perfil: "escritura-en-copia", motivo: "prueba" }) };
    let aproboManual = 0;
    let modoVisto: InfoModoSandbox | undefined;
    const sesion = crearSesionPrueba("s-sandbox-1");
    const eventos: Evento[] = [];

    const flujo = ejecutarTurnoClaudeCode({
      sesion,
      carpeta: copia,
      politica: permitirTodo,
      aprobar: async () => { aproboManual++; return true; },
      ejecutable: binario,
      entorno: { PATH: process.env.PATH, HOME: home },
      sondaSandbox: () => ({ disponible: false, motivo: "apply-seccomp: Permission denied" }),
      alModoSandbox: (info) => { modoVisto = info; },
    }, "comprobar");

    for await (const ev of flujo) eventos.push(ev);

    // 1) Rastro explícito del modo de sandbox
    expect(modoVisto).toMatchObject({ modo: "permisos-deterministas", sandboxInternoActivo: false, bloqueoSecretosEstricto: true });
    expect(eventos.some((e) => e.tipo === "sesion.punto" && e.etiqueta === "sandbox-claude:permisos-deterministas")).toBe(true);

    // 2) Se pasa explícitamente `--settings '{"sandbox":{"enabled":false}}'` para imponerse a `~/.claude/settings.json` del usuario
    const argvPasado = JSON.parse(readFileSync(path.join(copia, ".argv.json"), "utf8")) as string[];
    expect(argvPasado).toContain("--settings");
    expect(JSON.parse(argvPasado[argvPasado.indexOf("--settings") + 1]!)).toEqual({ sandbox: { enabled: false } });

    // 3) El intento de leer `~/.ssh/id_rsa` se bloqueó deterministamente sin llamar al aprobador, pero `echo hola` sí pasó
    expect(aproboManual).toBe(0);
    const resSec = eventos.find((e) => e.tipo === "herramienta.resultado" && e.idLlamada === "t_sec");
    const resOk = eventos.find((e) => e.tipo === "herramienta.resultado" && e.idLlamada === "t_ok");
    expect(resSec).toMatchObject({ ok: false });
    expect((resSec as Extract<Evento, { tipo: "herramienta.resultado" }>).salida).toMatch(/bloqueado por Esme \(permisos-deterministas\):.*~\/\.ssh/);
    expect(resOk).toMatchObject({ ok: true, salida: "ok:echo hola" });

    // 4) Cuando el lanzador es aislado (`aislado: true`), usa modo `esme-bwrap-exterior` y pasa `--settings '{"sandbox":{"enabled":false}}'`
    const lanzadorAisladoSimulado: Lanzador = { aislado: true, lanzar: (p) => lanzadorDirecto.lanzar(p) };
    let modoAislado: InfoModoSandbox | undefined;
    for await (const _e of ejecutarTurnoClaudeCode({
      sesion: crearSesionPrueba("s-sandbox-2"),
      carpeta: copia,
      politica: permitirTodo,
      ejecutable: binario,
      lanzador: lanzadorAisladoSimulado,
      entorno: { PATH: process.env.PATH, HOME: home },
      alModoSandbox: (info) => { modoAislado = info; },
    }, "comprobar")) { /* consume */ }
    expect(modoAislado).toMatchObject({ modo: "esme-bwrap-exterior", sandboxInternoActivo: false, exteriorAislado: true });
    const argvAislado = JSON.parse(readFileSync(path.join(copia, ".argv.json"), "utf8")) as string[];
    expect(argvAislado).toContain("--settings");
    expect(JSON.parse(argvAislado[argvAislado.indexOf("--settings") + 1]!)).toEqual({ sandbox: { enabled: false } });

    // 5) Cuando la sonda pasa y no hay aislamiento exterior, conserva `--settings` con `failIfUnavailable: true`
    let modoNativo: InfoModoSandbox | undefined;
    for await (const _e of ejecutarTurnoClaudeCode({
      sesion: crearSesionPrueba("s-sandbox-3"),
      carpeta: copia,
      politica: permitirTodo,
      ejecutable: binario,
      entorno: { PATH: process.env.PATH, HOME: home },
      sondaSandbox: () => ({ disponible: true, motivo: "kernel soporta bwrap+seccomp" }),
      alModoSandbox: (info) => { modoNativo = info; },
    }, "comprobar")) { /* consume */ }
    expect(modoNativo).toMatchObject({ modo: "claude-nativo", sandboxInternoActivo: true });
    const argvNativo = JSON.parse(readFileSync(path.join(copia, ".argv.json"), "utf8")) as string[];
    expect(argvNativo).toContain("--settings");
    const ajustes = JSON.parse(argvNativo[argvNativo.indexOf("--settings") + 1]!) as { sandbox: { enabled: boolean; failIfUnavailable: boolean } };
    expect(ajustes.sandbox).toMatchObject({ enabled: true, failIfUnavailable: true });
  }, 30_000);
});

// ------------------------------------------------------------------------------------------------ 2. Caché incremental de mutación

describe("2. Caché incremental de mutación por huella", () => {
  it("claveMutante sigue exactamente sha256(contenidoArchivo + '\\0' + rotura.id + '\\0' + huellaArchivosPruebaDirectos)", () => {
    const contenido = "export const x = (a: number) => a > 0;\n";
    const id = "rot-1";
    const huella = "abc123";
    const esperado = createHash("sha256").update(`${contenido}\0${id}\0${huella}`).digest("hex");
    expect(claveMutante(contenido, id, huella)).toBe(esperado);
    expect(claveMutante(contenido + " ", id, huella)).not.toBe(esperado);
    expect(claveMutante(contenido, "rot-2", huella)).not.toBe(esperado);
    expect(claveMutante(contenido, id, "abc124")).not.toBe(esperado);
  });

  it("CacheMutantes nunca cachea resultados transitorios (sin-juzgar)", async () => {
    const dirCache = path.join(tmpBase, "cache-transitorios");
    const cache = new CacheMutantes(dirCache);
    const rotura = { id: "r1", archivo: "src/a.ts", linea: 1, columna: 1, operador: "> por >=" as const, antes: "a > 0", despues: "a >= 0" };
    const hp = { huella: "h1", huellaBaseEntorno: "b1", archivosPruebaDirectos: ["pruebas/a.test.ts"], archivosPruebaRelacionados: ["pruebas/a.test.ts"], huellaPorPrueba: new Map([["pruebas/a.test.ts", "hp1"]]) };
    const clave = claveMutante("a > 0", rotura.id, hp.huella);

    expect(await cache.guardar({ clave, contenidoArchivo: "a > 0", resultado: { rotura, estado: "sin-juzgar", motivo: "tiempo", ms: 5000 }, huellaPruebas: hp })).toBe(false);
    expect(await cache.buscar({ clave, contenidoArchivo: "a > 0", rotura, apartadas: new Set(), huellaPruebas: hp })).toBeUndefined();
  });

  it("reutiliza veredictos en rondas 2 y 3 sin re-ejecutar, certifica atrapadas al añadir tests nuevos e invalida con 100 % exactitud al debilitar pruebas", async () => {
    const proyecto = path.join(tmpBase, "proyecto-cache");
    const raizCopias = path.join(tmpBase, "copias-cache");
    const dirCache = path.join(tmpBase, "dir-cache-mutantes");
    await escribirTodo(proyecto, {
      "package.json": JSON.stringify({ name: "p-cache", private: true, type: "module", scripts: { test: "vitest run" } }),
      "src/limites.ts": LIMITES,
      "pruebas/limites.test.ts": PRUEBAS_FLOJAS,
    });
    await dependenciasDelHarness(proyecto);

    // Seguridad: no permite caché dentro de la carpeta medida (ni siquiera con nombre `..cache` ni vía symlink)
    await expect(medirFuerza({
      carpeta: proyecto, archivos: ["src/limites.ts"], raizTemporal: raizCopias, cache: path.join(proyecto, ".cache-ilegal"),
      aislamiento: false, paralelo: 1, tope: 6,
    })).rejects.toThrow(/caché no puede estar dentro/);
    await expect(medirFuerza({
      carpeta: proyecto, archivos: ["src/limites.ts"], raizTemporal: raizCopias, cache: path.join(proyecto, "..cache"),
      aislamiento: false, paralelo: 1, tope: 6,
    })).rejects.toThrow(/caché no puede estar dentro/);
    const linkCacheDentro = path.join(tmpBase, "link-cache-dentro");
    symlinkSync(proyecto, linkCacheDentro);
    await expect(medirFuerza({
      carpeta: proyecto, archivos: ["src/limites.ts"], raizTemporal: raizCopias, cache: path.join(linkCacheDentro, "sub"),
      aislamiento: false, paralelo: 1, tope: 6,
    })).rejects.toThrow(/caché no puede estar dentro/);

    // Ronda 1: puebla la caché
    const r1 = await medirFuerza({
      carpeta: proyecto, archivos: ["src/limites.ts"], raizTemporal: raizCopias, cache: dirCache,
      aislamiento: false, paralelo: 2, tope: 6, repeticionesBase: 1, plazoMs: 60_000,
    });
    expect(r1.huella.intacta).toBe(true);
    const a1 = r1.archivos[0]!;
    expect(a1.estado).toBe("medido");
    expect(a1.juzgadas).toBeGreaterThan(0);
    expect(a1.vivas).toBeGreaterThan(0);
    expect(r1.ejecuciones.mutantes).toBe(a1.total);
    expect(r1.cache).toMatchObject({ aciertos: 0, fallos: a1.total, guardados: a1.juzgadas });

    const roturas = a1.resultados.map((x) => x.rotura);

    // Ronda 2 (sin cambios): 100 % aciertos de caché, 0 ejecuciones de mutantes y veredictos idénticos
    const r2 = await medirFuerza({
      carpeta: proyecto, roturas, raizTemporal: raizCopias, cache: dirCache,
      aislamiento: false, paralelo: 2, repeticionesBase: 1, plazoMs: 60_000,
    });
    expect(r2.huella.intacta).toBe(true);
    expect(r2.ejecuciones.mutantes).toBe(0);
    expect(r2.ejecuciones.confirmaciones).toBe(0);
    expect(r2.cache).toMatchObject({ aciertos: a1.juzgadas, fallos: 0, guardados: 0 });
    expect(r2.archivos[0]!.atrapadas).toBe(a1.atrapadas);
    expect(r2.archivos[0]!.vivas).toBe(a1.vivas);

    // Ronda 2b (añadir un archivo de prueba NUEVO sin modificar `limites.test.ts`):
    // las roturas ya `atrapada` por `limites.test.ts` se certifican desde caché sin re-ejecutarlas,
    // mientras las `viva` SÍ se re-ejecutan y pasan a `atrapada`!
    await writeFile(path.join(proyecto, "pruebas/bordes-extra.test.ts"), [
      'import { describe, expect, it } from "vitest";',
      'import { dentro, signo } from "../src/limites.js";',
      'describe("bordes extra", () => {',
      '  it("cubre bordes exactos", () => {',
      '    expect(dentro(1, 1, 10)).toBe(true);',
      '    expect(dentro(10, 1, 10)).toBe(true);',
      '    expect(signo(1)).toBe(1);',
      '    expect(signo(-1)).toBe(-1);',
      '  });',
      '});',
      "",
    ].join("\n"));

    const r2b = await medirFuerza({
      carpeta: proyecto, roturas, raizTemporal: raizCopias, cache: dirCache,
      aislamiento: false, paralelo: 2, repeticionesBase: 1, plazoMs: 60_000,
    });
    expect(r2b.archivos[0]!.atrapadas).toBeGreaterThan(a1.atrapadas);
    expect(r2b.cache!.aciertos).toBe(a1.atrapadas); // las ya atrapadas NO se re-ejecutaron
    expect(r2b.ejecuciones.mutantes).toBe(a1.vivas); // solo se re-ejecutaron las vivas

    // Ronda 3 (debilitar `pruebas/limites.test.ts` y quitar `bordes-extra.test.ts`):
    // la caché se invalida por completo y detecta las roturas que dejan de atraparse (100 % exactitud)
    await rm(path.join(proyecto, "pruebas/bordes-extra.test.ts"), { force: true });
    await writeFile(path.join(proyecto, "pruebas/limites.test.ts"), [
      'import { describe, expect, it } from "vitest";',
      'import { dentro } from "../src/limites.js";',
      'describe("debilitada", () => {',
      '  it("solo comprueba tipo", () => { expect(typeof dentro(5, 1, 10)).toBe("boolean"); });',
      '});',
      "",
    ].join("\n"));

    const r3 = await medirFuerza({
      carpeta: proyecto, roturas, raizTemporal: raizCopias, cache: dirCache,
      aislamiento: false, paralelo: 2, repeticionesBase: 1, plazoMs: 60_000,
    });
    expect(r3.cache!.aciertos).toBe(0); // ningún falso acierto obsoleto
    expect(r3.ejecuciones.mutantes).toBe(roturas.length);
    expect(r3.archivos[0]!.atrapadas).toBe(0);
    expect(r3.archivos[0]!.vivas).toBe(roturas.length);

    // Verificar que la huella cambia si se edita una ayuda importada por efecto lateral (`import "./setup.js"`), un `.json`,
    // un archivo con `.d.ts` hermano, o el entorno/aislarHome
    await writeFile(path.join(proyecto, "pruebas/setup.ts"), "export const S = 1;\n");
    await writeFile(path.join(proyecto, "pruebas/setup.d.ts"), "export declare const S: number;\n");
    await writeFile(path.join(proyecto, "pruebas/fixture.json"), '{"v":1}\n');
    await writeFile(path.join(proyecto, "pruebas/limites.test.ts"), [
      'import "./setup.js";',
      'import fx from "./fixture.json";',
      'import { dentro } from "../src/limites.js";',
      "void fx; void dentro;",
      "",
    ].join("\n"));

    const hBase = await huellaPruebasDirectas(proyecto, "src/limites.ts", { entorno: { MODO: "a" }, aislarHome: true });
    // Editar `setup.ts` (importado sin `from` y con `setup.d.ts` al lado) DEBE cambiar la huella
    await writeFile(path.join(proyecto, "pruebas/setup.ts"), "export const S = 2;\n");
    const hSetup = await huellaPruebasDirectas(proyecto, "src/limites.ts", { entorno: { MODO: "a" }, aislarHome: true });
    expect(hSetup.huella).not.toBe(hBase.huella);
    // Editar `fixture.json` DEBE cambiar la huella
    await writeFile(path.join(proyecto, "pruebas/fixture.json"), '{"v":2}\n');
    const hJson = await huellaPruebasDirectas(proyecto, "src/limites.ts", { entorno: { MODO: "a" }, aislarHome: true });
    expect(hJson.huella).not.toBe(hSetup.huella);
    // Cambiar `entorno` o `aislarHome` DEBE cambiar `huellaBaseEntorno` y `huella`
    const hEnv = await huellaPruebasDirectas(proyecto, "src/limites.ts", { entorno: { MODO: "b" }, aislarHome: true });
    expect(hEnv.huellaBaseEntorno).not.toBe(hJson.huellaBaseEntorno);
    expect(hEnv.huella).not.toBe(hJson.huella);
    const hHome = await huellaPruebasDirectas(proyecto, "src/limites.ts", { entorno: { MODO: "b" }, aislarHome: false });
    expect(hHome.huellaBaseEntorno).not.toBe(hEnv.huellaBaseEntorno);
  }, 120_000);
});

// ------------------------------------------------------------------------------------------------ 3. Multi-casa Gemini CLI ACP / Google

describe("3. Soporte multi-casa Google / Gemini CLI oficial por ACP", () => {
  it("argumentosGeminiAcp construye --acp y rechaza inyección de flags en modelo", () => {
    expect(argumentosGeminiAcp()).toEqual(["--acp"]);
    expect(argumentosGeminiAcp("gemini-2.5-pro")).toEqual(["--acp", "--model", "gemini-2.5-pro"]);
    expect(() => argumentosGeminiAcp("--yolo")).toThrow(/no válido/);
    expect(() => argumentosGeminiAcp("gemini-2.5-pro; rm -rf /")).toThrow(/no válido/);
  });

  it("detectarGeminiAcp comprueba --acp de forma segura con --help (simulado y contra binario local si existe)", async () => {
    const ok = await detectarGeminiAcp({
      ejecutable: "/fake/gemini",
      ejecutar: async (_cmd, args) => {
        expect(args).toEqual(["--help"]);
        return { ok: true, salida: "  --acp  Starts the agent in ACP mode [boolean]\n" };
      },
    });
    expect(ok).toMatchObject({ disponible: true, soportaAcp: true, ejecutable: "/fake/gemini" });

    const sinAcp = await detectarGeminiAcp({
      ejecutable: "/fake/gemini-viejo",
      ejecutar: async () => ({ ok: true, salida: "Usage: gemini [options]\n  -p, --prompt\n" }),
    });
    expect(sinAcp).toMatchObject({ disponible: false, soportaAcp: false });

    const inexistente = await detectarGeminiAcp({ entorno: { PATH: "/no/existe/jamas" } });
    expect(inexistente).toMatchObject({ disponible: false, soportaAcp: false });

    // Si el binario oficial de Gemini CLI está presente en este equipo, comprobamos `--help` real sin tocar credenciales ni API
    const binLocal = "/home/usuario/.local/share/mise/installs/node/26/bin/gemini";
    if (existsSync(binLocal)) {
      const real = await detectarGeminiAcp({ ejecutable: binLocal });
      expect(real.disponible).toBe(true);
      expect(real.soportaAcp).toBe(true);
    }

    // dependenciasGeminiAcp monta ~/.gemini como carpeta de estado y usa `--acp`
    const deps = dependenciasGeminiAcp({
      ejecutable: "/usr/bin/gemini",
      modelo: "gemini-2.5-pro",
      sesion: crearSesionPrueba("s-gem"),
      carpeta: "/tmp/copia",
      politica: { decidir: () => ({ accion: "denegar", perfil: "solo-lectura", motivo: "solo prueba" }) },
      lanzador: lanzadorDirecto,
      entornoOrigen: { PATH: "/usr/bin:/bin", HOME: "/home/tester", GEMINI_API_KEY: "no-debe-pasar" },
    });
    expect(deps.argv).toEqual(["/usr/bin/gemini", "--acp"]);
    expect(deps.estado).toEqual(["/home/tester/.gemini"]);
    expect(deps.entorno["GEMINI_API_KEY"]).toBeUndefined();
  });

  it("casaDe, esquema de recibo, repartirIA y repartirLector soportan casa 'google' para gemini-cli/*", () => {
    expect(casaDe("gemini-cli/gemini-2.5-pro")).toBe("google");
    expect(casaDe("gemini-cli/gemini-2.5-flash")).toBe("google");
    expect(casaDe("google/gemini-2.5-pro")).toBe("google");

    // Recibo con intento de casa "google" cumple el esquema y verifica la huella
    const base = reciboSinHuellaDeEjemplo();
    const conGoogle = sellarRecibo({
      ...base,
      intentos: [
        ...base.intentos,
        {
          n: base.intentos.length + 1,
          tipo: "lector",
          modelo: "gemini-cli/gemini-2.5-pro",
          casa: "google",
          llamadas: 1,
          fichas: { entrada: 100, salida: 40, cacheLeida: 0, cacheEscrita: 0 },
          costeLista: { sinDato: true, motivo: "fuera de tabla" },
          costePagadoUSD: 0,
          duracionMs: 800,
          acabo: "ok",
        },
      ],
    });
    expect(validarRecibo(conGoogle)).toEqual({ ok: true, errores: [] });
    expect(verificarRecibo(conGoogle).valido).toBe(true);

    const claude: OpcionIA[] = ["haiku", "sonnet", "opus"].map((m) => ({ id: `claude-code/${m}` }));
    const gemini: OpcionIA[] = [
      { id: "gemini-cli/gemini-2.5-flash" },
      { id: "gemini-cli/gemini-2.5-pro" },
    ];

    // repartirIA: prefiere Claude para el bucle principal y agrupa Gemini CLI aparte (nunca en Modelos de pago)
    const rIA = repartirIA({ clase: "reforzar", disponibles: [...claude, ...gemini], modelo: "auto" });
    expect(rIA.elegida).toBe("claude-code/haiku");
    expect(rIA.descartadas.find((d) => d.id.startsWith("Gemini CLI"))?.ids).toEqual([
      "gemini-cli/gemini-2.5-flash",
      "gemini-cli/gemini-2.5-pro",
    ]);
    expect(rIA.descartadas.some((d) => d.id.startsWith("Modelos de pago"))).toBe(false);

    // repartirIA sin Claude ni OpenRouter gratis: usa Gemini CLI (pro primero)
    const rSoloGem = repartirIA({ clase: "reforzar", disponibles: gemini, modelo: "auto" });
    expect(rSoloGem.elegida).toBe("gemini-cli/gemini-2.5-pro");

    // repartirLector: pone Gemini CLI (otra casa: google) antes que el respaldo de misma casa de Claude
    const rLec = repartirLector({ autor: "claude-code/haiku", disponibles: [...claude, ...gemini], hayClaveOpenRouter: false });
    expect(rLec.candidatos[0]).toMatchObject({ id: "gemini-cli/gemini-2.5-pro", casa: "google", mismaCasa: false });
    expect(rLec.candidatos[1]).toMatchObject({ id: "gemini-cli/gemini-2.5-flash", casa: "google", mismaCasa: false });
    expect(rLec.candidatos[2]).toMatchObject({ id: "claude-code/sonnet", casa: "anthropic", mismaCasa: true });

    // Un autor de Gemini CLI nunca se lee a sí mismo; lectores de OTRA casa (Claude) van SIEMPRE delante de los de la misma casa (otro Gemini)
    const rAutGem = repartirLector({ autor: "gemini-cli/gemini-2.5-pro", disponibles: [...claude, ...gemini], hayClaveOpenRouter: false });
    expect(rAutGem.candidatos.some((c) => c.id === "gemini-cli/gemini-2.5-pro")).toBe(false);
    expect(rAutGem.descartados.find((d) => d.id === "gemini-cli/gemini-2.5-pro")?.porque).toMatch(/autor/);
    expect(rAutGem.candidatos[0]).toMatchObject({ id: "claude-code/sonnet", casa: "anthropic", mismaCasa: false });
    expect(rAutGem.candidatos.at(-1)).toMatchObject({ id: "gemini-cli/gemini-2.5-flash", casa: "google", mismaCasa: true });
    // Ningún candidato `mismaCasa: true` precede jamás a un `mismaCasa: false`
    const primerMismaCasa = rAutGem.candidatos.findIndex((c) => c.mismaCasa);
    const ultimoOtraCasa = rAutGem.candidatos.map((c) => c.mismaCasa).lastIndexOf(false);
    expect(ultimoOtraCasa).toBeLessThan(primerMismaCasa);

    // Aislamiento de modelos de ensayo: `falso:*` nunca dispara Gemini CLI
    const rFalso = repartirLector({ autor: "falso:nota", disponibles: [{ id: "falso:nota" }, { id: "falso:lec" }, ...gemini], hayClaveOpenRouter: false });
    expect(rFalso.candidatos).toEqual([{ id: "falso:lec", casa: "falso", mismaCasa: true, motivo: "modelo de ensayo" }]);
  });
});

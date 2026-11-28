// Ayudas de las pruebas de «dirigir»: un proyecto pequeño con pruebas flojas, IAs de ensayo guionadas y un lector de mentira.
// Nada de esto gasta nada ni sale a la red.
import { tmpdir } from "node:os";
import path from "node:path";
import type { Guion } from "../../src/falsos/index.js";
import type { Llamador, RespuestaLlamada } from "../../src/dirigir/lector.js";
import { fabricaFalsa } from "../../src/servidor/index.js";
import { escribirTodo, repoTemporal, temporal, temporalVisible } from "./temporales.js";

export const RAIZ_DIRIGIR_PRUEBAS = process.env["ESME_DIRIGIR_PRUEBAS"] ?? path.join(tmpdir(), "esme-dirigir-pruebas");

export const LIMITES_JS = [
  "export function dentro(x, min, max) {",
  "  return x >= min && x <= max;",
  "}",
  "export function signo(x) {",
  "  if (x > 0) return 1;",
  "  if (x < 0) return -1;",
  "  return 0;",
  "}",
  "",
].join("\n");

/** Pasan, y no miran los bordes. */
export const PRUEBAS_FLOJAS_JS = [
  "import test from \"node:test\";",
  "import assert from \"node:assert/strict\";",
  "import { dentro, signo } from \"./limites.js\";",
  "test(\"dentro\", () => { assert.equal(dentro(5, 1, 10), true); assert.equal(dentro(0, 1, 10), false); assert.equal(dentro(11, 1, 10), false); });",
  "test(\"signo\", () => { assert.equal(signo(5), 1); assert.equal(signo(-5), -1); assert.equal(signo(0), 0); });",
  "",
].join("\n");

/** Los bordes: atrapan lo que las flojas dejaban vivo. */
export const PRUEBAS_BORDES_JS = [
  "import test from \"node:test\";",
  "import assert from \"node:assert/strict\";",
  "import { dentro, signo } from \"./limites.js\";",
  "test(\"bordes de dentro\", () => { assert.equal(dentro(1, 1, 10), true); assert.equal(dentro(10, 1, 10), true); assert.equal(dentro(5, 1, 10), true); assert.equal(dentro(0, 1, 10), false); assert.equal(dentro(11, 1, 10), false); assert.equal(dentro(5, 10, 1), false); });",
  "test(\"bordes de signo\", () => { assert.equal(signo(1), 1); assert.equal(signo(-1), -1); assert.equal(signo(0), 0); assert.equal(signo(100), 1); assert.equal(signo(-100), -1); });",
  "",
].join("\n");

/** Un poco más que las flojas, pero que sigue sin atrapar casi nada nuevo. */
export const PRUEBAS_UN_POCO_JS = [
  "import test from \"node:test\";",
  "import assert from \"node:assert/strict\";",
  "import { dentro } from \"./limites.js\";",
  "test(\"dentro otra vez\", () => { assert.equal(dentro(6, 1, 10), true); });",
  "",
].join("\n");

export async function proyectoLimites(extra: Record<string, string> = {}): Promise<string> {
  return repoTemporal({
    "package.json": JSON.stringify({ name: "limites", private: true, type: "module", scripts: { test: "node --test" } }),
    "limites.js": LIMITES_JS,
    "limites.test.js": PRUEBAS_FLOJAS_JS,
    ...extra,
  });
}

/** El mismo proyecto, pero sin repositorio git (la copia es de «carpeta»). */
export async function proyectoLimitesSinGit(): Promise<string> {
  const d = await temporal("esme-sin-git-");
  await escribirTodo(d, {
    "package.json": JSON.stringify({ name: "limites", private: true, type: "module", scripts: { test: "node --test" } }),
    "limites.js": LIMITES_JS, "limites.test.js": PRUEBAS_FLOJAS_JS,
  });
  return d;
}

export type Paso = { readonly archivos?: Record<string, string | undefined>; readonly final?: string };

const ultimoUsuario = (p: Parameters<Guion>[0]) => { const m = p.mensajes.at(-1); return m?.rol === "usuario" ? (m as { texto: string }).texto : undefined; };

/**
 * Un guion de IA: cuando recibe una instrucción nueva, `decidir(texto, nº de instrucción)` dice qué archivos escribe; en cuanto
 * ve el resultado de sus escrituras, contesta con su texto final.
 */
export function guionDe(decidir: (instruccion: string, n: number) => Paso, visto: string[] = []): Guion {
  let n = 0;
  let final = "Listo.";
  return (p) => {
    const u = ultimoUsuario(p);
    if (u === undefined) return { texto: final };
    visto.push(u);
    const paso = decidir(u, ++n);
    final = paso.final ?? "Listo.";
    const archivos = Object.entries(paso.archivos ?? {}).filter((x): x is [string, string] => x[1] !== undefined);
    if (archivos.length === 0) return { texto: final };
    return { texto: "Escribo.", llamadas: archivos.map(([ruta, contenido], i) => ({ id: `w${n}-${i}`, herramienta: "escribir", parametros: { path: ruta, content: contenido } })) };
  };
}

export const fabricaDe = (guiones: Record<string, Guion>) => fabricaFalsa(guiones);

const respuesta = (texto: string, extra: Partial<RespuestaLlamada> = {}): RespuestaLlamada => ({ texto, llamadas: 1, uso: { entrada: 800, salida: 60, cacheLeida: 0, cacheEscrita: 0 }, costePagadoUSD: 0, ms: 30, ...extra });

/** Un lector de mentira: contesta lo que diga `contestar(nº de lectura, pregunta)`. */
export function lectorDeMentira(contestar: (n: number, pregunta: string, modelo: string) => string | { error: string }, vistos: { modelo: string; pregunta: string }[] = []): Llamador {
  let n = 0;
  return async (modelo, pregunta) => {
    vistos.push({ modelo, pregunta });
    const r = contestar(++n, pregunta, modelo);
    return typeof r === "string" ? respuesta(r) : { ...respuesta(""), error: r.error };
  };
}
export const SIN_OBJECIONES = JSON.stringify({ objeciones: [], equivalentes: [] });

export async function datosDePrueba(): Promise<{ datos: string; home: string }> {
  return { datos: await temporalVisible("esme-dir-datos-"), home: await temporal("esme-dir-home-") };
}

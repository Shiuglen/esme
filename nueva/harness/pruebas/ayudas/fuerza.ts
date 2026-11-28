// Ayudas de las pruebas de la fuerza del verde: carpetas de prueba y proyectos pequeños para medir.
// Todo se crea bajo una sola raíz (`ESME_FUERZA_PRUEBAS`, o una carpeta propia del temporal del sistema) y se borra al acabar.
import { mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";
import { escribirTodo } from "./temporales.js";

export const RAIZ_PRUEBAS_FUERZA = process.env["ESME_FUERZA_PRUEBAS"] ?? path.join(tmpdir(), "esme-fuerza-pruebas");
/** Donde el motor deja sus copias de medición mientras se prueba. */
export const RAIZ_COPIAS_FUERZA = path.join(RAIZ_PRUEBAS_FUERZA, "copias");

const creadas: string[] = [];
afterAll(async () => { for (const d of creadas.splice(0)) await rm(d, { recursive: true, force: true }); });

export async function carpetaDePrueba(prefijo = "f-"): Promise<string> {
  await mkdir(RAIZ_PRUEBAS_FUERZA, { recursive: true });
  const d = await mkdtemp(path.join(RAIZ_PRUEBAS_FUERZA, prefijo));
  creadas.push(d);
  return d;
}

/** Lo que hay en la raíz de copias (vacía = el motor limpió). */
export async function copiasQueQuedan(): Promise<string[]> {
  return readdir(RAIZ_COPIAS_FUERZA).catch(() => [] as string[]);
}

/** El `node_modules` del propio harness: lo tiene vitest. Los proyectos de prueba lo enlazan en vez de instalar nada. */
export const NODE_MODULES_DEL_HARNESS = path.resolve(import.meta.dirname, "..", "..", "node_modules");

/** Un proyecto con vitest: `src/limites.ts` y sus pruebas. Devuelve la carpeta. */
export async function proyectoVitest(extra: Record<string, string> = {}, prefijo = "vt-"): Promise<string> {
  const d = await carpetaDePrueba(prefijo);
  await escribirTodo(d, {
    "package.json": JSON.stringify({ name: "p", private: true, type: "module", scripts: { test: "vitest run" } }),
    "src/limites.ts": LIMITES,
    "pruebas/limites.test.ts": PRUEBAS_FLOJAS,
    ...extra,
  });
  await dependenciasDelHarness(d);
  return d;
}

/**
 * `node_modules` de un proyecto de prueba: una carpeta con un enlace por cada paquete del harness (no se instala nada), y las
 * cachés de vitest como carpetas VACÍAS y propias: así una escritura en `node_modules/.vite` de la carpeta real se vería en su huella.
 */
export async function dependenciasDelHarness(proyecto: string): Promise<void> {
  const nm = path.join(proyecto, "node_modules");
  await mkdir(nm, { recursive: true });
  const propias = new Set([".vite", ".vite-temp", ".vitest-cache", ".cache"]);
  for (const e of await readdir(NODE_MODULES_DEL_HARNESS)) {
    if (propias.has(e)) await mkdir(path.join(nm, e), { recursive: true });
    else await symlink(path.join(NODE_MODULES_DEL_HARNESS, e), path.join(nm, e));
  }
}

export const LIMITES = [
  "export function dentro(x: number, min: number, max: number): boolean {",
  "  return x >= min && x <= max;",
  "}",
  "export function signo(x: number): number {",
  "  if (x > 0) return 1;",
  "  if (x < 0) return -1;",
  "  return 0;",
  "}",
  "",
].join("\n");

/** Pruebas «verdes pero flojas»: pasan, y no miran los bordes. */
export const PRUEBAS_FLOJAS = [
  "import { describe, expect, it } from \"vitest\";",
  "import { dentro, signo } from \"../src/limites.js\";",
  "describe(\"limites\", () => {",
  "  it(\"dentro\", () => { expect(dentro(5, 1, 10)).toBe(true); expect(dentro(0, 1, 10)).toBe(false); expect(dentro(11, 1, 10)).toBe(false); });",
  "  it(\"signo\", () => { expect(signo(5)).toBe(1); expect(signo(-5)).toBe(-1); expect(signo(0)).toBe(0); });",
  "});",
  "",
].join("\n");

/** Las mismas pruebas con los bordes: atrapan lo que las flojas dejaban vivo. */
export const PRUEBAS_FUERTES = PRUEBAS_FLOJAS.replace(
  /\}\);\n$/,
  "  it(\"bordes\", () => { expect(dentro(1, 1, 10)).toBe(true); expect(dentro(10, 1, 10)).toBe(true); expect(signo(1)).toBe(1); expect(signo(-1)).toBe(-1); });\n});\n",
);

/** Un proyecto sin vitest: `node --test` con `package.json` (la orden de prueba la deduce el detector del motor). */
export async function proyectoNodeTest(prefijo = "nt-"): Promise<string> {
  const d = await carpetaDePrueba(prefijo);
  await escribirTodo(d, {
    "package.json": JSON.stringify({ name: "n", private: true, type: "module", scripts: { test: "node --test" } }),
    "suma.js": [
      "export function suma(a, b) {",
      "  return a + b;",
      "}",
      "export function esPositivo(x) {",
      "  return x > 0;",
      "}",
      "",
    ].join("\n"),
    "suma.test.js": [
      "import test from \"node:test\";",
      "import assert from \"node:assert/strict\";",
      "import { suma, esPositivo } from \"./suma.js\";",
      "test(\"suma\", () => { assert.equal(suma(2, 3), 5); });",
      "test(\"esPositivo\", () => { assert.equal(esPositivo(5), true); assert.equal(esPositivo(-5), false); });",
      "",
    ].join("\n"),
  });
  return d;
}

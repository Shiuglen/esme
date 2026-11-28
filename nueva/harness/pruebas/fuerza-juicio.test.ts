// La fuerza del verde, parte 4: cómo se juzga UNA rotura (atrapada, viva o sin juzgar), con un corredor de mentira (sin procesos).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { aplicarRotura, candidatasRotura, juzgarRotura, type Corredor, type Ejecucion } from "../src/fuerza/index.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";

const ORIGINAL = "export const f = (x: number) => x > 3;\n";
const ARCHIVO = "src/a.ts";
const ctx = { copia: { indice: 0, raiz: "", proyecto: "", tmp: "", home: "" }, plazoMs: 1000, entorno: {}, trabajadores: 1 };
const e = (estado: Ejecucion["estado"], fallos: string[] = []): Ejecucion => ({ estado, fallos, ficheros: fallos.map((f) => f.split("::")[0]!), pruebas: 3, ms: 1, ...(estado === "no-compila" ? { detalle: "SyntaxError" } : {}) });

type Llamada = { tipo: "correr" | "repetir"; parar: boolean | undefined; archivo: string };

async function preparar(...respuestas: (Ejecucion | Error)[]) {
  const d = await carpetaDePrueba("juicio-");
  await mkdir(path.join(d, "src"), { recursive: true });
  await writeFile(path.join(d, ARCHIVO), ORIGINAL);
  const copia = { ...ctx.copia, proyecto: d };
  const llamadas: Llamada[] = [];
  let i = 0;
  const siguiente = async (tipo: Llamada["tipo"], parar?: boolean): Promise<Ejecucion> => {
    llamadas.push({ tipo, parar, archivo: await readFile(path.join(d, ARCHIVO), "utf8") });
    const r = respuestas[i++];
    if (r instanceof Error) throw r;
    return r ?? e("paso");
  };
  const corredor: Corredor = { nombre: "vitest-relacionadas", correr: (_a, _c, o) => siguiente("correr", o?.parar), repetir: () => siguiente("repetir") };
  const rotura = candidatasRotura(ORIGINAL, ARCHIVO).find((r) => r.operador === "> por >=")!;
  const cuenta = { base: 0, mutantes: 0, confirmaciones: 0 };
  const juzgar = (apartadas: string[] = []) => juzgarRotura(corredor, copia, rotura, ORIGINAL, new Set(apartadas), { ...ctx, copia }, cuenta);
  const restaurado = async () => (await readFile(path.join(d, ARCHIVO), "utf8")) === ORIGINAL;
  return { juzgar, llamadas, cuenta, rotura, restaurado };
}

describe("juzgar una rotura", () => {
  it("todo pasa con la rotura puesta: VIVA", async () => {
    const p = await preparar(e("paso"));
    expect(await p.juzgar()).toMatchObject({ estado: "viva" });
    expect(p.llamadas).toHaveLength(1);
    expect(p.llamadas[0]!.archivo).toBe(aplicarRotura(ORIGINAL, p.rotura)); // se probó con la rotura puesta
    expect(await p.restaurado()).toBe(true);
    expect(p.cuenta).toEqual({ base: 0, mutantes: 1, confirmaciones: 0 });
  });
  it("algo falla y al repetirlo vuelve a fallar: ATRAPADA, con las pruebas que cayeron; la rotura seguía puesta al repetir", async () => {
    const f = "pruebas/a.test.ts::a bordes";
    const p = await preparar(e("fallo", [f]), e("fallo", [f]));
    const r = await p.juzgar();
    expect(r).toMatchObject({ estado: "atrapada", pruebasQueFallaron: [f] });
    expect(p.llamadas.map((l) => l.tipo)).toEqual(["correr", "repetir"]);
    expect(p.llamadas[0]!.parar).toBe(true); // la primera vez se para en el primer fallo
    expect(p.llamadas[1]!.archivo).toBe(aplicarRotura(ORIGINAL, p.rotura));
    expect(await p.restaurado()).toBe(true);
    expect(p.cuenta).toEqual({ base: 0, mutantes: 1, confirmaciones: 1 });
  });
  it("falla una vez y al repetirlo no: SIN JUZGAR por inestable (no se cuenta como atrapada)", async () => {
    const p = await preparar(e("fallo", ["pruebas/a.test.ts::x"]), e("paso"));
    expect(await p.juzgar()).toMatchObject({ estado: "sin-juzgar", motivo: "inestable" });
    expect(await p.restaurado()).toBe(true);
  });
  it("si solo falla una prueba apartada, se corre otra vez entera (sin parar) antes de decidir", async () => {
    const apartada = "pruebas/a.test.ts::inestable";
    const p = await preparar(e("fallo", [apartada]), e("paso"));
    expect(await p.juzgar([apartada])).toMatchObject({ estado: "viva" });
    expect(p.llamadas.map((l) => [l.tipo, l.parar])).toEqual([["correr", true], ["correr", undefined]]);
    // y si en la segunda cae otra prueba que no está apartada, se confirma esa
    const q = await preparar(e("fallo", [apartada]), e("fallo", [apartada, "pruebas/a.test.ts::buena"]), e("fallo", ["pruebas/a.test.ts::buena"]));
    expect(await q.juzgar([apartada])).toMatchObject({ estado: "atrapada", pruebasQueFallaron: ["pruebas/a.test.ts::buena"] });
  });
  it.each([
    ["no-compila", "no-compila"], ["tiempo", "tiempo"], ["sin-pruebas", "sin-pruebas"], ["error", "error"], ["interrumpida", "interrumpida"],
  ] as const)("una ejecución «%s» deja la rotura sin juzgar (%s) y restaura el archivo", async (estado, motivo) => {
    const p = await preparar(e(estado));
    expect(await p.juzgar()).toMatchObject({ estado: "sin-juzgar", motivo });
    expect(p.llamadas).toHaveLength(1);
    expect(await p.restaurado()).toBe(true);
  });
  it("si el corredor revienta, la rotura queda sin juzgar (error) y el archivo se restaura", async () => {
    const p = await preparar(new Error("se cayó el corredor"));
    expect(await p.juzgar()).toMatchObject({ estado: "sin-juzgar", motivo: "error", detalle: "se cayó el corredor" });
    expect(await p.restaurado()).toBe(true);
  });
});

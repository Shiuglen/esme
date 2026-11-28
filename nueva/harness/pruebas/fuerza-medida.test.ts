// La fuerza del verde, parte 2: la estadística (Wilson), la huella de una carpeta y la comparación de dos medidas.
import { mkdir, rm, symlink, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compararMedidas, evaluarListon, huellaCarpeta, intervaloWilson, resumirArchivo,
  type ResultadoRotura, type Rotura,
} from "../src/fuerza/index.js";
import { escribirTodo } from "./ayudas/temporales.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";

describe("intervalo de Wilson al 95 %", () => {
  it("4 de 9 no es «44 %»: es de 19 % a 73 %", () => {
    const w = intervaloWilson(4, 9);
    expect(w.bajo).toBeCloseTo(0.189, 2);
    expect(w.alto).toBeCloseTo(0.733, 2);
  });
  it("7 de 8", () => {
    const w = intervaloWilson(7, 8);
    expect(w.bajo).toBeCloseTo(0.529, 2);
    expect(w.alto).toBeCloseTo(0.978, 2);
  });
  it("los extremos: nunca sale de [0, 1] y con 0 casos no dice nada", () => {
    expect(intervaloWilson(0, 0)).toEqual({ bajo: 0, alto: 1 });
    const todo = intervaloWilson(30, 30);
    expect(todo.alto).toBeCloseTo(1, 10);
    expect(todo.bajo).toBeCloseTo(0.886, 2);
    const nada = intervaloWilson(0, 30);
    expect(nada.bajo).toBeCloseTo(0, 10);
    expect(nada.alto).toBeCloseTo(0.114, 2);
  });
  it("más casos, intervalo más estrecho con la misma proporción", () => {
    const a = intervaloWilson(5, 10), b = intervaloWilson(50, 100);
    expect(b.alto - b.bajo).toBeLessThan(a.alto - a.bajo);
  });
  it("rechaza lo que no tiene sentido", () => {
    expect(() => intervaloWilson(5, 3)).toThrow();
    expect(() => intervaloWilson(-1, 3)).toThrow();
    expect(() => intervaloWilson(1.5, 3)).toThrow();
  });
});

const rotura = (n: number, archivo = "a.ts", operador: Rotura["operador"] = "< por <="): Rotura => ({
  id: `${archivo}#${operador}#${n}#0`, archivo, linea: n, columna: 1, operador, antes: `x < ${n}`, despues: `x <= ${n}`,
});
const res = (r: Rotura, estado: ResultadoRotura["estado"], motivo?: ResultadoRotura["motivo"]): ResultadoRotura => ({ rotura: r, estado, ...(motivo ? { motivo } : {}), ms: 5 });

describe("resumen por archivo", () => {
  it("cuenta atrapadas, vivas y sin juzgar; el porcentaje es sobre las juzgadas; las vivas se listan", () => {
    const rs = [res(rotura(1), "atrapada"), res(rotura(2), "atrapada"), res(rotura(3), "viva"), res(rotura(4), "sin-juzgar", "no-compila")];
    const m = resumirArchivo("a.ts", rs);
    expect(m).toMatchObject({ archivo: "a.ts", total: 4, atrapadas: 2, vivas: 1, sinJuzgar: 1, juzgadas: 3 });
    expect(m.porcentaje).toBeCloseTo(2 / 3, 10);
    expect(m.intervalo.bajo).toBeCloseTo(intervaloWilson(2, 3).bajo, 10);
    expect(m.listaVivas.map((r) => r.linea)).toEqual([3]);
    expect(m.sinJuzgarPorMotivo).toEqual({ "no-compila": 1 });
  });
  it("sin ninguna juzgada no hay porcentaje (no se inventa un cero)", () => {
    const m = resumirArchivo("a.ts", [res(rotura(1), "sin-juzgar", "tiempo")]);
    expect(m.porcentaje).toBeNull();
    expect(m.intervalo).toEqual({ bajo: 0, alto: 1 });
  });
});

describe("el listón", () => {
  const medida = (atrapadas: number, vivas: number) => ({
    archivos: [resumirArchivo("a.ts", [
      ...Array.from({ length: atrapadas }, (_, i) => res(rotura(i), "atrapada")),
      ...Array.from({ length: vivas }, (_, i) => res(rotura(100 + i), "viva")),
    ])],
  });
  it("llega, llega sin margen (el punto lo pasa pero el intervalo no) o no llega", () => {
    expect(evaluarListon(medida(60, 2), 0.8).archivos[0]!.veredicto).toBe("llega"); // 97 %, cota 89 %
    expect(evaluarListon(medida(4, 1), 0.8).archivos[0]!.veredicto).toBe("llega-sin-margen"); // 80 %, cota 38 %
    expect(evaluarListon(medida(4, 5), 0.8).archivos[0]!.veredicto).toBe("no-llega");
    expect(evaluarListon({ archivos: [resumirArchivo("a.ts", [])] }, 0.8).archivos[0]!.veredicto).toBe("sin-medir");
  });
  it("el global solo llega si llegan todos los archivos medidos y no hay ninguno sin medir", () => {
    const bueno = resumirArchivo("a.ts", Array.from({ length: 30 }, (_, i) => res(rotura(i), "atrapada")));
    const malo = resumirArchivo("b.ts", [res(rotura(1, "b.ts"), "atrapada"), res(rotura(2, "b.ts"), "viva")]);
    expect(evaluarListon({ archivos: [bueno] }, 0.8).global).toBe("llega");
    expect(evaluarListon({ archivos: [bueno, malo] }, 0.8).global).toBe("no-llega");
    expect(evaluarListon({ archivos: [bueno, resumirArchivo("c.ts", [])] }, 0.8).global).toBe("sin-medir");
  });
});

describe("comparar dos medidas sobre las MISMAS roturas", () => {
  const a = rotura(1), b = rotura(2), c = rotura(3), d = rotura(4);
  const antes = { archivos: [resumirArchivo("a.ts", [res(a, "viva"), res(b, "atrapada"), res(c, "viva"), res(d, "sin-juzgar", "tiempo")])] };

  it("dice cuáles pasaron de vivas a atrapadas y cuánto subió la nota", () => {
    const despues = { archivos: [resumirArchivo("a.ts", [res(a, "atrapada"), res(b, "atrapada"), res(c, "viva"), res(d, "atrapada")])] };
    const cmp = compararMedidas(antes, despues);
    expect(cmp.pasaronAAtrapadas.map((r) => r.id)).toEqual([a.id]);
    expect(cmp.siguenVivas.map((r) => r.id)).toEqual([c.id]);
    expect(cmp.seRompieron).toEqual([]);
    expect(cmp.comunes).toBe(3); // d estaba sin juzgar antes: no cuenta como comparable
    expect(cmp.porcentajeAntes).toBeCloseTo(1 / 3, 10);
    expect(cmp.porcentajeDespues).toBeCloseTo(2 / 3, 10);
    expect(cmp.mejora).toBeCloseTo(1 / 3, 10);
    expect(cmp.porArchivo[0]).toMatchObject({ archivo: "a.ts", comunes: 3, atrapadasAntes: 1, atrapadasDespues: 2 });
  });
  it("avisa de lo que empeoró (atrapada antes, viva ahora) y de las roturas que solo hay en una de las medidas", () => {
    const e = rotura(5);
    const despues = { archivos: [resumirArchivo("a.ts", [res(a, "viva"), res(b, "viva"), res(c, "viva"), res(e, "atrapada")])] };
    const cmp = compararMedidas(antes, despues);
    expect(cmp.seRompieron.map((r) => r.id)).toEqual([b.id]);
    expect(cmp.pasaronAAtrapadas).toEqual([]);
    expect(cmp.soloEnDespues.map((r) => r.id)).toEqual([e.id]);
    expect(cmp.soloEnAntes.map((r) => r.id)).toEqual([d.id]);
    expect(cmp.mejora).toBeLessThan(0);
  });
  it("sin roturas en común no inventa una mejora", () => {
    const cmp = compararMedidas(antes, { archivos: [resumirArchivo("z.ts", [res(rotura(1, "z.ts"), "atrapada")])] });
    expect(cmp.comunes).toBe(0);
    expect(cmp.mejora).toBeNull();
    expect(cmp.porcentajeAntes).toBeNull();
  });
});

describe("huella de una carpeta", () => {
  it("es igual si no cambia nada y cambia con cualquier cambio: contenido, archivo nuevo, borrado, permisos, enlace", async () => {
    const d = await carpetaDePrueba("huella-");
    await escribirTodo(d, { "a.txt": "uno", "sub/b.txt": "dos", "sub/hondo/c.txt": "tres" });
    await symlink("a.txt", path.join(d, "enlace"));
    const h0 = await huellaCarpeta(d);
    expect((await huellaCarpeta(d)).sha256).toBe(h0.sha256);
    expect(h0.entradas).toBeGreaterThanOrEqual(6);

    await writeFile(path.join(d, "a.txt"), "uno!");
    const h1 = await huellaCarpeta(d);
    expect(h1.sha256).not.toBe(h0.sha256);
    await writeFile(path.join(d, "a.txt"), "uno");
    expect((await huellaCarpeta(d)).sha256).toBe(h0.sha256);

    await writeFile(path.join(d, "nuevo.txt"), "");
    expect((await huellaCarpeta(d)).sha256).not.toBe(h0.sha256);
    await rm(path.join(d, "nuevo.txt"));
    expect((await huellaCarpeta(d)).sha256).toBe(h0.sha256);

    await chmod(path.join(d, "a.txt"), 0o755);
    expect((await huellaCarpeta(d)).sha256).not.toBe(h0.sha256);
    await chmod(path.join(d, "a.txt"), 0o644);

    await rm(path.join(d, "enlace"));
    await symlink("sub/b.txt", path.join(d, "enlace"));
    expect((await huellaCarpeta(d)).sha256).not.toBe(h0.sha256);
  });
  it("en node_modules y .git mira nombres y tamaños (no lee el contenido) pero un archivo nuevo ahí también cuenta", async () => {
    const d = await carpetaDePrueba("huella-nm-");
    await escribirTodo(d, { "a.txt": "x", "node_modules/p/index.js": "1", ".git/HEAD": "ref" });
    const h0 = await huellaCarpeta(d);
    await mkdir(path.join(d, "node_modules", ".vite"), { recursive: true });
    await writeFile(path.join(d, "node_modules", ".vite", "cache.json"), "{}");
    expect((await huellaCarpeta(d)).sha256).not.toBe(h0.sha256);
  });
});

// Lo que hace falta para medir un cambio sin tocar la carpeta real: la carpeta «real con el cambio puesto», las líneas que el cambio
// tocó, los textos de antes y después, devolver un archivo a como estaba, y la fuerza sin contar lo que dos IAs dan por equivalente.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { archivosPocoFiables, estadisticasDeParche, fuerzaAjustada, leerCambios, limiteDeEquivalentes, prepararCarpetaConCambio, rangosDeParche, restaurarDeLaReal } from "../src/dirigir/medicion.js";
import { huellaCarpeta, type MedidaFuerza, type ResultadoRotura, type Rotura } from "../src/fuerza/index.js";
import { escribirTodo } from "./ayudas/temporales.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";

const PARCHE = [
  "diff --git a/src/a.ts b/src/a.ts", "index 111..222 100644", "--- a/src/a.ts", "+++ b/src/a.ts",
  "@@ -1,3 +1,5 @@", " uno", "+dos", "+tres", " cuatro", "-cinco", "+cinco bis",
  "@@ -20,2 +22,3 @@", " x", "+nueva", " y",
  "diff --git a/b.txt b/b.txt", "new file mode 100644", "--- /dev/null", "+++ b/b.txt", "@@ -0,0 +1,2 @@", "+a", "+b",
  "diff --git a/c.ts b/c.ts", "deleted file mode 100644", "--- a/c.ts", "+++ /dev/null", "@@ -1,2 +0,0 @@", "-a", "-b", "",
].join("\n");

describe("lo que dice un parche", () => {
  it("las líneas que entran, por archivo, como rangos (las que el cambio tocó)", () => {
    const r = rangosDeParche(PARCHE);
    expect(r["src/a.ts"]).toEqual([{ desde: 2, hasta: 3 }, { desde: 5, hasta: 5 }, { desde: 23, hasta: 23 }]);
    expect(r["b.txt"]).toEqual([{ desde: 1, hasta: 2 }]);
    expect(r["c.ts"]).toBeUndefined();
  });
  it("cuántas líneas entran y salen, por archivo y en total", () => {
    const e = estadisticasDeParche(PARCHE);
    expect(e.archivos).toEqual([{ ruta: "src/a.ts", anadidas: 4, quitadas: 1 }, { ruta: "b.txt", anadidas: 2, quitadas: 0 }, { ruta: "c.ts", anadidas: 0, quitadas: 2 }]);
    expect(e.anadidas).toBe(6);
    expect(e.quitadas).toBe(3);
  });
});

describe("la carpeta real con el cambio puesto", () => {
  it("copia la real, enlaza las dependencias, pone lo añadido y lo cambiado, quita lo borrado, y no toca la real", async () => {
    const real = await carpetaDePrueba("real-");
    await escribirTodo(real, { "src/a.ts": "viejo\n", "src/borrar.ts": "x\n", "LEEME.md": "hola\n", "node_modules/dep/i.js": "dep\n", ".git/config": "[x]\n" });
    const copia = await carpetaDePrueba("copia-");
    await escribirTodo(copia, { "src/a.ts": "nuevo\n", "pruebas/a.test.ts": "t\n", "LEEME.md": "hola\n" });
    const antes = await huellaCarpeta(real);
    const destino = path.join(await carpetaDePrueba("stage-"), "proyecto");
    await prepararCarpetaConCambio({ carpetaReal: real, copiaRuta: copia, diferencias: [{ ruta: "src/a.ts", tipo: "modificado" }, { ruta: "pruebas/a.test.ts", tipo: "anadido" }, { ruta: "src/borrar.ts", tipo: "borrado" }], destino });
    expect(await readFile(path.join(destino, "src/a.ts"), "utf8")).toBe("nuevo\n");
    expect(await readFile(path.join(destino, "pruebas/a.test.ts"), "utf8")).toBe("t\n");
    await expect(stat(path.join(destino, "src/borrar.ts"))).rejects.toThrow();
    expect(await readFile(path.join(destino, "LEEME.md"), "utf8")).toBe("hola\n");
    expect(await readFile(path.join(destino, "node_modules/dep/i.js"), "utf8")).toBe("dep\n"); // enlazado a la real
    await expect(stat(path.join(destino, ".git"))).rejects.toThrow();
    expect((await huellaCarpeta(real)).sha256).toBe(antes.sha256);
    expect(await readFile(path.join(real, "src/a.ts"), "utf8")).toBe("viejo\n");
  });

  it("no acepta un destino dentro de la carpeta real", async () => {
    const real = await carpetaDePrueba("real-");
    await escribirTodo(real, { "a.txt": "x" });
    await expect(prepararCarpetaConCambio({ carpetaReal: real, copiaRuta: real, diferencias: [], destino: path.join(real, "dentro") })).rejects.toThrow(/dentro/);
  });
});

describe("leerCambios y restaurarDeLaReal", () => {
  it("lee el antes (de la real) y el después (de la copia); lo borrado no tiene después", async () => {
    const real = await carpetaDePrueba("real-");
    await escribirTodo(real, { "src/a.ts": "viejo\n", "src/b.ts": "b\n" });
    const copia = await carpetaDePrueba("copia-");
    await escribirTodo(copia, { "src/a.ts": "nuevo\n", "nueva.test.ts": "t\n" });
    const c = await leerCambios({ carpetaReal: real, copiaRuta: copia, diferencias: [{ ruta: "src/a.ts", tipo: "modificado" }, { ruta: "nueva.test.ts", tipo: "anadido" }, { ruta: "src/b.ts", tipo: "borrado" }] });
    expect(c).toEqual([
      { ruta: "src/a.ts", tipo: "modificado", antes: "viejo\n", despues: "nuevo\n" },
      { ruta: "nueva.test.ts", tipo: "anadido", despues: "t\n" },
      { ruta: "src/b.ts", tipo: "borrado", antes: "b\n" },
    ]);
  });

  it("devuelve a su estado lo modificado o borrado y quita lo añadido, solo en la copia", async () => {
    const real = await carpetaDePrueba("real-");
    await escribirTodo(real, { "src/a.ts": "viejo\n", "src/b.ts": "b\n" });
    const copia = await carpetaDePrueba("copia-");
    await escribirTodo(copia, { "src/a.ts": "nuevo\n", "nueva.ts": "t\n" });
    const antes = await huellaCarpeta(real);
    await restaurarDeLaReal({ carpetaReal: real, copiaRuta: copia, diferencias: [{ ruta: "src/a.ts", tipo: "modificado" }, { ruta: "nueva.ts", tipo: "anadido" }, { ruta: "src/b.ts", tipo: "borrado" }] });
    expect(await readFile(path.join(copia, "src/a.ts"), "utf8")).toBe("viejo\n");
    expect(await readFile(path.join(copia, "src/b.ts"), "utf8")).toBe("b\n");
    await expect(stat(path.join(copia, "nueva.ts"))).rejects.toThrow();
    expect((await huellaCarpeta(real)).sha256).toBe(antes.sha256);
  });

  it("nunca sale de la copia: una ruta con «..» se ignora", async () => {
    const base = await carpetaDePrueba("base-");
    const real = path.join(base, "real");
    const copia = path.join(base, "copia");
    await escribirTodo(base, { "decoy.txt": "no tocar", "real/a.txt": "x", "copia/a.txt": "x" });
    await restaurarDeLaReal({ carpetaReal: real, copiaRuta: copia, diferencias: [{ ruta: "../decoy.txt", tipo: "anadido" }, { ruta: "/etc/passwd", tipo: "anadido" }] });
    expect(await readFile(path.join(base, "decoy.txt"), "utf8")).toBe("no tocar");
  });
});

// ---- la fuerza sin contar lo equivalente ------------------------------------------------------------------------
const rot = (n: number): Rotura => ({ id: `a.ts#op#h${n}#0`, archivo: "a.ts", linea: n, columna: 1, operador: "< por <=", antes: `x < ${n}`, despues: `x <= ${n}` });
const res = (n: number, estado: ResultadoRotura["estado"]): ResultadoRotura => ({ rotura: rot(n), estado, ms: 1 });
const medida = (rs: ResultadoRotura[]): MedidaFuerza => {
  // se arma con la misma función que usa el motor
  const atrapadas = rs.filter((r) => r.estado === "atrapada").length;
  const vivas = rs.filter((r) => r.estado === "viva");
  return { archivos: [{ archivo: "a.ts", estado: "medido", total: rs.length, atrapadas, vivas: vivas.length, sinJuzgar: 0, juzgadas: rs.length, porcentaje: atrapadas / rs.length, intervalo: { bajo: 0, alto: 1 }, listaVivas: vivas.map((v) => v.rotura), sinJuzgarPorMotivo: {}, resultados: rs, candidatas: rs.length, limitadoPorTope: false }] } as unknown as MedidaFuerza;
};

describe("fuerzaAjustada", () => {
  it("quita de la cuenta las vivas que los dos dan por equivalentes, y separa la fuerza en bruto", () => {
    const rs = [...Array.from({ length: 8 }, (_, i) => res(i + 1, "atrapada")), res(9, "viva"), res(10, "viva")];
    const a = fuerzaAjustada(medida(rs), new Set([rot(10).id]), 0.8);
    expect(a.bruta[0]).toMatchObject({ archivo: "a.ts", atrapadas: 8, juzgadas: 10 });
    expect(a.bruta[0]!.porcentaje).toBeCloseTo(0.8, 10);
    expect(a.ajustada[0]).toMatchObject({ archivo: "a.ts", atrapadas: 8, juzgadas: 9, equivalentes: 1 });
    expect(a.ajustada[0]!.porcentaje).toBeCloseTo(8 / 9, 10);
    expect(a.equivalentes.map((r) => r.id)).toEqual([rot(10).id]);
  });
  it("una equivalente declarada que en realidad estaba atrapada no cambia nada", () => {
    const a = fuerzaAjustada(medida([res(1, "atrapada"), res(2, "viva")]), new Set([rot(1).id]), 0.8);
    expect(a.ajustada[0]).toMatchObject({ atrapadas: 1, juzgadas: 2, equivalentes: 0 });
  });
  it("hay un tope: solo se pueden dar por equivalentes la décima parte de las juzgadas (y siempre una); el resto sigue contando", () => {
    expect(limiteDeEquivalentes(3)).toBe(1);
    expect(limiteDeEquivalentes(10)).toBe(1);
    expect(limiteDeEquivalentes(25)).toBe(2);
    expect(limiteDeEquivalentes(60)).toBe(6);
    // 4 atrapadas y 6 vivas; la autora da por equivalentes las 6: con 10 juzgadas solo cuenta 1
    const rs = [...Array.from({ length: 4 }, (_, i) => res(i + 1, "atrapada")), ...Array.from({ length: 6 }, (_, i) => res(i + 5, "viva"))];
    const a = fuerzaAjustada(medida(rs), new Set(rs.filter((r) => r.estado === "viva").map((r) => r.rotura.id)), 0.8);
    expect(a.equivalentes).toHaveLength(1);
    expect(a.pasanDelTope).toHaveLength(5);
    expect(a.ajustada[0]).toMatchObject({ atrapadas: 4, juzgadas: 9, equivalentes: 1 });
    expect(a.veredicto.global).toBe("no-llega"); // 4 de 9: el truco de declararlo todo equivalente ya no sirve
  });
  it("sin equivalentes, la ajustada es la bruta", () => {
    const a = fuerzaAjustada(medida([res(1, "atrapada"), res(2, "viva")]), new Set(), 0.8);
    expect(a.ajustada[0]!.porcentaje).toBe(a.bruta[0]!.porcentaje);
  });
});

describe("una medición con muchas roturas sin juzgar no es fiable", () => {
  const archivo = (nombre: string, total: number, sinJuzgar: number, sinJuzgarPorMotivo: Record<string, number> = { tiempo: sinJuzgar }) =>
    ({ archivo: nombre, estado: "medido", total, sinJuzgar, sinJuzgarPorMotivo }) as const;
  it("más de la cuarta parte sin juzgar: se dice cuáles y por qué (visto: con la máquina cargada, 16 de 16 juzgadas y 10 de 26 sin juzgar parecían «llega»)", () => {
    const r = archivosPocoFiables({ archivos: [archivo("a.ts", 26, 10), archivo("b.ts", 20, 2)] });
    expect(r).toEqual([{ archivo: "a.ts", total: 26, sinJuzgar: 10, porMotivo: { tiempo: 10 } }]);
  });
  it("justo la cuarta parte sí vale; sin roturas, nada que decir; lo no medido ya dice por qué", () => {
    expect(archivosPocoFiables({ archivos: [archivo("a.ts", 20, 5)] })).toEqual([]);
    expect(archivosPocoFiables({ archivos: [archivo("a.ts", 20, 6)] })).toHaveLength(1);
    expect(archivosPocoFiables({ archivos: [archivo("a.ts", 0, 0)] })).toEqual([]);
    expect(archivosPocoFiables({ archivos: [{ archivo: "c.ts", estado: "no-medido", total: 0, sinJuzgar: 0, sinJuzgarPorMotivo: {} }] })).toEqual([]);
  });
});

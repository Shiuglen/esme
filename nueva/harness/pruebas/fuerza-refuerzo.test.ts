// Refuerzo de las pruebas de la fuerza del verde (26-nov-2026). Nació de medir el propio código con `medirFuerza`: las roturas vivas
// (enmascarar 35 %, huella 19 %, roturas 60 %) mostraban qué no miraban las primeras pruebas. Cada bloque cubre una de esas vivas.
import { mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  candidatasRotura, compararMedidas, diferenciaHuellas, enmascararCodigo, evaluarListon, generarRoturas, huellaCarpeta,
  intervaloWilson, lineasQueNoSonCodigo, resumirArchivo, type ResultadoRotura, type Rotura,
} from "../src/fuerza/index.js";
import { escribirTodo } from "./ayudas/temporales.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";

const blanco = (s: string) => " ".repeat(s.length);
const m = enmascararCodigo;

describe("enmascarar: qué es código y qué no", () => {
  it("no cambia el largo ni los saltos de línea", () => {
    const t = "a = \"x\\ny\"; // c\n/* b\nc */ d = `p\nq`;\n";
    const r = m(t);
    expect(r).toHaveLength(t.length);
    expect([...r].map((c, i) => (t[i] === "\n") === (c === "\n"))).not.toContain(false);
  });
  it("cadenas con comilla escapada y con la otra comilla dentro", () => {
    expect(m("x = \"a\\\"b\" + y;")).toBe(`x = ${blanco("\"a\\\"b\"")} + y;`);
    expect(m("x = 'it\"s' + y;")).toBe(`x = ${blanco("'it\"s'")} + y;`);
    // una cadena sin cerrar acaba en el salto de línea: lo de la línea siguiente sigue siendo código
    expect(m("x = 'abierta\ny = 1;")).toBe(`x = ${blanco("'abierta")}\ny = 1;`);
  });
  it("comentarios de línea y de bloque (con y sin cierre)", () => {
    expect(m("a; // fin")).toBe(`a; ${blanco("// fin")}`);
    expect(m("a; /* x\ny */ b;")).toBe(`a; ${blanco("/* x")}\n${blanco("y */")} b;`);
    expect(m("a; /* sin cerrar\nb;")).toBe(`a; ${blanco("/* sin cerrar")}\n${blanco("b;")}`);
    expect(m("a; /**/ b;")).toBe(`a; ${blanco("/**/")} b;`);
  });
  it("plantillas: el texto y las expresiones ${} se tapan; hay anidadas, con escapes y sin cerrar", () => {
    const t = "t = `a${ `b${c}` }d`; z = 1;";
    expect(m(t)).toBe(`t = ${blanco("`a${ `b${c}` }d`")}; z = 1;`);
    expect(m("t = `x\\`y`; z = 1;")).toBe(`t = ${blanco("`x\\`y`")}; z = 1;`);
    expect(m("t = `a$b`; z = 1;")).toBe(`t = ${blanco("`a$b`")}; z = 1;`);
    expect(m("t = `sin cerrar; z = 1;")).toBe(`t = ${blanco("`sin cerrar; z = 1;")}`);
  });
  it("una expresión regular se tapa entera (con clase de caracteres, escapes y banderas)", () => {
    expect(m("r = /[/]a\\/b/gi; z = 1 + 2;")).toBe(`r = ${blanco("/[/]a\\/b/gi")}; z = 1 + 2;`);
    expect(m("if (x) { /a|b/.test(y); }")).toBe(`if (x) { ${blanco("/a|b/")}.test(y); }`);
    expect(m("f(/a/, /b/)")).toBe(`f(${blanco("/a/")}, ${blanco("/b/")})`);
    expect(m("return /a+/.test(s);")).toBe(`return ${blanco("/a+/")}.test(s);`);
    expect(m("x = y ? /a/ : /b/;")).toBe(`x = y ? ${blanco("/a/")} : ${blanco("/b/")};`);
  });
  it("una barra tras un nombre, un número o un paréntesis es una división, no una expresión regular", () => {
    for (const t of ["q = a / b / c;", "q = (a) / 2 / b;", "q = x[0] / y;", "q = 4 / 2;"]) expect(m(t)).toBe(t);
  });
  it("la palabra «return» solo abre una regex si es la palabra entera", () => {
    expect(m("q = retorno / 2 / 3;")).toBe("q = retorno / 2 / 3;");
    expect(m("q = preturn / 2 / 3;")).toBe("q = preturn / 2 / 3;");
  });
});

describe("enmascarar: líneas de tipos e importaciones", () => {
  const sin = (t: string) => [...lineasQueNoSonCodigo(m(t).split("\n"))].sort((a, b) => a - b);
  it("tipos con genéricos, con flechas y de una sola línea", () => {
    expect(sin("type A<T> = {\n  x: T;\n  f: (n: number) => boolean;\n};\nconst a = 1;")).toEqual([0, 1, 2, 3]);
    expect(sin("export type B = string | number;\nconst b = 2;")).toEqual([0]);
    expect(sin("type C = number\nconst c = 3;")).toEqual([0]);
    expect(sin("interface D extends E {\n  n: 1;\n}\nconst d = 4;")).toEqual([0, 1, 2]);
  });
  it("uniones y cruces de varias líneas, aunque tengan números", () => {
    expect(sin("type U =\n  | 1\n  | 2;\nconst x = 3;")).toEqual([0, 1, 2]);
    expect(sin("type V = A\n  & B\n  & C;\nconst x = 3;")).toEqual([0, 1, 2]);
    expect(sin("type W<\n  T,\n> = T[];\nconst x = 3;")).toEqual([0, 1, 2]);
  });
  it("declare, import y export … from", () => {
    expect(sin("declare const X: number;\ndeclare function f(a: number): void;\nconst a = 1;")).toEqual([0, 1]);
    expect(sin("import x from \"a\";\nimport type { T } from \"b\";\nexport { y } from \"c\";\nexport * from \"d\";\nconst a = 1;")).toEqual([0, 1, 2, 3]);
    expect(sin("const a = 1;\nconst b = 2;")).toEqual([]);
  });
});

describe("roturas: casos de borde", () => {
  const ops = (t: string) => candidatasRotura(t, "a.ts").map((r) => r.operador);
  it("salen ordenadas por línea y por columna", () => {
    const rs = candidatasRotura("if (a < b && c > d) f();\nconst z = 1 + 2;", "a.ts");
    const pos = rs.map((r) => [r.linea, r.columna]);
    expect(pos).toEqual([...pos].sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!));
    expect(rs.filter((r) => r.linea === 1).map((r) => r.operador).slice(0, 3)).toEqual(["< por <=", "&& por ||", "> por >="]);
  });
  it("borrar un retorno solo si la línea se cierra sola (paréntesis, corchetes y llaves equilibrados)", () => {
    expect(ops("  return ((a) + b);")).toContain("borrar return/throw");
    expect(ops("  return [a, b];")).toContain("borrar return/throw");
    expect(ops("  return a];")).not.toContain("borrar return/throw");
    expect(ops("  return a);")).not.toContain("borrar return/throw");
    expect(ops("  return {")).not.toContain("borrar return/throw");
    expect(ops("  return foo(a,")).not.toContain("borrar return/throw");
    expect(ops("  if (a) return b);")).not.toContain("borrar guarda");
    expect(ops("  if (a) { return b; }")).not.toContain("borrar guarda");
    expect(ops("  if (a) return b;")).toContain("borrar guarda");
    expect(ops("  if (a) break;")).toContain("borrar guarda");
  });
  it("constantes: el 0 solo sube, el 1 baja a 0, y los números enormes no se tocan", () => {
    const d = (t: string, op: string) => candidatasRotura(t, "a.ts").filter((r) => r.operador === op).map((r) => r.despues);
    expect(d("const a = 1;", "constante -1")).toEqual(["const a = 0;"]);
    expect(d("const a = 1;", "constante +1")).toEqual(["const a = 2;"]);
    expect(d("const a = 0;", "constante -1")).toEqual([]);
    expect(ops("const g = 12345678901234567890;")).toEqual([]);
    expect(ops("const h = 9007199254740993;")).toEqual([]);
    expect(ops("const a = 1_000;")).toEqual([]);
  });
  it("true y false: se rompen en un ternario o en `{ clave: true }`, no en la anotación de un tipo", () => {
    const d = (t: string) => candidatasRotura(t, "a.ts").filter((r) => r.operador === "true por false").map((r) => r.despues);
    expect(d("const x: true = true;")).toEqual(["const x: true = false;"]);
    expect(d("f({ ok: true });")).toEqual(["f({ ok: false });"]);
    expect(d("const r = c ? true : 1;")).toEqual(["const r = c ? false : 1;"]);
    expect(d("const r = c ? 1 : true;")).toEqual(["const r = c ? 1 : false;"]);
    expect(d("const verdad = 1; const trueno = verdadero;")).toEqual([]);
  });
  it("el tope: justo las que hay, una menos, una sola, negativo", () => {
    const t = Array.from({ length: 12 }, (_, i) => `if (a${i} < ${i}) f();`).join("\n");
    const n = candidatasRotura(t, "a.ts").length;
    expect(generarRoturas(t, { archivo: "a.ts", tope: n })).toHaveLength(n);
    expect(generarRoturas(t, { archivo: "a.ts", tope: n - 1 })).toHaveLength(n - 1);
    expect(generarRoturas(t, { archivo: "a.ts", tope: n + 1 })).toHaveLength(n);
    expect(generarRoturas(t, { archivo: "a.ts", tope: 1 })).toHaveLength(1);
    expect(generarRoturas(t, { archivo: "a.ts", tope: -3 })).toEqual([]);
    const ids = generarRoturas(t, { archivo: "a.ts", tope: n - 1 }).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length); // ninguna repetida
  });
  it("misma semilla, mismas roturas TAMBIÉN entre versiones del motor: las cifras se pueden citar y repetir", () => {
    const t = Array.from({ length: 40 }, (_, i) => `if (a${i} < ${i + 10}) f(${i + 20});`).join("\n");
    const g = generarRoturas(t, { archivo: "a.ts", tope: 6, semilla: 7 });
    expect(g.map((r) => `${r.linea}:${r.operador}`)).toEqual(GOLDEN_SEMILLA_7);
  });
});

const GOLDEN_SEMILLA_7 = ["1:constante -1", "16:constante +1", "21:constante +1", "30:< por <=", "31:< por <=", "38:constante -1"];

describe("estadística y veredicto: lo que antes no se miraba", () => {
  const r = (n: number, archivo = "a.ts"): Rotura => ({ id: `${archivo}#${n}`, archivo, linea: n, columna: 1, operador: "< por <=", antes: "a", despues: "b" });
  const res = (n: number, estado: ResultadoRotura["estado"], archivo = "a.ts"): ResultadoRotura => ({ rotura: r(n, archivo), estado, ...(estado === "sin-juzgar" ? { motivo: "tiempo" as const } : {}), ms: 1 });
  const uno = (archivo: string, atrapadas: number, vivas: number) => resumirArchivo(archivo, [
    ...Array.from({ length: atrapadas }, (_, i) => res(i, "atrapada", archivo)), ...Array.from({ length: vivas }, (_, i) => res(100 + i, "viva", archivo)),
  ]);

  it("el intervalo nunca pasa de 1 ni baja de 0, ni siquiera con todo o nada", () => {
    for (const [k, n] of [[30, 30], [1, 1], [0, 1], [0, 30], [100, 100]] as const) {
      const w = intervaloWilson(k, n);
      expect(w.alto).toBeLessThanOrEqual(1);
      expect(w.bajo).toBeGreaterThanOrEqual(0);
      expect(w.bajo).toBeLessThanOrEqual(k / n);
      expect(w.alto).toBeGreaterThanOrEqual(k / n);
    }
  });
  it("el veredicto global es el peor de los archivos, en este orden: sin-medir > no-llega > llega-sin-margen > llega", () => {
    const llega = uno("l.ts", 30, 0), margen = uno("m.ts", 4, 1), no = uno("n.ts", 1, 2), sin = resumirArchivo("s.ts", []);
    const g = (...a: ReturnType<typeof uno>[]) => evaluarListon({ archivos: a }, 0.8).global;
    expect(g(llega)).toBe("llega");
    expect(g(llega, margen)).toBe("llega-sin-margen");
    expect(g(margen, llega)).toBe("llega-sin-margen");
    expect(g(margen, no)).toBe("no-llega");
    expect(g(no, margen, llega)).toBe("no-llega");
    expect(g(no, sin)).toBe("sin-medir");
    expect(g(sin, llega)).toBe("sin-medir");
    expect(evaluarListon({ archivos: [] }, 0.8).global).toBe("sin-medir");
  });
  it("«llega» exige que el extremo bajo del intervalo alcance el listón (igual cuenta), y el listón por defecto es 0,8", () => {
    const a = uno("a.ts", 30, 0);
    expect(evaluarListon({ archivos: [a] }, a.intervalo.bajo).archivos[0]!.veredicto).toBe("llega");
    expect(evaluarListon({ archivos: [a] }, a.intervalo.bajo + 1e-9).archivos[0]!.veredicto).toBe("llega-sin-margen");
    expect(evaluarListon({ archivos: [uno("b.ts", 4, 1)] }).liston).toBe(0.8);
    expect(evaluarListon({ archivos: [uno("b.ts", 4, 1)] }).archivos[0]!.veredicto).toBe("llega-sin-margen"); // 80 % justo
    expect(evaluarListon({ archivos: [uno("b.ts", 79, 21)] }).archivos[0]!.veredicto).toBe("no-llega"); // 79 % no llega al 80
  });
  it("el resumen lleva lo que se le pasa: candidatas, tope, estado y motivo; por defecto candidatas = roturas y sin tope", () => {
    const x = resumirArchivo("a.ts", [res(1, "viva")]);
    expect(x).toMatchObject({ candidatas: 1, limitadoPorTope: false, estado: "medido" });
    const y = resumirArchivo("a.ts", [res(1, "viva")], { candidatas: 9, limitadoPorTope: true, estado: "no-medido", motivo: "base-no-pasa", detalleMotivo: "x" });
    expect(y).toMatchObject({ candidatas: 9, limitadoPorTope: true, estado: "no-medido", motivo: "base-no-pasa", detalleMotivo: "x" });
  });
  it("comparar: cuenta las que siguen atrapadas, da el porcentaje por archivo y no inventa nada sin comunes", () => {
    const antes = { archivos: [resumirArchivo("a.ts", [res(1, "viva"), res(2, "atrapada"), res(3, "atrapada")])] };
    const despues = { archivos: [resumirArchivo("a.ts", [res(1, "atrapada"), res(2, "atrapada"), res(3, "atrapada")])] };
    const c = compararMedidas(antes, despues);
    expect(c.siguenAtrapadas).toBe(2);
    expect(c.porArchivo).toEqual([{ archivo: "a.ts", comunes: 3, atrapadasAntes: 2, atrapadasDespues: 3, porcentajeAntes: 2 / 3, porcentajeDespues: 1 }]);
    expect(c.mejora).toBeCloseTo(1 / 3, 10);
    const nada = compararMedidas(antes, { archivos: [resumirArchivo("z.ts", [res(1, "atrapada", "z.ts")])] });
    expect(nada).toMatchObject({ comunes: 0, mejora: null, porcentajeAntes: null, porcentajeDespues: null, porArchivo: [], siguenAtrapadas: 0 });
    // lo que sigue sin juzgar en alguna de las dos no entra en la cuenta
    const sinJ = compararMedidas({ archivos: [resumirArchivo("a.ts", [res(1, "sin-juzgar")])] }, { archivos: [resumirArchivo("a.ts", [res(1, "atrapada")])] });
    expect(sinJ.comunes).toBe(0);
  });
});

describe("huella: lo que antes no se miraba", () => {
  it("diferenciaHuellas dice qué es nuevo, qué cambió y qué se borró (y respeta el tope)", async () => {
    const d = await carpetaDePrueba("dif-");
    await escribirTodo(d, { "a.txt": "1", "b.txt": "2", "c/d.txt": "3" });
    const antes = await huellaCarpeta(d);
    expect(diferenciaHuellas(antes, antes)).toEqual([]);
    await writeFile(path.join(d, "a.txt"), "11");
    await writeFile(path.join(d, "nuevo.txt"), "n");
    await rm(path.join(d, "b.txt"));
    const despues = await huellaCarpeta(d);
    expect(diferenciaHuellas(antes, despues).sort()).toEqual(["borrado: b.txt", "cambiado: a.txt", "nuevo: nuevo.txt"]);
    expect(diferenciaHuellas(antes, despues, 2)).toHaveLength(2);
    expect(diferenciaHuellas(antes, despues, 0)).toEqual([]);
  });
  it("no depende del orden en que se crearon los archivos", async () => {
    const a = await carpetaDePrueba("ord-a-"), b = await carpetaDePrueba("ord-b-");
    await escribirTodo(a, { "x.txt": "1", "y.txt": "2", "z/k.txt": "3" });
    await escribirTodo(b, { "z/k.txt": "3", "y.txt": "2", "x.txt": "1" });
    expect((await huellaCarpeta(a)).sha256).toBe((await huellaCarpeta(b)).sha256);
  });
  it("dentro de node_modules (y de lo que cuelga de él) NO lee el contenido: mismo tamaño y fecha, misma huella; fuera sí lo lee", async () => {
    const d = await carpetaDePrueba("nm-");
    await escribirTodo(d, { "src/a.txt": "uno", "node_modules/p/hondo/i.js": "aaaa" });
    const fecha = new Date("2026-01-01T00:00:00Z");
    await utimes(path.join(d, "node_modules/p/hondo/i.js"), fecha, fecha);
    await utimes(path.join(d, "src/a.txt"), fecha, fecha);
    const h0 = await huellaCarpeta(d);
    await writeFile(path.join(d, "node_modules/p/hondo/i.js"), "bbbb"); // mismo tamaño
    await utimes(path.join(d, "node_modules/p/hondo/i.js"), fecha, fecha); // misma fecha
    expect((await huellaCarpeta(d)).sha256).toBe(h0.sha256);
    await writeFile(path.join(d, "src/a.txt"), "dos"); // mismo tamaño
    await utimes(path.join(d, "src/a.txt"), fecha, fecha);
    expect((await huellaCarpeta(d)).sha256).not.toBe(h0.sha256);
  });
  it("un enlace no se sigue: lo que hay al otro lado no cuenta, el destino del enlace sí", async () => {
    const d = await carpetaDePrueba("enl-"), fuera = await carpetaDePrueba("fuera-");
    await escribirTodo(fuera, { "f.txt": "1" });
    await mkdir(path.join(d, "x"), { recursive: true });
    await symlink(fuera, path.join(d, "x", "salida"));
    const h0 = await huellaCarpeta(d);
    await writeFile(path.join(fuera, "f.txt"), "2");
    expect((await huellaCarpeta(d)).sha256).toBe(h0.sha256);
  });
});

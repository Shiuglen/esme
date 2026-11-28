// La fuerza del verde, parte 1: las roturas de una línea que se le pueden hacer a un archivo.
// Se prueba lo que garantiza `generarRoturas`: qué roturas salen, qué se salta (comentarios, cadenas, importaciones, tipos),
// que es determinista, que el tope y el rango de líneas funcionan y que el id de una rotura no depende del número de línea.
import { describe, expect, it } from "vitest";
import { aplicarRotura, candidatasRotura, generarRoturas, OPERADORES_ROTURA, SEMILLA_POR_DEFECTO, TOPE_POR_DEFECTO } from "../src/fuerza/index.js";

const ops = (texto: string) => candidatasRotura(texto, "a.ts").map((r) => r.operador);
const despues = (texto: string, operador: string) => candidatasRotura(texto, "a.ts").filter((r) => r.operador === operador).map((r) => r.despues.trim());

describe("qué roturas se hacen (un operador a la vez)", () => {
  it("comparaciones: < <= > >= en las dos direcciones", () => {
    expect(despues("if (a < b) f();", "< por <=")).toEqual(["if (a <= b) f();"]);
    expect(despues("if (a <= b) f();", "<= por <")).toEqual(["if (a < b) f();"]);
    expect(despues("if (a > b) f();", "> por >=")).toEqual(["if (a >= b) f();"]);
    expect(despues("if (a >= b) f();", ">= por >")).toEqual(["if (a > b) f();"]);
  });
  it("igualdad: === !== == !=", () => {
    expect(despues("x = a === b;", "=== por !==")).toEqual(["x = a !== b;"]);
    expect(despues("x = a !== b;", "!== por ===")).toEqual(["x = a === b;"]);
    expect(despues("x = a == b;", "== por !=")).toEqual(["x = a != b;"]);
    expect(despues("x = a != b;", "!= por ==")).toEqual(["x = a == b;"]);
    // === no se confunde con ==
    expect(ops("x = a === b;")).not.toContain("== por !=");
  });
  it("lógicos: && y ||", () => {
    expect(despues("if (a && b) f();", "&& por ||")).toEqual(["if (a || b) f();"]);
    expect(despues("if (a || b) f();", "|| por &&")).toEqual(["if (a && b) f();"]);
  });
  it("aritméticos: + y - con espacios (no ++ ni +=)", () => {
    expect(despues("const n = a + b;", "+ por -")).toEqual(["const n = a - b;"]);
    expect(despues("const n = a - b;", "- por +")).toEqual(["const n = a + b;"]);
    expect(ops("i++; j += 2; k--;")).not.toContain("+ por -");
  });
  it("booleanos y negación", () => {
    expect(despues("return true;", "true por false")).toEqual(["return false;"]);
    expect(despues("const ok = false;", "false por true")).toEqual(["const ok = true;"]);
    expect(despues("if (!listo) f();", "quitar !")).toEqual(["if (listo) f();"]);
    // != no es una negación
    expect(ops("x = a != b;")).not.toContain("quitar !");
    // truthy en la rama de un ternario sí se rompe; una propiedad de tipo `x: true` no
    expect(ops("const r = c ? 1 : false;")).toContain("false por true");
  });
  it("constantes: +1 y -1 (el 0 solo sube)", () => {
    expect(despues("const tope = 5;", "constante +1")).toEqual(["const tope = 6;"]);
    expect(despues("const tope = 5;", "constante -1")).toEqual(["const tope = 4;"]);
    expect(despues("const cero = 0;", "constante +1")).toEqual(["const cero = 1;"]);
    expect(ops("const cero = 0;")).not.toContain("constante -1");
    // ni decimales, ni hexadecimales, ni números dentro de nombres
    expect(ops("const a = 0.5; const b = 0x10; const c4 = x4;")).not.toContain("constante +1");
  });
  it("guardas y retornos tempranos: se borra la línea entera", () => {
    expect(despues("  if (!x) return null;", "borrar guarda")).toEqual([""]);
    expect(despues("  return x + 1;", "borrar return/throw")).toEqual([""]);
    expect(despues("  throw new Error('no');", "borrar return/throw")).toEqual([""]);
    expect(despues("  continue;", "borrar return/throw")).toEqual([""]);
    // una línea que no se cierra sola (sigue en la de abajo) no se borra: dejaría el archivo roto
    expect(ops("  return foo(")).not.toContain("borrar return/throw");
  });
  it("la rotura lleva archivo, línea, columna, operador, antes y después; y aplicarla cambia solo esa línea", () => {
    const texto = "const a = 1;\nif (a < 2) f();\nconst b = 3;\n";
    const r = candidatasRotura(texto, "src/x.ts").find((x) => x.operador === "< por <=")!;
    expect(r).toMatchObject({ archivo: "src/x.ts", linea: 2, operador: "< por <=", antes: "if (a < 2) f();", despues: "if (a <= 2) f();" });
    expect(r.columna).toBe(7);
    expect(aplicarRotura(texto, r)).toBe("const a = 1;\nif (a <= 2) f();\nconst b = 3;\n");
  });
  it("todos los operadores de la lista aparecen al menos una vez en un archivo que los usa todos", () => {
    const texto = [
      "export function f(a: number, b: number, c: boolean) {",
      "  if (!c) return 0;",
      "  const t = a + b - 1;",
      "  if (a < b && b <= 9 || a > 2 || a >= 3) return true;",
      "  if (a === b || a !== b || a == b || a != b) return false;",
      "  throw new Error('x');",
      "}",
    ].join("\n");
    const vistos = new Set(ops(texto));
    for (const op of OPERADORES_ROTURA) expect(vistos.has(op), `falta ${op}`).toBe(true);
  });
});

describe("qué NO se rompe", () => {
  it("comentarios (de línea y de bloque), cadenas, plantillas y expresiones regulares", () => {
    const texto = [
      "// if (a < b && c) return true;",
      "/* if (a < b) {",
      "   x = a + b; */",
      "const s = \"a && b < c\";",
      "const t = 'x === y';",
      "const u = `uno + dos ${a} && tres`;",
      "const r = /a<b|c\\/d/.test(s);",
    ].join("\n");
    expect(candidatasRotura(texto, "a.ts")).toEqual([]);
  });
  it("importaciones y reexportaciones", () => {
    const texto = "import { a } from \"./a.js\";\nimport type { B } from './b.js';\nexport * from \"./c.js\";\nexport { d } from \"./d.js\";\n";
    expect(candidatasRotura(texto, "a.ts")).toEqual([]);
  });
  it("tipos: interface, type (también de varias líneas) y declare", () => {
    const texto = [
      "export interface Datos {",
      "  readonly n: 1 | 2;",
      "  readonly f: (x: number) => boolean;",
      "}",
      "export type Modo = \"a\" | \"b\";",
      "type Otro = {",
      "  readonly ok: true;",
      "  readonly cuantos: 3;",
      "};",
      "declare const X: number;",
    ].join("\n");
    expect(candidatasRotura(texto, "a.ts")).toEqual([]);
  });
  it("sí rompe el código que sigue a un tipo", () => {
    const texto = "type A = { n: 1 };\nexport const f = (x: number) => x > 3;\n";
    expect(candidatasRotura(texto, "a.ts").map((r) => r.linea)).toEqual([2, 2, 2]);
  });
});

describe("determinismo, tope y rango", () => {
  const muchas = Array.from({ length: 40 }, (_, i) => `if (a${i} < ${i + 10}) f(${i + 20});`).join("\n");

  it("por defecto usa TODAS las roturas posibles hasta el tope, no una muestra", () => {
    expect(TOPE_POR_DEFECTO).toBe(60);
    const todas = candidatasRotura(muchas, "a.ts");
    expect(todas.length).toBeGreaterThan(TOPE_POR_DEFECTO); // 40 líneas × 5 roturas (< y cuatro constantes)
    const g = generarRoturas(muchas, { archivo: "a.ts" });
    expect(g).toHaveLength(TOPE_POR_DEFECTO);
    const poco = "if (a < 3) f();\nreturn true;\n";
    expect(generarRoturas(poco, { archivo: "a.ts" })).toEqual(candidatasRotura(poco, "a.ts"));
  });
  it("misma semilla, mismas roturas; otra semilla, otras", () => {
    const a = generarRoturas(muchas, { archivo: "a.ts", tope: 15, semilla: 7 });
    const b = generarRoturas(muchas, { archivo: "a.ts", tope: 15, semilla: 7 });
    const c = generarRoturas(muchas, { archivo: "a.ts", tope: 15, semilla: 8 });
    expect(a).toEqual(b);
    expect(a.map((r) => r.id)).not.toEqual(c.map((r) => r.id));
    expect(a).toHaveLength(15);
    expect(SEMILLA_POR_DEFECTO).toBeTypeOf("number");
  });
  it("con tope, las roturas salen ordenadas por línea y cada operador pesa parecido", () => {
    const g = generarRoturas(muchas, { archivo: "a.ts", tope: 10, semilla: 1 });
    const lineas = g.map((r) => r.linea);
    expect(lineas).toEqual([...lineas].sort((x, y) => x - y));
    const porOperador = new Map<string, number>();
    for (const r of g) porOperador.set(r.operador, (porOperador.get(r.operador) ?? 0) + 1);
    expect(porOperador.size).toBe(3); // «< por <=», «constante +1» y «constante -1»: ninguno se queda sin sitio
    expect(Math.max(...porOperador.values()) - Math.min(...porOperador.values())).toBeLessThanOrEqual(1);
  });
  it("tope 0 no deja ninguna; un tope mayor que las posibles deja todas", () => {
    expect(generarRoturas(muchas, { archivo: "a.ts", tope: 0 })).toEqual([]);
    expect(generarRoturas("if (a < 3) f();", { archivo: "a.ts", tope: 500 })).toHaveLength(3);
  });
  it("rango de líneas: solo las de ese rango (o la unión de varios), y el tope se aplica después", () => {
    const g = generarRoturas(muchas, { archivo: "a.ts", rango: { desde: 3, hasta: 4 } });
    expect(new Set(g.map((r) => r.linea))).toEqual(new Set([3, 4]));
    const dos = generarRoturas(muchas, { archivo: "a.ts", rango: [{ desde: 1, hasta: 1 }, { desde: 40, hasta: 40 }] });
    expect(new Set(dos.map((r) => r.linea))).toEqual(new Set([1, 40]));
    expect(generarRoturas(muchas, { archivo: "a.ts", rango: { desde: 1, hasta: 10 }, tope: 4 })).toHaveLength(4);
    expect(generarRoturas(muchas, { archivo: "a.ts", rango: { desde: 500, hasta: 600 } })).toEqual([]);
  });
});

describe("el id de una rotura", () => {
  const texto = "const a = 1;\nif (x < 2) f();\nif (x < 2) f();\n";
  it("es único aunque la misma línea se repita", () => {
    const ids = candidatasRotura(texto, "a.ts").map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("no cambia si el archivo se desplaza (líneas nuevas arriba) y sí cambia si cambia la rotura", () => {
    const antes = candidatasRotura(texto, "a.ts");
    const despuesDelDesplazo = candidatasRotura("// nuevo\n// otro\n" + texto, "a.ts");
    expect(despuesDelDesplazo.map((r) => r.id)).toEqual(antes.map((r) => r.id));
    expect(despuesDelDesplazo[0]!.linea).toBe(antes[0]!.linea + 2);
    expect(candidatasRotura(texto, "otro.ts")[0]!.id).not.toBe(antes[0]!.id);
  });
});

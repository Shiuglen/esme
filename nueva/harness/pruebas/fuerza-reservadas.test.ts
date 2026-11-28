// La fuerza del verde, fuera de muestra: las roturas RESERVADAS. Son las que quien escribe las pruebas nunca ve: operadores que la lista
// que se le da no usa (negar una condición, borrar una llamada, retornar null…) y las roturas posibles que la muestra con tope dejó fuera.
// Si el verde solo vale para las roturas que se le enseñaron, las reservadas lo delatan.
import { describe, expect, it } from "vitest";
import { aplicarRotura, candidatasReservadas, candidatasRotura, elegirReservadas, generarRoturas, OPERADORES_RESERVADOS } from "../src/fuerza/index.js";

const fuente = [
  "export function f(a: number, lista: number[]) {",
  "  if (a > 3) {",
  "    return a * 2;",
  "  }",
  "  total += a;",
  "  registrar(a);",
  "  contador++;",
  "  const nombre = \"entrada\";",
  "  return nombre;",
  "}",
].join("\n");

const por = (texto: string, operador: string) => candidatasReservadas(texto, "a.ts").filter((r) => r.operador === operador);

describe("operadores reservados", () => {
  it("negar una condición, ponerla siempre cierta o siempre falsa", () => {
    expect(por(fuente, "negar condición").map((r) => r.despues.trim())).toEqual(["if (!(a > 3)) {"]);
    expect(por(fuente, "condición siempre cierta").map((r) => r.despues.trim())).toEqual(["if (true) {"]);
    expect(por(fuente, "condición siempre falsa").map((r) => r.despues.trim())).toEqual(["if (false) {"]);
  });
  it("borrar una asignación y borrar una llamada (la línea queda vacía)", () => {
    expect(por(fuente, "borrar asignación").map((r) => [r.linea, r.despues])).toEqual([[5, ""]]);
    expect(por(fuente, "borrar llamada").map((r) => [r.linea, r.despues])).toEqual([[6, ""]]);
  });
  it("retornar null, ++ por --, += por -= y cambiar una cadena", () => {
    expect(por(fuente, "retornar null").map((r) => r.despues.trim())).toContain("return null;");
    expect(por(fuente, "++ por --").map((r) => r.despues.trim())).toEqual(["contador--;"]);
    expect(por(fuente, "+= por -=").map((r) => r.despues.trim())).toEqual(["total -= a;"]);
    expect(por(fuente, "cambiar cadena").map((r) => r.despues.trim())).toEqual(["const nombre = \"entrada_x\";"]);
  });
  it("todos los operadores reservados salen en un archivo que los usa todos", () => {
    const vistos = new Set(candidatasReservadas(fuente, "a.ts").map((r) => r.operador));
    for (const op of OPERADORES_RESERVADOS) expect(vistos.has(op), `falta ${op}`).toBe(true);
  });
  it("nunca toca comentarios, cadenas con código ni importaciones", () => {
    const texto = ["// if (a) {", "import { x } from \"./x.js\";", "const s = \"if (a) { b(); }\";"].join("\n");
    expect(candidatasReservadas(texto, "a.ts")).toEqual([]);
  });
  it("cada rotura cambia UNA línea y aplicarla deja el resto igual", () => {
    const r = por(fuente, "negar condición")[0]!;
    const lineas = aplicarRotura(fuente, r).split("\n");
    expect(lineas).toHaveLength(fuente.split("\n").length);
    expect(lineas[1]).toBe("  if (!(a > 3)) {");
    expect(lineas.filter((l, i) => l !== fuente.split("\n")[i])).toHaveLength(1);
  });
  it("el id sale del contenido y es distinto del de las roturas visibles", () => {
    const res = candidatasReservadas(fuente, "a.ts");
    expect(new Set(res.map((r) => r.id)).size).toBe(res.length);
    const vis = new Set(candidatasRotura(fuente, "a.ts").map((r) => r.id));
    for (const r of res) expect(vis.has(r.id)).toBe(false);
  });
});

describe("elegirReservadas", () => {
  it("nunca incluye una rotura que la persona (o la IA) ya vio", () => {
    const visibles = generarRoturas(fuente, { archivo: "a.ts" });
    const e = elegirReservadas(fuente, { archivo: "a.ts", visibles });
    const vistas = new Set(visibles.map((r) => `${r.linea}|${r.despues}`));
    expect(e.roturas.length).toBeGreaterThan(0);
    for (const r of e.roturas) expect(vistas.has(`${r.linea}|${r.despues}`), `${r.linea} ${r.operador}`).toBe(false);
    expect(e.roturas.map((r) => r.id).filter((id) => visibles.some((v) => v.id === id))).toEqual([]);
  });
  it("con tope en la muestra visible, lo que se quedó fuera pasa a las reservadas", () => {
    const muchas = Array.from({ length: 30 }, (_, i) => `if (a${i} < ${i + 10}) f();`).join("\n");
    const visibles = generarRoturas(muchas, { archivo: "a.ts", tope: 10 });
    const todas = candidatasRotura(muchas, "a.ts");
    expect(todas.length).toBeGreaterThan(10);
    const e = elegirReservadas(muchas, { archivo: "a.ts", visibles, tope: 500 });
    expect(e.sobrantes).toBe(todas.length - visibles.length);
    const ids = new Set(e.roturas.map((r) => r.id));
    for (const t of todas) if (!visibles.some((v) => v.id === t.id)) expect(ids.has(t.id)).toBe(true);
  });
  it("respeta el tope, es determinista con la semilla y cambia con otra", () => {
    const muchas = Array.from({ length: 40 }, (_, i) => `if (a${i}) {\n  g${i}(${i});\n  total += ${i};\n}`).join("\n");
    const a = elegirReservadas(muchas, { archivo: "a.ts", visibles: [], tope: 12, semilla: 5 });
    const b = elegirReservadas(muchas, { archivo: "a.ts", visibles: [], tope: 12, semilla: 5 });
    const c = elegirReservadas(muchas, { archivo: "a.ts", visibles: [], tope: 12, semilla: 6 });
    expect(a.roturas).toHaveLength(12);
    expect(a.roturas).toEqual(b.roturas);
    expect(a.roturas.map((r) => r.id)).not.toEqual(c.roturas.map((r) => r.id));
    expect(a.candidatas).toBeGreaterThan(12);
  });
  it("dice cuántas posibles había y cuántas se eligieron", () => {
    const e = elegirReservadas(fuente, { archivo: "a.ts", visibles: [] });
    expect(e.candidatas).toBe(e.roturas.length);
  });
  it("con rango solo mira esas líneas", () => {
    const e = elegirReservadas(fuente, { archivo: "a.ts", visibles: [], rango: { desde: 5, hasta: 6 } });
    expect(e.roturas.length).toBeGreaterThan(0);
    expect(e.roturas.every((r) => r.linea >= 5 && r.linea <= 6)).toBe(true);
  });
});

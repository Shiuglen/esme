// El resumen en llano: sale solo de los datos del recibo, sin jerga («listón», «rotura viva», «equivalente», «intervalo»), y dice lo que falta.
import { describe, expect, it } from "vitest";
import { resumenEnLlano } from "../src/dirigir/resumen.js";
import { reciboSinHuellaDeEjemplo } from "./ayudas/recibo-ejemplo.js";

const { resumenEnLlano: _quitado, ...base } = reciboSinHuellaDeEjemplo();
void _quitado;
const texto = (l: string[]) => l.join(" ");

describe("resumenEnLlano", () => {
  const l = resumenEnLlano(base);
  it("cuenta qué se pidió, que se trabajó aparte y que la carpeta no cambió", () => {
    expect(l[0]).toContain("Sube la fuerza de las pruebas de src/limites.ts");
    expect(l[0]).toContain("Claude Haiku");
    expect(l[0]).toContain("tu carpeta no cambió");
  });
  it("explica con palabras corrientes cómo se mide lo que valen las pruebas, con las dos cifras, la de fuera de muestra primero en importancia", () => {
    const t = texto(l);
    expect(t).toContain("estropeó el código a propósito");
    expect(t).toContain("que la IA conocía");
    expect(t).toContain("que la IA NO conocía");
    expect(t).toMatch(/9 de 10 \(90 %\)/);
    expect(t).toMatch(/antes del trabajo, en 5 de 10 \(50 %\)/);
    for (const jerga of ["listón", "rotura viva", "equivalente", "intervalo", "Wilson"]) expect(t.toLowerCase(), jerga).not.toContain(jerga.toLowerCase());
  });
  it("dice si el código corrió aislado, quién leyó y cuánto costó", () => {
    const t = texto(l);
    expect(t).toContain("dentro de un aislamiento");
    expect(t).toContain("de la misma casa que la autora");
    expect(t).toContain("estimación");
    expect(t).toContain("En resumen: «Comprobado con fuerza»");
  });
  it("si no se pudo medir fuera de muestra, lo dice y no deja creer que las pruebas valen", () => {
    const f = base.comprobacion.fuerza;
    if ("sinDato" in f) throw new Error("falta la fuerza del ejemplo");
    const sin = resumenEnLlano({ ...base, comprobacion: { ...base.comprobacion, fuerza: { ...f, fueraDeMuestra: { sinDato: true, motivo: "no había roturas reservadas" } } } });
    expect(texto(sin)).toContain("No se pudo medir con estropicios que la IA no conocía (no había roturas reservadas): sin eso no se puede decir que las pruebas valgan.");
  });
  it("avisa si algo no corrió aislado y si la carpeta cambió", () => {
    const f = base.comprobacion.fuerza;
    if ("sinDato" in f) throw new Error("falta la fuerza del ejemplo");
    const r = resumenEnLlano({ ...base, comprobacion: { ...base.comprobacion, integridad: { ...base.comprobacion.integridad, carpetaIntacta: false }, fuerza: { ...f, mediciones: f.mediciones.map((m) => ({ ...m, aislamiento: { ...m.aislamiento, aislado: false, motivo: "no hay bwrap" } })) } } });
    expect(texto(r)).toContain("tu carpeta CAMBIÓ");
    expect(texto(r)).toContain("OJO: el código que se probó NO corrió aislado (no hay bwrap)");
  });
  it("dice qué archivos de prueba no se corrieron, y no dice «aplícalo» si no pasó", () => {
    const con = resumenEnLlano({ ...base, comprobacion: { ...base.comprobacion, pruebas: { ...base.comprobacion.pruebas, excluidas: ["a.test.ts", "b.test.ts"] } } });
    expect(texto(con)).toContain("salvo 2 archivos de prueba que no caben");
    const mal = resumenEnLlano({ ...base, veredicto: { ...base.veredicto, nivel: "no-paso", titulo: "No pasó" } });
    expect(texto(mal)).toContain("No lo apliques tal cual");
  });
});

// Lo que la persona decide después, con el identificador del recibo: aplicar, descartar, reforzar (otra vuelta) y otra (la siguiente IA).
// Nada se hace con un recibo que no es el que se selló.
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect } from "vitest";
import { dirigir, type OpcionesDirigir } from "../src/dirigir/bucle.js";
import { aplicarRecibo, descartarRecibo, localizarRecibo, otraIA, reforzarRecibo } from "../src/dirigir/decidir.js";
import { verificarRecibo } from "../src/dirigir/recibo.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { PRUEBAS_BORDES_JS, PRUEBAS_UN_POCO_JS, RAIZ_DIRIGIR_PRUEBAS, SIN_OBJECIONES, datosDePrueba, fabricaDe, guionDe, lectorDeMentira, proyectoLimites } from "./ayudas/dirigir.js";

const LECTORA = { "falso:lectora": guionDe(() => ({})) };
const comun = async (extra: Partial<OpcionesDirigir> = {}) => {
  const { datos, home } = await datosDePrueba();
  return { datos, tope: 30, paralelo: 4, raizTemporal: RAIZ_DIRIGIR_PRUEBAS, hayClaveOpenRouter: false, llamador: lectorDeMentira(() => SIN_OBJECIONES), configMotor: { home, entorno: { ...process.env, HOME: home } }, ...extra };
};

describe("las subórdenes", () => {
  itBwrap("aplicar lleva el cambio a la carpeta real y lo anota; aplicar dos veces no se deja", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })) });
    const r = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica });
    await expect(stat(path.join(carpeta, "bordes.test.js"))).rejects.toThrow(); // dirigir NO aplica nada
    const a = await aplicarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica });
    expect(a.aplicados).toEqual([expect.objectContaining({ ruta: "bordes.test.js" })]);
    expect(await readFile(path.join(carpeta, "bordes.test.js"), "utf8")).toBe(PRUEBAS_BORDES_JS);
    const dec = (await readFile(path.join(r.carpetaSalida, "decisiones.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(dec).toEqual([expect.objectContaining({ decision: "aplicar", ok: true, recibo: r.recibo.id })]);
    await expect(aplicarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica })).rejects.toThrow(/ya se aplicó/);
    await expect(descartarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica })).rejects.toThrow(/ya se aplicó/);
  }, 300_000);

  itBwrap("descartar borra la copia y deja la carpeta real como estaba", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun({ salida: path.join(RAIZ_DIRIGIR_PRUEBAS, `salida-${Date.now()}`) });
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })) });
    const r = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica });
    // el recibo se encuentra por su identificador aunque la salida esté en otro sitio
    expect((await localizarRecibo(c.datos, r.recibo.id)).salida).toBe(r.carpetaSalida);
    await descartarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica });
    await expect(stat(path.join(carpeta, "bordes.test.js"))).rejects.toThrow();
    await expect(aplicarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica })).rejects.toThrow(/descartó/);
  }, 300_000);

  itBwrap("reforzar sigue con la misma copia: otro recibo que sigue al anterior, con las IAs y el coste de esta vuelta", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n <= 2 ? { archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS } } : { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })) });
    const r1 = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica, intentos: 1 });
    expect(r1.recibo.veredicto.nivel).toBe("comprobado-verde-flojo");
    const r2 = await reforzarRecibo({ ...c, ref: r1.recibo.id, fabrica });
    expect(r2.recibo.id).not.toBe(r1.recibo.id);
    expect(r2.recibo.rastro.anterior).toBe(r1.recibo.id);
    expect(r2.recibo.rastro.sesion).toBe(r1.recibo.rastro.sesion);
    expect(r2.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    expect(r2.recibo.intentos.map((i) => i.tipo)).toEqual(["refuerzo", "lector"]);
    expect(verificarRecibo(r2.recibo).valido).toBe(true);
    // el diff del segundo recibo tiene lo de las dos vueltas
    expect(await readFile(path.join(r2.carpetaSalida, "cambio.diff"), "utf8")).toContain("bordes.test.js");
  }, 400_000);

  itBwrap("aplicar se niega si la copia cambió después del recibo (el recibo viejo no avala lo que hay ahora); el nuevo sí se aplica", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": guionDe((_u, n) => (n <= 2 ? { archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS } } : { archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })) });
    const r1 = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica, intentos: 1 });
    const r2 = await reforzarRecibo({ ...c, ref: r1.recibo.id, fabrica });
    expect(r2.recibo.cambio.huellaDiff).not.toBe(r1.recibo.cambio.huellaDiff);
    await expect(aplicarRecibo({ datos: c.datos, ref: r1.recibo.id, fabrica })).rejects.toThrow(/La copia cambió después de este recibo/);
    await expect(stat(path.join(carpeta, "bordes.test.js"))).rejects.toThrow(); // no se aplicó nada
    const a = await aplicarRecibo({ datos: c.datos, ref: r2.recibo.id, fabrica });
    expect(a.aplicados.map((x) => x.ruta)).toContain("bordes.test.js");
  }, 500_000);

  itBwrap("otra empieza de cero con la siguiente IA de la escalera y deja la copia anterior como estaba", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({
      "claude-code/haiku": guionDe(() => ({ archivos: { "mas.test.js": PRUEBAS_UN_POCO_JS } })), "claude-code/sonnet": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })), "claude-code/opus": guionDe(() => ({})),
    });
    const r1 = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "claude-code/haiku", fabrica, intentos: 1 });
    expect(r1.recibo.veredicto.nivel).toBe("comprobado-verde-flojo");
    expect(r1.recibo.decisiones.find((d) => d.id === "otra")!.dato).toContain("claude-code/sonnet");
    const r2 = await otraIA({ ...c, ref: r1.recibo.id, fabrica });
    expect(r2.recibo.reparto.elegida).toBe("claude-code/sonnet");
    expect(r2.recibo.reparto.motivo).toMatch(/Haiku/i);
    expect(r2.recibo.rastro.anterior).toBe(r1.recibo.id);
    expect(r2.recibo.rastro.sesion).not.toBe(r1.recibo.rastro.sesion);
    expect(r2.recibo.veredicto.nivel).toBe("comprobado-con-fuerza");
    // la copia del primero sigue pendiente: se puede descartar
    await descartarRecibo({ datos: c.datos, ref: r1.recibo.id, fabrica });
  }, 500_000);

  itBwrap("un recibo cambiado a mano no se obedece, y uno que no existe se dice", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": guionDe(() => ({ archivos: { "bordes.test.js": PRUEBAS_BORDES_JS } })) });
    const r = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica });
    const json = JSON.parse(await readFile(r.rutas.json, "utf8"));
    json.veredicto.nivel = "comprobado-con-fuerza";
    json.totales.duracionMs = 1;
    await writeFile(r.rutas.json, JSON.stringify(json));
    await expect(aplicarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica })).rejects.toThrow(/no coincide con su huella/);
    await expect(localizarRecibo(c.datos, "dir-no-existe")).rejects.toThrow(/No encuentro el recibo/);
    await expect(stat(path.join(carpeta, "bordes.test.js"))).rejects.toThrow();
  }, 300_000);

  itBwrap("un recibo «No pasó» no se aplica", async () => {
    const carpeta = await proyectoLimites();
    const c = await comun();
    const fabrica = fabricaDe({ ...LECTORA, "falso:autora": () => ({ error: "modelo sin cuota o saldo (insufficient quota)" }) });
    const r = await dirigir({ ...c, carpeta, objetivo: "Sube la fuerza de limites.js", clase: "reforzar", archivos: ["limites.js"], modelo: "falso:autora", fabrica });
    await expect(aplicarRecibo({ datos: c.datos, ref: r.recibo.id, fabrica })).rejects.toThrow(/No pasó/);
  }, 240_000);
});

// Leer lo que contestan las IAs: las roturas con etiqueta corta, las que la autora da por equivalentes y el JSON del lector.
// Nada de esto se da por bueno sin comprobar su forma: una respuesta ilegible se dice ilegible.
import { describe, expect, it } from "vitest";
import { etiquetarRoturas, extraerJson, parsearEquivalentes, parsearLector, parsearRespuestasALector } from "../src/dirigir/respuestas.js";
import type { Rotura } from "../src/fuerza/index.js";

const rotura = (n: number): Rotura => ({ id: `a.ts#< por <=#abc${n}#0`, archivo: "a.ts", linea: n, columna: 3, operador: "< por <=", antes: `if (x < ${n})`, despues: `if (x <= ${n})` });

describe("etiquetas de roturas", () => {
  it("R1, R2… en el orden dado", () => {
    const e = etiquetarRoturas([rotura(4), rotura(9)]);
    expect(e.map((x) => x.etiqueta)).toEqual(["R1", "R2"]);
    expect(e[1]!.rotura.linea).toBe(9);
  });
});

describe("la autora da por equivalente una rotura", () => {
  const etiquetas = ["R1", "R2", "R3"];
  it("lee «EQUIVALENTE R2: razón» y nada más", () => {
    const t = ["He añadido pruebas.", "EQUIVALENTE R2: el tope de 1000 a 1001 no cambia nada observable.", "equivalente R9: no existe", "Listo."].join("\n");
    expect(parsearEquivalentes(t, etiquetas)).toEqual([{ etiqueta: "R2", razon: "el tope de 1000 a 1001 no cambia nada observable." }]);
  });
  it("sin razón no vale: una declaración sin porqué no se acepta", () => {
    expect(parsearEquivalentes("EQUIVALENTE R1:", etiquetas)).toEqual([]);
    expect(parsearEquivalentes("EQUIVALENTE R1: ", etiquetas)).toEqual([]);
  });
  it("acepta viñeta y guion largo, y no repite una etiqueta", () => {
    const t = "- EQUIVALENTE R1 — dos caminos dan lo mismo\n* EQUIVALENTE R1: otra vez";
    const r = parsearEquivalentes(t, etiquetas);
    expect(r).toHaveLength(1);
    expect(r[0]!.razon).toBe("dos caminos dan lo mismo");
  });
});

describe("extraerJson", () => {
  it("de un bloque con vallas", () => { expect(extraerJson("Aquí va:\n```json\n{\"a\": 1}\n```\nfin")).toEqual({ a: 1 }); });
  it("de texto suelto con llaves dentro de cadenas", () => { expect(extraerJson("antes {\"t\": \"un } suelto\", \"n\": 2} después")).toEqual({ t: "un } suelto", n: 2 }); });
  it("si no hay JSON, undefined", () => { expect(extraerJson("no hay nada")).toBeUndefined(); expect(extraerJson("{roto")).toBeUndefined(); });
});

describe("la respuesta del lector", () => {
  const etiquetas = ["R1", "R2"];
  it("objeciones con archivo y línea, y su acuerdo con las equivalentes", () => {
    const t = JSON.stringify({
      objeciones: [{ archivo: "a.ts", linea: 12, texto: "No se prueba el borde." }, { archivo: "b.ts", linea: "7", texto: "Falta el caso vacío." }],
      equivalentes: [{ etiqueta: "R1", deAcuerdo: true, razon: "da lo mismo" }, { etiqueta: "R2", deAcuerdo: false, razon: "sí cambia la salida" }, { etiqueta: "R7", deAcuerdo: true, razon: "no existe" }],
    });
    const r = parsearLector(t, etiquetas);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.objeciones).toEqual([{ archivo: "a.ts", linea: 12, texto: "No se prueba el borde." }, { archivo: "b.ts", linea: 7, texto: "Falta el caso vacío." }]);
    expect(r.equivalentes).toEqual([{ etiqueta: "R1", deAcuerdo: true, razon: "da lo mismo" }, { etiqueta: "R2", deAcuerdo: false, razon: "sí cambia la salida" }]);
  });
  it("«ninguna objeción» es una lista vacía válida", () => {
    const r = parsearLector("{\"objeciones\": [], \"equivalentes\": []}", etiquetas);
    expect(r).toMatchObject({ ok: true, objeciones: [] });
  });
  it("una objeción sin archivo, sin línea o sin texto no cuenta como objeción hecha con rigor: se descarta y se anota", () => {
    const r = parsearLector(JSON.stringify({ objeciones: [{ texto: "algo raro" }, { archivo: "a.ts", linea: 3, texto: "" }, { archivo: "a.ts", linea: 3, texto: "buena" }], equivalentes: [] }), etiquetas);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.objeciones).toHaveLength(1);
    expect(r.descartadas).toBe(2);
  });
  it("una respuesta que no es JSON o no tiene la forma se dice ilegible, no «sin objeciones»", () => {
    expect(parsearLector("Me parece bien todo.", etiquetas)).toMatchObject({ ok: false });
    expect(parsearLector("{\"otra\": 1}", etiquetas)).toMatchObject({ ok: false });
    expect(parsearLector("", etiquetas)).toMatchObject({ ok: false });
  });
  it("un id de objeción previo se conserva (segunda ronda)", () => {
    const r = parsearLector(JSON.stringify({ objeciones: [{ id: "O2", archivo: "a.ts", linea: 3, texto: "sigue sin probarse" }], equivalentes: [] }), []);
    expect(r).toMatchObject({ ok: true, objeciones: [{ id: "O2", archivo: "a.ts", linea: 3, texto: "sigue sin probarse" }] });
  });
});

describe("las respuestas de la autora a las objeciones", () => {
  it("«RESPUESTA O1: …» por objeción", () => {
    const t = "Hecho.\nRESPUESTA O1: añadí la prueba del borde en a.test.ts.\nRESPUESTA O3: no aplica: ese caso no existe en producción.\nRESPUESTA O9: otra";
    expect(parsearRespuestasALector(t, ["O1", "O2", "O3"])).toEqual({ O1: "añadí la prueba del borde en a.test.ts.", O3: "no aplica: ese caso no existe en producción." });
  });
});

import { EtiquetasEstables } from "../src/dirigir/respuestas.js";
describe("EtiquetasEstables", () => {
  it("la misma rotura es siempre la misma etiqueta, aunque cambie la lista", () => {
    const e = new EtiquetasEstables();
    expect(e.asignar([rotura(4), rotura(9)]).map((x) => x.etiqueta)).toEqual(["R1", "R2"]);
    expect(e.asignar([rotura(9), rotura(20)]).map((x) => x.etiqueta)).toEqual(["R2", "R3"]);
    expect(e.roturaDe("r3")?.linea).toBe(20);
    expect(e.etiquetaDe(rotura(4).id)).toBe("R1");
    expect(e.todas).toEqual(["R1", "R2", "R3"]);
  });
});

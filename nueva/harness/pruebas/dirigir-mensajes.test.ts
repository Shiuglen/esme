// Lo que se le dice a cada IA: el encargo, el refuerzo con las roturas que nadie atrapó, el rechazo con su motivo y la lectura.
// Cada mensaje tiene que traer los datos que la IA necesita para actuar (archivo, línea, qué se cambió) y la regla que no puede saltarse.
import { describe, expect, it } from "vitest";
import { encargoCambiar, encargoReforzar, peticionLector, pedirRefuerzo, recortar, rechazoDeRefuerzo, respuestaAObjeciones } from "../src/dirigir/mensajes.js";
import { etiquetarRoturas } from "../src/dirigir/respuestas.js";
import type { Rotura } from "../src/fuerza/index.js";

const r = (linea: number, antes: string, despues: string): Rotura => ({ id: `src/a.ts#x#${linea}#0`, archivo: "src/a.ts", linea, columna: 1, operador: "< por <=", antes, despues });
const vivas = etiquetarRoturas([r(12, "  if (x < 10) return 1;", "  if (x <= 10) return 1;"), r(30, "  return a + b;", "  return a - b;")]);

describe("encargoReforzar", () => {
  const t = encargoReforzar({ objetivo: "Sube la fuerza de las pruebas de src/a.ts", archivos: ["src/a.ts"], vivas, liston: 0.8, porcentaje: 0.54 });
  it("trae el objetivo, la fuerza actual y el listón", () => {
    expect(t).toContain("Sube la fuerza de las pruebas de src/a.ts");
    expect(t).toMatch(/54 %/);
    expect(t).toMatch(/80 %/);
  });
  it("lista cada rotura viva con etiqueta, archivo, línea y lo que se cambió", () => {
    expect(t).toContain("R1");
    expect(t).toContain("src/a.ts:12");
    expect(t).toContain("if (x < 10) return 1;");
    expect(t).toContain("if (x <= 10) return 1;");
    expect(t).toContain("R2");
    expect(t).toContain("src/a.ts:30");
  });
  it("dice que solo se tocan pruebas, no se quitan ni se debilitan, y cómo declarar una equivalente", () => {
    expect(t).toMatch(/solo puedes añadir o ampliar pruebas/i);
    expect(t).toMatch(/no toques el código/i);
    expect(t).toMatch(/EQUIVALENTE R\d/);
  });
});

describe("encargoCambiar", () => {
  it("lleva el objetivo y pide pruebas del cambio", () => {
    const t = encargoCambiar({ objetivo: "Haz que dentro() acepte los bordes", archivos: [] });
    expect(t).toContain("Haz que dentro() acepte los bordes");
    expect(t).toMatch(/pruebas/i);
    expect(t).toMatch(/Esme medirá/i);
  });
});

describe("pedirRefuerzo (rondas siguientes)", () => {
  it("dice qué ronda es, cuánto llevan las pruebas y las roturas que siguen vivas", () => {
    const t = pedirRefuerzo({ ronda: 2, de: 3, vivas, liston: 0.8, porcentaje: 0.67, clase: "cambiar" });
    expect(t).toMatch(/ronda 2 de 3/i);
    expect(t).toMatch(/67 %/);
    expect(t).toContain("src/a.ts:30");
  });
  it("en «cambiar» no limita a pruebas solo; en «reforzar» sí", () => {
    expect(pedirRefuerzo({ ronda: 2, de: 3, vivas, liston: 0.8, porcentaje: 0.5, clase: "reforzar" })).toMatch(/solo pruebas|solo puedes/i);
    expect(pedirRefuerzo({ ronda: 2, de: 3, vivas, liston: 0.8, porcentaje: 0.5, clase: "cambiar" })).not.toMatch(/solo puedes añadir o ampliar pruebas/i);
  });
});

describe("rechazoDeRefuerzo", () => {
  it("devuelve cada motivo con su archivo y dice qué se dejó como estaba", () => {
    const t = rechazoDeRefuerzo([{ ruta: "src/a.ts", tipo: "toca-codigo", detalle: "cambiaste src/a.ts, que no es un archivo de prueba" }], ["src/a.ts"]);
    expect(t).toMatch(/rechaz/i);
    expect(t).toContain("src/a.ts");
    expect(t).toMatch(/dejé|dejado|como estaba/i);
  });
});

describe("peticionLector", () => {
  const entrada = { objetivo: "Sube la fuerza", clase: "reforzar" as const, diff: "diff --git a/x b/x\n+nuevo", vivas, equivalentes: [{ etiqueta: "R2", razon: "da lo mismo" }], liston: 0.8, archivos: [{ archivo: "src/a.ts", porcentaje: 0.75 }] };
  it("trae el cambio, las vivas, lo que la autora dio por equivalente y el formato exacto de respuesta", () => {
    const t = peticionLector(entrada);
    expect(t).toContain("diff --git a/x b/x");
    expect(t).toContain("R1");
    expect(t).toMatch(/R2.*da lo mismo/s);
    expect(t).toMatch(/\"objeciones\"/);
    expect(t).toMatch(/\"equivalentes\"/);
    expect(t).toMatch(/archivo y línea/i);
  });
  it("en la segunda ronda trae las objeciones anteriores con la respuesta de la autora", () => {
    const t = peticionLector({ ...entrada, anteriores: [{ id: "O1", archivo: "src/a.ts", linea: 12, texto: "no se prueba el borde", respuesta: "añadí la prueba" }] });
    expect(t).toContain("O1");
    expect(t).toContain("no se prueba el borde");
    expect(t).toContain("añadí la prueba");
    expect(t).toMatch(/solo las que siguen en pie/i);
  });
  it("un cambio enorme se recorta diciéndolo", () => {
    const t = peticionLector({ ...entrada, diff: "x".repeat(200_000) });
    expect(t.length).toBeLessThan(120_000);
    expect(t).toMatch(/recortado/i);
  });
});

describe("respuestaAObjeciones", () => {
  it("lista las objeciones con id, archivo y línea y pide «RESPUESTA O1: …»", () => {
    const t = respuestaAObjeciones([{ id: "O1", archivo: "src/a.ts", linea: 12, texto: "falta el borde" }]);
    expect(t).toContain("O1");
    expect(t).toContain("src/a.ts:12");
    expect(t).toContain("RESPUESTA O1:");
  });
});

describe("recortar", () => {
  it("no toca lo corto y avisa de lo recortado", () => {
    expect(recortar("abc", 10)).toBe("abc");
    expect(recortar("a".repeat(50), 10)).toMatch(/recortado/i);
  });
});

describe("la muestra, las trampas y el código completo para el lector", () => {
  it("al autor se le dice que la lista es solo una muestra y que habrá roturas que no verá", () => {
    const t = encargoReforzar({ objetivo: "Sube la fuerza", archivos: ["src/a.ts"], vivas, liston: 0.8, porcentaje: 0.5 });
    expect(t).toMatch(/solo una MUESTRA/);
    expect(t).toMatch(/roturas que no te enseña/);
    expect(pedirRefuerzo({ ronda: 2, de: 3, vivas, liston: 0.8, porcentaje: 0.5, clase: "cambiar" })).toMatch(/solo una MUESTRA/);
  });
  it("se le prohíbe leer el texto del código fuente y tocar ayudantes que ya existían", () => {
    const t = encargoReforzar({ objetivo: "Sube la fuerza", archivos: ["src/a.ts"], vivas, liston: 0.8, porcentaje: 0.5 });
    expect(t).toMatch(/No leas el texto de archivos del código fuente/);
    expect(t).toMatch(/ayudantes compartidos que ya existían/);
    expect(encargoCambiar({ objetivo: "x", archivos: [] })).toMatch(/No leas el texto/);
  });
  const base = { objetivo: "Sube la fuerza", clase: "reforzar" as const, diff: "+ it('x')", vivas, equivalentes: [{ etiqueta: "R2", razon: "da lo mismo" }], liston: 0.8, archivos: [{ archivo: "src/a.ts", porcentaje: 0.9 }] };
  it("el lector recibe el código fuente COMPLETO de lo que se mide, y no solo la razón de la autora", () => {
    const t = peticionLector({ ...base, fuentes: [{ archivo: "src/a.ts", texto: "export const sumar = (a, b) => a + b;\n// fin del archivo completo" }] });
    expect(t).toContain("El código fuente COMPLETO");
    expect(t).toContain("--- src/a.ts");
    expect(t).toContain("// fin del archivo completo");
  });
  it("si no se le pasa el código, se le dice que no dé por buena una equivalente que no puede ver", () => {
    expect(peticionLector(base)).toMatch(/No se te pasa el código fuente/);
  });
  it("se le pregunta por el acoplamiento a la implementación y se le prohíbe inventar etiquetas", () => {
    const t = peticionLector(base);
    expect(t).toMatch(/ACOPLAMIENTO/);
    expect(t).toMatch(/SOLO las etiquetas de roturas que aparecen arriba/);
  });
});

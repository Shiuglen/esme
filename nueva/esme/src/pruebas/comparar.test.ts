// Comparar con hechos lo que hicieron varias IAs con la misma tarea.
import { describe, expect, it } from "vitest";
import { archivosComparados, cambiosDe, frases, planDe, sugerencia, type Participante } from "@/nucleo/comparar";
import { comoSePaga, nombreModelo, proveedorDe } from "@/nucleo/proveedores";

const parche = (ruta: string, quita: string, pone: string[]) => `diff --git a/${ruta} b/${ruta}\nindex 111..222 100644\n--- a/${ruta}\n+++ b/${ruta}\n@@ -1,3 +1,${2 + pone.length} @@\n contexto\n-${quita}\n${pone.map((l) => `+${l}`).join("\n")}\n fin\n`;
const A = parche("informe.js", "viejo", ["nuevo"]) + parche("src/resumen.js", "x", ["a", "b", "c"]);
const B = parche("informe.js", "viejo", ["nuevo"]) + parche("src/resumen.js", "x", ["de otra forma", "b", "c", "d", "e"]);
const p = (id: string, extra: Partial<Participante>): Participante => ({ id, nombre: id, termino: true, veredicto: "comprobado", cambios: cambiosDe(A), ms: 30_000, ...extra });

describe("los cambios de cada IA", () => {
  it("un parche se parte por archivo, con sus líneas de más y de menos", () => {
    expect(cambiosDe(A).map((c) => [c.ruta, c.mas, c.menos])).toEqual([["informe.js", 1, 1], ["src/resumen.js", 3, 1]]);
    expect(cambiosDe("")).toEqual([]);
  });
  it("dice en qué archivos hicieron lo mismo y en cuáles no, con los distintos primero", () => {
    const r = archivosComparados([p("claude", {}), p("deepseek", { cambios: cambiosDe(B) })]);
    expect(r).toEqual([{ ruta: "src/resumen.js", quienes: ["claude", "deepseek"], todas: true, igual: false }, { ruta: "informe.js", quienes: ["claude", "deepseek"], todas: true, igual: true }]);
  });
  it("un archivo que solo tocó una no cuenta como coincidencia", () => {
    const r = archivosComparados([p("a", {}), p("b", { cambios: cambiosDe(parche("informe.js", "viejo", ["nuevo"])) })]);
    expect(r.find((x) => x.ruta === "src/resumen.js")).toMatchObject({ quienes: ["a"], todas: false, igual: false });
  });
});

describe("la sugerencia es una regla a la vista", () => {
  it("entre las que pasaron, el cambio más corto, y dice por qué con las cifras", () => {
    expect(sugerencia([p("Claude Haiku", {}), p("DeepSeek", { cambios: cambiosDe(B) })])).toEqual({ id: "Claude Haiku", motivo: "Claude Haiku pasó la comprobación con el cambio más corto (6 líneas frente a 8)." });
  });
  it("si solo una pasó, es esa; si ninguna, no sugiere ninguna", () => {
    expect(sugerencia([p("a", { veredicto: "no-paso" }), p("b", {})])).toMatchObject({ id: "b", motivo: "b es la única que pasó la comprobación." });
    expect(sugerencia([p("a", { veredicto: "no-paso" }), p("b", { veredicto: "no-paso" })])).toMatchObject({ id: null, motivo: expect.stringMatching(/Ninguna pasó/) });
  });
  it("una que pasó con avisos (tocó las pruebas) no se sugiere; y mientras alguna trabaja, no hay sugerencia", () => {
    expect(sugerencia([p("a", { conAviso: true }), p("b", { veredicto: "no-paso" })]).id).toBeNull();
    expect(sugerencia([p("a", {}), p("b", { termino: false, cambios: null })])).toEqual({ id: null, motivo: "" });
  });
  it("a igual tamaño gana la que pasó a la primera, antes que la más rápida", () => {
    const otroIgual = cambiosDe(parche("informe.js", "viejo", ["nuevo"]) + parche("src/resumen.js", "x", ["1", "2", "3"]));
    expect(sugerencia([p("Claude Haiku", { arreglos: 1, ms: 10_000 }), p("DeepSeek", { cambios: otroIgual, ms: 50_000 })])).toEqual({ id: "DeepSeek", motivo: "DeepSeek pasó la comprobación a la primera; Claude Haiku necesitó que Esme le devolviera el fallo. El tamaño del cambio es el mismo." });
  });
  it("si hicieron exactamente lo mismo, lo dice", () => {
    expect(sugerencia([p("a", {}), p("b", {})]).motivo).toMatch(/exactamente el mismo cambio/);
  });
});

describe("el resumen, en frases", () => {
  it("quién pasó y dónde coinciden y difieren", () => {
    expect(frases([p("Claude Haiku", {}), p("DeepSeek", { cambios: cambiosDe(B) })])).toEqual(["Las dos pasaron la comprobación.", "Coinciden en informe.js y difieren en src/resumen.js."]);
    expect(frases([p("Claude Haiku", {}), p("Gemma", { veredicto: "no-paso", cambios: cambiosDe(B) })])[0]).toBe("Pasó la comprobación Claude Haiku; Gemma no.");
  });
  it("mientras trabajan dice quién falta, sin comparar todavía", () => {
    expect(frases([p("Claude Haiku", {}), p("DeepSeek", { termino: false, cambios: null })])).toEqual(["Claude Haiku ya terminó; falta DeepSeek."]);
  });
});

describe("nombres, marca y cómo se paga cada IA", () => {
  it("los nombres se dicen como los conoce la gente", () => {
    expect(nombreModelo("opencode-cli/opencode/deepseek-v4.1-flash-free")).toBe("DeepSeek V4.1 Flash");
    expect(nombreModelo("opencode-cli/openrouter/x-ai/grok-4.20")).toBe("Grok 4.20");
    expect(nombreModelo("opencode-cli/openrouter/google/gemini-4-neon")).toBe("Gemini 4 Neon");
    expect(nombreModelo("openrouter/nvidia/nemotron-3-ultra-550b-a55b:free")).toBe("Nemotron 3 Ultra");
    expect(nombreModelo("openrouter/google/gemma-4-31b-it:free")).toBe("Gemma 4");
    expect(nombreModelo("falso")).toBe("Ensayo A");
  });
  it("el logo sale de quién hizo la IA, aunque llegue por otro camino", () => {
    expect(proveedorDe("opencode-cli/opencode/deepseek-v4.1-flash-free")?.id).toBe("deepseek");
    expect(proveedorDe("opencode-cli/openrouter/x-ai/grok-4.20")?.id).toBe("grok");
    expect(proveedorDe("claude-code/haiku")?.id).toBe("claude");
    expect(proveedorDe("openrouter/nvidia/nemotron-3-ultra-550b-a55b:free")?.id).toBe("openrouter");
  });
  it("dice cómo se paga", () => {
    expect(comoSePaga("claude-code/haiku")).toBe("con tu plan");
    expect(comoSePaga("opencode-cli/opencode/deepseek-v4.1-flash-free")).toBe("gratis");
    expect(comoSePaga("opencode-cli/openrouter/x-ai/grok-4.20")).toBe("con tu cuenta de OpenCode");
    expect(comoSePaga("openrouter/nvidia/nemotron-3-ultra-550b-a55b:free")).toBe("gratis");
  });
});

describe("lo que queda del plan de Claude", () => {
  const planes = { claude: { five_hour: { ventana: "five_hour", estado: "aviso" as const, usado: 0.62, renueva: Date.UTC(2030, 0, 1, 15, 0), en: 1 } } };
  it("lo dice con el porcentaje y cuándo se renueva, solo para Claude con tu plan", () => {
    expect(planDe(planes, "claude-code/haiku", Date.UTC(2030, 0, 1, 12, 0))).toMatch(/^Tu plan de Claude: 62 % de la ventana de 5 horas gastado; se renueva a las /);
    expect(planDe(planes, "openrouter/x")).toBeUndefined();
    expect(planDe({}, "claude-code/haiku")).toBeUndefined();
    expect(planDe({ claude: { five_hour: { ventana: "five_hour", estado: "permitido", renueva: Date.UTC(2030, 0, 1, 15, 0), en: 1 } } }, "claude-code/haiku", Date.UTC(2030, 0, 1, 12, 0))).toMatch(/^Tu plan de Claude va dentro del límite; se renueva a las /);
  });
});

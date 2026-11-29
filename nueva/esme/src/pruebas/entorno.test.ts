import { describe, expect, it } from "vitest";
// @ts-expect-error guion de arranque en JavaScript plano
import { clavesDeArchivo, clavesPuestas, entornoLimpio } from "../../scripts/entorno-limpio.mjs";

describe("el entorno que recibe el harness", () => {
  it("abierta desde una sesión de Claude Code, no hereda las credenciales de esa sesión", () => {
    const e = entornoLimpio({ CLAUDECODE: "1", ANTHROPIC_API_KEY: "de-la-sesion", ANTHROPIC_AUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "u", OPENROUTER_API_KEY: "mia", PATH: "/bin" });
    expect(e).toEqual({ OPENROUTER_API_KEY: "mia", PATH: "/bin" });
    expect(clavesPuestas(e)).toEqual(["openrouter"]);
  });
  it("abierta por la persona en su terminal, sus claves se respetan (y solo se dicen los nombres)", () => {
    const e = entornoLimpio({ ANTHROPIC_API_KEY: "mia", DEEPSEEK_API_KEY: "otra", OPENAI_API_KEY: "  " });
    expect(clavesPuestas(e)).toEqual(["anthropic", "deepseek"]);
    expect(JSON.stringify(clavesPuestas(e))).not.toMatch(/mia|otra/);
  });
  it("lee las claves del archivo privado: solo variables de proveedores conocidos, y el entorno manda", () => {
    const texto = "# mis claves\nOPENROUTER_API_KEY=abc\n\nexport DEEPSEEK_API_KEY='def'\nPATH=/malo\nLD_PRELOAD=x\nOPENAI_API_KEY=\n";
    expect(clavesDeArchivo(texto, {})).toEqual({ OPENROUTER_API_KEY: "abc", DEEPSEEK_API_KEY: "def" });
    expect(clavesDeArchivo(texto, { OPENROUTER_API_KEY: "del-entorno" })).toEqual({ DEEPSEEK_API_KEY: "def" });
  });
});

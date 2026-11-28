// El lector independiente: prueba candidatos en orden hasta que uno contesta con una respuesta legible; lo que falla se anota.
// El llamador por la fábrica se prueba con modelos de ensayo (sin red).
import { describe, expect, it } from "vitest";
import { crearLlamadorPorFabrica, leerCambio, type Llamador, type RespuestaLlamada } from "../src/dirigir/lector.js";
import { etiquetarRoturas } from "../src/dirigir/respuestas.js";
import { fabricaFalsa } from "../src/servidor/index.js";
import { carpetaDePrueba } from "./ayudas/fuerza.js";

const vacio = { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 };
const ok = (texto: string, extra: Partial<RespuestaLlamada> = {}): RespuestaLlamada => ({ texto, llamadas: 1, uso: { entrada: 100, salida: 20, cacheLeida: 0, cacheEscrita: 0 }, costePagadoUSD: 0, ms: 50, ...extra });
const entrada = { objetivo: "x", clase: "reforzar" as const, diff: "d", vivas: etiquetarRoturas([]), equivalentes: [], liston: 0.8, archivos: [] };
const candidatos = [
  { id: "openrouter/a:free", casa: "openrouter" as const, mismaCasa: false, motivo: "otra casa" },
  { id: "claude-code/sonnet", casa: "anthropic" as const, mismaCasa: true, motivo: "otro Claude" },
];

describe("leerCambio", () => {
  it("usa el primer candidato que contesta bien y lo dice (modelo, casa y si es la misma casa)", async () => {
    const llamar: Llamador = async (m) => ok(m === "openrouter/a:free" ? "{\"objeciones\": [{\"archivo\":\"a.ts\",\"linea\":3,\"texto\":\"falta\"}], \"equivalentes\": []}" : "no debería llegar");
    const r = await leerCambio({ llamar, candidatos, entrada, etiquetas: [] });
    expect(r).toMatchObject({ ok: true, modelo: "openrouter/a:free", casa: "openrouter", mismaCasa: false });
    if (!r.ok) return;
    expect(r.objeciones).toEqual([{ archivo: "a.ts", linea: 3, texto: "falta" }]);
    expect(r.fallidos).toEqual([]);
    expect(r.llamada.llamadas).toBe(1);
  });

  it("si el primero falla (sin clave, sin cuota, error), prueba el siguiente y anota por qué cayó el primero", async () => {
    const llamar: Llamador = async (m) => (m.startsWith("openrouter/") ? { ...ok(""), error: "falta la clave de OpenRouter" } : ok("{\"objeciones\": [], \"equivalentes\": []}"));
    const r = await leerCambio({ llamar, candidatos, entrada, etiquetas: [] });
    expect(r).toMatchObject({ ok: true, modelo: "claude-code/sonnet", mismaCasa: true });
    if (!r.ok) return;
    expect(r.fallidos).toEqual([expect.objectContaining({ modelo: "openrouter/a:free", porque: expect.stringContaining("falta la clave") })]);
  });

  it("una respuesta que no se entiende cuenta como fallo, nunca como «sin objeciones»", async () => {
    const llamar: Llamador = async (m) => ok(m.startsWith("openrouter/") ? "Todo me parece perfecto." : "{\"objeciones\": [], \"equivalentes\": []}");
    const r = await leerCambio({ llamar, candidatos, entrada, etiquetas: [] });
    expect(r.ok && r.modelo).toBe("claude-code/sonnet");
    if (r.ok) expect(r.fallidos[0]!.porque).toMatch(/JSON|entender|legible/i);
  });

  it("si ninguno contesta, no hay lector: ok es falso y están todos los motivos", async () => {
    const llamar: Llamador = async () => ({ ...ok(""), error: "sin cuota" });
    const r = await leerCambio({ llamar, candidatos, entrada, etiquetas: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fallidos.map((f) => f.modelo)).toEqual(["openrouter/a:free", "claude-code/sonnet"]);
  });

  it("sin candidatos, tampoco inventa un lector", async () => {
    const r = await leerCambio({ llamar: async () => ok("{}"), candidatos: [], entrada, etiquetas: [] });
    expect(r).toMatchObject({ ok: false, fallidos: [] });
  });

  it("un llamador que lanza una excepción no tumba el flujo", async () => {
    const llamar: Llamador = async (m) => { if (m.startsWith("openrouter/")) throw new Error("se cayó"); return ok("{\"objeciones\": [], \"equivalentes\": []}"); };
    const r = await leerCambio({ llamar, candidatos, entrada, etiquetas: [] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.fallidos[0]!.porque).toContain("se cayó");
  });
});

describe("crearLlamadorPorFabrica", () => {
  it("hace una pregunta a un modelo y devuelve su texto, sus fichas y su coste, sin darle herramientas", async () => {
    const vistas: string[] = [];
    const fabrica = fabricaFalsa({ "falso:lector": (p) => { vistas.push(JSON.stringify(p.herramientas.map((h) => h.nombre))); return { texto: "{\"objeciones\": [], \"equivalentes\": []}" }; } });
    const llamar = crearLlamadorPorFabrica({ fabrica, raiz: await carpetaDePrueba("lector-") });
    const r = await llamar("falso:lector", "pregunta", new AbortController().signal);
    expect(r.error).toBeUndefined();
    expect(r.texto).toContain("objeciones");
    expect(r.llamadas).toBe(1);
    expect(r.uso.entrada).toBeGreaterThan(0);
    expect(vistas).toEqual(["[]"]);
  });

  it("un modelo que falla da un error con su motivo, no una excepción", async () => {
    const fabrica = fabricaFalsa({ "falso:malo": () => ({ error: "modelo sin cuota o saldo (insufficient quota)" }) });
    const llamar = crearLlamadorPorFabrica({ fabrica, raiz: await carpetaDePrueba("lector-") });
    const r = await llamar("falso:malo", "pregunta", new AbortController().signal);
    expect(r.error).toBeTruthy();
    expect(r.texto).toBe("");
  });

  it("un modelo que no existe se dice sin lanzar", async () => {
    const llamar = crearLlamadorPorFabrica({ fabrica: fabricaFalsa({}), raiz: await carpetaDePrueba("lector-") });
    expect((await llamar("falso:nada", "x", new AbortController().signal)).error).toMatch(/desconocido/);
  });
});
void vacio;

// Con una IA de verdad, el proveedor a veces contesta «saturado» (429) o se cae la red. Visto el 21-nov-2026 en la primera tarea
// real pedida desde la app: el turno murió en 2 s, se dio por «terminado» y el bucle de arreglo gastó dos intentos más contra la
// misma IA saturada. Aquí: se espera y se reintenta lo transitorio; un turno que falla no se comprueba ni se «arregla».
import { describe, expect, it } from "vitest";
import { createAssistantMessageEventStream, type AssistantMessage, type AssistantMessageEvent } from "@earendil-works/pi-ai";
import type { Guion } from "../src/falsos/index.js";
import { transmitirConReintentos } from "../src/adaptadores/pi/reintentos-pi.js";
import { motivoDeError } from "../src/nucleo/reintentos.js";
import { fabricaFalsa } from "../src/servidor/index.js";
import { itBwrap } from "./ayudas/aislamiento.js";
import { leerLog, levantar } from "./ayudas/servidor.js";
import { repoTemporal } from "./ayudas/temporales.js";

const mensaje = (extra: Partial<AssistantMessage>): AssistantMessage => ({ role: "assistant", content: [], api: "x", provider: "p", model: "m", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 1, ...extra } as AssistantMessage);
const flujo = (eventos: AssistantMessageEvent[]) => { const s = createAssistantMessageEventStream(); for (const e of eventos) s.push(e); return s; };
const fallo = (texto: string) => { const m = mensaje({ stopReason: "error", errorMessage: texto }); return flujo([{ type: "start", partial: m }, { type: "error", reason: "error", error: m }]); };
const bien = () => { const m = mensaje({ content: [{ type: "text", text: "hola" }] }); return flujo([{ type: "start", partial: m }, { type: "text_delta", contentIndex: 0, delta: "hola", partial: m }, { type: "done", reason: "stop", message: m }]); };
const leer = async (s: AsyncIterable<AssistantMessageEvent>) => { const t: string[] = []; for await (const e of s) t.push(e.type); return t; };
const SATURADA = '429: {"message":"Provider returned error","code":429,"metadata":{"raw":"x:free is temporarily rate-limited upstream."}}';
const rapido = { maximo: 3, esperaBaseMs: 1, esperaMaxMs: 2 };

describe("reintentos con la IA de verdad", () => {
  it("saturada dos veces y luego contesta: espera, reintenta y entrega la respuesta buena", async () => {
    const colas = [fallo(SATURADA), fallo(SATURADA), bien()];
    const avisos: { intento: number; clase: string }[] = [];
    const s = transmitirConReintentos(() => colas.shift()!, { ...rapido, senal: new AbortController().signal, alReintentar: (r) => avisos.push({ intento: r.intento, clase: r.clase }) });
    expect(await leer(s)).toEqual(["start", "text_delta", "done"]);
    expect((await s.result()).stopReason).toBe("stop");
    expect(avisos).toEqual([{ intento: 1, clase: "limite" }, { intento: 2, clase: "limite" }]);
    expect(colas).toHaveLength(0);
  });
  it("si sigue saturada, tras el máximo entrega el error (no reintenta sin fin)", async () => {
    let abiertas = 0;
    const s = transmitirConReintentos(() => { abiertas++; return fallo(SATURADA); }, { ...rapido, senal: new AbortController().signal });
    expect(await leer(s)).toEqual(["start", "error"]);
    expect(abiertas).toBe(4); // la primera y tres reintentos
  });
  it("un error que no es pasajero (clave rechazada) no se reintenta; uno de cuota avisa del corte", async () => {
    let abiertas = 0;
    const cortes: string[] = [];
    const o = { ...rapido, senal: new AbortController().signal, alCorte: (e: string) => cortes.push(e) };
    expect(await leer(transmitirConReintentos(() => { abiertas++; return fallo("401 invalid api key"); }, o))).toEqual(["start", "error"]);
    expect(await leer(transmitirConReintentos(() => { abiertas++; return fallo("402 insufficient credits"); }, o))).toEqual(["start", "error"]);
    expect(abiertas).toBe(2);
    expect(cortes).toEqual(["402 insufficient credits"]);
  });
  it("si falla con la respuesta ya empezada, no se repite (se pagaría dos veces y se duplicaría el texto)", async () => {
    let abiertas = 0;
    const m = mensaje({ stopReason: "error", errorMessage: "503 unavailable" });
    const s = transmitirConReintentos(() => { abiertas++; return flujo([{ type: "start", partial: m }, { type: "text_delta", contentIndex: 0, delta: "ho", partial: m }, { type: "error", reason: "error", error: m }]); }, { ...rapido, senal: new AbortController().signal });
    expect(await leer(s)).toEqual(["start", "text_delta", "error"]);
    expect(abiertas).toBe(1);
  });
  it("al cancelar durante la espera, deja de reintentar", async () => {
    const ctrl = new AbortController();
    let abiertas = 0;
    const s = transmitirConReintentos(() => { abiertas++; return fallo(SATURADA); }, { maximo: 3, esperaBaseMs: 60_000, senal: ctrl.signal, alReintentar: () => ctrl.abort() });
    expect((await leer(s)).at(-1)).toBe("error");
    expect(abiertas).toBe(1);
  });
});

describe("el motivo, dicho para una persona", () => {
  it("no enseña el JSON del proveedor", () => {
    expect(motivoDeError(SATURADA)).toMatch(/saturada/i);
    expect(motivoDeError(SATURADA)).not.toMatch(/[{}"]/);
    expect(motivoDeError("402 insufficient credits")).toMatch(/cuota|saldo/i);
    expect(motivoDeError("fetch failed")).toMatch(/conexión/i);
    expect(motivoDeError("algo raro")).toContain("algo raro");
  });
});

describe("un turno que falla no es un turno terminado", () => {
  itBwrap("si la IA devuelve un error, la tarea queda en «error» con el motivo; no se comprueba ni se intenta arreglar", async () => {
    const tareas: string[] = [];
    const rota: Guion = () => ({ error: "401 invalid api key" });
    const base = fabricaFalsa({ rota });
    const fabrica = { ...base, crear: (a: Parameters<typeof base.crear>[0]) => { tareas.push(a.tarea); return base.crear(a); } };
    const s = await levantar({ config: { fabrica } });
    const c = await s.conectar();
    const carpeta = await repoTemporal({ "package.json": JSON.stringify({ name: "p", scripts: { test: "node -e \"process.exit(3)\"" } }) });
    const r = await c.crearSesion({ carpeta, tarea: "haz algo", modelo: "rota" });
    const fin = await c.esperarEvento(r.sesion, (e) => e.tipo === "tarea.estado" && e.estado === "error", 30_000);
    expect((fin.evento as { motivo?: string }).motivo).toMatch(/401 invalid api key/);
    await s.servidor.cerrar();
    expect(tareas).toHaveLength(1);
    const tipos = leerLog(s.datos, r.sesion).map((x) => x.evento.tipo);
    expect(tipos.filter((t) => t === "verificacion.recibo" || t.startsWith("arreglo."))).toEqual([]);
  }, 60_000);
});

// El lector independiente: otro modelo, distinto del autor, lee el cambio y las roturas que quedan vivas y devuelve objeciones con
// archivo y línea. Aquí, el llamador (una pregunta a un modelo, sin herramientas) y la lectura con candidatos en orden: el primero
// que contesta con una respuesta legible; lo que falla se anota con su motivo. Una respuesta ilegible NUNCA se toma por «sin objeciones».
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Decision, Evento, Politica } from "../contratos/index.js";
import { SesionEnDisco } from "../sesiones/index.js";
import type { FabricaTurnos } from "../servidor/fabrica.js";
import { peticionLector, type EntradaLector } from "./mensajes.js";
import { parsearLector, type AcuerdoEquivalente, type ObjecionLector } from "./respuestas.js";
import type { CandidatoLector } from "./reparto.js";
import type { Casa, Uso } from "./tipos.js";

export type RespuestaLlamada = {
  readonly texto: string;
  readonly llamadas: number;
  readonly uso: Uso;
  readonly costePagadoUSD: number;
  readonly ms: number;
  /** Si la llamada falló: por qué (sin clave, sin cuota, error del proveedor…). */
  readonly error?: string;
};

/** Una pregunta a un modelo, sin herramientas. */
export type Llamador = (modelo: string, pregunta: string, senal: AbortSignal) => Promise<RespuestaLlamada>;

/** El llamador de verdad: lo hace por la fábrica del motor, en una sesión y una carpeta vacías propias, y con una política que niega toda herramienta. */
export function crearLlamadorPorFabrica(o: { readonly fabrica: FabricaTurnos; readonly raiz: string; readonly plazoMs?: number }): Llamador {
  const soloLeer: Politica = {
    decidir: (): Decision => ({ accion: "denegar", perfil: "solo-lectura", motivo: "el lector solo lee lo que Esme le pasa: no usa herramientas" }),
  };
  const aprobador = { pedir: async () => ({ respuesta: "denegar" as const, razon: "el lector no usa herramientas" }) };
  return async (modelo, pregunta, senal) => {
    const inicio = Date.now();
    const fallo = (error: string): RespuestaLlamada => ({ texto: "", llamadas: 0, uso: { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 }, costePagadoUSD: 0, ms: Date.now() - inicio, error });
    const sinModelo = o.fabrica.validar(modelo);
    if (sinModelo) return fallo(sinModelo);
    const trabajo = path.join(o.raiz, "lector-carpeta");
    mkdirSync(trabajo, { recursive: true });
    const ctrl = new AbortController();
    const alAbortar = () => ctrl.abort();
    senal.addEventListener("abort", alAbortar, { once: true });
    const plazo = setTimeout(() => ctrl.abort(), o.plazoMs ?? 300_000);
    let sesion: SesionEnDisco | undefined;
    try {
      sesion = SesionEnDisco.crear(path.join(o.raiz, "lector-sesiones"), { origen: trabajo });
      const flujo = await o.fabrica.crear({ modelo, tarea: pregunta, sesion, carpeta: trabajo, politica: soloLeer, aprobador, plazoAprobacionMs: 1000, herramientas: [], senal: ctrl.signal });
      let recibo: Extract<Evento, { tipo: "recibo" }> | undefined;
      let costeTurno: Extract<Evento, { tipo: "coste.turno" }> | undefined;
      for (let x = await flujo.next(); !x.done; x = await flujo.next()) {
        const ev = x.value as Evento;
        if (ev.tipo === "recibo") recibo = ev;
        if (ev.tipo === "coste.turno") costeTurno = ev;
      }
      if (!recibo) return fallo("el modelo no devolvió ningún recibo");
      const r = recibo.recibo;
      const uso = costeTurno?.uso ?? r.uso;
      if (r.resultado !== "completado") return { ...fallo(r.error ?? `el turno acabó «${r.resultado}»`), llamadas: r.llamadasAlModelo, uso, costePagadoUSD: r.coste.total };
      return { texto: r.textoFinal, llamadas: r.llamadasAlModelo, uso, costePagadoUSD: r.coste.total, ms: Date.now() - inicio };
    } catch (e) {
      return fallo((e as Error).message);
    } finally {
      clearTimeout(plazo);
      senal.removeEventListener("abort", alAbortar);
      sesion?.cerrar();
    }
  };
}

export type LecturaHecha = {
  readonly ok: true;
  readonly modelo: string;
  readonly casa: Casa;
  readonly mismaCasa: boolean;
  readonly objeciones: readonly ObjecionLector[];
  readonly equivalentes: readonly AcuerdoEquivalente[];
  readonly descartadas: number;
  readonly texto: string;
  readonly llamada: RespuestaLlamada;
  /** Lectores que se probaron antes y no contestaron, con su motivo. Sus llamadas también gastaron. */
  readonly fallidos: readonly { readonly modelo: string; readonly porque: string; readonly llamada?: RespuestaLlamada }[];
};
export type LecturaFallida = { readonly ok: false; readonly fallidos: readonly { readonly modelo: string; readonly porque: string; readonly llamada?: RespuestaLlamada }[] };

/** Prueba a los candidatos en orden y se queda con el primero que contesta con algo legible. */
export async function leerCambio(o: {
  readonly llamar: Llamador;
  readonly candidatos: readonly CandidatoLector[];
  readonly entrada: EntradaLector;
  /** Las etiquetas de roturas que se pueden comentar (R1, R2…). */
  readonly etiquetas: readonly string[];
  readonly senal?: AbortSignal;
}): Promise<LecturaHecha | LecturaFallida> {
  const pregunta = peticionLector(o.entrada);
  const fallidos: { modelo: string; porque: string; llamada?: RespuestaLlamada }[] = [];
  const senal = o.senal ?? new AbortController().signal;
  for (const c of o.candidatos) {
    if (senal.aborted) break;
    let r: RespuestaLlamada;
    try { r = await o.llamar(c.id, pregunta, senal); }
    catch (e) { fallidos.push({ modelo: c.id, porque: `la llamada falló: ${(e as Error).message}` }); continue; }
    if (r.error) { fallidos.push({ modelo: c.id, porque: r.error, llamada: r }); continue; }
    const p = parsearLector(r.texto, o.etiquetas);
    if (!p.ok) { fallidos.push({ modelo: c.id, porque: `su respuesta no se pudo entender (${p.motivo})`, llamada: r }); continue; }
    return { ok: true, modelo: c.id, casa: c.casa, mismaCasa: c.mismaCasa, objeciones: p.objeciones, equivalentes: p.equivalentes, descartadas: p.descartadas, texto: r.texto, llamada: r, fallidos };
  }
  return { ok: false, fallidos };
}

// Utilidades comunes de los bucles: numeración de turnos y fábrica de eventos con su cabecera.
import type { Evento, Sesion } from "../contratos/index.js";

let turnoGlobal = 0;
export const siguienteTurno = (): number => ++turnoGlobal;

export type CuerpoEvento<T extends Evento = Evento> = T extends Evento ? Omit<T, "n" | "sesion" | "turno" | "en"> : never;

/** Devuelve una función que completa la cabecera (n creciente, sesión, turno, hora) de cada evento. */
export function fabricaEventos(sesion: Sesion, turno: number): <T extends Evento>(c: CuerpoEvento<T>) => T {
  let n = 0;
  return <T extends Evento>(c: CuerpoEvento<T>): T => ({ ...c, n: ++n, sesion: sesion.id, turno, en: Date.now() }) as unknown as T;
}

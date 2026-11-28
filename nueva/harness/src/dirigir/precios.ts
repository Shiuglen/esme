// Precio de lista de lo que se gastó, para poder comparar aunque la suscripción no cobre por tarea.
// Es una ESTIMACIÓN y el recibo lo dice: los alias de Claude Code (haiku, sonnet, opus) se resuelven dentro del programa oficial al
// modelo vigente de la cuenta, y esta tabla es la que Esme lleva, con su fecha. Si el modelo no está en la tabla, el recibo dice
// «sin dato» y no pone un cero.
import type { Dato, Uso } from "./tipos.js";
import { sinDato } from "./tipos.js";

export type PrecioLista = {
  /** Dólares por millón de fichas. */
  readonly entrada: number;
  readonly salida: number;
  readonly cacheLeida: number;
  readonly cacheEscrita: number;
};

export const FECHA_TABLA_PRECIOS = "2026-11-26";
export const FUENTE_TABLA_PRECIOS =
  "Precios de lista públicos de Anthropic que lleva Esme, escritos a mano el 26-nov-2026. Los alias haiku, sonnet y opus los resuelve Claude Code al modelo vigente de la cuenta: es una estimación SIN CONTRASTAR, no una factura.";
/** El coste que el propio programa de Claude informa por tarea (`total_cost_usd`) no llega a Esme por los eventos del motor, así que la tabla no se ha contrastado con él. */
export const CONTRASTE_TABLA_PRECIOS = "sin-comprobar" as const;
export const NOTA_CONTRASTE_PRECIOS =
  "El coste a precio de lista sale de esta tabla, no de lo que informa el programa de Claude. En una tarea hecha a pelo con las mismas fichas, Claude informó unas 9 veces menos que la tabla (0,022 $ frente a 0,188 $): hasta contrastarla, no compares este coste con el de otra herramienta que cuente de otra forma.";

const TABLA: ReadonlyArray<{ readonly patron: RegExp; readonly precio: PrecioLista }> = [
  { patron: /^claude-code\/haiku$/, precio: { entrada: 1, salida: 5, cacheLeida: 0.1, cacheEscrita: 1.25 } },
  { patron: /^claude-code\/sonnet$/, precio: { entrada: 3, salida: 15, cacheLeida: 0.3, cacheEscrita: 3.75 } },
  { patron: /^claude-code\/opus$/, precio: { entrada: 5, salida: 25, cacheLeida: 0.5, cacheEscrita: 6.25 } },
  // Los modelos gratis de OpenRouter y OpenCode valen cero de verdad (su precio de lista es cero).
  { patron: /^openrouter\/.+:free$/, precio: { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 } },
  { patron: /^opencode-cli\/opencode\/.+-free$/, precio: { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 } },
  // Los modelos de ensayo no cuestan nada: no hay red.
  { patron: /^falso(:.*)?$/, precio: { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 } },
];

export function precioDeLista(modelo: string): PrecioLista | undefined {
  return TABLA.find((t) => t.patron.test(modelo))?.precio;
}

/** Dólares a precio de lista de ese uso con ese modelo; `sinDato` si el modelo no está en la tabla. */
export function costeALista(modelo: string, uso: Uso): Dato<number> {
  const p = precioDeLista(modelo);
  if (!p) return sinDato(`el modelo ${modelo} no está en la tabla de precios de Esme (${FECHA_TABLA_PRECIOS})`);
  return (uso.entrada * p.entrada + uso.salida * p.salida + uso.cacheLeida * p.cacheLeida + uso.cacheEscrita * p.cacheEscrita) / 1_000_000;
}

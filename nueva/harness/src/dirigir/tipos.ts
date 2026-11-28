// «Dirigir»: la persona da un objetivo sobre una carpeta y Esme elige la IA, trabaja en una copia aislada, comprueba con fuerza,
// pide refuerzo si el verde es flojo, hace leer el cambio a otra IA y entrega un recibo completo. Aquí, los tipos comunes.
import type { MedidaFuerza, Rotura } from "../fuerza/index.js";

export type ClaseObjetivo = "reforzar" | "cambiar";

/** De qué casa es un modelo: sirve para decir si el lector es de otra casa que el autor. */
export type Casa = "anthropic" | "openrouter" | "opencode" | "google" | "falso" | "otra";

export const LISTON_DIRIGIR = 0.8;
export const INTENTOS_POR_DEFECTO = 3;

/** Un dato que no se pudo obtener se dice, con su motivo. Nunca se deja en cero ni se inventa. */
export type SinDato = { readonly sinDato: true; readonly motivo: string };
export type Dato<T> = T | SinDato;
export const sinDato = (motivo: string): SinDato => ({ sinDato: true, motivo });
export const esSinDato = (x: unknown): x is SinDato => typeof x === "object" && x !== null && (x as { sinDato?: unknown }).sinDato === true;

export function casaDe(modelo: string): Casa {
  if (modelo.startsWith("claude-code/") || modelo.startsWith("anthropic/")) return "anthropic";
  if (modelo.startsWith("falso")) return "falso";
  if (modelo.startsWith("openrouter/")) return "openrouter";
  if (modelo.startsWith("opencode-cli/")) return "opencode";
  if (modelo.startsWith("gemini-cli/") || modelo.startsWith("google/")) return "google";
  return "otra";
}

export type Uso = { readonly entrada: number; readonly salida: number; readonly cacheLeida: number; readonly cacheEscrita: number };
export const USO_VACIO: Uso = { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 };
export const sumarUso = (a: Uso, b: Uso): Uso => ({ entrada: a.entrada + b.entrada, salida: a.salida + b.salida, cacheLeida: a.cacheLeida + b.cacheLeida, cacheEscrita: a.cacheEscrita + b.cacheEscrita });

/** Una rotura que las pruebas no atraparon, con la etiqueta corta que se le da a la IA (R1, R2…). */
export type RoturaEtiquetada = { readonly etiqueta: string; readonly rotura: Rotura };

export type Medicion = MedidaFuerza;

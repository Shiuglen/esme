// Los niveles de esfuerzo (operador, 13-nov: «ponle niveles de esfuerzo»): cuánto pones en un encargo, dicho en palabras de
// persona y no de modelos. Cada nivel se traduce aquí, y solo aquí, a lo que Esme ya sabe hacer: el modelo barato fijo,
// la escalera automática, el modelo más fuerte fijo, o varias IAs a la vez (futuros.ts). Puro: la ventana lo importa.
import type { Peldano } from './escalera'

export type Esfuerzo = 'rapido' | 'normal' | 'a-fondo' | 'maximo'
export const ESFUERZOS: readonly { id: Esfuerzo; nombre: string; pista: string }[] = [
  { id: 'rapido', nombre: 'Rápido', pista: 'El modelo más ligero de tu IA, sin subir: lo más barato y lo antes posible.' },
  { id: 'normal', nombre: 'Normal', pista: 'Empieza ligero donde se puede comprobar y sube de modelo solo si la comprobación falla.' },
  { id: 'a-fondo', nombre: 'A fondo', pista: 'El modelo más fuerte de tu IA desde el principio.' },
  { id: 'maximo', nombre: 'Máximo', pista: 'Varias de tus IAs a la vez con la misma tarea; te quedas con la que pasa.' },
]
export const esEsfuerzo = (x: unknown): x is Esfuerzo => typeof x === 'string' && ESFUERZOS.some((e) => e.id === x)
/** Cuántas IAs compiten en «Máximo». */
export const FUTUROS_MAXIMO = 3

/** La configuración de la tarea para un nivel, con los peldaños del proveedor (de abajo arriba). `null`: el nivel pide un
 *  modelo que este proveedor no deja elegir (no tiene peldaños), y la tarea sigue como en «Normal». «Máximo» no cambia la
 *  configuración de cada una: lo que cambia es que van varias (futuros.ts). */
export function configDeEsfuerzo(e: Esfuerzo, peldanos: readonly Peldano[]): Record<string, string> | null {
  if (e === 'normal' || e === 'maximo') return {}
  const p = e === 'rapido' ? peldanos[0] : peldanos[peldanos.length - 1]
  return p ? { escalera: 'fija', model: p.id } : null
}

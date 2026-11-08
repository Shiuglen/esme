// La lógica del primer arranque (spec v1): puro, para probar la elección y el orden de las fases sin pintar nada.
import type { PlantillaCasa } from './plantillas-casa'

export const FASES = ['hola', 'oficio', 'montaje', 'tarea', 'fin'] as const
export type Fase = (typeof FASES)[number]
export const siguiente = (f: Fase): Fase => FASES[Math.min(FASES.indexOf(f) + 1, FASES.length - 1)]

const GENERAL = 'esme.casa.esme'
/** Qué oficio monta la elección y con qué primera tarea: una plantilla de casa (su success.task), o tus palabras
 *  (el oficio general de Esme y tu texto, si tiene sustancia; si no, la tarea de ejemplo de Esme). */
export function eleccionArranque(plantillas: PlantillaCasa[], eleccion: { id?: string; libre?: string }): { plantillaId: string; primeraTarea: string } {
  const de = (id: string) => plantillas.find((p) => p.id === id) ?? plantillas.find((p) => p.id === GENERAL) ?? plantillas[0]
  if (eleccion.id !== undefined) { const p = plantillas.some((x) => x.id === eleccion.id) ? de(eleccion.id) : de(GENERAL); return { plantillaId: p.id, primeraTarea: p.success.task } }
  const libre = (eleccion.libre ?? '').trim(), esme = de(GENERAL)
  return { plantillaId: esme.id, primeraTarea: libre.length >= 12 ? libre : esme.success.task }
}

/** La plantilla que la bienvenida recomienda: la de Esme, que vale para cualquier trabajo y se cambia luego. */
export const RECOMENDADA = GENERAL
/** Las que solo valen con un permiso firmado: van al final, para que nadie empiece por ahí sin querer. */
const CON_PERMISO = new Set(['esme.casa.auditoria'])
/** El orden de la bienvenida: la recomendada primero, las que piden permiso al final, y las demás como vienen. */
export function ordenArranque(plantillas: PlantillaCasa[]): PlantillaCasa[] {
  const peso = (p: PlantillaCasa) => (p.id === RECOMENDADA ? 0 : CON_PERMISO.has(p.id) ? 2 : 1)
  return [...plantillas].sort((a, b) => peso(a) - peso(b))
}
// La primera tarea no trabaja a ciegas. Sin carpeta elegida, una tarea trabaja en una carpeta nueva y vacía: si lo que
// pide es leer tus ficheros, su primer resultado sería «la carpeta está vacía» (medido el 8-nov con
// scripts/primer-resultado.mjs). Entonces la bienvenida ofrece primero elegir la carpeta, o cambiar a una tarea que
// no los necesita. No bloquea: si la detección se equivoca, «Encargar sin carpeta» sigue ahí.
const TUS_FICHEROS = /\b(?:mis?|tus?|nuestr[oa]s?|est[ea]s?|est[oa]s|los|las)\s+(?:carpeta|ficheros?|archivos?|documentos?|proyecto|c[oó]digo|repo(?:sitorio)?)\b/i
/** Si el texto pide trabajar con TUS ficheros (los de una carpeta tuya), no con algo nuevo. */
export const pideTusFicheros = (texto: string): boolean => TUS_FICHEROS.test(texto)
/** Si la primera tarea se quedaría sin lo que necesita: lee tus ficheros y no hay carpeta elegida. */
export const faltaCarpeta = (texto: string, carpeta: string | null): boolean => carpeta === null && pideTusFicheros(texto)
/** Una primera tarea útil sin ficheros: deja algo tuyo en la carpeta (que puedes aplicar) y te contesta. */
export const TAREA_SIN_FICHEROS = 'Escribe en «plan.md» un plan de cinco pasos para organizar mi semana de trabajo y dime qué haría primero el lunes.'

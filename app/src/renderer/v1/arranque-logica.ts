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

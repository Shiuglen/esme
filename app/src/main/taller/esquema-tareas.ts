// tareas.json: lo que el Taller guarda de cada tarea (revisión del 7-nov, B-23 y B-60).
//
// Sigue siendo una lista, y la versión del esquema va en cada tarea (`esquema`), no en un sobre. Una versión anterior de
// la app que encontrara un objeto empezaría vacía y lo pisaría en su primer guardado: con la lista, la de antes y la de
// ahora leen el mismo fichero (y también lo leen la curva del Taller y el cerebro).
// Puro: aquí solo se decide qué se puede leer; taller.ts decide qué hacer con lo que no.

/** El esquema de hoy. Una tarea sin `esquema` es de antes del 8-nov-2026 (esquema 0). */
export const ESQUEMA_TAREAS = 1

/** Las tareas del texto de tareas.json, o null si no es una lista: roto o de una forma que no es la nuestra. Lo que no se
 *  puede leer no se pisa: se aparta. */
export function leerTareas(texto: string): unknown[] | null {
  try {
    const crudo: unknown = JSON.parse(texto)
    return Array.isArray(crudo) ? crudo : null
  } catch { return null }
}

/** La versión de una tarea guardada: la suya si la trae, 0 si es de antes de que existiera. */
export function esquemaDe(t: { esquema?: unknown }): number {
  return typeof t.esquema === 'number' && Number.isInteger(t.esquema) && t.esquema >= 0 ? t.esquema : 0
}

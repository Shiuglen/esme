// La lógica del primer arranque (spec v1): puro, para probar el orden de las fases sin pintar nada.
// 9-nov: sin plantillas de serie (operador). La bienvenida ya no pregunta «¿A qué te dedicas?» ni enseña cartas de plantillas:
// Esme saluda y va directa a la primera tarea, con su interfaz base. Las plantillas llegarán por la Tienda.
export const FASES = ['hola', 'tarea', 'fin'] as const
export type Fase = (typeof FASES)[number]
export const siguiente = (f: Fase): Fase => FASES[Math.min(FASES.indexOf(f) + 1, FASES.length - 1)]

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

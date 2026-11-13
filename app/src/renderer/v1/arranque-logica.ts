// La lógica del primer arranque (spec v1): puro, para probar el orden de las fases sin pintar nada.
// 9-nov: sin plantillas de serie (operador). La bienvenida ya no pregunta «¿A qué te dedicas?» ni enseña cartas de plantillas:
// Esme saluda y va directa a la primera tarea, con su interfaz base. Las plantillas llegarán por la Tienda.
export const FASES = ['hola', 'tarea', 'fin'] as const
export type Fase = (typeof FASES)[number]
export const siguiente = (f: Fase): Fase => FASES[Math.min(FASES.indexOf(f) + 1, FASES.length - 1)]

// La primera tarea no trabaja a ciegas. Sin carpeta elegida, una tarea trabaja en una carpeta nueva y vacía: si lo que
// pide es leer tus ficheros, su primer resultado sería «la carpeta está vacía» (medido el 8-nov con
// scripts/primer-resultado.mjs). Por eso la tarea de muestra no los necesita, y si eliges carpeta pasa sola a leerlos
// (P0-3 del replanteo, 9-nov: el aviso con otra tarea dejaba dos avisos, dos «Elegir carpeta…» y cinco salidas). Si eres
// tú quien pide tus ficheros sin carpeta, la bienvenida te lo dice en la línea de la carpeta; no bloquea.
const TUS_FICHEROS = /\b(?:mis?|tus?|nuestr[oa]s?|est[ea]s?|est[oa]s|los|las)\s+(?:carpeta|ficheros?|archivos?|documentos?|proyecto|c[oó]digo|repo(?:sitorio)?)\b/i
/** Si el texto pide trabajar con TUS ficheros (los de una carpeta tuya), no con algo nuevo. */
export const pideTusFicheros = (texto: string): boolean => TUS_FICHEROS.test(texto)
/** Si la primera tarea se quedaría sin lo que necesita: lee tus ficheros y no hay carpeta elegida. */
export const faltaCarpeta = (texto: string, carpeta: string | null): boolean => carpeta === null && pideTusFicheros(texto)
/** La tarea de muestra sin carpeta: deja algo tuyo (que puedes aplicar) y te contesta. Es el `success.task` de Esme. */
export const TAREA_SIN_FICHEROS = 'Escribe en «plan.md» un plan de cinco pasos para organizar mi semana de trabajo y dime qué haría primero el lunes.'
/** La misma muestra cuando eliges carpeta: lee lo tuyo, que es lo que de verdad enseña qué hace Esme. */
export const TAREA_CON_CARPETA = 'Mira los ficheros de esta carpeta y dime en cinco frases de qué va el proyecto y qué harías primero.'
/** La muestra sigue a la carpeta mientras no la hayas tocado: lo que escribiste tú no se cambia nunca. */
export const tareaSegunCarpeta = (texto: string, carpeta: string | null): string =>
  carpeta !== null && texto === TAREA_SIN_FICHEROS ? TAREA_CON_CARPETA : carpeta === null && texto === TAREA_CON_CARPETA ? TAREA_SIN_FICHEROS : texto

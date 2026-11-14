// La lógica del primer arranque (spec v1): puro, para probarlo sin pintar nada.
// 9-nov: sin plantillas de serie (operador). La bienvenida ya no pregunta «¿A qué te dedicas?» ni enseña cartas de plantillas.
// 14-nov: una sola escena, sin pasos ni nada que avance solo. Lo primero son TUS IAs, las que Esme encontró en este
// ordenador, reunidas a su alrededor: la promesa («todas tus IAs, una sola mente») dicha con tus datos. Luego la tarea.

/** Lo que hace falta de cada IA para nombrarla (casa/tus-ias.ts). */
export type IAReunida = { id: string; nombre: string }

/** «Tus claves» es un nombre propio en la lista, pero dentro de una frase va en minúscula. */
const enFrase = (ia: IAReunida) => (ia.id === 'claves' ? 'tus claves' : ia.nombre)
const lista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/** Qué encontró, en una frase: mientras busca, ninguna, una (y qué ganas conectando otra) o varias (y que trabajan como
 *  una sola). Con muchas, las cuatro primeras y cuántas más. */
export function fraseDeTusIAs(ias: readonly IAReunida[] | null): string {
  if (ias === null) return 'Buscando tus IAs en este ordenador…'
  if (!ias.length) return 'No encontré ninguna de tus IAs en este ordenador. Conecta la que ya pagas y empezamos.'
  if (ias.length === 1) return `Encontré ${enFrase(ias[0])}. Si conectas otra, cuando a una se le acabe el límite seguirá la otra con tu trabajo.`
  const nombres = ias.slice(0, 4).map(enFrase)
  const resto = ias.length - nombres.length
  return `Encontré ${ias.length}: ${lista(resto ? [...nombres, `${resto} más`] : nombres)}. Trabajan como una: si a una se le acaba el límite, sigue otra con tu trabajo.`
}

/** Quién hará la primera tarea, sin prometer de más: con varias, la que tenga sitio (lo pagado con sitio va primero). */
export function quienLaHara(ias: readonly IAReunida[] | null): string | null {
  if (!ias?.length) return null
  if (ias.length > 1) return 'Lo hará la de tus IAs que tenga sitio.'
  return ias[0].id === 'claves' ? 'Lo hará una IA con tus claves.' : `Lo hará ${ias[0].nombre}.`
}

/** El sitio de la IA `i` de `n` en la corona sobre Esme, en una elipse de radio 1 (y hacia abajo, como en SVG): de
 *  izquierda a derecha y simétrica; una sola, encima. Cuantas más, más abierta, hasta 150°: nunca baja a la altura de
 *  Esme, para que todas las líneas bajen hacia ella. */
export function lugarEnLaReunion(i: number, n: number): { x: number; y: number } {
  const abierta = n < 2 ? 0 : Math.min(150, 40 * (n - 1) + 20)
  const grados = -90 - abierta / 2 + (n < 2 ? 0 : (abierta * i) / (n - 1))
  const a = (grados * Math.PI) / 180
  return { x: Math.cos(a), y: Math.sin(a) }
}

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

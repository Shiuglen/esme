// Las palabras del registro local de la prueba (main/registro-prueba.ts): lo que se apunta y lo que no, dicho igual en la
// tarea (donde se pregunta) y en Ajustes › Sistema.
import type { EstadoRegistro } from '../lib/bridge'

export const QUE_APUNTA = 'Cuándo abres Esme y cuándo lanzas, aplicas o deshaces una tarea, cuándo Esme pasa la tarea a otra IA y cuándo algo falla.'
export const QUE_NO_APUNTA = 'Nunca lo que escribes, tus ficheros, sus rutas ni el texto de un error.'
export const ADONDE_VA = 'No sale de este ordenador: si quieres, abres la carpeta y lo compartes con el equipo.'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']

/** Una línea con el estado: encendido desde cuándo y cuántos hechos lleva, o apagado. */
export function frasePrueba(e: EstadoRegistro): string {
  const hechos = e.hechos === 1 ? '1 hecho apuntado' : `${e.hechos} hechos apuntados`
  if (!e.activo) return e.hechos ? `Apagado. Lo apuntado se queda en tu ordenador (${hechos}).` : 'Apagado: no se apunta nada.'
  const d = e.desde ? new Date(e.desde) : null
  const desde = d && !Number.isNaN(d.getTime()) ? ` desde el ${d.getDate()} de ${MESES[d.getMonth()]}` : ''
  return `Encendido${desde}: ${hechos}.`
}

/**
 * Si la tarea pregunta por el registro. Se pregunta en la tarea, mientras llega su resultado, y no en la bienvenida:
 * ahí costaba 8 s de lectura en el camino al primer resultado (el cronómetro de la CI lo vio el 8-nov) y la persona
 * aún no había visto para qué sirve Esme. Una vez: a quien ya contestó o ya lo tuvo encendido no se le vuelve a
 * preguntar; Ajustes › Sistema sigue ahí.
 */
export function preguntarRegistro(e: EstadoRegistro | null, respondida: boolean): boolean {
  return !!e && !e.activo && !respondida && e.hechos === 0
}

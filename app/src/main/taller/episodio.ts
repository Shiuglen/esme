// El episodio de una tarea: cómo acabó, dicho por ti y por la consola, para que la mente se lo cuente a la siguiente
// tarea parecida (daimon/episodios.py).
//
// Aquí no se llama a ningún modelo ni se resume nada. El desenlace lo pones tú (te la quedaste, la descartaste, la
// deshiciste), la comprobación la pone la consola (el recibo) y la lección ya está escrita: es lo que le dijiste al
// corregirla. Sale de lo que la tarea ya lleva encima (sus decisiones: resultados.ts), así que no hay nada nuevo que
// guardar en la app; solo se le cuenta a la mente.
import { estadoDe, vaAlLibro, type Decision, type EstadoResultado } from './resultados'

export type VeredictoEpisodio = 'te-lo-quedaste' | 'descartada' | 'retirado'
/** La ficha que recibe la mente (POST /episodios). Los nombres son los del cerebro. */
export type FichaEpisodio = {
  tarea: string; titulo: string; carpeta: string | null
  motor: string; motor_nombre: string; modelo: string | null
  veredicto: VeredictoEpisodio | null; recibo: EstadoResultado; prueba?: string
  correcciones: string[]; ficheros: number; turnos: number; fin: number | null
}
/** Lo que hace falta de una tarea (taller.ts → Tarea), sin atarse a todo su tipo. */
export type TareaParaEpisodio = {
  id: string; titulo: string; carpeta: string | null; motor: string; motorNombre: string; modelo: string | null
  estado: string; turnos: number; fin?: number; cambios: { ficheros: number } | null
  recibo?: { estado: Exclude<EstadoResultado, 'error' | 'parada'>; prueba?: string }; aplicada?: unknown
  arena?: string; etiquetas?: string[]; origen?: string; relevoDe?: string; decisiones?: readonly Decision[]
}

/** Las correcciones que viajan: las últimas, que son las que mandan (la mente guarda tres). */
export const MAX_CORRECCIONES = 3
// «Arregla el icono · sigue Qwen Code» (un relevo: taller.ts le pone ese título) es la misma petición que «Arregla el icono».
const SIGUE = /(\s·\ssigue\s[^·]+)+$/u

/** Cómo quedó la tarea para ti: manda lo último que decidiste (aceptarla, deshacerla o descartarla). Corregirla o volver
 *  a un turno no es un veredicto, y descartar «sin culpa» (otro futuro también pasó, o se cortó a medias) tampoco. Solo
 *  cuenta lo apuntado: así vale igual justo al decidir, antes de que la tarea cambie. Una tarea aplicada antes de que
 *  existieran las decisiones (sin ninguna) también es tuya. */
export function veredictoDe(t: Pick<TareaParaEpisodio, 'aplicada' | 'decisiones'>): VeredictoEpisodio | null {
  const tuyas = (t.decisiones ?? []).filter((d) => d.que === 'aceptar' || d.que === 'deshacer' || (d.que === 'descartar' && !d.sinCulpa))
  const ultima = tuyas[tuyas.length - 1]
  if (!ultima) return t.aplicada && !(t.decisiones ?? []).length ? 'te-lo-quedaste' : null
  return ultima.que === 'aceptar' ? 'te-lo-quedaste' : ultima.que === 'deshacer' ? 'retirado' : 'descartada'
}

/** La ficha de una tarea para la mente, o null si no hay nada que contar: sin turno acabado, sin nada dicho por ti (ni
 *  veredicto ni corrección), del consejo (revisa el trabajo de otra) o del hilo de un proyecto (ahí decide la coordinadora,
 *  que es una IA: la mente aprende de ti). */
export function fichaEpisodio(t: TareaParaEpisodio): FichaEpisodio | null {
  if (t.turnos <= 0 || !vaAlLibro(t) || t.origen === 'proyecto') return null
  const titulo = (t.relevoDe ? t.titulo.replace(SIGUE, '') : t.titulo).trim()
  if (!titulo) return null
  const correcciones = (t.decisiones ?? []).filter((d) => d.que === 'corregir' && typeof d.texto === 'string' && d.texto.trim())
    .map((d) => d.texto!.trim()).slice(-MAX_CORRECCIONES)
  const veredicto = veredictoDe(t)
  if (!veredicto && !correcciones.length) return null
  return {
    tarea: t.id, titulo, carpeta: t.carpeta, motor: t.motor, motor_nombre: t.motorNombre, modelo: t.modelo,
    veredicto, recibo: estadoDe(t), ...(t.recibo?.prueba ? { prueba: t.recibo.prueba } : {}),
    correcciones, ficheros: t.cambios?.ficheros ?? 0, turnos: t.turnos, fin: t.fin ?? null,
  }
}

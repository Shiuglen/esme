// Qué se retoma solo al volver Esme. Una tarea que estaba trabajando cuando Esme se cerró, se cayó o el ordenador se apagó
// queda «cortada» (taller.ts); aquí se decide cuáles siguen solas donde iban y cuáles te esperan, con su motivo. Puro.
import type { Tarea } from '../taller/taller'

export type ParaRetomar = Pick<Tarea, 'id' | 'titulo' | 'estado' | 'cortada' | 'arena' | 'relevoA'>
export type Decision = { retomar: { id: string; titulo: string }[]; dejar: { id: string; titulo: string; motivo: string }[] }

/** A la segunda caída seguida con la tarea en marcha, no se retoma sola: puede ser ella la que tumba a Esme. */
export const MAX_CAIDAS = 2
/** Lo cortado hace más de tres días ya no se retoma solo: quizá ya no hace falta. */
export const MAX_EDAD_MS = 3 * 24 * 60 * 60_000
/** Tantas a la vez como mucho: retomar diez de golpe al encender el ordenador es un atasco (y un gasto) que nadie pidió. */
export const MAX_A_LA_VEZ = 6

const DIA = 24 * 60 * 60_000

export function queRetomar(tareas: readonly ParaRetomar[], o: { ahora: number; politica: 'si' | 'no' }): Decision {
  const out: Decision = { retomar: [], dejar: [] }
  const cortadas = tareas
    .filter((t): t is ParaRetomar & { cortada: NonNullable<Tarea['cortada']> } => t.estado === 'parada' && !!t.cortada && !t.relevoA)
    .sort((a, b) => b.cortada.cuando - a.cortada.cuando)
  for (const t of cortadas) {
    const base = { id: t.id, titulo: t.titulo }
    const dias = Math.floor((o.ahora - t.cortada.cuando) / DIA)
    const motivo = o.politica === 'no' ? 'Tienes apagado que sigan solas: síguela tú cuando quieras.'
      : t.cortada.caidas >= MAX_CAIDAS ? 'Esme se cerró de golpe dos veces con ella en marcha: mírala antes de que siga.'
      : t.arena ? 'Iba junto a otras IAs con la misma tarea: decide tú si sigue.'
      : o.ahora - t.cortada.cuando > MAX_EDAD_MS ? `Se cortó hace ${dias} días: síguela tú si aún hace falta.`
      : out.retomar.length >= MAX_A_LA_VEZ ? `Ya sigo con ${MAX_A_LA_VEZ} a la vez: síguela tú cuando quieras.`
      : null
    if (motivo) out.dejar.push({ ...base, motivo })
    else out.retomar.push(base)
  }
  return out
}

// Lo que entra y sale de tu memoria, en la hoja de la tarea (14-nov). Al empezar, la IA recibe las tareas de antes que se
// parecen a esta (main/taller/herencia.ts → «[tareas parecidas]») y la hoja solo decía «Me acuerdo: …»: ahora dice
// también cuáles, con cómo acabaron y tus palabras si la corregiste. Al acabar, si lo que aprendió choca con lo que ya
// sabías, la mente no decide sola (daimon/hechos.py) y la hoja lo dejaba en «Aprendí: …»: ahora dice con qué choca y,
// mientras no lo decidas, se decide ahí mismo. Es la misma decisión que la bandeja de Inicio (casa/decision-memoria.ts),
// en la tarea que la provocó. Puro.
import type { Hechos } from '../lib/bridge'
import type { ChocaCon, ParecidaRecibida } from '../taller/linea'

const MAX = 3
export type ParecidaDicha = { tarea: string; titulo: string; como: string | null; abrir: boolean }

/** Las parecidas que recibió la IA, como mucho tres (y cuántas más): cómo acabó cada una y si se puede abrir. */
export function parecidasDichas(ps: readonly ParecidaRecibida[] | undefined, abrible: (tarea: string) => boolean): { lista: ParecidaDicha[]; mas: number } | null {
  if (!ps?.length) return null
  const lista = ps.slice(0, MAX).map((p) => {
    const ultima = p.correcciones?.at(-1)?.trim()
    const desenlace = ultima ? `la corregiste: «${ultima}»` : p.desenlace === 'sin decidir' ? null : p.desenlace
    const como = [desenlace, p.donde ? `en ${p.donde}` : null].filter(Boolean).join(', ') || null
    return { tarea: p.tarea, titulo: p.titulo, como, abrir: abrible(p.tarea) }
  })
  return { lista, mas: ps.length - lista.length }
}

/** `pendiente`: aún choca y se decide aquí; `esta`, `otra` o `las-dos`: con qué te quedaste; `sin-saber`: sin mente, o
 *  uno de los dos ya no está, y no se decide a ciegas. `esta` es lo aprendido y `otra`, con lo que choca. */
export type Choque = { con: string; estado: 'pendiente' | 'esta' | 'otra' | 'las-dos' | 'sin-saber'; esta: number; otra: number }

export function choqueDe(b: { hecho?: number; choca?: ChocaCon }, memoria: Hechos | null): Choque | null {
  if (b.hecho === undefined || !b.choca) return null
  const esta = b.hecho, otra = b.choca.hecho
  const de = (n: number) => memoria?.hechos.find((x) => x.n === n)
  const a = de(esta), o = de(otra)
  const con = o?.texto ?? b.choca.texto
  if (!con) return null
  if (!a || !o) return { con, estado: 'sin-saber', esta, otra }
  const pendiente = memoria!.por_aclarar.some(([x, y]) => (x === esta && y === otra) || (x === otra && y === esta))
  const estado = pendiente ? 'pendiente' : a.vigente && o.vigente ? 'las-dos' : a.vigente ? 'esta' : o.vigente ? 'otra' : 'sin-saber'
  return { con, estado, esta, otra }
}

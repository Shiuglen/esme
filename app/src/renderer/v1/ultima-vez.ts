// «La última vez le dijiste…» (14-nov): mientras escribes en la caja, Esme busca en tu mente las tareas de antes que se
// parecen (daimon/episodios.py) y, si una enseña algo (la corregiste, la descartaste, la deshiciste o falló su
// comprobación), te lo recuerda antes de pedir: con tus palabras, de qué tarea, con quién y cuándo. Es lo mismo que la
// IA recibirá delante del encargo («[tareas parecidas]», main/taller/herencia.ts): aquí se ve antes de que empiece. Lo
// que salió bien no se recuerda aquí, porque no hay nada que no repetir. Puro: la caja lo pinta.
import type { Episodio } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { haceCuanto } from './asuntos'

export type UltimaVez = {
  tarea: string; titulo: string
  /** La IA por su proveedor («Claude»), o null si no se sabe. */
  quien: string | null
  cuando: string
  /** Tu última corrección, con tus palabras (cortada si es larga), y cuántas más hubo antes. */
  dijiste: string | null; mas: number
  /** Sin corrección, lo que pasó: «La descartaste.», «Su comprobación falló.». */
  paso: string | null
  /** El otro proyecto donde fue, o null si fue en este (o sobre ti). */
  donde: string | null
}

const MAX = 120
/** Corta en la última palabra entera que cabe. */
function corta(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ')
  if (t.length <= MAX) return t
  const cabe = t.slice(0, MAX)
  const hasta = cabe.lastIndexOf(' ')
  return `${(hasta > MAX / 2 ? cabe.slice(0, hasta) : cabe).replace(/[\s,;:.]+$/, '')}…`
}

function pasoDe(e: Episodio): string | null {
  if (e.veredicto === 'descartada') return 'La descartaste.'
  if (e.veredicto === 'retirado') return 'La aplicaste y luego la deshiciste.'
  if (e.recibo === 'falla') return 'Su comprobación falló.'
  if (e.recibo === 'error') return 'Acabó en error.'
  return null
}

/** Lo que la caja te recuerda de las tareas parecidas: la primera que enseña algo, en el orden de la mente (este
 *  proyecto primero y, dentro, lo que enseña). null si ninguna enseña nada. */
export function ultimaVezDe(eps: readonly Episodio[], ahora: number): UltimaVez | null {
  // lo que enseña y se puede decir: una corrección con palabras o lo que pasó
  const e = eps.find((x) => x.enseña && (x.correcciones.some((c) => c.trim()) || pasoDe(x)))
  if (!e) return null
  const correcciones = e.correcciones.filter((c) => c.trim())
  const ultima = correcciones.at(-1)
  return {
    tarea: e.tarea, titulo: e.titulo,
    quien: e.motor ? proveedorDe(e.motor, e.modelo, e.motor_nombre ?? undefined).nombre : null,
    cuando: haceCuanto(Date.parse(e.fin ?? e.apuntado) || ahora, ahora),
    dijiste: ultima ? corta(ultima) : null, mas: Math.max(0, correcciones.length - 1),
    paso: ultima ? null : pasoDe(e),
    donde: e.aqui === false && e.ambito !== 'tú' ? e.donde : null,
  }
}

/** Lo que va entre paréntesis tras el título: con quién, dónde (si fue en otro proyecto) y cuándo. */
export const detalleDe = (u: UltimaVez): string => [u.quien, u.donde ? `en ${u.donde}` : null, u.cuando].filter(Boolean).join(', ')

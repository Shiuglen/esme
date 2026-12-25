// «Lo que vale hoy» en tu memoria (los hechos de daimon/hechos.py, #99): qué se sabe ahora de ti y de cada proyecto, de
// dónde salió cada cosa, qué valía antes en su casilla y lo que choca y espera a que decidas. Puro: la página lo pinta.
import type { Hecho, Hechos, Nucleo } from '../lib/bridge'
import { haceCuanto } from '../paginas/diario'

export type GrupoDeHoy = { donde: string; titulo: string; hechos: Hecho[] }
export type Choque = { a: Hecho; b: Hecho; tema: string | null }

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0)
const casilla = (h: Hecho) => h.tema_dicho || h.tema
// La mente apunta «mcp» a todo lo que entra sin tarea: lo que escribes en Esme, con tu confianza, y lo que guarda una IA
// con `remember`, con la de una IA. Como al decidir quién gana (daimon/hechos.py), lo que los separa es la confianza.
const TU = 1
export const esTuyo = (h: Hecho) => h.fuente === 'tú' || h.fuente === 'user' || (h.fuente === 'mcp' && h.confianza >= TU)

/** Lo que vale hoy, por dónde vale: lo tuyo primero y luego cada proyecto por su nombre. Dentro, lo fijado y después lo
 *  más nuevo. Lo que ya no vale es historia, y lo que choca no va aquí: espera en «por aclarar». */
export function gruposDeHoy(d: Hechos): GrupoDeHoy[] {
  const enChoque = new Set(d.por_aclarar.flat())
  const por = new Map<string, Hecho[]>()
  for (const h of d.hechos) {
    if (!h.vigente || h.hasta || enChoque.has(h.n)) continue
    por.set(h.donde, [...(por.get(h.donde) ?? []), h])
  }
  return [...por.entries()]
    .sort(([a], [b]) => (a === 'ti' ? -1 : b === 'ti' ? 1 : a.localeCompare(b, 'es')))
    .map(([donde, hechos]) => ({ donde, titulo: `De ${donde}`, hechos: [...hechos].sort((x, y) => Number(y.fijado) - Number(x.fijado) || ms(y.desde) - ms(x.desde)) }))
}

/** Los pares que chocan, con sus dos hechos: lo que dijiste tú va delante de lo que dijo una IA (una IA no tumba lo tuyo).
 *  Si uno de los dos ya no está, el par no se enseña: no se decide a ciegas. */
export function choquesDe(d: Hechos): Choque[] {
  const por = new Map(d.hechos.map((h) => [h.n, h]))
  return d.por_aclarar.flatMap(([x, y]) => {
    const a = por.get(x), b = por.get(y)
    if (!a || !b) return []
    const [primero, segundo] = esTuyo(b) && !esTuyo(a) ? [b, a] : [a, b]
    const ta = casilla(primero), tb = casilla(segundo)
    return [{ a: primero, b: segundo, tema: ta && tb && ta !== tb ? `${ta} o ${tb}` : ta || tb || null }]
  })
}

// «mcp:<IA>»: lo que guardó con `remember` una IA que se presentó (Claude Code conectado a tu mente, Gemini…). La IA pone
// la etiqueta y la mente no le da por ella más confianza; aquí solo dice cuál fue. Lo que no tenga esa forma limpia no se
// toma por una IA.
export const iaQueSePresento = (fuente: string) => /^mcp:([a-z0-9][a-z0-9._-]*)$/.exec(fuente)?.[1] ?? null

/** De dónde viene, en palabras: tú, una IA en una tarea (y si te la quedaste), una IA que se presentó o un fichero. */
export function quienLoDijo(h: Hecho, nombreIA: (motor: string) => string): string {
  const veces = h.confirmaciones > 1 ? `, confirmado ${h.confirmaciones} veces` : ''
  // «taller:<tarea>:<IA>»: la mente apunta la IA aparte, pero si no la apuntó se lee de la fuente
  const motor = h.motor ?? (h.fuente.startsWith('taller:') ? h.fuente.split(':')[2] : null)
  if (motor) return `Lo aprendió ${nombreIA(motor)} en una tarea${h.veredicto === 'te-lo-quedaste' ? ' que te quedaste' : ''}${veces}`
  if (esTuyo(h)) return `Lo dijiste tú${veces}`
  const ia = iaQueSePresento(h.fuente)
  if (ia) return `Lo guardó ${nombreIA(ia)}${veces}`
  if (h.fuente === 'mcp') return `Lo guardó una IA${veces}`
  if (h.fuente.startsWith('equipo:')) return `Lo dijo alguien de tu equipo${veces}`
  return `De ${h.fuente.split('/').pop() || h.fuente}${veces}`
}

/** De dónde viene un recuerdo suelto (su ficha en Memoria): lo mismo, sin tarea quedada ni confirmaciones. */
export function origenDe(fuente: string, confianza: number, nombreIA: (motor: string) => string): string {
  const tarea = /^taller:[a-z0-9]+:(.+)$/.exec(fuente)
  if (tarea) return `Aprendido en una tarea con ${nombreIA(tarea[1])}`
  const ia = iaQueSePresento(fuente)
  if (ia) return `Lo guardó ${nombreIA(ia)}`
  if (fuente === 'mcp') return confianza >= TU ? 'Lo dijiste tú' : 'Lo guardó una IA'
  if (fuente.startsWith('equipo:')) return 'Lo dijo alguien de tu equipo'
  return fuente.split('/').pop() || fuente
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']
const diaDe = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }

/** Hasta cuándo vale lo que se dijo con fecha («tengo examen mañana», #111): `vence` es el final de su último día. Lo de
 *  esta semana por su día; más lejos, por su fecha. Lo ya pasado no se dice: la mente lo cierra sola al leerlo. */
export function hastaCuando(vence: string | null | undefined, ahora: number): string | null {
  const ms = vence ? Date.parse(vence) : NaN
  if (!Number.isFinite(ms)) return null
  const dias = Math.round((diaDe(ms) - diaDe(ahora)) / 864e5)
  if (dias < 0) return null
  if (dias === 0) return 'vale hasta hoy'
  if (dias === 1) return 'vale hasta mañana'
  const d = new Date(ms)
  if (dias < 7) return `vale hasta el ${DIAS[d.getDay()]}`
  return `vale hasta el ${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() === new Date(ahora).getFullYear() ? '' : ` ${d.getFullYear()}`}`
}

/** Cómo acabó lo que ya no vale: lo que se dijo con fecha caducó solo en ella; lo demás valió hasta que otro lo sustituyó. */
export function comoAcabo(h: Hecho, ahora: number): string {
  const solo = !!h.vence && ms(h.hasta) === ms(h.vence)   // la mente lo cierra justo en su fecha
  return `${solo ? 'caducó' : 'valió hasta'} ${cuandoDicho(h.hasta, ahora)}`
}

/** Lo que valió antes en su casilla, de lo más nuevo a lo más viejo, sin el de hoy. `historia` llega del más viejo al más
 *  nuevo (hechoHistoria). Lo primero que supo de algo no tiene historia. */
export function historiaDe(hoy: Hecho, historia: readonly Hecho[]): Hecho[] {
  return historia.filter((h) => h.n !== hoy.n && !h.vigente).sort((a, b) => ms(b.hasta ?? b.desde) - ms(a.hasta ?? a.desde))
}

/** Lo que cada IA lee de ti antes de empezar (el núcleo sin carpeta es solo lo tuyo; en un proyecto se suma lo de ese
 *  proyecto): cuántas cosas y cuánto pesan. Sin nada, no hay frase. */
export function fraseDelNucleo(n: Nucleo): string | null {
  if (!n.hechos) return null
  const dudoso = n.por_aclarar ? ' Lo que está por aclarar le llega marcado como dudoso.' : ''
  return `Cada IA lee esto de ti antes de empezar una tarea: ${n.hechos} ${n.hechos === 1 ? 'cosa' : 'cosas'}, unas ${n.tokens} fichas. En un proyecto, también lo de ese proyecto.${dudoso}`
}

/** Cuándo, para ir detrás de una coma: «hace 2 h», «ayer», «el 25 oct». */
export function cuandoDicho(iso: string | null, ahora: number): string {
  if (!iso) return ''
  const x = haceCuanto(Date.parse(iso), ahora)
  return /^\d/.test(x) ? `el ${x}` : x
}

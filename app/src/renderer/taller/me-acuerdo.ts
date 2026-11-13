// «Me acuerdo: …» (P0-1, esquema https://example.invalid/doc, «Pides»): antes de contestar, Esme
// dice de qué se acuerda. No un número de recuerdos, sino el más cercano a lo que pides y de cuándo es («La web usa Next
// 15… · guardado el 3 de noviembre · y 2 más»). Es la promesa de Esme vista: tu memoria va contigo de una IA a otra. Lo
// trae la herencia del Taller (main/taller/herencia.ts); las tareas de antes y la memoria de un equipo solo traen
// cuántos. Puro: lo usan la conversación de Oficio y el Taller.

export type Primero = { texto: string; cuando: string; fuente: string }

const MAX = 140

/** El recuerdo en una línea que se lee, cortado en una palabra. */
function enUnaLinea(texto: string): string {
  const una = texto.replace(/\s+/g, ' ').trim()
  if (una.length <= MAX) return una
  const corte = una.slice(0, MAX)
  const espacio = corte.lastIndexOf(' ')
  return `${(espacio > MAX / 2 ? corte.slice(0, espacio) : corte).replace(/[\s.,;:]+$/, '')}…`
}

const medianoche = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** «hoy», «ayer», «el 3 de noviembre» o «el 24 de diciembre de 2025»; null si la fecha no se lee. */
function cuandoFue(iso: string, ahora: number): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const dias = Math.round((medianoche(new Date(ahora)) - medianoche(d)) / 86_400_000)
  if (dias === 0) return 'hoy'
  if (dias === 1) return 'ayer'
  const mismoAno = d.getFullYear() === new Date(ahora).getFullYear()
  return `el ${new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', ...(mismoAno ? {} : { year: 'numeric' }) }).format(d)}`
}

export function meAcuerdo(h: { recuerdos: number; primero?: Primero }, ahora = Date.now()): { texto: string; detalle: string | null } {
  if (!h.primero) return { texto: `${h.recuerdos} ${h.recuerdos === 1 ? 'cosa tuya' : 'cosas tuyas'} sobre esto`, detalle: null }
  const cuando = cuandoFue(h.primero.cuando, ahora)
  const origen = cuando && (h.primero.fuente.startsWith('taller:') ? `lo aprendí en una tarea ${cuando}` : `guardado ${cuando}`)
  const mas = h.recuerdos > 1 ? `y ${h.recuerdos - 1} más` : null
  const detalle = [origen, mas].filter(Boolean).join(' · ')
  return { texto: enUnaLinea(h.primero.texto), detalle: detalle || null }
}

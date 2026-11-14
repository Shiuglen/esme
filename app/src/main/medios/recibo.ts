// El recibo de un medio: lo que demuestran las comprobaciones, no lo que dice quien lo generó. «Verificado» solo si todas
// pasaron; con una que falla, «falla»; si alguna no se pudo hacer (sin oído, sin juez, sin ffprobe), «sin-pruebas» con su
// porqué. Nunca «verificado» con cero comprobaciones. Puro.
import type { EstadoRecibo } from '../taller/recibo'
import type { ComprobacionMedio } from './tipos'

export function estadoDe(cs: readonly ComprobacionMedio[]): EstadoRecibo {
  if (cs.some((c) => c.ok === false)) return 'falla'
  if (!cs.length || cs.some((c) => c.ok === null)) return 'sin-pruebas'
  return 'verificado'
}

/** La frase del recibo: la primera que falla, o la que no se pudo hacer, o todas las que pasaron. */
export function fraseDe(cs: readonly ComprobacionMedio[]): string {
  const mal = cs.find((c) => c.ok === false)
  if (mal) return `No pasa: ${mal.que.toLowerCase()}. ${mal.detalle}`
  const sin = cs.filter((c) => c.ok === null)
  if (!cs.length) return 'No se comprobó nada.'
  if (sin.length) return `Sin comprobar del todo: ${sin.map((c) => `${c.que.toLowerCase()} (${c.detalle})`).join('; ')}.`
  return cs.map((c) => c.detalle).join(' ')
}

/** Suma dólares sabiendo que null es «no se sabe»: si alguno no se sabe, el total tampoco. */
export const sumar = (...xs: (number | null)[]): number | null => (xs.some((x) => x === null) ? null : Math.round(xs.reduce<number>((a, x) => a + (x ?? 0), 0) * 10_000) / 10_000)

/** «0,04 $» o «precio desconocido». */
export const dolares = (x: number | null): string => (x === null ? 'precio desconocido' : x === 0 ? 'gratis' : `${x < 0.01 ? x.toFixed(4) : x.toFixed(2)} $`.replace('.', ','))

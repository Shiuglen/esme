// El ritmo de una ventana: a este paso, ¿llegas a la renovación o tocas el tope antes? Puro.
//
// No hace falta guardar historia. El programa oficial dice cuánto llevas y cuándo se renueva, y la ventana dura lo que
// dura (5 horas, un día, una semana): con eso se sabe cuándo empezó y a qué paso medio vas desde entonces. El paso se
// mide hasta ahora, no hasta la lectura: si te quedas parado baja solo, y un rato intenso de hace horas deja de asustar.
//
// Sin dato no se prevé: sin porcentaje o sin hora, con la ventana recién empezada (un arranque fuerte no es un ritmo) o
// con tan poco gastado que el redondeo del proveedor pesa más que el dato. Es una cuenta lineal y se dice como tal
// («a este ritmo»): no sabe si vas a parar a comer.
import type { ClaseVentana } from './fichas'
import type { Lectura, Ventana } from './ventanas'

const H = 3_600_000
/** Lo que dura cada ventana y lo que ha de haber pasado de ella para hablar de ritmo (la semana pide un día entero, con
 *  su noche). Las que no tienen duración fija (el mes, un límite sin nombre) no están: no se prevén. */
export const VENTANAS: Partial<Record<ClaseVentana, { dura: number; minimo: number }>> = {
  '5h': { dura: 5 * H, minimo: H / 2 }, dia: { dura: 24 * H, minimo: 3 * H }, semana: { dura: 168 * H, minimo: 24 * H },
}
/** Lo mínimo gastado, en puntos, para hablar de ritmo. */
export const GASTO_MINIMO = 5

export type Ritmo = {
  clase: ClaseVentana
  /** Lo que llevarías gastado al renovarse si sigues a este paso. Puede pasar de 100. */
  alRenovar: number
  /** Cuándo tocarías el tope (ms). null: llegas a la renovación. */
  tope: number | null
  renueva: number
}

/** El ritmo de una ventana. null: no hay con qué preverlo. */
export function ritmoDe(v: Ventana, ahora: number): Ritmo | null {
  const de = VENTANAS[v.clase]
  if (!de) return null
  const { dura, minimo } = de
  // gastada entera ya no hay ritmo que prever: tocó el tope (con uso extra, su programa no la marca agotada)
  if (v.agotada || v.usado === null || v.usado >= 100 || v.renueva === null || v.renueva <= ahora) return null
  const pasado = ahora - (v.renueva - dura)
  if (pasado < minimo || v.usado < GASTO_MINIMO) return null
  const alRenovar = (v.usado * dura) / pasado
  return { clase: v.clase, alRenovar, tope: alRenovar > 100 ? ahora + ((100 - v.usado) * pasado) / v.usado : null, renueva: v.renueva }
}

/** De las ventanas de una lectura que a este paso no llegan, la que antes toca el tope. null: todas llegan o no se sabe. */
export function ritmoQueAprieta(l: Lectura | undefined, ahora: number): (Ritmo & { tope: number }) | null {
  const cortas = (l?.ventanas ?? []).map((v) => ritmoDe(v, ahora)).filter((r): r is Ritmo & { tope: number } => r?.tope != null)
  return cortas.sort((a, b) => a.tope - b.tope)[0] ?? null
}

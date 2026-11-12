// Las frases del panel de conexiones: cómo se dice cada estado y cada ventana. Puro, para poder probarlo sin pantalla.
import type { ClaseVentana, Forma, Puerta } from '../../main/conexiones/fichas'
import type { EstadoConexion } from '../../main/conexiones/componer'
import type { Ritmo } from '../../main/conexiones/ritmo'
import type { UsoExtra, Ventana } from '../../main/conexiones/ventanas'
import { aLaHora, durante, enCuanto } from '../lib/plazo'

export type Tono = 'normal' | 'atencion' | 'peligro'

export const ESTADO: Readonly<Record<EstadoConexion, { texto: string; tono: Tono | 'lista' | 'apagado' }>> = {
  lista: { texto: 'Lista', tono: 'lista' },
  'sin-cuota': { texto: 'Sin cuota', tono: 'atencion' },
  entrar: { texto: 'Pide entrar', tono: 'atencion' },
  rechazada: { texto: 'Clave rechazada', tono: 'peligro' },
  'sin-comprobar': { texto: 'Sin comprobar', tono: 'apagado' },
  'sin-conectar': { texto: 'Sin conectar', tono: 'apagado' },
}

const FORMA: Readonly<Record<Forma, string>> = { suscripcion: 'tu suscripción', cuenta: 'tu cuenta', clave: 'tu clave' }
export const formaDicha = (f: Forma): string => FORMA[f]
/** «tu suscripción y tu clave»: las formas de una tarjeta, sin repetir. */
export function formasDichas(formas: readonly Forma[]): string {
  const unicas = [...new Set(formas)].map(formaDicha)
  return unicas.length <= 1 ? unicas.join('') : `${unicas.slice(0, -1).join(', ')} y ${unicas.at(-1)}`
}

const VENTANA: Readonly<Record<ClaseVentana, string>> = { '5h': 'Ventana de 5 h', semana: 'Semana', dia: 'Hoy', mes: 'Mes', limite: 'Tu límite' }
export const nombreVentana = (c: ClaseVentana): string => VENTANA[c]
// en la fila, donde no cabe la frase: lo justo para saber de qué ventana es cada barra
const VENTANA_CORTA: Readonly<Record<ClaseVentana, string>> = { '5h': '5 h', semana: 'Semana', dia: 'Hoy', mes: 'Mes', limite: 'Límite' }
export const ventanaCorta = (c: ClaseVentana): string => VENTANA_CORTA[c]

/** Cuándo se renueva: «se renueva a las 17:00 · en 2 h 14 min». null si no se sabe o ya pasó. */
export function renuevaDicho(renueva: number | null | undefined, ahora: number, zona?: string): string | null {
  if (!renueva || renueva <= ahora) return null
  return `se renueva ${aLaHora(renueva, ahora, zona)} · ${enCuanto(renueva - ahora)}`
}

/** Una ventana, en palabras: lo que queda (nunca lo gastado: es lo que la persona quiere saber) y su tono. */
export function ventanaDicha(v: Ventana): { queda: number | null; dicho: string; tono: Tono } {
  if (v.agotada) return { queda: 0, dicho: 'agotada', tono: 'peligro' }
  if (v.usado === null) return { queda: null, dicho: 'sin dato', tono: 'normal' }
  const queda = Math.max(0, Math.round(100 - v.usado))
  return { queda, dicho: `queda ${queda} %`, tono: queda <= 10 ? 'peligro' : queda <= 25 ? 'atencion' : 'normal' }
}

/** Por debajo de esto, llegar es llegar justo: la cuenta es lineal y no da para presumir de margen. */
const SOBRA_JUSTA = 5

/** El uso extra, en palabras. null: cerrado o no se sabe, y entonces no hay nada que contar. */
export function extraDicho(extra: UsoExtra | undefined): { texto: string; tono: Tono } | null {
  if (extra === 'gastando') return { texto: 'Está gastando uso extra, que se paga aparte de tu plan.', tono: 'atencion' }
  if (extra === 'activado') return { texto: 'Tiene el uso extra activado: si se acaba tu plan, sigue y se cobra aparte.', tono: 'normal' }
  return null
}

/** El ritmo de una ventana, en palabras: si a este paso llegas a la renovación (y con cuánto) o cuándo tocas el tope. */
export function ritmoDicho(r: Ritmo, ahora: number, zona?: string): { texto: string; tono: Tono } {
  if (r.tope !== null) return { texto: `A este ritmo llega al tope ${aLaHora(r.tope, ahora, zona)}, ${durante(r.renueva - r.tope)} antes de renovarse.`, tono: 'atencion' }
  const sobra = Math.round(100 - r.alRenovar)
  return { texto: sobra < SOBRA_JUSTA ? 'A este ritmo llegas justo a la renovación.' : `A este ritmo llegas a la renovación con un ${sobra} % de sobra.`, tono: 'normal' }
}

const VIA: Readonly<Record<Puerta['via'], string>> = { programa: 'Con su programa oficial', clave: 'Con tu clave', inicio: 'Con su inicio de sesión dentro de Esme' }
const PUERTA: Readonly<Record<Puerta['estado'], string>> = { abierta: 'disponible', pendiente: 'todavía no', cerrada: 'no lo permite' }
export const viaDicha = (p: Puerta): string => `${VIA[p.via]} · ${PUERTA[p.estado]}`

/** «leída el 12 nov»: el día en que se leyó la fuente. */
export function leidaDicha(leido: string): string {
  const t = Date.parse(`${leido}T12:00:00Z`)
  return Number.isFinite(t) ? `leída el ${new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t).replace('.', '')}` : ''
}

// «Mientras no estabas» (13-nov): lo que pasó sin ti, contado al volver. Esme trabaja con la ventana cerrada (#82) y la
// campana lo avisa una cosa cada vez; al volver faltaba la cuenta entera en un solo sitio: qué acabó (con su prueba y quién
// lo hizo), qué empezó a necesitarte y qué sigue. No guarda nada nuevo de las tareas: sale de ellas y de cuándo te fuiste.
//
// Reglas: menos de 10 minutos fuera no es irse; sin nada nuevo no hay nada que contar (que algo siga trabajando no es
// noticia); un cambio de manos es la misma tarea (se cuenta la que siguió); solo te necesita lo que empezó a necesitarte
// sin ti (lo que ya te esperaba al salir lo dejaste tú así); y lo que pasa cuando ya volviste lo ves pasar. Puro.
import type { TareaTaller } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { nombreIA } from '../lib/nombre-ia'
import { esConversacion } from '../v1/conversaciones'
import { pruebaFila, type PruebaFila } from './barra'

export const AUSENCIA_QUE_SE_CUENTA_MS = 10 * 60_000

/** Un rato fuera: desde que dejaste la ventana hasta que volviste. */
export type Tramo = { desde: number; hasta: number }
export type Motivo = 'permiso' | 'fallo' | 'corte'
export type Acabada = { id: string; titulo: string; prueba: PruebaFila; cuando: number; ia: { id: string; nombre: string } }
export type Vuelta = {
  /** Cuánto estuviste fuera, contando solo los ratos en que pasó algo. */
  fuera: number
  /** Lo que acabó sin ti: delante lo que acabó con su prueba fallando y luego lo último. */
  acabaron: Acabada[]
  /** Lo que empezó a necesitarte sin ti: pide permiso, falló o se cortó a medias. */
  teNecesitan: { id: string; titulo: string; motivo: Motivo }[]
  /** Lo que sigue trabajando ahora mismo. */
  trabajando: number
  /** Lo que se cortó a medias y Esme retomó sola al arrancar. */
  retomadas: number
  frase: string
  /** Lo retomado, dicho aparte (null si no hay o si ya es toda la frase). */
  nota: string | null
}
/** Lo que el fondo hizo al arrancar (main/fondo/servicio.ts → EstadoFondo['alVolver']): cuándo y qué retomó. */
export type Arranque = { cuando: number; retomadas: readonly { id: string }[] }

/** Del estado del fondo, lo que cuenta aquí; `mismoArranque` evita repintar si no cambió. */
export const arranqueDe = (e: { alVolver: { cuando: number; retomadas: readonly { id: string }[] } | null }): Arranque | null =>
  e.alVolver ? { cuando: e.alVolver.cuando, retomadas: e.alVolver.retomadas } : null
export const mismoArranque = (a: Arranque | null, b: Arranque | null): boolean =>
  a === b || (!!a && !!b && a.cuando === b.cuando && a.retomadas.length === b.retomadas.length)

const cuantas = (n: number): string => (n === 1 ? 'una' : String(n))
const mayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

function fraseDeAcabadas(a: Acabada[]): string | null {
  if (!a.length) return null
  const ok = a.filter((x) => x.prueba === 'comprobado').length, mal = a.filter((x) => x.prueba === 'falla').length
  if (a.length === 1) return ok ? 'Acabó una tarea, comprobada.' : mal ? 'Acabó una tarea, pero su prueba falla.' : 'Acabó una tarea.'
  const cabeza = `Acabaron ${a.length} tareas`
  if (ok === a.length) return `${cabeza}: todas comprobadas.`
  const partes = [ok ? `${cuantas(ok)} comprobada${ok === 1 ? '' : 's'}` : null, mal ? `${cuantas(mal)} con su prueba fallando` : null].filter(Boolean)
  return partes.length ? `${cabeza}: ${partes.join(' y ')}.` : `${cabeza}.`
}

function fraseDeLoDemas(necesitan: number, trabajan: number): string | null {
  const partes = [
    necesitan ? `${cuantas(necesitan)} te ${necesitan === 1 ? 'necesita' : 'necesitan'}` : null,
    trabajan ? `${cuantas(trabajan)} ${trabajan === 1 ? 'sigue' : 'siguen'} trabajando` : null,
  ].filter(Boolean)
  return partes.length ? `${mayuscula(partes.join(' y '))}.` : null
}

const fraseDeRetomadas = (n: number): string | null =>
  !n ? null : n === 1 ? 'Una se cortó a medias y siguió sola donde iba.' : `${n} se cortaron a medias y siguieron solas donde iban.`

/** Lo que pasó en los ratos que estuviste fuera. null si no hay nada que contar. */
export function vueltaDe(tareas: readonly TareaTaller[], tramos: readonly Tramo[], arranque?: Arranque | null): Vuelta | null {
  if (!tramos.length) return null
  const conAlgo = new Set<Tramo>()
  const entre = (ts: number | undefined): boolean => {
    const tr = ts === undefined ? undefined : tramos.find((x) => ts > x.desde && ts <= x.hasta)
    if (tr) conAlgo.add(tr)
    return !!tr
  }
  const tuyas = tareas.filter((t) => esConversacion(t) && !t.relevoA)
  const acabaron: Acabada[] = tuyas
    .filter((t) => t.estado === 'lista' && entre(t.fin))
    .map((t) => ({ id: t.id, titulo: t.titulo, prueba: pruebaFila(t), cuando: t.fin!, ia: { id: proveedorDe(t.motor, t.modelo, t.motorNombre).id, nombre: nombreIA(t) } }))
    // delante lo que falla (es lo que pide tus ojos) y luego lo último
    .sort((a, b) => Number(b.prueba === 'falla') - Number(a.prueba === 'falla') || b.cuando - a.cuando)
  const motivoDe = (t: TareaTaller): Motivo | null =>
    t.estado === 'esperando' ? (entre(t.actividadMs) ? 'permiso' : null)
    : t.estado === 'error' ? (entre(t.fin) ? 'fallo' : null)
    : t.estado === 'parada' ? (entre(t.cortada?.cuando) ? 'corte' : null)
    : null
  const teNecesitan = tuyas.flatMap((t) => { const motivo = motivoDe(t); return motivo ? [{ id: t.id, titulo: t.titulo, motivo }] : [] })
  const ids = new Set(tuyas.map((t) => t.id))
  const retomadas = arranque && entre(arranque.cuando) ? arranque.retomadas.filter((r) => ids.has(r.id)).length : 0
  if (!acabaron.length && !teNecesitan.length && !retomadas) return null
  const trabajando = tuyas.filter((t) => t.estado === 'trabajando' || t.estado === 'preparando').length
  const frase = [fraseDeAcabadas(acabaron), fraseDeLoDemas(teNecesitan.length, trabajando)].filter(Boolean).join(' ')
  const nota = fraseDeRetomadas(retomadas)
  const fuera = [...conAlgo].reduce((n, x) => n + (x.hasta - x.desde), 0)
  return { fuera, acabaron, teNecesitan, trabajando, retomadas, frase: frase || nota!, nota: frase ? nota : null }
}

/** Lo que pasó entre `desde` (cuando dejaste la ventana) y `ahora` (cuando volviste). null si no hay nada que contar. */
export function mientrasNoEstabas(tareas: readonly TareaTaller[], desde: number, ahora: number, arranque?: Arranque | null): Vuelta | null {
  return !desde || ahora - desde < AUSENCIA_QUE_SE_CUENTA_MS ? null : vueltaDe(tareas, [{ desde, hasta: ahora }], arranque)
}

const DIA = 86_400_000
const medianoche = (ts: number): number => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }
/** Cuándo acabó algo, visto al volver: «15:10», «ayer, 18:40», «el 11, 9:05». */
export function horaDicha(ts: number, ahora: number): string {
  const d = new Date(ts), h = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  const dias = Math.round((medianoche(ahora) - medianoche(ts)) / DIA)
  return dias <= 0 ? h : dias === 1 ? `ayer, ${h}` : `el ${d.getDate()}, ${h}`
}

// Cuándo estuviste. Estar es tener la ventana a la vista y con el foco (lo mismo que decide si hace falta avisarte:
// main/fondo/servicio.ts → ventanaAtendida). Se guarda la última vez que estuviste y los ratos largos fuera que aún no
// has leído: cerrar Esme sin leerlos no los pierde, y lo que pasó mientras estabas entre uno y otro no se cuenta.
export type Presencia = { ultima: number; tramos?: Tramo[] }
/** Los ratos sin leer que se guardan: los más viejos se sueltan. */
export const MAX_TRAMOS = 12

/** Vuelves (o abres Esme). Tras un rato largo se apunta un rato más que contar. */
export function volver(p: Presencia | null, ahora: number): Presencia {
  if (!p) return { ultima: ahora }
  if (ahora - p.ultima < AUSENCIA_QUE_SE_CUENTA_MS) return { ...p, ultima: ahora }
  return { ultima: ahora, tramos: [...(p.tramos ?? []), { desde: p.ultima, hasta: ahora }].slice(-MAX_TRAMOS) }
}
/** Te vas (o sigues aquí y tocas algo): se apunta la hora. */
export const irse = (p: Presencia | null, ahora: number): Presencia => ({ ...p, ultima: ahora })
/** Leído: esos ratos ya no se cuentan. */
export const leida = (p: Presencia): Presencia => ({ ultima: p.ultima })

const hora = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0
/** Lo guardado, leído con cuidado: lo roto es como no tener nada. */
export function presenciaDe(texto: string | null): Presencia | null {
  if (!texto) return null
  try {
    const x = JSON.parse(texto) as { ultima?: unknown; tramos?: unknown } | null
    if (!x || !hora(x.ultima)) return null
    const tramos = (Array.isArray(x.tramos) ? x.tramos as ({ desde?: unknown; hasta?: unknown } | null)[] : [])
      .flatMap((v) => (v && hora(v.desde) && hora(v.hasta) && v.desde < v.hasta ? [{ desde: v.desde, hasta: v.hasta }] : []))
      .slice(-MAX_TRAMOS)
    return tramos.length ? { ultima: x.ultima, tramos } : { ultima: x.ultima }
  } catch { return null }
}

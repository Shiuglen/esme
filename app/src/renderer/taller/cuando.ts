// Cuándo hace el equipo un encargo: ahora, una vez (esta noche, mañana o el momento que elijas), cada día o cada cierto
// tiempo. Convierte lo que eliges en la regla de la agenda (main/taller/agenda.ts), con el motivo si no vale, y la regla
// en una frase que se lee como la dirías tú. Puro.
import type { Cuando, Programado } from '../../main/taller/agenda'
import { NOMBRE_NIVEL } from '../../main/esfuerzo/niveles'

export type UnidadCada = 'minutos' | 'horas'
/** `una`: el momento como lo da un campo de fecha y hora («2026-11-14T09:00»). `cada`: N minutos u horas. */
export type OpcionCuando = { modo: 'ahora' } | { modo: 'noche' } | { modo: 'manana' } | { modo: 'diaria'; hora: string; laborables?: boolean }
  | { modo: 'una'; momento: string } | { modo: 'cada'; cada: number; unidad: UnidadCada }
/** Lo que se programa: todo menos «ahora». */
export type Programa = Exclude<OpcionCuando, { modo: 'ahora' }>
/** De 15 minutos a una semana, como la agenda (agenda.ts: CADA_MIN y CADA_MAX; una prueba vigila que coincidan). Aquí no
 *  se importan sus valores: ese módulo carga Node. */
export const CADA_MIN = 15, CADA_MAX = 7 * 24 * 60

const a = (ahora: number, diasMas: number, h: number, m = 0) => { const d = new Date(ahora); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + diasMas, h, m).getTime() }

/** La regla de la agenda para lo elegido, o por qué no vale (lo dice la caja antes de programar). */
export function reglaDe(o: Programa, ahora: number): { ok: true; cuando: Cuando } | { ok: false; motivo: string } {
  if (o.modo === 'noche') { const hoy = a(ahora, 0, 3); return { ok: true, cuando: { tipo: 'una', ms: hoy > ahora ? hoy : a(ahora, 1, 3) } } }
  if (o.modo === 'manana') return { ok: true, cuando: { tipo: 'una', ms: a(ahora, 1, 9) } }
  if (o.modo === 'una') {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(o.momento)
    const ms = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() : NaN
    if (!Number.isFinite(ms)) return { ok: false, motivo: 'Elige el día y la hora.' }
    return ms > ahora ? { ok: true, cuando: { tipo: 'una', ms } } : { ok: false, motivo: 'Esa hora ya pasó: elige una que esté por venir.' }
  }
  if (o.modo === 'cada') {
    const minutos = o.cada * (o.unidad === 'horas' ? 60 : 1)
    if (!Number.isInteger(minutos) || minutos <= 0) return { ok: false, motivo: o.unidad === 'horas' ? 'Pon cada cuántas horas.' : 'Pon cada cuántos minutos, sin decimales.' }
    if (minutos < CADA_MIN) return { ok: false, motivo: `Como poco, cada ${CADA_MIN} minutos: menos sería gastar por gastar.` }
    if (minutos > CADA_MAX) return { ok: false, motivo: `Como mucho, cada semana (${CADA_MAX / 60} horas).` }
    return { ok: true, cuando: { tipo: 'cada', minutos } }
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(o.hora)
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { ok: false, motivo: 'Pon a qué hora.' }
  return { ok: true, cuando: { tipo: 'diaria', hora: Number(m[1]), minuto: Number(m[2]), ...(o.laborables ? { dias: [1, 2, 3, 4, 5] } : {}) } }
}

export function cuandoDe(o: OpcionCuando, ahora: number): Cuando | null {
  if (o.modo === 'ahora') return null
  const r = reglaDe(o, ahora)
  return r.ok ? r.cuando : null
}

/** El momento de mañana a las 9:00, como lo quiere un campo de fecha y hora: de dónde parte «una vez». */
export function momentoDePartida(ahora: number): string {
  const d = new Date(a(ahora, 1, 9)), dos = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`
}

const reloj = (h: number, m: number) => `${h}:${String(m).padStart(2, '0')}`
const DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados']

function fraseCada(minutos: number): string {
  if (minutos === 7 * 1440) return 'Cada semana'
  if (minutos % 1440 === 0 && minutos > 1440) return `Cada ${minutos / 1440} días`
  if (minutos === 60) return 'Cada hora'
  if (minutos % 60 === 0) return `Cada ${minutos / 60} horas`
  return `Cada ${minutos} minutos`
}

export function fraseCuando(c: Cuando, ahora = Date.now()): string {
  if (c.tipo === 'cada') return fraseCada(c.minutos)
  if (c.tipo === 'una') {
    const d = new Date(c.ms), hora = reloj(d.getHours(), d.getMinutes())
    if (c.ms >= a(ahora, 0, 0) && c.ms < a(ahora, 1, 0)) return `Hoy a las ${hora}`
    if (c.ms >= a(ahora, 1, 0) && c.ms < a(ahora, 2, 0)) return `Mañana a las ${hora}`
    return `El ${d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })} a las ${hora}`
  }
  const hora = reloj(c.hora, c.minuto), d = c.dias ?? []
  if (!d.length || d.length === 7) return `Cada día a las ${hora}`
  if (d.join() === '1,2,3,4,5') return `De lunes a viernes a las ${hora}`
  const nombres = d.map((x) => DIAS[x]).sort((x, y) => (x === 'domingos' ? 1 : 0) - (y === 'domingos' ? 1 : 0))
  const lista = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`
  return `${lista[0].toUpperCase()}${lista.slice(1)} a las ${hora}`
}

const minuscula = (x: string) => x.charAt(0).toLowerCase() + x.slice(1)
/** Una fila de «Programado», en frases: cada cuánto, con qué IA y qué esfuerzo, y cuándo toca la próxima. `quien`: el
 *  proveedor de la IA elegida (null: la que tenga sitio al lanzarse). */
export function fraseProgramado(p: Pick<Programado, 'cuando' | 'activo' | 'esfuerzo'> & { proxima?: number | null }, quien: string | null, ahora = Date.now()): string {
  const con = `con ${quien ?? 'la IA que tenga sitio'}${p.esfuerzo ? ` y esfuerzo ${minuscula(NOMBRE_NIVEL[p.esfuerzo])}` : ''}`
  if (!p.activo) return `En pausa: ${minuscula(fraseCuando(p.cuando, ahora))}, ${con}.`
  const proxima = p.proxima && p.cuando.tipo !== 'una' ? ` La próxima, ${minuscula(fraseCuando({ tipo: 'una', ms: p.proxima }, ahora))}.` : ''
  return `${fraseCuando(p.cuando, ahora)}, ${con}.${proxima}`
}

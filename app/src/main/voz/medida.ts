// El recibo de la voz: cuánto tarda Esme en empezar a contestarte y cuánto cuesta cada minuto, medido turno a turno y
// por proveedor, no prometido. Solo números y nombres de modelo: nunca el audio ni lo que se dijo. Puro.
import { dolares } from '../medios/recibo'

export type MedidaTurno = {
  ts: number
  /** Quién oyó, quién habló y quién pensó («proveedor/modelo»); `pensar` null: no hizo falta (una orden, un «¿lo confirmo?»). */
  oido: string
  voz: string
  pensar: string | null
  /** Milisegundos: oír (transcribir), pensar (hasta la primera frase entera), la voz de esa frase, y el total desde que
   *  dejaste de hablar hasta el primer sonido de la respuesta (null: no llegó a sonar). */
  oirMs: number
  pensarMs: number | null
  vozMs: number | null
  primerSonidoMs: number | null
  /** Segundos de tu voz oídos y de la suya dichos. */
  segOidos: number
  segDichos: number
  /** Dólares estimados de cada parte; null: no se sabe su precio. */
  costeOir: number | null
  costeVoz: number | null
  costePensar: number | null
  /** Le hablaste encima y se cortó. */
  cortado: boolean
}

export type Etapa = 'oir' | 'pensar' | 'voz'
export type Latencia = { n: number; mediaMs: number; p90Ms: number }
export type ResumenProveedor = { proveedor: string; turnos: number; mediaMs: number | null; p90Ms: number | null; minutos: number; costeMinuto: number | null; turnosSinPrecio: number }
export type ResumenVoz = { proveedores: ResumenProveedor[]; modelos: ({ etapa: Etapa; clave: string } & Latencia)[]; turnos: number; frase: string }

/** Cuántos turnos se guardan (los más recientes): la latencia de hace meses no dice nada de la de hoy. */
export const MAX_MEDIDAS = 1_000
const CLAVE = /^[\w.:@+-]{1,60}\/[\w.:@/+#-]{1,120}$/
const HORA = 3_600_000

const num = (x: unknown, max: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : null)
const numONulo = (x: unknown, max: number): number | null | undefined => (x === null ? null : num(x, max) ?? undefined)

/** Una medida tal como se guarda, o null si trae algo que no sea lo previsto (así nunca se cuela texto ni audio). */
export function medidaValida(x: unknown): MedidaTurno | null {
  const o = x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null
  if (!o) return null
  const clave = (v: unknown) => (typeof v === 'string' && CLAVE.test(v) ? v : null)
  const oido = clave(o.oido), voz = clave(o.voz), pensar = o.pensar === null ? null : clave(o.pensar)
  const ts = num(o.ts, 8.64e15), oirMs = num(o.oirMs, HORA), segOidos = num(o.segOidos, 3600), segDichos = num(o.segDichos, 3600)
  const pensarMs = numONulo(o.pensarMs, HORA), vozMs = numONulo(o.vozMs, HORA), primerSonidoMs = numONulo(o.primerSonidoMs, HORA)
  const costeOir = numONulo(o.costeOir, 1_000), costeVoz = numONulo(o.costeVoz, 1_000), costePensar = numONulo(o.costePensar, 1_000)
  if (!oido || !voz || (o.pensar !== null && !pensar) || ts === null || oirMs === null || segOidos === null || segDichos === null) return null
  if (pensarMs === undefined || vozMs === undefined || primerSonidoMs === undefined || costeOir === undefined || costeVoz === undefined || costePensar === undefined) return null
  if (typeof o.cortado !== 'boolean') return null
  return { ts, oido, voz, pensar, oirMs, pensarMs, vozMs, primerSonidoMs, segOidos, segDichos, costeOir, costeVoz, costePensar, cortado: o.cortado }
}

/** Añade un turno y se queda con los últimos `max`. */
export const anadir = (lista: readonly MedidaTurno[], m: MedidaTurno, max = MAX_MEDIDAS): MedidaTurno[] => [...lista, m].slice(-max)

/** Percentil por rango más cercano (el p90 de 10 turnos es el 9.º más lento por abajo). */
export function percentil(xs: readonly number[], p: number): number {
  if (!xs.length) return Number.NaN
  const o = [...xs].sort((a, b) => a - b)
  return o[Math.min(o.length - 1, Math.max(0, Math.ceil((p / 100) * o.length) - 1))]
}
const media = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0) / xs.length
const redondo = (x: number) => Math.round(x)

const proveedorDe = (clave: string) => clave.slice(0, clave.indexOf('/'))
/** El proveedor de un turno: el de su oído y su voz («openai», «local», o «openai + local» si se mezclan). */
export function proveedorDeTurno(m: Pick<MedidaTurno, 'oido' | 'voz'>): string {
  const a = proveedorDe(m.oido), b = proveedorDe(m.voz)
  return a === b ? a : `${a} + ${b}`
}

/** Lo medido por modelo en una etapa: con esto se elige el más rápido. */
export function latencias(lista: readonly MedidaTurno[], etapa: Etapa): Map<string, Latencia> {
  const por = new Map<string, number[]>()
  for (const m of lista) {
    const clave = etapa === 'oir' ? m.oido : etapa === 'voz' ? m.voz : m.pensar
    const ms = etapa === 'oir' ? m.oirMs : etapa === 'voz' ? m.vozMs : m.pensarMs
    if (!clave || ms === null) continue
    por.set(clave, [...(por.get(clave) ?? []), ms])
  }
  return new Map([...por].map(([k, xs]) => [k, { n: xs.length, mediaMs: redondo(media(xs)), p90Ms: redondo(percentil(xs, 90)) }]))
}

const NOMBRES: Record<string, string> = { openai: 'OpenAI', google: 'Google', local: 'tu ordenador' }
const nombre = (p: string) => p.split(' + ').map((x) => NOMBRES[x] ?? x).join(' + ')
const con = (p: string) => (p === 'local' ? 'en tu ordenador' : `con ${nombre(p)}`)
const seg = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`

/** El resumen: por proveedor, cuánto tarda en empezar a contestarte (media y p90) y cuánto cuesta el minuto. */
export function resumir(lista: readonly MedidaTurno[]): ResumenVoz {
  const grupos = new Map<string, MedidaTurno[]>()
  for (const m of lista) { const p = proveedorDeTurno(m); grupos.set(p, [...(grupos.get(p) ?? []), m]) }
  const proveedores: ResumenProveedor[] = [...grupos].map(([proveedor, ms]) => {
    // la latencia de verdad es la de una respuesta pensada que llegó a sonar: una orden con su frase fija la maquillaría
    const tiempos = ms.filter((m) => m.pensar !== null && m.primerSonidoMs !== null).map((m) => m.primerSonidoMs!)
    const conPrecio = ms.filter((m) => m.costeOir !== null && m.costeVoz !== null && m.costePensar !== null)
    const minutosConPrecio = conPrecio.reduce((a, m) => a + (m.segOidos + m.segDichos) / 60, 0)
    const gasto = conPrecio.reduce((a, m) => a + m.costeOir! + m.costeVoz! + m.costePensar!, 0)
    return {
      proveedor, turnos: ms.length,
      mediaMs: tiempos.length ? redondo(media(tiempos)) : null, p90Ms: tiempos.length ? redondo(percentil(tiempos, 90)) : null,
      minutos: Math.round(ms.reduce((a, m) => a + (m.segOidos + m.segDichos) / 60, 0) * 100) / 100,
      costeMinuto: minutosConPrecio > 0 ? Math.round((gasto / minutosConPrecio) * 10_000) / 10_000 : null,
      turnosSinPrecio: ms.length - conPrecio.length,
    }
  }).sort((a, b) => (a.mediaMs ?? Infinity) - (b.mediaMs ?? Infinity))
  const modelos = (['oir', 'pensar', 'voz'] as Etapa[]).flatMap((etapa) => [...latencias(lista, etapa)].map(([clave, l]) => ({ etapa, clave, ...l })))
  return { proveedores, modelos, turnos: lista.length, frase: frase(proveedores) }
}

function frase(ps: readonly ResumenProveedor[]): string {
  const medidos = ps.filter((p) => p.mediaMs !== null)
  if (!medidos.length) return 'Aún no hay turnos medidos: habla con Esme y aquí verás cuánto tarda en contestarte y cuánto cuesta.'
  const tiempos = medidos.map((p) => `${seg(p.mediaMs!)} de media ${con(p.proveedor)} (p90 ${seg(p.p90Ms!)}, ${p.turnos} ${p.turnos === 1 ? 'turno' : 'turnos'})`)
  const precios = ps.filter((p) => p.costeMinuto !== null).map((p) => `${dolares(p.costeMinuto)} ${con(p.proveedor)}${p.turnosSinPrecio ? ` (sin contar ${p.turnosSinPrecio} ${p.turnosSinPrecio === 1 ? 'turno' : 'turnos'} de precio desconocido)` : ''}`)
  return `Te contesta en ${tiempos.join(', y en ')}.` + (precios.length ? ` El minuto de conversación cuesta ${precios.join(', y ')}.` : ' El precio del minuto aún no se sabe.')
}

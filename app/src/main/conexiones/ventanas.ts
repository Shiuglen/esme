// Lo que queda de tu plan y cuándo se renueva, leído de lo que el programa oficial de cada proveedor ya cuenta mientras
// trabaja. Esme no pregunta a nadie ni toca tu sesión: solo guarda estos números. Puro.
//
// - Claude Code escribe `rate_limit_event` en su salida (code.claude.com/docs/en/agent-sdk/typescript, SDKRateLimitEvent):
//   estado, cuándo se renueva y, a veces, cuánto llevas. Con una cuenta de verdad (2.1.319, 12-nov-2026) trae además
//   `unifiedWindows`: la ventana de 5 h y la de la semana, cada una con su fracción gastada y su hora.
// - Codex apunta `rate_limits` en cada `token_count` de sus sesiones (openai/codex, protocol.rs, RateLimitSnapshot):
//   dos ventanas con su porcentaje, su duración y su hora de renovación.
import type { ClaseVentana } from './fichas'

export type Ventana = {
  clase: ClaseVentana
  /** Porcentaje gastado, de 0 a 100. null: el programa no lo dijo. */
  usado: number | null
  /** Cuándo se renueva (ms). null: no lo dijo. */
  renueva: number | null
  /** El proveedor cortó: no se puede seguir hasta que se renueve. */
  agotada: boolean
  /** Cuánto cabe, cuando se cuenta en peticiones (las gratis de OpenRouter: «quedan 37 de 50») o, con `unidad: 'usd'`,
   *  en dólares (el tope de una clave: «quedan 12,80 US$ de 20,00 US$»). */
  de?: number
  unidad?: 'usd'
}
/** El uso extra de un plan (Claude lo llama «extra usage»), que se paga aparte: gastándolo ahora, activado para cuando el
 *  plan se acabe, o cerrado (al acabarse, para). */
export type UsoExtra = 'gastando' | 'activado' | 'cerrado'
/** Lo gastado con una clave que se paga por uso, en dólares: hoy, esta semana y este mes (días UTC, como su proveedor). */
export type GastoClave = { dia?: number; semana?: number; mes?: number }
export type Lectura = { ventanas: Ventana[]; leido: number; fuente: string; plan?: string; extra?: UsoExtra; gasto?: GastoClave }
const EXTRAS: readonly string[] = ['gastando', 'activado', 'cerrado']

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const tope = (x: number) => Math.min(100, Math.max(0, x))
const diaUTC = (ms: number) => Math.floor(ms / 86_400_000)

/** Lo gastado, solo si son cifras de verdad (ni negativas ni infinitas). null: no hay nada que contar. */
export function gastoValido(x: unknown): GastoClave | null {
  const o = obj(x)
  if (!o) return null
  const g: GastoClave = {}
  for (const k of ['dia', 'semana', 'mes'] as const) { const n = num(o[k]); if (n !== null && n >= 0) g[k] = n }
  return Object.keys(g).length ? g : null
}

/** Una hora que llega en segundos, en milisegundos o como fecha ISO: siempre en milisegundos. */
function aMs(x: unknown): number | null {
  if (typeof x === 'string') { const t = Date.parse(x); return Number.isFinite(t) ? t : null }
  const n = num(x)
  if (n === null || n <= 0) return null
  return n < 1e12 ? n * 1000 : n
}

function claseDeTipo(tipo: unknown): ClaseVentana {
  if (typeof tipo !== 'string') return 'limite'
  if (/five_hour|5h/i.test(tipo)) return '5h'
  if (/seven_day|week/i.test(tipo)) return 'semana'
  return 'limite'
}

const ESTADOS_CLAUDE: readonly unknown[] = ['allowed', 'allowed_warning', 'rejected']

/** Una ventana tal como la cuenta Claude Code: su estado, lo gastado y su hora. null si no tiene esa forma. */
function ventanaDeClaude(tipo: unknown, v: Record<string, unknown> | null): Ventana | null {
  if (!v || !ESTADOS_CLAUDE.includes(v.status)) return null
  const agotada = v.status === 'rejected'
  // `utilization` es una fracción (0,39 = 39 %): visto con una cuenta de verdad el 12-nov-2026. Algo por encima de 1 es
  // haberse pasado del tope; solo un número grande (más de 2) se toma como un porcentaje que ya viniera hecho.
  const u = num(v.utilization)
  return { clase: claseDeTipo(tipo), usado: agotada ? 100 : u === null ? null : tope(u <= 2 ? u * 100 : u), renueva: aMs(v.resetsAt), agotada }
}

/** De dos lecturas de la misma clase de ventana, la que más aprieta; la hora, de la que la traiga. */
function masApretada(a: Ventana, b: Ventana): Ventana {
  const gana = Number(b.agotada) - Number(a.agotada) || (b.usado ?? -1) - (a.usado ?? -1)
  const [x, y] = gana > 0 ? [b, a] : [a, b]
  return { ...x, renueva: x.renueva ?? y.renueva }
}

/** Una línea de la salida de Claude Code. null si no es un aviso de límite.
 *  El aviso nombra una ventana (la documentada: estado, hora y a veces lo gastado). Claude Code 2.1.319 trae además todas
 *  juntas en `unifiedWindows`, cada una con lo suyo: así en cada turno se sabe la de 5 h y la de la semana. */
export function deClaude(linea: unknown, ahora: number): Lectura | null {
  const l = obj(linea)
  const info = obj(l?.rate_limit_info)
  if (l?.type !== 'rate_limit_event' || !info) return null
  const nombrada = ventanaDeClaude(info.rateLimitType, info)
  if (!nombrada) return null
  const porClase = new Map<ClaseVentana, Ventana>([[nombrada.clase, nombrada]])
  for (const [tipo, bruta] of Object.entries(obj(info.unifiedWindows) ?? {})) {
    const v = ventanaDeClaude(tipo, obj(bruta))
    if (v) porClase.set(v.clase, porClase.has(v.clase) ? masApretada(porClase.get(v.clase)!, v) : v)
  }
  // una ventana de la que no se sabe nada sobra si hay otras que sí dicen algo
  const todas = [...porClase.values()]
  const conDato = todas.filter((v) => v.agotada || v.usado !== null || v.renueva !== null)
  const extra = extraDeClaude(info)
  return { ventanas: conDato.length ? conDato : todas, leido: ahora, fuente: 'Claude Code', ...(extra ? { extra } : {}) }
}

/** Lo que el aviso dice del uso extra (SDKRateLimitEvent: `isUsingOverage` y `overageStatus`). null: no lo dice. */
function extraDeClaude(info: Record<string, unknown>): UsoExtra | null {
  if (info.isUsingOverage === true) return 'gastando'
  if (info.overageStatus === 'allowed' || info.overageStatus === 'allowed_warning') return 'activado'
  return info.overageStatus === 'rejected' ? 'cerrado' : null
}

function claseDeMinutos(m: number | null): ClaseVentana {
  if (m === 300) return '5h'
  if (m === 10080) return 'semana'
  if (m === 1440) return 'dia'
  if (m !== null && m >= 40320 && m <= 44640) return 'mes'
  return 'limite'
}

/** El `rate_limits` de un `token_count` de Codex, con la hora de esa línea. null si no trae ninguna ventana. */
export function deCodex(limites: unknown, leido: number): Lectura | null {
  const r = obj(limites)
  if (!r) return null
  const ventanas: Ventana[] = []
  for (const v of [obj(r.primary), obj(r.secondary)]) {
    const usado = num(v?.used_percent)
    if (!v || usado === null) continue
    ventanas.push({ clase: claseDeMinutos(num(v.window_minutes)), usado: tope(usado), renueva: aMs(v.resets_at), agotada: usado >= 100 })
  }
  if (!ventanas.length) return null
  const plan = typeof r.plan_type === 'string' ? r.plan_type : undefined
  return { ventanas, leido, fuente: 'Codex', ...(plan ? { plan } : {}) }
}

/** Lo que una lectura guardada sigue diciendo ahora: una ventana cuya hora de renovación ya pasó se renovó, así que lo
 *  que llevaba gastado ya no vale. Mejor «no lo sé» que un número viejo. */
export function alDia(l: Lectura, ahora: number): Lectura {
  const ventanas = l.ventanas.map((v) => (v.renueva !== null && v.renueva <= ahora ? { clase: v.clase, usado: null, renueva: null, agotada: false } : v))
  // el uso extra solo se gasta con el plan acabado: si ya no hay ninguna ventana acabada, ya no se está gastando
  const acabado = ventanas.some((v) => v.agotada || (v.usado ?? 0) >= 100)
  // lo gastado se cuenta por días UTC: de otro día ya no dice nada de hoy
  const gasto = l.gasto && diaUTC(l.leido) !== diaUTC(ahora) ? { gasto: undefined } : {}
  return { ...l, ventanas, ...(l.extra === 'gastando' && !acabado ? { extra: 'activado' as const } : {}), ...gasto }
}

/** Junta lo que ya se sabía con una lectura nueva: de cada clase de ventana queda la más reciente. */
export function fundir(antes: Lectura | undefined, nueva: Lectura): Lectura {
  if (!antes || nueva.leido < antes.leido) return antes ? fundir(nueva, antes) : nueva
  const clases = new Set(nueva.ventanas.map((v) => v.clase))
  const extra = nueva.extra ?? antes.extra
  const gasto = nueva.gasto ?? antes.gasto
  return { ...nueva, ventanas: [...nueva.ventanas, ...antes.ventanas.filter((v) => !clases.has(v.clase))], ...(nueva.plan ?? antes.plan ? { plan: nueva.plan ?? antes.plan } : {}), ...(extra ? { extra } : {}), ...(gasto ? { gasto } : {}) }
}

/** Lo que separa del corte, como mucho, el aviso que el programa da al cortar (llega justo antes, o se apunta justo después). */
const AL_CORTAR_MS = 5 * 60_000

/** Hasta cuándo dura un corte por cuota que pasó en `cuando`. Si el programa dijo al cortar qué ventana se agotó y cuándo
 *  vuelve, hasta entonces: la de 5 horas suele volver antes que el supuesto, y la semana mucho después (probar a las 6 h
 *  era cortarse otra vez). Si no lo dijo, el supuesto de siempre (`sinSalidaMs`). `lectura`: la guardada, sin poner al día. */
export function vueltaDeCorte(cuando: number, lectura: Lectura | undefined, sinSalidaMs: number): number {
  const agotadas = lectura && Math.abs(lectura.leido - cuando) <= AL_CORTAR_MS ? lectura.ventanas.filter((v) => v.agotada) : []
  if (agotadas.length && agotadas.every((v) => v.renueva !== null)) return Math.max(...agotadas.map((v) => v.renueva!))
  return cuando + sinSalidaMs
}

/** La ventana que manda: la agotada, o la más gastada. Es la que decide si puedes seguir. */
export function laQueAprieta(l: Lectura | undefined): Ventana | null {
  const orden = [...(l?.ventanas ?? [])].sort((a, b) => Number(b.agotada) - Number(a.agotada) || (b.usado ?? -1) - (a.usado ?? -1))
  return orden[0] ?? null
}

/** Una lectura leída de disco: solo lo que tiene forma de lectura. */
export function lecturaValida(x: unknown): Lectura | null {
  const o = obj(x)
  const leido = num(o?.leido)
  if (!o || leido === null || typeof o.fuente !== 'string' || !Array.isArray(o.ventanas)) return null
  const clases: readonly string[] = ['5h', 'semana', 'dia', 'mes', 'limite', 'gratis']
  const ventanas: Ventana[] = []
  for (const bruta of o.ventanas) {
    const v = obj(bruta)
    if (!v || typeof v.clase !== 'string' || !clases.includes(v.clase)) continue
    const usado = num(v.usado)
    const de = num(v.de)
    ventanas.push({ clase: v.clase as ClaseVentana, usado: usado === null ? null : tope(usado), renueva: num(v.renueva), agotada: v.agotada === true, ...(de !== null && de > 0 ? { de, ...(v.unidad === 'usd' ? { unidad: 'usd' as const } : {}) } : {}) })
  }
  const gasto = gastoValido(o.gasto)
  return { ventanas, leido, fuente: o.fuente.slice(0, 60), ...(typeof o.plan === 'string' ? { plan: o.plan.slice(0, 40) } : {}), ...(typeof o.extra === 'string' && EXTRAS.includes(o.extra) ? { extra: o.extra as UsoExtra } : {}), ...(gasto ? { gasto } : {}) }
}

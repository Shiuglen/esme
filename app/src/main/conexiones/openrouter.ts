// Lo que OpenRouter dice de tu clave, preguntado con ella misma y sin gastar: GET /api/v1/key
// (openrouter.ai/docs/api-reference/limits, leído el 12-nov-2026). De la respuesta solo se sacan cifras y horas:
// el tope que manda (`effective_budget`, o el de la clave), lo gastado hoy, esta semana y este mes, y, a quien nunca ha
// pagado, las peticiones gratis del día. La etiqueta (`label`) es tu clave recortada: no se guarda.
// El saldo de la cuenta (`/api/v1/credits`) pide una clave de gestión: con la tuya normal no se ve, y no se finge.
import type { ClaseVentana } from './fichas'
import type { RegistroVentanas } from './registro'
import { gastoValido, type Lectura, type Ventana } from './ventanas'

const URL_CLAVE = 'https://openrouter.ai/api/v1/key'
/** Dónde se guarda lo que dice: como el Taller llama a OpenRouter con tu clave (`proveedorDe`, motor propio). */
export const OPENROUTER = 'clave:openrouter'
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const tope = (x: number) => Math.min(100, Math.max(0, x))

const CLASE: Readonly<Record<string, ClaseVentana>> = { daily: 'dia', weekly: 'semana', monthly: 'mes' }

/** La próxima renovación de un tope de OpenRouter, que cuenta en UTC: mañana a las 0, el lunes o el día 1. */
function proxima(clase: ClaseVentana, ahora: number): number | null {
  const d = new Date(ahora)
  const hoy = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  if (clase === 'dia' || clase === 'gratis') return hoy + 86_400_000
  if (clase === 'semana') return hoy + (((8 - d.getUTCDay()) % 7) || 7) * 86_400_000
  if (clase === 'mes') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  return null
}

/** El tope que manda: el presupuesto que antes corta o, en respuestas sin él, el tope de la clave. */
function topeDe(d: Record<string, unknown>, ahora: number): Ventana | null {
  const b = obj(d.effective_budget)
  const limite = num(b?.limit_usd)
  if (b && limite !== null && limite > 0) {
    const gastado = num(b.spend_usd) ?? limite - (num(b.remaining_usd) ?? limite)
    const clase = CLASE[String(b.reset_interval)] ?? 'limite'
    const renueva = typeof b.resets_at === 'string' ? Date.parse(b.resets_at) : NaN
    const queda = num(b.remaining_usd) ?? limite - gastado
    return { clase, usado: tope((gastado / limite) * 100), renueva: Number.isFinite(renueva) ? renueva : null, agotada: queda <= 0, de: limite, unidad: 'usd' }
  }
  const limit = num(d.limit), queda = num(d.limit_remaining)
  if (limit === null || limit <= 0 || queda === null) return null
  const clase = CLASE[String(d.limit_reset)] ?? 'limite'
  return { clase, usado: tope(((limit - queda) / limit) * 100), renueva: proxima(clase, ahora), agotada: queda <= 0, de: limit, unidad: 'usd' }
}

/** Las peticiones gratis de hoy, solo a quien nunca ha pagado (quien pagó tiene mil al día: no es lo que le aprieta). */
function gratisDe(d: Record<string, unknown>, ahora: number): Ventana | null {
  const f = obj(d.free_model_daily_requests)
  const usadas = num(f?.used), de = num(f?.limit)
  if (d.is_free_tier !== true || usadas === null || de === null || de <= 0) return null
  const quedan = num(f?.remaining) ?? de - usadas
  return { clase: 'gratis', usado: tope((usadas / de) * 100), renueva: proxima('gratis', ahora), agotada: quedan <= 0, de }
}

/** La lectura de una respuesta de /api/v1/key, o null si no tiene su forma. Pura. */
export function deOpenRouter(cuerpo: unknown, ahora: number): Lectura | null {
  const d = obj(obj(cuerpo)?.data)
  if (!d) return null
  const ventanas = [topeDe(d, ahora), gratisDe(d, ahora)].filter((v): v is Ventana => v !== null)
  const gasto = gastoValido({ dia: d.usage_daily, semana: d.usage_weekly, mes: d.usage_monthly })
  if (!ventanas.length && !gasto) return null
  return { ventanas, leido: ahora, fuente: 'OpenRouter', ...(gasto ? { gasto } : {}) }
}

/** Le pregunta a OpenRouter por tu clave. Nunca lanza: sin red, rechazada o rara, no hay lectura. */
export async function leerOpenRouter(clave: string, f: typeof fetch = fetch, ahora = Date.now(), plazoMs = 10_000): Promise<Lectura | null> {
  try {
    const r = await f(URL_CLAVE, { headers: { Authorization: `Bearer ${clave}` }, signal: AbortSignal.timeout(plazoMs) })
    if (!r.ok) { void r.body?.cancel().catch(() => {}); return null }
    return deOpenRouter(await r.json(), ahora)
  } catch { return null }
}

let preguntando: Promise<Lectura | undefined> | null = null

/** Lo que OpenRouter dice ahora de tu clave, si lo guardado es más viejo que `masDe`, y queda guardado. Una sola pregunta
 *  a la vez, y nunca rompe: sin clave, sin red o rechazada, queda lo que ya se sabía. */
export async function alDiaOpenRouter(registro: RegistroVentanas, clave: () => string | undefined, masDe: number, ahora = Date.now(), plazoMs = 10_000, f: typeof fetch = fetch): Promise<Lectura | undefined> {
  const guardada = registro.leer()[OPENROUTER]
  if (guardada && ahora - guardada.leido < masDe) return guardada
  const k = clave()
  if (!k) return guardada
  preguntando ??= leerOpenRouter(k, f, ahora, plazoMs)
    .then((l) => (l ? registro.anotar(OPENROUTER, l) : guardada))
    .catch(() => guardada)
    .finally(() => { preguntando = null })
  return preguntando
}

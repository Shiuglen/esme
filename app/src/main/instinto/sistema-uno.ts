// El cliente de un servidor de modelos de decisión: cualquier cosa que hable `POST /v1/systemone` (el formato de
// TypeSafe Jev). Hoy lo sirven ollaya (127.0.0.1:11435, 29 modelos abiertos) y Ollama desde la 0.35 (127.0.0.1:11434).
// Esme no arranca ni instala ninguno: si tú tienes uno encendido y lo apuntas en los ajustes del instinto, le pregunta.
//
// 1. **Solo tu ordenador, por ahora.** La dirección tiene que ser de bucle local (127.0.0.1, localhost, ::1): el
//    estado de una pregunta puede llevar una orden tuya, y sacarla a un servidor de fuera pide la política de datos de
//    la empresa y tu sí, que llegarán con su propio paso. Una dirección de fuera no crea decisor.
// 2. **De la respuesta no se fía:** tiene que traer justo lo preguntado (preguntas.ts → deCable). Un fallo de red, un
//    plazo vencido, un 4xx, un JSON roto o un reparto que no cuadra son lo mismo: «no contestó» (null). Nunca lanza.
// 3. **Con plazo.** Un modelo de decisión contesta en milisegundos; el que tarda más que el plazo no ha contestado.
import { aCable, deCable, type Pregunta, type Reparto } from './preguntas'

export const PLAZO_MS = 4000
const MAX_RESPUESTA = 256 * 1024
type Fetch = typeof globalThis.fetch

const LOCALES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
/** La base de un servidor local (`http://127.0.0.1:11435`), sin barra final. null si no es de bucle local o no es http(s). */
export function baseLocal(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 200) return null
  try {
    const u = new URL(url)
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !LOCALES.has(u.hostname.toLowerCase()) || u.username || u.password) return null
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
  } catch { return null }
}

const MODELO = /^[A-Za-z0-9_][A-Za-z0-9_.:/@-]{0,159}$/
const objeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

async function json(fetch: Fetch, url: string, init: RequestInit, plazoMs: number): Promise<unknown> {
  const corte = new AbortController()
  const reloj = setTimeout(() => corte.abort(), plazoMs)
  try {
    const r = await fetch(url, { ...init, signal: corte.signal, redirect: 'error' })
    if (!r.ok) return null
    const texto = await r.text()
    return texto.length > MAX_RESPUESTA ? null : JSON.parse(texto)
  } catch { return null } finally { clearTimeout(reloj) }
}

/** El estado, como lo admite el cable: un texto, un objeto o una lista. Lo demás viaja como texto. */
const estadoDeCable = (e: unknown): unknown => (typeof e === 'string' || objeto(e) || Array.isArray(e) ? e : JSON.stringify(e ?? null))

/** Un decisor que pregunta a `modelo` en el servidor local `url`. null si la dirección no es local o el modelo no es un nombre. */
export function decisorSistemaUno(o: { url: string; modelo: string; clave?: string; fetch?: Fetch; plazoMs?: number }) {
  const base = baseLocal(o.url)
  if (!base || typeof o.modelo !== 'string' || !MODELO.test(o.modelo)) return null
  const fetch = o.fetch ?? globalThis.fetch.bind(globalThis), plazoMs = o.plazoMs ?? PLAZO_MS
  return {
    id: `s1:${o.modelo}@${new URL(base).host}`,
    async responder(c: { estado: unknown; pregunta: Pregunta }): Promise<Reparto | null> {
      const r = await json(fetch, `${base}/v1/systemone`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${o.clave || 'local'}` },
        body: JSON.stringify({ model: o.modelo, state: estadoDeCable(c.estado), questions: { q: aCable(c.pregunta) } }),
      }, plazoMs)
      return objeto(r) && objeto(r.answers) ? deCable(c.pregunta, r.answers.q) : null
    },
  }
}

/** Los modelos de decisión que sirve un servidor local (`GET /v1/models`). null si no contesta o no es local. */
export async function modelosDe(url: string, o: { fetch?: Fetch; plazoMs?: number } = {}): Promise<string[] | null> {
  const base = baseLocal(url)
  if (!base) return null
  const r = await json(o.fetch ?? globalThis.fetch.bind(globalThis), `${base}/v1/models`, { method: 'GET', headers: { authorization: 'Bearer local' } }, o.plazoMs ?? PLAZO_MS)
  if (!objeto(r) || !Array.isArray(r.models)) return null
  return r.models.flatMap((m) => (objeto(m) && typeof m.name === 'string' && MODELO.test(m.name) ? [m.name] : [])).slice(0, 200)
}

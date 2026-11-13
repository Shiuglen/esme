// De una conexión ya resuelta (idioma, dirección y clave) al modelo de AI SDK, y la pregunta «¿esta clave vale?» en el
// idioma de cada servidor. Sin estado: la clave entra y sale en la llamada.
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOllama } from 'ollama-ai-provider-v2'
import type { LanguageModel } from 'ai'
import type { PruebaClave } from '../claves-proveedor'
import type { Dialecto } from './dialectos'

export type Resuelta = { id: string; nombre: string; dialecto: Dialecto; baseURL: string; apiKey?: string }

/** `f`: la red con la que se habla (la de siempre si no se da). */
export function fabricarModelo(c: Resuelta, modelo: string, f?: typeof fetch): LanguageModel {
  const red = f ? { fetch: f } : {}
  switch (c.dialecto) {
    case 'anthropic': return createAnthropic({ baseURL: c.baseURL, apiKey: c.apiKey ?? 'sin-clave', ...red })(modelo)
    case 'openai': return createOpenAI({ baseURL: c.baseURL, apiKey: c.apiKey ?? 'sin-clave', ...red })(modelo)
    case 'google': return createGoogleGenerativeAI({ baseURL: c.baseURL, apiKey: c.apiKey ?? 'sin-clave', ...red })(modelo)
    case 'ollama': return createOllama({ baseURL: `${c.baseURL}/api`, ...red })(modelo)
    // sin clave no va cabecera (un servidor local no la pide); con el uso al final del flujo, para el coste
    default: return createOpenAICompatible({ name: c.id, baseURL: c.baseURL, ...(c.apiKey ? { apiKey: c.apiKey } : {}), includeUsage: true, ...red })(modelo)
  }
}

type Peticion = { url: string; headers: Record<string, string> }

function peticion(c: Pick<Resuelta, 'dialecto' | 'baseURL'>, clave: string | undefined): Peticion | null {
  switch (c.dialecto) {
    case 'anthropic': return { url: `${c.baseURL}/models?limit=1`, headers: { 'anthropic-version': '2023-06-01', ...(clave ? { 'x-api-key': clave } : {}) } }
    case 'google': return { url: `${c.baseURL}/models${clave ? `?key=${encodeURIComponent(clave)}` : ''}`, headers: {} }
    case 'ollama': return null
    default: return { url: `${c.baseURL}/models`, headers: clave ? { Authorization: `Bearer ${clave}` } : {} }
  }
}

async function estado(f: typeof fetch, p: Peticion, plazoMs: number): Promise<number | null> {
  try {
    const r = await f(p.url, { headers: p.headers, redirect: 'manual', signal: AbortSignal.timeout(plazoMs) })
    void r.body?.cancel().catch(() => {})   // el cuerpo no se lee: puede traer la clave de vuelta
    return r.status
  } catch { return null }
}

/** Pregunta al servidor si acepta la clave, sin gastar: su lista de modelos con la clave y sin ella. Si sin clave también
 *  contesta, la lista es pública y no prueba nada: «sin comprobar», nunca un «vale» falso. Nunca lanza. */
export async function probarClaveDe(c: Pick<Resuelta, 'nombre' | 'dialecto' | 'baseURL'>, clave: string, f: typeof fetch = fetch, plazoMs = 10_000): Promise<PruebaClave> {
  const quien = c.nombre
  const con = peticion(c, clave), sin = peticion(c, undefined)
  if (!con || !sin) return { estado: 'sin-comprobar', detalle: `${quien} no pide clave: la guardo por si la usa.` }
  const [a, b] = await Promise.all([estado(f, con, plazoMs), estado(f, sin, plazoMs)])
  if (a === null) return { estado: 'sin-comprobar', detalle: `No pude hablar con ${quien} (sin red o tardó demasiado). La guardo sin comprobar.` }
  if (a === 401 || a === 403 || (c.dialecto === 'google' && a === 400)) {
    return { estado: 'rechazada', detalle: `${quien} rechazó la clave (${a}): revisa que esté entera y que siga activa en su página.` }
  }
  if (a >= 200 && a < 300) {
    return b === 401 || b === 403 || (c.dialecto === 'google' && b === 400)
      ? { estado: 'valida', detalle: `${quien} aceptó la clave.` }
      : { estado: 'sin-comprobar', detalle: `${quien} enseña sus modelos a cualquiera, así que eso no dice si la clave vale: lo sabrás en el primer uso.` }
  }
  if (a === 429) return { estado: 'sin-comprobar', detalle: `${quien} está limitando las peticiones ahora mismo: la guardo sin comprobar.` }
  if (a >= 500) return { estado: 'sin-comprobar', detalle: `${quien} no responde bien ahora mismo (${a}): la guardo sin comprobar.` }
  return { estado: 'sin-comprobar', detalle: `${quien} contestó ${a} y no sé si eso quiere decir que vale: la guardo sin comprobar.` }
}

/** Los modelos que sirve ahora una conexión, en su idioma. Lanza con una frase si no contesta o rechaza la clave. */
export async function listarModelosDe(c: Resuelta, f: typeof fetch = fetch, plazoMs = 10_000): Promise<string[]> {
  const url = c.dialecto === 'ollama' ? `${c.baseURL}/api/tags` : c.dialecto === 'anthropic' ? `${c.baseURL}/models?limit=1000` : peticion(c, c.apiKey)!.url
  const headers = c.dialecto === 'ollama' ? {} : peticion(c, c.apiKey)!.headers
  let r: Response
  try { r = await f(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(plazoMs) }) } catch {
    throw new Error(`${c.nombre} no contesta: ¿está encendido y es la dirección buena?`)
  }
  if (r.status === 401 || r.status === 403) throw new Error(`${c.nombre} rechazó la clave (${r.status}).`)
  if (!r.ok) throw new Error(`${c.nombre} no dio su lista de modelos (${r.status}).`)
  let d: Record<string, unknown>
  try { d = (await r.json()) as Record<string, unknown> } catch { throw new Error(`${c.nombre} dio una lista de modelos que no se entiende.`) }
  const xs = (k: string) => (Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [])
  if (c.dialecto === 'ollama') return xs('models').map((m) => String(m.name ?? m.model))
  if (c.dialecto === 'google') return xs('models').map((m) => String(m.name).replace(/^models\//, ''))
  return xs('data').map((m) => String(m.id))
}

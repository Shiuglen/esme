// Pegas una dirección y Esme averigua en qué idioma habla, qué modelos sirve y qué servidor es. Y busca sola los
// servidores de modelos de este ordenador (Ollama, LM Studio, llama.cpp, vLLM…). Puro: la red llega inyectada.
//
// Solo se hacen lecturas que no gastan (listas de modelos, versión, propiedades), todas a la dirección que diste y sin
// seguir redirecciones: tu clave nunca viaja a otro sitio. Las formas de cada respuesta son las documentadas:
// - OpenAI y compatibles: GET /v1/models → { data: [{ id, … }] } (vLLM añade owned_by «vllm» y max_model_len;
//   llama.cpp, owned_by «llamacpp»; LM Studio, owned_by «organization_owner»).
// - Anthropic: GET /v1/models con x-api-key → { data: [{ type: «model», id }], has_more }; sin clave, 401 con
//   { type: «error», error: { type: «authentication_error» } }.
// - Google: GET /v1beta/models?key= → { models: [{ name: «models/…», inputTokenLimit }] }.
// - Ollama: GET /api/tags → { models: [{ name }] } y GET /api/version → { version }.
// - llama.cpp: GET /props → { default_generation_settings: { n_ctx } }. vLLM: GET /version → { version }.
//   LM Studio: GET /api/v0/models → { data: [{ id, type, state, max_context_length, loaded_context_length }] }.
import { quitarBarra, type Dialecto } from './dialectos'
import type { Detectada, ModeloVisto, Servidor } from './conexiones'

export type Deteccion =
  | { ok: true; dialecto: Dialecto; baseURL: string; servidor?: Servidor; modelos: ModeloVisto[]; clave: 'no-hace-falta' | 'aceptada' | 'sin-comprobar' }
  | { ok: false; motivo: 'url-mala' | 'sin-respuesta' | 'pide-clave' | 'clave-rechazada' | 'no-entiendo'; detalle: string; dialecto?: Dialecto; baseURL?: string }

type Resp = { status: number; json: unknown } | null
type F = typeof fetch

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const lista = (x: unknown, k: string): unknown[] | null => { const v = obj(x)?.[k]; return Array.isArray(v) ? v : null }
const numero = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : undefined)
const ok = (r: Resp): r is { status: number; json: unknown } => !!r && r.status >= 200 && r.status < 300
const cerrado = (r: Resp) => !!r && (r.status === 401 || r.status === 403)

async function pedir(f: F, url: string, headers: Record<string, string>, plazoMs: number): Promise<Resp> {
  try {
    // sin seguir redirecciones: una cabecera con tu clave no debe acabar en otra dirección
    const r = await f(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(plazoMs) })
    if (r.status >= 300 && r.status < 400) { void r.body?.cancel().catch(() => {}); return { status: r.status, json: null } }
    let json: unknown = null
    try { json = JSON.parse(await r.text()) } catch { json = null }
    return { status: r.status, json }
  } catch { return null }
}

const SUFIJOS = /\/(chat\/completions|completions|responses|messages|embeddings|models(\/.*)?|api\/(tags|chat|generate|version|show)|props|health)$/i

/** La dirección limpia: sin la ruta de una llamada concreta (…/chat/completions, …/models) ni la barra final. */
export function normalizar(url: string): { origen: string; ruta: string } | null {
  let u: URL
  try { u = new URL(url.trim()) } catch { return null }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return null
  return { origen: u.origin, ruta: quitarBarra(u.pathname.replace(SUFIJOS, '')) }
}

const VERSIONADA = /\/(v\d+[a-z0-9]*|openai)$/i

function modelosOpenAI(json: unknown): ModeloVisto[] {
  return (lista(json, 'data') ?? []).map(obj).filter((m): m is Record<string, unknown> => !!m && typeof m.id === 'string').map((m) => {
    const contexto = numero(m.max_model_len) ?? numero(m.context_length) ?? numero(m.context_window) ?? numero(m.max_context_length)
    return { id: m.id as string, ...(contexto ? { contexto } : {}) }
  })
}
const esOpenAI = (r: Resp) => ok(r) && !!lista(r.json, 'data') && (lista(r.json, 'data')!).every((m) => typeof obj(m)?.id === 'string')
const esAnthropic = (r: Resp) => {
  if (!ok(r)) return false
  const d = lista(r.json, 'data')
  return !!d && (d.length ? d.every((m) => obj(m)?.type === 'model') : 'has_more' in obj(r.json)!)
}
const errorAnthropic = (r: Resp) => cerrado(r) && obj(r!.json)?.type === 'error' && obj(obj(r!.json)?.error)?.type === 'authentication_error'
const esGoogle = (r: Resp) => ok(r) && !!lista(r.json, 'models') && lista(r.json, 'models')!.every((m) => String(obj(m)?.name ?? '').startsWith('models/'))
const esTags = (r: Resp) => ok(r) && !!lista(r.json, 'models') && lista(r.json, 'models')!.every((m) => typeof (obj(m)?.name ?? obj(m)?.model) === 'string')

/** Averigua el idioma de una dirección. Nunca lanza. */
export async function detectarDialecto(url: string, o: { clave?: string; f?: F; plazoMs?: number } = {}): Promise<Deteccion> {
  const n = normalizar(url)
  if (!n) return { ok: false, motivo: 'url-mala', detalle: 'Esa dirección no vale: tiene que empezar por http:// o https:// (y sin usuario ni contraseña dentro).' }
  const f = o.f ?? fetch, plazo = o.plazoMs ?? 6000, clave = o.clave?.trim() || undefined
  const base = n.origen + n.ruta
  const bases = VERSIONADA.test(n.ruta) ? [base] : [base, `${base}/v1`]
  const raiz = n.origen + n.ruta.replace(/\/v\d+$/i, '')
  const host = new URL(n.origen).hostname
  const google = /googleapis\.com$/i.test(host) || /\/v1beta$/i.test(n.ruta)
  const googleBases = /\/v1(beta)?$/i.test(n.ruta) ? [base] : [`${base}/v1beta`]
  const bearer: Record<string, string> = clave ? { Authorization: `Bearer ${clave}` } : {}
  const anth = (k?: string): Record<string, string> => ({ 'anthropic-version': '2023-06-01', ...(k ? { 'x-api-key': k } : {}) })
  const p = (u: string, h: Record<string, string> = {}) => pedir(f, u, h, plazo)

  const [tags, version, props, vllm, lms, oa, oaSin, an, anSin, go] = await Promise.all([
    p(`${raiz}/api/tags`, bearer), p(`${raiz}/api/version`, bearer), p(`${raiz}/props`), p(`${raiz}/version`), p(`${raiz}/api/v0/models`),
    Promise.all(bases.map((b) => p(`${b}/models`, bearer))),
    clave ? Promise.all(bases.map((b) => p(`${b}/models`))) : Promise.resolve([] as Resp[]),
    Promise.all(bases.map((b) => p(`${b}/models`, anth(clave)))),
    clave ? Promise.all(bases.map((b) => p(`${b}/models`, anth()))) : Promise.resolve([] as Resp[]),
    google ? Promise.all(googleBases.map((b) => p(`${b}/models${clave ? `?key=${encodeURIComponent(clave)}` : ''}`))) : Promise.resolve([] as Resp[]),
  ])
  // la clave se sabe aceptada solo si sin ella la puerta estaba cerrada
  const estadoClave = (con: Resp, sin: Resp | undefined) => (!clave ? 'no-hace-falta' as const : cerrado(sin ?? null) && ok(con) ? 'aceptada' as const : 'sin-comprobar' as const)

  if (esTags(tags) && typeof obj(version?.json)?.version === 'string') {
    const modelos = lista(tags!.json, 'models')!.map((m) => ({ id: String(obj(m)!.name ?? obj(m)!.model) }))
    return { ok: true, dialecto: 'ollama', baseURL: raiz, servidor: 'ollama', modelos, clave: clave ? 'sin-comprobar' : 'no-hace-falta' }
  }
  const ia = an.findIndex(esAnthropic)
  if (ia >= 0) {
    const modelos = lista(an[ia]!.json, 'data')!.map((m) => { const x = obj(m)!; const c = numero(x.max_input_tokens); return { id: String(x.id), ...(c ? { contexto: c } : {}) } })
    return { ok: true, dialecto: 'anthropic', baseURL: bases[ia], modelos, clave: estadoClave(an[ia], anSin[ia]) }
  }
  const ig = go.findIndex(esGoogle)
  if (ig >= 0) {
    const modelos = lista(go[ig]!.json, 'models')!.map(obj).filter((m): m is Record<string, unknown> => !!m)
      .filter((m) => !Array.isArray(m.supportedGenerationMethods) || (m.supportedGenerationMethods as unknown[]).includes('generateContent'))
      .map((m) => { const c = numero(m.inputTokenLimit); return { id: String(m.name).replace(/^models\//, ''), ...(c ? { contexto: c } : {}) } })
    return { ok: true, dialecto: 'google', baseURL: googleBases[ig], modelos, clave: clave ? 'aceptada' : 'no-hace-falta' }
  }
  const io = oa.findIndex(esOpenAI)
  if (io >= 0) {
    let modelos = modelosOpenAI(oa[io]!.json)
    const duenos = new Set(lista(oa[io]!.json, 'data')!.map((m) => String(obj(m)?.owned_by ?? '')))
    let servidor: Servidor | undefined
    const ajustes = obj(obj(props?.json)?.default_generation_settings)
    if (duenos.has('vllm') || (typeof obj(vllm?.json)?.version === 'string' && modelos.some((m) => m.contexto))) servidor = 'vllm'
    else if (duenos.has('llamacpp') || (ok(props) && ajustes)) {
      servidor = 'llama.cpp'
      const nCtx = numero(ajustes?.n_ctx) ?? numero(obj(props?.json)?.n_ctx)
      if (nCtx) modelos = modelos.map((m) => ({ ...m, contexto: m.contexto ?? nCtx }))
    } else if (ok(lms) && lista(lms!.json, 'data')?.some((m) => typeof obj(m)?.state === 'string')) {
      servidor = 'lmstudio'
      const ctx = new Map(lista(lms!.json, 'data')!.map(obj).filter(Boolean).map((m) => [String(m!.id), numero(m!.loaded_context_length) ?? numero(m!.max_context_length)]))
      modelos = modelos.map((m) => ({ ...m, ...(ctx.get(m.id) ? { contexto: ctx.get(m.id) } : {}) }))
    } else if (duenos.has('organization_owner')) servidor = 'lmstudio'
    return { ok: true, dialecto: 'openai-compatible', baseURL: bases[io], ...(servidor ? { servidor } : {}), modelos, clave: estadoClave(oa[io], oaSin[io]) }
  }

  const todas = [tags, version, props, vllm, lms, ...oa, ...an, ...go]
  if (todas.every((r) => r === null)) return { ok: false, motivo: 'sin-respuesta', detalle: 'No contesta nada en esa dirección: ¿está encendido el servidor y es la dirección buena?' }
  const ian = an.findIndex(errorAnthropic), ioa = oa.findIndex(cerrado), igo = go.findIndex((r) => cerrado(r) || r?.status === 400)
  if (ian >= 0 || ioa >= 0 || igo >= 0) {
    const dialecto: Dialecto = ian >= 0 ? 'anthropic' : igo >= 0 && ioa < 0 ? 'google' : 'openai-compatible'
    const baseURL = ian >= 0 ? bases[ian] : dialecto === 'google' ? googleBases[igo] : bases[Math.max(ioa, 0)]
    return clave
      ? { ok: false, motivo: 'clave-rechazada', detalle: 'El servidor contesta, pero no acepta esa clave: revisa que esté entera y activa.', dialecto, baseURL }
      : { ok: false, motivo: 'pide-clave', detalle: 'El servidor contesta y pide una clave: pégala y lo vuelvo a mirar.', dialecto, baseURL }
  }
  return { ok: false, motivo: 'no-entiendo', detalle: 'Ahí contesta algo, pero no habla como ningún servidor de modelos que conozca (OpenAI, Anthropic, Google u Ollama).' }
}

// ── Los servidores de este ordenador ──

type Conocido = { servidor: Servidor; nombre: string; id: string; url: string }

/** Dónde escucha cada servidor de modelos si no le cambias el puerto. */
export const CONOCIDOS: readonly Conocido[] = [
  { servidor: 'ollama', nombre: 'Ollama', id: 'ollama', url: 'http://127.0.0.1:11434' },
  { servidor: 'lmstudio', nombre: 'LM Studio', id: 'lmstudio', url: 'http://127.0.0.1:1234/v1' },
  { servidor: 'llama.cpp', nombre: 'llama.cpp', id: 'llamacpp', url: 'http://127.0.0.1:8080/v1' },
  { servidor: 'vllm', nombre: 'vLLM', id: 'vllm', url: 'http://127.0.0.1:8000/v1' },
  { servidor: 'litellm', nombre: 'LiteLLM', id: 'litellm', url: 'http://127.0.0.1:4000/v1' },
  { servidor: 'jan', nombre: 'Jan', id: 'jan', url: 'http://127.0.0.1:1337/v1' },
  { servidor: 'koboldcpp', nombre: 'KoboldCpp', id: 'koboldcpp', url: 'http://127.0.0.1:5001/v1' },
  { servidor: 'text-generation-webui', nombre: 'text-generation-webui', id: 'text-generation-webui', url: 'http://127.0.0.1:5000/v1' },
  { servidor: 'sglang', nombre: 'SGLang', id: 'sglang', url: 'http://127.0.0.1:30000/v1' },
  { servidor: 'docker-model-runner', nombre: 'Docker Model Runner', id: 'docker-model-runner', url: 'http://127.0.0.1:12434/engines/v1' },
  { servidor: 'gpt4all', nombre: 'GPT4All', id: 'gpt4all', url: 'http://127.0.0.1:4891/v1' },
]
const NOMBRE_SERVIDOR = Object.fromEntries(CONOCIDOS.map((c) => [c.servidor, c.nombre])) as Record<Servidor, string>

/** OLLAMA_HOST («0.0.0.0:11500», «http://otra:11434»…) como dirección, si cambia la de siempre. */
export function ollamaDeEntorno(v: string | undefined): string | null {
  if (!v?.trim()) return null
  const s = v.trim()
  const conEsquema = /^https?:\/\//i.test(s) ? s : `http://${s}`
  try {
    const u = new URL(conEsquema)
    if (u.hostname === '0.0.0.0') u.hostname = '127.0.0.1'
    if (!u.port && !/^https?:\/\/[^/]+:\d+/i.test(conEsquema)) u.port = '11434'
    const url = quitarBarra(u.origin)
    return url === 'http://127.0.0.1:11434' ? null : url
  } catch { return null }
}

/** Busca los servidores de modelos de este ordenador: una lectura rápida a cada puerto conocido y, en los que
 *  contestan, la detección entera. Lo apagado no tarda nada (la conexión se rechaza al momento). */
export async function buscarLocales(o: { f?: F; plazoMs?: number; ollamaHost?: string } = {}): Promise<Detectada[]> {
  const f = o.f ?? fetch, plazo = o.plazoMs ?? 700
  const extra = ollamaDeEntorno(o.ollamaHost)
  const candidatos: Conocido[] = [...CONOCIDOS, ...(extra ? [{ servidor: 'ollama' as const, nombre: 'Ollama', id: `ollama-${new URL(extra).port || '11434'}`, url: extra }] : [])]
  const vistos = await Promise.all(candidatos.map(async (c) => {
    const llamada = c.servidor === 'ollama' ? `${c.url}/api/tags` : `${c.url}/models`
    if (!(await pedir(f, llamada, {}, plazo))) return null
    const d = await detectarDialecto(c.url, { f, plazoMs: plazo * 3 })
    if (!d.ok) return null
    const servidor = d.servidor ?? 'otro'
    const puerto = new URL(d.baseURL).port
    const suyo = servidor === c.servidor
    return {
      id: suyo ? c.id : `${servidor === 'otro' ? 'local' : servidor.replace(/[^a-z0-9]+/g, '')}-${puerto}`,
      nombre: suyo ? c.nombre : servidor === 'otro' ? `Servidor local (puerto ${puerto})` : `${NOMBRE_SERVIDOR[servidor]} (puerto ${puerto})`,
      servidor, dialecto: d.dialecto, baseURL: d.baseURL, modelos: d.modelos,
    } satisfies Detectada
  }))
  const unicos = new Map<string, Detectada>()
  for (const d of vistos) if (d && !unicos.has(d.baseURL)) unicos.set(d.baseURL, d)
  return [...unicos.values()]
}

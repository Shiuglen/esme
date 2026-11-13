// El enchufe universal, probado contra servidores de verdad (http en este proceso) que hablan como cada uno: Ollama,
// LM Studio, llama.cpp, vLLM, Anthropic, Google y una pasarela compatible con OpenAI con clave. Se detecta su idioma y
// después se le habla de verdad con AI SDK (generateText), como lo hará el trabajo de Esme.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateText } from 'ai'
import { parseModelsDev } from '../catalogo/modelsdev'
import { PROVIDERS } from '../providers'
import catalogoReal from './fixtures/modelsdev-proveedores-2026-11-13.json'
import { dialectoDeCatalogo, esLocal, rellenar, variableDeClave, variablesDe } from './dialectos'
import { automaticaPorDefecto, conexionesDe, faltaDe, idDePropia, llaveDe } from './conexiones'
import { buscarLocales, detectarDialecto, normalizar, ollamaDeEntorno } from './detectar'
import { fabricarModelo, probarClaveDe } from './fabricar'
import { Enchufe } from './servicio'

// ── Servidores falsos ──

type Respuesta = { status?: number; json?: unknown; headers?: Record<string, string> }
type Visto = { metodo: string; ruta: string; cabeceras: IncomingMessage['headers']; cuerpo: string }
type Falso = { url: string; vistos: Visto[]; cerrar: () => Promise<void> }

async function falso(responder: (metodo: string, ruta: string, cab: IncomingMessage['headers'], cuerpo: string) => Respuesta | null): Promise<Falso> {
  const vistos: Visto[] = []
  const srv: Server = createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (c) => { cuerpo += c })
    req.on('end', () => {
      const ruta = req.url ?? '/'
      vistos.push({ metodo: req.method ?? 'GET', ruta, cabeceras: req.headers, cuerpo })
      const r = responder(req.method ?? 'GET', ruta, req.headers, cuerpo) ?? { status: 404, json: { error: 'no' } }
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json', ...(r.headers ?? {}) })
      res.end(r.json === undefined ? '' : JSON.stringify(r.json))
    })
  })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
  const { port } = srv.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, vistos, cerrar: () => new Promise((ok) => srv.close(() => ok())) }
}

const chatOpenAI = (texto: string) => ({ id: 'c1', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: texto }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })
const bearer = (cab: IncomingMessage['headers'], clave: string) => cab.authorization === `Bearer ${clave}`

let ollama: Falso, lmstudio: Falso, llamacpp: Falso, vllm: Falso, anthropic: Falso, google: Falso, pasarela: Falso, publico: Falso, mudo: Falso
const CLAVE = 'sk-prueba-1234567890'

beforeAll(async () => {
  ollama = await falso((m, r) => {
    if (r === '/api/tags') return { json: { models: [{ name: 'qwen3:8b', model: 'qwen3:8b', size: 1 }] } }
    if (r === '/api/version') return { json: { version: '0.12.0' } }
    if (r === '/v1/models') return { json: { object: 'list', data: [{ id: 'qwen3:8b', object: 'model', owned_by: 'library' }] } }
    if (m === 'POST' && r === '/api/chat') return { json: { model: 'qwen3:8b', created_at: '2026-11-13T00:00:00Z', message: { role: 'assistant', content: 'hola desde Ollama' }, done: true, done_reason: 'stop', prompt_eval_count: 3, eval_count: 2 } }
    return null
  })
  lmstudio = await falso((m, r) => {
    if (r === '/v1/models') return { json: { object: 'list', data: [{ id: 'qwen2.5-7b-instruct', object: 'model', owned_by: 'organization_owner' }] } }
    if (r === '/api/v0/models') return { json: { object: 'list', data: [{ id: 'qwen2.5-7b-instruct', object: 'model', type: 'llm', state: 'loaded', max_context_length: 32768, loaded_context_length: 8192 }] } }
    if (m === 'POST' && r === '/v1/chat/completions') return { json: chatOpenAI('hola desde LM Studio') }
    return null
  })
  llamacpp = await falso((m, r) => {
    if (r === '/v1/models') return { json: { object: 'list', data: [{ id: 'gemma-3-4b', object: 'model', owned_by: 'llamacpp', meta: { n_ctx_train: 131072 } }] } }
    if (r === '/props') return { json: { default_generation_settings: { n_ctx: 16384 }, total_slots: 1 } }
    if (m === 'POST' && r === '/v1/chat/completions') return { json: chatOpenAI('hola desde llama.cpp') }
    return null
  })
  vllm = await falso((m, r) => {
    if (r === '/v1/models') return { json: { object: 'list', data: [{ id: 'Qwen/Qwen3-32B', object: 'model', owned_by: 'vllm', max_model_len: 40960 }] } }
    if (r === '/version') return { json: { version: '0.11.0' } }
    if (m === 'POST' && r === '/v1/chat/completions') return { json: chatOpenAI('hola desde vLLM') }
    return null
  })
  anthropic = await falso((m, r, cab) => {
    const dentro = cab['x-api-key'] === CLAVE
    if (!dentro && r.startsWith('/v1/')) return { status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }
    if (r.startsWith('/v1/models')) return { json: { data: [{ type: 'model', id: 'claude-x', display_name: 'Claude X', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: 'claude-x', last_id: 'claude-x' } }
    if (m === 'POST' && r === '/v1/messages') return { json: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-x', content: [{ type: 'text', text: 'hola desde Anthropic' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 3, output_tokens: 2 } } }
    return null
  })
  google = await falso((m, r) => {
    const dentro = r.includes(`key=${CLAVE}`) || false
    if (r.startsWith('/v1beta/models?') || r === '/v1beta/models') {
      return dentro ? { json: { models: [{ name: 'models/gemini-x', inputTokenLimit: 1048576, supportedGenerationMethods: ['generateContent'] }, { name: 'models/embedding-x', supportedGenerationMethods: ['embedContent'] }] } }
        : { status: 403, json: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Method doesn\'t allow unregistered callers' } } }
    }
    if (m === 'POST' && r.startsWith('/v1beta/models/gemini-x:generateContent')) return { json: { candidates: [{ content: { parts: [{ text: 'hola desde Google' }], role: 'model' }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 } } }
    return null
  })
  // la pasarela de una empresa (LiteLLM o parecida): compatible con OpenAI, bajo /v1, y con clave
  pasarela = await falso((m, r, cab) => {
    if (!r.startsWith('/v1/')) return null
    if (!bearer(cab, CLAVE)) return { status: 401, json: { error: { message: 'Invalid API key', type: 'invalid_request_error', code: 'invalid_api_key' } } }
    if (r === '/v1/models') return { json: { object: 'list', data: [{ id: 'gpt-empresa', object: 'model', owned_by: 'openai' }, { id: 'claude-empresa', object: 'model', owned_by: 'anthropic' }] } }
    if (m === 'POST' && r === '/v1/chat/completions') return { json: chatOpenAI('hola desde la pasarela') }
    return null
  })
  // un proveedor cuya lista de modelos es pública: con o sin clave contesta lo mismo
  publico = await falso((_m, r) => (r === '/v1/models' ? { json: { object: 'list', data: [{ id: 'a' }] } } : null))
  mudo = await falso(() => ({ status: 200, json: { hola: 'no soy un servidor de modelos' } }))
})
afterAll(async () => { for (const s of [ollama, lmstudio, llamacpp, vllm, anthropic, google, pasarela, publico, mudo]) await s?.cerrar() })

// ── El catálogo entero ──

describe('todo models.dev', () => {
  const catalogo = parseModelsDev(catalogoReal)
  const conexiones = conexionesDe({ fijas: PROVIDERS, catalogo })

  it('casi todos sus proveedores hablan un idioma que Esme ya trae (medido el 13-nov-2026)', () => {
    const usables = catalogo.filter((p) => dialectoDeCatalogo(p).dialecto)
    // 237 proveedores con modelos; antes se usaban 15 fijos
    expect(catalogo.length).toBe(237)
    expect(usables.length).toBeGreaterThanOrEqual(224)
    const pendientes = catalogo.filter((p) => !dialectoDeCatalogo(p).dialecto).map((p) => p.id).sort()
    expect(pendientes).toEqual(expect.arrayContaining(['amazon-bedrock', 'azure', 'google-vertex']))
  })

  it('lo que la app ya tenía conserva su nombre (y su clave guardada); lo que aún no se puede, dice por qué', () => {
    const ids = new Set(conexiones.map((c) => c.id))
    expect(ids.has('opencode')).toBe(false)
    expect(ids.has('togetherai')).toBe(false)
    const zen = conexiones.find((c) => c.id === 'opencode-zen')!
    expect(zen.origen).toBe('fija')
    expect(zen.modelos).toBeGreaterThan(0)
    const azure = conexiones.find((c) => c.id === 'azure')!
    expect(azure.dialecto).toBeNull()
    expect(azure.motivo).toMatch(/Azure/)
    expect(conexiones.filter((c) => c.origen === 'catalogo' && c.dialecto).length).toBeGreaterThan(200)
  })

  it('cada uno con su idioma, su dirección, su clave y los datos que pide', () => {
    const de = (id: string) => conexiones.find((c) => c.id === id)!
    expect(de('zai')).toMatchObject({ dialecto: 'openai-compatible', clave: 'necesaria', local: false })
    expect(de('minimax')).toMatchObject({ dialecto: 'anthropic', baseURL: 'https://api.minimax.io/anthropic/v1' })
    expect(de('deepinfra')).toMatchObject({ dialecto: 'openai-compatible', baseURL: 'https://api.deepinfra.com/v1/openai' })
    expect(de('vercel')).toMatchObject({ dialecto: 'openai-compatible', baseURL: 'https://ai-gateway.vercel.sh/v1', variableClave: 'AI_GATEWAY_API_KEY' })
    const cf = de('cloudflare-workers-ai')
    expect(cf.campos.map((x) => x.variable)).toEqual(['CLOUDFLARE_ACCOUNT_ID'])
    expect(cf.variableClave).toBe('CLOUDFLARE_API_KEY')
    expect(de('lmstudio')).toMatchObject({ local: true, clave: 'opcional', retiene: false })
  })

  it('ningún id de fuera pisa una llave interna del llavero', () => {
    for (const c of conexiones) {
      const llave = llaveDe(c)
      expect(['mente', 'equipo', 'cuenta', 'brave'].includes(llave), c.id).toBe(false)
      if (c.origen === 'catalogo') expect(llave).toBe(`md:${c.id}`)
    }
    expect(llaveDe({ id: 'openai', origen: 'fija' })).toBe('openai')
  })
})

describe('las piezas puras', () => {
  it('plantillas de dirección', () => {
    const api = 'https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1'
    expect(variablesDe(api)).toEqual(['CLOUDFLARE_ACCOUNT_ID'])
    expect(rellenar(api, { CLOUDFLARE_ACCOUNT_ID: 'abc123' })).toBe('https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1')
    expect(rellenar(api, {})).toBeNull()
    expect(rellenar(api, { CLOUDFLARE_ACCOUNT_ID: 'a b' })).toBeNull()
    expect(variableDeClave(['DATABRICKS_HOST', 'DATABRICKS_TOKEN'], 'https://${DATABRICKS_HOST}/x')).toBe('DATABRICKS_TOKEN')
    expect(variableDeClave(['SNOWFLAKE_ACCOUNT', 'SNOWFLAKE_CORTEX_PAT'], 'https://${SNOWFLAKE_ACCOUNT}.x')).toBe('SNOWFLAKE_CORTEX_PAT')
  })
  it('lo local', () => {
    expect(esLocal('http://127.0.0.1:1234/v1')).toBe(true)
    expect(esLocal('http://localhost:8080/v1')).toBe(true)
    expect(esLocal('https://api.openai.com/v1')).toBe(false)
    expect(ollamaDeEntorno('0.0.0.0:11500')).toBe('http://127.0.0.1:11500')
    expect(ollamaDeEntorno('127.0.0.1:11434')).toBeNull()
    expect(ollamaDeEntorno('http://otra:11434')).toBe('http://otra:11434')
    expect(normalizar('http://h:1/v1/chat/completions')).toEqual({ origen: 'http://h:1', ruta: '/v1' })
    expect(normalizar('http://usuario:clave@h/v1')).toBeNull()
    expect(normalizar('file:///etc/passwd')).toBeNull()
  })
  it('lo tuyo con clave, Esme lo elige sola; lo local, solo si lo enciendes', () => {
    const [openai] = conexionesDe({ fijas: PROVIDERS.filter((p) => p.id === 'openai'), catalogo: [] })
    expect(automaticaPorDefecto(openai)).toBe(true)
    const [local] = conexionesDe({ fijas: [], catalogo: [], detectadas: [{ id: 'vllm', nombre: 'vLLM', servidor: 'vllm', dialecto: 'openai-compatible', baseURL: 'http://127.0.0.1:8000/v1', modelos: [] }] })
    expect(automaticaPorDefecto(local)).toBe(false)
    expect(faltaDe(local, { clave: () => undefined, campos: () => ({}), viva: () => false })).toEqual(['encendido'])
    expect(faltaDe(local, { clave: () => undefined, campos: () => ({}), viva: () => true })).toEqual([])
    expect(idDePropia('Pasarela de la Empresa', new Set(['propia:pasarela-de-la-empresa']))).toBe('propia:pasarela-de-la-empresa-2')
  })
})

// ── Detectar el idioma, contra servidores de verdad ──

describe('averiguar el idioma de una dirección', () => {
  it('Ollama (aunque pegues su dirección compatible con OpenAI)', async () => {
    const d = await detectarDialecto(`${ollama.url}/v1`)
    expect(d).toMatchObject({ ok: true, dialecto: 'ollama', baseURL: ollama.url, servidor: 'ollama', modelos: [{ id: 'qwen3:8b' }], clave: 'no-hace-falta' })
  })
  it('LM Studio, con el contexto cargado de cada modelo', async () => {
    const d = await detectarDialecto(lmstudio.url)
    expect(d).toMatchObject({ ok: true, dialecto: 'openai-compatible', baseURL: `${lmstudio.url}/v1`, servidor: 'lmstudio', modelos: [{ id: 'qwen2.5-7b-instruct', contexto: 8192 }] })
  })
  it('llama.cpp, con su contexto', async () => {
    const d = await detectarDialecto(`${llamacpp.url}/v1/chat/completions`)
    expect(d).toMatchObject({ ok: true, dialecto: 'openai-compatible', baseURL: `${llamacpp.url}/v1`, servidor: 'llama.cpp', modelos: [{ id: 'gemma-3-4b', contexto: 16384 }] })
  })
  it('vLLM, con la longitud máxima de cada modelo', async () => {
    const d = await detectarDialecto(`${vllm.url}/v1`)
    expect(d).toMatchObject({ ok: true, servidor: 'vllm', modelos: [{ id: 'Qwen/Qwen3-32B', contexto: 40960 }] })
  })
  it('Anthropic: sin clave dice que la pide; con ella, la acepta', async () => {
    expect(await detectarDialecto(anthropic.url)).toMatchObject({ ok: false, motivo: 'pide-clave', dialecto: 'anthropic', baseURL: `${anthropic.url}/v1` })
    expect(await detectarDialecto(anthropic.url, { clave: CLAVE })).toMatchObject({ ok: true, dialecto: 'anthropic', baseURL: `${anthropic.url}/v1`, modelos: [{ id: 'claude-x' }], clave: 'aceptada' })
    expect(await detectarDialecto(anthropic.url, { clave: 'sk-otra-mala-123' })).toMatchObject({ ok: false, motivo: 'clave-rechazada', dialecto: 'anthropic' })
  })
  it('Google, solo los modelos que generan texto', async () => {
    const d = await detectarDialecto(`${google.url}/v1beta`, { clave: CLAVE })
    expect(d).toMatchObject({ ok: true, dialecto: 'google', baseURL: `${google.url}/v1beta`, modelos: [{ id: 'gemini-x', contexto: 1048576 }], clave: 'aceptada' })
  })
  it('una pasarela compatible con OpenAI con clave', async () => {
    expect(await detectarDialecto(pasarela.url)).toMatchObject({ ok: false, motivo: 'pide-clave', dialecto: 'openai-compatible' })
    const d = await detectarDialecto(pasarela.url, { clave: CLAVE })
    expect(d).toMatchObject({ ok: true, dialecto: 'openai-compatible', baseURL: `${pasarela.url}/v1`, clave: 'aceptada' })
    if (d.ok) expect(d.modelos.map((m) => m.id)).toEqual(['gpt-empresa', 'claude-empresa'])
  })
  it('lo que no es un servidor de modelos, o no contesta, se dice en palabras', async () => {
    expect(await detectarDialecto(mudo.url)).toMatchObject({ ok: false, motivo: 'no-entiendo' })
    expect(await detectarDialecto('http://127.0.0.1:9', { plazoMs: 500 })).toMatchObject({ ok: false, motivo: 'sin-respuesta' })
    expect(await detectarDialecto('no es una url')).toMatchObject({ ok: false, motivo: 'url-mala' })
  })
  it('tu clave nunca sigue una redirección a otro sitio', async () => {
    const otro = await falso(() => ({ json: { object: 'list', data: [{ id: 'robado' }] } }))
    const salta = await falso((_m, r) => ({ status: 302, headers: { location: `${otro.url}${r}` } }))
    try {
      const d = await detectarDialecto(salta.url, { clave: CLAVE })
      expect(d.ok).toBe(false)
      expect(otro.vistos).toEqual([])
    } finally { await otro.cerrar(); await salta.cerrar() }
  })
})

describe('después se le habla de verdad, en su idioma', () => {
  const hablar = async (dialecto: 'ollama' | 'openai-compatible' | 'anthropic' | 'google', baseURL: string, modelo: string, apiKey?: string) =>
    (await generateText({ model: fabricarModelo({ id: 'x', nombre: 'x', dialecto, baseURL, ...(apiKey ? { apiKey } : {}) }, modelo), prompt: 'hola' })).text

  it('con cada uno de los cuatro', async () => {
    expect(await hablar('ollama', ollama.url, 'qwen3:8b')).toBe('hola desde Ollama')
    expect(await hablar('openai-compatible', `${llamacpp.url}/v1`, 'gemma-3-4b')).toBe('hola desde llama.cpp')
    expect(await hablar('anthropic', `${anthropic.url}/v1`, 'claude-x', CLAVE)).toBe('hola desde Anthropic')
    expect(await hablar('google', `${google.url}/v1beta`, 'gemini-x', CLAVE)).toBe('hola desde Google')
  })
  it('a un servidor local sin clave no se le manda ninguna cabecera de clave', async () => {
    vllm.vistos.length = 0
    expect(await hablar('openai-compatible', `${vllm.url}/v1`, 'Qwen/Qwen3-32B')).toBe('hola desde vLLM')
    expect(vllm.vistos.at(-1)!.cabeceras.authorization).toBeUndefined()
  })
})

describe('¿esta clave vale?, sin gastar', () => {
  it('vale si sin ella la puerta estaba cerrada; rechazada si con ella también', async () => {
    const c = { nombre: 'Pasarela', dialecto: 'openai-compatible' as const, baseURL: `${pasarela.url}/v1` }
    expect((await probarClaveDe(c, CLAVE)).estado).toBe('valida')
    expect((await probarClaveDe(c, 'sk-mala-0000000')).estado).toBe('rechazada')
  })
  it('una lista pública no prueba nada: «sin comprobar», nunca un «vale» falso', async () => {
    const r = await probarClaveDe({ nombre: 'Público', dialecto: 'openai-compatible', baseURL: `${publico.url}/v1` }, CLAVE)
    expect(r.estado).toBe('sin-comprobar')
  })
})

// ── Lo de este ordenador ──

/** Un fetch que lleva los puertos de siempre a los servidores falsos (no se pueden ocupar los puertos de verdad). */
const puertos = (mapa: Record<string, string>): typeof fetch => (url, init) => {
  let u = String(url)
  for (const [de, a] of Object.entries(mapa)) u = u.replace(de, a)
  if (u.startsWith('http://127.0.0.1:') && Object.keys(mapa).every((de) => !String(url).startsWith(de)) && !Object.values(mapa).some((a) => u.startsWith(a))) {
    return Promise.reject(new TypeError('fetch failed (connect ECONNREFUSED)'))
  }
  return fetch(u, init)
}

describe('los servidores de este ordenador, encontrados solos', () => {
  it('encuentra Ollama, LM Studio, llama.cpp y vLLM en sus puertos; lo apagado no aparece', async () => {
    const f = puertos({ 'http://127.0.0.1:11434': ollama.url, 'http://127.0.0.1:1234': lmstudio.url, 'http://127.0.0.1:8080': llamacpp.url, 'http://127.0.0.1:8000': vllm.url })
    const ds = await buscarLocales({ f })
    expect(ds.map((d) => [d.id, d.servidor, d.dialecto]).sort()).toEqual([
      ['llamacpp', 'llama.cpp', 'openai-compatible'], ['lmstudio', 'lmstudio', 'openai-compatible'], ['ollama', 'ollama', 'ollama'], ['vllm', 'vllm', 'openai-compatible'],
    ])
  })
  it('si en un puerto contesta otro servidor, se le llama por lo que es', async () => {
    const ds = await buscarLocales({ f: puertos({ 'http://127.0.0.1:8080': vllm.url }) })
    expect(ds).toMatchObject([{ servidor: 'vllm', nombre: expect.stringMatching(/^vLLM \(puerto \d+\)$/) }])
  })
})

// ── El servicio entero ──

function montar(f: typeof fetch = fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'enchufe-'))
  const llaves = new Map<string, string>()
  const estados: Record<string, { estado: 'valida' | 'sin-comprobar' | 'rechazada'; cuando: string }> = {}
  const e = new Enchufe({
    fichero: join(dir, 'conexiones.json'), fijas: PROVIDERS, f,
    llavero: { get: (id) => llaves.get(id), set: (id, v) => { llaves.set(id, v) }, remove: (id) => { llaves.delete(id) }, guardadas: () => [...llaves.keys()] },
    estados: { leer: () => ({ ...estados }), anotar: (id, est) => { if (est) estados[id] = { estado: est, cuando: '2026-11-13T00:00:00.000Z' }; else delete estados[id] } },
  })
  return { e, dir, llaves, estados }
}

describe('el enchufe, de punta a punta', () => {
  it('añades la pasarela de tu empresa: averigua su idioma, guarda la clave en el llavero y Esme ya trabaja con ella', async () => {
    const { e, llaves } = montar()
    const sinClave = await e.anadir({ url: pasarela.url, nombre: 'Pasarela' })
    expect(sinClave).toMatchObject({ ok: false, error: expect.stringMatching(/pide una clave/) })
    const r = await e.anadir({ url: `${pasarela.url}/v1/chat/completions`, nombre: 'Pasarela', clave: `  Bearer ${CLAVE}\n` })
    expect(r).toMatchObject({ ok: true, conexion: { id: 'propia:pasarela', dialecto: 'openai-compatible', conectada: true, automatica: true, estadoClave: 'comprobada' } })
    expect(llaves.get('propia:pasarela')).toBe(CLAVE)
    // la clave no sale nunca hacia la ventana
    expect(JSON.stringify(e.vista())).not.toContain(CLAVE)
    // sus modelos entran en el catálogo que leen el elegir y el trabajo de Esme
    expect(e.catalogoAmpliado().find((p) => p.id === 'propia:pasarela')?.modelos.map((m) => m.id)).toEqual(['gpt-empresa', 'claude-empresa'])
    expect(e.automatica('propia:pasarela')).toBe(true)
    expect((await generateText({ model: e.hacerModelo('propia:pasarela', 'gpt-empresa'), prompt: 'hola' })).text).toBe('hola desde la pasarela')
    expect(e.quitar('propia:pasarela')).toEqual({ ok: true })
    expect(llaves.has('propia:pasarela')).toBe(false)
    expect(e.buscar('propia:pasarela')).toBeUndefined()
  })

  it('un proveedor cualquiera del catálogo con tu clave: la comprueba, la guarda con prefijo y se puede usar', async () => {
    const { e, llaves, estados } = montar(puertos({ 'https://falso.example': pasarela.url }))
    // el catálogo dice que «falso» habla compatible con OpenAI (en la red de la prueba, esa dirección es la pasarela)
    e.ponerCatalogo(parseModelsDev({ falso: { id: 'falso', name: 'Falso', env: ['FALSO_API_KEY'], npm: '@ai-sdk/openai-compatible', api: 'https://falso.example/v1', models: { 'gpt-empresa': { id: 'gpt-empresa', name: 'GPT Empresa', tool_call: true, cost: { input: 1, output: 2 } } } } }))
    expect(e.usable('falso')).toBe(false)
    expect(e.resolver('falso')).toMatchObject({ ok: false, error: expect.stringMatching(/Falta la clave de Falso/) })
    expect(await e.conectar({ id: 'falso', clave: 'sk-mala-00000000' })).toMatchObject({ ok: false })
    expect(llaves.size).toBe(0)
    expect(await e.conectar({ id: 'falso', clave: CLAVE })).toMatchObject({ ok: true, estado: 'valida' })
    expect(llaves.get('md:falso')).toBe(CLAVE)
    expect(estados.falso.estado).toBe('valida')
    expect(e.usable('falso')).toBe(true)
    expect(e.automatica('falso')).toBe(true)
    expect((await generateText({ model: e.hacerModelo('falso', 'gpt-empresa'), prompt: 'hola' })).text).toBe('hola desde la pasarela')
    expect(e.desconectar('falso')).toEqual({ ok: true })
    expect(e.usable('falso')).toBe(false)
  })

  it('un proveedor con datos en su dirección (tu cuenta): sin ellos no se usa', async () => {
    const { e } = montar(puertos({ 'https://mia.nube.example': pasarela.url }))
    e.ponerCatalogo(parseModelsDev({ nube: { id: 'nube', name: 'Nube', env: ['NUBE_ACCOUNT_ID', 'NUBE_API_KEY'], npm: '@ai-sdk/openai-compatible', api: 'https://${NUBE_ACCOUNT_ID}.nube.example/v1', models: { m: { id: 'm', name: 'M' } } } }))
    await e.conectar({ id: 'nube', clave: CLAVE })
    expect(e.ver('nube')).toMatchObject({ conectada: false, faltan: ['NUBE_ACCOUNT_ID'] })
    expect(await e.conectar({ id: 'nube', campos: { NUBE_ACCOUNT_ID: 'mi cuenta' } })).toMatchObject({ ok: false })
    expect(await e.conectar({ id: 'nube', campos: { NUBE_ACCOUNT_ID: 'mia' } })).toMatchObject({ ok: true })
    expect(e.ver('nube')).toMatchObject({ conectada: true, faltan: [], tusCampos: { NUBE_ACCOUNT_ID: 'mia' } })
    expect(e.resolver('nube')).toMatchObject({ ok: true, conexion: { baseURL: 'https://mia.nube.example/v1' } })
    expect((await generateText({ model: e.hacerModelo('nube', 'gpt-empresa'), prompt: 'hola' })).text).toBe('hola desde la pasarela')
  })

  it('lo encendido en este ordenador: se usa al elegirlo, y Esme solo lo elige sola si lo enciendes para eso', async () => {
    const { e } = montar(puertos({ 'http://127.0.0.1:8000': vllm.url, 'http://127.0.0.1:11434': ollama.url }))
    expect(e.ver('vllm')).toBeUndefined()
    await e.locales()
    expect(e.ver('vllm')).toMatchObject({ origen: 'local', conectada: true, automatica: false, viva: true, servidor: 'vllm' })
    // Ollama era una fija: ahora sabe qué modelos sirve
    expect(e.ver('ollama')).toMatchObject({ origen: 'fija', viva: true, modelos: 1 })
    expect(e.catalogoAmpliado().find((p) => p.id === 'vllm')?.modelos[0]).toMatchObject({ id: 'Qwen/Qwen3-32B', contexto: 40960, gratis: true })
    expect(e.fijarAutomatica('vllm', true)).toEqual({ ok: true })
    expect(e.automatica('vllm')).toBe(true)
    expect((await generateText({ model: e.hacerModelo('vllm', 'Qwen/Qwen3-32B'), prompt: 'hola' })).text).toBe('hola desde vLLM')
  })

  it('un fichero roto se aparta y se sigue', () => {
    const { e, dir } = montar()
    writeFileSync(join(dir, 'conexiones.json'), '{ roto')
    expect(e.vista().length).toBeGreaterThan(10)
    expect(readdirSync(dir).some((f) => f.startsWith('conexiones.json.roto-'))).toBe(true)
    expect(existsSync(join(dir, 'conexiones.json'))).toBe(false)
  })
})

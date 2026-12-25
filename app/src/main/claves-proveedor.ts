// Las claves de los proveedores de IA: limpiar lo que se pega, mirar su forma y preguntarle al proveedor si la acepta.
//
// Antes, la ventana guardaba lo que se pegara tal cual (con el salto de línea del portapapeles, las comillas o la línea
// `export OPENROUTER_API_KEY=…` entera) y siempre decía «guardada»: una clave mal pegada se descubría en la primera tarea,
// como un error del motor. Y el canal aceptaba cualquier nombre, así que la ventana podía pisar el token de la mente.
//
// Aquí todo es puro salvo la llamada al proveedor, que llega inyectada. La clave nunca sale en lo que se cuenta.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { DONDE_CLAVES, PROVIDERS, type ProviderId } from './providers'

export { DONDE_CLAVES }

export type EstadoClave = 'valida' | 'rechazada' | 'sin-comprobar'
export type PruebaClave = { estado: EstadoClave; detalle: string }

const MIN = 8
const MAX = 512

const nombre = (id: string) => PROVIDERS.find((p) => p.id === id)?.label ?? id

/** Lo que alguien pega no siempre es solo la clave: espacios, saltos de línea, comillas, «Bearer …» o la línea del .env. */
export function limpiarClave(bruta: string): string {
  let s = bruta.trim().replace(/;+$/, '')
  s = s.replace(/^export\s+/i, '')
  // NOMBRE=valor (las variables de entorno van en mayúsculas; así no se come una clave que acabe en «=»)
  s = s.replace(/^[A-Z_][A-Z0-9_]*\s*=\s*(?=\S)/, '')
  s = s.trim().replace(/^["'`]+|["'`]+$/g, '')
  s = s.replace(/^bearer\s+/i, '')
  return s.replace(/\s+/g, '').replace(/^["'`]+|["'`]+$/g, '')
}

// Prefijos que solo usa un proveedor. «sk-» a secas lo usan varios (OpenAI, DeepSeek…): no dice de quién es.
const PREFIJOS: [string, ProviderId][] = [
  ['sk-ant-', 'anthropic'],
  ['sk-or-', 'openrouter'],
  ['gsk_', 'groq'],
  ['AIza', 'google'],
  ['xai-', 'xai'],
  ['pplx-', 'perplexity'],
  ['csk-', 'cerebras'],
  ['fw_', 'fireworks'],
]

/** Si la clave tiene el prefijo de OTRO proveedor, cuál. */
export function claveDeOtro(id: string, clave: string): ProviderId | null {
  const de = PREFIJOS.find(([prefijo]) => clave.startsWith(prefijo))?.[1]
  return de && de !== id ? de : null
}

/** null si la clave tiene forma de clave; si no, por qué no, en una frase. Con `deOtro: false` no se mira el prefijo
 *  (una dirección tuya, como la pasarela de tu empresa, puede aceptar la clave de otro proveedor tal cual). */
export function problemaDeForma(id: string, clave: string, o: { deOtro?: boolean } = {}): string | null {
  if (!clave) return 'La clave está vacía.'
  if (/[^\x21-\x7e]/.test(clave)) return 'La clave tiene caracteres que no van en una clave (acentos, eñes o símbolos raros): cópiala otra vez desde la página del proveedor.'
  if (clave.length < MIN) return `La clave es demasiado corta (${clave.length} caracteres): parece que no se copió entera.`
  if (clave.length > MAX) return `La clave es demasiado larga (${clave.length} caracteres): parece que se copió algo más que la clave.`
  const otro = o.deOtro === false ? null : claveDeOtro(id, clave)
  if (otro) return `Esa clave parece de ${nombre(otro)}, no de ${nombre(id)}. Pégala en su fila.`
  return null
}

/** Los proveedores cuya clave se pega desde la ventana: los de API que la necesitan. Ni los locales ni las llaves internas. */
export function idDeProveedorConClave(v: unknown): v is ProviderId {
  return typeof v === 'string' && PROVIDERS.some((p) => p.id === v && !p.local && p.needsKey)
}

type Peticion = { url: string; headers: Record<string, string> }

// Cómo se pregunta a cada uno «¿esta clave vale?» sin gastar: una lectura que exige clave.
function peticiones(id: ProviderId, clave: string): Peticion[] | null {
  const p = PROVIDERS.find((x) => x.id === id)
  if (!p?.baseURL) return null
  const bearer = { Authorization: `Bearer ${clave}` }
  switch (id) {
    case 'anthropic': return [{ url: `${p.baseURL}/models?limit=1`, headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01' } }]
    case 'google': return [{ url: `${p.baseURL}/models?key=${encodeURIComponent(clave)}`, headers: {} }]
    // la lista de modelos de OpenRouter es pública (vale cualquier clave): se pregunta por la clave misma
    case 'openrouter': return [{ url: `${p.baseURL}/key`, headers: bearer }, { url: `${p.baseURL}/auth/key`, headers: bearer }]
    // no tienen una lectura que exija clave sin gastar (o no la conocemos con certeza): mejor no fingir
    case 'perplexity':
    case 'opencode-zen': return null
    default: return [{ url: `${p.baseURL}/models`, headers: bearer }]
  }
}

/** Pregunta al proveedor si acepta la clave. Nunca lanza: sin red, caído o limitando es «sin comprobar». */
export async function probarClave(id: ProviderId, clave: string, f: typeof fetch = fetch, plazoMs = 10_000): Promise<PruebaClave> {
  const quien = nombre(id)
  const lista = peticiones(id, clave)
  if (!lista) return { estado: 'sin-comprobar', detalle: `${quien} no deja comprobar una clave sin gastar: la guardo y lo sabrás en el primer uso.` }
  let status = 0
  for (const [i, pet] of lista.entries()) {
    try {
      const r = await f(pet.url, { headers: pet.headers, signal: AbortSignal.timeout(plazoMs) })
      status = r.status
      // el cuerpo no se lee: puede traer la clave de vuelta, y no hace falta
      void r.body?.cancel().catch(() => {})
    } catch {
      return { estado: 'sin-comprobar', detalle: `No pude hablar con ${quien} (sin red o tardó demasiado). La guardo sin comprobar.` }
    }
    if (status === 404 && i < lista.length - 1) continue
    break
  }
  if (status >= 200 && status < 300) return { estado: 'valida', detalle: `${quien} aceptó la clave.` }
  // Google contesta 400 (API_KEY_INVALID) a una clave que no existe
  if (status === 401 || status === 403 || (id === 'google' && status === 400)) {
    return { estado: 'rechazada', detalle: `${quien} rechazó la clave (${status}): revisa que esté entera y que siga activa en su página.` }
  }
  if (status === 429) return { estado: 'sin-comprobar', detalle: `${quien} está limitando las peticiones ahora mismo: la guardo sin comprobar.` }
  if (status >= 500) return { estado: 'sin-comprobar', detalle: `${quien} no responde bien ahora mismo (${status}): la guardo sin comprobar.` }
  return { estado: 'sin-comprobar', detalle: `${quien} contestó ${status} y no sé si eso quiere decir que vale: la guardo sin comprobar.` }
}

// ── Lo que se sabe de cada clave guardada (nunca la clave): si se comprobó y cuándo ──

export type EstadoGuardado = { estado: EstadoClave; cuando: string }

// Lo que se anota es el estado de la clave de una conexión (nunca la clave): las fijas y las del enchufe universal
// (md:…, propia:…). Las llaves internas (memoria, equipo, cuenta, herramientas) nunca entran.
const INTERNAS = new Set(['mente', 'equipo', 'cuenta', 'brave'])
const esIdDeEstado = (id: string) => /^[a-z0-9][a-z0-9:._-]{0,100}$/.test(id) && !INTERNAS.has(id) && !id.startsWith('mcp:')

export function leerEstados(fichero: string): Record<string, EstadoGuardado> {
  if (!existsSync(fichero)) return {}
  try {
    const d: unknown = JSON.parse(readFileSync(fichero, 'utf8'))
    if (!d || typeof d !== 'object' || Array.isArray(d)) return {}
    const fuera: Record<string, EstadoGuardado> = {}
    for (const [id, v] of Object.entries(d as Record<string, unknown>)) {
      const e = v as Partial<EstadoGuardado> | null
      if (esIdDeEstado(id) && e && (e.estado === 'valida' || e.estado === 'sin-comprobar' || e.estado === 'rechazada') && typeof e.cuando === 'string') fuera[id] = { estado: e.estado, cuando: e.cuando }
    }
    return fuera
  } catch {
    return {}   // un fichero roto solo hace que todo diga «sin comprobar»
  }
}

export function anotarEstado(fichero: string, id: string, estado: EstadoGuardado['estado'] | null, ahora = new Date()) {
  const todos = leerEstados(fichero)
  if (estado) todos[id] = { estado, cuando: ahora.toISOString() }
  else delete todos[id]
  writeFileSync(fichero, JSON.stringify(todos), { mode: 0o600 })
}

// ── Guardar una clave desde la ventana ──

export type ResultadoGuardar = { ok: true; estado: Exclude<EstadoClave, 'rechazada'>; detalle: string } | { ok: false; error: string }

export type Llavero = { guardar(id: ProviderId, clave: string): void; anotar(id: ProviderId, estado: EstadoGuardado['estado']): void }

/** Limpia, mira la forma, pregunta al proveedor y solo guarda lo que el proveedor no rechazó. */
export async function guardarClave(id: unknown, bruta: unknown, llavero: Llavero, f: typeof fetch = fetch): Promise<ResultadoGuardar> {
  if (!idDeProveedorConClave(id)) return { ok: false, error: 'Ese proveedor no lleva clave.' }
  if (typeof bruta !== 'string' || bruta.length > 8192) return { ok: false, error: 'Eso no parece una clave.' }
  const clave = limpiarClave(bruta)
  const forma = problemaDeForma(id, clave)
  if (forma) return { ok: false, error: forma }
  const prueba = await probarClave(id, clave, f)
  if (prueba.estado === 'rechazada') return { ok: false, error: prueba.detalle }
  try { llavero.guardar(id, clave) } catch (e) {
    return { ok: false, error: `No pude guardar la clave en el llavero del sistema: ${e instanceof Error ? e.message : String(e)}` }
  }
  llavero.anotar(id, prueba.estado)
  return { ok: true, estado: prueba.estado, detalle: prueba.detalle }
}

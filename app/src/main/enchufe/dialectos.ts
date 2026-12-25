// El enchufe universal (13-nov-2026): con qué idioma se habla a cada proveedor. Puro.
//
// models.dev dice de cada proveedor qué paquete de AI SDK usa (`npm`) y, casi siempre, su dirección (`api`). De sus 241
// proveedores, 210 dicen su dirección y hablan uno de los cuatro idiomas que Esme ya trae (compatible con OpenAI,
// OpenAI, Anthropic y Google): con eso basta para usarlos con tu clave. Con BASE_DE_PAQUETE, 224 de los 237 con modelos. Los que no traen dirección pero hablan compatible con OpenAI en una conocida
// van en BASE_DE_PAQUETE (cada URL, leída del código de su paquete el 13-nov-2026). Los que piden su propio paquete y una
// autenticación aparte (Azure, Bedrock, Vertex, watsonx…) se dicen con su motivo, nunca se fingen.

export type Dialecto = 'openai-compatible' | 'openai' | 'anthropic' | 'google' | 'ollama'

export const NOMBRE_DIALECTO: Record<Dialecto, string> = {
  'openai-compatible': 'compatible con OpenAI',
  openai: 'OpenAI (Responses)',
  anthropic: 'compatible con Anthropic',
  google: 'Google Gemini',
  ollama: 'Ollama',
}

/** Paquetes que, con la dirección que da models.dev, se hablan en uno de nuestros idiomas. */
const CON_API: Record<string, Dialecto> = {
  '@ai-sdk/openai-compatible': 'openai-compatible',
  '@openrouter/ai-sdk-provider': 'openai-compatible',
  // su propia descripción en models.dev: «proveedor nativo con una alternativa compatible con OpenAI» en `api`
  'merge-gateway-ai-sdk-provider': 'openai-compatible',
  '@ai-sdk/anthropic': 'anthropic',
  '@ai-sdk/openai': 'openai',
}

/** Paquetes sin `api` en models.dev cuya dirección se conoce: la que trae su propio código (leído el 13-nov-2026). */
export const BASE_DE_PAQUETE: Record<string, { dialecto: Dialecto; baseURL: string }> = {
  '@ai-sdk/anthropic': { dialecto: 'anthropic', baseURL: 'https://api.anthropic.com/v1' },
  '@ai-sdk/openai': { dialecto: 'openai', baseURL: 'https://api.openai.com/v1' },
  '@ai-sdk/google': { dialecto: 'google', baseURL: 'https://generativelanguage.googleapis.com/v1beta' },
  '@ai-sdk/cerebras': { dialecto: 'openai-compatible', baseURL: 'https://api.cerebras.ai/v1' },
  '@ai-sdk/deepinfra': { dialecto: 'openai-compatible', baseURL: 'https://api.deepinfra.com/v1/openai' },
  '@ai-sdk/groq': { dialecto: 'openai-compatible', baseURL: 'https://api.groq.com/openai/v1' },
  '@ai-sdk/mistral': { dialecto: 'openai-compatible', baseURL: 'https://api.mistral.ai/v1' },
  '@ai-sdk/perplexity': { dialecto: 'openai-compatible', baseURL: 'https://api.perplexity.ai' },
  '@ai-sdk/togetherai': { dialecto: 'openai-compatible', baseURL: 'https://api.together.xyz/v1' },
  '@ai-sdk/xai': { dialecto: 'openai-compatible', baseURL: 'https://api.x.ai/v1' },
  // la pasarela de Vercel también habla compatible con OpenAI (vercel.com/docs/ai-gateway, leído el 13-nov-2026)
  '@ai-sdk/gateway': { dialecto: 'openai-compatible', baseURL: 'https://ai-gateway.vercel.sh/v1' },
  'venice-ai-sdk-provider': { dialecto: 'openai-compatible', baseURL: 'https://api.venice.ai/api/v1' },
  '@aihubmix/ai-sdk-provider': { dialecto: 'openai-compatible', baseURL: 'https://aihubmix.com/v1' },
}

/** Por qué un paquete aún no entra: piden su propio paquete y una forma de entrar que no es una clave. */
const PENDIENTES: Record<string, string> = {
  '@ai-sdk/azure': 'Azure pide el nombre de tu recurso y su propio paquete: aún no.',
  '@ai-sdk/amazon-bedrock': 'Bedrock firma cada petición con tus credenciales de AWS: aún no.',
  '@ai-sdk/google-vertex': 'Vertex entra con una cuenta de servicio de Google Cloud: aún no.',
  '@ai-sdk/google-vertex/anthropic': 'Vertex entra con una cuenta de servicio de Google Cloud: aún no.',
  '@ai-sdk/elevenlabs': 'Es voz, no texto: aún no.',
  '@ai-sdk/klingai': 'Es vídeo, no texto: aún no.',
}

export type Hablado = { dialecto: Dialecto; baseURL: string } | { dialecto: null; motivo: string }

/** El idioma y la dirección de un proveedor del catálogo, o por qué aún no se puede usar. */
export function dialectoDeCatalogo(p: { npm?: string; api?: string }): Hablado {
  const npm = p.npm ?? ''
  if (p.api && CON_API[npm]) return { dialecto: CON_API[npm], baseURL: quitarBarra(p.api) }
  if (!p.api && BASE_DE_PAQUETE[npm]) return { ...BASE_DE_PAQUETE[npm] }
  return { dialecto: null, motivo: PENDIENTES[npm] ?? 'Habla con un paquete propio que Esme aún no trae.' }
}

export const quitarBarra = (u: string) => u.replace(/\/+$/, '')

// ── Plantillas: direcciones con ${VARIABLE} (tu cuenta de Cloudflare, tu host de Databricks…) ──

const VAR = /\$\{([A-Z0-9_]+)\}/g

/** Las variables de una dirección: los datos que hay que pedir (no son secretos). */
export const variablesDe = (url: string): string[] => [...new Set([...url.matchAll(VAR)].map((m) => m[1]))]

/** La dirección con tus datos; null si falta alguno o alguno no es seguro de meter en una URL. */
export function rellenar(url: string, campos: Record<string, string | undefined>): string | null {
  let falta = false
  const hecha = url.replace(VAR, (_t, v: string) => {
    const x = campos[v]?.trim()
    // un host, una cuenta, un id o una URL base: nada de espacios ni de lo que cambie el sentido de la dirección
    if (!x || /[\s"'<>\\]/.test(x)) { falta = true; return '' }
    return x.replace(/\/+$/, '')
  })
  return falta ? null : hecha
}

const SECRETO = /KEY|TOKEN|SECRET|PASSWORD|PAT$|CREDENTIAL/i

/** Qué variable de entorno es la clave: la primera que lo parece y no es un dato de la dirección. */
export function variableDeClave(env: readonly string[], api?: string): string | undefined {
  const datos = new Set(api ? variablesDe(api) : [])
  return env.find((e) => !datos.has(e) && SECRETO.test(e))
}

/** Una dirección de este ordenador: no sale de él y no necesita clave (aunque se le pueda poner una). */
export function esLocal(url: string): boolean {
  try {
    const h = new URL(url.replace(VAR, 'x')).hostname.replace(/^\[|\]$/g, '')
    return h === 'localhost' || h === '::1' || h === '0.0.0.0' || /^127\./.test(h)
  } catch { return false }
}

/** Una etiqueta legible para una variable: CLOUDFLARE_ACCOUNT_ID → «Cloudflare account id». */
export function etiquetaDeVariable(v: string): string {
  const s = v.toLowerCase().replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// Cómo llega el razonamiento de un nivel a cada proveedor (13-nov-2026). Puro: decide qué se manda; middleware.ts lo
// pone en la llamada y lo quita si el proveedor lo rechaza.
//
// - Anthropic, OpenAI y Google: el campo común `reasoning` de AI SDK 7. Su propio SDK sabe qué admite cada modelo (en
//   Claude, el esfuerzo de low a max, o el presupuesto de pensamiento en los modelos de antes; en GPT, reasoning_effort;
//   en Gemini, thinkingLevel o thinkingBudget) y avisa en vez de romper.
// - OpenRouter: su campo `reasoning.effort`, que él traduce para cada modelo que sirve.
// - El resto de proveedores compatibles con OpenAI: `reasoning_effort` con low, medium o high, y solo si el catálogo dice
//   que el modelo razona. Muchos servidores rechazan un valor que no conocen, o el campo entero.
// - Los programas oficiales: Claude Code con `--effort`; los que hablan ACP (Codex, Gemini, OpenCode…), con la opción de
//   esfuerzo que anuncien.
import { razonamientoDeConfig, type Razonamiento } from './niveles'

export type RazonamientoSdk = Exclude<Razonamiento, 'provider-default'>
export type Traduccion = {
  /** El campo común de AI SDK 7. */
  reasoning?: RazonamientoSdk
  /** Lo propio de un proveedor, por su nombre en la llamada. */
  providerOptions?: Record<string, Record<string, unknown>>
  /** Qué se hace, en una frase para el detalle de la tarea. */
  como: string
}

const PRIMERA_MANO = new Set(['anthropic', 'openai', 'google'])
const SIN_RAZONAMIENTO = new Set(['ollama'])

/** low, medium o high: lo que entiende casi cualquier servidor compatible con OpenAI. */
export const basico = (r: RazonamientoSdk): 'low' | 'medium' | 'high' => (r === 'low' ? 'low' : r === 'medium' ? 'medium' : 'high')

const NOMBRE: Record<RazonamientoSdk, string> = { low: 'bajo', medium: 'medio', high: 'alto', xhigh: 'muy alto', max: 'el máximo' }

export function traducirRazonamiento(o: { proveedor: string; modelo: string; razonamiento: Razonamiento | null; razona?: boolean }): Traduccion {
  const r = o.razonamiento
  if (!r || r === 'provider-default') return { como: 'Razona como su proveedor tiene por defecto.' }
  if (SIN_RAZONAMIENTO.has(o.proveedor)) return { como: 'Este proveedor no recibe un nivel de razonamiento: cambian las demás piezas del nivel.' }
  if (PRIMERA_MANO.has(o.proveedor)) return { reasoning: r, como: `Razonamiento ${NOMBRE[r]}, en lo que admita este modelo.` }
  if (o.proveedor === 'openrouter') {
    return { providerOptions: { openrouter: { reasoning: { effort: basico(r) } } }, como: `Razonamiento ${NOMBRE[basico(r)]}, que OpenRouter adapta a cada modelo.` }
  }
  if (o.razona !== true) return { como: 'El catálogo no dice que este modelo razone: cambian las demás piezas del nivel.' }
  return { reasoning: basico(r), como: `Razonamiento ${NOMBRE[basico(r)]}.` }
}

/** El valor de `--effort` de Claude Code (low, medium, high, xhigh, max); null: no se pasa y usa el suyo. */
export function esfuerzoClaudeCode(r: Razonamiento | null): string | null {
  return !r || r === 'provider-default' ? null : r
}

/** Los programas que hablan ACP (el adaptador de Codex, Gemini, OpenCode…) anuncian su esfuerzo como una opción más, cada
 *  uno con su nombre y sus valores. Se busca la opción que lo es y el valor más cercano por arriba que ofrezca; si no
 *  hay ninguno, no se toca. */
const OPCION_ESFUERZO = /effort|reasoning|thinking|thought/i
const CERCANOS: Record<RazonamientoSdk, readonly string[]> = {
  low: ['low', 'minimal', 'medium'], medium: ['medium', 'high'], high: ['high', 'xhigh'], xhigh: ['xhigh', 'max', 'high'], max: ['max', 'xhigh', 'high'],
}
export function esfuerzoAcp(opciones: readonly { id: string; valores: readonly { id: string }[] }[], r: Razonamiento | null): { id: string; valor: string } | null {
  if (!r || r === 'provider-default') return null
  const op = opciones.find((o) => OPCION_ESFUERZO.test(o.id))
  if (!op) return null
  const ids = new Set(op.valores.map((v) => v.id.toLowerCase()))
  const v = CERCANOS[r].find((x) => ids.has(x))
  return v ? { id: op.id, valor: op.valores.find((x) => x.id.toLowerCase() === v)!.id } : null
}

/** Lo que una sesión ACP debe tener puesto: lo elegido a mano y, si su nivel pide un razonamiento y el programa anuncia
 *  una opción de esfuerzo, el valor más cercano. Lo elegido a mano en esa opción manda. */
export function deseadaConEsfuerzo(deseada: Record<string, string>, opciones: readonly { id: string; valores: readonly { id: string }[] }[]): Record<string, string> {
  const e = esfuerzoAcp(opciones, razonamientoDeConfig(deseada))
  return e && deseada[e.id] === undefined ? { ...deseada, [e.id]: e.valor } : deseada
}

// Quién escribió la PR y quién la revisa. Claude revisa lo de Claude, Codex lo de Codex y Devin lo de Devin: el mismo
// laboratorio que escribió el código busca sus fallos, con los mismos puntos ciegos. Aquí el revisor es, siempre que se
// pueda, de otro laboratorio (el que entrenó el modelo, no el que lo sirve: un Claude por OpenRouter sigue siendo
// Anthropic), y el segundo revisor, de un tercero. Puro.

export type Modelo = { id: string; nombre: string }

// El nombre del modelo dice quién lo entrenó mejor que el proveedor que lo sirve. En orden: gana el primero.
const LABORATORIOS: [string, RegExp][] = [
  ['anthropic', /claude|anthropic|haiku|sonnet|opus/],
  ['openai', /\bgpt|openai|codex|chatgpt|(^|[/:])o[1-9](-|$)/],
  ['google', /gemini|gemma|google|vertex|jules/],
  ['alibaba', /qwen|alibaba|dashscope/],
  ['meta', /llama|meta-|^meta\//],
  ['deepseek', /deepseek/],
  ['mistral', /mistral|codestral|devstral|magistral|ministral|pixtral/],
  ['xai', /grok|x-ai|^xai\//],
  ['zhipu', /glm|zhipu|z-ai|^zai/],
  ['moonshot', /kimi|moonshot/],
  ['minimax', /minimax/],
]

/** El laboratorio de un modelo «proveedor/modelo». Si el nombre no dice nada, el proveedor. */
export function laboratorioDe(id: string): string {
  const x = id.toLowerCase()
  for (const [lab, r] of LABORATORIOS) if (r.test(x)) return lab
  return x.split('/')[0]
}

// Las firmas que dejan las IAs que programan: en los commits (Co-Authored-By) y en el cuerpo de la PR.
const FIRMAS: [string, RegExp][] = [
  ['anthropic', /co-authored-by:[^\n]*(claude|anthropic)|generated with \[?claude code|claude\.com\/claude-code/i],
  ['openai', /co-authored-by:[^\n]*(codex|openai|chatgpt)|chatgpt\.com\/codex|generated (with|by) codex/i],
  ['google', /co-authored-by:[^\n]*(gemini|google-labs-jules|jules)|jules\.google/i],
  ['alibaba', /co-authored-by:[^\n]*qwen/i],
  ['cognition', /co-authored-by:[^\n]*devin|devin\.ai/i],
  ['github', /co-authored-by:[^\n]*copilot/i],
]

/** El laboratorio que escribió la PR según sus textos (cuerpo y mensajes de los commits), o null si no se sabe. */
export function autorDe(textos: string[]): string | null {
  const todo = textos.join('\n')
  for (const [lab, r] of FIRMAS) if (r.test(todo)) return lab
  return null
}

export type Revisores = {
  primero: Modelo | null
  segundo: Modelo | null
  /** true: de otro laboratorio que el autor; false: no había otro; null: no se sabe quién la escribió */
  independiente: boolean | null
}

/** De los modelos de la casa (en orden de preferencia), el revisor y, si se pide, un segundo de un tercer laboratorio. */
export function elegirRevisores(modelos: Modelo[], autor: string | null, conSegundo: boolean): Revisores {
  if (!modelos.length) return { primero: null, segundo: null, independiente: null }
  const otro = autor ? modelos.find((m) => laboratorioDe(m.id) !== autor) : undefined
  const primero = otro ?? modelos[0]
  const vistos = new Set([laboratorioDe(primero.id), ...(autor ? [autor] : [])])
  const segundo = conSegundo ? modelos.find((m) => !vistos.has(laboratorioDe(m.id))) ?? null : null
  return { primero, segundo, independiente: autor ? laboratorioDe(primero.id) !== autor : null }
}

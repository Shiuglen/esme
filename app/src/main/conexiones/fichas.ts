// La ficha de conexión: de cada proveedor, por qué puertas entra lo que la persona ya paga y qué dice su dueño de cada
// una, con su fuente y el día en que se leyó. Añadir un proveedor es añadir una ficha: de aquí leen el panel de
// conexiones y los nombres («Claude · tu suscripción»). Puro y sin Node: lo usan main y el renderer.
//
// La regla (12-nov): una suscripción no se «importa» copiando su token. Entra por la puerta oficial de su proveedor: su
// programa con el inicio de sesión de la persona, o su inicio de sesión para apps si lo ofrece. Nunca por un proxy que
// convierte una suscripción en API. Lo leído en cada fuente: docs/investigacion/2026-11-12-puertas-oficiales.md.

/** suscripcion: un plan de pago; cuenta: una cuenta con cupo gratis; clave: la API del proveedor, que se paga por uso. */
export type Forma = 'suscripcion' | 'cuenta' | 'clave'
/** programa: su programa oficial con tu sesión (Esme lo lanza); clave: su API con tu clave; inicio: su inicio de sesión para apps. */
export type Via = 'programa' | 'clave' | 'inicio'
/** abierta: Esme la usa hoy; pendiente: el proveedor la ofrece y Esme aún no la usa; cerrada: el proveedor no la permite. */
export type EstadoPuerta = 'abierta' | 'pendiente' | 'cerrada'
/** `gratis`: las peticiones a modelos gratis del día (OpenRouter, a quien nunca ha pagado). */
export type ClaseVentana = '5h' | 'semana' | 'dia' | 'mes' | 'limite' | 'gratis'

export type Puerta = {
  via: Via
  estado: EstadoPuerta
  forma: Forma
  /** via programa: los programas que Esme lanza por esta puerta (su id en Esme), el preferido primero. */
  motores?: readonly string[]
  /** via clave: el proveedor del llavero. */
  clave?: string
  /** Con qué planes vale, en palabras del proveedor. */
  planes?: string
  /** Lo que dice el proveedor, en una frase que entiende quien paga. */
  dice: string
  fuente: string
  /** El día en que se leyó la fuente (AAAA-MM-DD). Lo que no se ha leído no se pone. */
  leido: string
}

export type Ficha = {
  id: string
  nombre: string
  puertas: readonly Puerta[]
  /** Cómo mide el proveedor lo que gastas de tu plan. */
  ventanas?: readonly ClaseVentana[]
  /** Dónde ve y cambia la persona su uso, en la web del proveedor. */
  gestionar?: string
}

const HOY = '2026-11-12'
const ANTHROPIC = 'https://code.claude.com/docs/en/legal-and-compliance'
const GEMINI = 'https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md'

export const FICHAS: readonly Ficha[] = [
  {
    id: 'claude', nombre: 'Claude', ventanas: ['5h', 'semana'], gestionar: 'https://claude.ai/settings/usage',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['claude-code', 'claude'], planes: 'Pro, Max, Team o Enterprise',
        dice: 'Anthropic deja que entres con tu plan en su programa oficial, Claude Code, sin modificar.', fuente: ANTHROPIC, leido: HOY },
      { via: 'inicio', estado: 'cerrada', forma: 'suscripcion',
        dice: 'Anthropic no deja que otra app ofrezca el inicio de sesión de Claude ni que gaste tu plan en tu nombre.', fuente: ANTHROPIC, leido: HOY },
      { via: 'clave', estado: 'abierta', forma: 'clave', clave: 'anthropic',
        dice: 'La clave de la API de Anthropic se paga aparte: tu plan no da clave.', fuente: ANTHROPIC, leido: HOY },
    ],
  },
  {
    id: 'chatgpt', nombre: 'ChatGPT', ventanas: ['5h', 'semana'], gestionar: 'https://chatgpt.com/settings/usage',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['codex', 'codex-acp'], planes: 'los planes de ChatGPT que incluyen Codex',
        dice: 'OpenAI deja que entres con tu plan de ChatGPT en su programa oficial, Codex.', fuente: 'https://developers.openai.com/codex/auth', leido: HOY },
      { via: 'inicio', estado: 'pendiente', forma: 'suscripcion', planes: 'Plus o Pro',
        dice: 'OpenAI ofrece «Continuar con ChatGPT» con tu plan a las apps de código abierto que corren en tu ordenador; a las cerradas o de pago, por solicitud. No se puede cobrar por usarlo.',
        fuente: 'https://developers.openai.com/siwc/quickstart', leido: HOY },
      { via: 'clave', estado: 'abierta', forma: 'clave', clave: 'openai',
        dice: 'La clave de la API de OpenAI se paga por uso, aparte de tu plan.', fuente: 'https://developers.openai.com/codex/auth', leido: HOY },
    ],
  },
  {
    id: 'gemini', nombre: 'Gemini', ventanas: ['dia'],
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'cuenta', motores: ['gemini'], planes: 'tu cuenta de Google',
        dice: 'Google deja usar tu cuenta en su programa oficial, Gemini CLI.', fuente: GEMINI, leido: HOY },
      { via: 'inicio', estado: 'cerrada', forma: 'cuenta',
        dice: 'Google dice que usar el acceso de Gemini CLI desde otro programa incumple sus condiciones y puede costarte la cuenta.', fuente: GEMINI, leido: HOY },
      { via: 'clave', estado: 'abierta', forma: 'clave', clave: 'google',
        dice: 'La clave de Gemini se saca en Google AI Studio.', fuente: GEMINI, leido: HOY },
    ],
  },
  {
    id: 'grok', nombre: 'Grok',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['grok-build'], planes: 'SuperGrok o X Premium+',
        dice: 'xAI ofrece Grok Build, su programa oficial, para usarlo desde otras apps.', fuente: 'https://docs.x.ai/build/overview', leido: HOY },
      { via: 'inicio', estado: 'cerrada', forma: 'suscripcion',
        dice: 'xAI solo ha abierto el inicio de sesión con tu suscripción a OpenCode y Kilo Code, y anuncia más.', fuente: 'https://x.ai/news/grok-opencode', leido: HOY },
      { via: 'clave', estado: 'abierta', forma: 'clave', clave: 'xai',
        dice: 'La clave de la API de xAI se paga por uso.', fuente: 'https://docs.x.ai/build/overview', leido: HOY },
    ],
  },
  {
    id: 'copilot', nombre: 'GitHub Copilot', ventanas: ['mes'],
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['copilot', 'github-copilot-cli'], planes: 'tu plan de Copilot',
        dice: 'GitHub ofrece Copilot a otras apps por un protocolo abierto, todavía en vista previa.',
        fuente: 'https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server', leido: HOY },
    ],
  },
  {
    id: 'qwen', nombre: 'Qwen',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['qwen', 'qwen-code'], planes: 'Plus o Pro de chat.qwen.ai, o el Coding Plan de Alibaba',
        dice: 'Qwen Code entra con tu cuenta de Qwen y tu plan; la entrada gratis ya no figura en su documentación.',
        fuente: 'https://github.com/QwenLM/qwen-code/blob/main/docs/users/configuration/auth.md', leido: HOY },
    ],
  },
  {
    id: 'cursor', nombre: 'Cursor',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'suscripcion', motores: ['cursor'], planes: 'tu plan de Cursor',
        dice: 'Cursor ofrece su agente a otras apps por un protocolo abierto.', fuente: 'https://cursor.com/docs/cli/acp', leido: '2026-10-12' },
    ],
  },
  {
    id: 'kimi', nombre: 'Kimi',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'cuenta', motores: ['kimi'], planes: 'tu cuenta de Kimi',
        dice: 'Kimi CLI entra con tu cuenta de Kimi.', fuente: 'https://github.com/MoonshotAI/kimi-cli', leido: '2026-10-12' },
    ],
  },
  {
    id: 'mistral', nombre: 'Mistral',
    puertas: [
      { via: 'programa', estado: 'abierta', forma: 'cuenta', motores: ['vibe', 'mistral-vibe'], planes: 'tu cuenta de Mistral',
        dice: 'Mistral Vibe entra con tu cuenta o tu clave de Mistral.', fuente: 'https://github.com/mistralai/mistral-vibe', leido: '2026-10-12' },
      { via: 'clave', estado: 'abierta', forma: 'clave', clave: 'mistral',
        dice: 'La clave de la API de Mistral se paga por uso.', fuente: 'https://github.com/mistralai/mistral-vibe', leido: '2026-10-12' },
    ],
  },
  {
    id: 'zai', nombre: 'Z.ai', ventanas: ['5h', 'semana'],
    puertas: [
      { via: 'programa', estado: 'pendiente', forma: 'suscripcion', planes: 'GLM Coding Plan',
        dice: 'Su plan vale dentro de los programas que Z.ai admite (Claude Code, Codex, OpenCode, Cline y otros). Esme aún no lo prepara por ti.',
        fuente: 'https://docs.z.ai/devpack/overview', leido: HOY },
    ],
  },
]

/** La ficha y la puerta por las que entra un programa: «codex» es la suscripción de ChatGPT. */
export function puertaDeMotor(motor: string, fichas: readonly Ficha[] = FICHAS): { ficha: Ficha; puerta: Puerta } | null {
  for (const ficha of fichas) {
    const puerta = ficha.puertas.find((p) => p.via === 'programa' && p.estado === 'abierta' && p.motores?.includes(motor))
    if (puerta) return { ficha, puerta }
  }
  return null
}

/** La ficha a la que pertenece una clave del llavero: la de «anthropic» es de Claude. Las demás van solas. */
export function fichaDeClave(clave: string, fichas: readonly Ficha[] = FICHAS): Ficha | null {
  return fichas.find((f) => f.puertas.some((p) => p.via === 'clave' && p.clave === clave)) ?? null
}

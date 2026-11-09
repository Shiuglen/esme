// Lo que la persona elige y ve: proveedores y suscripciones, nunca CLIs. operador (9-nov): «nosotros somos harness … al
// elegir no elegirán los cli ni nada, lo que elegirán son los proveedores o suscripciones». Esme es el harness: quien
// paga Claude ve «Claude · tu suscripción» y Esme lanza por debajo el binario oficial (claude); quien pega una clave de
// OpenRouter ve «OpenRouter · tu clave» y trabaja el motor propio. El id del motor sigue mandando por dentro (relevo,
// preferido, registro); esto solo traduce. Puro y sin dependencias de Node: lo usan main y el renderer.

/** suscripción: un plan de pago (Claude Pro/Max, ChatGPT Plus…); cuenta: una cuenta con cupo gratis (Google, Qwen);
 *  clave: la API de un proveedor con el motor propio; agente: un programa que trae su propia configuración. */
export type Forma = 'suscripcion' | 'cuenta' | 'clave' | 'agente'
export type Proveedor = { id: string; nombre: string; forma: Forma }

// Cada CLI oficial, con el proveedor y la forma de pago que la persona reconoce. El adaptador de Claude y el binario
// oficial son el mismo proveedor: la persona ve uno solo.
const POR_MOTOR: Readonly<Record<string, Proveedor>> = {
  'claude-code': { id: 'claude', nombre: 'Claude', forma: 'suscripcion' },
  claude: { id: 'claude', nombre: 'Claude', forma: 'suscripcion' },
  codex: { id: 'chatgpt', nombre: 'ChatGPT', forma: 'suscripcion' },
  copilot: { id: 'copilot', nombre: 'GitHub Copilot', forma: 'suscripcion' },
  cursor: { id: 'cursor', nombre: 'Cursor', forma: 'suscripcion' },
  gemini: { id: 'gemini', nombre: 'Gemini', forma: 'cuenta' },
  qwen: { id: 'qwen', nombre: 'Qwen', forma: 'cuenta' },
  kimi: { id: 'kimi', nombre: 'Kimi', forma: 'cuenta' },
  vibe: { id: 'mistral', nombre: 'Mistral', forma: 'cuenta' },
}
/** Si un proveedor llega por dos motores, cuál se usa al elegirlo: el binario oficial antes que el adaptador. */
const PREFERENCIA = ['claude-code', 'claude']

/** El motor propio trabaja con tus claves; su modelo dice de qué proveedor («Qwen3 Coder (gratis) · OpenRouter»). */
const PROPIO = 'esme'
const TUS_CLAVES: Proveedor = { id: 'claves', nombre: 'Tus claves', forma: 'clave' }

/** El proveedor de un motor (y, para el propio, de su modelo). Lo que no es de nadie conocido es un agente con su nombre. */
export function proveedorDe(motor: string, modelo?: string | null, nombreMotor?: string): Proveedor {
  const conocido = POR_MOTOR[motor]
  if (conocido) return conocido
  if (motor === PROPIO) {
    const de = modelo?.split(' · ').at(-1)?.trim()
    return de && modelo?.includes(' · ') ? { id: `clave:${de.toLowerCase()}`, nombre: de, forma: 'clave' } : TUS_CLAVES
  }
  return { id: `agente:${motor}`, nombre: nombreMotor?.trim() || motor, forma: 'agente' }
}

const COLETILLA: Record<Forma, string> = { suscripcion: 'tu suscripción', cuenta: 'tu cuenta', clave: 'tu clave', agente: '' }
/** Para una fila o un botón: «Claude · tu suscripción», «OpenRouter · tu clave», «Tus claves». */
export function etiqueta(p: Proveedor): string {
  if (p === TUS_CLAVES || p.id === TUS_CLAVES.id || p.forma === 'agente') return p.nombre
  return `${p.nombre} · ${COLETILLA[p.forma]}`
}
/** Dentro de una frase: «con tu suscripción de Claude», «con tu clave de OpenRouter», «con tus claves». */
export function dicho(p: Proveedor): string {
  if (p.id === TUS_CLAVES.id) return 'tus claves'
  if (p.forma === 'agente') return p.nombre
  return `${COLETILLA[p.forma]} de ${p.nombre}`
}

const ORDEN_FORMA: Forma[] = ['suscripcion', 'cuenta', 'clave', 'agente']
export type Eleccion = Proveedor & { motor: string }
/**
 * Lo que se puede elegir: un proveedor por suscripción, cuenta o clave, cada uno con el motor que Esme lanza por él.
 * Los agentes con su propia configuración no se eligen (Esme es el harness; siguen valiendo para el relevo). Un
 * proveedor que llega por dos motores sale una vez, con el preferido. Suscripciones primero, luego cuentas y claves.
 * `conAgentes`: para enseñar con qué puede trabajar Esme (el relevo también usa los agentes), no para elegir.
 */
export function elegibles(motores: readonly { id: string; nombre?: string; instalado: boolean }[], { conAgentes = false } = {}): Eleccion[] {
  const peso = (id: string) => { const i = PREFERENCIA.indexOf(id); return i < 0 ? PREFERENCIA.length : i }
  const vistos = new Map<string, Eleccion>()
  for (const m of [...motores].filter((x) => x.instalado).sort((a, b) => peso(a.id) - peso(b.id))) {
    const p = proveedorDe(m.id, null, m.nombre)
    if ((p.forma === 'agente' && !conAgentes) || vistos.has(p.id)) continue
    vistos.set(p.id, { ...p, motor: m.id })
  }
  return [...vistos.values()].sort((a, b) => ORDEN_FORMA.indexOf(a.forma) - ORDEN_FORMA.indexOf(b.forma))
}

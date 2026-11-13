// Lo que la persona elige y ve: proveedores y suscripciones, nunca CLIs. operador (9-nov): «nosotros somos harness … al
// elegir no elegirán los cli ni nada, lo que elegirán son los proveedores o suscripciones». Esme es el harness: quien
// paga Claude ve «Claude · tu suscripción» y Esme lanza por debajo el binario oficial (claude); quien pega una clave de
// OpenRouter ve «OpenRouter · tu clave» y trabaja el motor propio. El id del motor sigue mandando por dentro (relevo,
// preferido, registro); esto solo traduce. Puro y sin dependencias de Node: lo usan main y el renderer.

import { FICHAS } from '../conexiones/fichas'

/** suscripción: un plan de pago (Claude Pro/Max, ChatGPT Plus…); cuenta: una cuenta con cupo gratis (Google);
 *  clave: la API de un proveedor con el motor propio; agente: un programa que trae su propia configuración. */
export type Forma = 'suscripcion' | 'cuenta' | 'clave' | 'agente'
export type Proveedor = { id: string; nombre: string; forma: Forma }

// Cada programa oficial, con el proveedor y la forma de pago que la persona reconoce. Sale de las fichas de conexión
// (conexiones/fichas.ts), que son la única lista: el programa oficial de Claude y su adaptador son el mismo proveedor, y
// Codex, venga del equipo o del catálogo, es tu suscripción de ChatGPT.
const POR_MOTOR: Readonly<Record<string, Proveedor>> = Object.fromEntries(FICHAS.flatMap((f) => f.puertas
  .filter((p) => p.via === 'programa' && p.estado === 'abierta')
  .flatMap((p) => (p.motores ?? []).map((m) => [m, { id: f.id, nombre: f.nombre, forma: p.forma }] as const))))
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

// Quién trabaja, en palabras de persona (13-nov): el proveedor que pagas y el modelo que hace el trabajo, «Claude · Opus»
// u «OpenRouter · DeepSeek V3». Los modelos llegan como cada programa los anuncia: legibles («Opus», «DeepSeek V3 ·
// OpenRouter»), crudos (`claude-opus-4-1-20250805`, `gpt-5-codex (medium)`) o como el de por defecto. Aquí se escriben
// como en la app de su proveedor: «Opus 4.1», «GPT-5 Codex», «Gemini 2.5 Pro».
const POR_DEFECTO = /^(default|por defecto|el de tu plan)$/i
const NUMERO = /^\d+(\.\d+)?$/
const FECHA = /([-_@](\d{8}|\d{4}-\d{2}-\d{2}|latest))+$/i
function legible(id: string): string {
  const out: string[] = []
  for (const k of id.split('/').pop()!.replace(/[:-]free$/i, '').replace(FECHA, '').split(/[-_]/).filter(Boolean)) {
    const prev = out[out.length - 1]
    if (NUMERO.test(k) && prev && NUMERO.test(prev.split(/[- ]/).pop()!)) { out[out.length - 1] = `${prev}.${k}`; continue }   // 4-1 → 4.1
    if (/^\d/.test(k) && prev && /^[A-Z]{2,3}$/.test(prev)) { out[out.length - 1] = `${prev}-${k}`; continue }                   // GPT-5, GLM-4.6
    // las siglas (gpt, glm) van en mayúsculas; las palabras cortas (pro, max), no
    out.push(/^(o\d|\d)/.test(k) ? k : /^[b-df-hj-np-tv-z]{2,3}$/i.test(k) ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))
  }
  return out.join(' ')
}
/** El nombre de un modelo como lo diría una persona, sin su proveedor delante si sigue un nombre («Claude Opus 4.1» es
 *  «Opus 4.1»; «Gemini 2.5 Pro» se queda entero). null: el modelo por defecto, que no tiene nombre propio. */
export function modeloDicho(modelo: string | null | undefined, proveedor?: string): string | null {
  let m = (modelo ?? '').trim()
  if (m.includes(' · ')) m = m.slice(0, m.lastIndexOf(' · '))   // el motor propio: «DeepSeek V3 · OpenRouter»
  m = m.replace(/\s*\([^()]*\)\s*$/, '').trim()                  // «(gratis)», «(medium)», «(recommended)»
  if (!m || POR_DEFECTO.test(m)) return null
  if (!/\s/.test(m)) m = legible(m)
  const pre = proveedor ? `${proveedor.toLowerCase()} ` : null
  return pre && m.toLowerCase().startsWith(pre) && /^[a-z]/i.test(m.slice(pre.length)) ? m.slice(pre.length) : m
}

export type Quien = { proveedor: Proveedor; modelo: string | null; nombre: string; corto: string }
/** Quién hará el trabajo: «Claude · Opus» para una fila o una celda, y `corto` («Opus», o «Claude» sin modelo) para una
 *  frase. Nunca el programa que lo mueve ni el id crudo. Sin modelo propio, la etiqueta («Claude · tu suscripción»). */
export function quienDicho(motor: string, modelo?: string | null, nombreMotor?: string): Quien {
  const p = proveedorDe(motor, modelo, nombreMotor)
  const de = p.id === TUS_CLAVES.id ? 'Esme' : p.nombre
  const m = modeloDicho(modelo, de)
  const nombre = !m ? etiqueta(p) : m.toLowerCase().startsWith(`${de.toLowerCase()} `) ? m : `${de} · ${m}`
  return { proveedor: p, modelo: m, nombre, corto: m ?? de }
}

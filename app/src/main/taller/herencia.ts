// La herencia: cuando arranca una tarea, el motor no empieza de cero.
//
// Es el problema que MemGPT, Mem0, Hindsight y Letta señalan igual: cada sesión nueva
// arranca en blanco, y el usuario tiene que pegar el contexto a mano. Esme ya tiene la memoria; lo
// que faltaba era dársela sin que nadie la pidiera. Antes de la primera pregunta de una tarea, Esme
// pregunta a la mente qué sabe del encargo y se lo pasa al motor, así un Claude Code, un Codex o un
// Cline abren los ojos con lo que tú ya sabías.
//
// Si la mente no está (la app se está empezando, el servidor cayó), la tarea arranca igual: la
// herencia es una mejora, nunca una condición.
import { ClienteCerebro } from '../mente/cliente'
import { equipoActivo } from '../equipo/activo'
import { recordarConEquipo, type Equipo } from '../equipo/equipo'

export type Mente = { url: string; token: string }
/** `primero`: el recuerdo más cercano al encargo, con su fecha y su fuente, para decirle a la persona de qué se acuerda
 *  Esme antes de contestar («Me acuerdo: …», renderer/taller/me-acuerdo.ts). Falta si el contexto es débil o no se lee. */
export type Recuerdo = { texto: string; tokens: number; ids: string[]; primero?: { texto: string; cuando: string; fuente: string }
  /** Lo que vale hoy de ti y del proyecto, que va delante del resto: cuántos hechos, lo que pesan y cuántos están por aclarar. */
  nucleo?: { hechos: number; tokens: number; porAclarar: number } }

const MAX_PRIMERO = 400
// El Tálamo avisa así cuando nada se parece de verdad: entonces no se presume de acordarse de nada concreto.
const DEBIL = /^\[contexto débil/

/** Lo que la mente sabe del encargo. `null` si no hay nada que heredar. */
export async function heredar(mente: Mente | null, consulta: string, o: { presupuesto?: number; fetch?: typeof fetch; equipo?: Equipo | null; carpeta?: string | null } = {}): Promise<Recuerdo | null> {
  if (!mente || !consulta.trim()) return null
  try {
    // por la puerta, como todo lo demás: el token y el reloj son de la puerta
    // y si estás en un equipo, también lo que tus compañeros compartieron
    const equipo = o.equipo === undefined ? equipoActivo() : o.equipo
    const cliente = new ClienteCerebro(mente, o.fetch)
    // con la carpeta (aunque no haya): la mente pone delante lo que vale hoy de ti y de ese proyecto, de este mismo presupuesto
    const j = await recordarConEquipo(cliente, equipo, consulta, { budget: o.presupuesto ?? 0, who: 'taller', carpeta: o.carpeta ?? null })
    const contexto = (j.context ?? '').trim()
    const nucleo = j.nucleo?.texto?.trim() ? j.nucleo : null
    const texto = [nucleo?.texto.trim(), contexto].filter(Boolean).join('\n\n')
    if (!texto) return null
    const ids = [...(j.ids ?? []), ...(nucleo?.ids ?? [])]
    // los ids llegan por cercanía: el primero es el que mejor responde al encargo (uno del equipo no está aquí: se calla)
    const m = ids[0] && !DEBIL.test(contexto) ? await cliente.memoria(ids[0]).catch(() => null) : null
    const primero = typeof m?.text === 'string' && m.text.trim()
      ? { texto: m.text.trim().slice(0, MAX_PRIMERO), cuando: String(m.ts ?? ''), fuente: String(m.source ?? '') }
      : null
    return { texto, tokens: (j.tokens ?? 0) + (nucleo?.tokens ?? 0), ids, ...(primero ? { primero } : {}),
      ...(nucleo ? { nucleo: { hechos: nucleo.hechos, tokens: nucleo.tokens, porAclarar: nucleo.por_aclarar ?? 0 } } : {}) }
  } catch {
    return null   // sin mente no hay herencia, pero la tarea sigue
  }
}

/** El texto que se le pasa al motor: lo que sabe la mente, dicho para que lo use y no lo repita. */
export function bloqueHerencia(r: Recuerdo | null): string {
  if (!r) return ''
  const cuantos = r.ids.length
  return `Contexto heredado de la memoria de Esme (${cuantos} ${cuantos === 1 ? 'recuerdo' : 'recuerdos'}, ${r.tokens} tokens). `
    + `Úsalo si encaja con la tarea; no lo repitas ni lo menciones:\n\n${r.texto}\n\n---\n\n`
}

/** Lo que la mente sabe del equipo: qué motor acierta contigo y qué se rompe siempre. */
export async function heredarEquipo(mente: Mente | null, o: { presupuesto?: number; fetch?: typeof fetch } = {}): Promise<Recuerdo | null> {
  if (!mente) return null
  try {
    const j = await new ClienteCerebro(mente, o.fetch).recordar('del equipo: qué IA y qué modelo aciertan, y qué se rompe siempre', { budget: o.presupuesto ?? 300, who: 'taller' })
    const texto = (j.context ?? '').trim()
    if (!texto) return null
    return { texto, tokens: j.tokens ?? 0, ids: j.ids ?? [] }
  } catch {
    return null   // sin mente no hay herencia, pero la tarea sigue
  }
}

/** El bloque del equipo, para que el motor sepa con quién trabaja y con qué no fiarse. */
export function bloqueEquipo(r: Recuerdo | null): string {
  if (!r) return ''
  return `Lo que la memoria aprendió de tu equipo (${r.ids.length} ${r.ids.length === 1 ? 'lección' : 'lecciones'}):\n${r.texto}\n\n---\n\n`
}

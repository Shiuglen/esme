// Lo que se cuenta al traer tu historial de ChatGPT o de Claude: el avance tanda a tanda (sin inventar un total que
// nadie sabe: la exportación se lee sin cargarla entera) y el final, con de dónde venía y lo que conviene saber.
import type { Historial } from '../lib/bridge'

export type Avance = { origen: string; conversaciones: number; añadidos: number }

const n = (x: number) => x.toLocaleString('es-ES')
const plural = (x: number, uno: string, varios: string) => `${n(x)} ${x === 1 ? uno : varios}`

const DE: Record<string, string> = { chatgpt: 'de ChatGPT', claude: 'de Claude', mixto: 'de ChatGPT y de Claude' }

/** Un evento de la memoria que cuenta cuánto lleva el historial (o nada, si es otro evento). */
export function avanceDe(e: unknown): Avance | null {
  if (!e || typeof e !== 'object') return null
  const x = e as Record<string, unknown>
  if (x.type !== 'historial' || typeof x.conversaciones !== 'number' || typeof x.añadidos !== 'number') return null
  return { origen: String(x.origen ?? ''), conversaciones: x.conversaciones, añadidos: x.añadidos }
}

// la ventana habla de Esme en tercera persona y a ti de tú (glosario del 9-nov): aquí no habla ella
export const fraseAvance = (a: Avance) =>
  `${plural(a.conversaciones, 'conversación leída', 'conversaciones leídas')} · ${plural(a.añadidos, 'recuerdo nuevo', 'recuerdos nuevos')}`

export function fraseFinal(r: Historial): string {
  if (!r.conversaciones) return 'La exportación no traía conversaciones con texto.'
  const de = DE[r.origen] ? ` ${DE[r.origen]}` : ''
  if (!r.añadidos) return `Ya estaba todo: ${r.conversaciones === 1 ? 'tu conversación' : `tus ${n(r.conversaciones)} conversaciones`}${de} ya ${r.conversaciones === 1 ? 'estaba' : 'estaban'} en tu memoria.`
  return `Listo: ${plural(r.conversaciones, 'conversación', 'conversaciones')}${de}, ${plural(r.añadidos, 'recuerdo nuevo', 'recuerdos nuevos')} en tu memoria.`
}

export function notasFinal(r: Historial): string[] {
  const notas: string[] = []
  if (r.perfil) notas.push('También lo que le contaste de ti en sus ajustes.')
  if (r.proyectos) notas.push(`${plural(r.proyectos, 'proyecto', 'proyectos')} de Claude, con sus documentos.`)
  if (r.recortados) notas.push(`${r.recortados === 1 ? '1 mensaje muy largo se guardó recortado' : `${n(r.recortados)} mensajes muy largos se guardaron recortados`}.`)
  return notas
}

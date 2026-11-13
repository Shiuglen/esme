// Qué ofrece «Usar mi cuenta de Claude» según el estado de Claude Code en este equipo. Puro, para probarlo sin pintar.
import type { EstadoClaude } from '../lib/bridge'

export type PasoClaude = 'listo' | 'instalando' | 'entrando' | 'hecho'

/** 'instalar' (instala y entra), 'entrar' (está, pero sin sesión) o null (nada que ofrecer, o aún no se sabe).
 *  Con `soloSiFaltaEntrar` (ya hay otro motor), solo avisa de un Claude Code instalado y sin sesión. */
export function pasoClaude(estado: EstadoClaude | null, soloSiFaltaEntrar: boolean): 'instalar' | 'entrar' | null {
  if (!estado) return null
  if (!estado.instalado) return soloSiFaltaEntrar ? null : 'instalar'
  return estado.dentro === false ? 'entrar' : null
}

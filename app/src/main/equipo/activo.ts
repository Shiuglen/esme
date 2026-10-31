// El equipo en uso, para quien pregunta a la mente (el chat, la herencia del Taller) sin saber nada de llaveros:
// el proceso principal fija de dónde sale y los demás sólo lo piden.
import type { Equipo } from './equipo'

let proveedor: () => Equipo | null = () => null
export const fijarEquipo = (fn: () => Equipo | null) => { proveedor = fn }
export const equipoActivo = (): Equipo | null => { try { return proveedor() } catch { return null } }

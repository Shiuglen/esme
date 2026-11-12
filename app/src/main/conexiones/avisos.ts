// El aviso de que un programa acaba de decir algo de tu plan. Quien lanza el programa (claude-cli.ts) avisa; quien
// guarda las lecturas (ipc-conexiones.ts) escucha. Sin oyentes no pasa nada: las pruebas de los motores no cambian.
import type { Lectura } from './ventanas'

type Oyente = (proveedor: string, lectura: Lectura) => void
const oyentes = new Set<Oyente>()

export const alVerLimite = (fn: Oyente): (() => void) => { oyentes.add(fn); return () => { oyentes.delete(fn) } }
export function avisarLimite(proveedor: string, lectura: Lectura): void {
  for (const fn of oyentes) { try { fn(proveedor, lectura) } catch { /* guardar una lectura nunca tumba una tarea */ } }
}

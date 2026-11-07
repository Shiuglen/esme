// Cuándo se guarda una conversación: cuando cambian sus turnos, nunca a medias. Abrirla no es un cambio: si se
// guardara al abrirla, cogería la fecha de ahora y el motor y el modelo elegidos en ese momento, y subiría en la lista.
import type { TurnoHilo } from '../lib/bridge'

/** `enDisco` son los turnos tal como se leyeron o se guardaron por última vez (null si la conversación es nueva). */
export function hayQueGuardar(ocupado: boolean, turnos: TurnoHilo[], enDisco: TurnoHilo[] | null): boolean {
  return !ocupado && turnos.length > 0 && turnos !== enDisco
}

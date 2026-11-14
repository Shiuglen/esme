// ¿Estás usando el ordenador? De noche Esme solo trabaja si no, y para en cuanto vuelves.
//
// Lo dice el sistema (cuántos segundos llevas sin tocar teclado ni ratón, y si la pantalla está bloqueada). En algunos
// escritorios (Wayland) el sistema no lo sabe y dice siempre 0: si en todo el rato nunca ha pasado de dos minutos, no se
// le hace caso y se mira otra cosa que sí se sabe: cuánto hace que no miras a Esme.
export type Señales = {
  /** Segundos sin tocar el ordenador, según el sistema (null si no lo dice). */
  quietoS: number | null
  bloqueada: boolean
  /** Desde cuándo ninguna ventana de Esme tiene el foco (null: la estás mirando). */
  sinMirarDesde: number | null
  ahora: number
}

const FIABLE_S = 120

export function vigia() {
  let maxVisto = 0
  const segundos = (s: Señales): number => {
    if (s.bloqueada) return Number.POSITIVE_INFINITY
    if (s.quietoS !== null && s.quietoS > maxVisto) maxVisto = s.quietoS
    if (maxVisto >= FIABLE_S && s.quietoS !== null) return s.quietoS
    return s.sinMirarDesde === null ? 0 : (s.ahora - s.sinMirarDesde) / 1000
  }
  return {
    /** Lleva al menos `umbralS` segundos sin usarlo. */
    quieto: (s: Señales, umbralS: number): boolean => segundos(s) >= umbralS,
    /** Está delante ahora (lo que hay que decirle, se le dice ya). */
    presente: (s: Señales): boolean => segundos(s) < FIABLE_S,
  }
}

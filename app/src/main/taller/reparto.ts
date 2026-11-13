// El reparto: adónde va el trabajo cuando nadie elige. Lo que ya está pagado y tiene sitio va primero.
//
// Una suscripción (Claude Pro o Max, ChatGPT Plus…) ya está pagada: mientras a su plan le quede sitio, trabajar con ella
// no cuesta nada más. Cuando se acaba, o cuando Claude empieza a gastar el uso extra (que se cobra aparte), lo barato es
// otra de tus suscripciones que aún tenga sitio, antes que pagar aparte o con una clave. Lo dice lo mismo que ves en «Tus
// conexiones»: lo que el programa oficial de cada proveedor contó de tu plan (conexiones/ventanas.ts).
//
// El uso extra no necesita regla propia: solo se gasta con la ventana al 100 %, y ahí ya no cabe un turno.
import type { Lectura } from '../conexiones/ventanas'
import { proveedorDe } from '../motores/proveedor-persona'
import { aprieto } from './relevo-ventana'
import { SUSCRIPCION } from './suscripcion'

/** Lo último que el programa de un motor dijo de su plan (undefined: nada). */
export type PlanDe = (motor: string) => Lectura | undefined

/** ¿Le cabe un turno al plan ahora? true: sí; false: agotado, sin sitio o pagando aparte; null: no hay con qué saberlo. */
export function sitio(lectura: Lectura | undefined, ahora: number): boolean | null {
  if (!lectura?.ventanas.length) return null
  return !aprieto(lectura, undefined, ahora)
}

/** Un plan ya pagado: tu suscripción de Claude siempre; otro programa con suscripción o cuenta, cuando su programa ha
 *  dicho de su plan (Codex solo lo cuenta con tu cuenta de ChatGPT, no con una clave). Tus claves y los agentes con su
 *  propia configuración, nunca: esos cobran por uso. */
export function esPlanPagado(motor: string, lectura: Lectura | undefined): boolean {
  if (SUSCRIPCION.has(motor)) return true
  const forma = proveedorDe(motor).forma
  return (forma === 'suscripcion' || forma === 'cuenta') && !!lectura?.ventanas.length
}

/** Los motores en el orden en que se les pasa el trabajo: los planes ya pagados con sitio, después el resto como venía
 *  (el historial), y al final los que se sabe que no tienen sitio. */
export function ordenarPorPlan(ids: readonly string[], plan: PlanDe, ahora: number): string[] {
  const rango = (id: string) => {
    const l = plan(id), s = sitio(l, ahora)
    return s === false ? 2 : s && esPlanPagado(id, l) ? 0 : 1
  }
  return [...ids].sort((a, b) => rango(a) - rango(b))   // estable: entre iguales, el orden que traía
}

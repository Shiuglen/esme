// La línea de la muesca (13-nov): lo que pasa sin ti, en una frase. Antes contaba lo de la ventana separado por «·»
// («3 te necesita · 2 trabajando · 2 para revisar») y Esme decía al lado «5 tareas no siguen sin ti» aunque casi todas
// solo esperaran tu revisión. Ahora la cuenta sale del fondo (main/fondo/servicio.ts → EstadoFondo), que es quien sabe la
// verdad, y cada cosa se dice una vez: Esme cuenta lo que espera tu decisión (lo que te necesita, según el fondo, y lo que
// hay por revisar) y la línea, lo que sigue sin ti: lo que trabaja y si sigue aunque cierres la ventana (lo que elegiste
// en Ajustes), y lo programado con su hora. En el navegador no hay fondo: se cuenta lo de la ventana y no se promete nada
// sobre cerrar. Puro.
import type { EstadoFondo } from '../../main/fondo/servicio'

/** Lo del fondo que cambia la muesca: lo demás (avisos, el arranque, si está despierto) no la repinta. */
export type FondoMuesca = { teNecesitan: number; trabajando: number; programados: number; proxima: number | null; sigueSinVentana: boolean }

export const fondoDeLaMuesca = (e: { preferencias: Pick<EstadoFondo['preferencias'], 'alCerrar'>; pendiente: EstadoFondo['pendiente'] }): FondoMuesca => ({
  teNecesitan: e.pendiente.teNecesitan, trabajando: e.pendiente.trabajando, programados: e.pendiente.programados, proxima: e.pendiente.proxima,
  sigueSinVentana: e.preferencias.alCerrar !== 'nunca',
})
export const mismoFondo = (a: FondoMuesca | null, b: FondoMuesca | null): boolean =>
  a === b || (!!a && !!b && a.teNecesitan === b.teNecesitan && a.trabajando === b.trabajando && a.programados === b.programados
    && a.proxima === b.proxima && a.sigueSinVentana === b.sigueSinVentana)

/** Lo que espera tu decisión, para la frase de Esme: lo que te necesita (el fondo lo cuenta si lo hay) y lo por revisar. */
export const porDecidir = (f: FondoMuesca | null, local: { teNecesita: number; paraRevisar: number }): number =>
  (f ? f.teNecesitan : local.teNecesita) + local.paraRevisar

const DIA = 86_400_000
const medianoche = (ts: number) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }
const hora = (ts: number) => { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
/** «a las 9:00», «mañana a las 9:00», «el 20 a las 9:00». */
function cuando(ts: number, ahora: number): string {
  const dias = Math.round((medianoche(ts) - medianoche(ahora)) / DIA)
  return dias <= 0 ? `a las ${hora(ts)}` : dias === 1 ? `mañana a las ${hora(ts)}` : `el ${new Date(ts).getDate()} a las ${hora(ts)}`
}
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** La línea: «2 siguen aunque cierres y 2 programadas». Vacía si no hay nada que siga sin ti. `enMarcha`: la palabra de la
 *  plantilla, si la cambia (manda sobre la de casa). */
export function lineaDeLaMuesca(f: FondoMuesca | null, local: { trabajando: number }, o: { ahora: number; enMarcha?: string }): string {
  const n = f ? f.trabajando : local.trabajando
  const trabajan = !n ? null
    : o.enMarcha ? `${n} ${minuscula(o.enMarcha)}`
    : !f ? `${n} trabajando`
    : f.sigueSinVentana ? `${n} ${n === 1 ? 'sigue' : 'siguen'} aunque cierres`
    : `${n} ${n === 1 ? 'se para' : 'se paran'} si cierras`
  const p = f?.programados ?? 0
  // la hora de la próxima, cuando es lo único que contar: si no, la línea no cabe junto a lo que dice Esme
  const c = p && !trabajan && f!.proxima !== null ? cuando(f!.proxima, o.ahora) : null
  const programadas = !p ? null : p === 1 ? `1 programada${c ? ` para ${c.replace(/^a /, '')}` : ''}` : `${p} programadas${c ? `, la próxima ${c}` : ''}`
  return [trabajan, programadas].filter(Boolean).join(' y ')
}

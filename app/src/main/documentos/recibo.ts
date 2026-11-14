// El recibo de una entrega de documentos. «Verificado» solo si se comprobó algo, todo lo comprobado pasó y no quedó nada
// pedido sin comprobar: una hoja con un total hecho con VLOOKUP (que Esme aún no recalcula) no sale verificada aunque lo
// demás cuadre; sale «sin comprobar» y la frase dice cuánto se comprobó y qué no. Puro.
import type { ReciboDocumento } from './tipos'

const MAX_LINEAS = 40
const tope = (xs: string[]) => xs.length > MAX_LINEAS ? [...xs.slice(0, MAX_LINEAS), `… y ${xs.length - MAX_LINEAS} más`] : xs

export function cerrarRecibo(p: { que: string; comprobado: string[]; fallos: string[]; sinComprobar: string[]; libreoffice?: ReciboDocumento['libreoffice'] }): ReciboDocumento {
  const { que, comprobado, fallos, sinComprobar } = p
  const estado = fallos.length ? 'falla' : sinComprobar.length || !comprobado.length ? 'sin-pruebas' : 'verificado'
  const frase = estado === 'falla'
    ? `${que}: ${fallos.length === 1 ? 'un fallo' : `${fallos.length} fallos`}. ${fallos[0]}${fallos.length > 1 ? ` (y ${fallos.length - 1} más)` : ''}.`
    : estado === 'verificado'
      ? `${que}, comprobado: ${comprobado.join('; ')}.`
      : !comprobado.length
        ? `${que}: no había nada que Esme pudiera comprobar${sinComprobar.length ? ` (${sinComprobar[0]})` : ''}.`
        : `${que}: ${comprobado.join('; ')}; sin comprobar: ${sinComprobar.slice(0, 3).join('; ')}${sinComprobar.length > 3 ? ` y ${sinComprobar.length - 3} más` : ''}.`
  return { estado, frase, comprobado: tope(comprobado), fallos: tope(fallos), sinComprobar: tope(sinComprobar), libreoffice: p.libreoffice ?? 'no-hacia-falta' }
}

/** «3 fórmulas», «1 fórmula». */
export const cuenta = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** El recibo con lo que comprobó alguien más (LibreOffice) sumado. */
export function ampliarRecibo(r: ReciboDocumento, que: string, extra: { comprobado?: string[]; fallos?: string[]; sinComprobar?: string[]; libreoffice: ReciboDocumento['libreoffice'] }): ReciboDocumento {
  return cerrarRecibo({ que, comprobado: [...r.comprobado, ...extra.comprobado ?? []], fallos: [...r.fallos, ...extra.fallos ?? []], sinComprobar: [...r.sinComprobar, ...extra.sinComprobar ?? []], libreoffice: extra.libreoffice })
}

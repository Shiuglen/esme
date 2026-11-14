// El recibo de una revisión: qué se probó, con qué orden y cómo acabó en cada lado; cuántos hallazgos sobrevivieron y
// cuántos se tiraron por apuntar fuera del diff; quién revisó, de qué laboratorio, y lo que costó. «verificado» solo
// cuando las pruebas corrieron en la base y en la cabeza, al menos un revisor respondió y todo hallazgo superviviente
// apunta a una línea real. Puro.
import type { Clasificacion } from './fallos'
import type { Descartado, HallazgoValido } from './hallazgos'
import type { EstadoReciboRevision, LadoPrueba, ReciboRevision, Revisor } from './tipos'

export type DatosRecibo = {
  base: LadoPrueba | null
  cabeza: LadoPrueba | null
  clasificacion: Clasificacion
  notaPrueba?: string
  prestadas?: string[]
  validos: HallazgoValido[]
  descartados: Descartado[]
  /** ruta → líneas válidas de la cabeza: se vuelve a mirar aquí que ningún superviviente se escape */
  indice: Map<string, Set<number>>
  revisores: Revisor[]
  autor: string | null
  independiente: boolean | null
  fichas: { entrada: number; salida: number }
  coste: number | null
  ms: number
  diff: ReciboRevision['diff']
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

export function estadoDelRecibo(d: Pick<DatosRecibo, 'base' | 'cabeza' | 'revisores' | 'validos' | 'indice'>): EstadoReciboRevision {
  if (!d.revisores.some((r) => r.ok)) return 'falla'
  if (!d.validos.every((h) => d.indice.get(h.fichero)?.has(h.linea))) return 'falla'
  return d.base?.ok != null && d.cabeza?.ok != null ? 'verificado' : 'sin-pruebas'
}

function frasePrueba(c: Clasificacion, d: DatosRecibo): string {
  if (!d.base && !d.cabeza) return d.notaPrueba ?? 'Sin pruebas: no se corrieron.'
  switch (c.veredicto) {
    case 'limpia': return `Las pruebas pasan en la base y en la cabeza (${d.cabeza!.orden}).`
    case 'rompe': return `Rompe ${plural(c.rompe.length, 'prueba', 'pruebas')} que pasaba${c.rompe.length === 1 ? '' : 'n'} en la base: ${c.rompe.slice(0, 3).join(', ')}${c.rompe.length > 3 ? '…' : ''}.`
    case 'arregla': return `Arregla ${plural(c.arregla.length, 'prueba', 'pruebas')} que fallaba${c.arregla.length === 1 ? '' : 'n'} en la base, y no rompe ninguna.`
    case 'ya-rota': return `Las pruebas ya fallaban en la base; la PR no rompe ninguna más${c.arregla.length ? ` y arregla ${c.arregla.length}` : ''}.`
    default: return `No se pudo saber qué rompe: la comprobación no corrió en ${d.base?.ok == null && d.cabeza?.ok == null ? 'ningún lado' : d.base?.ok == null ? 'la base' : 'la cabeza'}${d.notaPrueba ? ` (${d.notaPrueba})` : ''}.`
  }
}

export function reciboDeRevision(d: DatosRecibo): ReciboRevision {
  const estado = estadoDelRecibo(d)
  const porMotivo = { 'fichero-fuera': 0, 'linea-fuera': 0 }
  for (const x of d.descartados) porMotivo[x.motivo]++
  const quienes = d.revisores.filter((r) => r.ok).map((r) => r.nombre).join(' y ')
  const independencia = d.independiente === true ? ', de otro laboratorio que quien la escribió'
    : d.independiente === false ? ', del mismo laboratorio que la escribió (no había otro con sitio)' : ''
  const frase = [
    frasePrueba(d.clasificacion, d),
    `${plural(d.validos.length, 'hallazgo', 'hallazgos')} en líneas del cambio${d.descartados.length ? `; ${plural(d.descartados.length, 'descartado', 'descartados')} por apuntar fuera del diff` : ''}.`,
    quienes ? `Revisó ${quienes}${independencia}.` : 'Ninguna IA pudo revisar.',
  ].join(' ')
  return {
    estado, frase,
    pruebas: { base: d.base, cabeza: d.cabeza, clasificacion: d.clasificacion, ...(d.notaPrueba ? { nota: d.notaPrueba } : {}), ...(d.prestadas?.length ? { prestadas: d.prestadas } : {}) },
    hallazgos: { validos: d.validos.length, descartados: d.descartados.length, porMotivo, contradicen: d.validos.filter((h) => h.contradiceLaPrueba).length, confirmados: d.validos.filter((h) => h.confirmadoPorLaPrueba).length },
    revisores: d.revisores, autor: d.autor, independiente: d.independiente, fichas: d.fichas, coste: d.coste, ms: d.ms, diff: d.diff,
  }
}

// El rastro comprobable del escritorio: cada acción guarda la huella (sha256) de la captura de antes y de después, la
// acción en coordenadas de la pantalla y lo que tardó, encadenada a la anterior (quitar o retocar un paso rompe la
// cadena). Un clic, una tecla o un texto que dejan la misma huella son «no pasó nada», y se cuentan: la IA no puede
// decir que hizo algo que no movió ni un píxel. Los objetivos los juzga una IA con visión de OTRA empresa sobre la
// captura final (o el texto leído con tesseract), y el recibo dice quién. Sin objetivo comprobado no hay «verificado».
import { createHash } from 'node:crypto'
import type { AccionEscritorio, ObjetivoComprobado, OpEscritorio, PasoEscritorio, ReciboEscritorio, Veredicto } from './tipos'

export const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex')
const CERO = '0'.repeat(64)
/** Las acciones que tienen que cambiar algo; mover (el puntero no sale en la captura), esperar y capturar, no. */
export const DEBE_CAMBIAR: ReadonlySet<OpEscritorio> = new Set(['clic', 'arrastrar', 'escribir', 'tecla', 'desplazar', 'abrir'])

/** La huella de un paso: todo lo que dice, más la huella del anterior. */
export function huellaDe(p: Omit<PasoEscritorio, 'huella'>): string {
  return sha256(JSON.stringify([p.n, p.ts, p.op, p.linea, p.accion ?? null, p.antes, p.despues, p.cambio, p.ok, p.ms, p.nota ?? null, p.previa]))
}

/** ¿Está entera la cadena? Si no, el primer paso que no casa. */
export function verificarCadena(pasos: readonly PasoEscritorio[]): { ok: boolean; roto?: number } {
  let previa = CERO
  for (const [i, p] of pasos.entries()) {
    if (p.n !== i + 1 || p.previa !== previa) return { ok: false, roto: p.n }
    const { huella, ...resto } = p
    if (huellaDe(resto) !== huella) return { ok: false, roto: p.n }
    previa = huella
  }
  return { ok: true }
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
/** El juicio por texto (tesseract): se cumple si lo buscado aparece en lo leído. Si no se leyó nada, no se sabe. */
export function veredictoPorTexto(buscado: string, leido: string): { veredicto: Veredicto; porque: string } {
  if (!norm(leido)) return { veredicto: 'no-se-sabe', porque: 'no se leyó ningún texto en la captura' }
  const esta = norm(leido).includes(norm(buscado))
  return { veredicto: esta ? 'se-cumple' : 'no', porque: esta ? `se lee «${buscado}» en la pantalla` : `no se lee «${buscado}» en la pantalla` }
}

export class RastroEscritorio {
  readonly pasos: PasoEscritorio[] = []
  readonly objetivos: ObjetivoComprobado[] = []
  constructor(private readonly reloj: () => number = Date.now) {}

  /** Apunta un paso y lo encadena. `cambio` sale de comparar las huellas: no lo dice nadie. */
  anotar(p: { op: OpEscritorio | 'comprobar'; linea: string; accion?: AccionEscritorio; antes: string | null; despues: string | null; ok: boolean; ms: number; nota?: string }): PasoEscritorio {
    const previa = this.pasos.at(-1)?.huella ?? CERO
    const cambio = p.antes !== null && p.despues !== null && p.antes !== p.despues
    const sinHuella: Omit<PasoEscritorio, 'huella'> = { n: this.pasos.length + 1, ts: this.reloj(), op: p.op, linea: p.linea,
      ...(p.accion ? { accion: p.accion } : {}), antes: p.antes, despues: p.despues, cambio, ok: p.ok, ms: Math.round(p.ms), ...(p.nota ? { nota: p.nota } : {}), previa }
    const paso = { ...sinHuella, huella: huellaDe(sinHuella) }
    this.pasos.push(paso)
    return paso
  }

  /** Apunta la comprobación de un objetivo (también como paso del rastro, sobre la captura que se juzgó). */
  comprobado(o: { objetivo: string; veredicto: Veredicto; porque: string; juez: string; captura: string | null }): ObjetivoComprobado {
    const paso = this.anotar({ op: 'comprobar', linea: `comprobar «${o.objetivo.slice(0, 80)}»: ${o.veredicto} (${o.juez})`, antes: o.captura, despues: o.captura, ok: o.veredicto === 'se-cumple', ms: 0 })
    const r: ObjetivoComprobado = { objetivo: o.objetivo, veredicto: o.veredicto, porque: o.porque, juez: o.juez, paso: paso.n, captura: o.captura }
    this.objetivos.push(r)
    return r
  }

  /** El recibo: cuenta lo que pasó, y cada objetivo vale por su ÚLTIMA comprobación. */
  recibo(): ReciboEscritorio {
    const acciones = this.pasos.filter((p) => p.op !== 'comprobar')
    const hechas = acciones.filter((p) => p.ok)
    const cambiaron = hechas.filter((p) => p.cambio).length
    const sinEfecto = hechas.filter((p) => DEBE_CAMBIAR.has(p.op as OpEscritorio) && p.antes !== null && p.antes === p.despues).length
    const ultimo = new Map<string, ObjetivoComprobado>()
    for (const r of this.objetivos) { const k = norm(r.objetivo); ultimo.delete(k); ultimo.set(k, r) }
    const lista = [...ultimo.values()]
    const cumplidos = lista.filter((r) => r.veredicto === 'se-cumple').length
    const cadena = verificarCadena(this.pasos)
    const estado: ReciboEscritorio['estado'] = !cadena.ok ? 'falla'
      : !lista.length ? 'sin-pruebas'
      : lista.some((r) => r.veredicto === 'no') ? 'falla'
      : cumplidos === lista.length ? 'verificado' : 'sin-pruebas'
    const jueces = [...new Set(lista.map((r) => r.juez))].join(', ')
    const frase = !cadena.ok
      ? `El rastro está roto en el paso ${cadena.roto}: no se puede dar por bueno.`
      : `${acciones.length} ${acciones.length === 1 ? 'acción' : 'acciones'} en el escritorio aislado, ${cambiaron} cambiaron la pantalla`
        + (sinEfecto ? ` y ${sinEfecto} no hicieron nada` : '') + '; '
        + (lista.length ? `objetivos: ${cumplidos} de ${lista.length} se cumplen (lo juzgó ${jueces}).` : 'ningún objetivo comprobado (sin pruebas).')
    return { estado, frase, acciones: acciones.length, cambiaron, sinEfecto, objetivos: { cumplidos, total: lista.length, lista },
      cadena: { ok: cadena.ok, huella: this.pasos.at(-1)?.huella ?? CERO } }
  }
}

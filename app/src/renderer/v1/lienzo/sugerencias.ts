// Esme sugiere conexiones entre notas parecidas y la persona decide (aceptar = la intención «conectar»; rechazar = no
// volver a proponerla). El parecido de hoy es léxico y local (palabras con sustancia en común, sin acentos ni palabras
// vacías): no gasta nada y se explica solo. La Lente de la mente lo podrá sustituir por significado sin tocar quien llama.
import { contenidoDe, parDe, type Lienzo, type Pieza } from './modelo'

const VACIAS = new Set(('el la los las un una unos unas de del al a en y o u que por para con sin sobre entre es son se su sus lo le les ' +
  'mi tu este esta estos estas ese esa eso the and for with from that this are was not you your our').split(' '))
const palabras = (t: string): string[] => [...new Set(t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !VACIAS.has(w)))]

/** De 0 a 1: las palabras que comparten entre todas las que tienen (Jaccard). */
export function parecido(a: string, b: string): number {
  const A = palabras(a), B = new Set(palabras(b))
  const comunes = A.filter((w) => B.has(w)).length, union = new Set([...A, ...B]).size
  return union ? comunes / union : 0
}

export type Sugerencia = { desde: string; hasta: string; puntuacion: number; motivo: string }
const conTexto = (p: Pieza) => p.tipo === 'nota' || p.tipo === 'documento' || p.tipo === 'tarea'
const yLista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).map((x) => `«${x}»`).join(', ')} y «${xs[xs.length - 1]}»` : `«${xs[0]}»`)

export function sugerencias(l: Lienzo, { tope = 3, umbral = 0.3 } = {}): Sugerencia[] {
  const unidas = new Set([...l.conexiones.map((c) => parDe(c.desde, c.hasta)), ...l.rechazadas])
  const ps = l.piezas.filter(conTexto).map((p) => ({ p, texto: contenidoDe(l, p) })).filter((x) => x.texto.trim())
  const out: Sugerencia[] = []
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j]
    if (unidas.has(parDe(a.p.id, b.p.id))) continue
    const puntuacion = parecido(a.texto, b.texto)
    if (puntuacion < umbral) continue
    const B = new Set(palabras(b.texto))
    out.push({ desde: a.p.id, hasta: b.p.id, puntuacion, motivo: `Las dos hablan de ${yLista(palabras(a.texto).filter((w) => B.has(w)).slice(0, 3))}` })
  }
  return out.sort((x, y) => y.puntuacion - x.puntuacion).slice(0, tope)
}

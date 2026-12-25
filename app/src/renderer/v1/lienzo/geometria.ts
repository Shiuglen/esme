// Por dónde va una conexión: sale por el lado de la pieza que mira a la otra (o por el que guardó el canvas) y llega en
// curva, perpendicular a los dos lados. Puro: lo usan el render 2D de hoy y lo usará cualquier otro.
import type { Caja, Punto } from './camara'
import type { Lado } from './modelo'

const centro = (c: Caja): Punto => ({ x: c.x + c.ancho / 2, y: c.y + c.alto / 2 })
export function ladoHacia(a: Caja, b: Caja): Lado {
  const ca = centro(a), cb = centro(b), dx = cb.x - ca.x, dy = cb.y - ca.y
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top'
}
export function anclaje(c: Caja, lado: Lado): Punto {
  const m = centro(c)
  return lado === 'right' ? { x: c.x + c.ancho, y: m.y } : lado === 'left' ? { x: c.x, y: m.y } : lado === 'top' ? { x: m.x, y: c.y } : { x: m.x, y: c.y + c.alto }
}
const NORMAL: Record<Lado, Punto> = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }
const r = (n: number) => Math.round(n * 10) / 10

export function rutaConexion(a: Caja, b: Caja, ladoA?: Lado, ladoB?: Lado): { d: string; desde: Punto; hasta: Punto; medio: Punto } {
  const la = ladoA ?? ladoHacia(a, b), lb = ladoB ?? ladoHacia(b, a)
  const p0 = anclaje(a, la), p3 = anclaje(b, lb)
  const k = Math.min(200, Math.max(40, Math.hypot(p3.x - p0.x, p3.y - p0.y) / 2))
  const p1 = { x: p0.x + NORMAL[la].x * k, y: p0.y + NORMAL[la].y * k }, p2 = { x: p3.x + NORMAL[lb].x * k, y: p3.y + NORMAL[lb].y * k }
  // el punto de la curva en t = 0,5: (p0 + 3·p1 + 3·p2 + p3) / 8
  const medio = { x: r((p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8), y: r((p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8) }
  return { d: `M ${r(p0.x)} ${r(p0.y)} C ${r(p1.x)} ${r(p1.y)}, ${r(p2.x)} ${r(p2.y)}, ${r(p3.x)} ${r(p3.y)}`, desde: p0, hasta: p3, medio }
}

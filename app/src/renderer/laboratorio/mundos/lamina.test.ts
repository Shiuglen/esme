import { describe, expect, it } from 'vitest'
import { aparatoSVG, caja, iso, rejilla } from './lamina'

describe('Lámina: la proyección y los aparatos', () => {
  it('isométrica: x e y simétricos respecto al eje vertical, z sube', () => {
    const [ax, ay] = iso([10, 0, 0]), [bx, by] = iso([0, 10, 0])
    expect(ax).toBeCloseTo(-bx); expect(ay).toBeCloseTo(by)
    expect(iso([0, 0, 10])[1]).toBeLessThan(iso([0, 0, 0])[1])
    expect(iso([0, 0, 0])).toEqual([0, 0])
  })
  it('una caja tiene tres caras de cuatro esquinas, y la de arriba está encima de las otras', () => {
    const c = caja([0, 0, 0], 100, 60, 40)
    for (const cara of [c.arriba, c.izquierda, c.derecha]) expect(cara).toHaveLength(4)
    const y = (ps: number[][]) => Math.min(...ps.map((p) => p[1]))
    expect(y(c.arriba)).toBeLessThan(y(c.izquierda))
  })
  it('el aparato dice su estado, su nombre y su pieza; abierto, la tapa sube y se ve el interior', () => {
    const cerrado = aparatoSVG({ estado: 'trabajando', pieza: '02', nombre: 'Qwen', linea: 'pnpm test' })
    const abierto = aparatoSVG({ estado: 'trabajando', pieza: '02', nombre: 'Qwen', linea: 'pnpm test', abierto: true })
    expect(cerrado).toContain('data-estado="trabajando"'); expect(cerrado).toContain('QWEN'); expect(cerrado).toContain('>02</text>')
    expect(cerrado).not.toContain('class="interior"'); expect(abierto).toContain('class="interior"')
    const altoDe = (s: string) => Number(/viewBox="[-\d.]+ [-\d.]+ [-\d.]+ ([-\d.]+)"/.exec(s)![1])
    expect(altoDe(abierto)).toBeGreaterThan(altoDe(cerrado))
  })
  it('lo que viene de fuera se escapa: un nombre con < no rompe el SVG', () => {
    const s = aparatoSVG({ estado: 'espera', pieza: '<1>', nombre: 'a<b>&"c"', linea: '<script>' })
    expect(s).not.toContain('<script>'); expect(s).toContain('&lt;script&gt;'); expect(s).toContain('A&lt;B&gt;&amp;&quot;C&quot;')
  })
  it('la rejilla: una gruesa de cada cinco', () => {
    const r = rejilla(120, 60, 12)
    expect(r.gruesas).toEqual([0, 60, 120]); expect(r.finas).toHaveLength(8)
  })
})

import { describe, expect, it } from 'vitest'
import { membrete } from './membrete'

const ahora = Date.parse('2026-10-25T20:00:00Z')
const atlas = {
  points: Array.from({ length: 3000 }, (_, i) => ({ id: `p${i}`, x: (i % 60) * 2, y: Math.floor(i / 60), h: 0, cluster: i % 7, kind: 'note', source: 's',
    ts: new Date(ahora - (i % 400) * 86_400_000).toISOString(), trust: (i % 10) / 10 })),
  clusters: Array.from({ length: 7 }, (_, i) => ({ id: i, label: `tema${i}`, x: i * 10, y: i * 5, size: 100 - i })),
}

describe('el membrete: tu mente como cabecera', () => {
  it('cabe en su caja sin deformar y no pinta más de lo que hace falta', () => {
    const m = membrete(atlas, 400, 200, ahora)
    expect(m.puntos.length).toBe(1400)
    for (const p of m.puntos) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(400); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(200) }
    const xs = m.puntos.map((p) => p.x), ys = m.puntos.map((p) => p.y)
    // el atlas mide 118 × 49: escala única, así que la proporción se conserva
    expect((Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))).toBeCloseTo(118 / 49, 0)
  })
  it('una mente alta (más que ancha) tampoco se sale por abajo: manda el lado que más aprieta', () => {
    const alta = { points: atlas.points.map((p) => ({ ...p, x: p.y, y: p.x })), clusters: [] }
    for (const p of membrete(alta, 400, 200, ahora).puntos) { expect(p.y).toBeLessThanOrEqual(200); expect(p.x).toBeLessThanOrEqual(400) }
  })
  it('siempre el mismo para la misma mente, y rotula los cinco temas más grandes', () => {
    expect(membrete(atlas, 400, 200, ahora)).toEqual(membrete(atlas, 400, 200, ahora))
    expect(membrete(atlas, 400, 200, ahora).rotulos.map((r) => r.texto)).toEqual(['tema0', 'tema1', 'tema2', 'tema3', 'tema4'])
  })
  it('lo de hoy es tinta fresca (edad 0) y lo de hace un año, vieja (edad 1)', () => {
    const m = membrete({ points: [{ ...atlas.points[0], ts: new Date(ahora).toISOString() }, { ...atlas.points[1], x: 50, ts: new Date(ahora - 400 * 86_400_000).toISOString() }], clusters: [] }, 100, 100, ahora)
    expect(m.puntos[0].edad).toBe(0)
    expect(m.puntos[1].edad).toBe(1)
  })
  it('una mente en blanco no dibuja nada (y no se rompe)', () => {
    expect(membrete({ points: [], clusters: [] }, 100, 100, ahora)).toEqual({ puntos: [], rotulos: [] })
  })
})

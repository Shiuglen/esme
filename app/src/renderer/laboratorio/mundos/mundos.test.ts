import { describe, expect, it } from 'vitest'
import { MUNDOS, revisarMundo, vestirMundo } from './mundos'

describe('las cuatro direcciones son pieles: solo datos, los mismos roles y siempre legibles', () => {
  it('son cuatro, distintas, cada una con su escena', () => {
    expect(MUNDOS.map((m) => m.id)).toEqual(['ventanal', 'ultramar', 'fosforo', 'lamina'])
    expect(new Set(MUNDOS.map((m) => m.escena)).size).toBe(4)
  })
  for (const m of MUNDOS) it(`${m.nombre}: todos sus pares se leen, de día y de noche`, () => expect(revisarMundo(m)).toEqual([]))
  it('las cuatro hablan el mismo idioma de roles (cambiar de mundo no cambia ningún componente)', () => {
    const claves = MUNDOS.map((m) => Object.keys(vestirMundo(m, 'noche')).sort().join())
    expect(new Set(claves).size).toBe(1)
  })
  it('cada dirección dice de qué marcadores sale, con enlace a la publicación', () => {
    for (const m of MUNDOS) { expect(m.marcadores.length).toBeGreaterThanOrEqual(4); for (const k of m.marcadores) expect(k.url).toMatch(/^https:\/\/x\.com\/[\w]+\/status\/\d+$/) }
  })
})

import { describe, expect, it } from 'vitest'
import { cabeza, caracterDe, MATRIZ, pez, RAMPA, rasterizar } from './caracteres'

const caja = { x: 300, y: 250, w: 400, h: 120 }

describe('Fósforo: los koi de texto', () => {
  it('más cobertura, carácter más denso; vacío es un espacio y lleno, el más denso', () => {
    expect(caracterDe(0)).toBe(' ')
    expect(caracterDe(1)).toBe('@')
    for (let c = 0; c < 1; c += 0.05) expect(RAMPA.indexOf(caracterDe(c + 0.05))).toBeGreaterThanOrEqual(RAMPA.indexOf(caracterDe(c)))
  })
  it('nadan alrededor de la caja donde escribes sin cruzarla nunca (en todo instante, todos los peces)', () => {
    for (let i = 0; i < 6; i++) for (let t = 0; t < 30; t += 0.37) {
      const [x, y] = cabeza(i, t, caja, 40)
      const dentro = x > caja.x && x < caja.x + caja.w && y > caja.y && y < caja.y + caja.h
      expect(dentro).toBe(false)
    }
  })
  it('el mismo instante es el mismo pez (determinista), y con el tiempo se mueve', () => {
    expect(pez(2, 5, caja, 40)).toEqual(pez(2, 5, caja, 40))
    expect(pez(2, 5, caja, 40).espina[0]).not.toEqual(pez(2, 6, caja, 40).espina[0])
  })
  it('la espina sigue a la cabeza: cada punto es donde estuvo la cabeza un poco antes', () => {
    const p = pez(1, 10, caja, 40)
    expect(p.espina[3]).toEqual(cabeza(1, 10 - 3 * 0.03, caja, 40))
  })
  it('rasterizado: el centro del cuerpo es más denso que su borde, y fuera del pez no hay nada', () => {
    const p = { espina: [[100, 100], [92, 100], [84, 100], [76, 100], [68, 100]] as [number, number][], ancho: 12, colores: ['#f00', '#fff'] }
    const r = rasterizar([p], 30, 20, 9, 15)
    const centro = r[Math.floor(100 / 15)][Math.floor(84 / 9)], lejos = r[0][0]
    expect(centro).not.toBeNull()
    expect(lejos).toBeNull()
    expect(RAMPA.indexOf(centro!.ch)).toBeGreaterThan(3)
  })
  it('los dígitos de matriz de puntos son de 5 × 7', () => {
    for (const d of Object.values(MATRIZ)) { expect(d).toHaveLength(7); for (const f of d) expect(f).toMatch(/^[01]{5}$/) }
  })
})

import { describe, expect, it } from 'vitest'
import { pGanar, pMenor } from './estadistica'

describe('pMenor (Wilcoxon exacto, una cola)', () => {
  it('todas más baratas: una entre 2^n', () => {
    expect(pMenor([-1, -2, -3, -4, -5])).toBeCloseTo(1 / 32, 10)
    expect(pMenor([-0.1, -0.2, -0.3, -0.4, -0.5, -0.6, -0.7, -0.8, -0.9, -1])).toBeCloseTo(1 / 1024, 10)
  })
  it('da los valores de las tablas', () => {
    // n = 6, W+ = 2: los repartos con suma ≤ 2 son {}, {1} y {2}
    expect(pMenor([-1, 2, -3, -4, -5, -6])).toBeCloseTo(3 / 64, 10)
    // n = 10, W+ = 10 (la más grande sale peor): 43 de 1024, el corte clásico del 5 %
    expect(pMenor([-1, -2, -3, -4, -5, -6, -7, -8, -9, 10])).toBeCloseTo(43 / 1024, 10)
    // n = 10, W+ = 8
    expect(pMenor([-1, -2, -3, -4, -5, -6, -7, 8, -9, -10])).toBeCloseTo(25 / 1024, 10)
  })
  it('sin nada volcado, no hay de qué dudar', () => {
    expect(pMenor([])).toBe(1)
    expect(pMenor([0, 0, 0])).toBe(1)
    expect(pMenor([1, 2, 3])).toBe(1)   // todas más caras
    expect(pMenor([-1, 1])).toBeCloseTo(0.75, 10)   // dos empatadas en tamaño: rango 1,5 cada una
  })
  it('lo que cuenta es el orden de los tamaños, no cuánto: una corrida disparatada no decide sola', () => {
    expect(pMenor([-1, -2, -3, -4, 5])).toBe(pMenor([-1, -2, -3, -4, 5000]))
    expect(pMenor([-1, -2, -3, -4, 5000])).toBeGreaterThan(0.15)
  })
  it('los ceros se quitan y los empates se reparten el rango', () => {
    expect(pMenor([0, -1, -2, -3])).toBeCloseTo(1 / 8, 10)
    // |d| = 1, 1, 2 → rangos 1,5 · 1,5 · 3; W+ = 1,5: sumas ≤ 1,5 son {} y las dos de 1,5
    expect(pMenor([1, -1, -2])).toBeCloseTo(3 / 8, 10)
  })
})

describe('pGanar (signo exacto, una cola)', () => {
  it('ganar todas: una entre 2^n', () => {
    expect(pGanar(5, 0)).toBeCloseTo(1 / 32, 10)
    expect(pGanar(4, 0)).toBeCloseTo(1 / 16, 10)
  })
  it('da la cola de la binomial', () => {
    expect(pGanar(6, 1)).toBeCloseTo(8 / 128, 10)      // C(7,6) + C(7,7)
    expect(pGanar(7, 1)).toBeCloseTo(9 / 256, 10)
    expect(pGanar(3, 3)).toBeCloseTo(42 / 64, 10)      // C(6,3) + C(6,4) + C(6,5) + C(6,6)
  })
  it('sin ninguna en que difieran, o ganando cero, no dice nada', () => {
    expect(pGanar(0, 0)).toBe(1)
    expect(pGanar(0, 4)).toBe(1)
    expect(pGanar(1, 0)).toBe(0.5)
  })
})

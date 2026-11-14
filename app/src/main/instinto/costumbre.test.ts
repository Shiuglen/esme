import { describe, expect, it } from 'vitest'
import { decisorCostumbre, repartoDeCostumbre, VENTANA } from './costumbre'

describe('la costumbre', () => {
  it('sin historia, calla', () => {
    expect(repartoDeCostumbre([], 2)).toBeNull()
    expect(repartoDeCostumbre([7, -1, 1.5], 2)).toBeNull()   // respuestas que no existen no son historia
    expect(repartoDeCostumbre([1], 1)).toBeNull()
  })

  it('una vez no es una costumbre; ocho seguidas, sí', () => {
    expect(repartoDeCostumbre([1], 2)).toEqual([1 / 3, 2 / 3])
    expect(repartoDeCostumbre([1, 1, 1], 2)![1]).toBeCloseTo(0.8, 10)
    expect(repartoDeCostumbre(Array(8).fill(1), 2)![1]).toBeCloseTo(0.9, 10)
    expect(repartoDeCostumbre(Array(8).fill(0), 2)![0]).toBeCloseTo(0.9, 10)
    const r = repartoDeCostumbre([2, 2, 2, 0, 2], 3)!
    expect(r.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 10)
    expect(r[2]).toBeCloseTo(5 / 8, 10)
  })

  it('si tu última respuesta la contradice, calla hasta que vuelvan a coincidir', () => {
    expect(repartoDeCostumbre([...Array(10).fill(1), 0], 2)).toBeNull()
    expect(repartoDeCostumbre([...Array(10).fill(1), 0, 0], 2)).toBeNull()
    expect(repartoDeCostumbre([...Array(10).fill(1), 0, 1], 2)![1]).toBeCloseTo(12 / 14, 10)
    expect(repartoDeCostumbre([1, 0], 2)).toBeNull()         // un empate no es una costumbre
    expect(repartoDeCostumbre([0, 1, 2], 3)).toBeNull()
  })

  it('solo mira tus últimas respuestas: lo viejo se olvida', () => {
    const r = repartoDeCostumbre([...Array(50).fill(0), ...Array(VENTANA).fill(1)], 2)!
    expect(r[1]).toBeCloseTo((VENTANA + 1) / (VENTANA + 2), 10)
  })

  it('como decisor, pregunta por la huella y la clase, y sin huella no opina', () => {
    const vistas: string[] = []
    const d = decisorCostumbre((clase, huella) => { vistas.push(`${clase}|${huella}`); return [1, 1, 1] })
    const pregunta = { tipo: 'si-o-no' as const, pide: '¿Lo dejarías?' }
    expect(d.id).toBe('costumbre')
    expect(d.responder({ clase: 'permiso:execute', pregunta, huella: 'abc' })![1]).toBeCloseTo(0.8, 10)
    expect(d.responder({ clase: 'permiso:execute', pregunta })).toBeNull()
    expect(vistas).toEqual(['permiso:execute|abc'])
  })
})

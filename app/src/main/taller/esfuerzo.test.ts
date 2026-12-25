import { describe, expect, it } from 'vitest'
import { esEsfuerzo, ESFUERZOS } from './esfuerzo'

// Lo que cada nivel pone en la tarea (el modelo, el razonamiento, la memoria) se prueba en esfuerzo/preparar.test.ts.
describe('los niveles de esfuerzo, para la ventana', () => {
  it('cuatro niveles, en orden, con su pista; y nada más vale como nivel', () => {
    expect(ESFUERZOS.map((e) => e.id)).toEqual(['rapido', 'normal', 'a-fondo', 'maximo'])
    for (const e of ESFUERZOS) expect(e.pista.length).toBeGreaterThan(20)
    expect(esEsfuerzo('a-fondo')).toBe(true)
    expect(esEsfuerzo('turbo')).toBe(false)
    expect(esEsfuerzo(undefined)).toBe(false)
  })
})

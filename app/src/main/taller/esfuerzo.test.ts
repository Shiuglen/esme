import { describe, expect, it } from 'vitest'
import { configDeEsfuerzo, esEsfuerzo, ESFUERZOS } from './esfuerzo'
import type { Peldano } from './escalera'

const CLAUDE: Peldano[] = [{ id: 'haiku', nombre: 'Haiku', nivel: 'bajo' }, { id: 'sonnet', nombre: 'Sonnet', nivel: 'medio' }, { id: 'opus', nombre: 'Opus', nivel: 'alto' }]

describe('los niveles de esfuerzo, traducidos a lo que Esme sabe hacer', () => {
  it('rápido es el peldaño más bajo, fijo; a fondo, el más alto, fijo', () => {
    expect(configDeEsfuerzo('rapido', CLAUDE)).toEqual({ escalera: 'fija', model: 'haiku' })
    expect(configDeEsfuerzo('a-fondo', CLAUDE)).toEqual({ escalera: 'fija', model: 'opus' })
  })
  it('normal deja la escalera automática; máximo no toca cada tarea (lo que cambia es que van varias)', () => {
    expect(configDeEsfuerzo('normal', CLAUDE)).toEqual({})
    expect(configDeEsfuerzo('maximo', CLAUDE)).toEqual({})
  })
  it('sin peldaños no se inventa un modelo: rápido y a fondo dicen que no pueden', () => {
    expect(configDeEsfuerzo('rapido', [])).toBeNull()
    expect(configDeEsfuerzo('a-fondo', [])).toBeNull()
    expect(configDeEsfuerzo('normal', [])).toEqual({})
  })
  it('cuatro niveles, en orden, con su pista; y nada más vale como nivel', () => {
    expect(ESFUERZOS.map((e) => e.id)).toEqual(['rapido', 'normal', 'a-fondo', 'maximo'])
    for (const e of ESFUERZOS) expect(e.pista.length).toBeGreaterThan(20)
    expect(esEsfuerzo('a-fondo')).toBe(true)
    expect(esEsfuerzo('turbo')).toBe(false)
    expect(esEsfuerzo(undefined)).toBe(false)
  })
})

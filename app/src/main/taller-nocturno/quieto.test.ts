import { describe, expect, it } from 'vitest'
import { vigia, type Señales } from './quieto'

const s = (x: Partial<Señales>): Señales => ({ quietoS: 0, bloqueada: false, sinMirarDesde: null, ahora: 1_000_000, ...x })

describe('vigia', () => {
  it('con un sistema que sabe cuánto llevas quieto, manda lo que dice el sistema', () => {
    const v = vigia()
    expect(v.quieto(s({ quietoS: 700 }), 600)).toBe(true)
    expect(v.quieto(s({ quietoS: 30, sinMirarDesde: 0 }), 600)).toBe(false)   // tocaste el ratón: aunque no mires a Esme
    expect(v.presente(s({ quietoS: 30 }))).toBe(true)
    expect(v.presente(s({ quietoS: 300 }))).toBe(false)
  })
  it('con la pantalla bloqueada, siempre quieto y nunca delante', () => {
    const v = vigia()
    expect(v.quieto(s({ bloqueada: true }), 600)).toBe(true)
    expect(v.presente(s({ bloqueada: true }))).toBe(false)
  })
  it('si el sistema dice siempre 0, cuenta el rato que llevas sin mirar a Esme', () => {
    const v = vigia()
    expect(v.quieto(s({ sinMirarDesde: 1_000_000 - 601_000 }), 600)).toBe(true)
    expect(v.quieto(s({ sinMirarDesde: 1_000_000 - 100_000 }), 600)).toBe(false)
    expect(v.quieto(s({ sinMirarDesde: null }), 600)).toBe(false)
    expect(v.quieto(s({ quietoS: null, sinMirarDesde: 0 }), 600)).toBe(true)
    expect(v.presente(s({ sinMirarDesde: null }))).toBe(true)
    expect(v.presente(s({ sinMirarDesde: 1_000_000 - 200_000 }))).toBe(false)
  })
  it('en cuanto el sistema ha dicho alguna vez más de dos minutos, se le cree', () => {
    const v = vigia()
    expect(v.quieto(s({ quietoS: 5, sinMirarDesde: 0 }), 600)).toBe(true)   // aún no se le cree
    v.quieto(s({ quietoS: 130 }), 600)
    expect(v.quieto(s({ quietoS: 5, sinMirarDesde: 0 }), 600)).toBe(false)
  })
})

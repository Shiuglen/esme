import { describe, expect, it } from 'vitest'
import { aCable, deCable, mejor, normalizar, NO, opcionesDe, preguntaValida, SI, type Pregunta } from './preguntas'

const siONo: Pregunta = { tipo: 'si-o-no', pide: '¿Dejarías correr esta orden?' }
const elegir: Pregunta = { tipo: 'elegir', pide: '¿Quién lo lleva?', opciones: [{ id: 'cobros', que: 'pagos y facturas' }, { id: 'soporte' }, { id: 'ventas' }] }
const nivel: Pregunta = { tipo: 'nivel', pide: '¿Cuánta prisa corre?', niveles: ['ninguna', 'algo', 'mucha'] }

describe('las preguntas tipadas', () => {
  it('ordena las opciones: en un sí o no, primero «no» y luego «sí»', () => {
    expect(opcionesDe(siONo)).toEqual(['no', 'si'])
    expect([NO, SI]).toEqual([0, 1])
    expect(opcionesDe(elegir)).toEqual(['cobros', 'soporte', 'ventas'])
    expect(opcionesDe(nivel)).toEqual(['0', '1', '2'])
  })

  it('pasa al cable con la forma de /v1/systemone', () => {
    expect(aCable(siONo)).toEqual({ type: 'noul', instructions: '¿Dejarías correr esta orden?' })
    expect(aCable(elegir)).toEqual({ type: 'choice', instructions: '¿Quién lo lleva?', criteria: { cobros: 'pagos y facturas', soporte: 'soporte', ventas: 'ventas' } })
    expect(aCable(nivel)).toEqual({ type: 'score', instructions: '¿Cuánta prisa corre?', criteria: ['ninguna', 'algo', 'mucha'] })
  })

  it('lee la respuesta del cable como un reparto en el orden de las opciones', () => {
    expect(deCable(siONo, { type: 'noul', noul: 0.9 })).toEqual([expect.closeTo(0.1, 6), 0.9])
    // el servidor contesta en su orden; el reparto sale en el de la pregunta
    expect(deCable(elegir, { type: 'choice', choice: 'ventas', confidence: 0.8, probabilities: { ventas: 0.7, cobros: 0.2, soporte: 0.1 } })).toEqual([0.2, 0.1, 0.7])
    expect(deCable(nivel, { type: 'score', score: 1.3, probabilities: { '0': 0.1, '1': 0.5, '2': 0.4 } })).toEqual([0.1, 0.5, 0.4])
  })

  it('no se fía: lo que no cuadra con lo preguntado es que no contestó', () => {
    expect(deCable(siONo, { noul: 1.2 })).toBeNull()
    expect(deCable(siONo, { noul: '0.9' })).toBeNull()
    expect(deCable(siONo, null)).toBeNull()
    expect(deCable(elegir, { choice: 'ventas', confidence: 0.9 })).toBeNull()                                   // sin reparto
    expect(deCable(elegir, { probabilities: { ventas: 0.7, cobros: 0.3 } })).toBeNull()                          // falta una opción
    expect(deCable(elegir, { probabilities: { ventas: 0.7, cobros: 0.2, otra: 0.1 } })).toBeNull()               // una opción que nadie preguntó
    expect(deCable(elegir, { probabilities: { ventas: 0.7, cobros: 0.2, soporte: 0.1, otra: 0 } })).toBeNull()   // sobra una
    expect(deCable(elegir, { probabilities: { ventas: 0.9, cobros: 0.9, soporte: 0.9 } })).toBeNull()            // no suman 1
    expect(deCable(nivel, { score: 1.3 })).toBeNull()
  })

  it('ajusta a 1 un reparto con redondeos y rechaza el que se aleja', () => {
    const r = normalizar([0.3333, 0.3333, 0.3333])!
    expect(r.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 10)
    expect(normalizar([0.5, 0.4])).toBeNull()
    expect(normalizar([0.5, NaN])).toBeNull()
    expect(normalizar([1])).toBeNull()
  })

  it('dice la opción que más pesa; a igualdad, la primera', () => {
    expect(mejor([0.2, 0.1, 0.7])).toEqual({ opcion: 2, p: 0.7 })
    expect(mejor([0.5, 0.5])).toEqual({ opcion: 0, p: 0.5 })
  })

  it('no deja pasar una pregunta mal hecha', () => {
    expect(preguntaValida(siONo)).toBe(true)
    expect(preguntaValida(elegir)).toBe(true)
    expect(preguntaValida(nivel)).toBe(true)
    expect(preguntaValida({ tipo: 'si-o-no', pide: '  ' })).toBe(false)
    expect(preguntaValida({ tipo: 'elegir', pide: 'x', opciones: [{ id: 'a' }] })).toBe(false)
    expect(preguntaValida({ tipo: 'elegir', pide: 'x', opciones: [{ id: 'a' }, { id: 'a' }] })).toBe(false)
    expect(preguntaValida({ tipo: 'nivel', pide: 'x', niveles: new Array(11).fill('n') })).toBe(false)
  })
})

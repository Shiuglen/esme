import { describe, expect, it } from 'vitest'
import { eleccionArranque, FASES, ordenArranque, RECOMENDADA, siguiente } from './arranque-logica'
import { PLANTILLAS_CASA } from './plantillas-casa'

describe('el primer arranque: elegir a qué te dedicas', () => {
  it('una plantilla de casa monta su oficio, y su primera tarea es la success.task', () => {
    const r = eleccionArranque(PLANTILLAS_CASA, { id: 'esme.casa.despacho' })
    expect(r.plantillaId).toBe('esme.casa.despacho')
    expect(r.primeraTarea).toBe(PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.despacho')!.success.task)
  })
  it('con tus palabras: monta el oficio general de Esme y tu texto es la primera tarea', () => {
    const r = eleccionArranque(PLANTILLAS_CASA, { libre: '  Llevo una tienda de bicis y quiero orden en los pedidos  ' })
    expect(r.plantillaId).toBe('esme.casa.esme')
    expect(r.primeraTarea).toBe('Llevo una tienda de bicis y quiero orden en los pedidos')
  })
  it('un texto demasiado corto no vale como tarea: cae en la success.task de Esme', () => {
    expect(eleccionArranque(PLANTILLAS_CASA, { libre: 'hola' }).primeraTarea).toBe(PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!.success.task)
  })
  it('una plantilla que no existe cae en Esme', () => {
    expect(eleccionArranque(PLANTILLAS_CASA, { id: 'no.existe' }).plantillaId).toBe('esme.casa.esme')
  })
})

describe('las fases van en orden y se pueden saltar', () => {
  it('hola → oficio → montaje → tarea → fin; saltar va directo a fin', () => {
    expect(FASES).toEqual(['hola', 'oficio', 'montaje', 'tarea', 'fin'])
    expect(siguiente('hola')).toBe('oficio')
    expect(siguiente('montaje')).toBe('tarea')
    expect(siguiente('tarea')).toBe('fin')
    expect(siguiente('fin')).toBe('fin')
  })
})

// 8-nov: siete plantillas con el mismo peso y ninguna recomendada; la segunda era «Auditoría ofensiva», que solo vale
// con permiso firmado. Quien abre Esme por primera vez necesita un camino claro.
describe('el primer arranque: el orden de las plantillas', () => {
  it('la recomendada va primero y es la de Esme, la que vale para cualquier trabajo', () => {
    const orden = ordenArranque(PLANTILLAS_CASA)
    expect(orden[0].id).toBe(RECOMENDADA)
    expect(RECOMENDADA).toBe('esme.casa.esme')
  })
  it('las que piden permiso firmado van al final, y no se pierde ninguna', () => {
    const orden = ordenArranque(PLANTILLAS_CASA)
    expect(orden.at(-1)!.id).toBe('esme.casa.auditoria')
    expect([...orden].map((p) => p.id).sort()).toEqual(PLANTILLAS_CASA.map((p) => p.id).sort())
  })
  it('sin la recomendada (plantillas tuyas), el orden es el que traen', () => {
    const otras = PLANTILLAS_CASA.filter((p) => p.id !== RECOMENDADA && p.id !== 'esme.casa.auditoria')
    expect(ordenArranque(otras).map((p) => p.id)).toEqual(otras.map((p) => p.id))
  })
})

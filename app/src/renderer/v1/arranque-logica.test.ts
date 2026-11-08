import { describe, expect, it } from 'vitest'
import { eleccionArranque, faltaCarpeta, FASES, ordenArranque, pideTusFicheros, RECOMENDADA, siguiente, TAREA_SIN_FICHEROS } from './arranque-logica'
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

// Medido el 8-nov (scripts/primer-resultado.mjs, perfil limpio): la primera tarea de Esme pedía «mira los ficheros de mi
// carpeta», pero sin carpeta elegida trabajaba en una vacía y el primer resultado era «la carpeta está vacía».
describe('el primer arranque: la primera tarea no trabaja a ciegas', () => {
  const esme = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!.success.task
  it('las tareas de Esme y del Lienzo leen tus ficheros', () => {
    for (const id of ['esme.casa.esme', 'esme.casa.lienzo']) expect(pideTusFicheros(PLANTILLAS_CASA.find((p) => p.id === id)!.success.task), id).toBe(true)
  })
  it('reconoce otras maneras de pedir tus ficheros', () => {
    for (const t of ['Resume mis documentos en una tabla', 'Revisa el código de este proyecto y dime qué falla', 'Lee los archivos de la carpeta y ordénalos', 'Mira tu repo']) expect(pideTusFicheros(t), t).toBe(true)
  })
  it('una tarea que crea algo desde cero no los pide', () => {
    for (const t of ['Prepara una tabla de plazos procesales civiles habituales', 'Escribe un correo a mi jefa', TAREA_SIN_FICHEROS]) expect(pideTusFicheros(t), t).toBe(false)
  })
  it('las otras plantillas de casa estrenan con algo que no necesita tu carpeta', () => {
    for (const p of PLANTILLAS_CASA.filter((x) => !['esme.casa.esme', 'esme.casa.lienzo'].includes(x.id))) expect(pideTusFicheros(p.success.task), p.id).toBe(false)
  })
  it('falta carpeta solo si la tarea lee tus ficheros y no has elegido ninguna', () => {
    expect(faltaCarpeta(esme, null)).toBe(true)
    expect(faltaCarpeta(esme, '/home/ana/obra')).toBe(false)
    expect(faltaCarpeta(TAREA_SIN_FICHEROS, null)).toBe(false)
  })
})

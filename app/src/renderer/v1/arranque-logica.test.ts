import { describe, expect, it } from 'vitest'
import { faltaCarpeta, FASES, pideTusFicheros, siguiente, TAREA_SIN_FICHEROS } from './arranque-logica'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'
import { PLANTILLAS_CASA } from './plantillas-casa'

const TODAS = [...PLANTILLAS_CASA, ...PLANTILLAS_APARCADAS]

describe('las fases van en orden y se pueden saltar', () => {
  // 9-nov (operador): sin plantillas de serie. Ya no hay «¿A qué te dedicas?» ni «Tu sitio está listo»: del saludo a la tarea.
  it('hola → tarea → fin; saltar va directo a fin', () => {
    expect(FASES).toEqual(['hola', 'tarea', 'fin'])
    expect(siguiente('hola')).toBe('tarea')
    expect(siguiente('tarea')).toBe('fin')
    expect(siguiente('fin')).toBe('fin')
  })
})

// Medido el 8-nov (scripts/primer-resultado.mjs, perfil limpio): la primera tarea de Esme pedía «mira los ficheros de mi
// carpeta», pero sin carpeta elegida trabajaba en una vacía y el primer resultado era «la carpeta está vacía».
describe('el primer arranque: la primera tarea no trabaja a ciegas', () => {
  const esme = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!.success.task
  it('las tareas de Esme y del Lienzo leen tus ficheros', () => {
    for (const id of ['esme.casa.esme', 'esme.casa.lienzo']) expect(pideTusFicheros(TODAS.find((p) => p.id === id)!.success.task), id).toBe(true)
  })
  it('reconoce otras maneras de pedir tus ficheros', () => {
    for (const t of ['Resume mis documentos en una tabla', 'Revisa el código de este proyecto y dime qué falla', 'Lee los archivos de la carpeta y ordénalos', 'Mira tu repo']) expect(pideTusFicheros(t), t).toBe(true)
  })
  it('una tarea que crea algo desde cero no los pide', () => {
    for (const t of ['Prepara una tabla de plazos procesales civiles habituales', 'Escribe un correo a mi jefa', TAREA_SIN_FICHEROS]) expect(pideTusFicheros(t), t).toBe(false)
  })
  it('las aparcadas, salvo el Lienzo, estrenan con algo que no necesita tu carpeta', () => {
    for (const p of TODAS.filter((x) => !['esme.casa.esme', 'esme.casa.lienzo'].includes(x.id))) expect(pideTusFicheros(p.success.task), p.id).toBe(false)
  })
  it('falta carpeta solo si la tarea lee tus ficheros y no has elegido ninguna', () => {
    expect(faltaCarpeta(esme, null)).toBe(true)
    expect(faltaCarpeta(esme, '/home/ana/obra')).toBe(false)
    expect(faltaCarpeta(TAREA_SIN_FICHEROS, null)).toBe(false)
  })
})

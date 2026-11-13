import { describe, expect, it } from 'vitest'
import { faltaCarpeta, FASES, pideTusFicheros, siguiente, TAREA_CON_CARPETA, TAREA_SIN_FICHEROS, tareaSegunCarpeta } from './arranque-logica'
import { PLANTILLAS_APARCADAS } from './plantillas-aparcadas'
import { PLANTILLAS_CASA } from './plantillas-casa'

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
// carpeta», pero sin carpeta elegida trabajaba en una vacía y el primer resultado era «la carpeta está vacía». El arreglo de
// ese día (avisar y ofrecer otra tarea) dejaba dos avisos, dos «Elegir carpeta…» y cinco salidas (P0-3 del replanteo, 9-nov).
// Ahora la tarea de muestra no necesita carpeta y, si eliges una, pasa sola a leer tus ficheros.
describe('el primer arranque: la tarea de muestra sirve con carpeta y sin ella', () => {
  const esme = PLANTILLAS_CASA.find((p) => p.id === 'esme.casa.esme')!.success.task
  it('la de Esme no necesita tu carpeta: deja algo tuyo y te contesta', () => {
    expect(esme).toBe(TAREA_SIN_FICHEROS)
    expect(pideTusFicheros(esme)).toBe(false)
    expect(faltaCarpeta(esme, null)).toBe(false)
  })
  it('si eliges carpeta, la tarea sin tocar pasa a leer tus ficheros; si la quitas, vuelve', () => {
    expect(tareaSegunCarpeta(TAREA_SIN_FICHEROS, '/home/ana/obra')).toBe(TAREA_CON_CARPETA)
    expect(pideTusFicheros(TAREA_CON_CARPETA)).toBe(true)
    expect(tareaSegunCarpeta(TAREA_CON_CARPETA, '/home/ana/otra')).toBe(TAREA_CON_CARPETA)
    expect(tareaSegunCarpeta(TAREA_CON_CARPETA, null)).toBe(TAREA_SIN_FICHEROS)
    expect(tareaSegunCarpeta(TAREA_SIN_FICHEROS, null)).toBe(TAREA_SIN_FICHEROS)
  })
  it('lo que escribiste tú no se toca nunca', () => {
    for (const t of ['Escribe un correo a mi jefa', 'Mira mis ficheros y ordénalos', `${TAREA_SIN_FICHEROS} y mándamelo`, ''])
      for (const ruta of [null, '/home/ana/obra']) expect(tareaSegunCarpeta(t, ruta), `${t} · ${ruta}`).toBe(t)
  })
  it('reconoce otras maneras de pedir tus ficheros', () => {
    for (const t of ['Resume mis documentos en una tabla', 'Revisa el código de este proyecto y dime qué falla', 'Lee los archivos de la carpeta y ordénalos', 'Mira tu repo']) expect(pideTusFicheros(t), t).toBe(true)
  })
  it('una tarea que crea algo desde cero no los pide', () => {
    for (const t of ['Prepara una tabla de plazos procesales civiles habituales', 'Escribe un correo a mi jefa', TAREA_SIN_FICHEROS]) expect(pideTusFicheros(t), t).toBe(false)
  })
  it('de las aparcadas, solo el Lienzo estrena leyendo tu carpeta', () => {
    for (const p of PLANTILLAS_APARCADAS) expect(pideTusFicheros(p.success.task), p.id).toBe(p.id === 'esme.casa.lienzo')
  })
  it('falta carpeta solo si la tarea lee tus ficheros y no has elegido ninguna', () => {
    expect(faltaCarpeta(TAREA_CON_CARPETA, null)).toBe(true)
    expect(faltaCarpeta(TAREA_CON_CARPETA, '/home/ana/obra')).toBe(false)
    expect(faltaCarpeta(TAREA_SIN_FICHEROS, null)).toBe(false)
  })
})

import { describe, it, expect } from 'vitest'
import { frasePrueba, preguntarRegistro } from './registro-prueba'

describe('la frase del registro de la prueba', () => {
  it('encendido: desde cuándo y cuántos hechos, con su plural', () => {
    const desde = new Date(2026, 10, 9, 10, 0).toISOString()
    expect(frasePrueba({ activo: true, desde, fichero: '/x', hechos: 1 })).toBe('Encendido desde el 9 de nov: 1 hecho apuntado.')
    expect(frasePrueba({ activo: true, desde, fichero: '/x', hechos: 12 })).toBe('Encendido desde el 9 de nov: 12 hechos apuntados.')
  })
  it('apagado: dice que no apunta y, si ya había algo, que se queda en tu ordenador', () => {
    expect(frasePrueba({ activo: false, fichero: '', hechos: 0 })).toBe('Apagado: no se apunta nada.')
    expect(frasePrueba({ activo: false, fichero: '/x', hechos: 3 })).toBe('Apagado. Lo apuntado se queda en tu ordenador (3 hechos apuntados).')
  })
  it('una fecha rota no rompe la frase', () => {
    expect(frasePrueba({ activo: true, desde: 'nunca', fichero: '/x', hechos: 0 })).toBe('Encendido: 0 hechos apuntados.')
  })
})

describe('cuándo se pregunta por el registro (en la tarea, mientras llega el primer resultado)', () => {
  const apagado = { activo: false, fichero: '', hechos: 0 }
  it('se pregunta a quien nunca lo ha encendido ni ha contestado', () => {
    expect(preguntarRegistro(apagado, false)).toBe(true)
  })
  it('no se pregunta mientras no se sabe el estado (en la web no lo hay)', () => {
    expect(preguntarRegistro(null, false)).toBe(false)
  })
  it('no se pregunta si ya está encendido', () => {
    expect(preguntarRegistro({ ...apagado, activo: true }, false)).toBe(false)
  })
  it('no se vuelve a preguntar a quien ya contestó, sí o «ahora no»', () => {
    expect(preguntarRegistro(apagado, true)).toBe(false)
  })
  it('no se pregunta a quien lo tuvo encendido y lo apagó: ya decidió (en Ajustes)', () => {
    expect(preguntarRegistro({ ...apagado, hechos: 4 }, false)).toBe(false)
    expect(preguntarRegistro({ ...apagado, hechos: 1 }, false)).toBe(false)
  })
})

import { describe, it, expect } from 'vitest'
import { frasePrueba } from './registro-prueba'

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

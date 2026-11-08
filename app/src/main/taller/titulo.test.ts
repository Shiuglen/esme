// El título de una tarea se cortaba a 120 caracteres a media palabra y sin aviso («…simplicidad) para revi»: es lo
// primero que se lee de una tarea en Hoy, en su documento y en el Taller.
import { describe, expect, it } from 'vitest'
import { tituloDe } from './titulo'

describe('el título de una tarea', () => {
  it('uno corto queda tal cual', () => {
    expect(tituloDe('Arregla el bug')).toBe('Arregla el bug')
  })
  it('uno largo se corta en una palabra entera y lo dice con «…»', () => {
    const largo = 'Prepara una lista de comprobación de revisión de código (correctness, pruebas, nombres, errores y simplicidad) para revisar PRs con criterio.'
    const t = tituloDe(largo)
    expect(t.length).toBeLessThanOrEqual(120)
    expect(t.endsWith('…')).toBe(true)
    expect(largo.startsWith(t.slice(0, -1))).toBe(true)
    expect(t).not.toMatch(/revi…$/)
    expect(t).toMatch(/simplicidad\) para…$/)
  })
  it('sin espacios donde cortar, corta en seco pero avisa', () => {
    const t = tituloDe('x'.repeat(300))
    expect(t).toHaveLength(120)
    expect(t.endsWith('…')).toBe(true)
  })
  it('no deja una coma ni un espacio colgando antes de «…»', () => {
    expect(tituloDe(`${'palabra '.repeat(14)}uno, dos tres cuatro cinco seis`)).not.toMatch(/[,\s]…$/)
  })
})

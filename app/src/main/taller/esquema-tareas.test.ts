import { describe, expect, it } from 'vitest'
import { ESQUEMA_TAREAS, esquemaDe, leerTareas } from './esquema-tareas'

describe('tareas.json: qué se puede leer (B-23, B-60)', () => {
  it('una lista se lee; lo roto o con otra forma no (y entonces no se pisa)', () => {
    expect(leerTareas('[{"id":"a"}]')).toEqual([{ id: 'a' }])
    expect(leerTareas('[]')).toEqual([])
    expect(leerTareas('[{"id": "a medias')).toBeNull()
    expect(leerTareas('{"tareas": []}')).toBeNull()
    expect(leerTareas('null')).toBeNull()
    expect(leerTareas('')).toBeNull()
  })
  it('la versión de una tarea: la suya si es un entero no negativo, 0 si es de antes', () => {
    expect(ESQUEMA_TAREAS).toBe(1)
    expect(esquemaDe({ esquema: 1 })).toBe(1)
    expect(esquemaDe({ esquema: 7 })).toBe(7)
    expect(esquemaDe({})).toBe(0)
    expect(esquemaDe({ esquema: '1' })).toBe(0)
    expect(esquemaDe({ esquema: 1.5 })).toBe(0)
    expect(esquemaDe({ esquema: -2 })).toBe(0)
  })
})

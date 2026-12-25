import { describe, expect, it } from 'vitest'
import { curvaCosteDe } from './curva-coste'
import { CURVA_COSTE_VACIA } from './curva-coste-vacia'

describe('la curva vacía de la ventana', () => {
  it('es la misma que da la curva sin tareas', () => {
    expect(CURVA_COSTE_VACIA).toEqual(curvaCosteDe([], { ahora: 0 }))
  })
})

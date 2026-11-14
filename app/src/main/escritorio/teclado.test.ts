import { describe, expect, it } from 'vitest'
import { keycodeLibre, mapaDeTeclado, planEscribir } from './teclado'

// Un trozo de teclado desde el keycode 8: 'a'/'A' en el 10, '='/'+' en el 11, Return en el 12, uno libre en el 14 y,
// como en el teclado español, '+' sin shift en el 16
const FILAS = [[0, 0], [0, 0], [0x61, 0x41], [0x3d, 0x2b], [0xff0d, 0], [0x31, 0x21], [0, 0], [0x62, 0x42], [0x2b, 0x2a]]

describe('el teclado de X11', () => {
  const mapa = mapaDeTeclado(8, FILAS)
  it('sin shift cuando se puede; con shift la segunda columna', () => {
    expect(mapa.get(0x61)).toEqual({ keycode: 10, shift: false })
    expect(mapa.get(0x41)).toEqual({ keycode: 10, shift: true })
    expect(mapa.get(0x2b)).toEqual({ keycode: 16, shift: false })   // la tecla sin shift gana a la que lo necesita
    expect(mapa.get(0x21)).toEqual({ keycode: 13, shift: true })
    expect(mapa.get(0xff0d)).toEqual({ keycode: 12, shift: false })
  })
  it('un keycode libre, el último que no tiene nada', () => {
    expect(keycodeLibre(8, FILAS)).toBe(14)
    expect(keycodeLibre(8, [[1], [2]])).toBeNull()
  })
  it('el plan: cada carácter con su tecla; lo que falta, a reasignar; los saltos de línea son Intro', () => {
    expect(planEscribir('aA+\r\n€', mapa)).toEqual([
      { keysym: 0x61, tecla: { keycode: 10, shift: false } }, { keysym: 0x41, tecla: { keycode: 10, shift: true } },
      { keysym: 0x2b, tecla: { keycode: 16, shift: false } }, { keysym: 0xff0d, tecla: { keycode: 12, shift: false } },
      { keysym: 0x010020ac, tecla: null },
    ])
  })
})

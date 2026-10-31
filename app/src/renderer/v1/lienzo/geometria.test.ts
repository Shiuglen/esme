import { describe, expect, it } from 'vitest'
import { anclaje, ladoHacia, rutaConexion } from './geometria'

const caja = (x: number, y: number) => ({ x, y, ancho: 100, alto: 50 })

describe('por dónde va una conexión', () => {
  it('sale por el lado que mira a la otra pieza', () => {
    expect(ladoHacia(caja(0, 0), caja(400, 10))).toBe('right')
    expect(ladoHacia(caja(400, 0), caja(0, 30))).toBe('left')
    expect(ladoHacia(caja(0, 0), caja(20, 300))).toBe('bottom')
    expect(ladoHacia(caja(0, 300), caja(10, 0))).toBe('top')
  })
  it('el anclaje es el centro de ese lado', () => {
    expect(anclaje(caja(0, 0), 'right')).toEqual({ x: 100, y: 25 })
    expect(anclaje(caja(0, 0), 'top')).toEqual({ x: 50, y: 0 })
    expect(anclaje(caja(0, 0), 'left')).toEqual({ x: 0, y: 25 })
    expect(anclaje(caja(0, 0), 'bottom')).toEqual({ x: 50, y: 50 })
  })
  it('una curva que sale y entra perpendicular, con su punto medio para la etiqueta; los lados guardados mandan', () => {
    const r = rutaConexion(caja(0, 0), caja(400, 0))
    expect(r.desde).toEqual({ x: 100, y: 25 })
    expect(r.hasta).toEqual({ x: 400, y: 25 })
    expect(r.d).toBe('M 100 25 C 250 25, 250 25, 400 25')
    expect(r.medio).toEqual({ x: 250, y: 25 })
    expect(rutaConexion(caja(0, 0), caja(400, 0), 'bottom', 'bottom').d).toBe('M 50 50 C 50 250, 450 250, 450 50')
  })
  it('la curva no se aplana cuando las piezas están cerca (como poco 40 de salida)', () => {
    expect(rutaConexion(caja(0, 0), caja(110, 0)).d).toBe('M 100 25 C 140 25, 70 25, 110 25')
  })
})

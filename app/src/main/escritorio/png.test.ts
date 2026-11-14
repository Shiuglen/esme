import { describe, expect, it } from 'vitest'
import { bgrxARgb, codificarPNG, crc32, decodificarPNG, reducirRgb } from './png'

describe('PNG a mano', () => {
  it('el CRC32 de siempre', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })
  it('ida y vuelta: los mismos píxeles, y los mismos bytes cada vez', () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30, 40, 50, 60, 70, 80, 90])
    const png = codificarPNG(rgb, 3, 2)
    expect(Buffer.from(png.subarray(1, 4)).toString()).toBe('PNG')
    expect(decodificarPNG(png)).toEqual({ rgb, ancho: 3, alto: 2 })
    expect(codificarPNG(rgb, 3, 2)).toEqual(png)
    expect(() => codificarPNG(rgb, 4, 2)).toThrow()
  })
  it('BGRX de X11 a RGB, con relleno al final de la fila', () => {
    // 2×1 píxeles: azul puro y rojo puro, con 4 bytes de relleno
    const bgrx = new Uint8Array([255, 0, 0, 0, 0, 0, 255, 0, 9, 9, 9, 9])
    expect([...bgrxARgb(bgrx, 2, 1, 12)]).toEqual([0, 0, 255, 255, 0, 0])
  })
  it('reducir promedia cada caja y no toca lo que ya tiene el tamaño', () => {
    const rgb = new Uint8Array([0, 0, 0, 100, 100, 100, 200, 200, 200, 255, 255, 255])   // 4×1
    expect([...reducirRgb(rgb, 4, 1, 2, 1)]).toEqual([50, 50, 50, 228, 228, 228])
    expect(reducirRgb(rgb, 4, 1, 4, 1)).toBe(rgb)
  })
})

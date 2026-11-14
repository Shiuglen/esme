import { describe, expect, it } from 'vitest'
import { UMBRAL_WER, numeroEnPalabras, palabras, vozCumple, wer } from './wer'

describe('palabras normalizadas', () => {
  it('quita mayúsculas, tildes y signos', () => {
    expect(palabras('¡Hola, Mamá! ¿Qué tal?')).toEqual(['hola', 'mama', 'que', 'tal'])
  })
  it('pasa las cifras pequeñas a palabras y deja las grandes', () => {
    expect(palabras('Tengo 3 gatos y 45 peces')).toEqual(['tengo', 'tres', 'gatos', 'y', 'cuarenta', 'y', 'cinco', 'peces'])
    expect(palabras('cuesta 1.500 euros')).toEqual(['cuesta', '1500', 'euros'])
  })
  it('numeroEnPalabras de 0 a 100', () => {
    expect(numeroEnPalabras(0)).toBe('cero')
    expect(numeroEnPalabras(21)).toBe('veintiuno')
    expect(numeroEnPalabras(30)).toBe('treinta')
    expect(numeroEnPalabras(99)).toBe('noventa y nueve')
    expect(numeroEnPalabras(100)).toBe('cien')
    expect(numeroEnPalabras(101)).toBeNull()
  })
})

describe('WER', () => {
  it('cero si dice lo mismo aunque cambien tildes, signos y cifras', () => {
    expect(wer('Hay 3 manzanas rojas.', 'hay tres manzanas rojas').wer).toBe(0)
    expect(wer('Una canción pequeña', 'una cancion pequena').wer).toBe(0)
  })
  it('cuenta cambiadas, que faltan y de más', () => {
    const c = wer('el perro come pan', 'el gato come pan con leche')
    expect(c).toMatchObject({ sustituciones: 1, borradas: 0, insertadas: 2, referencia: 4 })
    expect(c.wer).toBeCloseTo(3 / 4)
    const b = wer('uno dos tres cuatro', 'uno cuatro')
    expect(b).toMatchObject({ borradas: 2, sustituciones: 0, insertadas: 0 })
    expect(b.wer).toBe(0.5)
  })
  it('sin texto pedido: 0 si no se oye nada, 1 si se oye algo', () => {
    expect(wer('', '').wer).toBe(0)
    expect(wer('', 'hola').wer).toBe(1)
  })
  it('cumple con WER ≤ 10 % justo en el borde, no por encima', () => {
    const diez = 'a b c d e f g h i j'
    expect(vozCumple(wer(diez, 'a b c d e f g h i x'))).toBe(true)   // 1 de 10: el borde cuenta
    expect(vozCumple(wer(diez, 'a b c d e f g h x x'))).toBe(false)
    expect(UMBRAL_WER).toBe(0.1)
  })
})

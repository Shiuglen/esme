import { describe, expect, it } from 'vitest'
import { dolares, estadoDe, fraseDe, sumar } from './recibo'

const ok = { que: 'Formato', ok: true, detalle: 'PNG de 10×10.' }
const mal = { que: 'Lista', ok: false, detalle: 'Faltan los gatos.' }
const sin = { que: 'Juez', ok: null, detalle: 'no hay otra IA con visión' }

describe('el recibo de un medio', () => {
  it('verificado solo si todas pasan; nunca con cero comprobaciones', () => {
    expect(estadoDe([ok, ok])).toBe('verificado')
    expect(estadoDe([])).toBe('sin-pruebas')
    expect(fraseDe([])).toMatch(/nada/)
  })
  it('una que falla manda sobre una que no se pudo hacer', () => {
    expect(estadoDe([ok, sin, mal])).toBe('falla')
    expect(fraseDe([ok, sin, mal])).toMatch(/Faltan los gatos/)
  })
  it('sin-pruebas dice el porqué', () => {
    expect(estadoDe([ok, sin])).toBe('sin-pruebas')
    expect(fraseDe([ok, sin])).toMatch(/no hay otra IA con visión/)
  })
  it('las cuentas: lo desconocido no se suma como cero', () => {
    expect(sumar(0.01, 0.02)).toBeCloseTo(0.03)
    expect(sumar(0.01, null)).toBeNull()
    expect(dolares(null)).toBe('precio desconocido')
    expect(dolares(0)).toBe('gratis')
    expect(dolares(0.04)).toBe('0,04 $')
    expect(dolares(0.003)).toBe('0,0030 $')
  })
})

import { describe, expect, it } from 'vitest'
import { aLaHora, durante, enCuanto } from './plazo'

const MIN = 60_000, H = 60 * MIN, DIA = 24 * H
// jueves 12-nov-2026, 12:00 en Madrid (UTC+1)
const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const Z = 'Europe/Madrid'

describe('cuánto falta y a qué hora', () => {
  it('dice lo que falta con la finura que importa', () => {
    expect(enCuanto(20_000)).toBe('en menos de un minuto')
    expect(enCuanto(14 * MIN)).toBe('en 14 min')
    expect(enCuanto(2 * H + 14 * MIN)).toBe('en 2 h 14 min')
    expect(enCuanto(3 * H)).toBe('en 3 h')
    expect(enCuanto(DIA + 2 * H)).toBe('en 1 día')
    expect(enCuanto(3 * DIA)).toBe('en 3 días')
  })
  it('redondea hacia arriba: nunca promete que falta menos de lo que falta', () => {
    expect(enCuanto(14 * MIN + 1)).toBe('en 15 min')
  })
  it('dice la hora según lo lejos que quede', () => {
    expect(aLaHora(AHORA + 5 * H, AHORA, Z)).toBe('a las 17:00')
    expect(aLaHora(AHORA + 21 * H, AHORA, Z)).toBe('mañana a las 9:00')
    expect(aLaHora(AHORA + 4 * DIA - 3 * H, AHORA, Z)).toBe('el lunes a las 9:00')
    expect(aLaHora(AHORA + 21 * DIA, AHORA, Z)).toBe('el 3 dic')
  })

  it('y lo que dura, sin el «en»: para decir cuánto antes o cuánto después', () => {
    expect(durante(20_000)).toBe('menos de un minuto')
    expect(durante(10 * MIN)).toBe('10 min')
    expect(durante(2 * H + 5 * MIN)).toBe('2 h 5 min')
    expect(durante(2 * DIA)).toBe('2 días')
  })
})

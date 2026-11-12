// El ritmo de una ventana: a este paso, ¿llegas a la renovación o tocas el tope antes?
import { describe, expect, it } from 'vitest'
import { ritmoDe, ritmoQueAprieta } from './ritmo'
import type { Lectura, Ventana } from './ventanas'

const H = 3_600_000
const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const v = (clase: Ventana['clase'], usado: number | null, renueva: number | null, agotada = false): Ventana => ({ clase, usado, renueva, agotada })
const cerca = (a: number | null | undefined, b: number) => expect(Math.abs((a ?? NaN) - b)).toBeLessThan(1000)

describe('el ritmo de una ventana', () => {
  it('si a este paso no llegas, dice cuándo tocas el tope', () => {
    // ventana de 5 h, van 3 h y llevas el 62 %: al renovarse irías por el 103 %
    const r = ritmoDe(v('5h', 62, AHORA + 2 * H), AHORA)
    expect(r?.clase).toBe('5h')
    expect(r?.alRenovar).toBeCloseTo(103.33, 1)
    // lo que queda (38) al paso que llevas (62 en 3 h): 1 h 50 min
    cerca(r?.tope, AHORA + (38 / 62) * 3 * H)
    expect(r!.tope!).toBeLessThan(r!.renueva)
  })
  it('si llegas, no hay tope y dice con cuánto llegarías', () => {
    const r = ritmoDe(v('5h', 30, AHORA + 2 * H), AHORA)
    expect(r?.alRenovar).toBeCloseTo(50, 5)
    expect(r?.tope).toBeNull()
  })
  it('llegar justo al 100 es llegar', () => {
    expect(ritmoDe(v('5h', 60, AHORA + 2 * H), AHORA)?.tope).toBeNull()
  })
  it('un arranque fuerte no es un ritmo: con la ventana recién empezada no prevé', () => {
    // van 20 min de 5 h
    expect(ritmoDe(v('5h', 12, AHORA + 4 * H + 40 * 60_000), AHORA)).toBeNull()
    // media hora ya vale
    expect(ritmoDe(v('5h', 12, AHORA + 4.5 * H), AHORA)).not.toBeNull()
  })
  it('con tan poco gastado que manda el redondeo, no prevé', () => {
    expect(ritmoDe(v('5h', 4, AHORA + 2 * H), AHORA)).toBeNull()
    expect(ritmoDe(v('5h', 5, AHORA + 2 * H), AHORA)).not.toBeNull()
  })
  it('sin dato no se inventa: sin porcentaje, sin hora, ya renovada o ya agotada', () => {
    expect(ritmoDe(v('5h', null, AHORA + 2 * H), AHORA)).toBeNull()
    expect(ritmoDe(v('5h', 62, null), AHORA)).toBeNull()
    expect(ritmoDe(v('5h', 62, AHORA - 1), AHORA)).toBeNull()
    expect(ritmoDe(v('5h', 100, AHORA + 2 * H, true), AHORA)).toBeNull()
  })
  it('una ventana ya gastada entera no se prevé, aunque su programa no la marque agotada (sigue con uso extra)', () => {
    expect(ritmoDe(v('5h', 100, AHORA + 2 * H), AHORA)).toBeNull()
    expect(ritmoDe(v('5h', 99, AHORA + 2 * H), AHORA)?.tope).toBeGreaterThan(AHORA)
  })
  it('una ventana sin duración fija (el mes, un límite sin nombre) no se prevé', () => {
    expect(ritmoDe(v('mes', 62, AHORA + 200 * H), AHORA)).toBeNull()
    expect(ritmoDe(v('limite', 62, AHORA + 2 * H), AHORA)).toBeNull()
  })
  it('una hora de renovación más lejana que lo que dura la ventana no cuadra, y no se prevé', () => {
    expect(ritmoDe(v('5h', 62, AHORA + 6 * H), AHORA)).toBeNull()
  })
  it('si te quedas parado, el paso baja solo: la misma lectura, más tarde, asusta menos', () => {
    const renueva = AHORA + 2 * H
    const antes = ritmoDe(v('5h', 62, renueva), AHORA)!
    const luego = ritmoDe(v('5h', 62, renueva), AHORA + H)!
    expect(luego.alRenovar).toBeLessThan(antes.alRenovar)
    expect(luego.tope).toBeNull()
  })
  it('la semana se mide igual, y no se prevé hasta que pasa un día entero', () => {
    // van 2 días de 7 y llevas el 38 %: al renovarse, el 133 %
    const r = ritmoDe(v('semana', 38, AHORA + 5 * 24 * H), AHORA)
    expect(r?.alRenovar).toBeCloseTo(133, 0)
    cerca(r?.tope, AHORA + (62 / 38) * 48 * H)
    // van 20 h: una jornada no es una semana
    expect(ritmoDe(v('semana', 20, AHORA + (168 - 20) * H), AHORA)).toBeNull()
  })
  it('gastado el 100 sin que el proveedor haya cortado todavía: el tope es ahora', () => {
    cerca(ritmoDe(v('5h', 100, AHORA + 2 * H), AHORA)?.tope, AHORA)
  })
})

describe('el ritmo que aprieta de una lectura', () => {
  const lectura = (...ventanas: Ventana[]): Lectura => ({ ventanas, leido: AHORA - 60_000, fuente: 'Claude Code' })
  it('de las ventanas que no llegan, la que antes toca el tope', () => {
    const r = ritmoQueAprieta(lectura(v('semana', 38, AHORA + 5 * 24 * H), v('5h', 62, AHORA + 2 * H)), AHORA)
    expect(r?.clase).toBe('5h')
  })
  it('si todas llegan, ninguna aprieta', () => {
    expect(ritmoQueAprieta(lectura(v('semana', 10, AHORA + 5 * 24 * H), v('5h', 30, AHORA + 2 * H)), AHORA)).toBeNull()
    expect(ritmoQueAprieta(undefined, AHORA)).toBeNull()
  })
})

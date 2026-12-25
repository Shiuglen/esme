import { describe, it, expect } from 'vitest'
import { evaluarTopes, gastoDeTarea, inicios, pasaTopeTarea, sumarGasto, type Topes } from './gasto'
import type { Consumo } from '../uso/registro'

// Las 12:00 del 14 de noviembre en el reloj local: el día empieza a las 00:00 y el mes el día 1.
const AHORA = new Date(2026, 10, 14, 12, 0, 0).getTime()
const { dia, mes } = inicios(AHORA)
const PRECIO = { coste: { entrada: 1, salida: 2 } }   // 1 $ y 2 $ por millón de fichas
const precio = () => PRECIO as never
const consumo = (ts: number, usd: number, tarea?: string): Consumo =>
  ({ ts, proveedor: 'p', modelo: 'm', entrada: 0, salida: 0, origen: 'taller', costeDirecto: { cantidad: usd, moneda: 'USD' }, ...(tarea ? { tarea } : {}) })
const TOPES: Topes = { personaDia: 10, personaMes: 100, aviso: 0.8, alLlegar: 'bloquear' }

describe('sumarGasto', () => {
  it('suma hoy y este mes por separado; lo del mes pasado y lo del futuro no cuentan', () => {
    const g = sumarGasto([consumo(dia + 1000, 3), consumo(mes + 1000, 5), consumo(mes - 1, 50), consumo(AHORA + 60_000, 7)], precio, AHORA)
    expect(g).toEqual({ dia: 3, mes: 8 })
  })
  it('sin coste del proveedor, usa el precio del catálogo', () => {
    const c: Consumo = { ts: dia + 1, proveedor: 'p', modelo: 'm', entrada: 1_000_000, salida: 1_000_000, origen: 'chat' }
    expect(sumarGasto([c], precio, AHORA)).toEqual({ dia: 3, mes: 3 })
  })
  it('lo que no es un número (o es negativo) no suma', () => {
    expect(sumarGasto([consumo(dia + 1, -4), consumo(dia + 2, Number.NaN)], precio, AHORA)).toEqual({ dia: 0, mes: 0 })
  })
  it('el gasto de una tarea son solo sus turnos', () => {
    expect(gastoDeTarea([consumo(dia, 1, 'a'), consumo(dia, 2, 'b'), consumo(dia, 0.5, 'a')], 'a', precio)).toBe(1.5)
  })
})

describe('evaluarTopes: avisa al 80 % y bloquea al 100 %', () => {
  it('por debajo del aviso, bien', () => {
    expect(evaluarTopes({ dia: 7.99, mes: 10 }, TOPES)).toEqual({ estado: 'ok' })
  })
  it('al 80 % del día, avisa sin bloquear', () => {
    expect(evaluarTopes({ dia: 8, mes: 10 }, TOPES)).toMatchObject({ estado: 'aviso', periodo: 'dia', bloquea: false })
  })
  it('al 100 % del día, bloquea', () => {
    expect(evaluarTopes({ dia: 10, mes: 10 }, TOPES)).toMatchObject({ estado: 'tope', periodo: 'dia', bloquea: true, gastado: 10, tope: 10 })
  })
  it('al 100 % con «avisar», llega al tope pero no bloquea', () => {
    expect(evaluarTopes({ dia: 12, mes: 10 }, { ...TOPES, alLlegar: 'avisar' })).toMatchObject({ estado: 'tope', bloquea: false })
  })
  it('el mes manda cuando es lo peor', () => {
    expect(evaluarTopes({ dia: 1, mes: 100 }, TOPES)).toMatchObject({ estado: 'tope', periodo: 'mes' })
    expect(evaluarTopes({ dia: 8.5, mes: 100 }, TOPES)).toMatchObject({ estado: 'tope', periodo: 'mes' })
  })
  it('la fracción de aviso es configurable', () => {
    expect(evaluarTopes({ dia: 5, mes: 0 }, { ...TOPES, aviso: 0.5 })).toMatchObject({ estado: 'aviso' })
  })
  it('sin topes, nada que decir; un tope de 0 lo pasa cualquier gasto', () => {
    expect(evaluarTopes({ dia: 1e6, mes: 1e6 }, { aviso: 0.8, alLlegar: 'bloquear' })).toEqual({ estado: 'ok' })
    expect(evaluarTopes({ dia: 0.01, mes: 0.01 }, { personaDia: 0, aviso: 0.8, alLlegar: 'bloquear' })).toMatchObject({ estado: 'tope', bloquea: true })
  })
  it('el tope por tarea se pasa al superarlo, no al igualarlo; sin estimación no se sabe', () => {
    expect(pasaTopeTarea(2, { tarea: 2 })).toBe(false)
    expect(pasaTopeTarea(2.01, { tarea: 2 })).toBe(true)
    expect(pasaTopeTarea(null, { tarea: 2 })).toBe(false)
    expect(pasaTopeTarea(5, {})).toBe(false)
  })
})

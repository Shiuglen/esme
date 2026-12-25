import { describe, expect, it } from 'vitest'
import { analizar, igualQue, recalcular, redondear, type Libro, type Resultado, type Valor } from './formulas'

/** Una hoja «H» con las celdas dadas: un texto que empieza por «=» es fórmula. */
const libro = (hojas: Record<string, Record<string, Valor | string>>): Libro => ({
  hojas: Object.fromEntries(Object.entries(hojas).map(([h, cs]) => [h, Object.fromEntries(Object.entries(cs).map(([d, v]) =>
    [d, typeof v === 'string' && v.startsWith('=') ? { formula: v.slice(1) } : { valor: v as Valor }]))])),
})
const calc = (formula: string, celdas: Record<string, Valor | string> = {}): Resultado =>
  recalcular(libro({ H: { ...celdas, Z99: '=' + formula } })).get('H!Z99')!
const valor = (formula: string, celdas: Record<string, Valor | string> = {}): Valor => {
  const r = calc(formula, celdas)
  if (r.tipo !== 'valor') throw new Error(`esperaba un valor y salió ${JSON.stringify(r)}`)
  return r.valor
}

describe('precedencia (la de Excel)', () => {
  it('* antes que +, paréntesis primero', () => {
    expect(valor('1+2*3')).toBe(7)
    expect(valor('(1+2)*3')).toBe(9)
    expect(valor('10-4-3')).toBe(3)        // de izquierda a derecha
    expect(valor('2^3^2')).toBe(64)        // Excel: también de izquierda a derecha
  })
  it('el menos unario va antes que ^: -2^2 es 4', () => { expect(valor('-2^2')).toBe(4) })
  it('% y & y las comparaciones', () => {
    expect(valor('50%*10')).toBe(5)
    expect(valor('1+1&"x"')).toBe('2x')
    expect(valor('1+1=2')).toBe(true)
    expect(valor('"abc"="ABC"')).toBe(true)
    expect(valor('"b">"a"')).toBe(true)
    expect(valor('3<>3')).toBe(false)
    expect(valor('"9">10')).toBe(true)     // el texto va después de los números
  })
})

describe('referencias y rangos', () => {
  it('celdas, vacías como 0 y $ absolutos', () => {
    expect(valor('A1+$B$1+C1', { A1: 2, B1: 3 })).toBe(5)
  })
  it('SUM sobre un rango: el texto no suma', () => {
    expect(valor('SUM(A1:A4)', { A1: 1, A2: 2, A3: 'x', A4: 4 })).toBe(7)
    expect(valor('SUM(A1:B2)', { A1: 1, A2: 2, B1: 10, B2: 20 })).toBe(33)
  })
  it('fórmulas que dependen de fórmulas', () => {
    expect(valor('A3*2', { A1: 1, A2: 2, A3: '=SUM(A1:A2)' })).toBe(6)
  })
  it('columnas enteras', () => { expect(valor('SUM(A:A)', { A1: 1, A2: 2, A7: 3 })).toBe(6) })
  it('entre hojas, con y sin comillas', () => {
    const r = recalcular(libro({ Ventas: { A1: 10, A2: 5 }, 'Mi resumen': { B1: '=SUM(Ventas!A1:A2)*2', B2: "='Mi resumen'!B1+1" } }))
    expect(r.get('Mi resumen!B1')).toEqual({ tipo: 'valor', valor: 30 })
    expect(r.get('Mi resumen!B2')).toEqual({ tipo: 'valor', valor: 31 })
  })
  it('una hoja que no existe es #REF!', () => { expect(valor('Nada!A1+1')).toEqual({ error: '#REF!' }) })
  it('#REF! escrito en la fórmula (lo que deja Excel al borrar) viaja', () => { expect(valor('SUM(1,#REF!)')).toEqual({ error: '#REF!' }) })
})

describe('errores', () => {
  it('división por cero', () => {
    expect(valor('1/0')).toEqual({ error: '#DIV/0!' })
    expect(valor('A1/A2', { A1: 3 })).toEqual({ error: '#DIV/0!' })
    expect(valor('AVERAGE(A1:A2)')).toEqual({ error: '#DIV/0!' })
  })
  it('el error viaja por las fórmulas y IFERROR lo para', () => {
    expect(valor('A1+1', { A1: '=1/0' })).toEqual({ error: '#DIV/0!' })
    expect(valor('IFERROR(A1,0)', { A1: '=1/0' })).toBe(0)
  })
  it('un nombre de función que no existe es #NAME?', () => { expect(valor('SUMA(1,2)')).toEqual({ error: '#NAME?' }) })
  it('texto en aritmética es #VALUE!', () => { expect(valor('"a"+1')).toEqual({ error: '#VALUE!' }) })
})

describe('circulares', () => {
  it('A1→B1→A1: las dos salen circulares, y lo que depende de ellas también', () => {
    const r = recalcular(libro({ H: { A1: '=B1+1', B1: '=A1*2', C1: '=A1+5', D1: '=1+1' } }))
    expect(r.get('H!A1')?.tipo).toBe('circular')
    expect(r.get('H!B1')?.tipo).toBe('circular')
    expect(r.get('H!C1')?.tipo).toBe('circular')
    expect(r.get('H!D1')).toEqual({ tipo: 'valor', valor: 2 })
  })
  it('una celda que se suma a sí misma', () => {
    expect(recalcular(libro({ H: { A1: 1, A3: '=SUM(A1:A3)' } })).get('H!A3')?.tipo).toBe('circular')
  })
})

describe('funciones', () => {
  const c = { A1: 4, A2: 8, A3: 'texto', A4: true, A5: -3 }
  it('AVERAGE, MIN, MAX, COUNT, COUNTA', () => {
    expect(valor('AVERAGE(A1:A2)', c)).toBe(6)
    expect(valor('MIN(A1:A5)', c)).toBe(-3)
    expect(valor('MAX(A1:A5,20)', c)).toBe(20)
    expect(valor('COUNT(A1:A6)', c)).toBe(3)
    expect(valor('COUNTA(A1:A6)', c)).toBe(5)
  })
  it('IF perezoso, AND, OR, NOT', () => {
    expect(valor('IF(A1>3,"alto","bajo")', c)).toBe('alto')
    expect(valor('IF(A1>5,1/0,7)', c)).toBe(7)
    expect(valor('IF(FALSE,1)')).toBe(false)
    expect(valor('AND(A1>3,A2>3)', c)).toBe(true)
    expect(valor('OR(A1>30,A2>30)', c)).toBe(false)
    expect(valor('NOT(A1>3)', c)).toBe(false)
  })
  it('ROUND aleja la mitad del cero y no se traga la coma flotante', () => {
    expect(valor('ROUND(2.675,2)')).toBe(2.68)
    expect(valor('ROUND(1.005,2)')).toBe(1.01)   // 1.005*100 es 100.4999… en coma flotante
    expect(valor('ROUND(-2.5,0)')).toBe(-3)
    expect(valor('ROUND(1234.5,-2)')).toBe(1200)
    expect(redondear(0.5, 0)).toBe(1)
    expect(valor('ABS(-3.5)')).toBe(3.5)
  })
  it('SUMIF y COUNTIF con criterios', () => {
    const v = { A1: 'norte', A2: 'sur', A3: 'Norte', A4: 'este', B1: 10, B2: 20, B3: 30, B4: 40 }
    expect(valor('SUMIF(A1:A4,"norte",B1:B4)', v)).toBe(40)
    expect(valor('SUMIF(B1:B4,">15")', v)).toBe(90)
    expect(valor('COUNTIF(B1:B4,"<=20")', v)).toBe(2)
    expect(valor('COUNTIF(A1:A4,"<>sur")', v)).toBe(3)
    expect(valor('COUNTIF(A1:A4,"*e")', v)).toBe(3)
    expect(valor('COUNTIF(A1:A4,"s?r")', v)).toBe(1)
    expect(valor('COUNTIF(B1:B4,30)', v)).toBe(1)
  })
  it('CONCAT y &, también con el prefijo _xlfn. que Excel escribe en el fichero', () => {
    expect(valor('CONCAT("a",A1,"-",B1)', { A1: 1.5, B1: true })).toBe('a1.5-TRUE')
    expect(valor('_xlfn.CONCAT(A1:A2)', { A1: 'x', A2: 'y' })).toBe('xy')
    expect(valor('0.1+0.2&""')).toBe('0.3')
  })
})

describe('lo que no sabe, lo dice', () => {
  it('una función real que no recalcula sale «sin comprobar», y lo que depende de ella también', () => {
    const r = recalcular(libro({ H: { A1: '=VLOOKUP(1,B1:C2,2,FALSE)', A2: '=A1+1', A3: '=1+1' } }))
    expect(r.get('H!A1')).toMatchObject({ tipo: 'sin-comprobar', motivo: expect.stringContaining('VLOOKUP') })
    expect(r.get('H!A2')).toMatchObject({ tipo: 'sin-comprobar', motivo: expect.stringContaining('H!A1') })
    expect(r.get('H!A3')).toEqual({ tipo: 'valor', valor: 2 })
  })
  it('IFERROR no tapa lo que no sabe', () => { expect(calc('IFERROR(VLOOKUP(1,A1:B2,2),0)').tipo).toBe('sin-comprobar') })
  it('una fórmula que no se puede leer', () => { expect(calc('SUM(1,').tipo).toBe('sin-comprobar') })
  it('LOG10( es una función, no la celda LOG10', () => { expect(calc('LOG10(100)')).toMatchObject({ tipo: 'sin-comprobar' }) })
  it('analizar entiende el = de delante', () => { expect(analizar('=1')).toEqual({ t: 'num', v: 1 }) })
})

describe('igualQue', () => {
  it('números con tolerancia, texto exacto', () => {
    expect(igualQue(0.1 + 0.2, 0.3)).toBe(true)
    expect(igualQue(100, 101)).toBe(false)
    expect(igualQue('a', 'a')).toBe(true)
    expect(igualQue({ error: '#DIV/0!' }, 0)).toBe(false)
  })
})

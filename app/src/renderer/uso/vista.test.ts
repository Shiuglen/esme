import { describe, expect, it } from 'vitest'
import { diasSeguidos, parteReleer, rejillaActividad, releerDeTodo } from './vista'

const d = (s: string) => new Date(`${s}T12:00:00`)

describe('diasSeguidos', () => {
  it('rellena los días sin datos con cero y acaba hoy', () => {
    const r = diasSeguidos([{ dia: '2026-10-10', costeUSD: 1, tokens: 100 }], d('2026-10-12'), 3)
    expect(r.map((x) => x.dia)).toEqual(['2026-10-10', '2026-10-11', '2026-10-12'])
    expect(r.map((x) => x.tokens)).toEqual([100, 0, 0])
  })
})

describe('rejillaActividad', () => {
  it('semanas completas que empiezan en lunes, con hoy dentro y el futuro marcado', () => {
    const g = rejillaActividad([], d('2026-10-12'), 4)   // 12-oct-2026 es lunes
    expect(g).toHaveLength(4)
    expect(g.every((s) => s.length === 7)).toBe(true)
    expect(g[3][0].dia).toBe('2026-10-12')
    expect(g[3][1].futuro).toBe(true)
  })
  it('niveles 0..4 por cuantiles; sin actividad, nivel 0', () => {
    const datos = [10, 20, 30, 40, 1000].map((t, i) => ({ dia: `2026-10-0${i + 5}`, costeUSD: 0, tokens: t }))
    const g = rejillaActividad(datos, d('2026-10-12'), 2).flat()
    const nivel = (dia: string) => g.find((c) => c.dia === dia)!.nivel
    expect(nivel('2026-10-12')).toBe(0)
    expect(nivel('2026-10-09')).toBe(4)
    expect(nivel('2026-10-05')).toBeGreaterThanOrEqual(1)
  })
})

describe('parteReleer', () => {
  it('dice qué parte del peso fue releer', () => {
    expect(parteReleer({ peso: 1_400, releer: 1_000, conCache: true })).toEqual({ fraccion: 1_000 / 1_400, texto: '71 % releer' })
    expect(parteReleer({ peso: 500, releer: 0, conCache: true }).texto).toBe('0 % releer')   // lo contó, y fue nada
  })
  it('sin dato de caché, o sin peso, no inventa un 0 %', () => {
    expect(parteReleer({ peso: 150, releer: 0, conCache: false })).toEqual({ fraccion: null, texto: 'sin dato de relectura' })
    expect(parteReleer({ peso: 0, releer: 0, conCache: true }).fraccion).toBeNull()
  })
  it('nunca se sale de 0 a 100 %', () => expect(parteReleer({ peso: 10, releer: 25, conCache: true }).fraccion).toBe(1))
})

describe('releerDeTodo', () => {
  it('solo cuentan los proveedores que traen el dato', () => {
    const filas = [{ peso: 1_600, releer: 1_100, conCache: true }, { peso: 1_500, releer: 0, conCache: false }]
    expect(releerDeTodo(filas)).toEqual({ fraccion: 1_100 / 1_600, texto: '69 % releer' })   // con los dos sería un 35 % falso
  })
  it('si ninguno lo trae, sin dato', () => expect(releerDeTodo([{ peso: 9, releer: 0, conCache: false }]).fraccion).toBeNull())
})

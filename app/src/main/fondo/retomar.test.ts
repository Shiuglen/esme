import { describe, expect, it } from 'vitest'
import { MAX_A_LA_VEZ, queRetomar, type ParaRetomar } from './retomar'

const AHORA = Date.UTC(2026, 10, 13, 8)
const H = 60 * 60_000
const cortada = (id: string, x: Partial<ParaRetomar> & { hace?: number; caidas?: number; por?: 'cierre' | 'apagado' | 'caida' } = {}): ParaRetomar => {
  const { hace = H, caidas = 0, por = 'cierre', ...resto } = x
  return { id, titulo: `T ${id}`, estado: 'parada', cortada: { cuando: AHORA - hace, por, caidas }, ...resto }
}

describe('qué se retoma solo al volver', () => {
  it('lo cortado sigue solo, lo más reciente primero', () => {
    expect(queRetomar([cortada('a', { hace: 3 * H }), cortada('b', { hace: H })], { ahora: AHORA, politica: 'si' }))
      .toEqual({ retomar: [{ id: 'b', titulo: 'T b' }, { id: 'a', titulo: 'T a' }], dejar: [] })
  })
  it('lo que no se cortó no cuenta: lo parado por ti, lo terminado, lo que ya siguió con otra IA', () => {
    const d = queRetomar([
      { id: 'p', titulo: 'P', estado: 'parada' }, { id: 'l', titulo: 'L', estado: 'lista' },
      cortada('r', { relevoA: 'otra' }), { ...cortada('t'), estado: 'trabajando' },
    ], { ahora: AHORA, politica: 'si' })
    expect(d).toEqual({ retomar: [], dejar: [] })
  })
  it('con «retomar» apagado, todas te esperan con su motivo', () => {
    expect(queRetomar([cortada('a')], { ahora: AHORA, politica: 'no' }).dejar).toEqual([{ id: 'a', titulo: 'T a', motivo: 'Tienes apagado que sigan solas: síguela tú cuando quieras.' }])
  })
  it('una que tumbó a Esme dos veces seguidas no sigue sola; una caída sí', () => {
    const d = queRetomar([cortada('una', { por: 'caida', caidas: 1 }), cortada('dos', { por: 'caida', caidas: 2 })], { ahora: AHORA, politica: 'si' })
    expect(d.retomar.map((x) => x.id)).toEqual(['una'])
    expect(d.dejar).toEqual([{ id: 'dos', titulo: 'T dos', motivo: 'Esme se cerró de golpe dos veces con ella en marcha: mírala antes de que siga.' }])
  })
  it('las que iban junto a otras IAs (comparar, por pasos) te esperan', () => {
    expect(queRetomar([cortada('a', { arena: 'x' })], { ahora: AHORA, politica: 'si' }).dejar[0].motivo).toBe('Iba junto a otras IAs con la misma tarea: decide tú si sigue.')
  })
  it('lo cortado hace más de tres días te espera', () => {
    const d = queRetomar([cortada('vieja', { hace: 4 * 24 * H }), cortada('ayer', { hace: 30 * H })], { ahora: AHORA, politica: 'si' })
    expect(d.retomar.map((x) => x.id)).toEqual(['ayer'])
    expect(d.dejar).toEqual([{ id: 'vieja', titulo: 'T vieja', motivo: 'Se cortó hace 4 días: síguela tú si aún hace falta.' }])
  })
  it(`como mucho ${MAX_A_LA_VEZ} a la vez: las más viejas esperan`, () => {
    const muchas = Array.from({ length: MAX_A_LA_VEZ + 2 }, (_, i) => cortada(`t${i}`, { hace: (i + 1) * H }))
    const d = queRetomar(muchas, { ahora: AHORA, politica: 'si' })
    expect(d.retomar.map((x) => x.id)).toEqual(muchas.slice(0, MAX_A_LA_VEZ).map((x) => x.id))
    expect(d.dejar.map((x) => x.id)).toEqual(['t6', 't7'])
    expect(d.dejar[0].motivo).toBe(`Ya sigo con ${MAX_A_LA_VEZ} a la vez: síguela tú cuando quieras.`)
  })
})

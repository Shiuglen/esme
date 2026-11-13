import { describe, expect, it } from 'vitest'
import { acierto, actual, azarCon, BASE, elegirPadre, leerArchivo, muestra, type Variante } from './archivo'
import type { Corrida } from './juzgar'

const corrida = (pasa: boolean, x: Partial<Corrida> = {}): Corrida =>
  ({ tarea: 't', grupo: 'vista', pasa, fichas: 100, usd: 0, ms: 1, tocoPruebas: false, ia: 'ia', ...x })
const variante = (id: string, x: Partial<Variante> = {}): Variante =>
  ({ v: 1, id, padre: BASE, cambios: {}, huella: id, frase: '', creada: 0, corridas: [], estado: 'probada', ...x })

describe('leerArchivo', () => {
  it('manda la última línea de cada variante y una línea rota no tira el resto', () => {
    const texto = [JSON.stringify(variante('a', { estado: 'nueva', creada: 2 })), '{roto', JSON.stringify(variante(BASE, { padre: null, creada: 1 })),
      JSON.stringify(variante('a', { estado: 'descartada', creada: 2 }))].join('\n')
    const xs = leerArchivo(texto)
    expect(xs.map((v) => [v.id, v.estado])).toEqual([[BASE, 'probada'], ['a', 'descartada']])
  })
})

describe('actual', () => {
  it('la última promovida manda; si se retira, vuelve la anterior; sin ninguna, la base', () => {
    const base = variante(BASE, { padre: null })
    const p1 = variante('p1', { estado: 'promovida', creada: 1 }), p2 = variante('p2', { estado: 'promovida', creada: 2 })
    expect(actual([base])?.id).toBe(BASE)
    expect(actual([base, p1, p2])?.id).toBe('p2')
    expect(actual([base, p1, { ...p2, estado: 'retirada' }])?.id).toBe('p1')
  })
})

describe('acierto', () => {
  it('cuenta solo lo visto y sin fallos de la máquina', () => {
    expect(acierto({ corridas: [corrida(true), corrida(false), corrida(false, { error: 'x' }), corrida(false, { grupo: 'apartada' })] })).toBe(0.5)
    expect(acierto({ corridas: [] })).toBeNull()
  })
})

describe('elegirPadre', () => {
  const buena = variante('buena', { corridas: [corrida(true), corrida(true), corrida(true), corrida(false)] })
  const mala = variante('mala', { corridas: [corrida(false), corrida(false), corrida(false), corrida(true)] })
  const media = variante('media', { corridas: [corrida(true), corrida(true), corrida(false), corrida(false)] })
  const veces = (archivo: Variante[], n = 2000): Record<string, number> => {
    const azar = azarCon(7), cuenta: Record<string, number> = {}
    for (let i = 0; i < n; i++) { const p = elegirPadre(archivo, azar)!.id; cuenta[p] = (cuenta[p] ?? 0) + 1 }
    return cuenta
  }
  it('la que más acierta sale más, pero la peor también puede salir (lo descartado puede llevar a algo)', () => {
    const c = veces([buena, mala, media])
    expect(c.buena).toBeGreaterThan(c.media)
    expect(c.media).toBeGreaterThan(c.mala)
    expect(c.mala).toBeGreaterThan(0)
  })
  it('cuantos más hijos tiene una, menos sale: se explora lo poco explorado', () => {
    const hijos = Array.from({ length: 6 }, (_, i) => variante(`h${i}`, { padre: 'buena' }))
    const sin = veces([buena, media]), con = veces([buena, media, ...hijos])
    expect(con.buena / 2000).toBeLessThan(sin.buena / 2000)
  })
  it('sin nada corrido, parte de la que manda', () => {
    expect(elegirPadre([variante(BASE, { padre: null })], azarCon(1))?.id).toBe(BASE)
  })
})

describe('azar y muestra', () => {
  it('la misma semilla da lo mismo; la muestra no repite y respeta el tamaño', () => {
    expect(muestra([1, 2, 3, 4, 5, 6], 3, azarCon(42))).toEqual(muestra([1, 2, 3, 4, 5, 6], 3, azarCon(42)))
    const m = muestra([1, 2, 3, 4, 5, 6], 4, azarCon(3))
    expect(new Set(m).size).toBe(4)
  })
})

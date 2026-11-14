import { describe, expect, it } from 'vitest'
import { acierto, actual, azarCon, BASE, conciliar, contiene, deEstaBase, elegirPadre, leerArchivo, lineaDe, muestra, vetados, type Variante } from './archivo'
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
  it('lo que se escribe con lineaDe se vuelve a leer igual, una variante por línea', () => {
    const a = variante('a', { cambios: { 'propio.lineas': 400 }, frase: 'Lee de 400 en 400\nlíneas' }), b = variante('b', { creada: 1 })
    const texto = lineaDe(a) + lineaDe(b)
    expect(texto.split('\n')).toHaveLength(3)
    expect(leerArchivo(texto)).toEqual([a, b])
  })
})

describe('deEstaBase', () => {
  it('deja lo que se probó contra la configuración de serie de ahora (y la base, solo si es la de ahora)', () => {
    const xs = [variante(BASE, { padre: null, huella: 'h1' }), variante('a', { base: 'h1' }), variante('b', { base: 'h0' }), variante('c')]
    expect(deEstaBase(xs, 'h1').map((v) => v.id)).toEqual([BASE, 'a', 'c'])
    expect(deEstaBase(xs, 'h0').map((v) => v.id)).toEqual(['b', 'c'])
  })
})

describe('lo que deshiciste', () => {
  it('contiene: cada gen con el mismo valor; lo vacío no está dentro de nada', () => {
    expect(contiene({ 'propio.lineas': 1000, 'propio.pasos': 30 }, { 'propio.lineas': 1000 })).toBe(true)
    expect(contiene({ 'propio.lineas': 1000 }, { 'propio.lineas': 1000 })).toBe(true)
    expect(contiene({ 'propio.lineas': 1250 }, { 'propio.lineas': 1000 })).toBe(false)
    expect(contiene({ 'propio.pasos': 30 }, { 'propio.lineas': 1000 })).toBe(false)
    expect(contiene({ 'propio.lineas': 1000 }, { 'propio.lineas': 1000, 'propio.pasos': 30 })).toBe(false)
    expect(contiene({ 'propio.lineas': 1000 }, {})).toBe(false)
  })
  it('vetados: los cambios de lo retirado, y de nada más', () => {
    const xs = [variante('r', { estado: 'retirada', cambios: { 'propio.lineas': 1000 } }), variante('d', { estado: 'descartada', cambios: { 'propio.pasos': 30 } }),
      variante('p', { estado: 'promovida', cambios: { 'propio.salida': 9000 } })]
    expect(vetados(xs)).toEqual([{ 'propio.lineas': 1000 }])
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
  it('lo que deshiciste no es padre de nada, ni lo que lo lleva dentro', () => {
    const retirada = { ...buena, id: 'retirada', estado: 'retirada' as const, cambios: { 'propio.lineas': 1000 } }
    const hija = { ...buena, id: 'hija', padre: 'retirada', estado: 'descartada' as const, cambios: { 'propio.lineas': 1000, 'propio.pasos': 30 } }
    const otra = { ...mala, id: 'otra', cambios: { 'propio.lineas': 1250 } }
    const c = veces([retirada, hija, otra, media])
    expect(Object.keys(c).sort()).toEqual(['media', 'otra'])
    // si todo lo corrido está vetado, se parte de la que manda
    expect(elegirPadre([variante(BASE, { padre: null }), retirada, hija], azarCon(1))?.id).toBe(BASE)
  })
})

describe('conciliar', () => {
  const base = variante(BASE, { padre: null, huella: 'h-base', base: 'h-base' })
  const p1 = variante('p1', { estado: 'promovida', creada: 1, huella: 'h-1', base: 'h-base', cambios: { 'propio.lineas': 1000 }, frase: 'Lee de 1.000 en 1.000' })
  const p2 = variante('p2', { estado: 'promovida', creada: 2, huella: 'h-2', base: 'h-base', padre: 'p1', cambios: { 'propio.lineas': 1000, 'propio.pasos': 30 } })
  const o = (activa: { huella: string; cambios: Record<string, unknown>; frase: string } | null) => ({ huellaBase: 'h-base', activa, ahora: 5_000 })
  const de = (v: Variante) => ({ huella: v.huella, cambios: v.cambios, frase: v.frase })

  it('si manda lo que el archivo dice, no cambia nada', () => {
    expect(conciliar([base, p1, p2], o(de(p2)))).toEqual([])
    expect(conciliar([base], o(null))).toEqual([])
    expect(conciliar([], o(null))).toEqual([])
  })
  it('deshiciste la última mejora: queda retirada y vuelve a mandar la anterior', () => {
    const cambiadas = conciliar([base, p1, p2], o(de(p1)))
    expect(cambiadas.map((v) => [v.id, v.estado])).toEqual([['p2', 'retirada']])
    expect(cambiadas[0].motivo).toMatch(/deshiciste/)
  })
  it('deshiciste todas: quedan retiradas y manda la base', () => {
    expect(conciliar([base, p1, p2], o(null)).map((v) => [v.id, v.estado])).toEqual([['p2', 'retirada'], ['p1', 'retirada']])
  })
  it('lo que estaba a medias y lleva dentro lo que deshiciste se descarta; lo demás sigue', () => {
    const hija = variante('hija', { estado: 'nueva', creada: 3, base: 'h-base', padre: 'p1', cambios: { 'propio.lineas': 1000, 'propio.salida': 9000 } })
    const ajena = variante('ajena', { estado: 'nueva', creada: 3, base: 'h-base', cambios: { 'propio.salida': 9000 } })
    const c1 = conciliar([base, p1, hija], o(null))
    expect(c1.map((v) => [v.id, v.estado])).toEqual([['p1', 'retirada'], ['hija', 'descartada']])
    expect(c1[1].motivo).toMatch(/deshiciste/)
    expect(conciliar([base, p1, ajena], o(null)).map((v) => v.id)).toEqual(['p1'])
    // también lo que se retiró otra noche: una nueva que lo lleve dentro no sigue
    expect(conciliar([base, { ...p1, estado: 'retirada' }, hija], o(null)).map((v) => [v.id, v.estado])).toEqual([['hija', 'descartada']])
  })
  it('manda algo que el archivo no conoce: entra como la que elegiste tú, y es la que manda', () => {
    const tuya = { huella: 'h-tuya', cambios: { 'propio.salida': 9000 }, frase: 'Guarda 9.000 letras de cada salida' }
    const cambiadas = conciliar([base, p1], o(tuya))
    expect(cambiadas.map((v) => [v.id, v.estado])).toEqual([['p1', 'retirada'], ['tuya-3uw', 'promovida']])
    expect(cambiadas[1]).toMatchObject({ padre: null, cambios: tuya.cambios, huella: 'h-tuya', base: 'h-base', frase: tuya.frase, creada: 5_000, corridas: [] })
    expect(actual([base, ...cambiadas])?.id).toBe('tuya-3uw')
  })
  it('manda una que el archivo ya conocía sin promover: se promueve esa, con lo que ya corrió', () => {
    const vieja = variante('vieja', { estado: 'retirada', creada: 1, huella: 'h-v', base: 'h-base', cambios: { 'propio.pasos': 30 }, corridas: [corrida(true)] })
    const cambiadas = conciliar([base, vieja], o({ huella: 'h-v', cambios: vieja.cambios, frase: 'x' }))
    expect(cambiadas).toEqual([{ ...vieja, estado: 'promovida', motivo: 'la elegiste tú' }])
  })
  it('lo de otra configuración de serie no se toca', () => {
    const deAntes = variante('antes', { estado: 'promovida', creada: 1, huella: 'h-a', base: 'h-vieja' })
    expect(conciliar([base, deAntes], o(null))).toEqual([])
  })
})

describe('azar y muestra', () => {
  it('la misma semilla da lo mismo; la muestra no repite y respeta el tamaño', () => {
    expect(muestra([1, 2, 3, 4, 5, 6], 3, azarCon(42))).toEqual(muestra([1, 2, 3, 4, 5, 6], 3, azarCon(42)))
    const m = muestra([1, 2, 3, 4, 5, 6], 4, azarCon(3))
    expect(new Set(m).size).toBe(4)
  })
})

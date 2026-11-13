import { describe, expect, it } from 'vitest'
import { CURVA_COSTE_VACIA, curvaCosteDe, fichas, inicioDe, medir, usd } from './curva-coste'
import type { Resultado } from './resultados'

const DIA = 86_400_000
const T0 = new Date(2026, 10, 2, 12).getTime()   // lunes 2-nov-2026, mediodía
let n = 0
const res = (p: Partial<Resultado> = {}): Resultado => ({
  v: 1, tarea: `t${n++}`, titulo: 'x', tipo: 'arreglar', inicio: T0, fin: T0, ms: 60_000,
  motor: 'claude-code', motorNombre: 'Claude', modelo: 'Haiku', proveedor: 'claude', forma: 'suscripcion',
  estado: 'verificado', turnos: 1, ficheros: 1, fichas: { entrada: 1000, salida: 100, cacheLectura: 10_000, cacheEscritura: 0 }, coste: 0.1,
  ...p,
})

describe('medir un grupo de tareas', () => {
  it('lo que costaron las que fallaron se reparte entre las que salieron bien', () => {
    const m = medir([res({ coste: 0.1 }), res({ coste: 0.1, estado: 'falla' }), res({ coste: 0.1, estado: 'verificado' })])
    expect(m).toMatchObject({ tareas: 3, comprobadas: 2 })
    expect(m.coste).toBeCloseTo(0.3)
    expect(m.porComprobado).toBeCloseTo(0.15)
    expect(m.costePorTarea).toBeCloseTo(0.1)
  })
  it('si de una no se sabe el coste, el del grupo tampoco; el peso sí', () => {
    const m = medir([res({ coste: 0.1 }), res({ coste: null })])
    expect(m.coste).toBeNull()
    expect(m.porComprobado).toBeNull()
    expect(m.pesoPorComprobado).toBeGreaterThan(0)
  })
  it('sin ninguna comprobada, no hay coste por resultado comprobado', () => {
    expect(medir([res({ estado: 'falla' })]).porComprobado).toBeNull()
  })
})

describe('la curva que baja', () => {
  it('compara las primeras tareas con las últimas y dice por qué bajó', () => {
    const rs = [
      res({ fin: T0, coste: 0.2 }), res({ fin: T0 + 1, coste: 0.2, estado: 'falla' }),
      res({ fin: T0 + 2 * DIA, coste: 0.05 }), res({ fin: T0 + 3 * DIA, coste: 0.05 }),
    ]
    const c = curvaCosteDe(rs, { ahora: T0 + 4 * DIA })
    const l = c.tipos[0]
    expect(l.tipo).toBe('arreglar')
    expect(l.unidad).toBe('usd')
    expect(l.antes?.porComprobado).toBeCloseTo(0.4)
    expect(l.ahora?.porComprobado).toBeCloseTo(0.05)
    expect(l.cambio).toBeCloseTo(-0.875)
    expect(l.frase).toBe('Arreglar: de 0,40 $ a 0,05 $ por resultado comprobado (−88 %): cada tarea cuesta un 75 % menos y salen bien 10 de cada 10 (antes 5).')
  })
  it('un punto por día con tareas; por semana si lo medido pasa de tres semanas', () => {
    const rs = [res({ fin: T0 }), res({ fin: T0 + 1000 }), res({ fin: T0 + DIA })]
    const c = curvaCosteDe(rs, { ahora: T0 + 2 * DIA })
    expect(c.paso).toBe('dia')
    expect(c.todas.puntos.map((p) => [p.desde, p.tareas])).toEqual([[inicioDe(T0, 'dia'), 2], [inicioDe(T0 + DIA, 'dia'), 1]])
    expect(curvaCosteDe(rs, { ahora: T0 + 30 * DIA }).paso).toBe('semana')
  })
  it('la semana empieza el lunes', () => {
    expect(new Date(inicioDe(T0 + 3 * DIA, 'semana')).getDay()).toBe(1)
    expect(inicioDe(T0 + 6 * DIA, 'semana')).toBe(inicioDe(T0, 'semana'))
  })
  it('con el coste de alguna sin saber, la línea va en peso', () => {
    const rs = [res({ coste: null }), res({ coste: null }), res({ coste: null }), res({ coste: null })]
    const l = curvaCosteDe(rs, { ahora: T0 }).todas
    expect(l.unidad).toBe('peso')
    expect(l.frase).toContain('fichas por resultado comprobado')
  })
  it('con pocas tareas lo dice, sin inventar una curva', () => {
    const l = curvaCosteDe([res(), res()], { ahora: T0 }).todas
    expect(l.antes).toBeNull()
    expect(l.frase).toBe('Todas: 2 tareas por ahora; la curva sale a partir de 4.')
  })
  it('si al principio no salía ninguna, lo dice en vez de dar un porcentaje', () => {
    const rs = [res({ fin: 1, estado: 'falla' }), res({ fin: 2, estado: 'falla' }), res({ fin: 3 }), res({ fin: 4 })]
    expect(curvaCosteDe(rs, { ahora: T0 }).todas.frase).toBe('Todas: al principio no salía ninguna comprobada; en las últimas 2, 0,10 $ por resultado comprobado.')
  })
  it('los tipos van por número de tareas, y un relevo cuenta una vez', () => {
    const a = res({ tarea: 'a', tipo: 'escribir', estado: 'error' })
    const rs = [a, res({ tarea: 'b', tipo: 'escribir', relevoDe: 'a' }), res({ tipo: 'investigar' }), res({ tipo: 'investigar' })]
    const c = curvaCosteDe(rs, { ahora: T0 })
    expect(c.tipos.map((l) => [l.tipo, l.total.tareas])).toEqual([['investigar', 2], ['escribir', 1]])
    expect(c.todas.total.tareas).toBe(3)
  })
  it('vacía, sin tareas', () => {
    expect(CURVA_COSTE_VACIA.tipos).toEqual([])
    expect(CURVA_COSTE_VACIA.todas.frase).toBe('Todas: aún no hay tareas.')
  })
})

describe('las cifras como se leen', () => {
  it.each([[0.001, 'menos de 1 céntimo'], [0.04, '0,04 $'], [1.2, '1,20 $']])('%s USD es «%s»', (x, s) => { expect(usd(x)).toBe(s) })
  it.each([[850, '850 fichas'], [210_400, '210 mil fichas'], [1_240_000, '1,2 M de fichas']])('%s es «%s»', (x, s) => { expect(fichas(x)).toBe(s) })
})

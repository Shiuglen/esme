import { describe, expect, it } from 'vitest'
import type { TareaTaller } from '../lib/bridge'
import { escalaDe, finalDe, lineaDelCarril, marcasDe, partituraDe } from './carriles'

const MIN = 60_000
const AHORA = Date.UTC(2026, 10, 13, 3, 0)
const t = (o: Partial<TareaTaller> & { id: string }): TareaTaller => ({
  titulo: o.id, texto: '', motor: 'claude', motorNombre: 'Claude Code', carpeta: null, estado: 'lista', copia: null,
  inicio: AHORA - 30 * MIN, turnos: 1, modelo: null, ...o,
} as TareaTaller)

describe('la partitura: cada encargo es un carril en el tiempo', () => {
  it('un relevo sigue en el mismo carril: el tramo de cada IA y el salto entre ellas', () => {
    const p = partituraDe([
      t({ id: 'a', motor: 'claude', inicio: AHORA - 40 * MIN, fin: AHORA - 25 * MIN, estado: 'error', relevoA: 'b' }),
      t({ id: 'b', motor: 'gemini', motorNombre: 'Gemini CLI', inicio: AHORA - 25 * MIN, estado: 'trabajando', relevoDe: 'a' }),
    ], AHORA)
    expect(p.filas).toHaveLength(1)
    const [f] = p.filas
    expect(f.abrir).toBe('b')
    expect(f.tramos.map((x) => [x.id, x.ia.id, x.desde, x.hasta])).toEqual([
      ['a', 'claude', AHORA - 40 * MIN, AHORA - 25 * MIN], ['b', 'gemini', AHORA - 25 * MIN, AHORA],
    ])
    expect(f.final).toBe('trabajando')
  })
  it('lo que te necesita va arriba, luego lo que trabaja y lo que espera tu revisión; lo demás, por reciente', () => {
    const p = partituraDe([
      t({ id: 'vieja', fin: AHORA - 20 * MIN }),
      t({ id: 'trabaja', estado: 'trabajando' }),
      t({ id: 'revisar', fin: AHORA - 5 * MIN, cambios: { ficheros: 1, lista: [] } as unknown as TareaTaller['cambios'], copia: { destino: '/x' } as TareaTaller['copia'] }),
      t({ id: 'permiso', estado: 'esperando' }),
      t({ id: 'reciente', fin: AHORA - 2 * MIN }),
    ], AHORA)
    expect(p.filas.map((f) => f.abrir)).toEqual(['permiso', 'trabaja', 'revisar', 'reciente', 'vieja'])
  })
  it('varios futuros del mismo encargo van juntos, con los apartados marcados', () => {
    const p = partituraDe([
      t({ id: 'f1', arena: 'x', motor: 'claude', recibo: { estado: 'verificado' } as TareaTaller['recibo'], fin: AHORA - MIN }),
      t({ id: 'otra', fin: AHORA }),
      t({ id: 'f2', arena: 'x', motor: 'gemini', apartada: true, fin: AHORA - MIN }),
    ], AHORA)
    expect(p.filas.map((f) => [f.abrir, f.arena ?? null])).toEqual([['otra', null], ['f1', 'x'], ['f2', 'x']])
    expect(p.filas[2].tramos[0].apartada).toBe(true)
  })
  it('el final de cada carril: el sello de su prueba, su permiso o su fallo', () => {
    expect(finalDe(t({ id: 'x', estado: 'esperando' }))).toBe('te-necesita')
    expect(finalDe(t({ id: 'x', estado: 'error' }))).toBe('fallo')
    expect(finalDe(t({ id: 'x', recibo: { estado: 'verificado' } as TareaTaller['recibo'] }))).toBe('comprobado')
    expect(finalDe(t({ id: 'x', recibo: { estado: 'falla' } as TareaTaller['recibo'] }))).toBe('falla')
    expect(finalDe(t({ id: 'x', aplicada: { cuando: 1 } as TareaTaller['aplicada'] }))).toBe('aplicada')
    expect(finalDe(t({ id: 'x', estado: 'parada' }))).toBe('parada')
    expect(finalDe(t({ id: 'x' }))).toBe('terminada')
  })
  it('la ventana cubre lo que se ve, nunca menos de 10 minutos, y no pasa de ahora', () => {
    const p = partituraDe([t({ id: 'a', inicio: AHORA - 3 * MIN, fin: AHORA - MIN })], AHORA)
    expect(p.hasta).toBe(AHORA)
    expect(p.hasta - p.desde).toBeGreaterThanOrEqual(10 * MIN)
    expect(p.desde).toBeLessThanOrEqual(AHORA - 3 * MIN)
  })
  it('se queda con los carriles que caben; lo que falta, contado', () => {
    const p = partituraDe(Array.from({ length: 12 }, (_, i) => t({ id: `t${i}`, fin: AHORA - i * MIN })), AHORA, { max: 8 })
    expect(p.filas).toHaveLength(8)
    expect(p.fuera).toBe(4)
  })
  it('nunca parte por la mitad los futuros de un encargo: entran todos o ninguno', () => {
    const viejas = Array.from({ length: 7 }, (_, i) => t({ id: `t${i}`, fin: AHORA - (i + 1) * MIN }))
    const futuros = ['f1', 'f2', 'f3'].map((id, i) => t({ id, arena: 'x', estado: 'parada', apartada: i > 0 ? true : undefined, fin: AHORA - 20 * MIN } as Partial<TareaTaller> & { id: string }))
    const p = partituraDe([...viejas, ...futuros], AHORA, { max: 8 })
    const deLaArena = p.filas.filter((f) => f.arena === 'x').length
    expect([0, 3]).toContain(deLaArena)
    expect(p.filas.length + p.fuera).toBe(10)
  })
  it('sin tareas no hay partitura', () => {
    expect(partituraDe([], AHORA).filas).toEqual([])
  })
})

describe('el tiempo de la partitura: lo reciente tiene sitio, lo de hace horas se comprime', () => {
  it('va de 0 (lo más viejo que se ve) a 100 (ahora), siempre hacia delante', () => {
    const x = escalaDe(AHORA - 26 * 60 * MIN, AHORA)
    expect(x(AHORA - 26 * 60 * MIN)).toBeCloseTo(0)
    expect(x(AHORA)).toBeCloseTo(100)
    expect(x(AHORA - 99 * 60 * MIN)).toBe(0)   // antes de la ventana, pegado al borde
    expect(x(AHORA + MIN)).toBe(100)           // nada pasa de ahora
    const ts = [26 * 60, 3 * 60, 60, 15, 5, 1, 0].map((m) => x(AHORA - m * MIN))
    expect(ts).toEqual([...ts].sort((a, b) => a - b))
  })
  it('cinco minutos de ahora ocupan más que cinco minutos de hace una hora', () => {
    const x = escalaDe(AHORA - 26 * 60 * MIN, AHORA)
    expect(x(AHORA) - x(AHORA - 5 * MIN)).toBeGreaterThan(5 * (x(AHORA - 60 * MIN) - x(AHORA - 65 * MIN)))
    // y una tarea de hace un día no aplasta a las de ahora: la última hora se lleva casi la mitad del carril
    expect(100 - x(AHORA - 60 * MIN)).toBeGreaterThan(40)
  })
  it('las marcas dicen cuánto hace, sin pisarse, y no salen de la ventana', () => {
    const x = escalaDe(AHORA - 26 * 60 * MIN, AHORA)
    const m = marcasDe(AHORA - 26 * 60 * MIN, AHORA, x)
    expect(m.length).toBeGreaterThanOrEqual(3)
    for (const a of m) { expect(a.texto).toMatch(/^hace \d+ (min|h|días?)$/); expect(a.x).toBeGreaterThan(0); expect(a.x).toBeLessThan(100) }
    const xs = [...m.map((a) => a.x), 100].sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(11)
    expect(m.map((a) => a.texto)).toContain('hace 1 h')
  })
  it('en una ventana corta, las marcas son de minutos', () => {
    const m = marcasDe(AHORA - 12 * MIN, AHORA, escalaDe(AHORA - 12 * MIN, AHORA))
    expect(m.length).toBeGreaterThanOrEqual(1)
    for (const a of m) expect(a.texto).toMatch(/min$/)
  })
  it('la partitura trae su escala, y una tarea de ayer no aplasta a las de ahora', () => {
    const p = partituraDe([t({ id: 'vieja', estado: 'parada', inicio: AHORA - 26 * 60 * MIN, fin: AHORA - 25 * 60 * MIN }), t({ id: 'ahora', estado: 'trabajando', inicio: AHORA - 4 * MIN })], AHORA)
    const f = p.filas.find((y) => y.abrir === 'ahora')!
    expect(p.x(f.tramos[0].hasta) - p.x(f.tramos[0].desde)).toBeGreaterThan(10)
    expect(p.marcas.every((a) => a.x === p.x(a.t))).toBe(true)
  })
})

describe('la línea de cada carril: una frase con la IA de sujeto, sin «·»', () => {
  const fila = (o: Partial<TareaTaller> & { id: string }) => partituraDe([t(o)], AHORA).filas[0]
  it('lo que trabaja, lo que te necesita y lo comprobado', () => {
    expect(lineaDelCarril(fila({ id: 'a', motor: 'gemini', motorNombre: 'Gemini CLI', estado: 'trabajando', inicio: AHORA - 14 * MIN }), undefined, 0, false)).toBe('Gemini lleva 14 min trabajando')
    expect(lineaDelCarril(fila({ id: 'b', estado: 'esperando' }), 'Pide permiso: `git push`', 0, false)).toBe('Claude pide permiso: `git push`')
    expect(lineaDelCarril(fila({ id: 'c', estado: 'error', error: 'x' }), undefined, 0, false)).toBe('Claude no pudo seguir')
  })
  it('un relevo dice quién sigue y tras quién', () => {
    const p = partituraDe([
      t({ id: 'a', motor: 'claude', inicio: AHORA - 52 * MIN, fin: AHORA - 25 * MIN, estado: 'error', relevoA: 'b' }),
      t({ id: 'b', motor: 'qwen-code', motorNombre: 'Qwen Code', inicio: AHORA - 25 * MIN, estado: 'trabajando', relevoDe: 'a' }),
    ], AHORA)
    expect(lineaDelCarril(p.filas[0], undefined, 0, false)).toBe('Qwen, tras Claude, lleva 52 min trabajando')
  })
  it('los futuros: el primero dice cuántos corrieron; el apartado, que Esme lo paró', () => {
    const p = partituraDe([
      t({ id: 'c', arena: 'x', fin: AHORA - 3 * MIN, inicio: AHORA - 10 * MIN, recibo: { estado: 'verificado' } as TareaTaller['recibo'] }),
      t({ id: 'g', arena: 'x', motor: 'gemini', motorNombre: 'Gemini CLI', estado: 'parada', apartada: true, fin: AHORA - 3 * MIN }),
    ], AHORA)
    const [c, g] = [p.filas.find((f) => f.abrir === 'c')!, p.filas.find((f) => f.abrir === 'g')!]
    expect(lineaDelCarril(c, undefined, 2, false)).toBe('Claude pasó su comprobación en 7 min; eran 2 a la vez')
    expect(lineaDelCarril(g, undefined, 2, true)).toBe('Esme la apartó: otra pasó antes')
    expect(lineaDelCarril(g, undefined, 2, false)).toBe('Esme apartó a Gemini: otra pasó antes')
  })
})

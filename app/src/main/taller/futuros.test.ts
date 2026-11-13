import { describe, expect, it } from 'vitest'
import { clasificarFuturos, elegirFuturos, planFuturos, repartir, type TareaFutura } from './futuros'
import { planDeVuelo } from './plan-vuelo'
import { juntarFuturos, resultadoDe, type Resultado } from './resultados'
import type { OpcionConfig } from '../motores/sesion-acp'

const CLAUDE: OpcionConfig = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'Por defecto' }, { id: 'claude-haiku', nombre: 'Haiku' }, { id: 'claude-sonnet', nombre: 'Sonnet' }, { id: 'claude-opus', nombre: 'Opus' }] }
const m = (id: string, opcionModelo?: OpcionConfig) => ({ id, nombre: id, ...(opcionModelo ? { opcionModelo } : {}) })

describe('quién va a cada futuro', () => {
  it('uno por proveedor distinto, en el orden dado, con su modelo de siempre', () => {
    const fs = elegirFuturos([m('claude-code', CLAUDE), m('claude'), m('codex'), m('gemini')], 3)
    expect(fs.map((f) => [f.motor, f.modelo])).toEqual([['claude-code', null], ['codex', null], ['gemini', null]])
    expect(fs[0].porque).toContain('elegiría Esme')
  })
  it('si no hay tantos proveedores, los que faltan salen de los modelos del primero, de punta a punta', () => {
    expect(elegirFuturos([m('claude-code', CLAUDE)], 3).map((f) => f.modeloId)).toEqual(['claude-haiku', 'claude-sonnet', 'claude-opus'])
    expect(elegirFuturos([m('claude-code', CLAUDE)], 2).map((f) => f.modelo)).toEqual(['Haiku', 'Opus'])
    const dos = elegirFuturos([m('codex'), m('claude-code', CLAUDE)], 3)
    expect(dos.map((f) => [f.motor, f.modelo])).toEqual([['codex', null], ['claude-code', 'Haiku'], ['claude-code', 'Opus']])
  })
  it('sin otro proveedor ni modelos que ordenar, sale uno solo: quien llama decide', () => {
    expect(elegirFuturos([m('codex')], 3)).toHaveLength(1)
    expect(elegirFuturos([], 3)).toEqual([])
  })
  it('entre 2 y 3, aunque pidan más o menos', () => {
    expect(elegirFuturos([m('a'), m('b'), m('c'), m('d')], 9)).toHaveLength(3)
    expect(elegirFuturos([m('a'), m('b'), m('c')], 1)).toHaveLength(2)
  })
  it('repartir toma las puntas', () => {
    const ps = [{ id: 'a', nombre: 'A', nivel: 'bajo' as const }, { id: 'b', nombre: 'B', nivel: 'medio' as const }, { id: 'c', nombre: 'C', nivel: 'alto' as const }]
    expect(repartir(ps, 2).map((p) => p.id)).toEqual(['a', 'c'])
    expect(repartir(ps, 5).map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(repartir(ps, 1).map((p) => p.id)).toEqual(['a'])
  })
})

const tarea = (p: Partial<TareaFutura> = {}): TareaFutura => ({
  id: 't', titulo: 'x', texto: 'Arregla el login', motor: 'claude-code', motorNombre: 'Claude', modelo: 'Haiku', estado: 'lista', inicio: 0, fin: 60_000,
  turnos: 1, trabajoMs: 60_000, cambios: { ficheros: 1 }, recibo: { estado: 'verificado' }, arena: 'futuros:a',
  uso: { entrada: 1000, salida: 100, pensamiento: 0, coste: { cantidad: 0.02, moneda: 'USD' } }, ...p,
})

describe('cómo van los futuros', () => {
  it('arriba la que pasó; entre las que pasaron, la más barata; lo que falla, abajo', () => {
    const f = clasificarFuturos('futuros:a', [
      tarea({ id: 'cara', modelo: 'Opus', uso: { entrada: 1, salida: 1, pensamiento: 0, coste: { cantidad: 0.09, moneda: 'USD' } } }),
      tarea({ id: 'falla', motor: 'codex', motorNombre: 'Codex', modelo: null, recibo: { estado: 'falla' } }),
      tarea({ id: 'barata' }),
      tarea({ id: 'otra', arena: 'futuros:b' }),
    ], 100_000)
    expect(f.futuros.map((x) => [x.tarea, x.escalon])).toEqual([['barata', 'comprobada'], ['cara', 'comprobada'], ['falla', 'falla']])
    expect(f.arriba).toBe('barata')
    expect(f.decidido).toBe(true)
    expect(f.coste).toBeCloseTo(0.13)
    expect(f.frase).toBe('Arriba, Haiku: de las 2 que pasaron la comprobación, es la que menos costó (0,02 $). Una no salió bien.')
  })
  it('mientras trabajan no hay nada decidido, y sin pruebas que correr eliges tú', () => {
    const f = clasificarFuturos('futuros:a', [tarea({ id: 'w', estado: 'trabajando' }), tarea({ id: 'texto', recibo: { estado: 'texto' }, modelo: 'Sonnet' })], 0)
    expect(f.arriba).toBe('texto')
    expect(f.decidido).toBe(false)
    expect(f.frase).toBe('Arriba, Sonnet, la que terminó por menos; aquí no hay pruebas que correr, así que eliges tú. Una sigue trabajando.')
  })
  it('las que Esme paró porque otra ya pasaba no cuentan como fallo', () => {
    const f = clasificarFuturos('futuros:a', [tarea({ id: 'ok' }), tarea({ id: 'p', estado: 'parada', apartada: true }), tarea({ id: 'q', estado: 'parada', apartada: true })], 0)
    expect(f.futuros.map((x) => x.escalon)).toEqual(['comprobada', 'apartada', 'apartada'])
    expect(f.frase).toBe('Arriba, Haiku: es la única que pasó la comprobación (0,02 $). Esme paró las otras 2: ya tenías una que pasa.')
  })
  it('si ninguna sale, lo dice y no pone a nadie arriba', () => {
    const f = clasificarFuturos('futuros:a', [tarea({ id: 'e', estado: 'error' }), tarea({ id: 'f', recibo: { estado: 'falla' } })], 0)
    expect(f.arriba).toBeNull()
    expect(f.frase).toBe('2 no salieron bien. Puedes probar con otras IAs.')
  })
})

describe('el plan del conjunto', () => {
  const plan = (motor: string, modelo: string | null, comprobar = true) => planDeVuelo({ id: motor, ahora: 0, texto: 'Arregla el login', motor: { id: motor, nombre: motor },
    ...(modelo ? { config: { model: modelo } } : {}), comprobar: comprobar ? { orden: 'npm test', carpeta: '.' } : null, resultados: [] })
  it('tarda lo de la más lenta, cuesta lo de todas, y dice la probabilidad de que al menos una pase', () => {
    const ps = [plan('a', null), plan('b', null)]
    const p = planFuturos(ps, [])
    expect(p.tiempo.hi).toBe(Math.max(ps[0].tiempo.hi, ps[1].tiempo.hi))
    expect(p.alMenosUna).toBeCloseTo(0.75)   // sin medidas, media y media cada una
    expect(p.confianza).toBe('supuesto')
    expect(p.frase).toContain('2 IAs a la vez (a y b)')
    expect(p.frase).toContain('75 % de que al menos una pase npm test (un supuesto)')
  })
  it('con lo medido, la probabilidad sale de lo que pasó cada una en tareas del mismo tipo', () => {
    const r = (motor: string, estado: 'verificado' | 'falla'): Resultado => ({ ...resultadoDe(tarea({ motor, modelo: null, recibo: { estado } }), 0), motor })
    const rs = [r('a', 'verificado'), r('a', 'verificado'), r('b', 'falla'), r('b', 'falla')]
    const p = planFuturos([plan('a', null), plan('b', null)], rs)
    // a: (2+1)/(2+2) = 0,75; b: (0+1)/(2+2) = 0,25 → 1 − 0,25·0,75
    expect(p.alMenosUna).toBeCloseTo(1 - 0.25 * 0.75)
    expect(p.confianza).toBe('medida')
  })
  it('sin pruebas, las comparas tú', () => {
    expect(planFuturos([plan('a', null, false), plan('b', null, false)], []).alMenosUna).toBeNull()
  })
})

describe('para la curva, unos futuros son una sola tarea', () => {
  it('cuesta lo de todos, tarda lo del más lento y sale como el que te quedaste', () => {
    const a = { ...resultadoDe(tarea({ id: 'a', trabajoMs: 30_000 }), 0), aplicada: true as const }
    const b = resultadoDe(tarea({ id: 'b', motor: 'codex', recibo: { estado: 'falla' }, trabajoMs: 90_000 }), 0)
    const sola = resultadoDe(tarea({ id: 'sola', arena: undefined }), 0)
    const rs = juntarFuturos([a, b, sola])
    expect(rs).toHaveLength(2)
    const g = rs.find((r) => r.tarea === 'futuros:a')!
    expect(g).toMatchObject({ estado: 'verificado', aplicada: true, motor: 'claude-code', ms: 90_000, turnos: 2 })
    expect(g.coste).toBeCloseTo(0.04)
  })
})

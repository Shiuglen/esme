import { describe, expect, it } from 'vitest'
import type { TareaBanco } from '../banco/banco'
import { BASE, type Variante } from './archivo'
import type { Corrida } from './juzgar'
import { CRIBA, ordenDeTareas, unaNoche, type Dependencias } from './noche'

const tarea = (id: string, grupo: 'vista' | 'apartada'): TareaBanco => ({
  id, commit: 'a'.repeat(40), fecha: '2026-11-13', titulo: id, encargo: id, tipo: 'arreglar', lenguaje: 'ts', grupo,
  pruebas: ['app/src/x.test.ts'], f2p: ['x'], total: 1, sesion: null, tamano: { lineas: 10, ficheros: 1 },
})
const TAREAS = [...Array.from({ length: 10 }, (_, i) => tarea(`v${i}`, 'vista')), ...Array.from({ length: 5 }, (_, i) => tarea(`a${i}`, 'apartada'))]
const IA = 'openrouter/qwen:free'

/** Una noche de prueba: `rinde(variante, tarea)` dice qué da cada corrida. Guarda lo que se guardó y lo que se activó. */
function montar(rinde: (v: Variante, t: TareaBanco) => Partial<Corrida>, x: Partial<Dependencias> = {}) {
  const guardadas: Variante[] = [], activadas: string[] = [], corridas: string[] = []
  let reloj = 1_000
  const d: Dependencias = {
    archivo: [], tareas: TAREAS, ia: IA, huellaBase: 'h-base', semilla: 1, tope: { corridas: 100 },
    proponer: async () => ({ cambios: { 'escalera.umbral': 0.25 }, huella: 'h-1', frase: 'Empieza por el modelo ligero más a menudo' }),
    correr: async (v, t) => { corridas.push(`${v.id}:${t.id}`); return { tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 10, tocoPruebas: false, ia: IA, ...rinde(v, t) } },
    activar: async (v) => { activadas.push(v.id) },
    guardar: (v) => { guardadas.push(v) },
    ahora: () => reloj++,
    ...x,
  }
  return { d, guardadas, activadas, corridas }
}
const ultima = (gs: Variante[], id: string) => [...gs].reverse().find((v) => v.id === id)!

describe('ordenDeTareas', () => {
  it('criba de vistas, el resto de vistas y al final las apartadas; siempre igual para la misma retadora', () => {
    const { orden, tramos } = ordenDeTareas('v1', TAREAS)
    expect(tramos).toEqual([CRIBA, 10, 15])
    expect(orden.slice(0, 10).every((t) => t.grupo === 'vista')).toBe(true)
    expect(orden.slice(10).every((t) => t.grupo === 'apartada')).toBe(true)
    expect(ordenDeTareas('v1', TAREAS).orden.map((t) => t.id)).toEqual(orden.map((t) => t.id))
  })
})

describe('unaNoche', () => {
  it('una variante que ahorra de verdad, también en lo apartado, se promueve y se activa', async () => {
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('promovida')
    expect(m.activadas).toHaveLength(1)
    expect(ultima(m.guardadas, r.variante!).estado).toBe('promovida')
    expect(r.frase).toMatch(/me he mejorado/)
    expect(r.corridas).toBe(30)
  })
  it('si pierde en la criba se descarta ahí y no gasta más corridas', async () => {
    const m = montar((v, t) => ({ pasa: v.id === BASE || t.id === 'nunca' }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('descartada')
    expect(r.corridas).toBe(CRIBA * 2)
    expect(m.activadas).toEqual([])
  })
  it('gana en lo visto y pierde en lo apartado: descartada, nunca activada', async () => {
    const m = montar((v, t) => ({ fichas: v.id === BASE ? 1000 : 600, pasa: v.id === BASE || t.grupo === 'vista' }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('descartada')
    expect(r.frase).toMatch(/apartado/)
    expect(m.activadas).toEqual([])
  })
  it('con el tope de la noche se guarda lo hecho y la noche siguiente sigue con la misma retadora, sin repetir', async () => {
    const m1 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { tope: { corridas: 8 } })
    const r1 = await unaNoche(m1.d)
    expect(r1.resultado).toBe('a-medias')
    const archivo = [...new Map(m1.guardadas.map((v) => [v.id, v])).values()]
    const m2 = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo, semilla: 99, proponer: async () => { throw new Error('no debería proponer') } })
    const r2 = await unaNoche(m2.d)
    expect(r2.resultado).toBe('promovida')
    expect(r2.variante).toBe(r1.variante)
    expect(m1.corridas.length + m2.corridas.length).toBe(30)
    expect(new Set([...m1.corridas, ...m2.corridas]).size).toBe(30)
  })
  it('si una corrida costó dinero, la noche para y lo dice', async () => {
    const m = montar((v, t) => ({ usd: t.id === 'v0' || t.id === 'v1' || t.id === 'v2' ? 0.01 : 0 }))
    const r = await unaNoche(m.d)
    expect(r.resultado).toBe('gasto')
    expect(r.frase).toMatch(/no gasta tu dinero/)
  })
  it('lo que ya se probó no se vuelve a probar', async () => {
    const ya: Variante = { v: 1, id: 'vieja', padre: BASE, cambios: {}, huella: 'h-1', frase: 'Lo mismo', creada: 1, corridas: [], estado: 'descartada' }
    const m = montar(() => ({}), { archivo: [ya] })
    expect((await unaNoche(m.d)).resultado).toBe('repetida')
    expect(m.corridas).toEqual([])
  })
  it('la que manda reutiliza lo que ya corrió con la misma IA', async () => {
    const base: Variante = { v: 1, id: BASE, padre: null, cambios: {}, huella: 'h-base', frase: '', creada: 0, estado: 'probada',
      corridas: TAREAS.map((t) => ({ tarea: t.id, grupo: t.grupo, pasa: true, fichas: 1000, usd: 0, ms: 1, tocoPruebas: false, ia: IA })) }
    const m = montar((v) => ({ fichas: v.id === BASE ? 1000 : 600 }), { archivo: [base] })
    await unaNoche(m.d)
    expect(m.corridas.every((c) => !c.startsWith(`${BASE}:`))).toBe(true)
  })
  it('para cuando se le pide (la persona volvió)', async () => {
    let n = 0
    const m = montar(() => ({}), { parar: () => ++n > 3 })
    expect((await unaNoche(m.d)).resultado).toBe('a-medias')
  })
})

import { describe, expect, it } from 'vitest'
import { juzgar, medir, MARGEN, type Corrida } from './juzgar'

const c = (tarea: string, grupo: 'vista' | 'apartada', pasa: boolean, fichas: number, x: Partial<Corrida> = {}): Corrida =>
  ({ tarea, grupo, pasa, fichas, usd: 0, ms: 1000, tocoPruebas: false, ia: 'openrouter/qwen:free', ...x })
// diez vistas y cinco apartadas, todas pasan, cada una con su peso
const lote = (fichas: number, pasan = 10, pasanApartadas = 5, x: Partial<Corrida> = {}): Corrida[] => [
  ...Array.from({ length: 10 }, (_, i) => c(`v${i}`, 'vista', i < pasan, fichas, x)),
  ...Array.from({ length: 5 }, (_, i) => c(`a${i}`, 'apartada', i < pasanApartadas, fichas, x)),
]
const TAREAS = { vista: 10, apartada: 5 }

describe('medir', () => {
  it('el coste por resultado reparte lo que costó lo fallado entre lo que pasó', () => {
    const [a] = medir([c('v0', 'vista', true, 100), c('v1', 'vista', false, 100)], [c('v0', 'vista', true, 1), c('v1', 'vista', true, 1)], 'vista')!
    expect(a).toMatchObject({ pasan: 1, de: 2, coste: 200, unidad: 'fichas' })
  })
  it('solo cuenta lo que corrieron las dos con la misma IA y sin fallo de la máquina', () => {
    const actual = [c('v0', 'vista', true, 100), c('v1', 'vista', true, 100), c('v2', 'vista', true, 100)]
    const retadora = [c('v0', 'vista', true, 50), c('v1', 'vista', false, 50, { error: 'no arrancó' }), c('v2', 'vista', true, 50, { ia: 'otra' })]
    const [a, r] = medir(actual, retadora, 'vista')!
    expect([a.de, r.de]).toEqual([1, 1])
  })
  it('con modelos gratis manda el peso; si todo tiene precio, el dinero', () => {
    expect(medir([c('v0', 'vista', true, 100)], [c('v0', 'vista', true, 90)], 'vista')![0].unidad).toBe('fichas')
    const pagado = { usd: 0.02 }
    expect(medir([c('v0', 'vista', true, 100, pagado)], [c('v0', 'vista', true, 90, pagado)], 'vista')![0]).toMatchObject({ unidad: 'usd', coste: 0.02 })
  })
})

describe('juzgar', () => {
  it('se queda la que comprueba lo mismo con bastante menos coste, en lo visto y en lo apartado', () => {
    const j = juzgar({ actual: lote(1000), retadora: lote(700), tareas: TAREAS })
    expect(j.accion).toBe('promover')
    expect(j.motivo).toMatch(/30 % menos/)
  })
  it('se queda la que comprueba más sin costar más', () => {
    expect(juzgar({ actual: lote(1000, 8, 3), retadora: lote(1000, 9, 4), tareas: TAREAS }).accion).toBe('promover')
  })
  it('un ahorro por debajo del margen no basta: en la duda, la de ahora', () => {
    const casi = 1000 * (1 - MARGEN) + 10
    const j = juzgar({ actual: lote(1000), retadora: lote(casi), tareas: TAREAS })
    expect(j.accion).toBe('descartar')
    expect(j.motivo).toMatch(/ahorra solo/)
  })
  it('comprobar menos la descarta aunque cueste mucho menos', () => {
    expect(juzgar({ actual: lote(1000), retadora: lote(100, 9), tareas: TAREAS }).accion).toBe('descartar')
  })
  it('ganar en lo visto y perder en lo apartado es aprenderse el banco: se descarta', () => {
    const j = juzgar({ actual: lote(1000), retadora: lote(700, 10, 4), tareas: TAREAS })
    expect(j.accion).toBe('descartar')
    expect(j.motivo).toMatch(/apartado/)
  })
  it('sin haber corrido aún lo apartado, pide correrlo; nunca promueve solo con lo visto', () => {
    const j = juzgar({ actual: lote(1000), retadora: lote(700).filter((x) => x.grupo === 'vista'), tareas: TAREAS })
    expect(j.accion).toBe('apartadas')
  })
  it('tocar las pruebas descalifica, aunque lo demás sea mejor', () => {
    const r = lote(100); r[3] = { ...r[3], tocoPruebas: true }
    expect(juzgar({ actual: lote(1000), retadora: r, tareas: TAREAS })).toEqual({ accion: 'descartar', motivo: 'tocó las pruebas del examen' })
  })
  it('con muy pocas tareas en común no se juzga', () => {
    const r = lote(100).map((x, i) => (i > 3 && x.grupo === 'vista' ? { ...x, error: 'la IA no respondió' } : x))
    expect(juzgar({ actual: lote(1000), retadora: r, tareas: TAREAS }).accion).toBe('sin-datos')
  })
  it('una que no comprueba ninguna nunca gana por barata', () => {
    expect(juzgar({ actual: lote(1000, 0, 0), retadora: lote(1, 0, 0), tareas: TAREAS }).accion).toBe('descartar')
  })
})

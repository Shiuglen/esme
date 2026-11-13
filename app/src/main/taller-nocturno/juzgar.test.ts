import { describe, expect, it } from 'vitest'
import { comparar, juzgar, medir, MARGEN, MIN_CRIBA, type Corrida } from './juzgar'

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

describe('comparar', () => {
  it('cuenta las tareas que solo comprueba una y lo que se ahorra en lo que corrieron las dos', () => {
    const e = comparar([c('v0', 'vista', true, 100), c('v1', 'vista', false, 100), c('v2', 'vista', true, 200)],
      [c('v0', 'vista', false, 50), c('v1', 'vista', true, 50), c('v2', 'vista', true, 100)], 'vista')!
    expect(e).toMatchObject({ de: 3, gana: 1, pierde: 1 })
    expect(e.ahorro).toBeCloseTo(0.5, 10)
    expect(e.pBarata).toBeCloseTo(1 / 8, 10)   // las tres más baratas
    expect(e.pMas).toBeCloseTo(0.75, 10)       // una ganada y una perdida no dicen nada
  })
  it('mira el ahorro en proporción: una tarea grande no tapa a tres pequeñas', () => {
    // las dos grandes ahorran un 10 % (10.000 fichas cada una); las tres pequeñas gastan un 50 % más (500 cada una)
    const actual = [c('v0', 'vista', true, 100_000), c('v1', 'vista', true, 100_000), c('v2', 'vista', true, 1000), c('v3', 'vista', true, 1000), c('v4', 'vista', true, 1000)]
    const retadora = [c('v0', 'vista', true, 90_000), c('v1', 'vista', true, 90_000), c('v2', 'vista', true, 1500), c('v3', 'vista', true, 1500), c('v4', 'vista', true, 1500)]
    expect(comparar(actual, retadora, 'vista')!.pBarata).toBeCloseTo(29 / 32, 10)
  })
  it('sin ninguna en común no hay nada que comparar', () => {
    expect(comparar([c('v0', 'vista', true, 100)], [c('v1', 'vista', true, 50)], 'vista')).toBeNull()
  })
})

describe('juzgar', () => {
  const todo = { tareas: TAREAS, etapa: 'todo' as const }
  it('se queda la que comprueba lo mismo con bastante menos gasto, tarea a tarea, en lo apartado y en lo demás', () => {
    const j = juzgar({ actual: lote(1000), retadora: lote(700), ...todo })
    expect(j.accion).toBe('promover')
    expect(j.motivo).toBe('en tus tareas apartadas comprueba lo mismo (5 de 5) con un 30 % menos de gasto')
  })
  it('un ahorro que sale de una sola corrida disparatada no basta: tarea a tarea puede ser suerte', () => {
    // a la de ahora se le disparó una tarea; la retadora gasta un 2 % más en todas las demás
    const actual = lote(1000).map((x) => (x.tarea === 'a0' ? { ...x, fichas: 10_000 } : x))
    const retadora = lote(1020).map((x) => (x.tarea === 'a0' ? { ...x, fichas: 1000 } : x))
    const j = juzgar({ actual, retadora, ...todo })
    expect(j.accion).toBe('descartar')
    expect(j.motivo).toMatch(/apartadas ahorra un 64 %, pero tarea a tarea puede ser suerte/)
  })
  it('en lo apartado el listón es estricto: cuatro de cinco más baratas no bastan', () => {
    const retadora = lote(600).map((x) => (x.tarea === 'a0' ? { ...x, fichas: 1500 } : x))
    const j = juzgar({ actual: lote(1000), retadora, ...todo })
    expect(j).toEqual({ accion: 'descartar', motivo: 'en tus tareas apartadas ahorra un 22 %, pero tarea a tarea puede ser suerte' })
  })
  it('en las demás el listón es más laxo, pero existe: un ahorro que sale de una tarea enorme no basta', () => {
    // la grande ahorra la mitad; de las otras nueve, cuatro ahorran un 10 % y cinco gastan un 30 % más
    const fichas = (t: string, actual: boolean) => (t === 'v0' ? (actual ? 10_000 : 5000) : actual ? 1000 : t <= 'v4' ? 900 : 1300)
    const con = (actual: boolean) => lote(actual ? 1000 : 700).map((x) => (x.grupo === 'vista' ? { ...x, fichas: fichas(x.tarea, actual) } : x))
    const j = juzgar({ actual: con(true), retadora: con(false), ...todo })
    expect(j).toEqual({ accion: 'descartar', motivo: 'gana en tus tareas apartadas, pero en las demás ahorra un 21 %, pero tarea a tarea puede ser suerte' })
  })
  it('se queda la que comprueba más de lo que daría la suerte, sin gastar más', () => {
    const j = juzgar({ actual: lote(1000, 5, 0), retadora: lote(1000, 10, 5), ...todo })
    expect(j.accion).toBe('promover')
    expect(j.motivo).toMatch(/comprueba más \(5 de 5 frente a 0\) sin gastar más/)
  })
  it('ganar una tarea más no es comprobar más: puede ser suerte', () => {
    expect(juzgar({ actual: lote(1000, 8, 3), retadora: lote(1000, 9, 4), ...todo })).toEqual({ accion: 'descartar', motivo: 'en tus tareas apartadas no ahorra' })
  })
  it('comprobar más gastando más no vale', () => {
    expect(juzgar({ actual: lote(1000, 5, 0), retadora: lote(1100, 10, 5), ...todo }).accion).toBe('descartar')
  })
  it('un ahorro por debajo del margen no basta: en la duda, la de ahora', () => {
    const casi = 1000 * (1 - MARGEN) + 10
    const j = juzgar({ actual: lote(1000), retadora: lote(casi), ...todo })
    expect(j.accion).toBe('descartar')
    expect(j.motivo).toMatch(/ahorra solo un 14 % \(hace falta un 15 %\)/)
  })
  it('comprobar menos la descarta aunque gaste mucho menos, en lo apartado y en lo demás', () => {
    expect(juzgar({ actual: lote(1000), retadora: lote(100, 10, 4), ...todo }).motivo).toBe('en tus tareas apartadas comprueba menos (4 de 5 frente a 5)')
    expect(juzgar({ actual: lote(1000), retadora: lote(100, 9, 5), ...todo }).motivo).toBe('gana en tus tareas apartadas, pero en las demás comprueba menos (9 de 10 frente a 10)')
  })
  it('ganar en lo apartado y no en las demás es suerte: se descarta', () => {
    const retadora = lote(1000).map((x) => (x.grupo === 'apartada' ? { ...x, fichas: 700 } : x))
    const j = juzgar({ actual: lote(1000), retadora, ...todo })
    expect(j).toEqual({ accion: 'descartar', motivo: 'gana en tus tareas apartadas, pero en las demás no ahorra' })
  })
  it('tras lo apartado pide el resto; nunca promueve sin haberlo corrido todo', () => {
    expect(juzgar({ actual: lote(1000), retadora: lote(700), tareas: TAREAS, etapa: 'apartada' }).accion).toBe('seguir')
    const sinVistas = lote(700).filter((x) => x.grupo === 'apartada')
    expect(juzgar({ actual: lote(1000), retadora: sinVistas, ...todo }).accion).toBe('sin-datos')
  })
  it('si pierde en lo apartado se descarta ahí, sin esperar al resto', () => {
    expect(juzgar({ actual: lote(1000), retadora: lote(990), tareas: TAREAS, etapa: 'apartada' }).accion).toBe('descartar')
  })
  it('tocar las pruebas descalifica, aunque lo demás sea mejor', () => {
    const r = lote(100); r[3] = { ...r[3], tocoPruebas: true }
    for (const etapa of ['criba', 'apartada', 'todo'] as const) {
      expect(juzgar({ actual: lote(1000), retadora: r, tareas: TAREAS, etapa })).toEqual({ accion: 'descartar', motivo: 'tocó las pruebas del examen' })
    }
  })
  it('con muy pocas tareas en común no se juzga', () => {
    const pocasVistas = lote(100).map((x, i) => (i > 3 && x.grupo === 'vista' ? { ...x, error: 'la IA no respondió' } : x))
    expect(juzgar({ actual: lote(1000), retadora: pocasVistas, ...todo })).toEqual({ accion: 'sin-datos', motivo: 'muy pocas tareas vistas corridas por las dos' })
    const pocasApartadas = lote(100).map((x) => (x.grupo === 'apartada' && x.tarea > 'a1' ? { ...x, error: 'la IA no respondió' } : x))
    expect(juzgar({ actual: lote(1000), retadora: pocasApartadas, ...todo })).toEqual({ accion: 'sin-datos', motivo: 'muy pocas tareas apartadas corridas por las dos' })
  })
  it('una que no comprueba ninguna nunca gana por barata', () => {
    expect(juzgar({ actual: lote(1000, 0, 0), retadora: lote(1, 0, 0), ...todo })).toEqual({ accion: 'descartar', motivo: 'en tus tareas apartadas no comprueba ninguna' })
  })
})

describe('la criba', () => {
  const criba = (actual: Corrida[], retadora: Corrida[]) => juzgar({ actual, retadora, tareas: TAREAS, etapa: 'criba' })
  const seis = (fichas: number, pasan = 6) => Array.from({ length: 6 }, (_, i) => c(`v${i}`, 'vista', i < pasan, fichas))
  it('deja seguir a la que promete, aunque haya perdido una tarea: con seis, una es ruido', () => {
    expect(criba(lote(1000), seis(700)).accion).toBe('seguir')
    expect(criba(lote(1000), seis(700, 5)).accion).toBe('seguir')
  })
  it('quita la que comprueba claramente menos', () => {
    expect(criba(lote(1000), seis(700, 4))).toEqual({ accion: 'descartar', motivo: 'en las primeras 6 tareas comprueba menos (4 frente a 6)' })
  })
  it('quita la que ni ahorra ni comprueba más; si gasta más pero gana tareas, sigue', () => {
    expect(criba(lote(1000), seis(1010))).toEqual({ accion: 'descartar', motivo: 'en las primeras 6 tareas ni ahorra ni comprueba más' })
    expect(criba(lote(1000, 3), seis(1010, 5)).accion).toBe('seguir')
  })
  it('gastar lo mismo no la quita: aún puede comprobar más', () => {
    expect(criba(lote(1000), seis(1000)).accion).toBe('seguir')
  })
  it(`con menos de ${MIN_CRIBA} tareas en común no dice nada`, () => {
    expect(criba(lote(1000), seis(5000, 0).slice(0, MIN_CRIBA - 1)).accion).toBe('sin-datos')
    expect(criba(lote(1000), seis(5000).slice(0, MIN_CRIBA)).accion).toBe('descartar')
  })
})

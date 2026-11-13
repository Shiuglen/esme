import { describe, expect, it } from 'vitest'
import { comprobado, conLasDeAntes, costeUsd, encadenar, leerResultados, peso, resultadoDe, tipoDeTarea, vaAlLibro, type Resultado, type TareaParaResultado } from './resultados'

const tarea = (p: Partial<TareaParaResultado> = {}): TareaParaResultado => ({
  id: 't1', titulo: 'Arregla el login', texto: 'Arregla el login que falla', motor: 'claude-code', motorNombre: 'Claude', modelo: 'Haiku',
  estado: 'lista', inicio: 1000, fin: 61_000, turnos: 1, trabajoMs: 42_000, cambios: { ficheros: 2 }, recibo: { estado: 'verificado' },
  uso: { entrada: 1000, salida: 300, pensamiento: 200, cacheLectura: 50_000, cacheEscritura: 4000, coste: { cantidad: 0.031, moneda: 'USD' } },
  ...p,
})
const res = (p: Partial<Resultado> = {}): Resultado => ({ ...resultadoDe(tarea(), 0), ...p })

describe('el tipo de una tarea: de todo, no solo código', () => {
  it.each([
    ['Arregla el login que falla', 'arreglar'],
    ['corrígeme el informe trimestral', 'arreglar'],
    ['Añade pruebas al parser', 'probar'],
    ['Implementa la exportación a PDF', 'construir'],
    ['Escribe un correo a los clientes', 'escribir'],
    ['Investiga qué se sabe de baterías de sodio', 'investigar'],
    ['Analiza los datos de ventas de este csv', 'analizar'],
    ['Haz un plan para la mudanza', 'planificar'],
    ['Revisa este contrato', 'revisar'],
    ['hola, ¿qué tal?', 'conversar'],
  ])('«%s» es %s', (texto, tipo) => {
    expect(tipoDeTarea(texto)).toBe(tipo)
  })
})

describe('la línea del libro de una tarea', () => {
  it('lleva el estado del recibo, el tiempo trabajando, las fichas y el coste que dijo el motor', () => {
    const r = resultadoDe(tarea(), 99)
    expect(r).toMatchObject({ tarea: 't1', tipo: 'arreglar', estado: 'verificado', ms: 42_000, ficheros: 2, coste: 0.031, proveedor: 'claude', forma: 'suscripcion' })
    expect(r.fichas).toEqual({ entrada: 1000, salida: 500, cacheLectura: 50_000, cacheEscritura: 4000 })
  })
  it('una tarea en error o parada lo dice, aunque su último recibo fuera bueno', () => {
    expect(resultadoDe(tarea({ estado: 'error' }), 0).estado).toBe('error')
    // el nivel de esfuerzo con que se pidió va al libro (de ahí aprende Auto); uno que no existe, no
    expect(resultadoDe(tarea({ esfuerzo: 'a-fondo' }), 0).esfuerzo).toBe('a-fondo')
    expect(resultadoDe(tarea({ esfuerzo: 'turbo' }), 0)).not.toHaveProperty('esfuerzo')
    expect(resultadoDe(tarea({ estado: 'parada' }), 0).estado).toBe('parada')
  })
  it('sin tiempo medido, null: no se inventa', () => {
    expect(resultadoDe(tarea({ trabajoMs: undefined }), 0).ms).toBeNull()
  })
  it('un coste en otra moneda no se toma por USD', () => {
    expect(resultadoDe(tarea({ uso: { entrada: 1, salida: 1, pensamiento: 0, coste: { cantidad: 3, moneda: 'EUR' } } }), 0).coste).toBeNull()
  })
  it('las revisiones del consejo no van al libro: cuentan en la tarea que revisan', () => {
    expect(vaAlLibro({ etiquetas: ['consejo'] })).toBe(false)
    expect(vaAlLibro({ arena: 'consejo:t9' })).toBe(false)
    expect(vaAlLibro({ arena: 'futuros:x' })).toBe(true)
    expect(vaAlLibro({})).toBe(true)
  })
})

describe('leer el libro', () => {
  it('manda la última línea de cada tarea y una línea rota no tira el resto', () => {
    const a = res({ tarea: 'a', fin: 10, estado: 'falla' }), a2 = res({ tarea: 'a', fin: 30, estado: 'verificado' }), b = res({ tarea: 'b', fin: 20 })
    const texto = [JSON.stringify(a), '{roto', JSON.stringify(b), JSON.stringify(a2), JSON.stringify({ v: 2, tarea: 'c' }), ''].join('\n')
    const rs = leerResultados(texto)
    expect(rs.map((r) => [r.tarea, r.estado])).toEqual([['b', 'verificado'], ['a', 'verificado']])
  })
  it('las tareas de antes del libro se reconstruyen de la lista, sin tiempo; lo del libro manda', () => {
    const libro = [res({ tarea: 't1', fin: 5, estado: 'falla' })]
    const rs = conLasDeAntes(libro, [tarea({ id: 't1' }), tarea({ id: 't2', fin: 7 }), tarea({ id: 't3', estado: 'trabajando' }), tarea({ id: 't4', turnos: 0 })], 100)
    expect(rs.map((r) => [r.tarea, r.estado, r.ms])).toEqual([['t1', 'falla', 42_000], ['t2', 'verificado', null]])
  })
})

describe('una tarea a ojos de quien la encargó', () => {
  it('un relevo suma lo que gastó cada motor y acaba como acabó el último', () => {
    const a = res({ tarea: 'a', fin: 10, estado: 'error', coste: 0.02, ms: 1000, turnos: 1 })
    const b = res({ tarea: 'b', fin: 20, estado: 'verificado', coste: 0.03, ms: 2000, turnos: 2, relevoDe: 'a', motor: 'codex' })
    const c = res({ tarea: 'c', fin: 15 })
    const rs = encadenar([a, b, c])
    expect(rs).toHaveLength(2)
    const juntas = rs.find((r) => r.tarea === 'a')!
    expect(juntas).toMatchObject({ estado: 'verificado', coste: 0.05, ms: 3000, turnos: 3, motor: 'codex', fin: 20 })
    expect(juntas.relevoDe).toBeUndefined()
  })
  it('si de un eslabón no se sabe el coste, el de la cadena tampoco', () => {
    const rs = encadenar([res({ tarea: 'a', coste: 0.02 }), res({ tarea: 'b', relevoDe: 'a', coste: null })])
    expect(rs[0].coste).toBeNull()
  })
  it('un ciclo de relevos no cuelga', () => {
    expect(encadenar([res({ tarea: 'a', relevoDe: 'b' }), res({ tarea: 'b', relevoDe: 'a' })]).length).toBeGreaterThan(0)
  })
})

describe('comprobado y coste', () => {
  it('comprobado: lo demostró la consola, o lo aplicaste tú y la consola no dijo que fallaba', () => {
    expect(comprobado({ estado: 'verificado' })).toBe(true)
    expect(comprobado({ estado: 'texto', aplicada: true })).toBe(true)
    expect(comprobado({ estado: 'sin-pruebas', aplicada: true })).toBe(true)
    expect(comprobado({ estado: 'falla', aplicada: true })).toBe(false)
    expect(comprobado({ estado: 'texto' })).toBe(false)
  })
  it('el coste: el del motor; si no, sus fichas al precio del catálogo; si tampoco, no se sabe', () => {
    const sin = res({ coste: null, fichas: { entrada: 1_000_000, salida: 0, cacheLectura: 0, cacheEscritura: 0 } })
    expect(costeUsd(res({ coste: 0.4 }))).toBe(0.4)
    expect(costeUsd(sin, () => ({ coste: { entrada: 3, salida: 15 } }))).toBeCloseTo(3)
    expect(costeUsd(sin, () => undefined)).toBeNull()
    expect(costeUsd(sin)).toBeNull()
  })
  it('el peso se sabe siempre: releer la caché pesa una décima y responder, cinco', () => {
    expect(peso(res({ fichas: { entrada: 100, salida: 10, cacheLectura: 1000, cacheEscritura: 0 } }))).toBeCloseTo(100 + 50 + 100)
  })
})

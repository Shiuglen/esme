import { describe, expect, it } from 'vitest'
import { comprobado, conLasDeAntes, costeUsd, decisionesValidas, encadenar, leerResultados, MAX_DECISIONES, MAX_TEXTO_DECISION, peso, resultadoDe, textoDecision, tipoDeTarea, vaAlLibro,
  type Decision, type Resultado, type TareaParaResultado } from './resultados'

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
  it('la huella de la variante del genoma con que trabajó va al libro; con la base, no hay campo', () => {
    expect(resultadoDe(tarea({ genoma: 'ab12cd34ef56ab78' }), 0).genoma).toBe('ab12cd34ef56ab78')
    expect(resultadoDe(tarea(), 0)).not.toHaveProperty('genoma')
    expect(resultadoDe(tarea({ genoma: '' }), 0)).not.toHaveProperty('genoma')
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

describe('lo que decidiste ante cada resultado viaja en el libro', () => {
  const aceptar: Decision = { que: 'aceptar', cuando: 70_000, turno: 1, ante: 'verificado', ficheros: 2, modelo: 'Haiku', modo: 'carpeta' }
  const corregir: Decision = { que: 'corregir', cuando: 65_000, turno: 1, ante: 'falla', ficheros: 2, modelo: 'Haiku', texto: 'no toques el css' }

  it('la línea de una tarea lleva todas sus decisiones, en orden; sin decisiones, no lleva el campo', () => {
    expect(resultadoDe(tarea({ decisiones: [corregir, aceptar] }), 0).decisiones).toEqual([corregir, aceptar])
    expect(resultadoDe(tarea(), 0)).not.toHaveProperty('decisiones')
    expect(resultadoDe(tarea({ decisiones: [] }), 0)).not.toHaveProperty('decisiones')
  })

  it('al leer, la última línea de la tarea trae la historia entera, y una decisión rota no tira la línea ni las demás', () => {
    const primera = res({ tarea: 'a', fin: 10, decisiones: [corregir] })
    const ultima = res({ tarea: 'a', fin: 20, decisiones: [corregir, { que: 'quizá', cuando: 1, turno: 1, ante: 'verificado' } as unknown as Decision, aceptar,
      { que: 'volver', cuando: 'ayer', turno: 1, ante: 'falla' } as unknown as Decision, { que: 'deshacer', cuando: 1, turno: 0, ante: 'falla' }] })
    const rota = { ...res({ tarea: 'b', fin: 30 }), decisiones: 'muchas' }
    const rs = leerResultados([primera, ultima, rota].map((r) => JSON.stringify(r)).join('\n'))
    expect(rs.map((r) => r.tarea)).toEqual(['a', 'b'])
    expect(rs[0].decisiones).toEqual([corregir, aceptar])
    expect(rs[1]).not.toHaveProperty('decisiones')
  })

  it('al validar, cada decisión se queda con lo suyo: lo que sobra o no vale se cae sin tirarla', () => {
    const sucia = { ...aceptar, modo: 'nube', sinCulpa: 'sí', texto: 'x'.repeat(MAX_TEXTO_DECISION + 50), extra: 1, ficheros: -3, modelo: 7 }
    expect(decisionesValidas([sucia])).toEqual([{ que: 'aceptar', cuando: 70_000, turno: 1, ante: 'verificado', texto: 'x'.repeat(MAX_TEXTO_DECISION) }])
    expect(decisionesValidas([{ que: 'descartar', cuando: 1, turno: 2, ante: 'parada', sinCulpa: true, modelo: null }]))
      .toEqual([{ que: 'descartar', cuando: 1, turno: 2, ante: 'parada', sinCulpa: true, modelo: null }])
    expect(decisionesValidas(null)).toEqual([])
    expect(decisionesValidas([null, 3, 'aceptar'])).toEqual([])
    // una historia sin fin no engorda cada línea: se quedan las últimas
    const muchas = Array.from({ length: MAX_DECISIONES + 5 }, (_, i) => ({ ...corregir, cuando: i }))
    expect(decisionesValidas(muchas).map((d) => d.cuando)).toEqual(muchas.slice(-MAX_DECISIONES).map((d) => d.cuando))
  })

  it('lo que escribiste al corregir se guarda recortado y con los secretos tapados', () => {
    expect(textoDecision('  no toques\n\n  el css  ')).toBe('no toques el css')
    expect(textoDecision('usa sk-ant-api03-abcdefghijklmnopqrstuvwxyz y token=hola123 con Bearer abc.def')).toBe('usa sk-«oculto» y token=«oculto» con Bearer «oculto»')
    expect(textoDecision('   ')).toBeUndefined()
    const largo = textoDecision('ñ'.repeat(1000))!
    expect(Array.from(largo)).toHaveLength(MAX_TEXTO_DECISION)
    expect(largo.endsWith('…')).toBe(true)
    // se tapa antes de recortar: un secreto partido por el corte no deja ver su principio
    const alFinal = textoDecision('a'.repeat(MAX_TEXTO_DECISION - 10) + ' sk-abcdefghijklmnopqrstuvwxyz')!
    expect(alFinal).not.toContain('sk-abc')
  })
})

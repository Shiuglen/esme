import { describe, expect, it } from 'vitest'
import { contrastar, cuantil, estimar, planDeVuelo, precisionDe, rangoCoste, rangoTiempo, type EntradaPlan } from './plan-vuelo'
import type { Resultado } from './resultados'
import type { OpcionConfig } from '../motores/sesion-acp'

const MODELOS: OpcionConfig = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'Default' }, { id: 'haiku', nombre: 'Haiku' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'opus', nombre: 'Opus' }] }
const CLAUDE = { id: 'claude-code', nombre: 'Claude' }
const entrada = (p: Partial<EntradaPlan> = {}): EntradaPlan => ({
  id: 'p1', ahora: 1000, texto: 'Arregla el login que falla', motor: CLAUDE, opcionModelo: MODELOS,
  comprobar: { orden: 'npm test', carpeta: 'app' }, resultados: [], ...p,
})
let n = 0
const res = (p: Partial<Resultado> = {}): Resultado => ({
  v: 1, tarea: `t${n++}`, titulo: 'x', tipo: 'arreglar', inicio: 0, fin: n, ms: 120_000,
  motor: 'claude-code', motorNombre: 'Claude', modelo: 'Haiku', proveedor: 'claude', forma: 'suscripcion',
  estado: 'verificado', turnos: 1, ficheros: 1, fichas: { entrada: 1000, salida: 1000, cacheLectura: 100_000, cacheEscritura: 10_000 }, coste: 0.03,
  ...p,
})

describe('las cuentas del margen', () => {
  it('cuantiles interpolados y un margen que se abre con pocas muestras', () => {
    expect(cuantil([1, 2, 3, 4, 5], 0.5)).toBe(3)
    expect(cuantil([10, 20], 0.5)).toBe(15)
    const pocas = estimar([2, 3, 4]), muchas = estimar([2, 3, 4, 2, 3, 4])
    expect(pocas.hi).toBeGreaterThan(muchas.hi)
    expect(pocas.lo).toBeLessThan(muchas.lo)
  })
  it.each([[{ p50: 1, lo: 1, hi: 50_000 }, 'menos de 1 min'], [{ p50: 1, lo: 60_000, hi: 180_000 }, '1–3 min'], [{ p50: 1, lo: 110_000, hi: 130_000 }, 'unos 2 min']])('tiempo %o es «%s»', (e, s) => { expect(rangoTiempo(e)).toBe(s) })
  it.each([[{ p50: 1, lo: 0.001, hi: 0.004 }, 'menos de 1 céntimo'], [{ p50: 1, lo: 0.02, hi: 0.05 }, '0,02–0,05 $'], [{ p50: 1, lo: 0.001, hi: 0.05 }, 'hasta 0,05 $']])('coste %o es «%s»', (e, s) => { expect(rangoCoste(e)).toBe(s) })
})

describe('quién: con las mismas reglas que deciden de verdad', () => {
  it('un arreglo comprobable empieza por Haiku, y dice a qué sube si la comprobación falla', () => {
    const p = planDeVuelo(entrada())
    expect(p.quien).toMatchObject({ motor: 'claude-code', proveedor: 'claude', forma: 'suscripcion', etiqueta: 'Claude · tu suscripción', modelo: 'Haiku', modeloId: 'haiku' })
    expect(p.quien.escalera?.siguiente).toBe('Sonnet')
    expect(p.quien.escalera?.pSubir).toBeCloseTo(0.2)
    expect(p.quien.porque).toContain('Empiezo con Haiku')
  })
  it('lo medido aquí pisa el supuesto: si Haiku falla mucho, se espera subir más', () => {
    const p = planDeVuelo(entrada({ historial: { 'claude|haiku': { pasa: 2, falla: 3, saltos: 0 } } }))
    expect(p.quien.escalera?.pSubir).toBeCloseTo(1 - 6 / 10)
  })
  it('una pregunta, o una carpeta sin pruebas, la hace el modelo de tu plan', () => {
    expect(planDeVuelo(entrada({ texto: '¿Qué hace este módulo?' })).quien).toMatchObject({ modelo: null, escalera: null })
    expect(planDeVuelo(entrada({ comprobar: null })).quien.porque).toContain('no hay con qué comprobar')
  })
  it('lo que eliges tú manda: un modelo fijo no pasa por la escalera', () => {
    const p = planDeVuelo(entrada({ config: { model: 'opus' } }))
    expect(p.quien).toMatchObject({ modelo: 'Opus', escalera: null, porque: 'El modelo que elegiste.' })
    expect(planDeVuelo(entrada({ config: { escalera: 'fija' } })).quien.escalera).toBeNull()
  })
  it('dice por qué este proveedor si quien llama lo sabe', () => {
    expect(planDeVuelo(entrada({ porqueMotor: 'Tu suscripción tiene sitio.' })).quien.porque).toMatch(/^Tu suscripción tiene sitio\. Empiezo/)
  })
})

// 13-nov: quien hará el trabajo se lee como proveedor y modelo («Claude · Opus»), nunca el programa ni el id crudo
describe('quién, en palabras de persona', () => {
  const CRUDOS: OpcionConfig = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [{ id: 'default', nombre: 'Default (recommended)' },
    { id: 'claude-haiku-4-5-20251001', nombre: 'claude-haiku-4-5-20251001' }, { id: 'claude-sonnet-4-5', nombre: 'claude-sonnet-4-5' }, { id: 'claude-opus-4-1-20250805', nombre: 'claude-opus-4-1-20250805' }] }
  it('«Claude · Haiku», y sube a «Sonnet», con el binario oficial por debajo', () => {
    const p = planDeVuelo(entrada({ motor: { id: 'claude-code', nombre: 'Claude Code' } }))
    expect(p.quien.nombre).toBe('Claude · Haiku')
    expect(planDeVuelo(entrada({ config: { model: 'opus' } })).quien.nombre).toBe('Claude · Opus')
  })
  it('un id crudo se lee como su nombre, también el peldaño al que sube', () => {
    const p = planDeVuelo(entrada({ opcionModelo: CRUDOS }))
    expect(p.quien).toMatchObject({ nombre: 'Claude · Haiku 4.5', modelo: 'claude-haiku-4-5-20251001', escalera: { siguiente: 'Sonnet 4.5' } })
    expect(planDeVuelo(entrada({ opcionModelo: CRUDOS, config: { model: 'claude-opus-4-1-20250805' } })).quien.nombre).toBe('Claude · Opus 4.1')
    expect(p.frase).toMatch(/^Haiku 4\.5 con tu suscripción de Claude · /)
  })
  it('sin modelo propio, el proveedor con su forma de pago', () => {
    const p = planDeVuelo(entrada({ texto: '¿Qué hace este módulo?', motor: { id: 'claude-code', nombre: 'Claude Code' } }))
    expect(p.quien.nombre).toBe('Claude · tu suscripción')
    expect(p.quien.nombre + p.frase).not.toContain('Claude Code')
  })
  it('con tu clave: el proveedor sale del modelo, «OpenRouter · DeepSeek V3», no «Tus claves»', () => {
    const esme: OpcionConfig = { id: 'model', nombre: 'Modelo', actual: 'openrouter/deepseek/deepseek-chat-v3', valores: [{ id: 'openrouter/deepseek/deepseek-chat-v3', nombre: 'DeepSeek V3 · OpenRouter' }] }
    const p = planDeVuelo(entrada({ motor: { id: 'esme', nombre: 'Esme' }, opcionModelo: esme, texto: '¿Qué hace este módulo?' }))
    expect(p.quien).toMatchObject({ nombre: 'OpenRouter · DeepSeek V3', proveedor: 'clave:openrouter', etiqueta: 'OpenRouter · tu clave', forma: 'clave' })
    expect(p.frase).toMatch(/^DeepSeek V3 con tu clave de OpenRouter · /)
  })
  it('con cuántas de tus tareas acertó quien lo hará: las suyas y con esa forma de pago, no las de otro', () => {
    const resultados = [res(), res(), res({ estado: 'falla' }), res({ estado: 'texto' }), res({ proveedor: 'chatgpt', motor: 'codex', estado: 'falla' }),
      res({ forma: 'clave', proveedor: 'clave:anthropic', estado: 'falla' })]
    expect(planDeVuelo(entrada({ resultados })).quien.aciertos).toEqual({ tareas: 3, bien: 2 })
  })
  it('sin nada suyo juzgado, no se dice nada', () => {
    expect(planDeVuelo(entrada({ resultados: [res({ estado: 'texto' }), res({ proveedor: 'chatgpt', motor: 'codex' })] })).quien.aciertos).toBeNull()
  })
})

describe('cuánto tardará y cuánto costará', () => {
  it('sin nada parecido, un supuesto que lo dice, con el precio del nivel del modelo', () => {
    const p = planDeVuelo(entrada())
    expect(p.tiempo.confianza).toBe('supuesto')
    expect(p.coste?.confianza).toBe('supuesto')
    expect(p.coste?.base).toContain('supuesto')
    expect(p.coste?.dentroDelPlan).toBe(true)
    expect(p.coste!.p50).toBeGreaterThan(0.01)
    expect(p.coste!.p50).toBeLessThan(0.2)
  })
  it('con tareas de arreglar con Haiku, su medida, y de dónde sale', () => {
    const rs = [res({ ms: 60_000, coste: 0.02 }), res({ ms: 120_000, coste: 0.03 }), res({ ms: 180_000, coste: 0.04 })]
    const p = planDeVuelo(entrada({ resultados: rs, historial: { 'claude|haiku': { pasa: 50, falla: 0, saltos: 0 } } }))
    expect(p.tiempo).toMatchObject({ confianza: 'medida', base: '3 tareas de arreglar con Haiku' })
    expect(p.tiempo.p50).toBeCloseTo(120_000, -4)   // más lo poco que sube la escalera
    expect(p.coste).toMatchObject({ confianza: 'medida', base: '3 tareas de arreglar con Haiku' })
    expect(p.coste!.p50).toBeCloseTo(0.03, 2)
  })
  it('lo hecho con Opus se pone al precio de Haiku: las fichas se parecen, el precio no', () => {
    const rs = [res({ modelo: 'Opus', coste: 0.5 }), res({ modelo: 'Opus', coste: 0.5 }), res({ modelo: 'Opus', coste: 0.5 })]
    const p = planDeVuelo(entrada({ resultados: rs, historial: { 'claude|haiku': { pasa: 50, falla: 0, saltos: 0 } } }))
    expect(p.coste?.confianza).toBe('parecida')
    expect(p.coste!.p50).toBeLessThan(0.1)
  })
  it('la escalera suma lo que costaría subir, por lo a menudo que sube', () => {
    const rs = [res(), res(), res(), res({ modelo: 'Sonnet', coste: 0.09 }), res({ modelo: 'Sonnet', coste: 0.09 }), res({ modelo: 'Sonnet', coste: 0.09 })]
    const nunca = planDeVuelo(entrada({ resultados: rs, historial: { 'claude|haiku': { pasa: 500, falla: 0, saltos: 0 } } }))
    const aMenudo = planDeVuelo(entrada({ resultados: rs, historial: { 'claude|haiku': { pasa: 1, falla: 4, saltos: 0 } } }))
    expect(aMenudo.coste!.p50).toBeGreaterThan(nunca.coste!.p50)
    expect(aMenudo.coste!.hi).toBeGreaterThanOrEqual(0.03 + 0.09 - 1e-9)
  })
  it('con una clave no es «dentro de tu plan»', () => {
    expect(planDeVuelo(entrada({ motor: { id: 'esme', nombre: 'Esme' } })).coste?.dentroDelPlan ?? false).toBe(false)
  })
})

describe('cómo se comprobará: de todo, no solo código', () => {
  it('un arreglo con pruebas, con su orden y su carpeta', () => {
    const p = planDeVuelo(entrada())
    expect(p.comprobacion).toMatchObject({ como: 'pruebas', orden: 'npm test', carpeta: 'app' })
    expect(p.comprobacion.frase).toContain('npm test en app/')
  })
  it('un escrito o una respuesta los compruebas tú', () => {
    expect(planDeVuelo(entrada({ texto: 'Escribe un correo a los clientes', comprobar: null })).comprobacion).toMatchObject({ como: 'tu', frase: expect.stringContaining('escrito') })
    expect(planDeVuelo(entrada({ texto: '¿Cuánto vendimos en marzo?' })).comprobacion.como).toBe('tu')
  })
  it('la frase lo dice todo en una línea', () => {
    expect(planDeVuelo(entrada()).frase).toMatch(/^Haiku con tu suscripción de Claude · .+ · .+, dentro de tu plan · se comprueba con npm test$/)
    expect(planDeVuelo(entrada({ texto: '¿Qué hace esto?' })).frase).toMatch(/^Claude con tu suscripción · /)
  })
})

describe('el plan rinde cuentas y se corrige solo', () => {
  const plan = { modelo: 'Haiku', tiempo: { p50: 60_000, lo: 30_000, hi: 90_000 }, coste: { p50: 0.02, lo: 0.01, hi: 0.03 } }
  it('cuenta cuántos planes acertaron su margen', () => {
    const rs = [res({ plan, ms: 60_000, coste: 0.02 }), res({ plan, ms: 200_000, coste: 0.05 }), res()]
    expect(precisionDe(rs)).toMatchObject({ planes: 2, tiempoDentro: 1, costeDentro: 1, factorTiempo: 1, factorCoste: 1 })
  })
  it('si se equivoca siempre por lo bajo, el siguiente plan se corrige por ese factor (con tope)', () => {
    const rs = Array.from({ length: 6 }, () => res({ plan, ms: 120_000, coste: 0.03, tipo: 'escribir' }))
    const pr = precisionDe(rs)!
    expect(pr.factorTiempo).toBeCloseTo(2)
    expect(pr.factorCoste).toBeCloseTo(1.5)
    const sin = planDeVuelo(entrada({ texto: 'Arregla el login que falla' }))
    const con = planDeVuelo(entrada({ resultados: rs }))
    expect(con.precision?.factorCoste).toBeCloseTo(1.5)
    expect(con.tiempo.p50).toBeGreaterThan(sin.tiempo.p50)
  })
  it('sin planes de antes, no hay precisión', () => {
    expect(precisionDe([res()])).toBeNull()
  })
})

describe('el plan frente a lo que pasó', () => {
  const p = planDeVuelo(entrada({ resultados: [res({ ms: 60_000, coste: 0.02 }), res({ ms: 120_000, coste: 0.03 }), res({ ms: 180_000, coste: 0.04 })],
    historial: { 'claude|haiku': { pasa: 50, falla: 0, saltos: 0 } } }))
  it('dentro de lo calculado, con quien estaba previsto y la comprobación pasada', () => {
    const c = contrastar(p, res({ ms: 120_000, coste: 0.03 }))
    expect(c).toMatchObject({ quien: { igual: true }, tiempo: { dentro: true }, coste: { dentro: true }, comprobacion: { plan: 'pruebas', cumplio: true } })
    expect(c.frase).toMatch(/^Tardó 2 min \(calculé .+\) y costó 0,03 \$ \(calculé .+\)\. Lo hizo Haiku, como estaba previsto, y pasó npm test\.$/)
  })
  it('si subió de peldaño y costó más, lo dice', () => {
    const c = contrastar(p, res({ ms: 600_000, coste: 0.4, modelo: 'Sonnet', subidas: 1 }))
    expect(c.quien).toEqual({ plan: 'Haiku', real: 'Haiku → Sonnet', igual: false })
    expect(c.coste.dentro).toBe(false)
    expect(c.frase).toContain('más de lo calculado')
    expect(c.frase).toContain('Empezó con Haiku y subió a Sonnet porque falló la comprobación')
  })
  it('si no se comprobó, no cumplió lo prometido', () => {
    expect(contrastar(p, res({ estado: 'sin-pruebas' })).comprobacion.cumplio).toBe(false)
    expect(contrastar(p, res({ estado: 'falla' })).frase).toContain('sigue fallando')
  })
  it('quien lo hizo se dice por su proveedor o su modelo, nunca por el programa', () => {
    const sin = planDeVuelo(entrada({ texto: '¿Qué hace esto?', motor: { id: 'claude-code', nombre: 'Claude Code' } }))
    const c = contrastar(sin, res({ motor: 'claude-code', motorNombre: 'Claude Code', modelo: null, estado: 'sin-pruebas' }))
    expect(c.quien).toEqual({ plan: 'Claude', real: 'Claude', igual: true })
    expect(c.frase).not.toContain('Claude Code')
    expect(contrastar(sin, res({ motor: 'gemini', motorNombre: 'Gemini CLI', modelo: 'gemini-2.5-pro' })).quien).toEqual({ plan: 'Claude', real: 'Gemini 2.5 Pro', igual: false })
  })
  it('sin tiempo medido, no se inventa', () => {
    const c = contrastar(p, res({ ms: null, coste: null }))
    expect(c.tiempo).toMatchObject({ real: null, dentro: null })
    expect(c.frase).toBe('Lo hizo Haiku, como estaba previsto, y pasó npm test.')
  })
})

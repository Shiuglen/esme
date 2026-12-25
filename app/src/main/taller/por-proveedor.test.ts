import { describe, expect, it } from 'vitest'
import { porProveedorDe, veredictoDe } from './por-proveedor'
import { delProveedor } from './del-proveedor'
import type { Decision, Resultado } from './resultados'

const T0 = new Date(2026, 10, 2, 12).getTime()
let n = 0
const res = (p: Partial<Resultado> = {}): Resultado => ({
  v: 1, tarea: `t${n++}`, titulo: 'x', tipo: 'arreglar', inicio: T0, fin: T0, ms: 60_000,
  motor: 'claude-code', motorNombre: 'Claude', modelo: 'Haiku', proveedor: 'claude', forma: 'suscripcion',
  estado: 'verificado', turnos: 1, ficheros: 1, fichas: { entrada: 1000, salida: 100, cacheLectura: 0, cacheEscritura: 0 }, coste: 0.1,
  ...p,
})
const dec = (que: Decision['que'], o: Partial<Decision> = {}): Decision => ({ que, cuando: T0, turno: 1, ante: 'verificado', ...o })
const clave = (p: Partial<Resultado> = {}) => res({ motor: 'esme', motorNombre: 'Esme', modelo: 'DeepSeek V3 · OpenRouter', proveedor: 'clave:openrouter', forma: 'clave', ...p })

describe('el veredicto de una tarea, para saber con quién aciertas', () => {
  it('lo que pasó su comprobación o aplicaste salió bien; lo que falló, no', () => {
    expect(veredictoDe(res({ estado: 'verificado' }))).toBe('bien')
    expect(veredictoDe(res({ estado: 'texto', aplicada: true }))).toBe('bien')
    expect(veredictoDe(res({ estado: 'falla' }))).toBe('mal')
    expect(veredictoDe(res({ estado: 'error' }))).toBe('mal')
  })
  it('lo que aún no has juzgado no cuenta ni a favor ni en contra', () => {
    expect(veredictoDe(res({ estado: 'texto' }))).toBeNull()
    expect(veredictoDe(res({ estado: 'sin-pruebas' }))).toBeNull()
    expect(veredictoDe(res({ estado: 'sin-cambios' }))).toBeNull()
  })
  it('una tarea parada no la juzgó nadie: se cortó; pero si luego dijiste algo, cuenta tu palabra', () => {
    expect(veredictoDe(res({ estado: 'parada' }))).toBeNull()
    expect(veredictoDe(res({ estado: 'parada', decisiones: [dec('descartar', { ante: 'parada' })] }))).toBe('mal')
    expect(veredictoDe(res({ estado: 'parada', aplicada: true }))).toBe('bien')
  })
  it('tu palabra gana a la consola: lo que deshiciste o descartaste salió mal aunque pasara sus pruebas', () => {
    expect(veredictoDe(res({ estado: 'verificado', decisiones: [dec('deshacer')] }))).toBe('mal')
    expect(veredictoDe(res({ estado: 'verificado', decisiones: [dec('descartar')] }))).toBe('mal')
    expect(veredictoDe(res({ estado: 'texto', decisiones: [dec('descartar')] }))).toBe('mal')
  })
  it('manda tu última palabra: aplicarla después de deshacerla vuelve a ser un acierto', () => {
    expect(veredictoDe(res({ estado: 'verificado', aplicada: true, decisiones: [dec('deshacer'), dec('aceptar')] }))).toBe('bien')
    expect(veredictoDe(res({ estado: 'texto', decisiones: [dec('aceptar'), dec('deshacer')] }))).toBe('mal')
  })
  it('quedarte con un futuro sin aplicarlo también es darlo por bueno', () => {
    expect(veredictoDe(res({ estado: 'texto', decisiones: [dec('aceptar')] }))).toBe('bien')
  })
  it('descartar sin culpa (otro futuro que también valía, o cortada a medias) no es un «no»', () => {
    expect(veredictoDe(res({ estado: 'texto', decisiones: [dec('descartar', { sinCulpa: true })] }))).toBeNull()
    expect(veredictoDe(res({ estado: 'verificado', decisiones: [dec('descartar', { sinCulpa: true })] }))).toBe('bien')
  })
  it('corregirla o volver a un turno no es un veredicto: sigue contando cómo acabó', () => {
    expect(veredictoDe(res({ estado: 'verificado', decisiones: [dec('corregir')] }))).toBe('bien')
    expect(veredictoDe(res({ estado: 'texto', decisiones: [dec('volver')] }))).toBeNull()
  })
})

describe('con quién aciertas, por proveedor y forma de pago', () => {
  it('cuenta cada proveedor aparte, con las que juzgaste y las que salieron bien', () => {
    const p = porProveedorDe([res(), res({ estado: 'falla' }), res({ estado: 'texto' }), clave(), clave({ estado: 'error' })])
    expect(p.map((x) => [x.proveedor, x.forma, x.tareas, x.bien])).toEqual([['claude', 'suscripcion', 2, 1], ['clave:openrouter', 'clave', 2, 1]])
  })
  it('lo que pasó a otra porque se quedó sin cuota no cuenta para ninguna de las dos como fallo de la primera', () => {
    const corta = res({ tarea: 'a', estado: 'error' })
    const sigue = clave({ tarea: 'b', relevoDe: 'a', estado: 'verificado' })
    const p = porProveedorDe([corta, sigue])
    expect(p.map((x) => [x.proveedor, x.tareas, x.bien])).toEqual([['clave:openrouter', 1, 1]])
  })
  it('el coste de un acierto incluye lo que costaron las que salieron mal', () => {
    const [p] = porProveedorDe([clave({ coste: 0.03 }), clave({ coste: 0.01, estado: 'falla' })])
    expect(p.coste).toBeCloseTo(0.04)
    expect(p.porBien).toBeCloseTo(0.04)
  })
  it('si de alguna no se sabe el coste, no se inventa: queda el peso, que se sabe siempre', () => {
    const [p] = porProveedorDe([res({ coste: 0.1 }), res({ coste: null })])
    expect(p.coste).toBeNull()
    expect(p.porBien).toBeNull()
    expect(p.pesoPorBien).toBeGreaterThan(0)
  })
  it('sin precio dicho por el motor, el del catálogo', () => {
    const [p] = porProveedorDe([clave({ coste: null, fichas: { entrada: 1_000_000, salida: 0, cacheLectura: 0, cacheEscritura: 0 } })],
      { precio: () => ({ coste: { entrada: 2, salida: 8 } }) })
    expect(p.coste).toBeCloseTo(2)
  })
  it('sin ningún acierto no hay coste por acierto', () => {
    const [p] = porProveedorDe([clave({ estado: 'falla' })])
    expect(p.porBien).toBeNull()
    expect(p.pesoPorBien).toBeNull()
  })
  it('cuenta en cuántas tuviste que corregirla, de las que juzgaste', () => {
    const [p] = porProveedorDe([res({ decisiones: [dec('corregir'), dec('corregir')] }), res({ decisiones: [dec('volver')] }), res(), res({ estado: 'texto', decisiones: [dec('corregir')] })])
    expect(p.tareas).toBe(3)
    expect(p.corregidas).toBe(2)
  })
  it('un mismo proveedor con dos formas de pago (su cuenta gratis y su suscripción) cuenta aparte en cada una', () => {
    const p = porProveedorDe([res({ proveedor: 'gemini', forma: 'cuenta' }), res({ proveedor: 'gemini', forma: 'suscripcion', estado: 'falla' })])
    expect(p.map((x) => [x.forma, x.tareas, x.bien]).sort()).toEqual([['cuenta', 1, 1], ['suscripcion', 1, 0]])
  })
  it('los futuros de una misma petición cuentan cada uno para su proveedor', () => {
    const p = porProveedorDe([res({ arena: 'futuros:1', aplicada: true }), clave({ arena: 'futuros:1', estado: 'falla' })])
    expect(p.map((x) => [x.proveedor, x.tareas, x.bien])).toEqual([['claude', 1, 1], ['clave:openrouter', 1, 0]])
  })
  it('sabe cuándo acabó la última y ordena por cuántas le diste', () => {
    const p = porProveedorDe([clave({ fin: T0 + 5 }), res({ fin: T0 + 1 }), res({ fin: T0 + 9 })])
    expect(p.map((x) => [x.proveedor, x.ultima])).toEqual([['claude', T0 + 9], ['clave:openrouter', T0 + 5]])
  })
  it('un proveedor con todas sin juzgar no sale', () => {
    expect(porProveedorDe([res({ estado: 'texto' }), res({ estado: 'parada' })])).toEqual([])
  })
})

describe('lo de un proveedor, para decirlo donde se elige', () => {
  it('el de ese proveedor y esa forma de pago, no el de otra forma del mismo', () => {
    const todos = porProveedorDe([res(), res({ estado: 'falla' }), res({ forma: 'clave', proveedor: 'clave:anthropic' }),
      res({ forma: 'cuenta' }), res({ forma: 'cuenta' }), res({ forma: 'cuenta' })])
    expect(delProveedor(todos, 'claude', 'suscripcion')).toMatchObject({ tareas: 2, bien: 1 })
    expect(delProveedor(todos, 'chatgpt', 'suscripcion')).toBeNull()
  })
  it('«tus claves» (el motor propio sin modelo dicho) junta todas tus claves', () => {
    // también lo que hizo sin modelo dicho (su proveedor es «tus claves»); no otro proveedor que cobre por clave
    const todos = porProveedorDe([clave(), clave({ estado: 'falla', coste: 0.3 }), clave({ proveedor: 'clave:together', coste: 0.2 }), res(),
      clave({ proveedor: 'claves', modelo: null, coste: 0.1 }), res({ motor: 'otro', proveedor: 'agente:otro', forma: 'clave' })])
    const c = delProveedor(todos, 'claves', 'clave')!
    expect(c).toMatchObject({ proveedor: 'claves', forma: 'clave', tareas: 4, bien: 3 })
    expect(c.coste).toBeCloseTo(0.7)
    expect(c.porBien).toBeCloseTo(0.7 / 3)
    expect(c.pesoPorBien).toBe(c.peso / 3)
  })
  it('si de alguna clave no se sabe el precio, el coste de todas tampoco', () => {
    const todos = porProveedorDe([clave(), clave({ proveedor: 'clave:together', coste: null, modelo: 'raro · Together' })])
    expect(delProveedor(todos, 'claves', 'clave')?.coste).toBeNull()
  })
  it('sin ninguna clave juzgada, nada', () => {
    expect(delProveedor(porProveedorDe([res()]), 'claves', 'clave')).toBeNull()
  })
})

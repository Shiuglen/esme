import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Almacen } from './almacen'
import { Coordinadora, type DepsCoordinadora } from './coordinadora'
import { NADA } from './coordinadora-contexto'
import { Director, type Despertar } from './director'
import { TallerFalso } from './fixtures/taller-falso'
import type { EventoProyecto } from './modelo'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto =>
  ({ tipo: 'proyecto', id: 'p1', nombre: 'P', objetivo: 'Una página de proyectos', carpetas: ['/home/operador/Daimon'], por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id}`, por: OPERADOR, ...x })
let nm = 0
const escribes = (texto: string): EventoProyecto => ({ tipo: 'mensaje', id: `j${++nm}`, por: OPERADOR, a: { proyecto: true }, texto })

// Lo que contesta un modelo: herramientas a llamar, o texto. Cada paso gasta 100 de entrada y 20 de salida.
const uso = { inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } }
type Paso = { herramientas: Array<[string, object]> } | { texto: string } | { falla: string }
const llama = (...herramientas: Array<[string, object]>): Paso => ({ herramientas })
const dice = (texto: string): Paso => ({ texto })
let nc = 0
const respuesta = (p: Paso) => {
  if ('falla' in p) throw new Error(p.falla)
  if ('texto' in p) return { content: [{ type: 'text' as const, text: p.texto }], finishReason: { unified: 'stop' as const, raw: undefined }, usage: uso, warnings: [] }
  return { content: p.herramientas.map(([toolName, i]) => ({ type: 'tool-call' as const, toolCallId: `c${++nc}`, toolName, input: JSON.stringify(i) })), finishReason: { unified: 'tool-calls' as const, raw: undefined }, usage: uso, warnings: [] }
}
/** Un modelo que sigue un guion; acabado el guion, no tiene nada que contar. */
const guion = (id: string, ...pasos: Paso[]) => new MockLanguageModelV4({ provider: id.split('/')[0], modelId: id, doGenerate: async () => respuesta(pasos.shift() ?? dice(NADA)) })
const roto = (id: string, error = 'el proveedor no contesta') => guion(id, { falla: error }, { falla: error }, { falla: error })

let dir: string, taller: TallerFalso, director: Director, coord: Coordinadora, modelos: Record<string, MockLanguageModelV4>, pensando: Array<[string, boolean]>
let ids = 0
function monta(m: Record<string, MockLanguageModelV4>, x: Partial<DepsCoordinadora> = {}) {
  modelos = m
  coord = new Coordinadora({
    director, esperaMs: 5, nuevoId: () => `c${++ids}`, alPensar: (p, s) => pensando.push([p, s]),
    modelos: async () => Object.keys(modelos).map((id) => ({ id, nombre: id })), hacerModelo: (id) => modelos[id], ...x,
  })
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'coordinadora-'))
  taller = new TallerFalso()
  pensando = []
  director = new Director({ almacen: new Almacen(dir, { aparato: 'pc' }), taller, despertar: (p, d) => coord?.despertar(p, d), nuevoId: () => `d${++ids}` })
})
afterEach(() => { coord?.cerrar(); rmSync(dir, { recursive: true, force: true }) })
/** Deja pasar la espera y la vuelta que haya en marcha. */
const deja = async () => { await new Promise((r) => setTimeout(r, 20)); await coord.pensar('p1') }
const charla = () => director.estado('p1')!.mensajes.filter((m) => 'proyecto' in m.a).map((m) => [m.por.tipo, m.texto])
const lePidieron = (m: MockLanguageModelV4, n = 0) => JSON.stringify(m.doGenerateCalls[n].prompt)

describe('la coordinadora', () => {
  it('al nacer el proyecto reparte el trabajo en hilos; arrancan cuando el plan lo dice y lo que te cuenta queda en la conversación', async () => {
    monta({ 'openrouter/a': guion('openrouter/a',
      llama(['crear_hilo', { titulo: 'El núcleo', encargo: 'Haz el modelo en src/core', zonas: ['src/core/**'] }]),
      llama(['crear_hilo', { titulo: 'La vista', encargo: 'Haz la página', dependeDe: ['el-nucleo'], motor: 'qwen' }]),
      dice('Lo repartí en dos hilos: la vista espera al núcleo.')) })
    await director.crear([nace()])
    await deja()
    const e = director.estado('p1')!
    expect(e.orden).toEqual(['el-nucleo', 'la-vista'])
    expect(e.hilos['la-vista']).toMatchObject({ dependeDe: ['el-nucleo'], motor: 'qwen', por: { tipo: 'coordinadora' } })
    expect(taller.lanzadas.map((l) => l.titulo)).toEqual(['El núcleo'])
    expect(charla()).toEqual([['coordinadora', 'Lo repartí en dos hilos: la vista espera al núcleo.']])
    // lo que gastó pensar cuenta en el proyecto: tres pasos
    expect(e.uso).toMatchObject({ entrada: 300, salida: 60 })
    // lo que ve: quién es, el objetivo y por qué la despertaron
    const m = modelos['openrouter/a']
    expect(lePidieron(m)).toContain('Objetivo: Una página de proyectos')
    expect(lePidieron(m)).toContain('Se acaba de crear el proyecto')
    expect(pensando).toEqual([['p1', true], ['p1', false]])
  })

  it('en «pregunta», cada hilo que crea espera tu sí; decir que no lo para sin lanzarlo', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', llama(['crear_hilo', { titulo: 'A', encargo: 'Haz a' }], ['crear_hilo', { titulo: 'B', encargo: 'Haz b' }])) })
    await director.crear([nace({ autonomia: 'pregunta' })])
    await deja()
    let e = director.estado('p1')!
    expect(taller.lanzadas).toEqual([])
    const [da, db] = Object.values(e.decisiones)
    expect(da).toMatchObject({ pregunta: '¿Arranco «A»?', hilo: 'a', bloquea: true, recomendada: 0 })
    expect(lePidieron(modelos['openrouter/a'], 1)).toContain('Espera a que la persona diga que sí.')
    e = director.hacer('p1', [{ tipo: 'decidido', decision: da.id, elegida: 1, quien: OPERADOR }])
    expect(e.hilos.a).toMatchObject({ estado: 'parado', motivo: 'dijiste que no' })
    director.hacer('p1', [{ tipo: 'decidido', decision: db.id, elegida: 0, quien: OPERADOR }])
    await new Promise((r) => setTimeout(r, 0))
    expect(taller.lanzadas.map((l) => l.titulo)).toEqual(['B'])
  })

  it('te pregunta con opciones y una recomendada; si bloquea, el hilo espera tu respuesta', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', llama(['preguntar', { pregunta: '¿Borro la rama vieja?', hilo: 'a', bloquea: true, recomendada: 1, motivo: 'No tiene vuelta atrás',
      opciones: [{ etiqueta: 'Sí', consecuencia: 'Se borra.' }, { etiqueta: 'No', consecuencia: 'Se queda.' }] }])) })
    await director.crear([nace({ cupo: 1 }), hilo('z'), hilo('a')])
    await deja()
    const [d] = Object.values(director.estado('p1')!.decisiones)
    expect(d).toMatchObject({ pregunta: '¿Borro la rama vieja?', hilo: 'a', bloquea: true, recomendada: 1, motivo: 'No tiene vuelta atrás', por: { tipo: 'coordinadora' }, estado: 'abierta' })
    expect(lePidieron(modelos['openrouter/a'], 1)).toContain('Se lo pregunté.')
    // z acaba y deja hueco, pero a no entra hasta que contestes
    director.hacer('p1', [{ tipo: 'hilo-estado', hilo: 'z', estado: 'hecho' }])
    await new Promise((r) => setTimeout(r, 0))
    expect(taller.lanzadas.map((l) => l.titulo)).toEqual(['Hacer z'])
  })

  it('si no tiene nada que contarte, no lo apunta; el gasto, sí', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', dice(`${NADA}`)) })
    await director.crear([nace()])
    await deja()
    expect(charla()).toEqual([])
    expect(director.estado('p1')!.uso).toMatchObject({ entrada: 100, salida: 20 })
  })

  it('lo que falla en una herramienta se lo cuenta al modelo, que puede corregirse', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', llama(['decir_a_hilo', { hilo: 'nadie', texto: 'hola' }]), llama(['reintentar_hilo', { hilo: 'a' }])) })
    await director.crear([nace(), hilo('a')])
    await deja()
    const m = modelos['openrouter/a']
    expect(lePidieron(m, 1)).toMatch(/No se pudo: .*nadie/)
    // reintentar un hilo que trabaja no tiene sentido: tampoco rompe la vuelta
    expect(lePidieron(m, 2)).toContain('No se pudo')
    expect(director.estado('p1')!.hilos.a.estado).toBe('trabajando')
  })

  it('le habla al agente que trabaja, anota, ajusta, para y reintenta: lo mismo que haría una persona', async () => {
    monta({ 'openrouter/a': guion('openrouter/a',
      llama(['decir_a_hilo', { hilo: 'a', texto: 'usa el verde de la piel' }], ['anotar', { tema: 'estilo', texto: 'el verde de la piel' }], ['ajustar', { cupo: 1, reglas: ['Pruebas primero'] }]),
      llama(['parar_hilo', { hilo: 'a', motivo: 'va por mal camino' }]),
      llama(['reintentar_hilo', { hilo: 'a' }])) })
    await director.crear([nace({ cupo: 2 }), hilo('a'), hilo('b')])
    await deja()
    const e = director.estado('p1')!
    expect(taller.dichos).toEqual([['t1', 'usa el verde de la piel']])
    expect(e.mensajes.find((x) => 'hilo' in x.a)).toMatchObject({ por: { tipo: 'coordinadora' }, a: { hilo: 'a' } })
    expect(e.memoria.estilo).toMatchObject({ texto: 'el verde de la piel', autor: { tipo: 'coordinadora' } })
    expect(e.proyecto).toMatchObject({ cupo: 1, reglas: ['Pruebas primero'] })
    expect(taller.paradas).toEqual(['t1'])
    // parado y vuelto a la cola: con cupo 1 y b trabajando, espera su turno
    expect(e.hilos.a).toMatchObject({ estado: 'en-cola' })
    expect(lePidieron(modelos['openrouter/a'], 2)).toContain('Parado.')
  })

  it('el que para un hilo queda dicho', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', llama(['parar_hilo', { hilo: 'a', motivo: 'va por mal camino' }])) })
    await director.crear([nace(), hilo('a')])
    await deja()
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'parado', motivo: 'la coordinadora: va por mal camino' })
  })

  it('traer a tu carpeta solo lo puede con manos libres; en lo demás, ni lo ve', async () => {
    monta({ 'openrouter/a': guion('openrouter/a') })
    await director.crear([nace()])
    await deja()
    const nombres = (n: number) => (modelos['openrouter/a'].doGenerateCalls[n].tools ?? []).map((t) => t.name)
    expect(nombres(0)).not.toContain('traer_hilo')
    expect(nombres(0)).toEqual(expect.arrayContaining(['crear_hilo', 'decir_a_hilo', 'preguntar', 'anotar', 'parar_hilo', 'reintentar_hilo', 'ajustar', 'cerrar']))
    director.hacer('p1', [{ tipo: 'ajuste', cambios: { autonomia: 'manos-libres' }, por: OPERADOR }, escribes('trae lo que esté listo')])
    await deja()
    expect(nombres(1)).toContain('traer_hilo')
  })

  it('con manos libres trae lo que está para revisar', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', dice(NADA), llama(['traer_hilo', { hilo: 'a' }])) })
    await director.crear([nace({ autonomia: 'manos-libres' }), hilo('a')])
    await deja()
    await director.alCambiarTarea(taller.mover('t1', { estado: 'lista', cambios: { ficheros: 1, mas: 1, menos: 0, lista: [{ ruta: 'x.ts', mas: 1, menos: 0, binario: false }] } }))
    await deja()
    expect(taller.aplicadas).toEqual(['t1'])
  })

  it('no da el proyecto por hecho mientras quede trabajo; cuando no queda, lo cierra con su resumen', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', llama(['cerrar', { resumen: 'Hecho' }]), dice(NADA), llama(['cerrar', { resumen: 'Entregué la página.' }])) })
    await director.crear([nace(), hilo('a')])
    await deja()
    expect(lePidieron(modelos['openrouter/a'], 1)).toContain('Aún no: quedan hilos sin acabar (a)')
    expect(director.estado('p1')!.proyecto.estado).toBe('activo')
    director.hacer('p1', [{ tipo: 'hilo-estado', hilo: 'a', estado: 'hecho' }])
    coord.despertar('p1', { tipo: 'hilo', hilo: 'a', estado: 'hecho' })
    await deja()
    const e = director.estado('p1')!
    expect(e.proyecto.estado).toBe('hecho')
    expect(charla()).toEqual([['coordinadora', 'Entregué la página.']])
  })

  it('si un modelo falla prueba otro, de otro proveedor antes de repetir; si fallan todos, lo dice una vez', async () => {
    monta({ 'openrouter/a': roto('openrouter/a'), 'openrouter/b': guion('openrouter/b', dice('desde b')), 'cerebras/c': guion('cerebras/c', dice('desde c')), 'groq/d': guion('groq/d') })
    await director.crear([nace()])
    await deja()
    expect(charla()).toEqual([['coordinadora', 'desde c']])
    expect(modelos['openrouter/b'].doGenerateCalls).toHaveLength(0)
    expect(modelos['groq/d'].doGenerateCalls).toHaveLength(0)   // con c bastó

    monta({ 'openrouter/a': roto('openrouter/a'), 'cerebras/c': roto('cerebras/c'), 'groq/d': roto('groq/d', 'sin cuota'), 'groq/e': guion('groq/e', dice('demasiado tarde')) })
    director.hacer('p1', [escribes('¿sigues?')])
    await deja()
    // lo que pasa después sin que le hables no repite el aviso (si le vuelves a escribir, sí te contesta)
    coord.despertar('p1', { tipo: 'hilo', hilo: 'x', estado: 'fallido' })
    await deja()
    const avisos = charla().filter(([quien]) => quien === 'esme')
    expect(avisos).toEqual([['esme', expect.stringContaining('openrouter/a: el proveedor no contesta · cerebras/c: el proveedor no contesta · groq/d: sin cuota')]])
    expect(modelos['groq/e'].doGenerateCalls).toHaveLength(0)
  })

  it('el modelo que pide el proyecto va primero', async () => {
    monta({ 'openrouter/a': guion('openrouter/a', dice('a')), 'groq/d': guion('groq/d', dice('d')) })
    await director.crear([nace({ coordinadora: { modelo: 'groq/d' } })])
    await deja()
    expect(charla()).toEqual([['coordinadora', 'd']])
  })

  it('sin modelos, te dice cómo darle uno, sin repetirse', async () => {
    monta({})
    await director.crear([nace()])
    await deja()
    coord.despertar('p1', { tipo: 'decidido', decision: 'x' })
    await deja()
    expect(charla()).toEqual([['esme', expect.stringContaining('pega una clave en Ajustes › Proveedores › Tus claves')]])
    monta({}, { modelos: async () => { throw new Error('el llavero no abre') } })
    coord.despertar('p1', { tipo: 'decidido', decision: 'x' })
    await deja()
    expect(charla()).toHaveLength(1)
  })

  it('que un hilo arranque o vuelva a la cola no la despierta; lo que llega junto lo piensa una vez', async () => {
    monta({ 'openrouter/a': guion('openrouter/a') })
    await director.crear([nace(), hilo('a')])
    await deja()
    const m = modelos['openrouter/a']
    const antes = m.doGenerateCalls.length
    coord.despertar('p1', { tipo: 'hilo', hilo: 'a', estado: 'trabajando' })
    coord.despertar('p1', { tipo: 'hilo', hilo: 'a', estado: 'en-cola' })
    await deja()
    expect(m.doGenerateCalls).toHaveLength(antes)
    const e = director.hacer('p1', [escribes('primero esto'), escribes('y esto también')])
    coord.despertar('p1', { tipo: 'hilo', hilo: 'a', estado: 'fallido' })
    await deja()
    expect(m.doGenerateCalls).toHaveLength(antes + 1)
    expect(lePidieron(m, antes)).toContain('primero esto')
    expect(lePidieron(m, antes)).toContain('y esto también')
    expect(lePidieron(m, antes)).toContain('El hilo a «Hacer a» pasó a fallido')
    expect(e.mensajes).toHaveLength(2)
  })

  it('un proyecto en pausa solo piensa si le hablas', async () => {
    monta({ 'openrouter/a': guion('openrouter/a') })
    await director.crear([nace({}), hilo('a')])
    await deja()
    const m = modelos['openrouter/a']
    const antes = m.doGenerateCalls.length
    director.hacer('p1', [{ tipo: 'ajuste', cambios: { estado: 'pausado' }, por: OPERADOR }])
    coord.despertar('p1', { tipo: 'hilo', hilo: 'a', estado: 'fallido' })
    await deja()
    expect(m.doGenerateCalls).toHaveLength(antes)
    director.hacer('p1', [escribes('¿qué falta?')])
    await deja()
    expect(m.doGenerateCalls).toHaveLength(antes + 1)
  })

  it('piensa una vuelta a la vez por proyecto, y al cerrar no deja nada pendiente', async () => {
    let dentro = 0, maximo = 0
    const lento = new MockLanguageModelV4({ provider: 'openrouter', modelId: 'l', doGenerate: async () => {
      dentro++; maximo = Math.max(maximo, dentro); await new Promise((r) => setTimeout(r, 10)); dentro--; return respuesta(dice(NADA))
    } })
    monta({ 'openrouter/l': lento })
    await director.crear([nace()])
    coord.despertar('p1', { tipo: 'mensaje', id: 'x1' })
    const una = coord.pensar('p1')
    await new Promise((r) => setTimeout(r, 2))   // ya está pensando: lo que llega ahora va a la vuelta siguiente
    coord.despertar('p1', { tipo: 'mensaje', id: 'x2' })
    await Promise.all([una, coord.pensar('p1')])
    expect(lento.doGenerateCalls).toHaveLength(2)
    expect(maximo).toBe(1)
    coord.despertar('p1', { tipo: 'mensaje', id: 'x3' })
    coord.cerrar()
    await new Promise((r) => setTimeout(r, 20))
    expect(lento.doGenerateCalls).toHaveLength(2)
  })
})

describe('qué la despierta', () => {
  it('un proyecto que no existe no la hace pensar', async () => {
    monta({ 'openrouter/a': guion('openrouter/a') })
    coord.despertar('nadie', { tipo: 'mensaje', id: 'x' } satisfies Despertar)
    await new Promise((r) => setTimeout(r, 20))
    await coord.pensar('nadie')
    expect(modelos['openrouter/a'].doGenerateCalls).toHaveLength(0)
    expect(pensando).toEqual([])
  })
})

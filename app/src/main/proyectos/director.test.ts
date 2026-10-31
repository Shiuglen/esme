import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Almacen } from './almacen'
import { Director, type Despertar, type PuertoTaller } from './director'
import type { TareaVista } from './hilo-de-tareas'
import type { EventoProyecto } from './modelo'
import { PLANTILLAS_CASA, desdePlantilla } from './plantillas'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto =>
  ({ tipo: 'proyecto', id: 'p1', nombre: 'P', objetivo: 'O', carpetas: ['/home/operador/Daimon'], por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id}`, por: OPERADOR, ...x })
const cambios = (...rutas: string[]) => ({ ficheros: rutas.length, mas: 1, menos: 0, lista: rutas.map((ruta) => ({ ruta, mas: 1, menos: 0, binario: false })) })

/** Un Taller de mentira: guarda lo que se le pide y deja mover sus tareas a mano. */
class TallerFalso implements PuertoTaller {
  tareas = new Map<string, TareaVista>()
  lanzadas: Array<{ id: string; motor?: string; carpeta: string | null; texto: string; titulo: string; parche?: string }> = []
  parches = new Map<string, string>()
  textos = new Map<string, string>()
  paradas: string[] = []
  aplicadas: string[] = []
  dichos: Array<[string, string]> = []
  falla: string | null = null
  /** Cómo nace cada tarea (un Taller rápido puede acabarla antes de contestar). */
  nace: Partial<TareaVista> = {}
  async lanzar(p: { motor?: string; carpeta: string | null; texto: string; titulo: string; parche?: string }) {
    if (this.falla) return { error: this.falla }
    const id = `t${this.lanzadas.length + 1}`
    this.lanzadas.push({ id, ...p })
    this.tareas.set(id, { id, estado: 'preparando', cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, ...this.nace })
    return { id }
  }
  tarea(id: string) { return this.tareas.get(id) }
  async parche(id: string) { return this.parches.get(id) ?? '' }
  async ultimoTexto(id: string) { return this.textos.get(id) ?? '' }
  async parar(id: string) { this.paradas.push(id); this.mover(id, { estado: 'parada' }) }
  async aplicar(id: string) { this.aplicadas.push(id); this.mover(id, { aplicada: { cuando: 1, modo: 'carpeta', ficheros: 1 } }); return { ok: true as const } }
  async decir(id: string, texto: string) { this.dichos.push([id, texto]); return id === 'roto' ? { ok: false as const, error: 'el motor no contesta' } : { ok: true as const } }
  mover(id: string, x: Partial<TareaVista>) { const t = this.tareas.get(id)!; this.tareas.set(id, { ...t, ...x }); return this.tareas.get(id)! }
}

let dir: string, taller: TallerFalso, director: Director, despertares: Array<[string, Despertar]>
let ids = 0
const nuevo = () => new Director({ almacen: new Almacen(dir, { aparato: 'pc' }), taller, despertar: (id, d) => despertares.push([id, d]), nuevoId: () => `m${++ids}` })
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'director-')); taller = new TallerFalso(); despertares = []; director = nuevo() })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const mover = (id: string, x: Partial<TareaVista>) => director.alCambiarTarea(taller.mover(id, x))

describe('el director', () => {
  it('al crear un proyecto arranca lo que el plan diga, cada hilo con su contexto, en la carpeta del proyecto', async () => {
    const e = await director.crear([nace({ cupo: 2 }), hilo('a', { motor: 'qwen' }), hilo('b'), hilo('c'), hilo('d', { dependeDe: ['a'] })])
    expect(taller.lanzadas.map((l) => [l.titulo, l.motor, l.carpeta])).toEqual([['Hacer a', 'qwen', '/home/operador/Daimon'], ['Hacer b', undefined, '/home/operador/Daimon']])
    expect(taller.lanzadas[0].texto).toContain('## Tu parte: Hacer a\nHaz a')
    expect(e.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1'] })
    expect(e.hilos.c.estado).toBe('en-cola')
  })
  it('lo que hace la tarea lo cuenta el hilo; al acabar, entra el siguiente y la coordinadora se entera', async () => {
    await director.crear([nace({ cupo: 1 }), hilo('a'), hilo('b', { dependeDe: ['a'] })])
    await mover('t1', { estado: 'trabajando', cambios: cambios('x.ts') })
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'trabajando', ficheros: ['x.ts'] })
    taller.parches.set('t1', 'diff --git a/x.ts b/x.ts\n')
    taller.textos.set('t1', 'Hecho.\nNota: pruebas: corre vitest limpio')
    await mover('t1', { estado: 'lista' })
    const e = director.estado('p1')!
    expect(e.hilos.a.estado).toBe('para-revisar')
    expect(e.memoria.pruebas).toMatchObject({ texto: 'corre vitest limpio', autor: { tipo: 'hilo', id: 'a' } })
    // b arranca con el trabajo de a dentro de su copia, sin esperar a que lo revises
    expect(taller.lanzadas[1]).toMatchObject({ titulo: 'Hacer b', parche: 'diff --git a/x.ts b/x.ts\n' })
    expect(e.hilos.b).toMatchObject({ estado: 'trabajando', lleva: ['a'] })
    expect(despertares).toContainEqual(['p1', { tipo: 'hilo', hilo: 'a', estado: 'para-revisar' }])
  })
  it('el plan del motor es la lista de pasos del hilo, y solo se apunta si cambió', async () => {
    await director.crear([nace(), hilo('a')])
    const plan = { tipo: 'plan', pasos: [{ texto: 'Leer', estado: 'completed' }, { texto: 'Hacer', estado: 'in_progress' }] }
    director.alEventoTarea('t1', plan)
    director.alEventoTarea('t1', plan)
    director.alEventoTarea('t9', plan)
    const e = director.estado('p1')!
    expect(e.hilos.a.checklist).toEqual([{ texto: 'Leer', estado: 'hecho' }, { texto: 'Hacer', estado: 'en-curso' }])
    expect(new Almacen(dir, { aparato: 'pc' }).eventos('p1').filter((x) => x.tipo === 'checklist')).toHaveLength(1)
  })
  it('traer a casa un hilo lo da por hecho, con lo que llevaba dentro', async () => {
    await director.crear([nace(), hilo('a'), hilo('b', { dependeDe: ['a'] })])
    await mover('t1', { estado: 'lista', cambios: cambios('x.ts') })
    await mover('t2', { estado: 'lista', cambios: cambios('x.ts', 'y.ts') })
    expect(await director.traer('p1', 'a')).toEqual({ ok: false, error: '«Hacer a» va dentro de «Hacer b»: tráelo con él.' })
    await mover('t2', { estado: 'trabajando' })
    expect(await director.traer('p1', 'b')).toEqual({ ok: false, error: '«Hacer b» no tiene nada que traer.' })
    expect(taller.aplicadas).toEqual([])
    await mover('t2', { estado: 'lista' })
    const r = await director.traer('p1', 'b')
    expect(r).toEqual({ ok: true })
    const e = director.estado('p1')!
    expect(taller.aplicadas).toEqual(['t2'])
    expect(e.hilos.b.estado).toBe('hecho')
    expect(e.hilos.a).toMatchObject({ estado: 'hecho', motivo: 'se trajo a casa dentro de «Hacer b»' })
  })
  it('un relevo del Taller sigue siendo el mismo hilo, y lo que cuente la tarea vieja ya no manda', async () => {
    await director.crear([nace(), hilo('a')])
    await mover('t1', { estado: 'error', error: 'Free usage limit reached', relevoA: 't7' })
    taller.tareas.set('t7', { id: 't7', estado: 'trabajando', cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null })
    await mover('t7', { estado: 'trabajando' })
    director.alEventoTarea('t7', { tipo: 'plan', pasos: [{ texto: 'Seguir', estado: 'in_progress' }] })
    director.alEventoTarea('t1', { tipo: 'plan', pasos: [{ texto: 'Lo de antes', estado: 'pending' }] })
    expect(director.estado('p1')!.hilos.a.checklist).toEqual([{ texto: 'Seguir', estado: 'en-curso' }])
    await mover('t7', { estado: 'lista' })
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'hecho', tareas: ['t1', 't7'] })
  })
  it('un hilo que acaba nada más arrancar deja sitio al siguiente sin esperar a otro aviso del Taller', async () => {
    taller.nace = { estado: 'lista' }   // sin cambios: hecho en cuanto nace
    const e = await director.crear([nace({ cupo: 1 }), hilo('a'), hilo('b', { dependeDe: ['a'] }), hilo('c')])
    expect(taller.lanzadas.map((l) => l.titulo)).toEqual(['Hacer a', 'Hacer b', 'Hacer c'])
    expect(e.orden.map((h) => e.hilos[h].estado)).toEqual(['hecho', 'hecho', 'hecho'])
  })
  it('si no puede arrancar, el hilo falla con el motivo; reintentar lo vuelve a poner en marcha', async () => {
    taller.falla = 'No hay ningún agente instalado'
    await director.crear([nace(), hilo('a')])
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'fallido', motivo: 'no pudo arrancar: No hay ningún agente instalado' })
    taller.falla = null
    director.reintentarHilo('p1', 'a')
    await director.avanzar('p1')
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1'] })
    expect(() => director.reintentarHilo('p1', 'a')).toThrow(/no hay nada que reintentar/)
  })
  it('parar un hilo para su tarea', async () => {
    await director.crear([nace(), hilo('a')])
    const e = await director.pararHilo('p1', 'a')
    expect(taller.paradas).toEqual(['t1'])
    expect(e.hilos.a).toMatchObject({ estado: 'parado', motivo: 'lo paraste' })
  })
  it('lo que pide alguien y no casa con el proyecto no se apunta (nada a medias)', async () => {
    await director.crear([nace(), hilo('a')])
    expect(() => director.hacer('p1', [hilo('b'), hilo('a')])).toThrow(/no casa con el proyecto/)
    expect(director.estado('p1')!.orden).toEqual(['a'])
    expect(() => director.hacer('zeta', [hilo('b')])).toThrow(/No hay un proyecto/)
  })
  it('lo que le dices a un hilo le llega a su agente ya, sin cortar lo hecho; y si aún no arrancó, lo lleva en su encargo', async () => {
    await director.crear([nace({ cupo: 1 }), hilo('a'), hilo('b')])
    const r = await director.decirAHilo('p1', 'a', 'Mejor en verde')
    expect(r).toMatchObject({ entregado: true })
    expect(taller.dichos).toEqual([['t1', 'Mejor en verde']])
    expect(await director.decirAHilo('p1', 'b', 'Empieza por las pruebas')).toMatchObject({ entregado: false })
    expect(taller.dichos).toHaveLength(1)
    await mover('t1', { estado: 'lista' })   // sin cambios: a queda hecho y entra b
    expect(taller.lanzadas[1].texto).toContain('## Lo que te dijeron\n- tú: Empieza por las pruebas')
    expect(taller.lanzadas[0].texto).not.toContain('Empieza por las pruebas')
    await expect(director.decirAHilo('p1', 'a', 'otra cosa')).rejects.toThrow(/ya está hecho/)
    // decirle algo a un hilo no despierta a la coordinadora: no es para ella
    expect(despertares.filter(([, d]) => d.tipo === 'mensaje')).toEqual([])
  })
  it('a un hilo que falló se le apunta para cuando lo reintentes; si el motor no contesta, se dice', async () => {
    await director.crear([nace(), hilo('a'), hilo('b', { dependeDe: ['a'] })])
    await mover('t1', { estado: 'error', error: 'Se cayó' })
    expect(director.estado('p1')!.hilos.a.estado).toBe('fallido')
    expect(await director.decirAHilo('p1', 'a', 'Prueba con otro motor')).toMatchObject({ entregado: false })
    expect(taller.dichos).toEqual([])
    taller.tareas.set('roto', { id: 'roto', estado: 'trabajando', cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null })
    director.hacer('p1', [{ tipo: 'hilo-tarea', hilo: 'a', tarea: 'roto' }, { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' }])
    expect(await director.decirAHilo('p1', 'a', 'hola')).toMatchObject({ entregado: false, error: 'el motor no contesta' })
  })
  it('a un hilo cuyo trabajo ya va dentro de otro no se le dice nada: se le dice al que lo lleva', async () => {
    await director.crear([nace(), hilo('a'), hilo('b', { dependeDe: ['a'] })])
    await mover('t1', { estado: 'lista', cambios: cambios('x.ts') })
    await expect(director.decirAHilo('p1', 'a', 'cambia x')).rejects.toThrow('El trabajo de «Hacer a» ya va dentro de «Hacer b»: díselo a ese hilo.')
    expect(taller.dichos).toEqual([])
  })
  it('elegir una opción hace lo que dice: «No» para el hilo antes de que arranque, «Sí» lo deja salir', async () => {
    const pregunta = (h: string): EventoProyecto => ({ tipo: 'decision', id: `d-${h}`, pregunta: `¿Arranco «${h}»?`, recomendada: 0, hilo: h, bloquea: true, por: { tipo: 'coordinadora' }, opciones: [
      { etiqueta: 'Sí', consecuencia: 'Arranca' },
      { etiqueta: 'No', consecuencia: 'Se para', efectos: [{ tipo: 'hilo-estado', hilo: h, estado: 'parado', motivo: 'dijiste que no' }, { tipo: 'nota', tema: 'plan', texto: `Sin ${h}` }, { tipo: 'ajuste', cambios: { cupo: 2 } }] }] })
    await director.crear([nace(), hilo('a'), pregunta('a'), hilo('b'), pregunta('b')])
    expect(taller.lanzadas).toEqual([])
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd-a', elegida: 1, quien: OPERADOR }])
    await director.avanzar('p1')
    let e = director.estado('p1')!
    expect(e.hilos.a).toMatchObject({ estado: 'parado', motivo: 'dijiste que no' })
    expect(e.memoria.plan).toMatchObject({ texto: 'Sin a', autor: OPERADOR })
    expect(e.proyecto.cupo).toBe(2)
    expect(taller.lanzadas).toEqual([])
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd-b', elegida: 0, quien: OPERADOR }])
    await director.avanzar('p1')
    e = director.estado('p1')!
    expect(e.hilos.b.estado).toBe('trabajando')
    expect(taller.lanzadas.map((l) => l.titulo)).toEqual(['Hacer b'])
  })
  it('lo que una opción ya no puede cumplir se deja, y tu decisión cuenta igual', async () => {
    await director.crear([nace(), hilo('a'), { tipo: 'decision', id: 'd1', pregunta: '¿?', recomendada: 0, por: { tipo: 'coordinadora' }, opciones: [
      { etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'Para', consecuencia: '', efectos: [{ tipo: 'hilo-estado', hilo: 'a', estado: 'en-cola' }, { tipo: 'nota', tema: 't', texto: 'x' }] }] }])
    // a está trabajando: volver a ponerlo en cola desde «trabajando» no casa; la nota sí
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd1', elegida: 1, quien: OPERADOR }])
    const e = director.estado('p1')!
    expect(e.decisiones.d1.estado).toBe('elegida')
    expect(e.hilos.a.estado).toBe('trabajando')
    expect(e.memoria.t.texto).toBe('x')
    expect(taller.lanzadas).toHaveLength(1)
  })
  it('«No» sobre un hilo que ya trabaja para también a su agente; sobre uno hecho no hace nada', async () => {
    const no = (id: string, h: string): EventoProyecto => ({ tipo: 'decision', id, pregunta: '¿Sigo?', recomendada: 0, por: { tipo: 'coordinadora' }, opciones: [
      { etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '', efectos: [{ tipo: 'hilo-estado', hilo: h, estado: 'parado' }] }] })
    await director.crear([nace(), hilo('a'), hilo('b'), no('d1', 'a'), no('d2', 'b')])
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd1', elegida: 1, quien: OPERADOR }])
    expect(director.estado('p1')!.hilos.a.estado).toBe('parado')
    await Promise.resolve()
    expect(taller.paradas).toEqual(['t1'])
    await mover('t2', { estado: 'lista' })
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd2', elegida: 1, quien: OPERADOR }])
    expect(director.estado('p1')!.hilos.b.estado).toBe('hecho')
    expect(taller.paradas).toEqual(['t1'])
  })
  it('parar un hilo que acabó y espera revisión no toca a su tarea (su trabajo sigue ahí para traerlo)', async () => {
    await director.crear([nace(), hilo('a')])
    await mover('t1', { estado: 'lista', cambios: cambios('x.ts') })
    await director.pararHilo('p1', 'a')
    expect(taller.paradas).toEqual([])
    expect(() => director.hacer('p1', [{ tipo: 'decidido', decision: 'nada', elegida: 0, quien: OPERADOR }])).toThrow(/no casa con el proyecto/)
  })
  it('una opción que vuelve a poner en cola un hilo que falló lo reintenta', async () => {
    await director.crear([nace(), hilo('a'), { tipo: 'decision', id: 'd1', pregunta: '¿Reintento?', recomendada: 0, por: { tipo: 'coordinadora' }, opciones: [
      { etiqueta: 'Sí', consecuencia: '', efectos: [{ tipo: 'hilo-estado', hilo: 'a', estado: 'en-cola', motivo: 'otra vez' }] }, { etiqueta: 'No', consecuencia: '' }] }])
    await mover('t1', { estado: 'error', error: 'Se cayó' })
    director.hacer('p1', [{ tipo: 'decidido', decision: 'd1', elegida: 0, quien: OPERADOR }])
    await director.avanzar('p1')
    expect(director.estado('p1')!.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1', 't2'] })
  })
  it('tu mensaje y tu decisión despiertan a la coordinadora', async () => {
    const opciones = [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }]
    await director.crear([nace(), { tipo: 'decision', id: 'd1', pregunta: '¿Sí?', opciones, recomendada: 0, por: { tipo: 'coordinadora' } }])
    director.hacer('p1', [{ tipo: 'mensaje', id: 'm1', por: OPERADOR, a: { proyecto: true }, texto: 'Escala' }, { tipo: 'decidido', decision: 'd1', elegida: 1, quien: OPERADOR }])
    director.hacer('p1', [{ tipo: 'mensaje', id: 'm2', por: { tipo: 'coordinadora' }, a: { proyecto: true }, texto: 'Hecho' }])
    expect(despertares).toEqual([['p1', { tipo: 'mensaje', id: 'm1' }], ['p1', { tipo: 'decidido', decision: 'd1' }]])
  })
  it('al volver a abrir Esme se pone al día con lo que hicieron sus tareas, y lo que perdió su tarea vuelve a la cola', async () => {
    await director.crear([nace({ cupo: 3 }), hilo('a'), hilo('b'), hilo('c')])
    taller.mover('t1', { estado: 'lista', cambios: cambios('x.ts') })   // mientras Esme estaba cerrada
    taller.tareas.delete('t2')                                          // el Taller ya no la tiene
    const otro = new TallerFalso(); otro.tareas = taller.tareas; otro.lanzadas = [...taller.lanzadas]; taller = otro
    director = nuevo()
    await director.arrancar()
    const e = director.estado('p1')!
    expect(e.hilos.a.estado).toBe('para-revisar')
    // b se quedó sin agente: vuelve a la cola y el plan lo arranca otra vez
    expect(e.hilos.b).toMatchObject({ estado: 'trabajando', tareas: ['t2', 't4'] })
    expect(e.hilos.c.estado).toBe('trabajando')
  })
  it('un proyecto desde una plantilla de casa corre de punta a punta', async () => {
    const p = PLANTILLAS_CASA.find((x) => x.id === 'arreglar-fallo')!
    await director.crear(desdePlantilla(p, { id: 'p1', carpetas: ['/r'], por: OPERADOR, valores: { 'el fallo': 'el botón de exportar' } }))
    for (const id of ['t1', 't2', 't3']) {
      expect(taller.lanzadas.map((l) => l.id)).toContain(id)
      await mover(id, { estado: 'lista' })   // sin cambios: hecho
    }
    const e = director.estado('p1')!
    expect(e.orden.map((h) => e.hilos[h].estado)).toEqual(['hecho', 'hecho', 'hecho'])
    expect(taller.lanzadas[1].texto).toContain('el botón de exportar')
  })
})

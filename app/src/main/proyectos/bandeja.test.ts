import { describe, expect, it } from 'vitest'
import { bandeja } from './bandeja'
import { eventosDeTarea, estadoDeTarea, pasosDePlan, type TareaVista } from './hilo-de-tareas'
import type { EstadoHilo, EventoLeido, EventoProyecto } from './modelo'
import { aplicar, reducir } from './reductor'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const leidos = (evs: EventoProyecto[]): EventoLeido[] => evs.map((e, n) => ({ ...e, n, ts: 1000 + n }))
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto => ({ tipo: 'proyecto', id: 'p', nombre: 'P', objetivo: 'O', por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id}`, por: OPERADOR, ...x })
const estado = (h: string, e: EstadoHilo, motivo?: string): EventoProyecto => ({ tipo: 'hilo-estado', hilo: h, estado: e, ...(motivo ? { motivo } : {}) })
const proyecto = (...evs: EventoProyecto[]) => reducir(leidos(evs))!
const opciones = [{ etiqueta: 'En el PC', consecuencia: '' }, { etiqueta: 'En el 101', consecuencia: '' }]

describe('la bandeja', () => {
  it('lo que tiene a un agente parado por ti va primero; lo que puede esperar, al final', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), hilo('c'), hilo('d', { dependeDe: ['c'] }),
      { tipo: 'decision', id: 'd1', pregunta: '¿Dónde corre?', opciones, recomendada: 1, por: OPERADOR },
      estado('b', 'para-revisar'), { tipo: 'ficheros', hilo: 'b', rutas: ['x.ts', 'y.ts'] },
      estado('c', 'fallido', 'Se quedó sin cuota'),
      estado('a', 'te-espera', 'pide permiso para borrar dist'))
    expect(bandeja(e).map((x) => [x.tipo, x.frase])).toEqual([
      ['te-espera', '«Hacer a» te espera: pide permiso para borrar dist'],
      ['fallido', '«Hacer c» no pudo: Se quedó sin cuota'],
      ['bloqueado', '«Hacer d» necesitaba «Hacer c», que no acabó: ¿lo intento otra vez, sigo sin él o lo paro?'],
      ['para-revisar', '«Hacer b» terminó y tocó 2 ficheros: revisa y tráelo a casa'],
      ['decision', '¿Dónde corre? (mientras, sigo por «En el 101»)'],
    ])
  })
  it('una decisión que bloquea sube; una ya decidida desaparece', () => {
    const e = proyecto(nace(), hilo('a'), estado('a', 'para-revisar'),
      { tipo: 'decision', id: 'd1', pregunta: '¿Borro la rama vieja?', opciones, recomendada: 0, hilo: 'a', bloquea: true, por: OPERADOR },
      { tipo: 'decision', id: 'd2', pregunta: '¿Verde?', opciones, recomendada: 0, por: OPERADOR }, { tipo: 'decidido', decision: 'd2', elegida: 0, quien: OPERADOR })
    expect(bandeja(e).map((x) => [x.tipo, x.frase])).toEqual([
      ['decision', '¿Borro la rama vieja? («Hacer a» espera tu respuesta)'],
      ['para-revisar', '«Hacer a» terminó: revisa y tráelo a casa'],
    ])
  })
  it('lo que va dentro de la copia de otro hilo se revisa con él, no por separado', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), estado('a', 'para-revisar'),
      { tipo: 'testigo', hilo: 'b', desde: ['a'] }, estado('b', 'para-revisar'), { tipo: 'ficheros', hilo: 'b', rutas: ['x.ts'] })
    expect(bandeja(e).map((x) => x.frase)).toEqual(['«Hacer b» terminó y tocó un fichero (lleva lo de «Hacer a»): revisa y tráelo a casa'])
  })
  it('a igualdad de urgencia, lo que lleva más tiempo esperando va antes', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), estado('b', 'te-espera'), estado('a', 'te-espera'))
    expect(bandeja(e).map((x) => 'hilo' in x && x.hilo)).toEqual(['b', 'a'])
  })
  it('lo que se mueve solo no entra: esperar hueco o a otro hilo no te necesita', () => {
    const e = proyecto(nace({ cupo: 1 }), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a'] }), estado('a', 'trabajando'))
    expect(bandeja(e)).toEqual([])
  })
  it('el presupuesto gastado se dice una vez, aunque esperen varios hilos', () => {
    const e = proyecto(nace({ presupuesto: { tope: 2, moneda: 'USD' } }), hilo('a'), hilo('b'), hilo('c'), { tipo: 'uso', hilo: 'a', entrada: 1, salida: 1, coste: 2 })
    expect(bandeja(e).filter((x) => x.tipo === 'presupuesto').map((x) => x.frase)).toEqual(['Llegué al presupuesto (se gastó 2 de 2 USD): ¿lo subo o paro aquí?'])
  })
  it('los choques del radar entran entre lo que bloquea y lo que hay que revisar', () => {
    const e = proyecto(nace(), hilo('a', { zonas: ['app/**'] }), hilo('b'), estado('a', 'para-revisar'), estado('b', 'para-revisar'),
      { tipo: 'ficheros', hilo: 'a', rutas: ['app/x.ts', 'docs/y.md'] }, { tipo: 'ficheros', hilo: 'b', rutas: ['app/x.ts'] })
    expect(bandeja(e).map((x) => [x.tipo, x.frase])).toEqual([
      // los dos esperan lo mismo: va antes el que empezó antes (a se salió de su zona antes de que b tocara lo de a)
      ['choque', '«Hacer a» se salió de su zona: docs/y.md'],
      ['choque', '«Hacer a» y «Hacer b» tocaron app/x.ts: el segundo que traigas tendrá que mezclar'],
      ['para-revisar', '«Hacer a» terminó y tocó 2 ficheros: revisa y tráelo a casa'],
      ['para-revisar', '«Hacer b» terminó y tocó un fichero: revisa y tráelo a casa'],
    ])
  })
  it('cuando todo acabó, pregunta si el proyecto está hecho (una vez cerrado, ya no)', () => {
    const e = proyecto(nace(), hilo('a'), estado('a', 'hecho'))
    expect(bandeja(e).map((x) => x.tipo)).toEqual(['terminado'])
    expect(bandeja(aplicar(e, { tipo: 'ajuste', cambios: { estado: 'hecho' }, por: OPERADOR, n: 99, ts: 9999 }))).toEqual([])
  })
})

describe('el puente con el Taller', () => {
  const t = (x: Partial<TareaVista> = {}): TareaVista => ({ id: 't1', estado: 'trabajando', cambios: null, uso: { entrada: 0, salida: 0, pensamiento: 0 }, permiso: null, ...x })
  const cambios = (...rutas: string[]) => ({ ficheros: rutas.length, mas: 1, menos: 0, lista: rutas.map((ruta) => ({ ruta, mas: 1, menos: 0, binario: false })) })

  it('el estado del hilo es el de su tarea, contado como lo entiende quien lo mira', () => {
    expect(estadoDeTarea(t({ estado: 'preparando' }))).toEqual({ estado: 'trabajando' })
    expect(estadoDeTarea(t({ estado: 'esperando', permiso: { titulo: 'Borrar dist/', opciones: [] } }))).toEqual({ estado: 'te-espera', motivo: 'pide permiso para borrar dist/' })
    expect(estadoDeTarea(t({ estado: 'parada' }))).toEqual({ estado: 'parado' })
    expect(estadoDeTarea(t({ estado: 'error', error: 'Se cayó' }))).toEqual({ estado: 'fallido', motivo: 'Se cayó' })
  })
  it('lista no es hecho: con cambios sin traer está para revisar; traídos o sin cambios, hecho', () => {
    expect(estadoDeTarea(t({ estado: 'lista', cambios: cambios('a.ts') }))).toEqual({ estado: 'para-revisar' })
    expect(estadoDeTarea(t({ estado: 'lista', cambios: cambios('a.ts'), aplicada: { cuando: 1, modo: 'carpeta', ficheros: 1 } }))).toEqual({ estado: 'hecho' })
    expect(estadoDeTarea(t({ estado: 'lista', cambios: cambios() }))).toEqual({ estado: 'hecho', motivo: 'no tocó ningún fichero' })
    expect(estadoDeTarea(t({ estado: 'lista' }))).toEqual({ estado: 'hecho', motivo: 'no tocó ningún fichero' })
  })
  it('el plan del motor es la lista de pasos del hilo', () => {
    expect(pasosDePlan([{ texto: 'Leer', estado: 'completed' }, { texto: 'Hacer', estado: 'in_progress' }, { texto: 'Probar', estado: 'pending' }, { texto: 'Raro', estado: 'otro' }]))
      .toEqual([{ texto: 'Leer', estado: 'hecho' }, { texto: 'Hacer', estado: 'en-curso' }, { texto: 'Probar', estado: 'pendiente' }, { texto: 'Raro', estado: 'pendiente' }])
  })

  /** Aplica los eventos del puente al proyecto, como haría el director. */
  const seguir = (e: ReturnType<typeof proyecto>, tarea: TareaVista) => {
    const evs = eventosDeTarea(e.hilos.a, tarea)
    let x = e
    for (const [i, ev] of evs.entries()) x = aplicar(x, { ...ev, n: 100 + i, ts: 5000 + i })
    return { evs, e: x }
  }

  it('solo apunta lo que cambió: la misma tarea dos veces no escribe nada la segunda', () => {
    const base = proyecto(nace(), hilo('a'))
    const tarea = t({ estado: 'trabajando', cambios: cambios('a.ts'), uso: { entrada: 100, salida: 10, pensamiento: 0, coste: { cantidad: 0.02, moneda: 'USD' } } })
    const una = seguir(base, tarea)
    expect(una.evs.map((x) => x.tipo)).toEqual(['hilo-tarea', 'hilo-estado', 'ficheros', 'uso'])
    expect(una.e.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1'], ficheros: ['a.ts'], uso: { entrada: 100, salida: 10, coste: 0.02 } })
    expect(seguir(una.e, tarea).evs).toEqual([])
    // más uso y otro fichero: solo eso
    const otra = seguir(una.e, t({ estado: 'trabajando', cambios: cambios('a.ts', 'b.ts'), uso: { entrada: 300, salida: 10, pensamiento: 0, coste: { cantidad: 0.02, moneda: 'USD' } } }))
    expect(otra.evs).toEqual([{ tipo: 'ficheros', hilo: 'a', rutas: ['b.ts'] }, { tipo: 'uso', hilo: 'a', tarea: 't1', entrada: 300, salida: 10, coste: 0.02 }])
    expect(otra.e.hilos.a.uso.entrada).toBe(300)
  })
  it('una tarea que falla con relevo no hunde al hilo: el hilo sigue en la tarea que la continúa', () => {
    const base = seguir(proyecto(nace(), hilo('a')), t({ estado: 'trabajando' })).e
    const cae = seguir(base, t({ estado: 'error', error: 'Free usage limit reached', relevoA: 't2' }))
    expect(cae.evs).toEqual([{ tipo: 'hilo-tarea', hilo: 'a', tarea: 't2' }])
    expect(cae.e.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1', 't2'] })
    // lo que diga después la tarea vieja ya no mueve el estado del hilo; lo que diga la nueva, sí
    expect(seguir(cae.e, t({ estado: 'parada' })).evs).toEqual([])
    expect(seguir(cae.e, t({ id: 't2', estado: 'lista', cambios: cambios('x.ts') })).e.hilos.a.estado).toBe('para-revisar')
  })
  it('una tarea nueva del hilo (un reintento) manda desde que aparece', () => {
    const cayo = seguir(proyecto(nace(), hilo('a')), t({ estado: 'error', error: 'Se cayó' })).e
    const otra = seguir(cayo, t({ id: 't9', estado: 'trabajando' }))
    expect(otra.e.hilos.a).toMatchObject({ estado: 'trabajando', tareas: ['t1', 't9'] })
  })
  it('si cambia lo que pide, aunque siga esperándote, se apunta', () => {
    const pide = (titulo: string) => t({ estado: 'esperando', permiso: { titulo, opciones: [] } })
    const una = seguir(proyecto(nace(), hilo('a')), pide('Leer .env')).e
    const dos = seguir(una, pide('Borrar dist/'))
    expect(dos.evs).toEqual([{ tipo: 'hilo-estado', hilo: 'a', estado: 'te-espera', motivo: 'pide permiso para borrar dist/' }])
  })
  it('lo que decidió el proyecto manda: un hilo hecho no vuelve atrás y uno reencolado espera a su tarea nueva', () => {
    const lista = t({ estado: 'lista', cambios: cambios('a.ts') })
    const hecho = seguir(proyecto(nace(), hilo('a'), { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, estado('a', 'hecho')), lista)
    expect(hecho.evs.filter((x) => x.tipo === 'hilo-estado')).toEqual([])
    const cola = seguir(proyecto(nace(), hilo('a'), { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, estado('a', 'en-cola')), t({ estado: 'error', error: 'x' }))
    expect(cola.e.hilos.a.estado).toBe('en-cola')
  })
  it('sin relevo, el fallo es del hilo, con su motivo', () => {
    const e = seguir(proyecto(nace(), hilo('a')), t({ estado: 'error', error: 'El motor dejó de responder' })).e
    expect(e.hilos.a).toMatchObject({ estado: 'fallido', motivo: 'El motor dejó de responder' })
  })
  it('lo que se trajo a casa va a la biblioteca, una vez', () => {
    const lista = t({ estado: 'lista', cambios: cambios('a.ts'), aplicada: { cuando: 1, modo: 'carpeta', ficheros: 1, destino: '/home/operador/Daimon', commit: 'abc123' } })
    const r = seguir(proyecto(nace(), hilo('a')), lista)
    expect(r.e.resultados).toMatchObject([{ tipo: 'commit', ref: 'abc123', titulo: '1 ficheros en /home/operador/Daimon', hilo: 'a' }])
    expect(seguir(r.e, lista).evs).toEqual([])
    expect(seguir(proyecto(nace(), hilo('a')), t({ ...lista, aplicada: { cuando: 1, modo: 'rama', ficheros: 2, destino: 'esme/abc' } })).e.resultados).toMatchObject([{ tipo: 'rama', ref: 'esme/abc' }])
    expect(seguir(proyecto(nace(), hilo('a')), t({ ...lista, aplicada: { cuando: 1, modo: 'exportada', ficheros: 2, destino: '/tmp/x.patch' } })).e.resultados).toMatchObject([{ tipo: 'fichero', ref: '/tmp/x.patch' }])
  })
  it('sin gasto no apunta uso', () => {
    expect(eventosDeTarea(proyecto(nace(), hilo('a')).hilos.a, t()).map((x) => x.tipo)).toEqual(['hilo-tarea', 'hilo-estado'])
  })
})

import { describe, it, expect } from 'vitest'
import { aplicar, reducir } from './reductor'
import type { EventoLeido, EventoProyecto } from './modelo'

const OPERADOR = { tipo: 'persona', nombre: 'operador' } as const
const COORD = { tipo: 'coordinadora' } as const
// numera y pone hora a una lista de eventos, como saldrían del registro
const leidos = (evs: EventoProyecto[], t0 = 1000): EventoLeido[] => evs.map((e, n) => ({ ...e, n, ts: t0 + n }))
const nace: EventoProyecto = { tipo: 'proyecto', id: 'p1', nombre: 'Esme Proyectos', objetivo: 'Que Esme tenga proyectos', por: OPERADOR }
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto =>
  ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id}`, por: COORD, ...x })

describe('el proyecto nace de su primer evento', () => {
  it('sin el evento «proyecto» delante no hay proyecto', () => {
    expect(reducir([])).toBeNull()
    expect(reducir(leidos([hilo('a')]))).toBeNull()
  })
  it('lo que no dice se rellena con lo de casa: equilibrio, 3 a la vez, activo', () => {
    const e = reducir(leidos([nace]))!
    expect(e.proyecto).toEqual({ id: 'p1', nombre: 'Esme Proyectos', objetivo: 'Que Esme tenga proyectos', reglas: [], carpetas: [],
      autonomia: 'equilibrio', cupo: 3, estado: 'activo', creado: 1000 })
    expect(e.hilos).toEqual({}); expect(e.ignorados).toBe(0)
  })
  it('un segundo «proyecto» no lo cambia: se cuenta como ignorado', () => {
    const e = reducir(leidos([nace, { ...nace, nombre: 'Otro' } as EventoProyecto]))!
    expect(e.proyecto.nombre).toBe('Esme Proyectos'); expect(e.ignorados).toBe(1)
  })
  it('un cupo o una autonomía imposibles al nacer se quedan en los de casa', () => {
    const e = reducir(leidos([{ ...nace, cupo: 0, autonomia: 'loca' } as unknown as EventoProyecto]))!
    expect(e.proyecto.cupo).toBe(3); expect(e.proyecto.autonomia).toBe('equilibrio')
  })
})

describe('los hilos', () => {
  it('nacen en cola, en tu PC, sin pasos ni ficheros', () => {
    const e = reducir(leidos([nace, hilo('a')]))!
    expect(e.hilos.a).toMatchObject({ id: 'a', estado: 'en-cola', ejecutor: 'pc', dependeDe: [], zonas: [], tareas: [], lleva: [], checklist: [], ficheros: [], resultados: [],
      uso: { entrada: 0, salida: 0, coste: 0 }, usoTareas: {}, creado: 1001, actualizado: 1001, por: COORD })
    expect(e.orden).toEqual(['a'])
  })
  it('solo pueden depender de hilos que ya existen: así el registro no puede tener ciclos', () => {
    const e = reducir(leidos([nace, hilo('a'), hilo('b', { dependeDe: ['a'] }), hilo('c', { dependeDe: ['zeta'] })]))!
    expect(e.hilos.b.dependeDe).toEqual(['a'])
    expect(e.hilos.c).toBeUndefined(); expect(e.ignorados).toBe(1)
  })
  it('un hilo que depende de sí mismo, o con un id repetido o raro, no entra', () => {
    const e = reducir(leidos([nace, hilo('a'), hilo('a'), hilo('b', { dependeDe: ['b'] }), hilo('Con Espacios')]))!
    expect(Object.keys(e.hilos)).toEqual(['a']); expect(e.ignorados).toBe(3)
  })
  it('las dependencias y las zonas repetidas se cuentan una vez', () => {
    const e = reducir(leidos([nace, hilo('a'), hilo('b', { dependeDe: ['a', 'a'], zonas: ['app/**', 'app/**', ' '] })]))!
    expect(e.hilos.b.dependeDe).toEqual(['a']); expect(e.hilos.b.zonas).toEqual(['app/**'])
  })
  it('cambian de estado con su motivo, y el motivo se va cuando ya no hace falta', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'hilo-estado', hilo: 'a', estado: 'fallido', motivo: 'sin cuota' },
      { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' }]))!
    expect(e.hilos.a.estado).toBe('trabajando'); expect(e.hilos.a.motivo).toBeUndefined(); expect(e.hilos.a.actualizado).toBe(1003)
  })
  it('un estado que no existe, o el de un hilo que no existe, no se aplica', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'hilo-estado', hilo: 'a', estado: 'volando' } as unknown as EventoProyecto,
      { tipo: 'hilo-estado', hilo: 'nadie', estado: 'hecho' }]))!
    expect(e.hilos.a.estado).toBe('en-cola'); expect(e.ignorados).toBe(2)
  })
  it('las tareas del Taller se apuntan en orden y sin repetir (un relevo añade la suya)', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' },
      { tipo: 'hilo-tarea', hilo: 'a', tarea: 't2' }]))!
    expect(e.hilos.a.tareas).toEqual(['t1', 't2'])
  })
  it('la lista de pasos se sustituye entera; un estado raro cuenta como pendiente y los pasos vacíos se quitan', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'checklist', hilo: 'a', pasos: [{ texto: 'viejo', estado: 'hecho' }] },
      { tipo: 'checklist', hilo: 'a', pasos: [{ texto: ' Leer ', estado: 'hecho' }, { texto: 'Probar', estado: 'rarísimo' as 'hecho' }, { texto: '  ', estado: 'hecho' }] }]))!
    expect(e.hilos.a.checklist).toEqual([{ texto: 'Leer', estado: 'hecho' }, { texto: 'Probar', estado: 'pendiente' }])
  })
  it('una lista de pasos enorme se corta a 50', () => {
    const pasos = Array.from({ length: 80 }, (_, i) => ({ texto: `p${i}`, estado: 'pendiente' as const }))
    expect(reducir(leidos([nace, hilo('a'), { tipo: 'checklist', hilo: 'a', pasos }]))!.hilos.a.checklist).toHaveLength(50)
  })
  it('los ficheros tocados se suman sin repetir y ordenados', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'ficheros', hilo: 'a', rutas: ['b.ts', 'a.ts'] }, { tipo: 'ficheros', hilo: 'a', rutas: ['a.ts', 'c.ts', ''] }]))!
    expect(e.hilos.a.ficheros).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })
  it('el uso se suma al hilo y al proyecto; uno negativo o que no es número no cuenta', () => {
    const e = reducir(leidos([nace, hilo('a'), hilo('b'), { tipo: 'uso', hilo: 'a', entrada: 100, salida: 20, coste: 0.5 },
      { tipo: 'uso', hilo: 'b', entrada: 10, salida: 2 }, { tipo: 'uso', hilo: 'a', entrada: -5, salida: 1 }, { tipo: 'uso', hilo: 'a', entrada: Number.NaN, salida: 1 }]))!
    expect(e.hilos.a.uso).toEqual({ entrada: 100, salida: 20, coste: 0.5 })
    expect(e.uso).toEqual({ entrada: 110, salida: 22, coste: 0.5 }); expect(e.ignorados).toBe(2)
  })
  it('la cuenta de una tarea manda la última: repetirla no suma dos veces, y un relevo es otra tarea', () => {
    const e = reducir(leidos([nace, hilo('a'),
      { tipo: 'uso', hilo: 'a', tarea: 't1', entrada: 100, salida: 10, coste: 0.1 },
      { tipo: 'uso', hilo: 'a', tarea: 't1', entrada: 100, salida: 10, coste: 0.1 },   // el director, tras reiniciarse
      { tipo: 'uso', hilo: 'a', tarea: 't1', entrada: 150, salida: 30, coste: 0.2 },
      { tipo: 'uso', hilo: 'a', tarea: 't2', entrada: 40, salida: 5 },                  // el relevo
      { tipo: 'uso', entrada: 7, salida: 3, coste: 0.01 },                              // la coordinadora
      { tipo: 'uso', tarea: 't9', entrada: 1, salida: 1 },                               // una tarea sin hilo no vale
      { tipo: 'uso', hilo: 'zeta', entrada: 1, salida: 1 }]))!
    expect(e.hilos.a.uso).toEqual({ entrada: 190, salida: 35, coste: 0.2 })
    expect(e.hilos.a.usoTareas).toEqual({ t1: { entrada: 150, salida: 30, coste: 0.2 }, t2: { entrada: 40, salida: 5, coste: 0 } })
    expect(e.uso.entrada).toBe(197); expect(e.uso.salida).toBe(38); expect(e.uso.coste).toBeCloseTo(0.21)
    expect(e.ignorados).toBe(2)
  })
})

describe('el testigo', () => {
  it('un hilo solo lleva el trabajo de hilos de los que depende', () => {
    const e = reducir(leidos([nace, hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a', 'b'] }),
      { tipo: 'testigo', hilo: 'c', desde: ['a'] }, { tipo: 'testigo', hilo: 'c', desde: ['a', 'b'] },
      { tipo: 'testigo', hilo: 'a', desde: ['b'] }, { tipo: 'testigo', hilo: 'c', desde: [] }, { tipo: 'testigo', hilo: 'zeta', desde: ['a'] }]))!
    expect(e.hilos.c.lleva).toEqual(['a', 'b'])
    expect(e.hilos.a.lleva).toEqual([])
    expect(e.ignorados).toBe(3)
  })
})

describe('la biblioteca', () => {
  it('lo que entrega un hilo va a su ficha y a la del proyecto, y no se repite', () => {
    const r = { tipo: 'pr' as const, ref: 'https://github.com/Shiuglen/esme/pull/3', titulo: 'Proyectos' }
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'resultado', hilo: 'a', resultado: r }, { tipo: 'resultado', hilo: 'a', resultado: r },
      { tipo: 'resultado', resultado: { tipo: 'fichero', ref: 'docs/informe.md' } }]))!
    expect(e.hilos.a.resultados).toEqual([{ ...r, hilo: 'a', ts: 1002 }])
    expect(e.resultados.map((x) => x.ref)).toEqual([r.ref, 'docs/informe.md'])
  })
  it('un resultado de un hilo que no existe no entra', () => {
    const e = reducir(leidos([nace, { tipo: 'resultado', hilo: 'nadie', resultado: { tipo: 'enlace', ref: 'https://x' } }]))!
    expect(e.resultados).toEqual([]); expect(e.ignorados).toBe(1)
  })
})

describe('la conversación', () => {
  it('los mensajes al proyecto y a un hilo se guardan en orden; a un hilo que no existe, no', () => {
    const e = reducir(leidos([nace, hilo('a'), { tipo: 'mensaje', id: 'm1', por: OPERADOR, a: { proyecto: true }, texto: 'Escala' },
      { tipo: 'mensaje', id: 'm2', por: COORD, a: { hilo: 'a' }, texto: 'Hazlo con pruebas' }, { tipo: 'mensaje', id: 'm3', por: COORD, a: { hilo: 'zeta' }, texto: '?' }]))!
    expect(e.mensajes.map((m) => m.id)).toEqual(['m1', 'm2']); expect(e.mensajes[1]).toMatchObject({ a: { hilo: 'a' }, ts: 1003 })
    expect(e.ignorados).toBe(1)
  })
  it('un mensaje vacío o con un id repetido no entra', () => {
    const e = reducir(leidos([nace, { tipo: 'mensaje', id: 'm1', por: OPERADOR, a: { proyecto: true }, texto: '  ' },
      { tipo: 'mensaje', id: 'm2', por: OPERADOR, a: { proyecto: true }, texto: 'hola' }, { tipo: 'mensaje', id: 'm2', por: OPERADOR, a: { proyecto: true }, texto: 'otra vez' }]))!
    expect(e.mensajes.map((m) => m.texto)).toEqual(['hola']); expect(e.ignorados).toBe(2)
  })
})

describe('las decisiones', () => {
  const pide: EventoProyecto = { tipo: 'decision', id: 'd1', pregunta: '¿Dónde corre el hilo largo?', opciones: [{ etiqueta: 'En el PC', consecuencia: 'Sigue aquí' }, { etiqueta: 'En el 101', consecuencia: 'Sigue con el PC apagado' }], recomendada: 1, por: COORD }
  it('se abren con su recomendada y no bloquean salvo que se diga', () => {
    const d = reducir(leidos([nace, pide]))!.decisiones.d1
    expect(d).toMatchObject({ estado: 'abierta', recomendada: 1, bloquea: false, ts: 1001 })
  })
  it('se eligen una vez: una segunda respuesta no cambia lo elegido', () => {
    const e = reducir(leidos([nace, pide, { tipo: 'decidido', decision: 'd1', elegida: 0, quien: OPERADOR }, { tipo: 'decidido', decision: 'd1', elegida: 1, quien: OPERADOR }]))!
    expect(e.decisiones.d1).toMatchObject({ estado: 'elegida', elegida: 0, quien: OPERADOR, cuando: 1002 }); expect(e.ignorados).toBe(1)
  })
  it('cada opción guarda lo que hace al elegirla, y solo lo que se puede cumplir', () => {
    const conEfectos: EventoProyecto = { tipo: 'decision', id: 'd9', pregunta: '¿Arranco «a»?', recomendada: 0, por: COORD, opciones: [
      { etiqueta: 'Sí', consecuencia: 'Arranca' },
      { etiqueta: 'No', consecuencia: 'Se para', efectos: [{ tipo: 'hilo-estado', hilo: 'a', estado: 'parado', motivo: 'dijiste que no' }, { tipo: 'hilo-estado', hilo: 'zeta', estado: 'parado' },
        { tipo: 'hilo-estado', hilo: 'a', estado: 'hecho' } as never, { tipo: 'hilo', id: 'x' } as never, { tipo: 'nota', tema: 'plan', texto: 'Sin «a»' }, { tipo: 'nota', tema: ' ', texto: 'x' },
        { tipo: 'ajuste', cambios: { cupo: 1 } }, { tipo: 'ajuste', cambios: [] } as never, null as never] },
    ] }
    const e = reducir(leidos([nace, { tipo: 'hilo', id: 'a', titulo: 'A', encargo: 'a', por: OPERADOR }, conEfectos]))!
    expect(e.decisiones.d9.opciones[0]).toEqual({ etiqueta: 'Sí', consecuencia: 'Arranca' })
    expect(e.decisiones.d9.opciones[1].efectos).toEqual([{ tipo: 'hilo-estado', hilo: 'a', estado: 'parado', motivo: 'dijiste que no' }, { tipo: 'nota', tema: 'plan', texto: 'Sin «a»' }, { tipo: 'ajuste', cambios: { cupo: 1 } }])
  })
  it('sin opción elegida, la decisión se retira', () => {
    expect(reducir(leidos([nace, pide, { tipo: 'decidido', decision: 'd1', quien: COORD }]))!.decisiones.d1.estado).toBe('retirada')
  })
  it('una opción que no existe no se elige', () => {
    const e = reducir(leidos([nace, pide, { tipo: 'decidido', decision: 'd1', elegida: 4, quien: OPERADOR }]))!
    expect(e.decisiones.d1.estado).toBe('abierta'); expect(e.ignorados).toBe(1)
  })
  it('hacen falta de 2 a 4 opciones y una recomendada que exista', () => {
    const una = { ...pide, id: 'd2', opciones: [pide.tipo === 'decision' ? pide.opciones[0] : null] } as EventoProyecto
    const mala = { ...pide, id: 'd3', recomendada: 2 } as EventoProyecto
    const e = reducir(leidos([nace, una, mala]))!
    expect(e.decisiones).toEqual({}); expect(e.ignorados).toBe(2)
  })
})

describe('la memoria del proyecto', () => {
  it('una nota por tema; escribir otra vez el tema sube la versión y cuenta quién', () => {
    const e = reducir(leidos([nace, { tipo: 'nota', tema: 'disco', texto: 'Casi lleno', autor: OPERADOR }, { tipo: 'nota', tema: 'disco', texto: '2,5 GB libres', autor: { tipo: 'hilo', id: 'a' } }]))!
    expect(e.memoria.disco).toEqual({ tema: 'disco', texto: '2,5 GB libres', version: 2, autor: { tipo: 'hilo', id: 'a' }, ts: 1002 })
  })
  it('una nota vacía borra el tema de la memoria (queda en el registro)', () => {
    const e = reducir(leidos([nace, { tipo: 'nota', tema: 'disco', texto: 'x', autor: OPERADOR }, { tipo: 'nota', tema: 'disco', texto: '', autor: OPERADOR }]))!
    expect(e.memoria).toEqual({})
  })
})

describe('ajustes del proyecto', () => {
  it('cambian lo que dicen y nada más; lo imposible no se aplica', () => {
    const e = reducir(leidos([nace, { tipo: 'ajuste', cambios: { cupo: 5, autonomia: 'manos-libres', reglas: ['Pregunta antes de borrar'] }, por: OPERADOR },
      { tipo: 'ajuste', cambios: { cupo: 99 }, por: OPERADOR }, { tipo: 'ajuste', cambios: { estado: 'volando' as 'activo' }, por: OPERADOR }]))!
    expect(e.proyecto).toMatchObject({ cupo: 5, autonomia: 'manos-libres', reglas: ['Pregunta antes de borrar'], estado: 'activo' })
    expect(e.ignorados).toBe(2)
  })
})

describe('reproducir da lo mismo', () => {
  const todo = leidos([nace, hilo('a'), hilo('b', { dependeDe: ['a'] }), { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' },
    { tipo: 'checklist', hilo: 'a', pasos: [{ texto: 'Leer', estado: 'en-curso' }] }, { tipo: 'nota', tema: 't', texto: 'x', autor: COORD },
    { tipo: 'mensaje', id: 'm', por: OPERADOR, a: { proyecto: true }, texto: 'hola' }, { tipo: 'raro-del-futuro' } as unknown as EventoProyecto])
  it('aplicar uno a uno da lo mismo que reducir de golpe', () => {
    let e = reducir(todo.slice(0, 1))!
    for (const ev of todo.slice(1)) e = aplicar(e, ev)
    expect(e).toEqual(reducir(todo))
  })
  it('un tipo del futuro se ignora sin romper nada', () => {
    expect(reducir(todo)!.ignorados).toBe(1)
  })
  it('aplicar no toca el estado de antes', () => {
    const antes = reducir(todo.slice(0, 2))!, copia = structuredClone(antes)
    aplicar(antes, todo[3]); aplicar(antes, { ...todo[4], n: 9 } as EventoLeido)
    expect(antes).toEqual(copia)
  })
})

import { describe, expect, it } from 'vitest'
import { coincide, radar, sePisan, zonasQueSePisan } from './choques'
import type { EstadoHilo, EventoLeido, EventoProyecto } from './modelo'
import { cadenaDetras, llevadoPor, llevaTodo, planificar, testigosPara } from './plan'
import { reducir } from './reductor'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const leidos = (evs: EventoProyecto[]): EventoLeido[] => evs.map((e, n) => ({ ...e, n, ts: 1000 + n }))
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto => ({ tipo: 'proyecto', id: 'p', nombre: 'P', objetivo: 'O', por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: id, encargo: `Haz ${id}`, por: OPERADOR, ...x })
const estado = (h: string, e: EstadoHilo): EventoProyecto => ({ tipo: 'hilo-estado', hilo: h, estado: e })
const proyecto = (...evs: EventoProyecto[]) => reducir(leidos(evs))!

describe('las zonas', () => {
  it('un glob casa con lo que tiene que casar', () => {
    expect(coincide('app/src/**', 'app/src/main/taller/taller.ts')).toBe(true)
    expect(coincide('app/src/**/*.tsx', 'app/src/renderer/x/Y.tsx')).toBe(true)
    expect(coincide('app/src/**/*.tsx', 'app/src/Y.tsx')).toBe(true)
    expect(coincide('app/src/**/*.tsx', 'app/src/renderer/x/y.ts')).toBe(false)
    expect(coincide('docs/*.md', 'docs/ESME.md')).toBe(true)
    expect(coincide('docs/*.md', 'docs/ideas/x.md')).toBe(false)
    // una estrella es un nivel: lo de dentro de una carpeta no casa con «app/*»
    expect(coincide('app/*', 'app/src/x.ts')).toBe(false)
    expect(coincide('docs/{ESME,TALLER}.md', 'docs/TALLER.md')).toBe(true)
    expect(coincide('a?.ts', 'ab.ts')).toBe(true)
    expect(coincide('a?.ts', 'a/.ts')).toBe(false)
    expect(coincide('[ab].ts', 'b.ts')).toBe(true)
    expect(coincide('**/test.ts', 'test.ts')).toBe(true)
    // el punto es un punto, no «cualquier letra»
    expect(coincide('docs/ESME.md', 'docs/ESMExmd')).toBe(false)
  })
  it('una ruta sin comodines es un fichero o una carpeta', () => {
    expect(coincide('docs', 'docs/ESME.md')).toBe(true)
    expect(coincide('docs', 'docsx/ESME.md')).toBe(false)
    expect(coincide('./app\\src', 'app/src/x.ts')).toBe(true)
  })
  it('se pisan las zonas que pueden tocar el mismo fichero, y solo esas', () => {
    expect(sePisan('app/src/main/**', 'app/src/main/taller/taller.ts')).toBe(true)
    expect(sePisan('app/src/main/taller/taller.ts', 'app/src/main/**')).toBe(true)
    expect(sePisan('app/src/main/**', 'app/src/renderer/**')).toBe(false)
    expect(sePisan('app/**', 'app/src/renderer/**')).toBe(true)
    expect(sePisan('docs/ESME.md', 'docs/ESME.md')).toBe(true)
    expect(sePisan('docs/ESME.md', 'docs/TALLER.md')).toBe(false)
    expect(sePisan('app', 'app/src/**/*.tsx')).toBe(true)
    // una carpeta dentro de la parte fija de un glob puede tener ficheros que casen; un fichero que no casa, no
    expect(sePisan('app/src/renderer', 'app/src/**/*.tsx')).toBe(true)
    expect(sePisan('app/src/x.ts', 'app/src/**/*.tsx')).toBe(false)
    expect(sePisan('.github', '.github/workflows/*.yml')).toBe(true)
    expect(zonasQueSePisan(['docs/**', 'app/src/main/**'], ['app/src/main/x.ts', 'scripts/**'])).toEqual([['app/src/main/**', 'app/src/main/x.ts']])
  })
})

describe('el radar', () => {
  it('avisa de dos hilos que tocaron el mismo fichero antes de traer nada', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), hilo('c'), estado('a', 'trabajando'), estado('b', 'para-revisar'), estado('c', 'hecho'),
      { tipo: 'ficheros', hilo: 'a', rutas: ['app/x.ts', 'app/y.ts'] }, { tipo: 'ficheros', hilo: 'b', rutas: ['app/y.ts'] }, { tipo: 'ficheros', hilo: 'c', rutas: ['app/x.ts'] })
    // c ya está hecho: lo suyo está en casa y no choca con nadie
    expect(radar(e)).toEqual([{ tipo: 'mismo-fichero', hilos: ['a', 'b'], ficheros: ['app/y.ts'] }])
  })
  it('avisa del hilo que se salió de sus zonas', () => {
    const e = proyecto(nace(), hilo('a', { zonas: ['app/src/main/**'] }), estado('a', 'trabajando'), { tipo: 'ficheros', hilo: 'a', rutas: ['app/src/main/x.ts', 'docs/ESME.md'] })
    expect(radar(e)).toEqual([{ tipo: 'fuera-de-zona', hilo: 'a', ficheros: ['docs/ESME.md'] }])
  })
})

describe('el plan', () => {
  it('arranca lo que no espera a nadie, hasta el cupo, y dice por qué espera el resto', () => {
    const e = proyecto(nace({ cupo: 2 }), hilo('a'), hilo('b'), hilo('c'), hilo('d', { dependeDe: ['a'] }))
    const p = planificar(e)
    // a tiene a d detrás: es la ruta crítica y va primero
    expect(p.arrancar).toEqual(['a', 'b'])
    expect(p.esperan).toEqual([{ hilo: 'd', por: 'dependencias', faltan: ['a'] }, { hilo: 'c', por: 'cupo', cupo: 2 }])
    expect(p.terminado).toBe(false)
  })
  it('la ruta crítica manda: primero el que tiene detrás la cadena más larga', () => {
    const e = proyecto(nace({ cupo: 1 }), hilo('suelto'), hilo('base'), hilo('medio', { dependeDe: ['base'] }), hilo('final', { dependeDe: ['medio'] }))
    expect(cadenaDetras(e)).toEqual({ suelto: 0, base: 2, medio: 1, final: 0 })
    expect(planificar(e).arrancar).toEqual(['base'])
  })
  it('lo que ya está hecho no cuenta en la cadena', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), estado('b', 'hecho'))
    expect(cadenaDetras(e).a).toBe(0)
  })
  it('los que trabajan y los que te esperan ocupan sitio', () => {
    const e = proyecto(nace({ cupo: 2 }), hilo('a'), hilo('b'), hilo('c'), estado('a', 'trabajando'), estado('b', 'te-espera'))
    expect(planificar(e)).toMatchObject({ arrancar: [], esperan: [{ hilo: 'c', por: 'cupo' }] })
  })
  it('un hilo arranca cuando todas sus dependencias acabaron su trabajo', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a', 'b'] }), estado('a', 'hecho'), estado('b', 'trabajando'))
    expect(planificar(e).esperan).toEqual([{ hilo: 'c', por: 'dependencias', faltan: ['b'] }])
    const listo = proyecto(nace(), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a', 'b'] }), estado('a', 'hecho'), estado('b', 'hecho'))
    expect(planificar(listo).arrancar).toEqual(['c'])
  })
  it('lo terminado sin traer a casa también vale: el que depende empieza con ese trabajo en su copia (el testigo)', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a', 'b'] }), estado('a', 'hecho'), estado('b', 'para-revisar'))
    expect(planificar(e).arrancar).toEqual(['c'])
    // de lo hecho no hace falta testigo (ya está en casa); de lo que espera revisión, sí
    expect(testigosPara(e, 'c')).toEqual(['b'])
  })
  it('el trabajo de un hilo no entra dos veces: si ya va dentro de otro, solo se lleva el otro', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), hilo('c', { dependeDe: ['a', 'b'] }),
      estado('a', 'para-revisar'), { tipo: 'testigo', hilo: 'b', desde: ['a'] }, estado('b', 'para-revisar'))
    expect(testigosPara(e, 'c')).toEqual(['b'])
    expect(llevaTodo(e, 'b')).toEqual(['a'])
    const d = proyecto(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), hilo('c', { dependeDe: ['b'] }),
      { tipo: 'testigo', hilo: 'b', desde: ['a'] }, { tipo: 'testigo', hilo: 'c', desde: ['b'] })
    expect(llevaTodo(d, 'c')).toEqual(['a', 'b'])
    expect(llevadoPor(d, 'a')).toBe('b')
    // si el que lo llevaba cayó, el trabajo vuelve a ser de quien lo hizo
    const cae = proyecto(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), { tipo: 'testigo', hilo: 'b', desde: ['a'] }, estado('b', 'fallido'))
    expect(llevadoPor(cae, 'a')).toBeNull()
  })
  it('si una dependencia falló o la paraste, el hilo queda bloqueado (no espera para siempre en silencio)', () => {
    const e = proyecto(nace(), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a', 'b'] }), estado('a', 'fallido'), estado('b', 'parado'))
    expect(planificar(e).esperan).toEqual([{ hilo: 'c', por: 'bloqueado', fallaron: ['a', 'b'] }])
  })
  it('una decisión abierta que bloquea deja al hilo esperando; una que no bloquea, no', () => {
    const opciones = [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }]
    const e = proyecto(nace(), hilo('a'), hilo('b'),
      { tipo: 'decision', id: 'd1', pregunta: '¿Borro la rama vieja?', opciones, recomendada: 1, hilo: 'a', bloquea: true, por: OPERADOR },
      { tipo: 'decision', id: 'd2', pregunta: '¿Verde o azul?', opciones, recomendada: 0, hilo: 'b', por: OPERADOR })
    expect(planificar(e)).toMatchObject({ arrancar: ['b'], esperan: [{ hilo: 'a', por: 'decision', decisiones: ['d1'] }] })
    const decidido = proyecto(nace(), hilo('a'),
      { tipo: 'decision', id: 'd1', pregunta: '¿Borro la rama vieja?', opciones, recomendada: 1, hilo: 'a', bloquea: true, por: OPERADOR },
      { tipo: 'decidido', decision: 'd1', elegida: 1, quien: OPERADOR })
    expect(planificar(decidido).arrancar).toEqual(['a'])
  })
  it('dos hilos con zonas que se pisan no trabajan a la vez, tampoco si arrancan en la misma vuelta', () => {
    const e = proyecto(nace({ cupo: 5 }), hilo('a', { zonas: ['app/src/main/taller/**'] }), hilo('b', { zonas: ['app/src/main/taller/taller.ts'] }),
      hilo('c', { zonas: ['app/src/renderer/**'] }), hilo('d'))
    const p = planificar(e)
    expect(p.arrancar).toEqual(['a', 'c', 'd'])
    expect(p.esperan).toEqual([{ hilo: 'b', por: 'zona', con: ['a'], zonas: [['app/src/main/taller/taller.ts', 'app/src/main/taller/**']] }])
    const conVivo = proyecto(nace(), hilo('a', { zonas: ['docs/**'] }), hilo('b', { zonas: ['docs/ESME.md'] }), estado('a', 'trabajando'))
    expect(planificar(conVivo).esperan).toMatchObject([{ hilo: 'b', por: 'zona', con: ['a'] }])
  })
  it('un hilo que espera por su zona no gasta el cupo', () => {
    const e = proyecto(nace({ cupo: 1 }), hilo('a', { zonas: ['x/**'] }), hilo('b', { zonas: ['x/y'] }), hilo('c'), estado('a', 'trabajando'))
    expect(planificar(e).arrancar).toEqual([])
    const e2 = proyecto(nace({ cupo: 2 }), hilo('a', { zonas: ['x/**'] }), hilo('b', { zonas: ['x/y'] }), hilo('c'), estado('a', 'trabajando'))
    expect(planificar(e2).arrancar).toEqual(['c'])
  })
  it('con el proyecto en pausa, o el presupuesto gastado, no arranca nada', () => {
    const pausa = proyecto(nace(), hilo('a'), { tipo: 'ajuste', cambios: { estado: 'pausado' }, por: OPERADOR })
    expect(planificar(pausa)).toMatchObject({ arrancar: [], esperan: [{ hilo: 'a', por: 'proyecto' }] })
    const caro = proyecto(nace({ presupuesto: { tope: 1, moneda: 'USD' } }), hilo('a'), hilo('b'), estado('a', 'trabajando'), { tipo: 'uso', hilo: 'a', entrada: 10, salida: 10, coste: 0.5 }, { tipo: 'uso', hilo: 'a', entrada: 1, salida: 1, coste: 0.5 })
    expect(planificar(caro)).toMatchObject({ arrancar: [], esperan: [{ hilo: 'b', por: 'presupuesto', detalle: 'se gastó 1 de 1 USD' }] })
    const justo = proyecto(nace({ presupuesto: { tope: 1, moneda: 'USD' } }), hilo('a'), hilo('b'), estado('a', 'trabajando'), { tipo: 'uso', hilo: 'a', entrada: 10, salida: 10, coste: 0.99 })
    expect(planificar(justo).arrancar).toEqual(['b'])
  })
  it('se termina cuando ya nada puede moverse solo', () => {
    expect(planificar(proyecto(nace())).terminado).toBe(false)
    expect(planificar(proyecto(nace(), hilo('a'), hilo('b'), estado('a', 'hecho'), estado('b', 'fallido'))).terminado).toBe(true)
    expect(planificar(proyecto(nace(), hilo('a'), hilo('b'), estado('a', 'hecho'), estado('b', 'para-revisar'))).terminado).toBe(false)
  })
})

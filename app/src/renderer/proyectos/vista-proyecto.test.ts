import { describe, expect, it } from 'vitest'
import type { EstadoHilo, EventoLeido, EventoProyecto } from '../../main/proyectos/modelo'
import { planificar } from '../../main/proyectos/plan'
import { reducir } from '../../main/proyectos/reductor'
import { bandeja } from '../../main/proyectos/bandeja'
import { accionesDe, barra, botonesDe, necesitan, sinRepetir, conversacion, esperaDe, fases, gasto, nombreDe, progresoDe, resumenDeCuentas, resumenHilos } from './vista-proyecto'

const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
const COORD = { tipo: 'coordinadora' as const }
const nace = (x: Partial<Extract<EventoProyecto, { tipo: 'proyecto' }>> = {}): EventoProyecto => ({ tipo: 'proyecto', id: 'p', nombre: 'P', objetivo: 'O', por: OPERADOR, ...x })
const hilo = (id: string, x: Partial<Extract<EventoProyecto, { tipo: 'hilo' }>> = {}): EventoProyecto => ({ tipo: 'hilo', id, titulo: `Hacer ${id}`, encargo: `Haz ${id}`, por: OPERADOR, ...x })
const estado = (...evs: EventoProyecto[]) => reducir(evs.map((x, i): EventoLeido => ({ ...x, n: i, ts: 100 + i })))!

describe('el plan a la vista', () => {
  it('cada hilo va en la fase siguiente a la de su dependencia más tardía', () => {
    const e = estado(nace(), hilo('a'), hilo('b'), hilo('c', { dependeDe: ['a'] }), hilo('d', { dependeDe: ['a', 'c'] }), hilo('e', { dependeDe: ['b'] }))
    expect(fases(e)).toEqual([['a', 'b'], ['c', 'e'], ['d']])
    expect(fases(estado(nace()))).toEqual([])
  })

  it('por qué espera un hilo, en palabras y con sus títulos', () => {
    const e = estado(nace({ cupo: 4 }), hilo('a', { zonas: ['src/**'] }), hilo('b', { dependeDe: ['a'] }), hilo('c', { zonas: ['src/x.ts'] }), hilo('d'),
      { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' },
      { tipo: 'decision', id: 'q', pregunta: '¿Borro la rama?', opciones: [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }], recomendada: 1, hilo: 'd', bloquea: true, por: COORD })
    const plan = planificar(e)
    expect(esperaDe(e, plan, 'b')).toBe('Espera a «Hacer a»')
    expect(esperaDe(e, plan, 'c')).toBe('Espera a «Hacer a»: tocan lo mismo')
    expect(esperaDe(e, plan, 'd')).toBe('Espera tu respuesta: «¿Borro la rama?»')
    expect(esperaDe(e, plan, 'a')).toBeNull()
    const libre = estado(nace({ cupo: 1 }), hilo('a'), hilo('b'), { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' })
    expect(esperaDe(libre, planificar(libre), 'b')).toBe('Espera hueco: trabaja 1 a la vez')
    const dos = estado(nace({ cupo: 2 }), hilo('a'), hilo('b'), hilo('c'), { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'trabajando' })
    expect(esperaDe(dos, planificar(dos), 'c')).toBe('Espera hueco: trabajan 2 a la vez')
    const roto = estado(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), { tipo: 'hilo-estado', hilo: 'a', estado: 'fallido' })
    expect(esperaDe(roto, planificar(roto), 'b')).toBe('No puede seguir: falló «Hacer a»')
    const listo = estado(nace(), hilo('a'))
    expect(esperaDe(listo, planificar(listo), 'a')).toBe('Arranca ahora')
    const pausa = estado(nace(), hilo('a'), { tipo: 'ajuste', cambios: { estado: 'pausado' }, por: OPERADOR })
    expect(esperaDe(pausa, planificar(pausa), 'a')).toMatch(/pausa/i)
  })

  it('cuenta los hilos como se leen: lo que trabaja y lo que te espera primero', () => {
    const e = estado(nace(), hilo('a'), hilo('b'), hilo('c'), hilo('d'), { tipo: 'hilo-estado', hilo: 'a', estado: 'trabajando' },
      { tipo: 'hilo-estado', hilo: 'b', estado: 'te-espera' }, { tipo: 'hilo-estado', hilo: 'c', estado: 'hecho' })
    expect(resumenHilos(e)).toBe('1 trabajando · 1 te espera · 1 en cola · 1 hecho de 4')
    expect(resumenHilos(estado(nace()))).toBe('Todavía sin hilos')
  })
})

describe('la conversación del proyecto', () => {
  it('tus mensajes, los de la coordinadora y sus preguntas, en orden; lo que va a un hilo no entra', () => {
    const e = estado(nace(), hilo('a'),
      { tipo: 'mensaje', id: 'm1', por: OPERADOR, a: { proyecto: true }, texto: 'Escala' },
      { tipo: 'mensaje', id: 'm2', por: COORD, a: { proyecto: true }, texto: 'Lo reparto' },
      { tipo: 'decision', id: 'q', pregunta: '¿Arranco?', opciones: [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }], recomendada: 0, por: COORD },
      { tipo: 'mensaje', id: 'm3', por: OPERADOR, a: { hilo: 'a' }, texto: 'en verde' },
      { tipo: 'mensaje', id: 'm4', por: { tipo: 'esme' }, a: { proyecto: true }, texto: 'No pude pensar' })
    expect(conversacion(e).map((t) => t.tipo === 'mensaje' ? [t.quien, t.mio, t.m.texto] : ['?', t.d.pregunta]))
      .toEqual([['operador', true, 'Escala'], ['Coordinadora', false, 'Lo reparto'], ['?', '¿Arranco?'], ['Esme', false, 'No pude pensar']])
  })

  it('el nombre de quien habla: tú, la coordinadora, Esme o el hilo por su título', () => {
    const e = estado(nace(), hilo('a'))
    expect(nombreDe({ tipo: 'persona' }, e)).toBe('Tú')
    expect(nombreDe(OPERADOR, e)).toBe('operador')
    expect(nombreDe(COORD, e)).toBe('Coordinadora')
    expect(nombreDe({ tipo: 'hilo', id: 'a' }, e)).toBe('Hacer a')
    expect(nombreDe({ tipo: 'hilo', id: 'zz' }, e)).toBe('zz')
  })
})

describe('cada hilo', () => {
  it('en qué va: el paso en curso, o el siguiente, y cuántos van', () => {
    const e = estado(nace(), hilo('a'), { tipo: 'checklist', hilo: 'a', pasos: [{ texto: 'Leer', estado: 'hecho' }, { texto: 'Hacer', estado: 'en-curso' }, { texto: 'Probar', estado: 'pendiente' }] })
    expect(progresoDe(e.hilos.a)).toEqual({ hechos: 1, total: 3, ahora: 'Hacer' })
    const sig = estado(nace(), hilo('a'), { tipo: 'checklist', hilo: 'a', pasos: [{ texto: 'Leer', estado: 'hecho' }, { texto: 'Probar', estado: 'pendiente' }] })
    expect(progresoDe(sig.hilos.a)).toEqual({ hechos: 1, total: 2, ahora: 'Probar' })
    expect(progresoDe(estado(nace(), hilo('a')).hilos.a)).toEqual({ hechos: 0, total: 0 })
  })

  it('lo que puedes hacer con él depende de cómo está', () => {
    const e = estado(nace(), hilo('a'), hilo('b', { dependeDe: ['a'] }), hilo('c'), hilo('d'),
      { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, { tipo: 'hilo-estado', hilo: 'a', estado: 'para-revisar' },
      { tipo: 'hilo-tarea', hilo: 'b', tarea: 't2' }, { tipo: 'testigo', hilo: 'b', desde: ['a'] }, { tipo: 'hilo-estado', hilo: 'b', estado: 'para-revisar' },
      { tipo: 'hilo-estado', hilo: 'c', estado: 'fallido' }, { tipo: 'hilo-estado', hilo: 'd', estado: 'hecho' })
    // a va dentro de b: se trae con él y se le habla a él
    expect(accionesDe(e, 'a')).toEqual(['parar', 'taller'])
    expect(accionesDe(e, 'b')).toEqual(['traer', 'decir', 'parar', 'taller'])
    expect(accionesDe(e, 'c')).toEqual(['reintentar', 'decir'])
    expect(accionesDe(e, 'd')).toEqual([])
    expect(accionesDe(estado(nace(), hilo('a')), 'a')).toEqual(['decir', 'parar'])
    // con su tarea en el Taller: parado se reintenta y, como falló, no se abre en el Taller
    const quietos = estado(nace(), hilo('a'), hilo('b'), { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, { tipo: 'hilo-estado', hilo: 'a', estado: 'parado' },
      { tipo: 'hilo-tarea', hilo: 'b', tarea: 't2' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'fallido' })
    expect(accionesDe(quietos, 'a')).toEqual(['reintentar', 'decir'])
    expect(accionesDe(quietos, 'b')).toEqual(['reintentar', 'decir'])
  })
})

describe('la lista de proyectos', () => {
  const cuentas = (x: Partial<Record<EstadoHilo, number>>) => ({ 'en-cola': 0, trabajando: 0, 'te-espera': 0, 'para-revisar': 0, hecho: 0, fallido: 0, parado: 0, ...x })
  it('la barra va de lo acabado a lo que falta, un tramo por estado con hilos', () => {
    expect(barra(cuentas({ 'en-cola': 1, trabajando: 2, hecho: 1 }))).toEqual([
      { estado: 'hecho', n: 1, parte: 0.25 }, { estado: 'trabajando', n: 2, parte: 0.5 }, { estado: 'en-cola', n: 1, parte: 0.25 }])
    expect(barra(cuentas({}))).toEqual([])
  })
  it('cuenta los hilos igual con las cuentas que con el estado', () => {
    expect(resumenDeCuentas(cuentas({ trabajando: 2, hecho: 1, fallido: 1 }))).toBe('2 trabajando · 1 falló · 1 hecho de 4')
    expect(resumenDeCuentas(cuentas({}))).toBe('Todavía sin hilos')
  })
  it('el gasto, sin decimales de más', () => {
    expect(gasto(0)).toBe('sin gasto')
    expect(gasto(0.004)).toBe('menos de 0,01 $')
    expect(gasto(0.031)).toBe('0,03 $')
    expect(gasto(12.5)).toBe('12,5 $')
  })
})

describe('lo que la bandeja te deja hacer', () => {
  it('cada asunto con sus botones; abrir en el Taller solo si el hilo tiene tarea', () => {
    const e = estado(nace(), hilo('a'), hilo('b'), hilo('c'),
      { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, { tipo: 'hilo-estado', hilo: 'a', estado: 'te-espera', motivo: 'un permiso' },
      { tipo: 'hilo-tarea', hilo: 'b', tarea: 't2' }, { tipo: 'hilo-tarea', hilo: 'b', tarea: 't3' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'para-revisar' },
      { tipo: 'hilo-estado', hilo: 'c', estado: 'fallido' })
    const por = Object.fromEntries(bandeja(e).map((a) => ['hilo' in a ? a.hilo : a.tipo, botonesDe(a, e)]))
    expect(por.a).toEqual([{ que: 'taller', tarea: 't1' }])
    expect(por.b).toEqual([{ que: 'traer', hilo: 'b' }, { que: 'taller', tarea: 't3' }])
    expect(por.c).toEqual([{ que: 'reintentar', hilo: 'c' }])
    const fin = estado(nace(), hilo('a'), { tipo: 'hilo-estado', hilo: 'a', estado: 'hecho' })
    expect(bandeja(fin).map((a) => botonesDe(a, fin))).toEqual([[{ que: 'cerrar' }]])
  })
})

describe('lo que te necesita de un proyecto', () => {
  it('lo urgente de la bandeja: un agente parado, un bloqueo, un choque o algo por revisar; no lo que puede esperar', () => {
    const e = estado(nace(), hilo('a'), hilo('b'), { tipo: 'hilo-estado', hilo: 'a', estado: 'para-revisar' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'hecho' },
      { tipo: 'decision', id: 'q', pregunta: '¿Y esto?', opciones: [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }], recomendada: 0, por: COORD })
    const b = bandeja(e)
    expect(b.map((a) => a.tipo)).toEqual(['para-revisar', 'decision'])
    expect(necesitan(b).map((a) => a.tipo)).toEqual(['para-revisar'])
  })
  it('lo que Hoy ya te pide con su permiso (la tarea del hilo) no sale dos veces; lo demás del hilo sí', () => {
    const e = estado(nace(), hilo('a'), hilo('b'), hilo('c'),
      { tipo: 'hilo-tarea', hilo: 'a', tarea: 't0' }, { tipo: 'hilo-tarea', hilo: 'a', tarea: 't1' }, { tipo: 'hilo-estado', hilo: 'a', estado: 'te-espera' },
      { tipo: 'hilo-tarea', hilo: 'b', tarea: 't2' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'te-espera' },
      { tipo: 'hilo-tarea', hilo: 'c', tarea: 't1x' }, { tipo: 'hilo-estado', hilo: 'c', estado: 'para-revisar' })
    const b = necesitan(bandeja(e))
    const hilos = (xs: typeof b) => xs.map((a) => ('hilo' in a ? a.hilo : a.tipo))
    expect(hilos(b)).toEqual(['a', 'b', 'c'])
    // Hoy ya pide t1 (la última de a) y t1x (la de c, que no espera: está por revisar)
    expect(hilos(sinRepetir(b, e, new Set(['t1', 't1x'])))).toEqual(['b', 'c'])
    // una tarea vieja del hilo no cuenta: manda la última
    expect(hilos(sinRepetir(b, e, new Set(['t0'])))).toEqual(['a', 'b', 'c'])
    expect(sinRepetir(b, e, new Set())).toEqual(b)
  })
})

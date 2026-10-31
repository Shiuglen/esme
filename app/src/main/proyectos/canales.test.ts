import { describe, expect, it } from 'vitest'
import { eventosDePedido, idDe, MAX_TEXTO, pedidoDeCrear, resumenDe, vistaDe } from './canales'
import type { EventoLeido, EventoProyecto } from './modelo'
import { reducir } from './reductor'

const TU = { tipo: 'persona' as const }
let n = 0
const o = (hilos: string[] = []) => ({ por: TU, nuevoId: () => `m${++n}`, hilos })
const mal = { error: 'Datos no válidos.' }

describe('el id de lo nuevo', () => {
  it('sale del nombre, legible, sin acentos ni signos, y no se repite', () => {
    expect(idDe('Diseño del Taller', [])).toBe('diseno-del-taller')
    expect(idDe('Diseño del Taller', ['diseno-del-taller', 'diseno-del-taller-2'])).toBe('diseno-del-taller-3')
    expect(idDe('  ¡¡Hola!!  ', [])).toBe('hola')
    expect(idDe('🌊🌊', [])).toBe('proyecto')
    expect(idDe('🌊', [], 'hilo')).toBe('hilo')
    expect(idDe('a'.repeat(31) + ' b c', [])).toBe('a'.repeat(31))   // cortado, sin guion al final
    expect(idDe('x'.repeat(50), [])).toHaveLength(32)
  })
})

describe('lo que pide la ventana', () => {
  it('un mensaje es para todo el proyecto; un hilo nuevo lleva un id que no choca', () => {
    expect(eventosDePedido({ que: 'mensaje', texto: 'Escala' }, o())).toEqual([{ tipo: 'mensaje', id: expect.stringMatching(/^m\d+$/), por: TU, a: { proyecto: true }, texto: 'Escala' }])
    expect(eventosDePedido({ que: 'hilo', titulo: ' La vista ', encargo: 'Haz la página', zonas: ['app/src/renderer/**'], dependeDe: ['nucleo'], motor: 'qwen' }, o(['la-vista'])))
      .toEqual([{ tipo: 'hilo', id: 'la-vista-2', titulo: 'La vista', encargo: 'Haz la página', zonas: ['app/src/renderer/**'], dependeDe: ['nucleo'], motor: 'qwen', por: TU }])
    expect(eventosDePedido({ que: 'hilo', titulo: 'B', encargo: 'Haz b', zonas: [], dependeDe: [] }, o())).toEqual([{ tipo: 'hilo', id: 'b', titulo: 'B', encargo: 'Haz b', por: TU }])
  })
  it('decidir lleva quién decide; null retira la pregunta', () => {
    expect(eventosDePedido({ que: 'decidir', decision: 'd1', elegida: 1 }, o())).toEqual([{ tipo: 'decidido', decision: 'd1', elegida: 1, quien: TU }])
    expect(eventosDePedido({ que: 'decidir', decision: 'd1', elegida: null }, o())).toEqual([{ tipo: 'decidido', decision: 'd1', quien: TU }])
    expect(eventosDePedido({ que: 'decidir', decision: 'd1', elegida: -1 }, o())).toEqual(mal)
    expect(eventosDePedido({ que: 'decidir', decision: 'd1', elegida: 0.5 }, o())).toEqual(mal)
    expect(eventosDePedido({ que: 'decidir', decision: 'd1' }, o())).toEqual(mal)
  })
  it('una nota vacía borra su tema', () => {
    expect(eventosDePedido({ que: 'nota', tema: 'estilo', texto: '' }, o())).toEqual([{ tipo: 'nota', tema: 'estilo', texto: '', autor: TU }])
    expect(eventosDePedido({ que: 'nota', tema: '', texto: 'x' }, o())).toEqual(mal)
    expect(eventosDePedido({ que: 'nota', tema: 'x', texto: 'y'.repeat(MAX_TEXTO + 1) }, o())).toEqual(mal)
  })
  it('ajustar solo admite lo que se puede ajustar, y con valores que tienen sentido', () => {
    expect(eventosDePedido({ que: 'ajustar', cambios: { cupo: 4, autonomia: 'manos-libres', presupuesto: { tope: 5, moneda: 'USD' }, estado: 'pausado' } }, o()))
      .toEqual([{ tipo: 'ajuste', cambios: { cupo: 4, autonomia: 'manos-libres', presupuesto: { tope: 5, moneda: 'USD' }, estado: 'pausado' }, por: TU }])
    expect(eventosDePedido({ que: 'ajustar', cambios: { nombre: 'Otro', reglas: ['Pruebas primero'], carpetas: ['/r'] } }, o())).toHaveLength(1)
    for (const cambios of [{}, { cupo: 0 }, { cupo: 17 }, { cupo: 2.5 }, { autonomia: 'todo' }, { estado: 'borrado' }, { presupuesto: { tope: 0, moneda: 'USD' } },
      { presupuesto: { tope: Infinity, moneda: 'USD' } }, { presupuesto: { tope: 3 } }, { nombre: '' }, { nombre: 'x'.repeat(201) }, { objetivo: '   ' }, { reglas: 'una' }, { coordinadora: { motor: 'x' } }, { id: 'otro' }])
      expect(eventosDePedido({ que: 'ajustar', cambios }, o())).toEqual(mal)
  })
  it('lo que no tiene forma no pasa', () => {
    for (const p of [null, 'mensaje', [], { que: 'borrar' }, { que: 'mensaje', texto: '   ' }, { que: 'mensaje', texto: 'x'.repeat(MAX_TEXTO + 1) },
      { que: 'hilo', titulo: 'x'.repeat(201), encargo: 'y' }, { que: 'hilo', titulo: 'a', encargo: '' }, { que: 'hilo', titulo: 'a', encargo: 'b', zonas: [3] },
      { que: 'hilo', titulo: 'a', encargo: 'b', dependeDe: Array(41).fill('x') }, { que: 'hilo', titulo: 'a', encargo: 'b', motor: '' }, { que: 'ajustar', cambios: [] }])
      expect(eventosDePedido(p, o())).toEqual(mal)
  })
})

describe('crear un proyecto', () => {
  it('desde una plantilla, con su carpeta (una ruta entera) y los huecos que rellenaste', () => {
    expect(pedidoDeCrear({ plantilla: 'arreglar-fallo', carpeta: '/home/operador/Daimon', valores: { 'el fallo': 'el botón', vacio: '  ' } }))
      .toEqual({ plantilla: 'arreglar-fallo', carpeta: '/home/operador/Daimon', valores: { 'el fallo': 'el botón' } })
    expect(pedidoDeCrear({ plantilla: 'en-blanco', carpeta: 'C:\\Users\\operador', nombre: 'P', objetivo: 'O' })).toEqual({ plantilla: 'en-blanco', carpeta: 'C:\\Users\\operador', valores: {}, nombre: 'P', objetivo: 'O' })
    expect(pedidoDeCrear({ plantilla: 'en-blanco' })).toEqual({ plantilla: 'en-blanco', carpeta: null, valores: {} })
    expect(pedidoDeCrear({ plantilla: 'en-blanco', carpeta: 'relativa/no' })).toEqual({ error: 'La carpeta tiene que ser una ruta entera.' })
    for (const p of [null, {}, { plantilla: '' }, { plantilla: 'x', nombre: '' }, { plantilla: 'x', objetivo: 3 }, { plantilla: 'x', valores: [] },
      { plantilla: 'x', valores: { a: 3 } }, { plantilla: 'x', valores: { a: 'b'.repeat(2001) } }, { plantilla: 'x', valores: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`k${i}`, 'v'])) }])
      expect(pedidoDeCrear(p)).toEqual(mal)
  })
})

describe('el resumen de la lista', () => {
  it('cuenta los hilos por estado y solo lo que de verdad te necesita', () => {
    const OPERADOR = { tipo: 'persona' as const, nombre: 'operador' }
    const evs: EventoProyecto[] = [
      { tipo: 'proyecto', id: 'p', nombre: 'P', objetivo: 'O', por: OPERADOR },
      { tipo: 'hilo', id: 'a', titulo: 'A', encargo: 'a', por: OPERADOR }, { tipo: 'hilo', id: 'b', titulo: 'B', encargo: 'b', por: OPERADOR },
      { tipo: 'hilo', id: 'c', titulo: 'C', encargo: 'c', por: OPERADOR },
      { tipo: 'hilo-estado', hilo: 'a', estado: 'te-espera' }, { tipo: 'hilo-estado', hilo: 'b', estado: 'hecho' },
      { tipo: 'decision', id: 'd', pregunta: '¿?', opciones: [{ etiqueta: 'Sí', consecuencia: '' }, { etiqueta: 'No', consecuencia: '' }], recomendada: 0, por: { tipo: 'coordinadora' } },
      { tipo: 'uso', hilo: 'a', entrada: 10, salida: 5, coste: 0.25 },
    ]
    const e = reducir(evs.map((x, i): EventoLeido => ({ ...x, n: i, ts: 100 + i })))!
    expect(resumenDe(e)).toEqual({
      id: 'p', nombre: 'P', objetivo: 'O', estado: 'activo', total: 3,
      hilos: { 'en-cola': 1, trabajando: 0, 'te-espera': 1, 'para-revisar': 0, hecho: 1, fallido: 0, parado: 0 },
      teNecesita: 1,   // el que te espera; la decisión que no bloquea puede esperar
      coste: 0.25, actualizado: 107,
    })
    // la vista lleva lo que se deduce del estado, para que la ventana no tenga que saber las reglas
    expect(vistaDe(e)).toMatchObject({ estado: e, plan: { arrancar: ['c'] }, choques: [] })
    expect(vistaDe(e).bandeja.map((a) => a.tipo)).toEqual(['te-espera', 'decision'])
  })
})

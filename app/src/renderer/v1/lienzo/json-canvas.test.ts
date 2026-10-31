import { describe, expect, it } from 'vitest'
import { aCanvas, leerCanvas } from './json-canvas'
import { LIENZO_VACIO, type Lienzo } from './modelo'

const LIENZO: Lienzo = { ...LIENZO_VACIO, rechazadas: ['a|c'], piezas: [
  { id: 'a', tipo: 'nota', x: 0.4, y: 10, ancho: 200, alto: 100, texto: 'Demanda', color: '1' },
  { id: 'b', tipo: 'documento', x: 300, y: 0, ancho: 240, alto: 300, ruta: 'escritos/demanda.pdf' },
  { id: 'c', tipo: 'enlace', x: 0, y: 400, ancho: 240, alto: 120, url: 'https://www.boe.es' },
  { id: 'd', tipo: 'imagen', x: 600, y: 0, ancho: 300, alto: 200, ruta: 'img/plano.png', z: 30, fondo: 4 },
  { id: 't', tipo: 'tarea', x: 600, y: 400, ancho: 240, alto: 90, tareaId: 'k3', texto: 'Burofax a Martín' },
  { id: 'g', tipo: 'grupo', x: -40, y: -56, ancho: 1000, alto: 700, titulo: 'Caso Ortega', color: '#8f2a1c' }],
  conexiones: [{ id: 'e1', desde: 'a', hasta: 'b', tipo: 'enlace', etiqueta: 'prueba', ladoDesde: 'right', ladoHasta: 'left' },
    { id: 'f1', desde: 'a', hasta: 't', tipo: 'flujo', orden: 'Redacta el burofax', tareaId: 'k3' }] }

describe('se guarda en JSON Canvas (jsoncanvas.org, abierto): Obsidian y cualquier otro lo abren', () => {
  it('cada pieza es un nodo del estándar; lo propio de Esme va aparte, en «esme»', () => {
    const c = aCanvas(LIENZO)
    expect(c.nodes[0]).toEqual({ id: 'a', type: 'text', x: 0, y: 10, width: 200, height: 100, text: 'Demanda', color: '1', esme: { tipo: 'nota' } })
    expect(c.nodes[1]).toMatchObject({ type: 'file', file: 'escritos/demanda.pdf' })
    expect(c.nodes[2]).toMatchObject({ type: 'link', url: 'https://www.boe.es' })
    expect(c.nodes[3]).toMatchObject({ type: 'file', file: 'img/plano.png', esme: { tipo: 'imagen', z: 30, fondo: 4 } })
    expect(c.nodes[4]).toMatchObject({ type: 'text', text: 'Burofax a Martín', esme: { tipo: 'tarea', tareaId: 'k3' } })
    expect(c.nodes[5]).toMatchObject({ type: 'group', label: 'Caso Ortega', color: '#8f2a1c' })
    expect(c.edges[0]).toEqual({ id: 'e1', fromNode: 'a', toNode: 'b', fromSide: 'right', toSide: 'left', label: 'prueba', esme: { tipo: 'enlace' } })
    expect(c.edges[1]).toEqual({ id: 'f1', fromNode: 'a', toNode: 't', label: 'Redacta el burofax', esme: { tipo: 'flujo', orden: 'Redacta el burofax', tareaId: 'k3' } })
    expect(c.esme).toEqual({ version: 1, rechazadas: ['a|c'] })
  })
  it('ida y vuelta sin perder nada (salvo los decimales: el estándar pide enteros)', () => {
    const r = leerCanvas(JSON.parse(JSON.stringify(aCanvas(LIENZO))))
    expect(r.errores).toEqual([])
    expect(r.lienzo).toEqual({ ...LIENZO, piezas: LIENZO.piezas.map((p) => (p.id === 'a' ? { ...p, x: 0 } : p)) })
  })
  it('lee un canvas de Obsidian sin campo «esme»: texto → nota, fichero → documento o imagen, enlace y grupo', () => {
    const r = leerCanvas({ nodes: [
      { id: '1', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'hola' },
      { id: '2', type: 'file', x: 0, y: 0, width: 10, height: 10, file: 'a/foto.JPG' },
      { id: '3', type: 'file', x: 0, y: 0, width: 10, height: 10, file: 'a/nota.md', subpath: '#Plazos' },
      { id: '4', type: 'group', x: 0, y: 0, width: 10, height: 10 },
      { id: '5', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'y', esme: { tipo: 'imagen' } }],
      edges: [{ id: 'e', fromNode: '1', toNode: '2', label: 'mira' }] })
    expect(r.errores).toEqual([])
    expect(r.lienzo.piezas.map((p) => p.tipo)).toEqual(['nota', 'imagen', 'documento', 'grupo', 'nota'])   // un tipo de Esme que no casa con el estándar no manda
    expect(r.lienzo.piezas[2].ruta).toBe('a/nota.md#Plazos')
    expect(r.lienzo.conexiones).toEqual([{ id: 'e', desde: '1', hasta: '2', tipo: 'enlace', etiqueta: 'mira' }])
  })
  it('lo que no vale se quita con su motivo; abrir no rompe nunca', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x' }, { id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10 },
      { id: 'b', type: 'raro', x: 0, y: 0, width: 10, height: 10 }, { id: 'c', type: 'text', x: 'x', y: 0, width: 10, height: 10 }, { id: 'd', type: 'text', x: 0, y: 0, width: 0, height: 10 }],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'zz' }, { id: 'f', fromNode: 'a', toNode: 'a', esme: { tipo: 'flujo' } }] })
    expect(r.lienzo.piezas.map((p) => p.id)).toEqual(['a'])
    expect(r.errores).toEqual(['nodes[1]: el id «a» está repetido', 'nodes[2]: el tipo «raro» no es de JSON Canvas (text, file, link, group)',
      'nodes[3]: x, y, width y height tienen que ser números (y el ancho y el alto, mayores que 0)',
      'nodes[4]: x, y, width y height tienen que ser números (y el ancho y el alto, mayores que 0)', 'edges[0]: une «a» con «zz», que no existe',
      'edges[1]: un flujo sin orden se lee como enlace'])
    expect(r.lienzo.conexiones).toEqual([{ id: 'f', desde: 'a', hasta: 'a', tipo: 'enlace' }])
    for (const x of [null, 3, 'canvas', []]) expect(leerCanvas(x)).toEqual({ lienzo: LIENZO_VACIO, errores: ['el lienzo tiene que ser un objeto JSON Canvas'] })
  })
})

describe('lo que no es de Esme se respeta', () => {
  it('las claves que trae otro programa en un nodo o una arista vuelven a salir al guardar', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x', obsidianFold: true },
      { id: 'b', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'y' }], edges: [{ id: 'e', fromNode: 'a', toNode: 'b', toEnd: 'none', fromEnd: 'arrow' }] })
    const c = aCanvas(r.lienzo)
    expect(c.nodes[0]).toMatchObject({ obsidianFold: true })
    expect(c.edges[0]).toMatchObject({ toEnd: 'none', fromEnd: 'arrow' })
  })
})

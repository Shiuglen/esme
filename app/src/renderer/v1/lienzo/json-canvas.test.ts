import { describe, expect, it } from 'vitest'
import { aCanvas, leerCanvas } from './json-canvas'
import { LIENZO_VACIO, type Lienzo } from './modelo'

const LIENZO: Lienzo = { ...LIENZO_VACIO, piezas: [
  { id: 'a', tipo: 'nota', x: 0.4, y: 10, ancho: 200, alto: 100, texto: 'Demanda', color: '1' },
  { id: 'b', tipo: 'documento', x: 300, y: 0, ancho: 240, alto: 300, ruta: 'escritos/demanda.pdf' },
  { id: 'c', tipo: 'enlace', x: 0, y: 400, ancho: 240, alto: 120, url: 'https://www.boe.es' },
  { id: 'd', tipo: 'imagen', x: 600, y: 0, ancho: 300, alto: 200, ruta: 'img/plano.png', z: 30, profundidad: 4 },
  { id: 't', tipo: 'tarea', x: 600, y: 400, ancho: 240, alto: 90, tareaId: 'k3', texto: 'Burofax a Martín' },
  { id: 'g', tipo: 'grupo', x: -40, y: -56, ancho: 1000, alto: 700, titulo: 'Caso Ortega', color: '#8f2a1c' }],
  conexiones: [{ id: 'e1', desde: 'a', hasta: 'b', tipo: 'enlace', etiqueta: 'prueba', ladoDesde: 'right', ladoHasta: 'left' },
    { id: 'f1', desde: 'a', hasta: 't', tipo: 'flujo', orden: 'Redacta el burofax', tareaId: 'k3', entregada: 'k3' }] }

describe('se guarda en JSON Canvas 1.0 estricto (el del kit): Obsidian y cualquier otro lo abren, y vale como lienzo de partida', () => {
  it('cada pieza es un nodo con las claves de su clase; lo de Esme va en claves planas «esme:»', () => {
    const c = aCanvas(LIENZO)
    expect(Object.keys(c)).toEqual(['nodes', 'edges'])   // arriba, nada más
    expect(c.nodes[0]).toEqual({ id: 'a', type: 'text', x: 0, y: 10, width: 200, height: 100, text: 'Demanda', color: '1', 'esme:tipo': 'nota' })
    expect(c.nodes[1]).toEqual({ id: 'b', type: 'file', x: 300, y: 0, width: 240, height: 300, file: 'escritos/demanda.pdf', 'esme:tipo': 'documento' })
    expect(c.nodes[2]).toMatchObject({ type: 'link', url: 'https://www.boe.es' })
    expect(c.nodes[3]).toMatchObject({ type: 'file', file: 'img/plano.png', 'esme:tipo': 'imagen', 'esme:z': 30, 'esme:profundidad': 4 })
    expect(c.nodes[4]).toMatchObject({ type: 'text', text: 'Burofax a Martín', 'esme:tipo': 'tarea', 'esme:tarea': 'k3' })
    expect(c.nodes[5]).toEqual({ id: 'g', type: 'group', x: -40, y: -56, width: 1000, height: 700, label: 'Caso Ortega', color: '#8f2a1c', 'esme:tipo': 'grupo' })
    expect(c.edges[0]).toEqual({ id: 'e1', fromNode: 'a', toNode: 'b', fromSide: 'right', toSide: 'left', label: 'prueba' })
    expect(c.edges[1]).toEqual({ id: 'f1', fromNode: 'a', toNode: 't', label: 'Redacta el burofax', 'esme:tipo': 'flujo', 'esme:orden': 'Redacta el burofax', 'esme:tarea': 'k3', 'esme:entregada': 'k3' })
  })
  it('como plantilla, un lienzo de partida no lleva lo de ejecución (esme:tarea, esme:entregada); el flujo y su orden sí', () => {
    const c = aCanvas(LIENZO, 'plantilla')
    expect(c.nodes[4]).not.toHaveProperty('esme:tarea')   // la pieza de tarea pierde su tarea del Taller
    expect(c.nodes[4]).toMatchObject({ 'esme:tipo': 'tarea' })
    expect(c.edges[1]).toEqual({ id: 'f1', fromNode: 'a', toNode: 't', label: 'Redacta el burofax', 'esme:tipo': 'flujo', 'esme:orden': 'Redacta el burofax' })
    expect(c.edges[1]).not.toHaveProperty('esme:tarea')
    expect(c.edges[1]).not.toHaveProperty('esme:entregada')
  })
  it('ida y vuelta sin perder nada (salvo los decimales: el estándar pide enteros)', () => {
    const r = leerCanvas(JSON.parse(JSON.stringify(aCanvas(LIENZO))))
    expect(r.errores).toEqual([])
    expect(r.lienzo).toEqual({ ...LIENZO, rechazadas: [], piezas: LIENZO.piezas.map((p) => (p.id === 'a' ? { ...p, x: 0 } : p)) })
  })
  it('al escribir, todo cae dentro de los topes del kit: plano, medidas, colores, textos y etiquetas', () => {
    const c = aCanvas({ ...LIENZO_VACIO, piezas: [
      { id: 'a', tipo: 'nota', x: 5e6, y: -5e6, ancho: 0.2, alto: 3e5, texto: 'x'.repeat(5000), color: 'rojo', z: 2e6, profundidad: -3 },
      { id: 'g', tipo: 'grupo', x: 0, y: 0, ancho: 10, alto: 10, titulo: 'y'.repeat(200) }],
      conexiones: [{ id: 'e', desde: 'a', hasta: 'g', tipo: 'enlace', etiqueta: 'z'.repeat(200) }] })
    expect(c.nodes[0]).toMatchObject({ x: 1e6, y: -1e6, width: 1, height: 1e5, 'esme:z': 1e6, 'esme:profundidad': 0 })
    expect(c.nodes[0]).not.toHaveProperty('color')
    expect((c.nodes[0].text as string).length).toBe(4000)
    expect((c.nodes[1].label as string).length).toBe(120)
    expect((c.edges[0].label as string).length).toBe(120)
  })
  it('lee un canvas de Obsidian sin claves de Esme: texto → nota, fichero → documento o imagen, enlace y grupo', () => {
    const r = leerCanvas({ nodes: [
      { id: '1', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'hola' },
      { id: '2', type: 'file', x: 0, y: 0, width: 10, height: 10, file: 'a/foto.JPG' },
      { id: '3', type: 'file', x: 0, y: 0, width: 10, height: 10, file: 'a/nota.md', subpath: '#Plazos' },
      { id: '4', type: 'group', x: 0, y: 0, width: 10, height: 10 },
      { id: '5', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'y', 'esme:tipo': 'imagen' }],
      edges: [{ id: 'e', fromNode: '1', toNode: '2', label: 'mira' }] })
    expect(r.errores).toEqual([])
    expect(r.lienzo.piezas.map((p) => p.tipo)).toEqual(['nota', 'imagen', 'documento', 'grupo', 'nota'])   // un tipo de Esme que no casa con el estándar no manda
    expect(r.lienzo.piezas[2].ruta).toBe('a/nota.md#Plazos')
    expect(r.lienzo.conexiones).toEqual([{ id: 'e', desde: '1', hasta: '2', tipo: 'enlace', etiqueta: 'mira' }])
  })
  it('lee también lo que la app guardaba antes en un campo «esme» anidado', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x', esme: { tipo: 'tarea', tareaId: 'k1', fondo: 3 } },
      { id: 'b', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'y' }],
      edges: [{ id: 'f', fromNode: 'a', toNode: 'b', esme: { tipo: 'flujo', orden: 'Hazlo' } }], esme: { version: 1, rechazadas: ['a|b'] } })
    expect(r.lienzo.piezas[0]).toMatchObject({ tipo: 'tarea', tareaId: 'k1', profundidad: 3 })
    expect(r.lienzo.conexiones[0]).toMatchObject({ tipo: 'flujo', orden: 'Hazlo' })
    expect(r.lienzo.rechazadas).toEqual(['a|b'])
  })
  it('lo que no vale se quita con su motivo; abrir no rompe nunca', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x' }, { id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10 },
      { id: 'b', type: 'raro', x: 0, y: 0, width: 10, height: 10 }, { id: 'c', type: 'text', x: 'x', y: 0, width: 10, height: 10 }, { id: 'd', type: 'text', x: 0, y: 0, width: 0, height: 10 }],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'zz' }, { id: 'f', fromNode: 'a', toNode: 'a', 'esme:tipo': 'flujo' }] })
    expect(r.lienzo.piezas.map((p) => p.id)).toEqual(['a'])
    expect(r.errores).toEqual(['nodes[1]: el id «a» está repetido', 'nodes[2]: el tipo «raro» no es de JSON Canvas (text, file, link, group)',
      'nodes[3]: x, y, width y height tienen que ser números (y el ancho y el alto, mayores que 0)',
      'nodes[4]: x, y, width y height tienen que ser números (y el ancho y el alto, mayores que 0)', 'edges[0]: une «a» con «zz», que no existe',
      'edges[1]: un flujo sin orden se lee como enlace'])
    expect(r.lienzo.conexiones).toEqual([{ id: 'f', desde: 'a', hasta: 'a', tipo: 'enlace' }])
    for (const x of [null, 3, 'canvas', []]) expect(leerCanvas(x)).toEqual({ lienzo: LIENZO_VACIO, errores: ['el lienzo tiene que ser un objeto JSON Canvas'] })
  })
  it('una z o una profundidad fuera de su rango no entra (con su motivo)', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x', 'esme:z': 1.5, 'esme:profundidad': -1 }], edges: [] })
    expect(r.lienzo.piezas[0]).not.toHaveProperty('z')
    expect(r.lienzo.piezas[0]).not.toHaveProperty('profundidad')
    expect(r.errores).toEqual(['nodes[0]: esme:z es un entero de -1000000 a 1000000 (las unidades de x e y)', 'nodes[0]: esme:profundidad es un entero de 0 a 100000'])
  })
})

describe('lo que no es de Esme se respeta si es del estándar', () => {
  it('las claves del estándar que la app no usa (los extremos de una flecha, el fondo de un grupo) vuelven a salir; las inventadas por otro programa, no (el formato es estricto)', () => {
    const r = leerCanvas({ nodes: [{ id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10, text: 'x', obsidianFold: true },
      { id: 'g', type: 'group', x: 0, y: 0, width: 10, height: 10, background: 'img/f.png', backgroundStyle: 'cover' }],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'g', toEnd: 'none', fromEnd: 'arrow' }] })
    const c = aCanvas(r.lienzo)
    expect(c.nodes[0]).not.toHaveProperty('obsidianFold')
    expect(c.nodes[1]).toMatchObject({ background: 'img/f.png', backgroundStyle: 'cover' })
    expect(c.edges[0]).toMatchObject({ toEnd: 'none', fromEnd: 'arrow' })
  })
})

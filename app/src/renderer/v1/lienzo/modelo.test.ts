import { describe, expect, it } from 'vitest'
import { aplicar, contenidasEn, deshacer, historia, hacer, LIENZO_VACIO, rehacer, type Lienzo, type Pieza } from './modelo'

const nota = (id: string, x = 0, y = 0, texto = id): Pieza => ({ id, tipo: 'nota', x, y, ancho: 200, alto: 100, texto })
const L = (piezas: Pieza[], conexiones: Lienzo['conexiones'] = []): Lienzo => ({ ...LIENZO_VACIO, piezas, conexiones })
let n = 0
const ids = () => `n${++n}`

describe('el lienzo: toda la interacción es una intención (ratón, teclado, voz y gestos solo traducen)', () => {
  it('crear pone una pieza con id nuevo; una pieza sin medidas válidas no entra', () => {
    const r = aplicar(LIENZO_VACIO, { tipo: 'crear', pieza: { tipo: 'nota', x: 10, y: 20, ancho: 200, alto: 100, texto: 'hola' } }, () => 'a')
    expect(r.lienzo.piezas).toEqual([{ id: 'a', tipo: 'nota', x: 10, y: 20, ancho: 200, alto: 100, texto: 'hola' }])
    const mala = aplicar(LIENZO_VACIO, { tipo: 'crear', pieza: { tipo: 'nota', x: 0, y: 0, ancho: 0, alto: 100 } }, ids)
    expect(mala.lienzo).toBe(LIENZO_VACIO)
    expect(mala.error).toMatch(/medidas/)
  })
  it('mover desplaza las piezas, y la z (la profundidad) solo si se pide', () => {
    const r = aplicar(L([nota('a', 0, 0), nota('b', 500, 0)]), { tipo: 'mover', ids: ['a'], dx: 5, dy: -3 }, ids)
    expect(r.lienzo.piezas.map((p) => [p.x, p.y, p.z])).toEqual([[5, -3, undefined], [500, 0, undefined]])
    const z = aplicar(L([nota('a')]), { tipo: 'mover', ids: ['a'], dx: 0, dy: 0, dz: 40 }, ids)
    expect(z.lienzo.piezas[0].z).toBe(40)
  })
  it('mover un grupo arrastra lo que contiene (la contención es geométrica, como en JSON Canvas)', () => {
    const g: Pieza = { id: 'g', tipo: 'grupo', x: 0, y: 0, ancho: 600, alto: 400, titulo: 'Caso' }
    const l = L([g, nota('a', 20, 20), nota('fuera', 900, 0)])
    expect(contenidasEn(l, 'g').map((p) => p.id)).toEqual(['a'])
    expect(contenidasEn(L([g, nota('abajo', 20, 350)]), 'g')).toEqual([])   // asoma por abajo: no está dentro
    expect(contenidasEn(L([g, nota('arriba', 20, -50)]), 'g')).toEqual([])
    const r = aplicar(l, { tipo: 'mover', ids: ['g'], dx: 10, dy: 10 }, ids)
    expect(r.lienzo.piezas.map((p) => [p.id, p.x, p.y])).toEqual([['g', 10, 10], ['a', 30, 30], ['fuera', 900, 0]])
  })
  it('conectar une dos piezas que existen, con etiqueta; no se conecta una pieza consigo ni dos veces igual', () => {
    const l = L([nota('a'), nota('b', 400)])
    const r = aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b', etiqueta: 'causa' }, () => 'c1')
    expect(r.lienzo.conexiones).toEqual([{ id: 'c1', desde: 'a', hasta: 'b', etiqueta: 'causa', tipo: 'enlace' }])
    expect(aplicar(r.lienzo, { tipo: 'conectar', desde: 'a', hasta: 'b' }, ids).error).toMatch(/ya están conectadas/)
    expect(aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'a' }, ids).error).toMatch(/consigo/)
    expect(aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'zz' }, ids).error).toMatch(/no existe/)
  })
  it('una conexión de flujo lleva su orden de Esme, y sin orden no es un flujo', () => {
    const l = L([nota('a'), nota('b', 400)])
    const r = aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b', orden: 'Resúmelo en tres frases' }, () => 'f')
    expect(r.lienzo.conexiones[0]).toMatchObject({ tipo: 'flujo', orden: 'Resúmelo en tres frases' })
    expect(aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b', orden: '   ' }, ids).error).toMatch(/orden/)
    expect(aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b', orden: 'x'.repeat(121) }, ids).error).toMatch(/hasta 120/)
    expect(aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b', orden: 'x'.repeat(120) }, ids).error).toBeUndefined()
    const c = aplicar(l, { tipo: 'conectar', desde: 'a', hasta: 'b' }, () => 'k').lienzo
    expect(aplicar(c, { tipo: 'ordenar', conexion: 'k', orden: 'x'.repeat(121) }, ids).error).toMatch(/hasta 120/)
  })
  it('ordenar convierte una conexión en flujo (con su orden) y una orden vacía la devuelve a enlace', () => {
    const l = L([nota('a'), nota('b', 400)], [{ id: 'c', desde: 'a', hasta: 'b', tipo: 'enlace', etiqueta: 'x' }])
    const f = aplicar(l, { tipo: 'ordenar', conexion: 'c', orden: '  Resúmelo  ' }, ids).lienzo
    expect(f.conexiones[0]).toEqual({ id: 'c', desde: 'a', hasta: 'b', tipo: 'flujo', etiqueta: 'x', orden: 'Resúmelo' })
    const e = aplicar({ ...f, conexiones: [{ ...f.conexiones[0], tareaId: 't1' }] }, { tipo: 'ordenar', conexion: 'c', orden: '' }, ids).lienzo
    expect(e.conexiones[0]).toEqual({ id: 'c', desde: 'a', hasta: 'b', tipo: 'enlace', etiqueta: 'x' })
    expect(aplicar(l, { tipo: 'ordenar', conexion: 'zz', orden: 'x' }, ids).error).toMatch(/no existe/)
  })
  it('ejecutar un flujo no hace nada por sí mismo: devuelve el encargo para el Taller, con lo que entra y adónde va', () => {
    const l = L([nota('a', 0, 0, 'Demanda de 12.400 € por daños'), { ...nota('b', 400), texto: '' }],
      [{ id: 'f', desde: 'a', hasta: 'b', tipo: 'flujo', orden: 'Busca jurisprudencia que la rebata' }])
    const r = aplicar(l, { tipo: 'ejecutar', conexion: 'f' }, ids)
    expect(r.lienzo).toBe(l)
    expect(r.efecto).toEqual({ tipo: 'lanzar', conexion: 'f', etiquetas: ['lienzo'],
      encargo: 'Busca jurisprudencia que la rebata\n\nLo que entra (una nota):\nDemanda de 12.400 € por daños' })
    expect(aplicar(l, { tipo: 'ejecutar', conexion: 'zz' }, ids).error).toMatch(/no existe/)
    const enlace = L(l.piezas, [{ id: 'e', desde: 'a', hasta: 'b', tipo: 'enlace' }])
    expect(aplicar(enlace, { tipo: 'ejecutar', conexion: 'e' }, ids).error).toMatch(/no es un flujo/)
    const raro = L(l.piezas, [{ id: 'e', desde: 'a', hasta: 'b', tipo: 'enlace', orden: 'algo' }])
    expect(aplicar(raro, { tipo: 'ejecutar', conexion: 'e' }, ids).error).toMatch(/no es un flujo/)
  })
  it('lanzado: la conexión recuerda su tarea; y con un destino con texto, el encargo dice dónde dejar el resultado', () => {
    const l = L([nota('a', 0, 0, 'x'), nota('b', 400, 0, 'Informe final')], [{ id: 'f', desde: 'a', hasta: 'b', tipo: 'flujo', orden: 'Hazlo' }])
    expect((aplicar(l, { tipo: 'ejecutar', conexion: 'f' }, ids).efecto as { encargo: string }).encargo).toContain('Deja el resultado para «Informe final»')
    const r = aplicar(l, { tipo: 'lanzado', conexion: 'f', tareaId: 't9' }, ids)
    expect(r.lienzo.conexiones[0].tareaId).toBe('t9')
  })
  it('entregar: el resultado de un flujo se añade debajo de su nota de destino, con su fecha y su tarea, una sola vez', () => {
    const l = L([nota('a', 0, 0, 'Demanda'), nota('b', 400, 0, 'Jurisprudencia')], [{ id: 'f', desde: 'a', hasta: 'b', tipo: 'flujo', orden: 'Busca', tareaId: 't1' }])
    const r = aplicar(l, { tipo: 'entregar', conexion: 'f', tareaId: 't1', titulo: 'Busca', fecha: '31 oct, 14:02', texto: 'Dos sentencias.' }, ids)
    expect(r.lienzo.piezas[1].texto).toBe('Jurisprudencia\n\n— Resultado de «Busca» · 31 oct, 14:02\nDos sentencias.')
    expect(r.lienzo.piezas[1].alto).toBeGreaterThanOrEqual(100)
    // un resultado largo hace crecer la nota para que se lea (hasta un tope)
    const largo = aplicar(l, { tipo: 'entregar', conexion: 'f', tareaId: 't1', titulo: 'Busca', fecha: 'f', texto: 'palabra '.repeat(200) }, ids).lienzo.piezas[1]
    expect(largo.alto).toBeGreaterThan(300)
    expect(largo.alto).toBeLessThanOrEqual(900)
    expect(r.lienzo.conexiones[0].entregada).toBe('t1')
    const otra = aplicar(r.lienzo, { tipo: 'entregar', conexion: 'f', tareaId: 't1', titulo: 'Busca', fecha: 'x', texto: 'Dos sentencias.' }, ids)
    expect(otra.lienzo).toBe(r.lienzo)   // la misma tarea no se entrega dos veces
    expect(aplicar(l, { tipo: 'entregar', conexion: 'f', tareaId: 't1', titulo: 'B', fecha: 'x', texto: '  ' }, ids).error).toMatch(/no dejó texto/)
    expect(aplicar(l, { tipo: 'entregar', conexion: 'zz', tareaId: 't1', titulo: 'B', fecha: 'x', texto: 'y' }, ids).error).toMatch(/no existe/)
  })
  it('entregar a algo que no es una nota crea una nota nueva debajo, unida a él con la etiqueta «resultado»', () => {
    const doc: Pieza = { id: 'd', tipo: 'documento', x: 400, y: 0, ancho: 240, alto: 96, ruta: 'a.pdf' }
    const l = L([nota('a'), doc], [{ id: 'f', desde: 'a', hasta: 'd', tipo: 'flujo', orden: 'Resume', tareaId: 't1' }])
    const r = aplicar(l, { tipo: 'entregar', conexion: 'f', tareaId: 't1', titulo: 'Resume', fecha: '31 oct', texto: 'Resumen.' }, () => 'n')
    expect(r.lienzo.piezas[2]).toMatchObject({ id: 'n', tipo: 'nota', x: 400, y: 156, texto: '— Resultado de «Resume» · 31 oct\nResumen.' })
    expect(r.lienzo.conexiones[1]).toMatchObject({ desde: 'd', hasta: 'n', tipo: 'enlace', etiqueta: 'resultado' })
    // una pieza de tarea tampoco es una nota: su resultado va en una nota nueva, no dentro de la tarea
    const tarea: Pieza = { id: 't', tipo: 'tarea', x: 0, y: 0, ancho: 200, alto: 80, texto: 'Contestación' }
    const conTarea = aplicar(L([nota('a'), tarea], [{ id: 'f', desde: 'a', hasta: 't', tipo: 'flujo', orden: 'R', tareaId: 'k' }]),
      { tipo: 'entregar', conexion: 'f', tareaId: 'k', titulo: 'R', fecha: 'f', texto: 'Hecho.' }, () => 'n2').lienzo
    expect(conTarea.piezas.find((x) => x.id === 't')!.texto).toBe('Contestación')
    expect(conTarea.piezas.find((x) => x.id === 'n2')!.texto).toContain('Hecho.')
  })
  it('el texto de una nota no pasa del tope del kit: el resultado se recorta, lo de antes se queda', () => {
    const l = L([nota('a'), nota('b', 400, 0, 'x'.repeat(3990))], [{ id: 'f', desde: 'a', hasta: 'b', tipo: 'flujo', orden: 'B', tareaId: 't' }])
    const t = aplicar(l, { tipo: 'entregar', conexion: 'f', tareaId: 't', titulo: 'B', fecha: 'f', texto: 'y'.repeat(500) }, ids).lienzo.piezas[1].texto!
    expect(t.length).toBe(4000)
    expect(t.startsWith('x'.repeat(3990))).toBe(true)
    expect(t.endsWith('…')).toBe(true)
  })
  it('agrupar envuelve las piezas en un grupo con margen; borrar se lleva sus conexiones', () => {
    const l = L([nota('a', 0, 0), nota('b', 300, 200)], [{ id: 'c', desde: 'a', hasta: 'b', tipo: 'enlace' }])
    const g = aplicar(l, { tipo: 'agrupar', ids: ['a', 'b'], titulo: 'Pruebas' }, () => 'g').lienzo.piezas[0]
    expect(g).toEqual({ id: 'g', tipo: 'grupo', x: -40, y: -56, ancho: 580, alto: 396, titulo: 'Pruebas' })
    expect(aplicar(l, { tipo: 'agrupar', ids: [], titulo: 'x' }, ids).error).toMatch(/nada que agrupar/)
    const b = aplicar(l, { tipo: 'borrar', ids: ['a'] }, ids).lienzo
    expect(b.piezas.map((p) => p.id)).toEqual(['b'])
    expect(b.conexiones).toEqual([])
  })
  it('abrir devuelve el efecto de abrir la pieza (una tarea abre su documento; un enlace, su web)', () => {
    const l = L([{ id: 't', tipo: 'tarea', x: 0, y: 0, ancho: 200, alto: 80, tareaId: 't9' }])
    expect(aplicar(l, { tipo: 'abrir', id: 't' }, ids).efecto).toEqual({ tipo: 'abrir', pieza: l.piezas[0] })
  })
  it('editar cambia el texto o la etiqueta, y no deja cambiar el id ni el tipo', () => {
    const l = L([nota('a')], [{ id: 'c', desde: 'a', hasta: 'a2', tipo: 'enlace' }])
    const r = aplicar(l, { tipo: 'editar', id: 'a', cambios: { texto: 'nuevo', id: 'otro', tipo: 'grupo' } as never }, ids)
    expect(r.lienzo.piezas[0]).toMatchObject({ id: 'a', tipo: 'nota', texto: 'nuevo' })
    expect(aplicar(l, { tipo: 'etiquetar', conexion: 'c', etiqueta: 'por eso' }, ids).lienzo.conexiones[0].etiqueta).toBe('por eso')
    expect(aplicar(l, { tipo: 'etiquetar', conexion: 'c', etiqueta: '' }, ids).lienzo.conexiones[0]).not.toHaveProperty('etiqueta')
  })
  it('rechazar una sugerencia la recuerda para no volver a proponerla', () => {
    const r = aplicar(L([nota('a'), nota('b')]), { tipo: 'rechazar-sugerencia', desde: 'b', hasta: 'a' }, ids)
    expect(r.lienzo.rechazadas).toEqual(['a|b'])
    const otra = aplicar(r.lienzo, { tipo: 'rechazar-sugerencia', desde: 'a', hasta: 'b' }, ids)
    expect(otra.lienzo).toBe(r.lienzo)
  })
})

describe('deshacer y rehacer: cada intención que cambia algo es un paso', () => {
  it('hacer apila; deshacer y rehacer van y vuelven; una intención sin cambio no ensucia la historia', () => {
    let h = historia(LIENZO_VACIO)
    h = hacer(h, { tipo: 'crear', pieza: { tipo: 'nota', x: 0, y: 0, ancho: 10, alto: 10 } }, () => 'a').historia
    h = hacer(h, { tipo: 'mover', ids: ['a'], dx: 5, dy: 0 }, ids).historia
    const sinCambio = hacer(h, { tipo: 'abrir', id: 'a' }, ids)
    expect(sinCambio.historia.pasado).toHaveLength(2)
    expect(sinCambio.efecto?.tipo).toBe('abrir')
    h = deshacer(h)
    expect(h.presente.piezas[0].x).toBe(0)
    h = rehacer(h)
    expect(h.presente.piezas[0].x).toBe(5)
    expect(deshacer(deshacer(deshacer(h))).presente).toBe(LIENZO_VACIO)
  })
})

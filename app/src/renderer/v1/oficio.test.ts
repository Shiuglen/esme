import { describe, expect, it } from 'vitest'
import { leerOficio, OFICIO_ESME, VISTA_DE_RESERVA, VISTAS_KIT } from './oficio'

// Las reglas son las del kit (Shiuglen/esme-platform, rama claude/paquetes-oficio, core/paquetes/oficio.ts): la app lee
// lo mismo que el kit valida. Donde el kit rechaza, aquí la sección o la orden se quita con su motivo y el resto se queda.
describe('el oficio de una plantilla: las secciones que monta en el rail', () => {
  it('sin oficio, el de Esme (Hoy, Proyectos, Tareas, Memoria y Terminal) y sin errores', () => {
    expect(leerOficio(undefined)).toEqual({ oficio: OFICIO_ESME, errores: [] })
    expect(OFICIO_ESME.secciones.map((s) => s.id)).toEqual(['hoy', 'proyectos', 'tareas', 'memoria', 'terminal'])
    expect(leerOficio(OFICIO_ESME).errores).toEqual([])
  })
  it('lee uno bueno tal cual: la piel de un paquete, secciones con su vista y su filtro, y órdenes propias y de un paquete', () => {
    const r = leerOficio({ piel: 'esme.casa.piel-despacho/despacho', ordenes: ['burofax', 'esme.ana.cartas/carta'], secciones: [
      { id: 'hoy', nombre: 'Hoy' }, { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' },
      { id: 'pendiente', nombre: 'Pendiente', vista: 'esme.hoy', filtro: 'estado:te-necesita' }, { id: 'juris', nombre: 'Jurisprudencia', vista: 'esme.memoria' }] })
    expect(r.errores).toEqual([])
    expect(r.oficio.piel).toBe('esme.casa.piel-despacho/despacho')
    expect(r.oficio.ordenes).toEqual(['burofax', 'esme.ana.cartas/carta'])
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'escritos', 'pendiente', 'juris'])
  })
  it('la piel es un tema propio o de un paquete que usa: un id de paquete a secas no vale', () => {
    expect(leerOficio({ piel: 'sobria', secciones: [{ id: 'hoy', nombre: 'Hoy' }] }).oficio.piel).toBe('sobria')
    const r = leerOficio({ piel: 'esme.casa.piel-despacho', secciones: [{ id: 'hoy', nombre: 'Hoy' }] })
    expect(r.oficio.piel).toBeUndefined()
    expect(r.errores).toEqual(['oficio.piel: «esme.casa.piel-despacho» no es un tema propio («sobria») ni de un paquete que usa («esme.casa.piel-sobria/sobria»)'])
  })
  it('las órdenes son comandos propios o de un paquete: lo demás se quita con su motivo', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }], ordenes: ['burofax', 'esme.ana.cartas/carta', 'Mal Orden', 'paquete/', 'sinpunto/carta'] })
    expect(r.oficio.ordenes).toEqual(['burofax', 'esme.ana.cartas/carta'])
    expect(r.errores).toEqual([
      'oficio.ordenes[2]: «Mal Orden» no es un comando propio («burofax») ni de un paquete que usa («esme.ana.cartas/carta»)',
      'oficio.ordenes[3]: «paquete/» no es un comando propio («burofax») ni de un paquete que usa («esme.ana.cartas/carta»)',
      'oficio.ordenes[4]: «sinpunto/carta» no es un comando propio («burofax») ni de un paquete que usa («esme.ana.cartas/carta»)',
    ])
  })
  it('«hoy» es obligatoria y va primera, y sin vista ni filtro (siempre es tu día)', () => {
    const falta = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos', vista: 'esme.tareas' }] })
    expect(falta.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(falta.errores).toContain('oficio.secciones: falta «hoy» (se pone la primera)')
    const tarde = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos', vista: 'esme.tareas' }, { id: 'hoy', nombre: 'Hoy' }] })
    expect(tarde.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(tarde.errores).toContain('oficio.secciones: «hoy» va la primera')
    const conVista = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy', vista: 'esme.tareas', filtro: 'estado:quieto' }] })
    expect(conVista.oficio.secciones[0]).toEqual({ id: 'hoy', nombre: 'Hoy' })
    expect(conVista.errores).toEqual(['oficio.secciones[0]: «hoy» va sin vista, filtro ni lienzo'])
  })
  it('lo que no vale se quita con su motivo y el resto se queda', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'a', nombre: 'A', vista: 'esme.tareas' }, { id: 'a', nombre: 'Otra A', vista: 'esme.tareas' },
      { id: 'b', nombre: '', vista: 'esme.tareas' }, { id: 'Mal Id', nombre: 'X', vista: 'esme.tareas' }, { id: 'c', nombre: 'C', vista: 'esme.tareas', filtro: 'expediente' },
      { id: 'd', nombre: 'D' }, { id: 'e', nombre: 'E', vista: 'esme.memoria', filtro: 'etiqueta:x' }, { id: 'f', nombre: 'x'.repeat(33), vista: 'esme.tareas' },
      { id: 'g', nombre: ' G ', vista: 'esme.tareas' }, { id: 'h', nombre: 'H', vista: 'esme.casa.carpetas/lista' }] })
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'a'])
    expect(r.errores).toEqual([
      'oficio.secciones[2]: el id «a» está repetido',
      'oficio.secciones[3]: el nombre tiene que tener de 1 a 32 caracteres, sin espacios a los lados',
      'oficio.secciones[4]: el id «Mal Id» tiene que ser kebab-case, de hasta 32 (minúsculas, cifras y guiones sueltos)',
      'oficio.secciones[5]: el filtro «expediente» no es de la lista (estado:te-necesita|en-marcha|terminado|quieto o etiqueta:<kebab-case>)',
      'oficio.secciones[6]: le falta la vista (' + VISTAS_KIT.join(', ') + ')',
      'oficio.secciones[7]: el filtro solo va con esme.hoy o esme.tareas (es la vista que lista tareas)',
      'oficio.secciones[8]: el nombre tiene que tener de 1 a 32 caracteres, sin espacios a los lados',
      'oficio.secciones[9]: el nombre tiene que tener de 1 a 32 caracteres, sin espacios a los lados',
      'oficio.secciones[10]: la vista «esme.casa.carpetas/lista» no es de la lista (' + VISTAS_KIT.join(', ') + ')',
    ])
  })
  it('un nombre con un carácter invisible no vale (se enseña tal cual: no puede esconder nada)', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'a', nombre: 'Escri\u200btos', vista: 'esme.tareas' }] })
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy'])
  })
  it('una vista de la lista que esta app aún no tiene se enseña con la de reserva, con aviso', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'lienzo', nombre: 'Lienzo', vista: 'esme.lienzo' }] }, ['esme.hoy', 'esme.tareas'])
    expect(r.oficio.secciones[1]).toEqual({ id: 'lienzo', nombre: 'Lienzo', vista: VISTA_DE_RESERVA })
    expect(r.errores).toEqual([`oficio.secciones[1]: esta app aún no tiene la vista «esme.lienzo»: se enseña ${VISTA_DE_RESERVA}`])
  })
  it('las vistas del kit son estas seis, y esta app pinta el Lienzo', () => {
    expect(leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'lienzo', nombre: 'Lienzo', vista: 'esme.lienzo' }] }).errores).toEqual([])
    expect(VISTAS_KIT).toEqual(['esme.hoy', 'esme.tareas', 'esme.memoria', 'esme.terminal', 'esme.lienzo', 'esme.proyectos'])
  })
  it('una sección del Lienzo puede traer su lienzo de partida: un .canvas del paquete, nunca en «hoy» ni con otra vista', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'lienzo', nombre: 'Lienzo', vista: 'esme.lienzo', lienzo: 'lienzos/caso.canvas' }] })
    expect(r.errores).toEqual([])
    expect(r.oficio.secciones[1]).toEqual({ id: 'lienzo', nombre: 'Lienzo', vista: 'esme.lienzo', lienzo: 'lienzos/caso.canvas' })
    const mal = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy', lienzo: 'a.canvas' }, { id: 'a', nombre: 'A', vista: 'esme.tareas', lienzo: 'a.canvas' },
      { id: 'b', nombre: 'B', vista: 'esme.lienzo', lienzo: '../fuera.canvas' }, { id: 'c', nombre: 'C', vista: 'esme.lienzo', lienzo: 'notas.json' },
      { id: 'd', nombre: 'D', vista: 'esme.lienzo', lienzo: '/abs.canvas' }, { id: 'e', nombre: 'E', vista: 'esme.lienzo', lienzo: 3 }] })
    expect(mal.oficio.secciones.map((s) => s.id)).toEqual(['hoy'])
    expect(mal.errores).toEqual(['oficio.secciones[0]: «hoy» va sin vista, filtro ni lienzo', 'oficio.secciones[1]: un lienzo de partida solo va con la vista esme.lienzo',
      ...[2, 3, 4, 5].map((i) => `oficio.secciones[${i}]: el lienzo de partida es un fichero .canvas del paquete (ruta relativa, con «/», que no sale con «..»)`)])
  })
  it('una clave de más en el oficio o en una sección es un error (el oficio es cerrado)', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'a', nombre: 'A', vista: 'esme.tareas', icono: 'x' }], ordenes: [], colores: {} })
    expect(r.errores).toEqual(['oficio: la clave «colores» no es del oficio (piel, secciones, ordenes)', 'oficio.secciones[1]: la clave «icono» no es de una sección (id, nombre, vista, filtro, lienzo)'])
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'a'])
  })
  it('como mucho 12 secciones y 40 órdenes: lo que sobra se quita y se dice', () => {
    const r = leerOficio({ secciones: Array.from({ length: 14 }, (_, i) => (i ? { id: `s${i}`, nombre: `S${i}`, vista: 'esme.tareas' } : { id: 'hoy', nombre: 'Hoy' })),
      ordenes: Array.from({ length: 42 }, (_, i) => `o${i}`) })
    expect(r.oficio.secciones).toHaveLength(12)
    expect(r.oficio.ordenes).toHaveLength(40)
    expect(r.errores).toEqual(['oficio.secciones: como mucho 12 (sobran 2)', 'oficio.ordenes: como mucho 40 (sobran 2)'])
  })
  it('una forma que no es un oficio no rompe nada: vuelve el de Esme con el motivo', () => {
    for (const x of [null, 3, 'oficio', []]) expect(leerOficio(x)).toEqual({ oficio: OFICIO_ESME, errores: ['oficio: tiene que ser un objeto'] })
  })
})

import { describe, expect, it } from 'vitest'
import { leerOficio, OFICIO_ESME, VISTA_DE_RESERVA, VISTAS_DE_CASA } from './oficio'

describe('el oficio de una plantilla: las secciones que monta en el rail', () => {
  it('sin oficio, el de Esme (Hoy, Proyectos, Tareas, Memoria y Terminal) y sin errores', () => {
    expect(leerOficio(undefined)).toEqual({ oficio: OFICIO_ESME, errores: [] })
    expect(OFICIO_ESME.secciones.map((s) => s.id)).toEqual(['hoy', 'proyectos', 'tareas', 'memoria', 'terminal'])
  })
  it('lee uno bueno tal cual: secciones con su vista y su filtro, y las órdenes', () => {
    const r = leerOficio({ piel: 'esme.casa.piel-despacho', ordenes: ['burofax'], secciones: [
      { id: 'hoy', nombre: 'Hoy' }, { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' },
      { id: 'pendiente', nombre: 'Pendiente', vista: 'esme.tareas', filtro: 'estado:te-necesita' }] })
    expect(r.errores).toEqual([])
    expect(r.oficio.piel).toBe('esme.casa.piel-despacho')
    expect(r.oficio.ordenes).toEqual(['burofax'])
    expect(r.oficio.secciones[1]).toEqual({ id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'etiqueta:escrito' })
    expect(r.oficio.secciones[2].filtro).toBe('estado:te-necesita')
  })
  it('«hoy» es obligatoria y va primera: si falta se pone delante, y si está en otro sitio se sube, con su aviso', () => {
    const falta = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos' }] })
    expect(falta.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(falta.errores).toContain('oficio.secciones: falta «hoy» (se pone la primera)')
    const tarde = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos' }, { id: 'hoy', nombre: 'Hoy' }] })
    expect(tarde.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(tarde.errores).toContain('oficio.secciones: «hoy» va la primera')
  })
  it('lo que no vale se quita con su motivo y el resto se queda: id repetido o que no es kebab-case, sin nombre o con un filtro fuera de la lista', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'a', nombre: 'A' }, { id: 'a', nombre: 'Otra A' },
      { id: 'b', nombre: '' }, { id: 'Mal Id', nombre: 'X' }, { id: 'doble--guion', nombre: 'X' }, { id: 'c', nombre: 'C', filtro: 'expediente' },
      { id: 'd', nombre: 'D', filtro: 'estado:inventado' }] })
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'a'])
    expect(r.errores).toEqual([
      'oficio.secciones[2]: el id «a» está repetido',
      'oficio.secciones[3]: le falta el nombre',
      'oficio.secciones[4]: el id «Mal Id» tiene que ser kebab-case (minúsculas, cifras y guiones sueltos)',
      'oficio.secciones[5]: el id «doble--guion» tiene que ser kebab-case (minúsculas, cifras y guiones sueltos)',
      'oficio.secciones[6]: el filtro «expediente» no es de la lista (estado:te-necesita|en-marcha|terminado|quieto o etiqueta:<kebab-case>)',
      'oficio.secciones[7]: el filtro «estado:inventado» no es de la lista (estado:te-necesita|en-marcha|terminado|quieto o etiqueta:<kebab-case>)',
    ])
  })
  it('una vista que no se conoce no tira la sección: se queda con la de reserva (esme.tareas) y se avisa', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'c', nombre: 'Carpetas', vista: 'esme.casa.carpetas/lista' }] })
    expect(r.oficio.secciones[1]).toEqual({ id: 'c', nombre: 'Carpetas', vista: VISTA_DE_RESERVA })
    expect(r.errores).toEqual(['oficio.secciones[1]: la vista «esme.casa.carpetas/lista» no es una de las conocidas (' + VISTAS_DE_CASA.join(', ') + '): se usa ' + VISTA_DE_RESERVA])
  })
  it('como mucho 12 secciones y 40 órdenes: lo que sobra se quita y se dice', () => {
    const r = leerOficio({ secciones: Array.from({ length: 14 }, (_, i) => ({ id: i ? `s${i}` : 'hoy', nombre: `S${i}` })),
      ordenes: Array.from({ length: 42 }, (_, i) => `o${i}`) })
    expect(r.oficio.secciones).toHaveLength(12)
    expect(r.oficio.ordenes).toHaveLength(40)
    expect(r.errores).toEqual(['oficio.secciones: como mucho 12 (sobran 2)', 'oficio.ordenes: como mucho 40 (sobran 2)'])
  })
  it('una forma que no es un oficio no rompe nada: vuelve el de Esme con el motivo', () => {
    for (const x of [null, 3, 'oficio', []]) {
      const r = leerOficio(x)
      expect(r.oficio).toEqual(OFICIO_ESME)
      expect(r.errores).toEqual(['oficio: tiene que ser un objeto'])
    }
  })
  it('los nombres largos se recortan para el rail, y las órdenes que no son texto se ignoran', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'larga', nombre: 'x'.repeat(80) }], ordenes: ['ok', 3, ''] })
    expect(r.oficio.secciones[1].nombre).toHaveLength(32)
    expect(r.oficio.ordenes).toEqual(['ok'])
  })
})

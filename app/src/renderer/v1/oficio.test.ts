import { describe, expect, it } from 'vitest'
import { leerOficio, OFICIO_ESME, VISTAS_DE_CASA } from './oficio'

describe('el oficio de una plantilla: las secciones que monta en el rail', () => {
  it('sin oficio, el de Esme (Hoy, Tareas, Memoria y Terminal) y sin errores', () => {
    expect(leerOficio(undefined)).toEqual({ oficio: OFICIO_ESME, errores: [] })
    expect(OFICIO_ESME.secciones.map((s) => s.id)).toEqual(['hoy', 'tareas', 'memoria', 'terminal'])
  })
  it('lee uno bueno tal cual: secciones con su vista y su filtro, y las órdenes', () => {
    const r = leerOficio({ piel: 'esme.casa.piel-despacho', ordenes: ['burofax'], secciones: [
      { id: 'hoy', nombre: 'Hoy' }, { id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'escrito' },
      { id: 'expedientes', nombre: 'Expedientes', vista: 'esme.casa.carpetas/lista' }] })
    expect(r.errores).toEqual([])
    expect(r.oficio.piel).toBe('esme.casa.piel-despacho')
    expect(r.oficio.ordenes).toEqual(['burofax'])
    expect(r.oficio.secciones[1]).toEqual({ id: 'escritos', nombre: 'Escritos', vista: 'esme.tareas', filtro: 'escrito' })
    expect(r.oficio.secciones[2].vista).toBe('esme.casa.carpetas/lista')
  })
  it('«hoy» es obligatoria y va primera: si falta se pone delante, y si está en otro sitio se sube, con su aviso', () => {
    const falta = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos' }] })
    expect(falta.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(falta.errores).toContain('oficio.secciones: falta «hoy» (se pone la primera)')
    const tarde = leerOficio({ secciones: [{ id: 'plazos', nombre: 'Plazos' }, { id: 'hoy', nombre: 'Hoy' }] })
    expect(tarde.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'plazos'])
    expect(tarde.errores).toContain('oficio.secciones: «hoy» va la primera')
  })
  it('lo que no vale se quita con su motivo y el resto se queda: id repetido, sin nombre o con una vista que no existe', () => {
    const r = leerOficio({ secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'a', nombre: 'A' }, { id: 'a', nombre: 'Otra A' },
      { id: 'b', nombre: '' }, { id: 'c', nombre: 'C', vista: 'esme.inventada' }, { id: 'd', nombre: 'D', vista: 'paquete/vista' }, { id: 'Mal Id', nombre: 'X' }] })
    expect(r.oficio.secciones.map((s) => s.id)).toEqual(['hoy', 'a'])
    expect(r.errores).toEqual([
      'oficio.secciones[2]: el id «a» está repetido',
      'oficio.secciones[3]: le falta el nombre',
      'oficio.secciones[4]: «esme.inventada» no es una vista de casa (son ' + VISTAS_DE_CASA.join(', ') + ')',
      'oficio.secciones[5]: «paquete/vista» no es una vista de paquete (autor.paquete/vista)',
      'oficio.secciones[6]: el id «Mal Id» tiene que ser corto, en minúsculas y sin espacios',
    ])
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

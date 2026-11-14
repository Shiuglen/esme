import { describe, expect, it } from 'vitest'
import type { Permiso } from '../taller/taller'
import { datoBoton, firmaPermiso, leerDato, opcionDe, Permisos } from './permisos'

const PERMISO: Permiso = { titulo: 'Ejecutar: npm test', clase: 'execute', opciones: [
  { id: 'a1', nombre: 'Permitir una vez', tipo: 'allow_once' }, { id: 'a2', nombre: 'Permitir siempre', tipo: 'allow_always' },
  { id: 'r1', nombre: 'No', tipo: 'reject_once' }] }
const OTRO: Permiso = { ...PERMISO, titulo: 'Ejecutar: rm -rf build' }
let n = 0
const azar = () => `tok${String(++n).padStart(9, '0')}`
const esperando = (permiso: Permiso | null = PERMISO, id = 't1') => ({ id, estado: 'esperando', permiso })

describe('las opciones', () => {
  it('sí es «una vez», nunca «siempre»; no es rechazar', () => {
    expect(opcionDe(PERMISO, 'si')).toBe('a1')
    expect(opcionDe(PERMISO, 'no')).toBe('r1')
    expect(opcionDe({ titulo: 'x', opciones: [{ id: 'z', nombre: 'Siempre', tipo: 'allow_always' }] }, 'si')).toBeNull()
  })
  it('el dato del botón cabe en 64 bytes y se lee de vuelta; lo raro no', () => {
    const d = datoBoton('abcdefghijkl', 'si')
    expect(Buffer.byteLength(d)).toBeLessThanOrEqual(64)
    expect(leerDato(d)).toEqual({ token: 'abcdefghijkl', respuesta: 'si' })
    expect(leerDato(datoBoton('abcdefghijkl', 'no'))).toEqual({ token: 'abcdefghijkl', respuesta: 'no' })
    expect(leerDato('p:corto:s')).toBeNull()
    expect(leerDato('a:t1')).toBeNull()
  })
})

describe('un botón, un permiso, una vez', () => {
  it('vale mientras la tarea espera ese permiso; pulsado una vez, ya no vale', () => {
    const p = new Permisos(azar)
    const a = p.abrir('t1', PERMISO, 0)
    expect(p.abrir('t1', PERMISO, 1).token).toBe(a.token)   // el mismo permiso no abre otro botón
    expect(p.usar(a.token, esperando())).toMatchObject({ ok: true, permiso: PERMISO })
    expect(p.usar(a.token, esperando())).toEqual({ ok: false, motivo: 'usado' })
  })

  it('caduca si se contestó en la ventana (la tarea ya no espera), aunque luego llegue otro permiso igual', () => {
    const p = new Permisos(azar)
    const a = p.abrir('t1', PERMISO, 0)
    p.enviado(a.token, { chat: '77', mensaje: '501' })
    const caducados = p.alCambiar({ id: 't1', estado: 'trabajando', permiso: null })
    expect(caducados.map((x) => x.enviados)).toEqual([[{ chat: '77', mensaje: '501' }]])
    expect(p.usar(a.token, esperando())).toEqual({ ok: false, motivo: 'caducado' })
  })

  it('caduca si la tarea ya pide otra cosa, aunque el cambio no se hubiera visto', () => {
    const p = new Permisos(azar)
    const a = p.abrir('t1', PERMISO, 0)
    expect(p.usar(a.token, esperando(OTRO))).toMatchObject({ ok: false, motivo: 'caducado' })
    const b = p.abrir('t1', PERMISO, 0)
    expect(p.usar(b.token, { id: 't1', estado: 'trabajando', permiso: PERMISO })).toMatchObject({ ok: false, motivo: 'caducado' })
    const c = p.abrir('t1', PERMISO, 0)
    expect(p.usar(c.token, undefined)).toMatchObject({ ok: false, motivo: 'caducado' })
  })

  it('un cambio de otra tarea, o de la misma con el mismo permiso, no lo toca', () => {
    const p = new Permisos(azar)
    const a = p.abrir('t1', PERMISO, 0)
    expect(p.alCambiar({ id: 't2', estado: 'trabajando', permiso: null })).toEqual([])
    expect(p.alCambiar(esperando())).toEqual([])
    expect(p.usar(a.token, esperando()).ok).toBe(true)
  })

  it('lo que no se conoce no vale; y quitar una tarea caduca lo suyo', () => {
    const p = new Permisos(azar)
    expect(p.usar('inventado123', esperando())).toEqual({ ok: false, motivo: 'desconocido' })
    const a = p.abrir('t1', PERMISO, 0)
    expect(p.quitar('t1').map((x) => x.token)).toEqual([a.token])
    expect(p.usar(a.token, esperando())).toEqual({ ok: false, motivo: 'caducado' })
  })

  it('la huella cambia con el texto, la clase o las opciones', () => {
    expect(firmaPermiso(PERMISO)).not.toBe(firmaPermiso(OTRO))
    expect(firmaPermiso(PERMISO)).not.toBe(firmaPermiso({ ...PERMISO, clase: 'edit' }))
    expect(firmaPermiso(PERMISO)).toBe(firmaPermiso({ ...PERMISO }))
  })
})

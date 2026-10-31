import { beforeEach, describe, expect, it, vi } from 'vitest'
import { guardarInterfaz, guardarPlantilla, leerInterfaz, leerPlantilla } from './interfaz'

const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => almacen.get(k) ?? null, setItem: (k: string, v: string) => void almacen.set(k, v) })
  vi.stubGlobal('dispatchEvent', vi.fn())
})

describe('qué interfaz y qué plantilla: lo que eliges se guarda y lo raro no rompe', () => {
  it('por defecto, Oficio con la plantilla Esme', () => {
    expect(leerInterfaz()).toBe('oficio')
    expect(leerPlantilla()).toBe('esme.casa.esme')
  })
  it('lo elegido se guarda y avisa a la app', () => {
    guardarInterfaz('clasica'); guardarPlantilla('esme.casa.despacho')
    expect(leerInterfaz()).toBe('clasica')
    expect(leerPlantilla()).toBe('esme.casa.despacho')
    expect(dispatchEvent).toHaveBeenCalledTimes(2)
  })
  it('un valor que no existe vuelve a lo de casa', () => {
    almacen.set('esme:interfaz', '"holograma"'); almacen.set('esme:plantilla', '"esme.casa.inventada"')
    expect(leerInterfaz()).toBe('oficio')
    expect(leerPlantilla()).toBe('esme.casa.esme')
  })
  it('sin almacenamiento (ventana privada), lo de casa y sin errores', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('bloqueado') }, setItem: () => { throw new Error('bloqueado') } })
    expect(leerInterfaz()).toBe('oficio')
    expect(() => guardarInterfaz('clasica')).not.toThrow()
  })
})

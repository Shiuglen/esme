import { beforeEach, describe, expect, it, vi } from 'vitest'
import { debeVerBienvenida, ensayarPlantilla, guardarBienvenida, guardarInterfaz, guardarPlantilla, leerBienvenida, leerInterfaz, leerPlantilla, leerPlantillaCruda, leerSnap, guardarActiva, plantillaEnsayo } from './interfaz'

const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => almacen.get(k) ?? null, setItem: (k: string, v: string) => void almacen.set(k, v), removeItem: (k: string) => void almacen.delete(k) })
  vi.stubGlobal('dispatchEvent', vi.fn())
})

describe('qué interfaz y qué plantilla: lo que eliges se guarda y lo raro no rompe', () => {
  it('por defecto, Oficio con la plantilla Esme', () => {
    expect(leerInterfaz()).toBe('oficio')
    expect(leerPlantilla()).toBe('esme.casa.esme')
  })
  it('lo elegido se guarda y avisa a la app', () => {
    guardarInterfaz('clasica'); guardarPlantilla('esme.casa.esme')
    expect(leerInterfaz()).toBe('clasica')
    expect(leerPlantilla()).toBe('esme.casa.esme')
    expect(dispatchEvent).toHaveBeenCalledTimes(2)
  })
  it('quien eligió una plantilla ya aparcada (9-nov) vuelve a la base de Esme: nada de plantillas de serie', () => {
    guardarPlantilla('esme.casa.despacho')
    expect(leerPlantilla()).toBe('esme.casa.esme')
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

describe('la bienvenida de la v1: sale una vez, a quien empieza', () => {
  it('sin haberla visto y sin tareas, sale; con tareas (quien ya trabajaba con Esme) o ya vista, no', () => {
    expect(debeVerBienvenida(false, 0)).toBe(true)
    expect(debeVerBienvenida(false, 3)).toBe(false)
    expect(debeVerBienvenida(true, 0)).toBe(false)
  })
  it('se guarda que ya se vio (y un valor raro de otra versión no cuenta como vista)', () => {
    almacen.set('esme:bienvenida-v1', '"quizas"')
    expect(leerBienvenida()).toBe(false)
    guardarBienvenida()
    expect(leerBienvenida()).toBe(true)
  })
})

describe('Probar una plantilla en memoria: al volver, todo queda como estaba', () => {
  it('el ensayo manda pero no se guarda; «Volver» lo deja todo igual', () => {
    ensayarPlantilla(null)
    guardarPlantilla('esme.casa.despacho')                 // lo tuyo, guardado
    expect(leerPlantillaCruda()).toBe('esme.casa.despacho')
    ensayarPlantilla('esme.casa.auditoria')                // «Probar» otra
    expect(plantillaEnsayo()).toBe('esme.casa.auditoria')
    expect(leerPlantillaCruda()).toBe('esme.casa.despacho') // nada escrito
    ensayarPlantilla(null)                                  // «Volver»
    expect(plantillaEnsayo()).toBe(null)
    expect(leerPlantillaCruda()).toBe('esme.casa.despacho') // todo como estaba
  })
  it('«Quedármela» sí guarda el ensayo', () => {
    ensayarPlantilla(null)
    guardarPlantilla('esme.casa.despacho')
    ensayarPlantilla('esme.casa.auditoria')
    guardarPlantilla(plantillaEnsayo()!); ensayarPlantilla(null)   // lo que hace la barra
    expect(leerPlantillaCruda()).toBe('esme.casa.auditoria')
    expect(plantillaEnsayo()).toBe(null)
  })
})

describe('el snapshot de la plantilla activa (contra el parpadeo)', () => {
  it('una LOCAL guarda su copia síncrona; una de casa la borra', () => {
    guardarActiva({ id: 'esme.ana.mia', name: 'La mía' })
    expect((leerSnap() as { id: string }).id).toBe('esme.ana.mia')
    expect(leerPlantillaCruda()).toBe('esme.ana.mia')
    guardarActiva({ id: 'esme.casa.esme' })   // una de casa no necesita snap
    expect(leerSnap()).toBe(null)
    expect(leerPlantillaCruda()).toBe('esme.casa.esme')
  })
})

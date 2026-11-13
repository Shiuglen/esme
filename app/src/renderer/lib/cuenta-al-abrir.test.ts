import { beforeEach, describe, expect, it, vi } from 'vitest'
import { entradasDe, guardarPuertaVista, leerPuertaVista, modoPuerta } from './cuenta-al-abrir'
import type { InfoFaro, VistaCuenta } from './faro'

const FARO = 'https://faro.esme.app'
const FUERA: VistaCuenta = { estado: 'fuera', faro: FARO }
const ESPERANDO: VistaCuenta = { estado: 'esperando', faro: FARO, codigo: 'BCDF-GHJK', url: `${FARO}/conectar?codigo=BCDF-GHJK`, caduca: 1 }
const DENTRO: VistaCuenta = { estado: 'dentro', faro: FARO, yo: { id: 'u', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'usuario', plan: 'gratis', canales: [], sesion: 's' } }
const LIBRE: InfoFaro = { obligatoria: false, entradas: ['google', 'apple', 'correo', 'passkey'] }
const OBLIGA: InfoFaro = { ...LIBRE, obligatoria: true }
const m = (cuenta: VistaCuenta | null, info: InfoFaro | null, o: Partial<{ vista: boolean; abierta: boolean }> = {}) =>
  modoPuerta({ cuenta, info, vista: o.vista ?? false, abierta: o.abierta ?? false })

describe('al abrir Esme, la cuenta se propone una vez', () => {
  it('a quien no ha entrado nunca y no la ha cerrado, se le propone', () => {
    expect(m(FUERA, LIBRE)).toBe('propone')
  })
  it('si dijo «Ahora no», no vuelve a salir', () => {
    expect(m(FUERA, LIBRE, { vista: true })).toBe('nada')
  })
  it('sin Faro, mientras carga, o ya dentro: nada', () => {
    expect(m(null, LIBRE)).toBe('nada')
    expect(m({ estado: 'sin-faro' }, LIBRE)).toBe('nada')
    expect(m(DENTRO, LIBRE)).toBe('nada')
    expect(m(DENTRO, OBLIGA)).toBe('nada')
  })
  it('si el Faro no responde, no se propone ni se bloquea nada', () => {
    expect(m(FUERA, null)).toBe('nada')
  })
  it('esperando el código que se pidió desde Ajustes, no se mete por medio', () => {
    expect(m(ESPERANDO, LIBRE)).toBe('nada')
  })
  it('ya abierta, sigue abierta mientras esperas el código, aunque el Faro deje de responder', () => {
    expect(m(ESPERANDO, LIBRE, { abierta: true })).toBe('propone')
    expect(m(ESPERANDO, null, { abierta: true })).toBe('propone')
    expect(m(FUERA, LIBRE, { abierta: true, vista: true })).toBe('propone')
  })
})

describe('cuando el Faro pide la cuenta siempre', () => {
  it('no se puede saltar: aunque la cerrara antes, o esperando el código', () => {
    expect(m(FUERA, OBLIGA)).toBe('obliga')
    expect(m(FUERA, OBLIGA, { vista: true })).toBe('obliga')
    expect(m(ESPERANDO, OBLIGA)).toBe('obliga')
    expect(m({ ...FUERA, causa: 'revocada' }, OBLIGA, { vista: true })).toBe('obliga')
  })
  it('pero un Faro que no responde no deja a nadie fuera de su Esme', () => {
    expect(m(FUERA, null, { vista: true })).toBe('nada')
  })
})

describe('las entradas', () => {
  it('las de marca primero, como botones; el correo y la passkey juntos en una', () => {
    expect(entradasDe(LIBRE)).toEqual({ marcas: ['google', 'apple'], correo: true, passkey: true })
    expect(entradasDe({ obligatoria: false, entradas: ['correo'] })).toEqual({ marcas: [], correo: true, passkey: false })
    expect(entradasDe({ obligatoria: false, entradas: ['github', 'passkey'] })).toEqual({ marcas: ['github'], correo: false, passkey: true })
  })
})

describe('lo que se recuerda en este equipo', () => {
  const almacen = new Map<string, string>()
  beforeEach(() => {
    almacen.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => almacen.get(k) ?? null, setItem: (k: string, v: string) => void almacen.set(k, v) })
  })
  it('empieza sin ver, y se guarda', () => {
    expect(leerPuertaVista()).toBe(false)
    guardarPuertaVista()
    expect(leerPuertaVista()).toBe(true)
  })
  it('sin almacenamiento, no rompe: cuenta como no vista', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('bloqueado') }, setItem: () => { throw new Error('bloqueado') } })
    expect(leerPuertaVista()).toBe(false)
    expect(() => guardarPuertaVista()).not.toThrow()
  })
})

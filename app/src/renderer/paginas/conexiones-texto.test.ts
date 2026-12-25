import { describe, expect, it } from 'vitest'
import { FICHAS } from '../../main/conexiones/fichas'
import { dolares, ESTADO, extraDicho, nombreDe, formasDichas, leidaDicha, renuevaDicho, ritmoDicho, ventanaDicha, viaDicha } from './conexiones-texto'
import { ICONO_DE_PROVEEDOR } from '../marca/iconos-de-proveedor'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const AHORA = Date.UTC(2026, 10, 12, 11, 0, 0)
const v = (usado: number | null, agotada = false) => ({ clase: '5h' as const, usado, renueva: null, agotada })

describe('las frases del panel de conexiones', () => {
  it('dice lo que queda, no lo gastado, y sube el tono cuando queda poco', () => {
    expect(ventanaDicha(v(62))).toEqual({ queda: 38, dicho: 'queda 38 %', tono: 'normal' })
    expect(ventanaDicha(v(80)).tono).toBe('atencion')
    expect(ventanaDicha(v(95)).tono).toBe('peligro')
    expect(ventanaDicha(v(40, true))).toEqual({ queda: 0, dicho: 'agotada', tono: 'peligro' })
    expect(ventanaDicha(v(null))).toEqual({ queda: null, dicho: 'sin dato', tono: 'normal' })
  })
  it('lo que se cuenta en peticiones se dice contado: «quedan 37 de 50»', () => {
    expect(ventanaDicha({ clase: 'gratis', usado: 26, renueva: null, agotada: false, de: 50 })).toEqual({ queda: 74, dicho: 'quedan 37 de 50', tono: 'normal' })
    expect(ventanaDicha({ clase: 'gratis', usado: 98, renueva: null, agotada: false, de: 50 })).toEqual({ queda: 2, dicho: 'queda 1 de 50', tono: 'peligro' })
    // las peticiones se cuentan enteras, aunque el porcentaje no lo sea
    expect(ventanaDicha({ clase: 'gratis', usado: 25.5, renueva: null, agotada: false, de: 50 }).dicho).toBe('quedan 37 de 50')
    // el tope de una clave, en dólares
    expect(ventanaDicha({ clase: 'mes', usado: 36, renueva: null, agotada: false, de: 20, unidad: 'usd' }).dicho).toBe('quedan 12,80\u00a0US$ de 20,00\u00a0US$')
    expect(nombreDe({ clase: 'mes', usado: 36, renueva: null, agotada: false, de: 20, unidad: 'usd' })).toBe('Tope del mes')
    expect(nombreDe({ clase: 'limite', usado: 36, renueva: null, agotada: false, de: 20, unidad: 'usd' })).toBe('Tope de tu clave')
    expect(nombreDe({ clase: 'mes', usado: 36, renueva: null, agotada: false })).toBe('Mes')
  })
  it('el dinero, en dólares y a la española; lo que no llega a un céntimo no se redondea a cero', () => {
    expect(dolares(0.42)).toBe('0,42\u00a0US$')
    expect(dolares(1234.5)).toBe('1.234,50\u00a0US$')
    expect(dolares(0)).toBe('0,00\u00a0US$')
    expect(dolares(0.004)).toBe('menos de 0,01\u00a0US$')
  })
  it('la renovación lleva la hora y lo que falta; si ya pasó o no se sabe, no dice nada', () => {
    expect(renuevaDicho(AHORA + 5 * 3600_000, AHORA, 'Europe/Madrid')).toBe('se renueva a las 17:00 · en 5 h')
    expect(renuevaDicho(AHORA - 1, AHORA)).toBeNull()
    expect(renuevaDicho(null, AHORA)).toBeNull()
  })
  it('junta las formas de pago sin repetirlas', () => {
    expect(formasDichas(['suscripcion', 'clave', 'clave'])).toBe('tu suscripción y tu clave')
    expect(formasDichas(['cuenta'])).toBe('tu cuenta')
    expect(formasDichas([])).toBe('')
  })
  it('cada puerta se dice con su estado, y su fuente, con el día en que se leyó', () => {
    const inicio = FICHAS.find((f) => f.id === 'claude')!.puertas.find((p) => p.via === 'inicio')!
    expect(viaDicha(inicio)).toBe('Con su inicio de sesión dentro de Esme · no lo permite')
    expect(leidaDicha('2026-11-12')).toBe('leída el 12 nov')
  })
  it('ningún texto del panel nombra piezas internas (los nombres propios de los programas, como «Gemini CLI», sí)', () => {
    const textos = [...Object.values(ESTADO).map((e) => e.texto), ...FICHAS.flatMap((f) => f.puertas.map((p) => `${p.dice} ${p.planes ?? ''}`))].join(' ')
    expect(textos).not.toMatch(/\b(motor|motores|taller|tienda|mente|piel|asunto|encargo|acp|oauth|token|harness|binario)\b/i)
  })
  it('cada proveedor con ficha tiene su icono de marca, y el fichero existe en la colección', () => {
    const iconos = join(__dirname, '../../../node_modules/@lobehub/icons-static-svg/icons')
    for (const f of FICHAS) expect(ICONO_DE_PROVEEDOR[f.id], f.id).toBeTruthy()
    const pedidos = readFileSync(join(__dirname, '../marca/IconoProveedor.tsx'), 'utf8').match(/icons\/\{([^}]+)\}/)![1].split(',')
    for (const nombre of new Set(Object.values(ICONO_DE_PROVEEDOR))) {
      expect(existsSync(join(iconos, `${nombre}.svg`)), nombre).toBe(true)
      // el icono que el mapa nombra tiene que estar en la lista que entra en el paquete
      expect(pedidos, nombre).toContain(nombre)
    }
  })
})

describe('el ritmo de una ventana, en palabras', () => {
  const H = 3_600_000
  const r = (alRenovar: number, tope: number | null) => ({ clase: '5h' as const, alRenovar, tope, renueva: AHORA + 2 * H })
  it('si no llega, dice cuándo toca el tope y cuánto antes de renovarse, y avisa', () => {
    expect(ritmoDicho(r(103, AHORA + 110 * 60_000), AHORA, 'Europe/Madrid')).toEqual({ texto: 'A este ritmo llega al tope a las 13:50, 10 min antes de renovarse.', tono: 'atencion' })
  })
  it('si llega, dice con cuánto de sobra; y si es por poco, que llega justo', () => {
    expect(ritmoDicho(r(50, null), AHORA, 'Europe/Madrid')).toEqual({ texto: 'A este ritmo llegas a la renovación con un 50 % de sobra.', tono: 'normal' })
    expect(ritmoDicho(r(97, null), AHORA, 'Europe/Madrid')).toEqual({ texto: 'A este ritmo llegas justo a la renovación.', tono: 'normal' })
  })
})

describe('el uso extra, en palabras', () => {
  it('gastándolo avisa; activado lo cuenta; cerrado o sin saberlo no dice nada', () => {
    expect(extraDicho('gastando')).toEqual({ texto: 'Está gastando uso extra, que se paga aparte de tu plan.', tono: 'atencion' })
    expect(extraDicho('activado')).toEqual({ texto: 'Tiene el uso extra activado: si se acaba tu plan, sigue y se cobra aparte.', tono: 'normal' })
    expect(extraDicho('cerrado')).toBeNull()
    expect(extraDicho(undefined)).toBeNull()
  })
})


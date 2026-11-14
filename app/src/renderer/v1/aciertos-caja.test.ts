import { describe, expect, it } from 'vitest'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import { aciertoBreve, mejorConOtra, pMejor } from './aciertos-caja'
import type { OpcionProveedor } from './conversaciones'

const de = (proveedor: string, forma: DeUnProveedor['forma'], tareas: number, bien: number, x: Partial<DeUnProveedor> = {}): DeUnProveedor => ({
  proveedor, forma, tareas, bien, corregidas: 0, coste: null, porBien: null, peso: tareas * 40_000, pesoPorBien: bien ? (tareas * 40_000) / bien : null, ultima: 0, ...x,
})
const AUTO: OpcionProveedor = { id: 'auto', etiqueta: 'Automático' }
const CLAUDE: OpcionProveedor = { id: 'claude-code', etiqueta: 'Claude · tu suscripción', proveedor: 'claude', forma: 'suscripcion', nombre: 'Claude' }
const CHATGPT: OpcionProveedor = { id: 'codex', etiqueta: 'ChatGPT · tu suscripción', proveedor: 'chatgpt', forma: 'suscripcion', nombre: 'ChatGPT' }
const GEMINI: OpcionProveedor = { id: 'gemini', etiqueta: 'Gemini · tu cuenta', proveedor: 'gemini', forma: 'cuenta', nombre: 'Gemini' }
const CLAVES: OpcionProveedor = { id: 'esme', etiqueta: 'Tus claves', proveedor: 'claves', forma: 'clave', nombre: 'Tus claves' }

describe('con cuántas de tus tareas acierta cada una, junto a la caja', () => {
  it('con tareas de sobra: cuántas de cada 10 (para pintarlo), las cuentas exactas y lo que cuesta un acierto', () => {
    expect(aciertoBreve(de('claude', 'suscripcion', 23, 20))).toEqual({ deCada10: 9, dicho: '20 de 23 bien', etiqueta: '20 de 23 de tus tareas salieron bien', coste: 'unas 46 mil fichas por acierto' })
  })
  it('con tu clave, el acierto en dinero', () => {
    expect(aciertoBreve(de('clave:openrouter', 'clave', 10, 8, { coste: 0.64, porBien: 0.08 }))?.coste).toBe('0,08 $ por acierto')
    // sin precio de alguna, en fichas
    expect(aciertoBreve(de('clave:openrouter', 'clave', 10, 8))?.coste).toBe('unas 50 mil fichas por acierto')
  })
  it('con pocas, las cuentas y que aún son pocas; sin pintar cuántas de cada 10', () => {
    expect(aciertoBreve(de('gemini', 'cuenta', 3, 2))).toMatchObject({ deCada10: null, dicho: '2 de 3 bien, aún pocas para fiarse' })
    expect(aciertoBreve(de('gemini', 'cuenta', 1, 1))?.etiqueta).toBe('1 de 1 de tus tareas salió bien')
  })
  it('sin ningún acierto no hay coste por acierto; sin tareas juzgadas, nada', () => {
    expect(aciertoBreve(de('gemini', 'cuenta', 6, 0))).toMatchObject({ deCada10: 0, coste: null })
    expect(aciertoBreve(null)).toBeNull()
    expect(aciertoBreve({ tareas: 0, bien: 0 })).toBeNull()
  })
  it('sirve también con solo las cuentas (lo que trae el plan), sin coste', () => {
    expect(aciertoBreve({ tareas: 10, bien: 7 })).toEqual({ deCada10: 7, dicho: '7 de 10 bien', etiqueta: '7 de 10 de tus tareas salieron bien', coste: null })
  })
})

describe('qué probabilidad hay de que otra acierte más', () => {
  it('lo mismo con lo mismo, a la par', () => {
    // exacto: los empates cuentan a medias
    expect(pMejor({ tareas: 10, bien: 6 }, { tareas: 10, bien: 6 })).toBeCloseTo(0.5, 4)
  })
  it('mucho mejor con muchas tareas, casi seguro; con pocas, nada seguro', () => {
    expect(pMejor({ tareas: 10, bien: 2 }, { tareas: 10, bien: 9 })).toBeGreaterThan(0.99)
    expect(pMejor({ tareas: 5, bien: 4 }, { tareas: 5, bien: 5 })).toBeLessThan(0.8)
    expect(pMejor({ tareas: 10, bien: 9 }, { tareas: 10, bien: 2 })).toBeLessThan(0.01)
  })
  it('las dos maneras de preguntarlo suman uno', () => {
    const a = { tareas: 12, bien: 7 }, b = { tareas: 8, bien: 6 }
    expect(pMejor(a, b) + pMejor(b, a)).toBeCloseTo(1, 2)
  })
})

describe('si elegiste una con la que aciertas claramente menos, la caja lo dice', () => {
  const opciones = [AUTO, CLAUDE, CHATGPT, GEMINI, CLAVES]
  it('con quién salen mejor y con la que elegiste, con las cuentas exactas', () => {
    const todos = [de('gemini', 'cuenta', 10, 3), de('chatgpt', 'suscripcion', 10, 9), de('claude', 'suscripcion', 12, 8)]
    expect(mejorConOtra(GEMINI, opciones, todos)).toEqual({ id: 'codex', nombre: 'ChatGPT', frase: 'Con ChatGPT salieron bien 9 de tus 10 tareas; con Gemini, 3 de 10.' })
  })
  it('de las que lo hacen mejor, la que más seguro es mejor', () => {
    const todos = [de('gemini', 'cuenta', 10, 3), de('chatgpt', 'suscripcion', 6, 6), de('claude', 'suscripcion', 40, 36)]
    expect(mejorConOtra(GEMINI, opciones, todos)?.id).toBe('claude-code')
  })
  it('si la diferencia puede ser suerte, se calla', () => {
    expect(mejorConOtra(GEMINI, opciones, [de('gemini', 'cuenta', 10, 7), de('chatgpt', 'suscripcion', 10, 8)])).toBeNull()
  })
  it('una racha corta perfecta no basta frente a una regular; frente a una mala, sí', () => {
    expect(mejorConOtra(GEMINI, opciones, [de('gemini', 'cuenta', 5, 2), de('chatgpt', 'suscripcion', 5, 5)])).toBeNull()
    expect(mejorConOtra(GEMINI, opciones, [de('gemini', 'cuenta', 5, 1), de('chatgpt', 'suscripcion', 5, 5)])?.id).toBe('codex')
  })
  it('con pocas tareas de una o de otra, se calla', () => {
    expect(mejorConOtra(GEMINI, opciones, [de('gemini', 'cuenta', 4, 0), de('chatgpt', 'suscripcion', 10, 10)])).toBeNull()
    expect(mejorConOtra(GEMINI, opciones, [de('gemini', 'cuenta', 10, 1), de('chatgpt', 'suscripcion', 4, 4)])).toBeNull()
  })
  it('con «Automático» elige el Taller (lo pagado con sitio primero): no se le corrige', () => {
    expect(mejorConOtra(AUTO, opciones, [de('chatgpt', 'suscripcion', 10, 10)])).toBeNull()
  })
  it('solo propone las que tienes a mano, y «tus claves» se dice en minúscula', () => {
    const todos = [de('gemini', 'cuenta', 10, 1), de('clave:openrouter', 'clave', 10, 10), de('mistral', 'suscripcion', 30, 30)]
    expect(mejorConOtra(GEMINI, opciones, todos)).toEqual({ id: 'esme', nombre: 'tus claves', frase: 'Con tus claves salieron bien 10 de tus 10 tareas; con Gemini, 1 de 10.' })
  })
  it('a la que ya acierta más no se le propone otra peor', () => {
    expect(mejorConOtra(CHATGPT, opciones, [de('chatgpt', 'suscripcion', 10, 9), de('gemini', 'cuenta', 10, 3)])).toBeNull()
  })
})

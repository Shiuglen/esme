import { describe, expect, it } from 'vitest'
import { puntajeMotor } from '../../main/taller/eleccion'
import { fraseUso, ordenRelevo, usoPorMotor } from './uso-motores'

const motor = (id: string, cumplimiento = 'permitido') => ({ id, nombre: id.toUpperCase(), cumplimiento })
const fila = (motor: string, veredictos: number, aciertos: number, extra: Partial<{ tareas: number; error: number; fallos: number; tokens: number; coste: number }> = {}) =>
  ({ motor, veredictos, aciertos, tareas: extra.tareas ?? veredictos, error: extra.error ?? 0, fallos: extra.fallos ?? extra.error ?? 0, tokens: extra.tokens ?? 0, coste: extra.coste ?? 0 })

describe('el uso de cada motor, en el MISMO orden que el relevo', () => {
  it('ordena como el relevo: el bien probado antes que la racha corta, el nuevo neutro, el que falla al final', () => {
    const usos = usoPorMotor([motor('malo'), motor('nuevo'), motor('suerte'), motor('fiable')],
      [fila('fiable', 20, 18), fila('suerte', 1, 1), fila('malo', 5, 0)])
    expect(usos.map((u) => u.id)).toEqual(['fiable', 'suerte', 'nuevo', 'malo'])
  })
  it('lleva lo que gastó y falló, y su fiabilidad es la misma cuenta del relevo', () => {
    const [u] = usoPorMotor([motor('qwen')], [fila('qwen', 20, 18, { tokens: 12_400, coste: 0.031, error: 2, tareas: 22 })])
    expect(u).toMatchObject({ tareas: 22, aciertos: 18, veredictos: 20, errores: 2, tokens: 12_400, coste: 0.031 })
    expect(u.fiabilidad).toBe(puntajeMotor({ motor: 'qwen', veredictos: 20, aciertos: 18, fallos: 2 }))
  })
  it('un motor sin historia sale a cero y neutro (0,5)', () => {
    const [u] = usoPorMotor([motor('nuevo')], [])
    expect(u).toMatchObject({ tareas: 0, aciertos: 0, veredictos: 0, tokens: 0, coste: 0, fiabilidad: 0.5 })
  })
  it('no puede relevar el que pide aprobación ni el que no está listo (y dice por qué)', () => {
    const usos = usoPorMotor([motor('claude', 'requiere-aprobacion'), motor('gemini'), motor('qwen')], [],
      new Map([['gemini', 'Inicia sesión en Gemini']]))
    expect(usos.find((u) => u.id === 'claude')!.puedeRelevar).toBe(false)
    expect(usos.find((u) => u.id === 'gemini')).toMatchObject({ puedeRelevar: false, noListo: 'Inicia sesión en Gemini' })
    expect(usos.find((u) => u.id === 'qwen')!.puedeRelevar).toBe(true)
  })
})

describe('quién te relevaría si se agota', () => {
  it('los que pueden relevar, en orden, sin el que elegiste', () => {
    const usos = usoPorMotor([motor('a'), motor('b'), motor('c', 'requiere-aprobacion'), motor('d')],
      [fila('a', 10, 9), fila('b', 10, 5), fila('c', 10, 10), fila('d', 10, 7)])
    expect(ordenRelevo(usos, 'a').map((u) => u.id)).toEqual(['d', 'b'])
    expect(ordenRelevo(usos).map((u) => u.id)).toEqual(['a', 'd', 'b'])
  })
})

describe('la frase de un motor', () => {
  it('con todo: lo que te quedaste, tokens, coste y errores', () => {
    const [u] = usoPorMotor([motor('qwen')], [fila('qwen', 20, 18, { tokens: 12_400, coste: 0.031, error: 2 })])
    expect(fraseUso(u)).toBe('te quedaste 18 de 20 · 12,4 k tokens · 0,031 $ · 2 errores')
  })
  it('sin veredictos lo dice, y no inventa ceros', () => {
    const [u] = usoPorMotor([motor('nuevo')], [])
    expect(fraseUso(u)).toBe('aún sin veredictos')
  })
  it('millones y un solo error en singular', () => {
    const [u] = usoPorMotor([motor('x')], [fila('x', 3, 2, { tokens: 2_350_000, error: 1 })])
    expect(fraseUso(u)).toBe('te quedaste 2 de 3 · 2,4 M tokens · 1 error')
  })
})

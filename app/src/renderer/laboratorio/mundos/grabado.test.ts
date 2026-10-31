import { describe, expect, it } from 'vitest'
import { escenaUltramar, puntoSemitono, trazos } from './grabado'

describe('Ultramar: el buril', () => {
  it('donde no hay sombra no hay tinta; donde todo es sombra, la línea casi llena su hueco', () => {
    const [blanco] = trazos(() => 0, 100, 10, 5)
    expect(blanco.puntos.every(([, , g]) => g === 0)).toBe(true)
    const [negro] = trazos(() => 1, 100, 10, 5)
    for (const [, , g] of negro.puntos) { expect(g).toBeGreaterThan(4.5); expect(g).toBeLessThan(5) }
  })
  it('una línea cada `paso` px, y el grosor sigue a la oscuridad', () => {
    const lineas = trazos((x) => x, 200, 100, 5)
    expect(lineas).toHaveLength(20)
    const g = lineas[3].puntos.map(([, , w]) => w)
    for (let i = 1; i < g.length; i++) expect(g[i]).toBeGreaterThanOrEqual(g[i - 1])
  })
  it('la escena de casa: la luna es lo más claro, el arco lo más oscuro y el mar más oscuro que el cielo', () => {
    const e = escenaUltramar(4)
    expect(e(0.66, 0.34)).toBeLessThan(0.1)                 // la luna
    expect(e(0.11, 0.6)).toBeGreaterThan(0.6)               // una columna
    expect(e(0.3, 0.9)).toBeGreaterThan(e(0.3, 0.5))        // el mar frente al cielo
    expect(escenaUltramar(4)(0.4, 0.6)).toBe(e(0.4, 0.6))   // determinista
  })
  it('el semitono crece con el tono y no se sale de su celda', () => {
    expect(puntoSemitono(0, 8)).toBe(0)
    expect(puntoSemitono(0.25, 8)).toBeLessThan(puntoSemitono(0.81, 8))
    expect(puntoSemitono(2, 8)).toBeLessThanOrEqual(8 * 0.55)
  })
})

import { describe, expect, it } from 'vitest'
import { aparatoDe, geometriaAparato } from './aparato-geometria'

const punto = (s: string) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number])
const dentro = ([x, y]: [number, number], [vx, vy, vw, vh]: number[]) => x >= vx && x <= vx + vw && y >= vy && y <= vy + vh

describe('Lámina en el Taller: el aparato de cada motor', () => {
  it('cada estado del Taller tiene su aparato: abierto solo mientras trabaja, y el piloto dice el estado', () => {
    expect(aparatoDe('trabajando')).toEqual({ abierto: true, piloto: 'vivo', late: true })
    expect(aparatoDe('preparando')).toEqual({ abierto: true, piloto: 'vivo', late: true })
    expect(aparatoDe('esperando')).toEqual({ abierto: false, piloto: 'atencion', late: true })
    expect(aparatoDe('error')).toEqual({ abierto: false, piloto: 'peligro', late: false })
    expect(aparatoDe('lista')).toEqual({ abierto: false, piloto: 'exito', late: false })
    expect(aparatoDe('parada')).toEqual({ abierto: false, piloto: 'apagado', late: false })
    expect(aparatoDe('lo-que-sea')).toEqual({ abierto: false, piloto: 'apagado', late: false })
  })
  it('todo el aparato cabe en su viewBox, también con la tapa levantada', () => {
    const g = geometriaAparato()
    const vb = g.viewBox.split(' ').map(Number)
    for (const cara of [g.frente, g.lado, g.tapaArriba, g.tapaFrente, g.tapaLado, g.pantalla]) for (const p of punto(cara)) {
      expect(dentro(p, vb)).toBe(true)
      expect(dentro([p[0], p[1] - g.subida], vb)).toBe(true)   // la tapa sube g.subida px al abrirse
    }
  })
  it('la pantalla y el piloto están en la cara de delante, y la tapa queda encima del cuerpo', () => {
    const g = geometriaAparato(), frente = punto(g.frente)
    const xs = frente.map((p) => p[0]), ys = frente.map((p) => p[1])
    for (const p of [...punto(g.pantalla), [g.piloto.x, g.piloto.y] as [number, number]]) {
      expect(p[0]).toBeGreaterThanOrEqual(Math.min(...xs)); expect(p[0]).toBeLessThanOrEqual(Math.max(...xs))
      expect(p[1]).toBeGreaterThanOrEqual(Math.min(...ys)); expect(p[1]).toBeLessThanOrEqual(Math.max(...ys))
    }
    // la tapa se apoya en el cuerpo: comparte con el frente exactamente una arista (dos vértices), la de arriba
    const comunes = punto(g.tapaFrente).filter((p) => frente.some((q) => q[0] === p[0] && q[1] === p[1]))
    expect(comunes).toHaveLength(2)
    expect(Math.max(...comunes.map((p) => p[1]))).toBeLessThan(Math.max(...ys))   // y esa arista no es la de abajo
  })
  it('es la misma geometría siempre (se puede memorizar una vez)', () => {
    expect(geometriaAparato()).toEqual(geometriaAparato())
  })
})

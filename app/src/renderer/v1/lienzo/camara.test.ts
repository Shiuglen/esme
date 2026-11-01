import { describe, expect, it } from 'vitest'
import { aMundo, aPantalla, CAMARA_INICIAL, cajaDe, encuadrar, visibles, ZOOM_MAX, ZOOM_MIN, zoomEn } from './camara'

describe('la cámara: un objeto abstracto (posición y zoom; la orientación vendrá con lo espacial)', () => {
  it('pantalla y mundo son inversas', () => {
    const c = { x: 100, y: -50, zoom: 2 }
    expect(aPantalla(c, { x: 150, y: 0 })).toEqual({ x: 100, y: 100 })
    expect(aMundo(c, { x: 100, y: 100 })).toEqual({ x: 150, y: 0 })
  })
  it('el zoom se hace alrededor del cursor: el punto bajo el ratón no se mueve', () => {
    const c = { x: 30, y: 40, zoom: 1.3 }, p = { x: 412, y: 233 }
    const antes = aMundo(c, p), d = zoomEn(c, p, 1.7)
    const despues = aMundo(d, p)
    expect(despues.x).toBeCloseTo(antes.x, 9)
    expect(despues.y).toBeCloseTo(antes.y, 9)
    expect(d.zoom).toBeCloseTo(1.3 * 1.7, 9)
  })
  it('el zoom tiene topes', () => {
    expect(zoomEn(CAMARA_INICIAL, { x: 0, y: 0 }, 1000).zoom).toBe(ZOOM_MAX)
    expect(zoomEn(CAMARA_INICIAL, { x: 0, y: 0 }, 0.00001).zoom).toBe(ZOOM_MIN)
  })
  it('encuadrar centra la caja con margen y no pasa de zoom 1 (una nota sola no se ve gigante)', () => {
    const c = encuadrar({ x: 0, y: 0, ancho: 1000, alto: 500 }, { ancho: 1200, alto: 800 }, 100)
    expect(c.zoom).toBe(1)
    expect(aPantalla(c, { x: 500, y: 250 })).toEqual({ x: 600, y: 400 })
    const lejos = encuadrar({ x: 0, y: 0, ancho: 4000, alto: 1000 }, { ancho: 1200, alto: 800 }, 100)
    expect(lejos.zoom).toBe(0.25)
    expect(encuadrar({ x: 0, y: 0, ancho: 100, alto: 100 }, { ancho: 1200, alto: 800 }).zoom).toBe(1)
    expect(encuadrar(null, { ancho: 1200, alto: 800 })).toEqual(CAMARA_INICIAL)
  })
  it('la caja de las piezas, y solo se pintan las que se ven (con un margen)', () => {
    const ps = [{ id: 'a', x: 0, y: 0, ancho: 100, alto: 100 }, { id: 'b', x: 5000, y: 5000, ancho: 10, alto: 10 }]
    expect(visibles([{ id: 'derecha', x: 3000, y: 0, ancho: 10, alto: 10 }], { x: 0, y: 0, zoom: 1 }, { ancho: 800, alto: 600 })).toEqual([])
    expect(cajaDe(ps)).toEqual({ x: 0, y: 0, ancho: 5010, alto: 5010 })
    expect(cajaDe([])).toBeNull()
    expect(visibles(ps, { x: 0, y: 0, zoom: 1 }, { ancho: 800, alto: 600 }).map((p) => p.id)).toEqual(['a'])
    expect(visibles(ps, { x: 4500, y: 4500, zoom: 1 }, { ancho: 800, alto: 600 }).map((p) => p.id)).toEqual(['b'])
  })
})

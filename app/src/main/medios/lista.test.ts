import { describe, expect, it } from 'vitest'
import { puntosDe } from './lista'

describe('la lista que sale de lo pedido', () => {
  it('saca el texto exacto, las cantidades y los colores', () => {
    const p = puntosDe('Un cartel con el texto «Feria del Libro 2026», tres gatos negros y un sol amarillo')
    expect(p.map((x) => x.clase)).toEqual(['texto', 'cantidad', 'color', 'color'])
    expect(p[0].punto).toMatch(/«Feria del Libro 2026»/)
    expect(p[1].punto).toMatch(/exactamente 3 gatos negros/)
    expect(p[3].punto).toMatch(/«un sol amarillo»/)
    expect(p.map((x) => x.id)).toEqual([1, 2, 3, 4])
  })
  it('las cifras de medidas o dentro del texto no son cantidades', () => {
    expect(puntosDe('una imagen de 1024 px con el lema "3 en raya"').map((x) => x.clase)).toEqual(['texto'])
    expect(puntosDe('5 manzanas en 1024x1024').map((x) => x.punto)).toEqual(['Hay exactamente 5 manzanas (ni más ni menos).'])
    expect(puntosDe('un perro, 1 pelota')).toEqual([])
  })
  it('entiende comillas inglesas y en inglés', () => {
    expect(puntosDe('a poster saying “OPEN” with two red birds').map((x) => x.clase)).toEqual(['texto', 'cantidad', 'color'])
  })
  it('sin nada mecánico, lista vacía (el juez añade el resto)', () => {
    expect(puntosDe('un paisaje tranquilo al atardecer')).toEqual([])
  })
})

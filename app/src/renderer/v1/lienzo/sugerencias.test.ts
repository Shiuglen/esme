import { describe, expect, it } from 'vitest'
import { LIENZO_VACIO, type Lienzo, type Pieza } from './modelo'
import { parecido, sugerencias } from './sugerencias'

const nota = (id: string, texto: string): Pieza => ({ id, tipo: 'nota', x: 0, y: 0, ancho: 200, alto: 100, texto })
const L = (piezas: Pieza[], extra: Partial<Lienzo> = {}): Lienzo => ({ ...LIENZO_VACIO, piezas, ...extra })

describe('Esme sugiere conexiones entre notas parecidas; la persona decide', () => {
  it('el parecido mira las palabras con sustancia: sin acentos, sin mayúsculas y sin palabras vacías', () => {
    expect(parecido('Cláusula suelo del préstamo', 'la clausula SUELO de un prestamo')).toBe(1)
    expect(parecido('el de la que', 'el de la que')).toBe(0)
    expect(parecido('jurisprudencia cláusulas', 'receta de tortilla')).toBe(0)
  })
  it('propone los pares más parecidos, con su motivo, y nunca los que ya están unidos o se rechazaron', () => {
    const l = L([nota('a', 'Demanda por cláusula suelo de Ortega'), nota('b', 'Jurisprudencia cláusula suelo 2024'),
      nota('c', 'Receta de tortilla de patatas'), nota('d', 'Ortega: plazos de la demanda')])
    const s = sugerencias(l)
    expect(s.map((x) => [x.desde, x.hasta])).toEqual([['a', 'd'], ['a', 'b']])
    expect(s[0].motivo).toBe('Las dos hablan de «demanda» y «ortega»')
    expect(s[1].motivo).toBe('Las dos hablan de «cláusula» y «suelo»')
    expect(sugerencias({ ...l, conexiones: [{ id: 'k', desde: 'b', hasta: 'a', tipo: 'enlace' }] }).map((x) => x.hasta)).toEqual(['d'])
    expect(sugerencias({ ...l, rechazadas: ['a|d'] }).map((x) => x.hasta)).toEqual(['b'])
  })
  it('solo entre notas y documentos con texto, y como mucho las que se pidan', () => {
    const l = L([nota('a', 'plazo recurso apelación'), nota('b', 'plazo recurso apelación civil'), nota('c', 'plazo recurso casación'),
      { id: 'g', tipo: 'grupo', x: 0, y: 0, ancho: 10, alto: 10, titulo: 'plazo recurso apelación' }])
    expect(sugerencias(l, { tope: 1 })).toHaveLength(1)
    expect(sugerencias(l).every((x) => x.desde !== 'g' && x.hasta !== 'g')).toBe(true)
  })
})

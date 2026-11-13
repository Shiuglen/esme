import { describe, expect, it } from 'vitest'
import { dominioDe, elegirFuentes, esPrimaria } from './fuentes'

const r = (url: string) => ({ titulo: url, url, resumen: '' })

describe('las fuentes', () => {
  it('el dominio, sin www ni m', () => {
    expect(dominioDe('https://www.ejemplo.org/a')).toBe('ejemplo.org')
    expect(dominioDe('https://m.es.wikipedia.org/wiki/X')).toBe('es.wikipedia.org')
    expect(dominioDe('no es url')).toBe('')
  })
  it('primarias: el organismo, la norma, el artículo; no el blog que lo cuenta', () => {
    expect(esPrimaria('https://www.boe.es/buscar/act.php?id=1')).toBe(true)
    expect(esPrimaria('https://arxiv.org/abs/2401.00001')).toBe(true)
    expect(esPrimaria('https://modelcontextprotocol.io/specification/2025')).toBe(true)
    expect(esPrimaria('https://blog.cualquiera.com/opinion-sobre-mcp')).toBe(false)
  })
  it('variedad de sitios antes que la segunda página del mismo, y las primarias delante', () => {
    const rs = [r('https://blog.a.com/1'), r('https://blog.a.com/2'), r('https://b.com/x'), r('https://www.c.gov/dato')]
    expect(elegirFuentes(rs, { cuantas: 3, leidas: [], dominios: [] }).map((x) => x.url))
      .toEqual(['https://www.c.gov/dato', 'https://blog.a.com/1', 'https://b.com/x'])
  })
  it('no repite lo leído ni sitios ya usados mientras haya otros; si faltan, repite sitio', () => {
    const rs = [r('https://a.com/1'), r('https://a.com/2#arriba'), r('https://b.com/1'), r('ftp://c.com/x')]
    expect(elegirFuentes(rs, { cuantas: 2, leidas: ['https://a.com/1/'], dominios: ['a.com'] }).map((x) => x.url))
      .toEqual(['https://b.com/1', 'https://a.com/2#arriba'])
    expect(elegirFuentes(rs, { cuantas: 0, leidas: [], dominios: [] })).toEqual([])
  })
})

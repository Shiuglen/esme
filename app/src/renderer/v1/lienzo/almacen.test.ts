import { describe, expect, it } from 'vitest'
import { abrirLienzo, claveDe, claveRechazadas, lienzoGuardado, textoDeLienzo, textoDeRechazadas } from './almacen'
import { LIENZO_VACIO, type Lienzo } from './modelo'

const L: Lienzo = { ...LIENZO_VACIO, piezas: [{ id: 'a', tipo: 'nota', x: 0, y: 0, ancho: 200, alto: 100, texto: 'hola' }] }

describe('el lienzo de cada oficio se guarda en local, en JSON Canvas', () => {
  it('cada plantilla tiene su lienzo', () => {
    expect(claveDe('esme.casa.lienzo')).toBe('esme:lienzo:esme.casa.lienzo')
    expect(claveDe('esme.casa.despacho')).not.toBe(claveDe('esme.casa.lienzo'))
  })
  it('lo guardado vuelve tal cual', () => {
    const t = textoDeLienzo(L)
    expect(JSON.parse(t)).toHaveProperty('nodes')
    expect(lienzoGuardado(t)).toEqual(L)
  })
  it('las sugerencias rechazadas se guardan aparte (no viajan en el fichero) y vuelven', () => {
    const conNo = { ...L, rechazadas: ['a|b'] }
    expect(JSON.parse(textoDeLienzo(conNo))).not.toHaveProperty('esme')
    expect(claveRechazadas('esme.casa.lienzo')).toBe('esme:lienzo:esme.casa.lienzo:rechazadas')
    expect(lienzoGuardado(textoDeLienzo(conNo), textoDeRechazadas(conNo))).toEqual(conNo)
    expect(lienzoGuardado(textoDeLienzo(L), '{roto')).toEqual(L)
  })
  it('abrir dice si lo guardado estaba roto (y entonces abre en blanco); nada guardado no es estar roto', () => {
    expect(abrirLienzo(textoDeLienzo(L), null)).toEqual({ lienzo: L, roto: false })
    expect(abrirLienzo(null, null)).toEqual({ lienzo: LIENZO_VACIO, roto: false })
    for (const t of ['{roto', '[1,2]', 'null', '"texto"']) expect(abrirLienzo(t, '["a|b"]'), t).toEqual({ lienzo: { ...LIENZO_VACIO, rechazadas: ['a|b'] }, roto: true })
  })
  it('sin nada guardado, o con algo roto, se empieza en blanco (nunca rompe)', () => {
    expect(lienzoGuardado(null)).toEqual(LIENZO_VACIO)
    expect(lienzoGuardado('{ esto no es json')).toEqual(LIENZO_VACIO)
    expect(lienzoGuardado('[1,2]')).toEqual(LIENZO_VACIO)
  })
})

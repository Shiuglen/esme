import { describe, expect, it } from 'vitest'
import { MAX_ETIQUETAS, normalizarEtiquetas } from './etiquetas'

describe('las etiquetas de una tarea: kebab-case, sin repetir y pocas', () => {
  it('lo que escribe una persona se vuelve kebab-case: sin mayúsculas, sin acentos y con guiones', () => {
    expect(normalizarEtiquetas(['Expediente Ruiz', 'Jurisprudéncia', '  plazos  ', 'CVSS_4.0'])).toEqual(['expediente-ruiz', 'jurisprudencia', 'plazos', 'cvss-4-0'])
  })
  it('sin repetir (también si solo cambian las mayúsculas), y lo vacío o lo que no es texto fuera', () => {
    expect(normalizarEtiquetas(['escrito', 'Escrito', '', '---', 3, null, 'ñandú'])).toEqual(['escrito', 'nandu'])
  })
  it(`como mucho ${MAX_ETIQUETAS}, y cada una de 32 caracteres como mucho (sin acabar en guion)`, () => {
    expect(normalizarEtiquetas(Array.from({ length: 12 }, (_, i) => `e${i}`))).toHaveLength(MAX_ETIQUETAS)
    const larga = normalizarEtiquetas(['a'.repeat(31) + ' bc'])[0]
    expect(larga.length).toBeLessThanOrEqual(32)
    expect(larga.endsWith('-')).toBe(false)
  })
  it('lo que no es una lista no es ninguna etiqueta', () => {
    expect(normalizarEtiquetas('escrito')).toEqual([])
    expect(normalizarEtiquetas(undefined)).toEqual([])
  })
})

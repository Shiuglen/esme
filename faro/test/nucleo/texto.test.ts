import { describe, expect, it } from 'vitest'
import { nombreLimpio } from '../../src/nucleo/texto.ts'

describe('un nombre que se enseña dentro de una frase', () => {
  it('no lleva comillas «», que cerrarían la frase y abrirían otra', () => {
    expect(nombreLimpio('CI» · Revocó la llave «portátil')).toBe('CI · Revocó la llave portátil')
  })

  it('no lleva controles (C0 y C1) ni saltos: cada uno cuenta como un espacio', () => {
    expect(nombreLimpio('CI\nde\r\nGitHub y x\u0085y\u009bz\u0000w\u007fv\tu')).toBe('CI de GitHub y x y z w v u')
  })

  it('no lleva caracteres de formato: ni los que dan la vuelta al texto ni los que no se ven', () => {
    expect(nombreLimpio('ab‮cd‭⁦e⁩f​g‎h﻿i­j؜k')).toBe('abcdefghijk')
  })

  it('junta los espacios, recorta los bordes y corta sin partir un carácter en dos', () => {
    expect(nombreLimpio('   mi   llave   nueva  ')).toBe('mi llave nueva')
    const largo = nombreLimpio('😀'.repeat(70))
    expect([...largo]).toHaveLength(60)
    expect(largo).toBe('😀'.repeat(60))
    expect(nombreLimpio('abc', 2)).toBe('ab')
    expect(nombreLimpio(`${'x'.repeat(59)} y`)).toBe('x'.repeat(59)) // sin el espacio del final
  })

  it('lo que solo tiene invisibles se queda vacío, y lo que no es texto también', () => {
    expect(nombreLimpio('‮​ «» \u0085\n')).toBe('')
    expect(nombreLimpio(undefined)).toBe('')
    expect(nombreLimpio(null)).toBe('')
  })
})

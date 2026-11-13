import { describe, expect, it } from 'vitest'
import { MARCA_SIN_FUENTE, TITULO_FUENTES, TITULO_METODO, armarInforme, comprobarInforme, cuerpoMecanico, frasesDe, seccionFuentes } from './informe'
import { cifrasVacias } from './cifras'
import type { AfirmacionComprobada, FuenteLeida } from './tipos'

const af = (n: number, o: Partial<AfirmacionComprobada> = {}): AfirmacionComprobada => ({
  n, afirmacion: `La afirmación número ${n} es cierta`, cita: `la cita literal número ${n} de la fuente`, url: `https://ej${n}.org/p`,
  modo: 'literal', trozos: 1, contexto: '', subpregunta: '¿Qué pasó?', ...o,
})

describe('frasesDe', () => {
  it('parte por el final de frase y deja las citas con su frase', () => {
    expect(frasesDe('El protocolo salió en 2024 [1]. Lo mantiene un grupo abierto [2]. Nadie lo discute.'))
      .toEqual(['El protocolo salió en 2024 [1].', 'Lo mantiene un grupo abierto [2].', 'Nadie lo discute.'])
  })
  it('una abreviatura no parte la frase', () => {
    expect(frasesDe('Se usa en EE. UU. y en otros sitios desde hace años [1].')).toHaveLength(1)
    expect(frasesDe('Hay casos, p. ej. los de la norma vieja, que fallan [2].')).toHaveLength(1)
  })
})

describe('comprobarInforme: la comprobación mecánica del final', () => {
  it('cada [n] que apunta a una afirmación comprobada cuenta; ninguna frase sin cita', () => {
    const r = comprobarInforme('# Título\n\nEl protocolo salió en 2024 [1]. Lo mantiene un grupo abierto [2, 3].', [1, 2, 3])
    expect(r).toMatchObject({ citas: 3, usadas: [1, 2, 3], rotas: [], frases: 2, sinFuente: 0 })
    expect(r.marcado).not.toContain(MARCA_SIN_FUENTE)
  })
  it('la [n] que no existe se quita y se cuenta; si la frase se queda sin ninguna, va «sin fuente»', () => {
    const r = comprobarInforme('El protocolo salió en 2024 [7]. Lo mantiene un grupo abierto [1, 9].', [1])
    expect(r.rotas).toEqual([7, 9])
    expect(r.citas).toBe(1)
    expect(r.sinFuente).toBe(1)
    expect(r.marcado).toBe(`El protocolo salió en 2024. ${MARCA_SIN_FUENTE} Lo mantiene un grupo abierto [1].`)
  })
  it('la frase sin ninguna cita se marca, también en listas y citas en bloque', () => {
    const r = comprobarInforme('- Una frase que no cita nada en absoluto.\n> Otra frase sin cita alguna aquí.\n- Esta sí la lleva [1].', [1])
    expect(r.sinFuente).toBe(2)
    expect(r.marcado.split('\n')[0]).toBe(`- Una frase que no cita nada en absoluto. ${MARCA_SIN_FUENTE}`)
    expect(r.marcado.split('\n')[1].startsWith('> ')).toBe(true)
  })
  it('no mira títulos, código ni el pie que escribe Esme', () => {
    const md = ['## Lo que dicen las fuentes', '```', 'código sin cita ninguna aquí.', '```', 'Una frase con su cita [1].', TITULO_METODO, '- Se leyeron 3 fuentes sin cita alguna.', TITULO_FUENTES, '- [1] «x» [9].'].join('\n')
    const r = comprobarInforme(md, [1])
    expect(r).toMatchObject({ frases: 1, sinFuente: 0, rotas: [] })
  })
  it('un enlace Markdown [texto](url) no es una cita', () => {
    expect(comprobarInforme('Mira [3](https://x.org) para más detalle de todo esto [1].', [1]).rotas).toEqual([])
  })
  it('pasar dos veces da lo mismo (el recomprobar vuelve a pasar el guardado)', () => {
    const una = comprobarInforme('El protocolo salió en 2024. Lo mantiene un grupo abierto [1].', [1])
    const dos = comprobarInforme(una.marcado, [1])
    expect(dos.marcado).toBe(una.marcado)
    expect(dos.sinFuente).toBe(1)
  })
})

describe('el informe armado', () => {
  const fuentes: FuenteLeida[] = [{ url: 'https://ej1.org/p', titulo: 'Ej [uno]', dominio: 'ej1.org', leida: Date.UTC(2026, 10, 13), sha256: 'a', caracteres: 10, primaria: true, subpregunta: 'q' }]
  it('el cuerpo mecánico pasa su propia comprobación sin nada «sin fuente»', () => {
    const as = [af(1, { afirmacion: 'El valor es 3. Según EE. UU. sube [2]' }), af(2, { subpregunta: '¿Y después?' })]
    const r = comprobarInforme(cuerpoMecanico(as), [1, 2])
    expect(r).toMatchObject({ sinFuente: 0, rotas: [], usadas: [1, 2] })
  })
  it('la lista de fuentes la escribe Esme: cada [n] con su cita literal, su enlace y su fecha', () => {
    const s = seccionFuentes([af(1)], fuentes)
    expect(s).toContain('[1] «la cita literal número 1 de la fuente»: [Ej uno](https://ej1.org/p), leída el 2026-11-13.')
  })
  it('el informe entero: el título es la pregunta y el pie no cuenta como texto sin fuente', () => {
    const md = armarInforme({ pregunta: '¿Qué pasó?', cuerpo: '# Otro título\n\nPasó algo concreto [1].', contradicciones: [{ a: 1, b: 2, porque: 'una dice 3. La otra 4' }], comprobadas: [af(1), af(2)], fuentes, cifras: cifrasVacias({ fuentes: 1, dominios: 1, afirmaciones: 2, comprobadas: 2 }) })
    expect(md.startsWith('# ¿Qué pasó?\n')).toBe(true)
    expect(md).not.toContain('Otro título')
    const r = comprobarInforme(md, [1, 2])
    expect(r).toMatchObject({ sinFuente: 0, rotas: [] })
    expect(md).toContain('No prueba que la fuente tenga razón')
  })
})

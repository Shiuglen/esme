import { describe, expect, it } from 'vitest'
import { huecosDe, rellenar } from './huecos'
import { PLANTILLAS_CASA } from './plantillas-casa'

describe('los huecos de una plantilla: lo que se rellena antes de lanzar', () => {
  it('cada [hueco] una vez, en orden de aparición, con cuántas veces sale', () => {
    expect(huecosDe('Mueve de [origen] a [destino] y vuelve a [origen].')).toEqual([{ etiqueta: 'origen', veces: 2 }, { etiqueta: 'destino', veces: 1 }])
    expect(huecosDe('Analiza: [ruta al CSV/JSON o describe la tabla]')).toEqual([{ etiqueta: 'ruta al CSV/JSON o describe la tabla', veces: 1 }])
  })
  it('no confunde con huecos lo que solo lleva corchetes', () => {
    const texto = [
      'Mira [la guía](https://ejemplo.dev).',   // un enlace
      '- [ ] pendiente · - [x] hecho',           // casillas
      'Vacío [] y cita [12].',                   // vacío y número
      'Filtra con [^a-z0-9] o [A-Za-z_].',       // clases de una expresión regular
      'Lee datos[indice] y f()[clave].',         // índices de código
      `Y uno enorme [${'palabra '.repeat(20)}].`, // demasiado largo para ser un hueco
    ].join('\n')
    expect(huecosDe(texto)).toEqual([])
  })
  it('rellenar pone el valor en todos sus sitios y deja el hueco si el valor está vacío', () => {
    expect(rellenar('De [origen] a [destino]; otra vez [origen].', { origen: 'ventas.csv', destino: '   ' }))
      .toBe('De ventas.csv a [destino]; otra vez ventas.csv.')
  })
  it('un valor con $ o con corchetes entra tal cual, y lo que no es hueco no se toca', () => {
    expect(rellenar('Usa [patrón] en datos[patrón]', { 'patrón': '$1 [a-z]+' })).toBe('Usa $1 [a-z]+ en datos[patrón]')
  })
  it('las plantillas de casa traen sus huecos, y bien formados', () => {
    const con = PLANTILLAS_CASA.filter((p) => huecosDe(p.encargo).length)
    expect(con.length).toBeGreaterThanOrEqual(10)
    const de = (id: string) => huecosDe(PLANTILLAS_CASA.find((p) => p.id === id)!.encargo).map((h) => h.etiqueta)
    expect(de('app-desde-cero')).toEqual(['describe la idea'])
    expect(de('etl')).toEqual(['origen', 'destino'])
    expect(de('analisis-datos')).toEqual(['ruta al CSV/JSON o describe la tabla', 'las tuyas'])
  })
})

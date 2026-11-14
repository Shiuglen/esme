import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { almacenEnFichero } from './almacen'
import { anotarLlamada, medidaVacia } from './ficha'

describe('las medidas en disco', () => {
  it('junta las escrituras, las vuelca al cerrar y lo roto se descarta al leer', () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'esme-mcp-')), 'mcp-medidas.json')
    const a = almacenEnFichero(ruta, 60_000)
    a.guardar('figma', anotarLlamada(medidaVacia(), { ms: 12, ok: true, ahora: 1 }))
    a.guardar('notion', medidaVacia())
    expect(() => readFileSync(ruta)).toThrow()          // aún no: se junta lo de un rato en una escritura
    a.volcar()
    const j = JSON.parse(readFileSync(ruta, 'utf8'))
    expect(Object.keys(j)).toEqual(['figma', 'notion'])
    writeFileSync(ruta, JSON.stringify({ ...j, rota: { v: 9 } }))
    const b = almacenEnFichero(ruta)
    expect(b.leer('figma')?.llamadas.veces).toBe(1)
    expect(b.leer('rota')).toBeUndefined()
    b.borrar('figma'); b.volcar()
    expect(Object.keys(JSON.parse(readFileSync(ruta, 'utf8')))).toEqual(['notion'])
  })
  it('si no puede escribir, calla', () => {
    const a = almacenEnFichero('/dev/null/no-se-puede/mcp.json', 1)   // bajo /proc, mkdirSync recursivo de Node gira sin fin
    a.guardar('x', medidaVacia())
    expect(() => a.volcar()).not.toThrow()
  })
})

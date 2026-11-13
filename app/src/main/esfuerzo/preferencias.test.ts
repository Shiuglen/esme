import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { aplicarCambio, cambioValido, eleccionPara, guardarPreferencias, leerPreferencias, MAX_CARPETAS, preferenciasValidas, VACIAS, type Preferencias } from './preferencias'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('el esfuerzo total: lo que eliges, recordado', () => {
  it('gana lo más concreto: esta tarea, su carpeta, su tipo, lo de siempre y, sin nada, Auto', () => {
    const p: Preferencias = { v: 1, siempre: 'rapido', porTipo: { arreglar: 'a-fondo' }, porCarpeta: { '/obra': 'maximo' }, ajustes: {} }
    expect(eleccionPara(p, { pedida: 'normal', carpeta: '/obra', tipo: 'arreglar' })).toEqual({ eleccion: 'normal', de: 'pedida' })
    expect(eleccionPara(p, { carpeta: '/obra', tipo: 'arreglar' })).toEqual({ eleccion: 'maximo', de: 'carpeta' })
    expect(eleccionPara(p, { carpeta: '/otra', tipo: 'arreglar' })).toEqual({ eleccion: 'a-fondo', de: 'tipo' })
    expect(eleccionPara(p, { carpeta: null, tipo: 'escribir' })).toEqual({ eleccion: 'rapido', de: 'siempre' })
    expect(eleccionPara(VACIAS, { carpeta: null, tipo: 'escribir' })).toEqual({ eleccion: 'auto', de: 'auto' })
    // pedir Auto a mano también es pedir
    expect(eleccionPara(p, { pedida: 'auto', carpeta: '/obra', tipo: 'arreglar' })).toEqual({ eleccion: 'auto', de: 'pedida' })
  })

  it('lo leído del disco se valida pieza a pieza', () => {
    expect(preferenciasValidas({ siempre: 'turbo', porTipo: { arreglar: 'normal', bailar: 'maximo', escribir: 7 },
      porCarpeta: { '/a': 'rapido', '': 'normal', '/b': 'nada' }, ajustes: { maximo: { futuros: 2, memoria: 'mucha' }, normal: { x: 1 }, turbo: { futuros: 1 } } }))
      .toEqual({ v: 1, porTipo: { arreglar: 'normal' }, porCarpeta: { '/a': 'rapido' }, ajustes: { maximo: { futuros: 2 } } })
    expect(preferenciasValidas(null)).toEqual(VACIAS)
  })

  it('un cambio pone o quita, y las carpetas no crecen sin fin', () => {
    let p = aplicarCambio(VACIAS, cambioValido({ siempre: 'maximo' })!)
    expect(p.siempre).toBe('maximo')
    p = aplicarCambio(p, cambioValido({ siempre: null })!)
    expect(p.siempre).toBeUndefined()
    p = aplicarCambio(p, cambioValido({ tipo: 'revisar', eleccion: 'a-fondo' })!)
    expect(p.porTipo).toEqual({ revisar: 'a-fondo' })
    p = aplicarCambio(p, cambioValido({ nivel: 'maximo', ajustes: { futuros: 2, nada: 1 } })!)
    expect(p.ajustes).toEqual({ maximo: { futuros: 2 } })
    p = aplicarCambio(p, cambioValido({ nivel: 'maximo', ajustes: null })!)
    expect(p.ajustes).toEqual({})
    for (let i = 0; i <= MAX_CARPETAS; i++) p = aplicarCambio(p, { carpeta: `/c${i}`, eleccion: 'rapido' })
    expect(Object.keys(p.porCarpeta)).toHaveLength(MAX_CARPETAS)
    expect(p.porCarpeta['/c0']).toBeUndefined()   // la más vieja se olvida
    expect(p.porCarpeta[`/c${MAX_CARPETAS}`]).toBe('rapido')
    expect(VACIAS).toEqual({ v: 1, porTipo: {}, porCarpeta: {}, ajustes: {} })   // nunca se toca la de partida
    for (const malo of [{}, { tipo: 'bailar', eleccion: 'normal' }, { carpeta: '', eleccion: 'normal' }, { siempre: 'turbo' }, { nivel: 'turbo', ajustes: {} }, 'x'])
      expect(cambioValido(malo)).toBeNull()
  })

  it('se guarda y se lee; un fichero roto o que no existe da las de partida', () => {
    const d = mkdtempSync(join(tmpdir(), 'esfuerzo-')); dirs.push(d)
    const f = join(d, 'sub', 'esfuerzo.json')
    expect(leerPreferencias(f)).toEqual(VACIAS)
    const p = aplicarCambio(VACIAS, { carpeta: '/obra', eleccion: 'a-fondo' })
    guardarPreferencias(f, p)
    expect(leerPreferencias(f)).toEqual(p)
    expect(JSON.parse(readFileSync(f, 'utf8')).porCarpeta).toEqual({ '/obra': 'a-fondo' })
    writeFileSync(f, '{roto')
    expect(leerPreferencias(f)).toEqual(VACIAS)
  })
})

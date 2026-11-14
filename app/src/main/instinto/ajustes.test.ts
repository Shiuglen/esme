import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ajustesLimpios, guardarAjustes, leerAjustes, MAX_SERVIDORES, salDe } from './ajustes'

const dirs: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'instinto-ajustes-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('los ajustes del instinto', () => {
  it('solo deja servidores de tu ordenador, sin repetir y con tope', () => {
    expect(ajustesLimpios({ servidores: [
      { url: 'http://127.0.0.1:11435/', modelo: 'winnow:e4b' }, { url: 'http://127.0.0.1:11435', modelo: 'winnow:e4b' },
      { url: 'https://api.typesafe.ai', modelo: 'jev-latest' }, { url: 'http://localhost:11434', modelo: 'con espacio' },
      { url: 'http://localhost:11434', modelo: 'nimble' }, 'suelto', null,
    ], otra: 'cosa' })).toEqual({ servidores: [{ url: 'http://127.0.0.1:11435', modelo: 'winnow:e4b' }, { url: 'http://localhost:11434', modelo: 'nimble' }] })
    expect(ajustesLimpios(null)).toEqual({ servidores: [] })
    expect(ajustesLimpios({ servidores: 'no' })).toEqual({ servidores: [] })
    expect(ajustesLimpios({ servidores: Array.from({ length: 9 }, (_, i) => ({ url: 'http://127.0.0.1:11435', modelo: `m${i}` })) }).servidores).toHaveLength(MAX_SERVIDORES)
  })

  it('se guardan limpios y se leen; sin fichero o con uno roto, vacíos', () => {
    const dir = carpeta()
    expect(leerAjustes(dir)).toEqual({ servidores: [] })
    expect(guardarAjustes(join(dir, 'instinto'), { servidores: [{ url: 'http://localhost:11435', modelo: 'laya' }, { url: 'http://fuera.example', modelo: 'x' }] })).toEqual({ servidores: [{ url: 'http://localhost:11435', modelo: 'laya' }] })
    expect(leerAjustes(join(dir, 'instinto'))).toEqual({ servidores: [{ url: 'http://localhost:11435', modelo: 'laya' }] })
    writeFileSync(join(dir, 'ajustes.json'), '{ roto')
    expect(leerAjustes(dir)).toEqual({ servidores: [] })
  })
})

describe('la sal', () => {
  it('se crea una vez, solo para ti, y luego es siempre la misma', () => {
    const dir = join(carpeta(), 'instinto')
    const sal = salDe(dir)
    expect(sal).toHaveLength(32)
    expect(salDe(dir).equals(sal)).toBe(true)
    expect(readFileSync(join(dir, 'sal')).equals(sal)).toBe(true)
    if (process.platform !== 'win32') expect(statSync(join(dir, 'sal')).mode & 0o777).toBe(0o600)
    expect(salDe(join(carpeta(), 'otra')).equals(sal)).toBe(false)
  })

  it('una sal rota se rehace, y sin disco hay una de usar y tirar', () => {
    const dir = carpeta()
    writeFileSync(join(dir, 'sal'), 'corta')
    const sal = salDe(dir)
    expect(sal).toHaveLength(32)
    expect(salDe(dir).equals(sal)).toBe(true)
    writeFileSync(join(dir, 'ocupado'), '')
    expect(salDe(join(dir, 'ocupado', 'dentro'))).toHaveLength(32)
  })
})

// El llavero del disco (keys.json) con un safeStorage falso: lo que importa aquí es qué pasa con el fichero, no el cifrado.
// Un keys.json roto (por ejemplo, truncado por un corte a mitad de escribirlo) no puede tumbar a quien solo lee ni a quien
// quita una clave; y quien escribe no lo pisa, porque lo que hay dentro quizá se pueda recuperar a mano.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ datos: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => h.datos },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (s: string) => Buffer.from('v11' + s),
    decryptString: (b: Buffer) => b.toString().slice(3),
  },
}))

import { keys } from './keys'

h.datos = mkdtempSync(join(tmpdir(), 'esme-keys-'))
afterAll(() => rmSync(h.datos, { recursive: true, force: true }))
const fichero = () => join(h.datos, 'keys.json')
const ROTO = '{"openrouter": "djExc2stb3Ry'
beforeEach(() => { rmSync(fichero(), { force: true }) })

describe('keys.json', () => {
  it('guarda, lee y quita como siempre', () => {
    keys.set('openrouter', 'sk-1')
    keys.set('cuenta', 'sesion')
    expect(keys.has('openrouter')).toBe(true)
    expect(keys.get('openrouter')).toBe('sk-1')
    keys.remove('cuenta')
    expect(keys.has('cuenta')).toBe(false)
    expect(keys.get('openrouter')).toBe('sk-1')
  })
  it('roto, quien lee ve un llavero vacío y no lanza', () => {
    writeFileSync(fichero(), ROTO)
    expect(keys.has('openrouter')).toBe(false)
    expect(keys.get('openrouter')).toBeUndefined()
    expect(keys.get('cuenta')).toBeUndefined()
  })
  it('roto, quitar una clave no lanza y no toca el fichero', () => {
    writeFileSync(fichero(), ROTO)
    expect(() => keys.remove('cuenta')).not.toThrow()
    expect(readFileSync(fichero(), 'utf8')).toBe(ROTO)
  })
  it('roto, guardar no lo pisa: avisa de qué pasa y de qué hacer', () => {
    writeFileSync(fichero(), ROTO)
    expect(() => keys.set('cuenta', 'x')).toThrow(/keys\.json/)
    expect(readFileSync(fichero(), 'utf8')).toBe(ROTO)
  })
  it('lo que no es un objeto de claves cuenta como roto', () => {
    writeFileSync(fichero(), '[1, 2]')
    expect(keys.has('openrouter')).toBe(false)
    expect(() => keys.remove('openrouter')).not.toThrow()
    expect(readFileSync(fichero(), 'utf8')).toBe('[1, 2]')
  })
})

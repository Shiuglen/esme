import { describe, expect, it, vi } from 'vitest'
import { crearTokenMente } from './token-mente'

const llavero = (inicial?: string) => {
  const datos = new Map<string, string>(inicial ? [['mente', inicial]] : [])
  return { datos, get: vi.fn((id: 'mente') => datos.get(id)), set: vi.fn((id: 'mente', v: string) => { datos.set(id, v) }), has: vi.fn((id: 'mente') => datos.has(id)) }
}

describe('el token de la mente', () => {
  it('usa el que ya estaba guardado', () => {
    const l = llavero('guardado')
    expect(crearTokenMente(l)()).toBe('guardado')
  })

  it('si no hay, crea uno de 64 hex y lo guarda', () => {
    const l = llavero()
    const t = crearTokenMente(l)()
    expect(t).toMatch(/^[0-9a-f]{64}$/)
    expect(l.datos.get('mente')).toBe(t)
  })

  it('es el mismo en toda la sesión y no vuelve a leer el llavero', () => {
    const l = llavero()
    const token = crearTokenMente(l)
    expect(token()).toBe(token())
    expect(l.get).toHaveBeenCalledTimes(1)
  })

  it('si el llavero no puede guardar, no lanza: el arranque sigue con el token en memoria', () => {
    const l = llavero()
    l.set.mockImplementation(() => { throw new Error('Encryption is not available.') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const token = crearTokenMente(l)
    expect(() => token()).not.toThrow()
    expect(token()).toMatch(/^[0-9a-f]{64}$/)
  })

  it('si el llavero no puede leer, tampoco lanza', () => {
    const l = llavero()
    l.get.mockImplementation(() => { throw new Error('no se puede descifrar') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(crearTokenMente(l)()).toMatch(/^[0-9a-f]{64}$/)
  })

  // 12-nov, en el PC de operador: Esme arrancó una vez sin acceso al llavero (sin D-Bus) y, como no podía leer el token
  // guardado, lo cambió por otro. Las IAs que tuvieran la mente conectada se habrían quedado con la llave vieja.
  it('un token guardado que ahora no se puede leer no se pisa: vale uno solo para esta sesión', () => {
    const l = llavero('cifrado con el llavero de tu escritorio')
    l.get.mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = crearTokenMente(l)()
    expect(t).toMatch(/^[0-9a-f]{64}$/)
    expect(l.set).not.toHaveBeenCalled()
    expect(l.datos.get('mente')).toBe('cifrado con el llavero de tu escritorio')
  })

  it('tampoco se pisa si leerlo lanza', () => {
    const l = llavero('cifrado con el llavero de tu escritorio')
    l.get.mockImplementation(() => { throw new Error('no se puede descifrar') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    crearTokenMente(l)()
    expect(l.set).not.toHaveBeenCalled()
  })
})

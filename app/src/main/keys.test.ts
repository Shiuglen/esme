// El llavero tiene que funcionar también en un Linux sin llavero del sistema (sin gnome-keyring ni kwallet: i3, sway,
// un servidor, una sesión sin D-Bus). Ahí Electron elige `basic_text` y, si nadie lo pide, no cifra nada: encryptString
// lanza «Encryption is not available». El 7-nov eso tumbaba el arranque entero (el cerebro no llegaba a encenderse).
import { mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const estado = { dir: '', backend: 'basic_text', disponible: false, textoPlano: false, descifraMal: false, cifrados: 0 }
vi.mock('electron', () => ({
  app: { getPath: () => estado.dir },
  safeStorage: {
    getSelectedStorageBackend: () => estado.backend,
    isEncryptionAvailable: () => estado.disponible || estado.textoPlano,
    setUsePlainTextEncryption: (v: boolean) => { estado.textoPlano = v },
    encryptString: (s: string) => {
      if (!(estado.disponible || estado.textoPlano)) throw new Error('Error while encrypting the text provided to safeStorage.encryptString. Encryption is not available.')
      // como Chromium en Linux: «v11» con un llavero de verdad, «v10» en el modo de texto plano
      estado.cifrados++
      return Buffer.from(`${estado.disponible ? 'v11' : 'v10'}${s}`)
    },
    decryptString: (b: Buffer) => {
      if (estado.descifraMal || !(estado.disponible || estado.textoPlano)) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.')
      return b.toString().replace(/^v1[01]/, '')
    },
  },
}))

const { keys } = await import('./keys')

beforeEach(() => {
  Object.assign(estado, { dir: mkdtempSync(join(tmpdir(), 'llavero-')), backend: 'basic_text', disponible: false, textoPlano: false, descifraMal: false, cifrados: 0 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('el llavero en un Linux sin llavero del sistema', () => {
  it('guarda y lee una clave en vez de lanzar', () => {
    expect(() => keys.set('mente', 'abc')).not.toThrow()
    expect(keys.get('mente')).toBe('abc')
  })

  it('lo guardado en una sesión se lee en la siguiente (al arrancar se lee antes de escribir nada)', () => {
    keys.set('mente', 'abc')
    estado.textoPlano = false // la app se reinicia: el modo de texto plano vive en memoria
    expect(keys.get('mente')).toBe('abc')
  })

  it('no presume de cifrado: secure() sigue diciendo que no es real', () => {
    keys.set('mente', 'abc')
    expect(keys.secure()).toBe(false)
  })

  it('con un llavero de verdad no toca el modo texto plano', () => {
    estado.backend = 'gnome_libsecret'; estado.disponible = true
    keys.set('mente', 'abc')
    expect(estado.textoPlano).toBe(false)
    expect(keys.secure()).toBe(true)
  })
})

describe('un keys.json que no se puede leer no tumba a nadie', () => {
  it('un fichero estropeado se aparta (no se borra) y se sigue con el llavero vacío', () => {
    writeFileSync(join(estado.dir, 'keys.json'), '{esto no es json')
    expect(keys.get('mente')).toBeUndefined()
    expect(keys.has('mente')).toBe(false)
    const apartados = readdirSync(estado.dir).filter((f) => f.startsWith('keys.json.roto-'))
    expect(apartados).toHaveLength(1)
    expect(readFileSync(join(estado.dir, apartados[0]), 'utf8')).toBe('{esto no es json')
  })

  it('una clave que ya no se puede descifrar se lee como ausente', () => {
    keys.set('mente', 'abc')
    estado.descifraMal = true
    expect(keys.get('mente')).toBeUndefined()
  })
})

describe('lo guardado sin llavero se cifra de verdad cuando el llavero vuelve', () => {
  const guardado = (id: string) => Buffer.from(JSON.parse(readFileSync(join(estado.dir, 'keys.json'), 'utf8'))[id], 'base64').toString()
  const conLlavero = () => { estado.backend = 'gnome_libsecret'; estado.disponible = true; estado.textoPlano = false }

  it('una clave guardada en texto plano se vuelve a guardar con el llavero al leerla', () => {
    keys.set('mente', 'abc')
    expect(guardado('mente').startsWith('v10')).toBe(true)
    conLlavero()
    expect(keys.get('mente')).toBe('abc')
    expect(guardado('mente').startsWith('v11')).toBe(true)
  })

  it('las demás claves no se tocan', () => {
    keys.set('mente', 'abc'); keys.set('openrouter', 'otra')
    conLlavero()
    keys.get('mente')
    expect(guardado('openrouter').startsWith('v10')).toBe(true)
  })

  it('lo ya cifrado con el llavero no se reescribe en cada lectura', () => {
    conLlavero()
    keys.set('mente', 'abc')
    const antes = estado.cifrados
    keys.get('mente'); keys.get('mente')
    expect(estado.cifrados).toBe(antes)
  })

  it('sin llavero de verdad, leer no reescribe nada', () => {
    keys.set('mente', 'abc')
    const antes = estado.cifrados
    keys.get('mente')
    expect(estado.cifrados).toBe(antes)
    expect(guardado('mente').startsWith('v10')).toBe(true)
  })

  it('si el llavero aún no da su clave (cifra igual que sin él), no se reescribe nada', () => {
    keys.set('mente', 'abc')
    estado.backend = 'gnome_libsecret' // el llavero responde, pero su clave no llega: Chromium sigue con «v10»
    const fichero = join(estado.dir, 'keys.json')
    utimesSync(fichero, new Date(2000, 0, 1), new Date(2000, 0, 1))
    expect(keys.get('mente')).toBe('abc')
    expect(statSync(fichero).mtime.getFullYear()).toBe(2000)
  })
})


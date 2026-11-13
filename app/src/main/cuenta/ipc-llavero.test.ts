// La cuenta con el keys.ts de verdad y un safeStorage falso que se porta como el de Chromium en Linux: con basic_text
// «cifra» con una clave fija (prefijo v10: cualquiera lo deshace) y con el llavero de verdad usa su clave (v11), que en un
// arranque sin llavero no se puede descifrar. Así se ven los dos fallos que no se pueden ver con el llavero simulado:
// un keys.json roto y una sesión del llavero de verdad en un arranque en el que el llavero aún no está.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  manejadores: new Map<string, (...a: unknown[]) => unknown>(),
  backend: 'basic_text',
  datos: '',
}))
vi.mock('electron', () => ({
  app: { getPath: () => h.datos, getVersion: () => '0.3.0' },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (c: string, f: (...a: unknown[]) => unknown) => h.manejadores.set(c, f) },
  shell: { openExternal: async () => undefined },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => h.backend,
    encryptString: (s: string) => Buffer.from((h.backend === 'basic_text' ? 'v10' : 'v11') + Buffer.from(s).toString('base64')),
    decryptString: (b: Buffer) => {
      const t = b.toString()
      if (t.startsWith('v11') && h.backend === 'basic_text') throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.')
      return Buffer.from(t.slice(3), 'base64').toString()
    },
  },
}))

import { keys } from '../keys'
import { cuentaActiva, registerCuenta } from './ipc'

const FARO = 'https://faro.esme.app'
const ANA = { id: 'u_1', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis', canales: [], sesion: 's_1' }
const tokens = (n: number) => ({ access_token: `acceso-${n}`, token_type: 'Bearer', expires_in: 600, refresh_token: `refresco-${n}`, usuario: ANA })
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
let pedidos: string[] = []
function faro(rutas: Record<string, () => Response>) {
  pedidos = []
  vi.stubGlobal('fetch', (async (url: string) => {
    const ruta = new URL(url).pathname
    pedidos.push(ruta)
    return rutas[ruta]?.() ?? json(404, { error: 'no_encontrado' })
  }) as unknown as typeof fetch)
}
const llamar = <T,>(canal: string) => h.manejadores.get(canal)!() as Promise<T>
const fichero = () => join(h.datos, 'keys.json')
const enDisco = () => (existsSync(fichero()) ? readFileSync(fichero(), 'utf8') : '')
/** Lo que vería quien lee keys.json con la clave fija de basic_text (los v11 no se dejan). */
const legible = () => Object.values(JSON.parse(enDisco() || '{}') as Record<string, string>)
  .map((v) => Buffer.from(v, 'base64').toString()).filter((t) => t.startsWith('v10')).map((t) => Buffer.from(t.slice(3), 'base64').toString()).join('\n')

h.datos = mkdtempSync(join(tmpdir(), 'esme-cuenta-llavero-'))
afterAll(() => rmSync(h.datos, { recursive: true, force: true }))
beforeEach(() => {
  h.manejadores.clear(); rmSync(fichero(), { force: true }); h.backend = 'basic_text'
  vi.stubEnv('ESME_FARO', FARO)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('la cuenta con el keys.json de verdad', () => {
  it('un keys.json roto (truncado a mitad de escribirlo) no impide arrancar, ni sin llavero ni con él', async () => {
    for (const backend of ['basic_text', 'gnome_libsecret']) {
      h.backend = backend
      writeFileSync(fichero(), '{"cuenta": "djEwYWJj', { mode: 0o600 })
      faro({})
      expect(() => registerCuenta({ edicion: 'esme' })).not.toThrow()
      expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'fuera' })
      // el llavero de la base v1 aparta el fichero roto (keys.json.roto-<fecha>) en vez de borrarlo: nada se pierde
      const apartados = readdirSync(h.datos).filter((n) => n.startsWith('keys.json.roto-'))
      expect(apartados.length).toBeGreaterThan(0)
      for (const n of apartados) expect(readFileSync(join(h.datos, n), 'utf8')).toBe('{"cuenta": "djEwYWJj')
    }
  })
  it('una sesión del llavero de verdad sobrevive a un arranque sin él (Secret Service aún no listo) y vuelve con él', async () => {
    h.backend = 'gnome_libsecret'
    keys.set('cuenta', JSON.stringify({ faro: FARO, refresco: 'refresco-0', yo: ANA }))
    const antes = enDisco()
    // Un arranque sin llavero: no se puede descifrar, así que no está expuesta. Se deja en el disco tal cual.
    h.backend = 'basic_text'
    faro({})
    registerCuenta({ edicion: 'esme' })
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'fuera', sinLlavero: true })
    expect(enDisco()).toBe(antes)
    expect(pedidos).toEqual([])
    // El siguiente arranque, con llavero: la sesión sigue ahí.
    h.backend = 'gnome_libsecret'
    registerCuenta({ edicion: 'esme' })
    expect(cuentaActiva()!.vista()).toMatchObject({ estado: 'dentro', yo: { correo: 'ana@x.com' } })
  })
  it('sin llavero, la sesión que dejó una versión anterior (v10, legible por cualquiera) se rota y, rotada, sale del disco; las demás claves siguen', async () => {
    keys.set('openrouter', 'sk-otra')
    keys.set('cuenta', JSON.stringify({ faro: FARO, refresco: 'refresco-0', yo: ANA }))
    expect(legible()).toContain('refresco-0')
    faro({ '/v1/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    await vi.waitFor(() => expect(keys.has('cuenta')).toBe(false))
    expect(pedidos).toEqual(['/v1/token'])
    expect(legible()).not.toContain('refresco')
    expect(legible()).toContain('sk-otra')
    expect(await cuentaActiva()!.token()).toBe('acceso-1')
  })
})

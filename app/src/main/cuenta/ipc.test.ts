// La sesión de la cuenta y el llavero, de punta a punta desde el IPC: con un llavero de verdad, el refresco va a él; sin él
// (Linux con basic_text, que «cifra» con una clave fija de Chromium y deja keys.json casi en claro), no toca el disco.
// Aquí no hay Electron ni Faro: hay un llavero falso (lo que llegaría a keys.json) y un fetch que hace de Faro.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  manejadores: new Map<string, (...a: unknown[]) => unknown>(),
  disco: new Map<string, string>(),
  seguro: false,
  datos: '',
  /** Lo que falla en keys: 'roto' (keys.json no se puede leer: todo lanza), 'ilegible' (descifrar lanza: un blob del
   *  llavero de verdad en un arranque sin él), 'secure' (ni siquiera se sabe si hay llavero). */
  falla: null as null | 'roto' | 'ilegible' | 'secure',
}))
vi.mock('electron', () => ({
  app: { getPath: () => h.datos, getVersion: () => '0.3.0' },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (c: string, f: (...a: unknown[]) => unknown) => h.manejadores.set(c, f) },
  shell: { openExternal: async () => undefined },
}))
vi.mock('../keys', () => {
  const roto = () => { if (h.falla === 'roto') throw new SyntaxError('Unterminated string in JSON at position 17') }
  return {
    keys: {
      secure: () => { if (h.falla === 'secure') throw new Error('safeStorage no responde'); return h.seguro },
      get: (id: string) => { roto(); if (h.falla === 'ilegible' && h.disco.has(id)) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.'); return h.disco.get(id) },
      set: (id: string, v: string) => { roto(); h.disco.set(id, v) },
      remove: (id: string) => { roto(); h.disco.delete(id) },
    },
  }
})

import { cuentaActiva, registerCuenta } from './ipc'

const FARO = 'https://faro.esme.app'
const ANA = { id: 'u_1', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis', canales: [], sesion: 's_1' }
const CODIGO = { device_code: 'dc', user_code: 'BCDF-GHJK', verification_uri: `${FARO}/conectar`, verification_uri_complete: `${FARO}/conectar?codigo=BCDF-GHJK`, expires_in: 600, interval: 1 }
const tokens = (n: number) => ({ access_token: `acceso-${n}`, token_type: 'Bearer', expires_in: 600, refresh_token: `refresco-${n}`, usuario: ANA })
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })

let pedidos: string[] = []
let origenes: string[] = []
function faro(rutas: Record<string, () => Response>) {
  pedidos = []; origenes = []
  vi.stubGlobal('fetch', (async (url: string) => {
    const u = new URL(url)
    pedidos.push(u.pathname); origenes.push(u.origin)
    return rutas[u.pathname]?.() ?? json(404, { error: 'no_encontrado' })
  }) as unknown as typeof fetch)
}
const llamar = <T,>(canal: string) => h.manejadores.get(canal)!() as Promise<T>
/** Entra por el flujo de dispositivo: pide el código y deja pasar el segundo de espera del sondeo. */
async function entrar() {
  await llamar('cuenta:entrar')
  await vi.advanceTimersByTimeAsync(1000)
  await cuentaActiva()!.enCurso()
}

h.datos = mkdtempSync(join(tmpdir(), 'esme-cuenta-'))
afterAll(() => rmSync(h.datos, { recursive: true, force: true }))
beforeEach(() => {
  h.manejadores.clear(); h.disco.clear(); h.falla = null
  vi.stubEnv('ESME_FARO', FARO)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('la sesión de la cuenta, sin llavero de verdad', () => {
  it('entrar no deja el refresco en keys.json: la sesión vive en memoria y la vista lo dice', async () => {
    h.seguro = false
    faro({ '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    await entrar()
    expect(h.disco.has('cuenta')).toBe(false)
    expect([...h.disco.values()].join()).not.toContain('refresco-1')
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'dentro', sinLlavero: true })
    expect(await cuentaActiva()!.token()).toBe('acceso-1')
  })
  it('la sesión que una versión anterior dejó en keys.json se rota en seguida y, ya rotada, sale de ahí', async () => {
    h.seguro = false
    h.disco.set('cuenta', JSON.stringify({ faro: FARO, refresco: 'refresco-0', yo: ANA }))
    faro({ '/v1/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    // La copia que estuvo en el disco deja de valer: se cambia por otra que solo está en memoria, y entonces sale del disco.
    await vi.waitFor(() => expect(pedidos).toEqual(['/v1/token']))
    await vi.waitFor(() => expect(h.disco.has('cuenta')).toBe(false))
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'dentro', sinLlavero: true })
    expect(await cuentaActiva()!.token()).toBe('acceso-1')
    expect(h.disco.has('cuenta')).toBe(false)
  })
  it('sin red al arrancar, la heredada no sale del disco: borrarla sin rotarla dejaría en el Faro un refresco que nadie vigila', async () => {
    h.seguro = false
    h.disco.set('cuenta', JSON.stringify({ faro: FARO, refresco: 'refresco-0', yo: ANA }))
    vi.stubGlobal('fetch', (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch)
    registerCuenta({ edicion: 'esme' })
    await vi.waitFor(async () => expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'dentro', causa: 'sin-red', sinLlavero: true }))
    expect(h.disco.has('cuenta')).toBe(true)
  })
  it('una sesión del llavero de verdad que hoy no se puede descifrar se queda en el disco, y vuelve cuando vuelve el llavero', async () => {
    h.seguro = false; h.falla = 'ilegible'
    h.disco.set('cuenta', 'blob-del-llavero')
    faro({})
    expect(() => registerCuenta({ edicion: 'esme' })).not.toThrow()
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'fuera', sinLlavero: true })
    expect(h.disco.get('cuenta')).toBe('blob-del-llavero')
    expect(pedidos).toEqual([])
  })
  it('si la heredada es de otro Faro, se rota contra el suyo', async () => {
    h.seguro = false
    const VIEJO = 'https://faro-viejo.esme.app'
    h.disco.set('cuenta', JSON.stringify({ faro: VIEJO, refresco: 'refresco-0', yo: ANA }))
    faro({ '/v1/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    await vi.waitFor(() => expect(h.disco.has('cuenta')).toBe(false))
    expect(origenes).toEqual([VIEJO])
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'fuera', causa: 'otro-faro' })
  })
})

describe('un keys.json roto nunca impide que Esme arranque', () => {
  it.each([
    ['sin llavero', false, 'roto'],
    ['con llavero', true, 'roto'],
    ['sin saber si hay llavero', false, 'secure'],
  ] as const)('%s, registrar la cuenta no lanza y la cuenta queda fuera', async (_n, seguro, falla) => {
    h.seguro = seguro; h.falla = falla
    faro({})
    expect(() => registerCuenta({ edicion: 'esme' })).not.toThrow()
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'fuera' })
    expect(pedidos).toEqual([])
  })
})

describe('la sesión de la cuenta, con llavero', () => {
  it('el refresco va al llavero y sobrevive al arranque; no se rota nada al arrancar', async () => {
    h.seguro = true
    faro({ '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    await entrar()
    expect(JSON.parse(h.disco.get('cuenta')!).refresco).toBe('refresco-1')
    const vista = await llamar('cuenta:estado')
    expect(vista).toMatchObject({ estado: 'dentro' })
    expect(vista).not.toHaveProperty('sinLlavero')
    pedidos = []
    registerCuenta({ edicion: 'esme' })
    await vi.advanceTimersByTimeAsync(0)
    expect(pedidos).toEqual([])
    expect(h.disco.has('cuenta')).toBe(true)
  })
})

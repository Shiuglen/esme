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
}))
vi.mock('electron', () => ({
  app: { getPath: () => h.datos, getVersion: () => '0.3.0' },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (c: string, f: (...a: unknown[]) => unknown) => h.manejadores.set(c, f) },
  shell: { openExternal: async () => undefined },
}))
vi.mock('../keys', () => ({
  keys: {
    secure: () => h.seguro,
    get: (id: string) => h.disco.get(id),
    set: (id: string, v: string) => { h.disco.set(id, v) },
    remove: (id: string) => { h.disco.delete(id) },
  },
}))

import { cuentaActiva, registerCuenta } from './ipc'

const FARO = 'https://faro.esme.app'
const ANA = { id: 'u_1', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis', canales: [], sesion: 's_1' }
const CODIGO = { device_code: 'dc', user_code: 'BCDF-GHJK', verification_uri: `${FARO}/conectar`, verification_uri_complete: `${FARO}/conectar?codigo=BCDF-GHJK`, expires_in: 600, interval: 1 }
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
/** Entra por el flujo de dispositivo: pide el código y deja pasar el segundo de espera del sondeo. */
async function entrar() {
  await llamar('cuenta:entrar')
  await vi.advanceTimersByTimeAsync(1000)
  await cuentaActiva()!.enCurso()
}

h.datos = mkdtempSync(join(tmpdir(), 'esme-cuenta-'))
afterAll(() => rmSync(h.datos, { recursive: true, force: true }))
beforeEach(() => {
  h.manejadores.clear(); h.disco.clear()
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
  it('la sesión que una versión anterior dejó en keys.json sale de ahí al arrancar y se rota en seguida', async () => {
    h.seguro = false
    h.disco.set('cuenta', JSON.stringify({ faro: FARO, refresco: 'refresco-0', yo: ANA }))
    faro({ '/v1/token': () => json(200, tokens(1)) })
    registerCuenta({ edicion: 'esme' })
    expect(h.disco.has('cuenta')).toBe(false)
    // La copia que estuvo en el disco deja de valer: se cambia por otra que solo está en memoria.
    await vi.waitFor(() => expect(pedidos).toEqual(['/v1/token']))
    expect(await llamar('cuenta:estado')).toMatchObject({ estado: 'dentro', sinLlavero: true })
    expect(await cuentaActiva()!.token()).toBe('acceso-1')
    expect(h.disco.has('cuenta')).toBe(false)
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

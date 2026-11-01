import { describe, expect, it } from 'vitest'
import { crearCuenta, guardadoDeSesion, type Guardado, type Yo } from './cuenta'

const FARO = 'https://faro.esme.app'
const ANA: Yo = { id: 'u_1', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis',
  canales: [{ producto: 'esme', canal: 'estable' }, { producto: 'esme', canal: 'beta' }], sesion: 's_1' }
const DISPOSITIVO = { nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme' as const, version: '0.3.0', instalacion: '8c1f' }
const CODIGO = { device_code: 'dc', user_code: 'BCDF-GHJK', verification_uri: `${FARO}/conectar`, verification_uri_complete: `${FARO}/conectar?codigo=BCDF-GHJK`, expires_in: 600, interval: 5 }
const tokens = (n: number, usuario: Yo = ANA) => ({ access_token: `acceso-${n}`, token_type: 'Bearer', expires_in: 600, refresh_token: `refresco-${n}`, usuario })

const json = (status: number, cuerpo?: unknown) => new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
type Pedido = { ruta: string; metodo: string; cuerpo: Record<string, unknown> | null; auth: string | null }
/** Un Faro de mentira: cada ruta responde con lo que diga la prueba; se apunta todo lo que se pide. */
function faroFalso(rutas: Record<string, (p: Pedido) => Response | Promise<Response>>) {
  const pedidos: Pedido[] = []
  const http = (async (url: string, init?: RequestInit) => {
    const u = new URL(url)
    const p: Pedido = { ruta: u.pathname, metodo: init?.method ?? 'GET', cuerpo: init?.body ? JSON.parse(String(init.body)) : null,
      auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null }
    pedidos.push(p)
    const r = rutas[p.ruta]
    if (!r) return json(404, { error: 'no_encontrado' })
    return r(p)
  }) as unknown as typeof fetch
  return { http, pedidos }
}
const memoria = (inicial?: unknown): Guardado & { v?: string } => {
  const g: Guardado & { v?: string } = { v: inicial ? JSON.stringify(inicial) : undefined, leer: () => g.v, guardar: (v) => { g.v = v }, borrar: () => { g.v = undefined } }
  return g
}
function montar(o: { rutas: Record<string, (p: Pedido) => Response | Promise<Response>>; guardado?: Guardado & { v?: string }; faro?: string | null; soloMemoria?: boolean }) {
  const reloj = { t: 1_000_000 }
  const esperas: number[] = []
  const cambios: string[] = []
  const f = faroFalso(o.rutas)
  const guardado = o.guardado ?? memoria()
  const cuenta = crearCuenta({
    faro: () => (o.faro === undefined ? FARO : o.faro), http: f.http, guardado, dispositivo: () => DISPOSITIVO,
    ahora: () => reloj.t, esperar: async (ms) => { esperas.push(ms); reloj.t += ms }, alCambiar: (v) => cambios.push(v.estado),
    ...(o.soloMemoria === undefined ? {} : { soloMemoria: o.soloMemoria }),
  })
  return { cuenta, reloj, esperas, cambios, guardado, pedidos: f.pedidos }
}
/** Respuestas en fila: cada llamada se lleva la siguiente (la última se repite). */
const enFila = (...rs: (() => Response)[]) => { let i = 0; return () => rs[Math.min(i++, rs.length - 1)]() }
const sesion = { faro: FARO, refresco: 'refresco-0', yo: ANA }

describe('entrar desde la app (RFC 8628)', () => {
  it('sin Faro no hay a dónde entrar', async () => {
    const m = montar({ rutas: {}, faro: null })
    expect(await m.cuenta.entrar()).toMatchObject({ ok: false, motivo: expect.stringMatching(/Faro/) })
    expect(m.cuenta.vista().estado).toBe('sin-faro')
  })
  it('pide un código con los datos de este equipo y devuelve lo que hay que enseñar', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error: 'authorization_pending' }) } })
    const r = await m.cuenta.entrar()
    expect(r).toEqual({ ok: true, user_code: 'BCDF-GHJK', verification_uri: `${FARO}/conectar`, verification_uri_complete: `${FARO}/conectar?codigo=BCDF-GHJK`, expires_in: 600 })
    expect(m.pedidos[0]).toMatchObject({ ruta: '/v1/dispositivo/codigo', metodo: 'POST', cuerpo: { cliente: 'esme-escritorio', ...DISPOSITIVO } })
    expect(m.cuenta.vista()).toMatchObject({ estado: 'esperando', codigo: 'BCDF-GHJK', url: `${FARO}/conectar?codigo=BCDF-GHJK` })
    m.cuenta.cancelar()
    await m.cuenta.enCurso()
  })
  it('sondea respetando interval y slow_down hasta que confirmas; guarda el refresco y la vista no lleva tokens', async () => {
    const m = montar({ rutas: {
      '/v1/dispositivo/codigo': () => json(200, CODIGO),
      '/v1/dispositivo/token': enFila(() => json(400, { error: 'authorization_pending' }), () => json(400, { error: 'slow_down' }),
        () => json(400, { error: 'authorization_pending' }), () => json(200, tokens(1))),
    } })
    await m.cuenta.entrar()
    await m.cuenta.enCurso()
    expect(m.esperas).toEqual([5000, 5000, 10000, 10000])
    expect(m.pedidos.filter((p) => p.ruta === '/v1/dispositivo/token').every((p) => p.cuerpo?.grant_type === 'urn:ietf:params:oauth:grant-type:device_code' && p.cuerpo.device_code === 'dc')).toBe(true)
    const v = m.cuenta.vista()
    expect(v).toMatchObject({ estado: 'dentro', yo: ANA })
    expect(JSON.stringify(v)).not.toMatch(/acceso-1|refresco-1/)
    expect(JSON.parse(m.guardado.v!)).toEqual({ faro: FARO, refresco: 'refresco-1', yo: ANA })
    expect(JSON.stringify(JSON.parse(m.guardado.v!))).not.toContain('acceso-1')
    expect(m.cambios).toContain('dentro')
    expect(v).not.toHaveProperty('causa')
  })
  it('si dices que no, o el código caduca, para y lo dice', async () => {
    for (const [error, frase, causa] of [['access_denied', /dijiste que no/i, 'denegado'], ['expired_token', /caducó/, 'caducado']] as const) {
      const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error }) } })
      await m.cuenta.entrar(); await m.cuenta.enCurso()
      expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(frase), causa })
      expect(m.guardado.v).toBeUndefined()
    }
  })
  it('deja de sondear cuando pasa el tiempo del código, aunque el Faro no lo diga', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, { ...CODIGO, expires_in: 12 }), '/v1/dispositivo/token': () => json(400, { error: 'authorization_pending' }) } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(m.esperas.length).toBeLessThanOrEqual(3)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/caducó/), causa: 'caducado' })
  })
  it('sin red durante el sondeo, sigue intentándolo', async () => {
    let i = 0
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => { if (i++ < 2) throw new Error('ECONNRESET'); return json(200, tokens(1)) } } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(m.cuenta.vista().estado).toBe('dentro')
  })
  it('cancelar para el sondeo: lo que llegue después no entra', async () => {
    let soltar!: () => void
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => new Promise<Response>((r) => { soltar = () => r(json(200, tokens(1))) }) } })
    await m.cuenta.entrar()
    await new Promise((r) => setTimeout(r, 0))
    expect(m.cuenta.cancelar().estado).toBe('fuera')
    soltar()
    await m.cuenta.enCurso()
    expect(m.cuenta.vista().estado).toBe('fuera')
    expect(m.guardado.v).toBeUndefined()
  })
  it('si el Faro no da código, se enseña su frase', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(503, { error: 'mantenimiento', mensaje: 'El Faro está en mantenimiento: vuelve en un rato.' }) } })
    expect(await m.cuenta.entrar()).toEqual({ ok: false, motivo: 'El Faro está en mantenimiento: vuelve en un rato.' })
    expect(m.cuenta.vista().estado).toBe('fuera')
  })
  it('unos tokens incompletos no se aceptan', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, { access_token: 'a' }) } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/no entiende/) })
    expect(m.guardado.v).toBeUndefined()
  })
})

describe('el token de acceso', () => {
  it('vive solo en memoria y se refresca antes de caducar (y el refresco rota)', async () => {
    const m = montar({ rutas: {
      '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, tokens(1)),
      '/v1/token': (p) => (p.cuerpo?.refresh_token === 'refresco-1' ? json(200, tokens(2)) : json(400, { error: 'invalid_grant' })),
    } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(await m.cuenta.token()).toBe('acceso-1')
    expect(m.pedidos.some((p) => p.ruta === '/v1/token')).toBe(false)
    m.reloj.t += 9.5 * 60_000
    expect(await m.cuenta.token()).toBe('acceso-2')
    expect(m.pedidos.find((p) => p.ruta === '/v1/token')?.cuerpo).toEqual({ grant_type: 'refresh_token', refresh_token: 'refresco-1' })
    expect(JSON.parse(m.guardado.v!).refresco).toBe('refresco-2')
  })
  it('dos que piden token a la vez comparten UN refresco (usar uno dos veces revocaría la sesión entera)', async () => {
    let soltar!: () => void
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => new Promise<Response>((r) => { soltar = () => r(json(200, tokens(1))) }) } })
    const a = m.cuenta.token(), b = m.cuenta.token()
    await new Promise((r) => setTimeout(r, 0))
    soltar()
    expect(await Promise.all([a, b])).toEqual(['acceso-1', 'acceso-1'])
    expect(m.pedidos.filter((p) => p.ruta === '/v1/token')).toHaveLength(1)
    expect(await m.cuenta.token()).toBe('acceso-1')
    expect(m.pedidos.filter((p) => p.ruta === '/v1/token')).toHaveLength(1)
  })
  it('el refresco trae al día tu papel y tu plan', async () => {
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => json(200, tokens(1, { ...ANA, papel: 'equipo', plan: 'colaborador' })) } })
    const v = await m.cuenta.estado()
    expect(v).toMatchObject({ estado: 'dentro', yo: { papel: 'equipo', plan: 'colaborador' } })
    expect(JSON.parse(m.guardado.v!).yo.papel).toBe('equipo')
  })
  it('invalid_grant: la sesión se perdió; se borra y se dice', async () => {
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => json(400, { error: 'invalid_grant' }) } })
    expect(await m.cuenta.token()).toBeNull()
    expect(m.guardado.v).toBeUndefined()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/sesión se cerró/), causa: 'revocada' })
    expect(m.cambios).toContain('fuera')
  })
  it('sin red, la sesión se queda (lo tuyo funciona sin red) y se avisa', async () => {
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => { throw new Error('ENOTFOUND') } } })
    expect(await m.cuenta.token()).toBeNull()
    expect(JSON.parse(m.guardado.v!).refresco).toBe('refresco-0')
    expect(m.cuenta.vista()).toMatchObject({ estado: 'dentro', yo: ANA, aviso: expect.stringMatching(/no se llega al Faro/i), causa: 'sin-red' })
  })
  it('una sesión de otro Faro no vale con este', async () => {
    const m = montar({ guardado: memoria({ ...sesion, faro: 'https://otro.esme.app' }), rutas: { '/v1/token': () => json(200, tokens(1)) } })
    expect(await m.cuenta.token()).toBeNull()
    expect(m.pedidos).toHaveLength(0)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/otro Faro/), causa: 'otro-faro' })
  })
  it('sin cuenta no hay token', async () => {
    const m = montar({ rutas: {} })
    expect(await m.cuenta.token()).toBeNull()
    expect(m.cuenta.yo()).toBeNull()
  })
})

describe('salir', () => {
  it('revoca la sesión en el Faro con el token y la borra de aquí', async () => {
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => json(200, tokens(1)), '/v1/salir': () => json(204) } })
    const v = await m.cuenta.salir()
    expect(v.estado).toBe('fuera')
    expect(m.pedidos.at(-1)).toMatchObject({ ruta: '/v1/salir', metodo: 'POST', auth: 'Bearer acceso-1' })
    expect(m.guardado.v).toBeUndefined()
    expect(await m.cuenta.token()).toBeNull()
  })
  it('sin red, sale de aquí igual y dice que el Faro no se enteró', async () => {
    const m = montar({ guardado: memoria(sesion), rutas: { '/v1/token': () => json(200, tokens(1)), '/v1/salir': () => { throw new Error('ECONNREFUSED') } } })
    const v = await m.cuenta.salir()
    expect(v).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/web/), causa: 'no-revocada' })
    expect(m.guardado.v).toBeUndefined()
  })
  it('a mitad de entrar, salir también para el sondeo', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error: 'authorization_pending' }) } })
    await m.cuenta.entrar()
    expect((await m.cuenta.salir()).estado).toBe('fuera')
    await m.cuenta.enCurso()
    expect(m.cuenta.vista().estado).toBe('fuera')
  })
})

/** El llavero del disco (keys.json), visto desde fuera: apunta lo que se escribe y lo que se borra. */
function disco(inicial?: string, o: { ilegible?: boolean } = {}) {
  const d = { v: inicial, escrituras: [] as string[], borrados: 0,
    leer: () => { if (o.ilegible) throw new Error('no se puede descifrar'); return d.v },
    guardar: (v: string) => { d.escrituras.push(v); d.v = v },
    borrar: () => { d.borrados++; d.v = undefined } }
  return d
}

describe('sin llavero de verdad (Linux con basic_text: la «cifra» una clave fija), la sesión no toca el disco', () => {
  const rutasEntrar = (extra: Record<string, (p: Pedido) => Response> = {}) => ({
    '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, tokens(1)), ...extra,
  })

  it('con llavero, la sesión va al llavero como siempre', () => {
    const llavero = disco(JSON.stringify(sesion))
    const s = guardadoDeSesion(llavero, true)
    expect(s.soloMemoria).toBe(false)
    expect(s.heredada).toBe(false)
    s.guardado.guardar('x')
    expect(llavero.escrituras).toEqual(['x'])
    expect(llavero.borrados).toBe(0)
  })
  it('entrar no escribe el refresco en el disco, ni al entrar ni al renovarlo: vive en memoria', async () => {
    const llavero = disco()
    const s = guardadoDeSesion(llavero, false)
    const m = montar({ guardado: s.guardado, soloMemoria: s.soloMemoria, rutas: rutasEntrar({ '/v1/token': () => json(200, tokens(2)) }) })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'dentro', yo: ANA })
    expect(await m.cuenta.token()).toBe('acceso-1')
    m.reloj.t += 9.5 * 60_000
    expect(await m.cuenta.token()).toBe('acceso-2')
    expect(llavero.escrituras).toEqual([])
    expect(llavero.v).toBeUndefined()
    expect(JSON.parse(s.guardado.leer()!).refresco).toBe('refresco-2')
  })
  it('la vista dice que la sesión dura hasta cerrar Esme (fuera, esperando y dentro), y con llavero no dice nada', async () => {
    const s = guardadoDeSesion(disco(), false)
    const m = montar({ guardado: s.guardado, soloMemoria: s.soloMemoria, rutas: rutasEntrar({ '/v1/dispositivo/token': () => json(400, { error: 'authorization_pending' }) }) })
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', sinLlavero: true })
    await m.cuenta.entrar()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'esperando', sinLlavero: true })
    m.cuenta.cancelar(); await m.cuenta.enCurso()
    const dentro = montar({ guardado: guardadoDeSesion(disco(JSON.stringify(sesion)), false).guardado, soloMemoria: true, rutas: {} })
    expect(dentro.cuenta.vista()).toMatchObject({ estado: 'dentro', sinLlavero: true })
    const conLlavero = montar({ guardado: memoria(sesion), rutas: {} })
    expect(conLlavero.cuenta.vista()).not.toHaveProperty('sinLlavero')
  })
  it('una sesión que una versión anterior dejó en el disco sale de ahí al arrancar y sigue en memoria', () => {
    const llavero = disco(JSON.stringify(sesion))
    const s = guardadoDeSesion(llavero, false)
    expect(llavero.v).toBeUndefined()
    expect(llavero.borrados).toBe(1)
    expect(s.heredada).toBe(true)
    expect(s.guardado.leer()).toBe(JSON.stringify(sesion))
    expect(llavero.escrituras).toEqual([])
  })
  it('si la del disco no se puede leer, se borra igual', () => {
    const llavero = disco('basura', { ilegible: true })
    const s = guardadoDeSesion(llavero, false)
    expect(llavero.borrados).toBe(1)
    expect(s.heredada).toBe(false)
    expect(s.guardado.leer()).toBeUndefined()
  })
  it('sin nada en el disco, no se toca el disco al arrancar', () => {
    const llavero = disco()
    const s = guardadoDeSesion(llavero, false)
    expect(llavero.borrados).toBe(0)
    expect(s.heredada).toBe(false)
  })
})

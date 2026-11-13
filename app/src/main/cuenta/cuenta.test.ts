import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { crearCuenta, guardadoDeSesion, type Guardado, type Yo } from './cuenta'
import type { ResultadoVuelta, Vuelta } from './vuelta'

const FARO = 'https://faro.esme.app'
const ANA: Yo = { id: 'u_1', correo: 'ana@x.com', nombre: 'Ana', avatar: null, papel: 'probador', plan: 'gratis',
  canales: [{ producto: 'esme', canal: 'estable' }, { producto: 'esme', canal: 'beta' }], sesion: 's_1' }
const DISPOSITIVO = { nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme' as const, version: '0.3.0', instalacion: '8c1f' }
const CODIGO = { device_code: 'dc', user_code: 'BCDF-GHJK', verification_uri: `${FARO}/conectar`, verification_uri_complete: `${FARO}/conectar?codigo=BCDF-GHJK`, expires_in: 600, interval: 5 }
const tokens = (n: number, usuario: Yo = ANA) => ({ access_token: `acceso-${n}`, token_type: 'Bearer', expires_in: 600, refresh_token: `refresco-${n}`, usuario })

const json = (status: number, cuerpo?: unknown) => new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
type Pedido = { origen: string; ruta: string; metodo: string; cuerpo: Record<string, unknown> | null; auth: string | null }
/** Un Faro de mentira: cada ruta responde con lo que diga la prueba; se apunta todo lo que se pide. */
function faroFalso(rutas: Record<string, (p: Pedido) => Response | Promise<Response>>) {
  const pedidos: Pedido[] = []
  const http = (async (url: string, init?: RequestInit) => {
    const u = new URL(url)
    const p: Pedido = { origen: u.origin, ruta: u.pathname, metodo: init?.method ?? 'GET', cuerpo: init?.body ? JSON.parse(String(init.body)) : null,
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
function montar(o: { rutas: Record<string, (p: Pedido) => Response | Promise<Response>>; guardado?: Guardado & { v?: string }; faro?: string | null; soloMemoria?: boolean; alRotar?: (anterior: string) => void; abrirVuelta?: (estado: string) => Promise<Vuelta> }) {
  const reloj = { t: 1_000_000 }
  const esperas: number[] = []
  const cambios: string[] = []
  const f = faroFalso(o.rutas)
  const guardado = o.guardado ?? memoria()
  const cuenta = crearCuenta({
    faro: () => (o.faro === undefined ? FARO : o.faro), http: f.http, guardado, dispositivo: () => DISPOSITIVO,
    ahora: () => reloj.t, esperar: async (ms) => { esperas.push(ms); reloj.t += ms }, alCambiar: (v) => cambios.push(v.estado),
    ...(o.soloMemoria === undefined ? {} : { soloMemoria: o.soloMemoria }), ...(o.alRotar ? { alRotar: o.alRotar } : {}),
    ...(o.abrirVuelta ? { abrirVuelta: o.abrirVuelta } : {}),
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
  it('si al aprobarlo cerraste la sesión del navegador, no te dice que dijiste que no: cuenta lo que pasó con la frase del Faro', async () => {
    const frase = 'La sesión del navegador que lo aprobó se cerró antes de que Esme entrara: vuelve a conectarla.'
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error: 'access_denied', motivo: 'sesion-cerrada', mensaje: frase }) } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    const v = m.cuenta.vista()
    expect(v).toMatchObject({ estado: 'fuera', aviso: frase, causa: 'anulada' })
    expect(JSON.stringify(v)).not.toMatch(/dijiste que no/i)
    expect(m.guardado.v).toBeUndefined()
  })
  it('anulada sin frase del Faro: lo cuenta igual con la suya', async () => {
    const m = montar({ rutas: { '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error: 'access_denied', motivo: 'sesion-cerrada' }) } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: expect.stringMatching(/saliste de tu cuenta/i), causa: 'anulada' })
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
function disco(inicial?: string, o: { ilegible?: boolean; roto?: boolean } = {}) {
  const d = { v: inicial, escrituras: [] as string[], borrados: 0,
    leer: () => { if (o.ilegible || o.roto) throw new Error(o.roto ? 'Unterminated string in JSON' : 'no se puede descifrar'); return d.v },
    guardar: (v: string) => { if (o.roto) throw new Error('Unterminated string in JSON'); d.escrituras.push(v); d.v = v },
    borrar: () => { if (o.roto) throw new Error('Unterminated string in JSON'); d.borrados++; d.v = undefined } }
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
  it('una sesión que una versión anterior dejó en el disco (se descifra: estaba expuesta) pasa a memoria y sale del disco al rotarse', () => {
    const llavero = disco(JSON.stringify(sesion))
    const s = guardadoDeSesion(llavero, false)
    expect(s.heredada).toBe(true)
    expect(s.guardado.leer()).toBe(JSON.stringify(sesion))
    // Aún no se ha rotado: borrarla ahora dejaría en el Faro un refresco válido que nadie vuelve a usar.
    expect(llavero.borrados).toBe(0)
    s.rotada('otro-refresco')
    expect(llavero.borrados).toBe(0)
    s.rotada('refresco-0')
    expect(llavero.borrados).toBe(1)
    expect(llavero.v).toBeUndefined()
    s.rotada('refresco-0')
    expect(llavero.borrados).toBe(1)
    expect(llavero.escrituras).toEqual([])
  })
  it('si la del disco no se puede descifrar (es del llavero de verdad, que hoy no está), se queda en el disco tal cual', () => {
    const llavero = disco('blob-del-llavero', { ilegible: true })
    const s = guardadoDeSesion(llavero, false)
    expect(s.heredada).toBe(false)
    expect(s.guardado.leer()).toBeUndefined()
    s.guardado.guardar(JSON.stringify({ ...sesion, refresco: 'refresco-1' }))
    s.guardado.borrar()
    s.rotada('refresco-1')
    expect(llavero.borrados).toBe(0)
    expect(llavero.escrituras).toEqual([])
    expect(llavero.v).toBe('blob-del-llavero')
  })
  it('un keys.json roto no hace lanzar nada: ni al arrancar, ni al rotar, ni al salir', () => {
    const roto = disco(undefined, { roto: true })
    let s: ReturnType<typeof guardadoDeSesion> | undefined
    expect(() => { s = guardadoDeSesion(roto, false) }).not.toThrow()
    expect(s!.heredada).toBe(false)
    expect(() => { s!.rotada('refresco-0'); s!.guardado.guardar('x'); s!.guardado.borrar() }).not.toThrow()
    // Y si lo que falla es solo borrar (el fichero se rompió después de leerlo), tampoco.
    const aMedias = disco(JSON.stringify(sesion))
    aMedias.borrar = () => { throw new Error('EACCES') }
    const t = guardadoDeSesion(aMedias, false)
    expect(() => t.rotada('refresco-0')).not.toThrow()
    expect(() => t.guardado.borrar()).not.toThrow()
  })
  it('salir (o que el Faro la dé por muerta) suelta la copia del disco; si la sesión en memoria ya es otra, la del disco se queda', () => {
    const llavero = disco(JSON.stringify(sesion))
    const s = guardadoDeSesion(llavero, false)
    s.guardado.borrar()
    expect(llavero.borrados).toBe(1)
    const otro = disco(JSON.stringify(sesion))
    const t = guardadoDeSesion(otro, false)
    // Entraste de nuevo: esa sesión nueva vive en memoria; la del disco no se ha rotado y no se borra a ciegas.
    t.guardado.guardar(JSON.stringify({ ...sesion, refresco: 'refresco-9' }))
    t.guardado.borrar()
    expect(otro.borrados).toBe(0)
    expect(otro.v).toBe(JSON.stringify(sesion))
  })
  it('sin nada en el disco, no se toca el disco al arrancar', () => {
    const llavero = disco()
    const s = guardadoDeSesion(llavero, false)
    expect(llavero.borrados).toBe(0)
    expect(s.heredada).toBe(false)
  })
})

describe('la sesión que estuvo en el disco sin llavero: nunca se borra de ahí sin rotarla (o sin que el Faro la dé por muerta)', () => {
  /** Arranque sin llavero con una sesión heredada en el disco, cableado como en ipc.ts. */
  function arrancar(o: { faro?: string | null; disco?: unknown; rutas: Record<string, (p: Pedido) => Response | Promise<Response>> }) {
    const llavero = disco(JSON.stringify(o.disco ?? sesion))
    const s = guardadoDeSesion(llavero, false)
    const m = montar({ guardado: s.guardado, soloMemoria: s.soloMemoria, alRotar: s.rotada, rutas: o.rutas, ...(o.faro === undefined ? {} : { faro: o.faro }) })
    return { ...m, llavero, s }
  }

  it('al arrancar se rota con el Faro y, en cuanto responde, la copia del disco sale de ahí', async () => {
    const m = arrancar({ rutas: { '/v1/token': () => json(200, tokens(1)) } })
    expect(m.llavero.borrados).toBe(0)
    await m.cuenta.rotar()
    expect(m.pedidos.map((p) => [p.ruta, p.cuerpo?.refresh_token])).toEqual([['/v1/token', 'refresco-0']])
    expect(m.llavero.borrados).toBe(1)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'dentro', yo: ANA })
    expect(JSON.parse(m.s.guardado.leer()!).refresco).toBe('refresco-1')
    expect(m.llavero.escrituras).toEqual([])
  })
  it('sin red al arrancar, la copia del disco se queda: se rota en cuanto vuelve la red (en esta sesión o en la próxima)', async () => {
    let caido = true
    const m = arrancar({ rutas: { '/v1/token': () => { if (caido) throw new TypeError('fetch failed'); return json(200, tokens(1)) } } })
    await m.cuenta.rotar()
    expect(m.llavero.borrados).toBe(0)
    expect(m.llavero.v).toBe(JSON.stringify(sesion))
    expect(m.cuenta.vista()).toMatchObject({ estado: 'dentro', causa: 'sin-red' })
    caido = false
    expect(await m.cuenta.token()).toBe('acceso-1')
    expect(m.llavero.borrados).toBe(1)
  })
  it('si el Faro la da por muerta (invalid_grant), sale del disco: ya no vale para nadie', async () => {
    const m = arrancar({ rutas: { '/v1/token': () => json(400, { error: 'invalid_grant' }) } })
    await m.cuenta.rotar()
    expect(m.llavero.borrados).toBe(1)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'revocada' })
  })
  it('si el Faro falla (500), la copia del disco se queda', async () => {
    const m = arrancar({ rutas: { '/v1/token': () => json(503, { error: 'ocupado' }) } })
    await m.cuenta.rotar()
    expect(m.llavero.borrados).toBe(0)
  })
  it('si es de otro Faro, se rota contra el Faro que la dio y no contra el de ahora', async () => {
    const VIEJO = 'https://faro-viejo.esme.app'
    const m = arrancar({ disco: { ...sesion, faro: VIEJO }, rutas: { '/v1/token': () => json(200, tokens(1)) } })
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'otro-faro' })
    await m.cuenta.rotar()
    expect(m.pedidos.map((p) => [p.origen, p.ruta])).toEqual([[VIEJO, '/v1/token']])
    expect(m.llavero.borrados).toBe(1)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'otro-faro' })
  })
  it('si hoy no hay Faro, se rota contra el que la dio', async () => {
    const m = arrancar({ faro: null, rutas: { '/v1/token': () => json(200, tokens(1)) } })
    await m.cuenta.rotar()
    expect(m.pedidos.map((p) => [p.origen, p.ruta])).toEqual([[FARO, '/v1/token']])
    expect(m.llavero.borrados).toBe(1)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'sin-faro' })
  })
  it('sin sesión que rotar, rotar no pide nada', async () => {
    const m = montar({ rutas: {} })
    await m.cuenta.rotar()
    expect(m.pedidos).toEqual([])
  })
  it('alRotar no recibe nada cuando se entra de nuevo: solo cuando un refresco se cambia por el siguiente', async () => {
    const rotados: string[] = []
    const m = montar({ alRotar: (r) => rotados.push(r), rutas: {
      '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(200, tokens(1)), '/v1/token': () => json(200, tokens(2)) } })
    await m.cuenta.entrar(); await m.cuenta.enCurso()
    expect(rotados).toEqual([])
    m.reloj.t += 9.5 * 60_000
    expect(await m.cuenta.token()).toBe('acceso-2')
    expect(rotados).toEqual(['refresco-1'])
  })
  it('quien escucha alRotar no puede romper la cuenta', async () => {
    const m = montar({ guardado: memoria(sesion), alRotar: () => { throw new Error('el disco falló') }, rutas: { '/v1/token': () => json(200, tokens(1)) } })
    expect(await m.cuenta.token()).toBe('acceso-1')
  })
})

// ——— Entrar con un clic (PKCE y vuelta a 127.0.0.1) ———

const VUELTA = 'http://127.0.0.1:53682/esme/vuelta'
const REFERENCIA = 'urn:ietf:params:oauth:request_uri:0123456789abcdefghijklmnopqrstuvwxyzABCDEFG'
/** Una vuelta de mentira: la prueba decide qué trae el navegador; se apunta adónde lo manda la app y si cerró. */
function vueltaFalsa() {
  let terminar!: (r: ResultadoVuelta) => void
  const v = {
    url: VUELTA, estado: '', plazoMs: 0, destinos: [] as string[], cerrada: false,
    resultado: new Promise<ResultadoVuelta>((r) => { terminar = r }),
    responder(d: string) { v.destinos.push(d) },
    cerrar() { v.cerrada = true; terminar({ cerrada: true }) },
    plazo(ms: number) { v.plazoMs = ms },
    llega(r: ResultadoVuelta) { terminar(r) },
  }
  return { v, abrir: async (estado: string) => { v.estado = estado; return v as unknown as Vuelta } }
}
const pedido = { request_uri: REFERENCIA, expires_in: 600 }
const s256 = (x: string) => createHash('sha256').update(x).digest('base64url')

describe('entrar con un clic: el navegador vuelve a este equipo', () => {
  it('pide por detrás con su reto PKCE y su estado, y devuelve la dirección corta que abre el navegador', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido) }, abrirVuelta: f.abrir })
    const r = await m.cuenta.entrarConNavegador()
    expect(r).toEqual({ ok: true, url: `${FARO}/autorizar?client_id=esme-escritorio&request_uri=${encodeURIComponent(REFERENCIA)}` })
    const par = m.pedidos.find((p) => p.ruta === '/v1/autorizar')!
    expect(par.cuerpo).toMatchObject({ client_id: 'esme-escritorio', redirect_uri: VUELTA, code_challenge_method: 'S256', state: f.v.estado, ...DISPOSITIVO })
    expect(String(par.cuerpo!.code_challenge)).toMatch(/^[\w-]{43}$/)
    expect(f.v.estado).toMatch(/^[\w-]{43}$/)
    expect(f.v.plazoMs).toBe(600_000)
    expect(m.cuenta.vista()).toEqual({ estado: 'esperando', via: 'navegador', faro: FARO, url: r.ok ? r.url : '', caduca: m.reloj.t + 600_000 })
    m.cuenta.cancelar()
    await m.cuenta.enCurso()
  })

  it('con el código y el iss de su Faro, lo canjea con el verificador que casa con el reto y entra', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido), '/v1/token': () => json(200, tokens(1)) }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ code: 'el-codigo', iss: FARO })
    await m.cuenta.enCurso()
    const reto = String(m.pedidos.find((p) => p.ruta === '/v1/autorizar')!.cuerpo!.code_challenge)
    const canje = m.pedidos.find((p) => p.ruta === '/v1/token')!
    expect(canje.cuerpo).toMatchObject({ grant_type: 'authorization_code', client_id: 'esme-escritorio', code: 'el-codigo', redirect_uri: VUELTA })
    expect(s256(String(canje.cuerpo!.code_verifier))).toBe(reto)
    expect(m.cuenta.vista()).toMatchObject({ estado: 'dentro', yo: ANA })
    expect(JSON.parse(m.guardado.v!)).toEqual({ faro: FARO, refresco: 'refresco-1', yo: ANA })
    expect(f.v.destinos).toEqual([`${FARO}/conectado`])
  })

  it('una respuesta sin iss o con el de otro Faro no se canjea (RFC 9207)', async () => {
    for (const iss of [null, 'https://otro.example']) {
      const f = vueltaFalsa()
      const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido), '/v1/token': () => json(200, tokens(1)) }, abrirVuelta: f.abrir })
      await m.cuenta.entrarConNavegador()
      f.v.llega({ code: 'c', iss })
      await m.cuenta.enCurso()
      expect(m.pedidos.some((p) => p.ruta === '/v1/token')).toBe(false)
      expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'rechazado' })
      expect(f.v.destinos).toEqual([`${FARO}/conectado?fallo=1`])
    }
  })

  it('«Ahora no» en el navegador: fuera, con su causa, y el navegador a la página que lo dice', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido) }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ error: 'access_denied' })
    await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'denegado' })
    expect(f.v.destinos).toEqual([`${FARO}/conectado?no=1`])
  })

  it('otro error del navegador (no «Ahora no»): no se dice que dijiste que no, y el navegador va a «no se pudo»', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido) }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ error: 'server_error' })
    await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'rechazado' })
    expect(f.v.destinos).toEqual([`${FARO}/conectado?fallo=1`])
  })

  it('si cancelas mientras se canjea el código, lo que llega después no entra', async () => {
    const f = vueltaFalsa()
    let soltar!: () => void
    const canje = new Promise<void>((r) => { soltar = r })
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido), '/v1/token': async () => { await canje; return json(200, tokens(1)) } }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ code: 'c', iss: FARO })
    await new Promise((r) => setTimeout(r, 0))
    expect(m.pedidos.some((p) => p.ruta === '/v1/token')).toBe(true)
    m.cuenta.cancelar()
    soltar()
    await m.cuenta.enCurso()
    expect(m.cuenta.vista().estado).toBe('fuera')
    expect(m.guardado.v).toBeUndefined()
  })

  it('si el canje falla, lo dice con la frase del Faro y el navegador va a «no se pudo»', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido), '/v1/token': () => json(400, { error: 'invalid_grant', mensaje: 'El código caducó (dura un minuto).' }) }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ code: 'c', iss: FARO })
    await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', aviso: 'El código caducó (dura un minuto).', causa: 'rechazado' })
    expect(m.guardado.v).toBeUndefined()
    expect(f.v.destinos).toEqual([`${FARO}/conectado?fallo=1`])
  })

  it('pasado el plazo, caduca sin entrar', async () => {
    const f = vueltaFalsa()
    const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido) }, abrirVuelta: f.abrir })
    await m.cuenta.entrarConNavegador()
    f.v.llega({ caducada: true })
    await m.cuenta.enCurso()
    expect(m.cuenta.vista()).toMatchObject({ estado: 'fuera', causa: 'caducado' })
  })

  it('cancelar, salir o pedir un código cierran la vuelta', async () => {
    for (const hacer of ['cancelar', 'salir', 'entrar'] as const) {
      const f = vueltaFalsa()
      const m = montar({ rutas: { '/v1/autorizar': () => json(201, pedido), '/v1/dispositivo/codigo': () => json(200, CODIGO), '/v1/dispositivo/token': () => json(400, { error: 'authorization_pending' }) }, abrirVuelta: f.abrir })
      await m.cuenta.entrarConNavegador()
      if (hacer === 'cancelar') m.cuenta.cancelar(); else if (hacer === 'salir') await m.cuenta.salir(); else await m.cuenta.entrar()
      expect(f.v.cerrada).toBe(true)
      m.cuenta.cancelar()
      await m.cuenta.enCurso()
    }
  })

  it('si este equipo no puede escuchar la vuelta, o el Faro aún no sabe entrar así, lo dice para usar el código', async () => {
    const sinPuerto = montar({ rutas: {}, abrirVuelta: async () => { throw new Error('EACCES') } })
    expect(await sinPuerto.cuenta.entrarConNavegador()).toMatchObject({ ok: false, usarCodigo: true })
    const f = vueltaFalsa()
    const viejo = montar({ rutas: {}, abrirVuelta: f.abrir })   // sin /v1/autorizar: 404
    expect(await viejo.cuenta.entrarConNavegador()).toMatchObject({ ok: false, usarCodigo: true })
    expect(f.v.cerrada).toBe(true)
    const sinVuelta = montar({ rutas: {} })
    expect(await sinVuelta.cuenta.entrarConNavegador()).toMatchObject({ ok: false, usarCodigo: true })
  })

  it('una respuesta del Faro que no se entiende, o que manda a otro sitio, no abre nada', async () => {
    for (const malo of [{ request_uri: 'https://malo.example/x', expires_in: 600 }, { request_uri: REFERENCIA }, {}]) {
      const f = vueltaFalsa()
      const m = montar({ rutas: { '/v1/autorizar': () => json(201, malo) }, abrirVuelta: f.abrir })
      expect(await m.cuenta.entrarConNavegador()).toMatchObject({ ok: false })
      expect(f.v.cerrada).toBe(true)
      expect(m.cuenta.vista().estado).toBe('fuera')
    }
  })
})

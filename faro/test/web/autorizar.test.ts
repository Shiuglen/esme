// Entrar desde la app con un clic: código de autorización con PKCE (RFC 7636), vuelta a un puerto de este mismo equipo
// (RFC 8252 §7.3) y la petición por detrás (PAR, RFC 9126). El código solo puede llegar a 127.0.0.1 y no sirve sin el
// secreto que guarda la app: por eso no hace falta escribir nada en el navegador, al revés que con el código de
// dispositivo. Aquí se prueba lo que lo hace seguro: adónde puede volver, que el código vale una vez, poco tiempo y solo
// con su secreto, que aprobar pide el modo seguro y que sin la sesión web que lo aprobó no vale.
import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { quitarAccesos } from '../../src/cuentas/accesos.ts'
import { uno } from '../../src/db/base.ts'
import { montar, URL_FARO, type Faro, type Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const VUELTA = 'http://127.0.0.1:53682/esme/vuelta'
const EQUIPO = { nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme-dev', version: '0.2.0', instalacion: 'inst_portatil_01' }
const texto = async (r: Response) => (await r.text()).replace(/\s+/g, ' ')
const avisos = (f: Faro, correo: string) => f.cartero.buzon.filter((c) => c.para === correo && /nuevo inicio de sesión/i.test(c.asunto)).length

function pkce() {
  const verificador = randomBytes(32).toString('base64url')
  return { verificador, reto: createHash('sha256').update(verificador).digest('base64url') }
}

/** Lo que hace la app por detrás antes de abrir el navegador. */
async function pedir(f: Faro, extra: Record<string, string> = {}, ip = '198.51.100.7') {
  const p = pkce()
  const estado = randomBytes(32).toString('base64url')
  const r = await f.pedir('/v1/autorizar', { ...form({ client_id: 'esme-escritorio', redirect_uri: VUELTA, code_challenge: p.reto, code_challenge_method: 'S256', state: estado, ...EQUIPO, ...extra }), ip })
  const cuerpo = await r.json() as Record<string, string>
  const pagina = cuerpo.request_uri ? `/autorizar?client_id=esme-escritorio&request_uri=${encodeURIComponent(cuerpo.request_uri)}` : ''
  return { status: r.status, cuerpo, pagina, estado, ...p }
}

const canjear = async (f: Faro, campos: Record<string, string>, ip = '198.51.100.7') => {
  const r = await f.pedir('/v1/token', { ...form({ grant_type: 'authorization_code', client_id: 'esme-escritorio', redirect_uri: VUELTA, ...campos }), ip })
  return { status: r.status, cuerpo: await r.json() as Record<string, unknown> }
}

async function dentro(correo = 'ana@ejemplo.com') {
  const f = montar()
  const n = f.navegador()
  await n.entrarConCodigo(f, correo)
  return { f, n }
}

/** Aprueba en el navegador y devuelve la vuelta (Location) ya leída. */
async function aprobar(n: Navegador, pagina: string) {
  const request_uri = new URL(pagina, URL_FARO).searchParams.get('request_uri')!
  const r = await n.formulario('/autorizar', { request_uri, decision: 'aprobar' })
  return { status: r.status, vuelta: r.headers.get('location') ? new URL(r.headers.get('location')!) : null, r }
}

describe('el camino: un clic en el navegador y la app tiene su sesión', () => {
  it('pedir por detrás, ver la ficha, aprobar, volver a 127.0.0.1 y canjear con el secreto', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    expect(p.status).toBe(201)
    expect(p.cuerpo.request_uri).toMatch(/^urn:ietf:params:oauth:request_uri:[\w-]{43}$/)
    expect(p.cuerpo.expires_in).toBe(600)
    // La dirección que abre la app cabe en «siguiente» (300) aunque haya que entrar antes.
    expect(p.pagina.length).toBeLessThan(300)

    const ficha = await texto(await n.get(p.pagina))
    expect(ficha).toContain('ana@ejemplo.com')
    expect(ficha).toContain('Esme Dev')
    expect(ficha).toContain('portátil')
    expect(ficha).toContain('value="aprobar"')
    expect(ficha).not.toContain(p.estado)      // el estado y el reto son de la app: no se enseñan

    const { status, vuelta } = await aprobar(n, p.pagina)
    expect(status).toBe(303)
    expect(`${vuelta!.origin}${vuelta!.pathname}`).toBe(VUELTA)
    expect(vuelta!.searchParams.get('state')).toBe(p.estado)
    expect(vuelta!.searchParams.get('iss')).toBe(URL_FARO)
    const code = vuelta!.searchParams.get('code')!
    expect(code).toMatch(/^[\w-]{43}$/)

    const t = await canjear(f, { code, code_verifier: p.verificador })
    expect(t.status).toBe(200)
    expect(t.cuerpo).toMatchObject({ token_type: 'Bearer', expires_in: 600, usuario: { correo: 'ana@ejemplo.com' } })
    expect(String(t.cuerpo.refresh_token)).toMatch(/^[\w-]{43}$/)
    const s = uno<{ tipo: string; edicion: string; nombre: string }>(f.ctx.db, 'select tipo, edicion, nombre from sesiones where id = ?', (t.cuerpo.usuario as { sesion: string }).sesion)
    expect(s).toMatchObject({ tipo: 'dispositivo', edicion: 'esme-dev', nombre: 'portátil' })
    expect(avisos(f, 'ana@ejemplo.com')).toBe(1)
    // El token sirve: /v1/yo responde.
    const yo = await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t.cuerpo.access_token}` } })
    expect(yo.status).toBe(200)
    // Y el refresco rota como el de cualquier Esme.
    const r = await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: String(t.cuerpo.refresh_token) }))
    expect(r.status).toBe(200)
  })

  it('sin sesión en el navegador, entrar te devuelve a la ficha', async () => {
    const f = montar()
    const p = await pedir(f)
    const n = f.navegador()
    const r = await n.get(p.pagina)
    expect(r.status).toBe(303)
    const a = new URL(r.headers.get('location')!, URL_FARO)
    expect(a.pathname).toBe('/entrar')
    expect(a.searchParams.get('siguiente')).toBe(p.pagina)
    const ir = await n.entrarConCodigo(f, 'ana@ejemplo.com', p.pagina)
    expect(ir).toBe(p.pagina)
    expect(await texto(await n.get(ir!))).toContain('value="aprobar"')
    expect((await aprobar(n, p.pagina)).status).toBe(303)   // acaba de entrar: está en modo seguro
  })

  it('el canje no espera al correo de aviso: con el código ya gastado, un correo lento dejaría a la app sin sus tokens', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    const code = (await aprobar(n, p.pagina)).vuelta!.searchParams.get('code')!
    // Un servidor de correo que no contesta (la app deja de esperar a los 15 s y el código ya no vale otra vez).
    const intentos: string[] = []
    f.ctx.cartero = { enviar: (c) => { intentos.push(c.asunto); return new Promise<void>(() => {}) } }
    const t = await Promise.race([
      canjear(f, { code, code_verifier: p.verificador }),
      new Promise<never>((_, mal) => setTimeout(() => mal(new Error('el canje se quedó esperando al correo')), 2_000)),
    ])
    expect(t.status).toBe(200)
    expect(String(t.cuerpo.refresh_token)).toMatch(/^[\w-]{43}$/)
    expect(intentos).toEqual([expect.stringMatching(/nuevo inicio de sesión/i)])   // el aviso sale igual
  })

  it('el Faro dice cómo se entra así (RFC 8414)', async () => {
    const f = montar()
    const m = await (await f.pedir('/.well-known/oauth-authorization-server')).json() as Record<string, unknown>
    expect(m).toMatchObject({
      authorization_endpoint: `${URL_FARO}/autorizar`, pushed_authorization_request_endpoint: `${URL_FARO}/v1/autorizar`,
      require_pushed_authorization_requests: true, code_challenge_methods_supported: ['S256'], response_types_supported: ['code'],
      authorization_response_iss_parameter_supported: true,
    })
    expect(m.grant_types_supported).toEqual(expect.arrayContaining(['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:device_code']))
  })
})

describe('adónde puede volver el código: solo a un puerto de este mismo equipo', () => {
  it.each([
    'https://127.0.0.1:53682/esme/vuelta', 'http://localhost:53682/esme/vuelta', 'http://127.0.0.2:53682/esme/vuelta',
    'http://127.1:53682/esme/vuelta', 'http://[::1]:53682/esme/vuelta', 'http://127.0.0.1/esme/vuelta', 'http://127.0.0.1:80/esme/vuelta',
    'http://127.0.0.1:1023/esme/vuelta', 'http://127.0.0.1:65536/esme/vuelta', 'http://127.0.0.1:053682/esme/vuelta',
    'http://127.0.0.1:53682/otra', 'http://127.0.0.1:53682/esme/vuelta/', 'http://127.0.0.1:53682/esme/vuelta?x=1',
    'http://127.0.0.1:53682/esme/vuelta#x', 'http://ana@127.0.0.1:53682/esme/vuelta', 'http://127.0.0.1:53682@malo.example/esme/vuelta',
    'http://malo.example/esme/vuelta', 'HTTP://127.0.0.1:53682/esme/vuelta', '',
  ])('rechaza %s', async (vuelta) => {
    const f = montar()
    const p = await pedir(f, { redirect_uri: vuelta })
    expect(p.status).toBe(400)
    expect(p.cuerpo.error).toBe('invalid_request')
  })

  it('acepta cualquier puerto alto (RFC 8252 §7.3: la app coge el que el sistema le da)', async () => {
    const f = montar()
    for (const puerto of [1024, 49152, 65535]) expect((await pedir(f, { redirect_uri: `http://127.0.0.1:${puerto}/esme/vuelta` })).status).toBe(201)
  })

  it.each([
    [{ client_id: 'otra-app' }, /cliente/i], [{ code_challenge_method: 'plain' }, /S256/], [{ code_challenge: 'corto' }, /reto/i],
    [{ state: '' }, /estado/i], [{ state: 'a b' }, /estado/i], [{ edicion: 'esme-falsa' }, /edición/i], [{ sistema: 'amiga-68k' }, /sistema/i],
  ])('rechaza una petición mal hecha (%o)', async (extra, frase) => {
    const f = montar()
    const p = await pedir(f, extra as Record<string, string>)
    expect(p.status).toBe(400)
    expect(p.cuerpo.mensaje).toMatch(frase)
  })

  it('la página no se abre con una referencia que no existe ni sin el cliente', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    expect(await texto(await n.get('/autorizar?client_id=esme-escritorio&request_uri=urn:ietf:params:oauth:request_uri:inventada'))).toMatch(/ya no vale/i)
    expect(await texto(await n.get(p.pagina.replace('client_id=esme-escritorio', 'client_id=otra')))).toMatch(/ya no vale/i)
  })
})

describe('el código: una vez, poco tiempo y solo con su secreto', () => {
  async function aprobado() {
    const { f, n } = await dentro()
    const p = await pedir(f)
    const { vuelta } = await aprobar(n, p.pagina)
    return { f, n, p, code: vuelta!.searchParams.get('code')! }
  }

  it('sin el verificador correcto no vale, y queda quemado', async () => {
    const { f, p, code } = await aprobado()
    expect((await canjear(f, { code, code_verifier: pkce().verificador })).cuerpo.error).toBe('invalid_grant')
    expect((await canjear(f, { code, code_verifier: p.verificador })).cuerpo.error).toBe('invalid_grant')
    expect(avisos(f, 'ana@ejemplo.com')).toBe(0)
  })

  it('con otra vuelta u otro cliente no vale', async () => {
    const a = await aprobado()
    expect((await canjear(a.f, { code: a.code, code_verifier: a.p.verificador, redirect_uri: 'http://127.0.0.1:9999/esme/vuelta' })).cuerpo.error).toBe('invalid_grant')
    const b = await aprobado()
    expect((await canjear(b.f, { code: b.code, code_verifier: b.p.verificador, client_id: 'otra-app' })).status).toBe(400)
  })

  it('un verificador con forma rara ni se mira', async () => {
    const { f, p, code } = await aprobado()
    expect((await canjear(f, { code, code_verifier: 'corto' })).cuerpo.error).toBe('invalid_request')
    expect((await canjear(f, { code, code_verifier: p.verificador })).status).toBe(200)   // no lo quemó
  })

  it('usado dos veces: la segunda no vale y la sesión que dio la primera se cierra (RFC 6749 §4.1.2)', async () => {
    const { f, p, code } = await aprobado()
    const t = await canjear(f, { code, code_verifier: p.verificador })
    expect(t.status).toBe(200)
    expect((await canjear(f, { code, code_verifier: p.verificador })).cuerpo.error).toBe('invalid_grant')
    const r = await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: String(t.cuerpo.refresh_token) }))
    expect(r.status).toBe(400)
  })

  it('caduca a los 60 segundos', async () => {
    const { f, p, code } = await aprobado()
    f.avanzar(61_000)
    expect((await canjear(f, { code, code_verifier: p.verificador })).cuerpo.error).toBe('invalid_grant')
  })

  it('si la sesión web que lo aprobó se cierra antes de canjearlo, no vale', async () => {
    const { f, n, p, code } = await aprobado()
    expect((await n.formulario('/salir', {})).status).toBe(303)
    expect((await canjear(f, { code, code_verifier: p.verificador })).cuerpo.error).toBe('invalid_grant')
  })

  it('quitar los accesos de la cuenta anula lo aprobado y aún sin canjear', async () => {
    const { f, p, code } = await aprobado()
    const u = uno<{ id: string }>(f.ctx.db, `select id from usuarios where correo = 'ana@ejemplo.com'`)!
    quitarAccesos(f.ctx, u.id, u.id, null)
    expect((await canjear(f, { code, code_verifier: p.verificador })).cuerpo.error).toBe('invalid_grant')
  })
})

describe('en el navegador', () => {
  it('aprobar pide el modo seguro: con la sesión de hace rato, primero demuestras que eres tú', async () => {
    const { f, n } = await dentro()
    f.avanzar(11 * 60_000)
    const p = await pedir(f)
    const r = await n.formulario('/autorizar', { request_uri: p.cuerpo.request_uri, decision: 'aprobar' })
    expect(r.status).toBe(303)
    const a = new URL(r.headers.get('location')!, URL_FARO)
    expect(a.pathname).toBe('/reautenticar')
    expect(a.searchParams.get('siguiente')).toBe(p.pagina)
  })

  it('«Ahora no» vuelve a la app con access_denied y el código ya no sale', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    const r = await n.formulario('/autorizar', { request_uri: p.cuerpo.request_uri, decision: 'denegar' })
    expect(r.status).toBe(303)
    const v = new URL(r.headers.get('location')!)
    expect(`${v.origin}${v.pathname}`).toBe(VUELTA)
    expect(v.searchParams.get('error')).toBe('access_denied')
    expect(v.searchParams.get('state')).toBe(p.estado)
    expect(v.searchParams.get('code')).toBeNull()
    expect(await texto(await n.get(p.pagina))).toMatch(/ya no vale/i)
  })

  it('la referencia vale una vez y diez minutos', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    expect((await aprobar(n, p.pagina)).status).toBe(303)
    expect(await texto(await n.get(p.pagina))).toMatch(/ya no vale/i)
    expect((await aprobar(n, p.pagina)).status).toBe(410)
    const q = await pedir(f)
    f.avanzar(601_000)
    expect(await texto(await n.get(q.pagina))).toMatch(/ya no vale/i)
  })

  it('un formulario que llega de otro sitio no aprueba nada', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    const r = await n.formulario('/autorizar', { request_uri: p.cuerpo.request_uri, decision: 'aprobar' }, { origen: 'https://malo.example' })
    expect(r.status).toBe(403)
    expect(r.headers.get('location')).toBeNull()
  })

  it('solo la página de autorizar deja que su formulario vuelva a 127.0.0.1 (CSP form-action)', async () => {
    const { f, n } = await dentro()
    const p = await pedir(f)
    const csp = (await n.get(p.pagina)).headers.get('content-security-policy')!
    expect(csp).toMatch(/form-action 'self'[^;]* http:\/\/127\.0\.0\.1:\*/)
    expect(csp).toContain("frame-ancestors 'none'")
    expect((await n.get('/cuenta')).headers.get('content-security-policy')).not.toContain('127.0.0.1')
  })

  it('la página de después dice que vuelvas a Esme, también sin sesión', async () => {
    const f = montar()
    expect(await texto(await f.navegador().get('/conectado'))).toMatch(/vuelve a Esme/i)
    expect(await texto(await f.navegador().get('/conectado?fallo=1'))).toMatch(/no se pudo/i)
    const no = await texto(await f.navegador().get('/conectado?no=1'))
    expect(no).toMatch(/no has entrado/i)
    expect(no).not.toMatch(/ya has entrado|ya tiene tu cuenta/i)
  })

  it('pedir por detrás tiene su límite por IP', async () => {
    const f = montar()
    for (let i = 0; i < 10; i++) expect((await pedir(f, {}, '198.51.100.99')).status).toBe(201)
    expect((await pedir(f, {}, '198.51.100.99')).status).toBe(429)
  })
})

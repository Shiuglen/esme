// Las cuentas enlazadas (Google y GitHub). Enlazar una avisa por correo a la cuenta, se quita desde la cuenta en modo
// seguro, solo se enlaza con un formulario del propio Faro, la vuelta del proveedor no enseña texto de fuera y empezar
// tiene límite de ritmo. Cada prueba es un ataque de la revisión de seguridad del 31-oct convertido en prueba.
import { describe, expect, it } from 'vitest'
import { montar, URL_FARO, type Faro, type Navegador } from '../ayuda.ts'

const GITHUB = { FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }
type CuentaGithub = { id: number; login: string; correo?: string }

/** Un GitHub falso: cada `code` es una cuenta de GitHub (con su correo verificado, si lo tiene). */
function githubFalso(f: Faro, cuentas: Record<string, CuentaGithub>) {
  f.ctx.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
    if (u === 'https://github.com/login/oauth/access_token') return json({ access_token: `gho_${new URLSearchParams(String(init?.body)).get('code')}` })
    const cuenta = cuentas[new Headers(init?.headers).get('authorization')?.replace('Bearer gho_', '') ?? '']
    if (!cuenta) return new Response('{}', { status: 401 })
    if (u === 'https://api.github.com/user') return json({ id: cuenta.id, login: cuenta.login, name: cuenta.login })
    if (u === 'https://api.github.com/user/emails') return json(cuenta.correo ? [{ email: cuenta.correo, primary: true, verified: true }] : [])
    throw new Error(`fetch inesperado ${u}`)
  }) as typeof fetch
}

const ATACANTE: CuentaGithub = { id: 4242, login: 'atacante' }

/** Vuelve de GitHub con el `state` que el Faro mandó en `inicio` y el `code` de la cuenta elegida. */
async function volverDeGithub(n: Navegador, inicio: Response, code: string) {
  expect(inicio.headers.get('location')).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/)
  const state = new URL(inicio.headers.get('location')!).searchParams.get('state')!
  return n.get(`/entrar/github/vuelta?code=${code}&state=${state}`)
}

const enlazarGithub = async (n: Navegador, code: string) => volverDeGithub(n, await n.formulario('/cuenta/enlazar/github', {}), code)
const entrarConGithub = async (n: Navegador, code: string) => volverDeGithub(n, await n.get('/entrar/github'), code)
const identidades = (f: Faro) => f.ctx.db.prepare('select proveedor, sujeto, usuario_id from identidades').all() as { proveedor: string; sujeto: string; usuario_id: string }[]
const eventos = (f: Faro, evento: string) => f.ctx.db.prepare('select * from registro where evento = ?').all(evento) as { usuario_id: string; datos: string }[]
const avisosDeEnlace = (f: Faro, para: string) => f.cartero.buzon.filter((c) => c.para === para && /enlazad/i.test(c.asunto))

describe('cuentas enlazadas: enlazar avisa y se puede quitar', () => {
  it('el atacante que enlaza su GitHub en un rato de acceso ya no se queda dentro para siempre', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-atacante': ATACANTE })
    const victima = f.navegador('198.51.100.10')
    await victima.entrarConCodigo(f, 'victima@ejemplo.com')
    f.avanzar(60 * 60_000)

    // Un rato de acceso: el atacante lee un código del buzón y enlaza su GitHub (acaba de entrar: modo seguro).
    const atacante = f.navegador('203.0.113.66')
    await atacante.entrarConCodigo(f, 'victima@ejemplo.com')
    const antes = f.cartero.buzon.length
    expect((await enlazarGithub(atacante, 'cod-atacante')).headers.get('location')).toBe('/cuenta?aviso=enlazada#entrar')

    // La víctima recibe un aviso, como cuando se añade una passkey.
    const aviso = f.cartero.buzon.slice(antes).filter((c) => c.para === 'victima@ejemplo.com')
    expect(aviso).toHaveLength(1)
    expect(aviso[0].asunto).toMatch(/GitHub/)
    expect(aviso[0].texto).toContain(`${URL_FARO}/cuenta#entrar`)

    // Cierra las demás sesiones: el Faro le recuerda que las cuentas enlazadas siguen pudiendo entrar.
    f.avanzar(60 * 60_000)
    await victima.formulario('/salir', {})
    await victima.entrarConCodigo(f, 'victima@ejemplo.com')
    const cerrar = await victima.formulario('/cuenta/sesiones/cerrar-todas', {})
    expect(cerrar.headers.get('location')).toBe('/cuenta?aviso=sesiones-cerradas-enlazadas#entrar')
    const pagina = await (await victima.get(cerrar.headers.get('location')!)).text()
    expect(pagina).toContain('cuentas enlazadas')

    // Y la quita con su botón «Quitar».
    const quitar = pagina.match(/action="(\/cuenta\/enlazadas\/github\/[^"/]+\/quitar)"/)![1]
    expect((await victima.formulario(quitar, {})).headers.get('location')).toBe('/cuenta?aviso=enlace-quitado#entrar')
    expect(identidades(f)).toEqual([])
    expect(eventos(f, 'identidad_quitada')).toHaveLength(1)
    expect(JSON.parse(eventos(f, 'identidad_quitada')[0].datos)).toEqual({ proveedor: 'github' })

    // El atacante ya no entra con su GitHub.
    const otra = f.navegador('203.0.113.67')
    const r = await entrarConGithub(otra, 'cod-atacante')
    expect(r.status).toBe(409)
    expect(otra.cookies.has('faro_sesion')).toBe(false)
    // Y la víctima sigue entrando con su correo: quitar una cuenta enlazada nunca deja la cuenta sin entrada.
    expect(await f.navegador('198.51.100.11').entrarConCodigo(f, 'victima@ejemplo.com')).toBe('/cuenta')
  })

  it('entrar con GitHub con el mismo correo verificado enlaza la cuenta, y también avisa', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-ana': { id: 7, login: 'ana', correo: 'ana@ejemplo.com' } })
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'ana@ejemplo.com')
    const n = f.navegador('198.51.100.12')
    expect((await entrarConGithub(n, 'cod-ana')).headers.get('location')).toBe('/cuenta')
    expect(avisosDeEnlace(f, 'ana@ejemplo.com')).toHaveLength(1)
    // Volver a entrar con la misma cuenta de GitHub ya no enlaza nada: no hay más avisos.
    const ahora = f.cartero.buzon.length
    await entrarConGithub(f.navegador('198.51.100.12'), 'cod-ana')
    expect(f.cartero.buzon.slice(ahora).filter((c) => /enlazad/i.test(c.asunto))).toHaveLength(0)
  })

  it('una cuenta nueva que nace con GitHub no recibe un aviso de enlace', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-bea': { id: 8, login: 'bea', correo: 'bea@ejemplo.com' } })
    expect((await entrarConGithub(f.navegador(), 'cod-bea')).headers.get('location')).toBe('/cuenta')
    expect(avisosDeEnlace(f, 'bea@ejemplo.com')).toHaveLength(0)
  })

  it('quitar una cuenta enlazada pide el modo seguro', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-atacante': ATACANTE })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    await enlazarGithub(n, 'cod-atacante')
    f.avanzar(11 * 60_000)
    const r = await n.formulario('/cuenta/enlazadas/github/4242/quitar', {})
    expect(r.headers.get('location')).toMatch(/^\/reautenticar\?siguiente=/)
    expect(identidades(f)).toHaveLength(1)
  })

  it('nadie quita la cuenta enlazada de otra persona', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-ana': { id: 7, login: 'ana' } })
    const ana = f.navegador('198.51.100.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    await enlazarGithub(ana, 'cod-ana')
    const beto = f.navegador('198.51.100.20')
    await beto.entrarConCodigo(f, 'beto@ejemplo.com')
    expect((await beto.formulario('/cuenta/enlazadas/github/7/quitar', {})).status).toBe(303)
    expect(identidades(f)).toHaveLength(1)
    expect(eventos(f, 'identidad_quitada')).toHaveLength(0)
  })

  it('la cuenta sigue ofreciendo «Enlazar» después de enlazar, y cambiar el correo recuerda las enlazadas', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-ana': { id: 7, login: 'ana' } })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    await enlazarGithub(n, 'cod-ana')
    const html = await (await n.get('/cuenta')).text()
    expect(html).toContain('action="/cuenta/enlazar/github"')
    expect(html).toContain('action="/cuenta/enlazadas/github/7/quitar"')

    await n.formulario('/cuenta/correo', { nuevo: 'ana.nueva@ejemplo.com' })
    const r = await n.formulario('/cuenta/correo/confirmar', { codigo: f.codigoPara('ana.nueva@ejemplo.com') })
    expect(r.headers.get('location')).toBe('/cuenta?aviso=correo-enlazadas#entrar')
    expect(await (await n.get(r.headers.get('location')!)).text()).toContain('cuentas enlazadas')
  })

  it('sin cuentas enlazadas, cerrar las demás sesiones no habla de ellas', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/cuenta/sesiones/cerrar-todas', {})).headers.get('location')).toBe('/cuenta?aviso=sesiones-cerradas#sesiones')
  })
})

describe('enlazar solo con un formulario del propio Faro', () => {
  const ceremoniasOauth = (f: Faro) => f.ctx.db.prepare("select * from ceremonias where tipo like 'oauth-%'").all()

  it('ya no se enlaza con un GET (una navegación desde otro sitio no lo pone en marcha)', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const r = await n.pedir('/cuenta/enlazar/github', { headers: { 'sec-fetch-site': 'cross-site' } })
    expect(r.status).toBe(404)
    expect(ceremoniasOauth(f)).toHaveLength(0)
  })

  it('un POST de otro sitio, o sin Origin, se rechaza', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/cuenta/enlazar/github', {}, { origen: 'https://malo.example' })).status).toBe(403)
    expect((await n.pedir('/cuenta/enlazar/github', { method: 'POST', origen: null, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
    expect(ceremoniasOauth(f)).toHaveLength(0)
    const bien = await n.formulario('/cuenta/enlazar/github', {})
    expect(bien.status).toBe(303)
    expect(ceremoniasOauth(f)).toHaveLength(1)
  })

  it('empezar a enlazar no rompe un cambio de correo a medias (cada cosa con su cookie)', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/cuenta/correo', { nuevo: 'ana.nueva@ejemplo.com' })).status).toBe(303)
    expect((await n.formulario('/cuenta/enlazar/github', {})).status).toBe(303)
    const r = await n.formulario('/cuenta/correo/confirmar', { codigo: f.codigoPara('ana.nueva@ejemplo.com') })
    expect(r.headers.get('location')).toBe('/cuenta?aviso=correo#perfil')
  })
})

describe('la vuelta de Google o GitHub', () => {
  const TEXTO = 'Tu cuenta de Esme se ha bloqueado. Escribe tu código a soporte@esme-ayuda.example'

  it('sin el state de la entrada no enseña el ?error= que alguien puso en la dirección', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    await n.get('/entrar/github')
    const r = await n.get(`/entrar/github/vuelta?error=${encodeURIComponent(TEXTO)}`)
    const cuerpo = await r.text()
    expect(r.status).toBe(400)
    expect(cuerpo).not.toContain('soporte@esme-ayuda.example')
    expect(cuerpo).toContain('La respuesta no es de la entrada que empezaste.')
  })

  it('con el state bueno, un error del proveedor se dice con un texto fijo', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador()
    const state = (r: Response) => new URL(r.headers.get('location')!).searchParams.get('state')!
    const r1 = await n.get(`/entrar/github/vuelta?state=${state(await n.get('/entrar/github'))}&error=${encodeURIComponent(TEXTO)}`)
    const cuerpo = await r1.text()
    expect(cuerpo).not.toContain('soporte@esme-ayuda.example')
    expect(cuerpo).toContain('GitHub no completó la entrada. Vuelve a intentarlo.')
    // Con el state bueno, la respuesta es de esta entrada: se gasta aunque traiga un error.
    expect((f.ctx.db.prepare('select count(*) n from ceremonias').get() as { n: number }).n).toBe(0)
    const r2 = await n.get(`/entrar/github/vuelta?state=${state(await n.get('/entrar/github'))}&error=access_denied`)
    expect(await r2.text()).toContain('Cancelaste la entrada con GitHub.')
  })

  it('una vuelta sin el state bueno no corta la entrada que estaba en curso; con el state bueno, sí se gasta', async () => {
    const f = montar({ env: GITHUB })
    githubFalso(f, { 'cod-ana': { id: 7, login: 'ana', correo: 'ana@ejemplo.com' } })
    const n = f.navegador()
    const inicio = await n.get('/entrar/github')
    const cookie = n.cookies.get('faro_ceremonia')
    const vivas = () => (f.ctx.db.prepare("select count(*) n from ceremonias where tipo = 'oauth-github'").get() as { n: number }).n

    // Otra página navega la pestaña a la vuelta sin state, o con uno inventado: ni la ceremonia ni su cookie se pierden.
    expect((await n.get(`/entrar/github/vuelta?error=${encodeURIComponent(TEXTO)}`)).status).toBe(400)
    expect((await n.get('/entrar/github/vuelta?code=cod-ana&state=inventado')).status).toBe(400)
    expect(n.cookies.get('faro_ceremonia')).toBe(cookie)
    expect(vivas()).toBe(1)

    // La entrada de verdad sigue y termina.
    const r = await volverDeGithub(n, inicio, 'cod-ana')
    expect(r.status).toBe(303)
    expect(n.cookies.has('faro_sesion')).toBe(true)
    expect(n.cookies.has('faro_ceremonia')).toBe(false)
    expect(vivas()).toBe(0)

    // Con el state bueno la ceremonia se gastó: repetir la misma vuelta (con su cookie) ya no vale.
    n.cookies.set('faro_ceremonia', cookie!)
    const otra = await volverDeGithub(n, inicio, 'cod-ana')
    expect(otra.status).toBe(400)
    expect(await otra.text()).toContain('La entrada caducó')
  })
})

describe('empezar con Google o GitHub', () => {
  it('tiene límite de ritmo por IP: no se llenan las ceremonias desde un sitio', async () => {
    const f = montar({ env: GITHUB })
    const n = f.navegador('203.0.113.70')
    for (let i = 0; i < 30; i++) expect((await n.get('/entrar/github')).status).toBe(302)
    const r = await n.get('/entrar/github')
    expect(r.status).toBe(429)
    expect(await r.text()).toContain('Espera unos minutos')
    expect((f.ctx.db.prepare('select count(*) n from ceremonias').get() as { n: number }).n).toBe(30)
    // Otra IP sigue pudiendo.
    expect((await f.navegador('203.0.113.71').get('/entrar/github')).status).toBe(302)
  })

  it('barrer las ceremonias caducadas usa un índice (no recorre la tabla entera)', () => {
    const f = montar()
    const plan = f.ctx.db.prepare('explain query plan delete from ceremonias where expira_en < ?').all(1) as { detail: string }[]
    expect(plan.map((p) => p.detail).join(' ')).toMatch(/USING (COVERING )?INDEX/)
  })
})

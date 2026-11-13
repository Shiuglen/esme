// Un navegador de verdad (el Chromium de Playwright) contra un Faro escuchando de verdad. Las demás pruebas hablan con
// la app con app.request y ponen ellas las cabeceras, así que no ven lo que decide el navegador: qué Origin manda un
// formulario, qué deja hacer la CSP, qué pasa con una passkey de verdad. Por eso esta existe: el 2 nov de 2026, con
// Referrer-Policy: no-referrer, Chromium mandaba «Origin: null» en todos los formularios y nadie podía pedir un código
// desde /entrar. Todas las pruebas de app.request estaban en verde.
//
// Se lanza a propósito, porque necesita Playwright y su Chromium: FARO_NAVEGADOR=1 npm test.
import { createHash, randomBytes } from 'node:crypto'
import { createServer as createHttpServer } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { serve, type ServerType } from '@hono/node-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { montar, type Faro } from './ayuda.ts'

type Pw = typeof import('playwright')
const playwright = (): Pw | null => { try { return createRequire(import.meta.url)('playwright') as Pw } catch { return null } }

const libre = () => new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)) }) })

describe.skipIf(!process.env.FARO_NAVEGADOR)('con un navegador de verdad (FARO_NAVEGADOR)', () => {
  let f: Faro, servidor: ServerType, base: string
  let navegador: Awaited<ReturnType<Pw['chromium']['launch']>>

  beforeAll(async () => {
    const pw = playwright()
    if (!pw) throw new Error('FARO_NAVEGADOR pide Playwright con su Chromium (require("playwright")).')
    const puerto = await libre()
    base = `http://localhost:${puerto}`
    f = montar({ env: { FARO_URL: base }, config: { proxyConfiable: false } })
    servidor = serve({ fetch: f.app.fetch, port: puerto, hostname: '127.0.0.1' })
    navegador = await pw.chromium.launch()
  }, 60_000)

  afterAll(async () => {
    await navegador?.close()
    await new Promise((ok) => (servidor ? servidor.close(ok) : ok(null)))
  })

  it('entrar con código, añadir y renombrar una passkey, salir, volver con la passkey y conectar una Esme', async () => {
    const contexto = await navegador.newContext()
    const pagina = await contexto.newPage()
    const rechazos: string[] = []
    const errores: string[] = []
    pagina.on('response', (r) => { if (r.request().method() === 'POST' && r.status() === 403) rechazos.push(new URL(r.url()).pathname) })
    pagina.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()) })

    // 1. El código por correo, escrito a mano.
    await pagina.goto(`${base}/entrar`)
    await pagina.fill('input[name=correo]', 'ana@ejemplo.com')
    await Promise.all([pagina.waitForURL(/\/entrar\/codigo/), pagina.click('form[action="/entrar/correo"] button[type=submit]')])
    await pagina.fill('input[name=codigo]', f.codigoPara('ana@ejemplo.com'))
    await Promise.all([pagina.waitForURL(/\/cuenta/), pagina.click('form[action="/entrar/codigo"] button[type=submit]')])

    // 2. Una passkey de verdad, con el autenticador virtual de Chromium (WebAuthn por CDP).
    const cdp = await contexto.newCDPSession(pagina)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
    await Promise.all([pagina.waitForURL(/aviso=passkey/), pagina.click('[data-passkey=anadir]')])
    expect(await pagina.locator('form.renombrar input[name=nombre]').count()).toBe(1)

    // 3. Renombrarla (pide el modo seguro: recién entrada, lo está).
    await pagina.fill('form.renombrar input[name=nombre]', 'Portátil de casa')
    await Promise.all([pagina.waitForNavigation(), pagina.click('form.renombrar button')])
    expect(await pagina.locator('form.renombrar input[name=nombre]').inputValue()).toBe('Portátil de casa')
    expect(await pagina.locator('#actividad').innerText()).toContain('Portátil de casa')

    // 4. Conectar una Esme por el flujo de dispositivo, como lo hace la app.
    const pide = await fetch(`${base}/v1/dispositivo/codigo`, { method: 'POST', body: new URLSearchParams({ cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_navegador_01' }) })
    expect(pide.status).toBe(200)
    const codigo = await pide.json() as { device_code: string; user_code: string; verification_uri: string }
    // La persona escribe el código que le enseña su Esme (un enlace con el código puesto no basta para aprobar).
    await pagina.goto(codigo.verification_uri)
    await pagina.fill('form[action="/conectar"] input[name=codigo]', codigo.user_code)
    await Promise.all([pagina.waitForNavigation(), pagina.click('form[action="/conectar"] button[type=submit]')])
    await Promise.all([pagina.waitForNavigation(), pagina.click('button[name=decision][value=aprobar]')])
    const tokens = await fetch(`${base}/v1/dispositivo/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: codigo.device_code }) })
    expect(tokens.status, await tokens.clone().text()).toBe(200)
    const { access_token } = await tokens.json() as { access_token: string }
    const yo = await fetch(`${base}/v1/yo`, { headers: { authorization: `Bearer ${access_token}` } })
    expect(((await yo.json()) as { correo: string }).correo).toBe('ana@ejemplo.com')

    // 5. Salir y volver con la passkey, desde el botón de /entrar.
    await pagina.goto(`${base}/cuenta`)
    await Promise.all([pagina.waitForNavigation(), pagina.click('form.salir button')])
    expect(pagina.url()).not.toContain('/cuenta')
    // Con el autenticador virtual, el autorrelleno de passkeys (mediación condicional) puede entrar solo al cargar
    // /entrar; si no lo hace en un momento, se pulsa el botón. Las dos son formas de entrar con la passkey.
    await pagina.goto(`${base}/entrar`)
    const sola = await pagina.waitForURL(/\/cuenta/, { timeout: 3_000 }).then(() => true, () => false)
    if (!sola) await Promise.all([pagina.waitForURL(/\/cuenta/, { timeout: 10_000 }), pagina.click('[data-passkey=entrar]')])
    expect(pagina.url()).toContain('/cuenta')

    expect(rechazos, 'formularios rechazados por el Faro').toEqual([])
    expect(errores.filter((e) => /Content Security Policy|Refused/i.test(e)), 'la CSP bloqueó algo').toEqual([])
    await contexto.close()
  }, 60_000)

  it('entrar con un clic desde la app (PKCE): el formulario vuelve a 127.0.0.1 y la app canjea el código', async () => {
    // La vuelta de la app: un servidor de verdad en 127.0.0.1 que recoge el código y manda el navegador a /conectado.
    const vino: URL[] = []
    const vuelta = createHttpServer((pet, res) => {
      vino.push(new URL(pet.url ?? '/', 'http://127.0.0.1'))
      res.writeHead(303, { location: `${base}/conectado` }).end()
    })
    await new Promise<void>((ok) => vuelta.listen(0, '127.0.0.1', ok))
    const redirect_uri = `http://127.0.0.1:${(vuelta.address() as AddressInfo).port}/esme/vuelta`
    try {
      const verificador = randomBytes(32).toString('base64url')
      const reto = createHash('sha256').update(verificador).digest('base64url')
      const estado = randomBytes(32).toString('base64url')
      const par = await fetch(`${base}/v1/autorizar`, { method: 'POST', body: new URLSearchParams({ client_id: 'esme-escritorio', redirect_uri, code_challenge: reto, code_challenge_method: 'S256', state: estado, nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_navegador_02' }) })
      expect(par.status, await par.clone().text()).toBe(201)
      const { request_uri } = await par.json() as { request_uri: string }

      const contexto = await navegador.newContext()
      const pagina = await contexto.newPage()
      const errores: string[] = []
      pagina.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()) })
      // Sin sesión: la app abre la ficha, el Faro pide entrar y vuelve a ella.
      await pagina.goto(`${base}/autorizar?client_id=esme-escritorio&request_uri=${encodeURIComponent(request_uri)}`)
      await pagina.fill('input[name=correo]', 'bea@ejemplo.com')
      await Promise.all([pagina.waitForURL(/\/entrar\/codigo/), pagina.click('form[action="/entrar/correo"] button[type=submit]')])
      await pagina.fill('input[name=codigo]', f.codigoPara('bea@ejemplo.com'))
      await Promise.all([pagina.waitForURL(/\/autorizar/), pagina.click('form[action="/entrar/codigo"] button[type=submit]')])
      // Un clic: el navegador va a la vuelta de la app (la CSP lo deja solo aquí) y de ahí a /conectado.
      await Promise.all([pagina.waitForURL(/\/conectado/), pagina.click('button[name=decision][value=aprobar]')])
      expect(vino).toHaveLength(1)
      expect(vino[0].pathname).toBe('/esme/vuelta')
      expect(vino[0].searchParams.get('state')).toBe(estado)
      expect(vino[0].searchParams.get('iss')).toBe(base)
      const tokens = await fetch(`${base}/v1/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: 'esme-escritorio', redirect_uri, code: vino[0].searchParams.get('code')!, code_verifier: verificador }) })
      expect(tokens.status, await tokens.clone().text()).toBe(200)
      expect(((await tokens.json()) as { usuario: { correo: string } }).usuario.correo).toBe('bea@ejemplo.com')
      expect(await pagina.locator('main').innerText()).toMatch(/vuelve a Esme/i)
      expect(errores.filter((e) => /Content Security Policy|Refused/i.test(e)), 'la CSP bloqueó algo').toEqual([])
      await contexto.close()
    } finally {
      await new Promise((ok) => vuelta.close(ok))
    }
  }, 60_000)

  it('un formulario de otro sitio sigue sin llegar, también desde un navegador de verdad', async () => {
    const contexto = await navegador.newContext()
    const pagina = await contexto.newPage()
    // Una página «de otro sitio» (127.0.0.1 no es localhost para el navegador) que envía el formulario de /entrar.
    const otro = base.replace('localhost', '127.0.0.1')
    await pagina.route(`${otro}/malo`, (r) => r.fulfill({ contentType: 'text/html', body: `<form method="post" action="${base}/entrar/correo"><input name="correo" value="ana@ejemplo.com"><button>ir</button></form>` }))
    await pagina.goto(`${otro}/malo`)
    const [respuesta] = await Promise.all([pagina.waitForResponse((r) => r.url().endsWith('/entrar/correo')), pagina.click('button')])
    expect(respuesta.status()).toBe(403)
    await contexto.close()
  }, 30_000)
})

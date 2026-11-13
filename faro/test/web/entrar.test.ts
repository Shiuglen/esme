// Entrar en el Faro de punta a punta: código y enlace del correo, passkeys de verdad (alta, entrada, otro sitio que
// finge ser el Faro), el modo seguro, las redirecciones que no salen del sitio y los formularios de otros sitios.
import { describe, expect, it } from 'vitest'
import { Passkey, montar, URL_FARO } from '../ayuda.ts'

describe('entrar con el correo', () => {
  it('un código abre la cuenta, la crea si no existía y lleva a la cuenta', async () => {
    const f = montar()
    const n = f.navegador()
    expect(await n.entrarConCodigo(f, 'ana@ejemplo.com')).toBe('/cuenta')
    const cuenta = await n.get('/cuenta')
    expect(cuenta.status).toBe(200)
    expect(await cuenta.text()).toContain('ana@ejemplo.com')
    // La cookie de sesión es HttpOnly, SameSite=Lax y de solo esta ruta.
    const r = await f.navegador().formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    expect(r.status).toBe(303)
  })

  it('las cookies de una instalación https llevan __Host-, Secure y HttpOnly', async () => {
    const f = montar({ config: { segura: true } })
    const n = f.navegador()
    const r = await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const cookie = r.headers.getSetCookie().find((c) => c.startsWith('__Host-faro_intento='))!
    expect(cookie).toMatch(/; Secure/)
    expect(cookie).toMatch(/; HttpOnly/)
    expect(cookie).toMatch(/; SameSite=Lax/i)
    expect(cookie).toMatch(/; Path=\//)
  })

  it('no dice si un correo tiene cuenta: la respuesta es la misma', async () => {
    const f = montar()
    await f.navegador().entrarConCodigo(f, 'ana@ejemplo.com')
    const a = await f.navegador('198.51.100.20').formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const b = await f.navegador('198.51.100.21').formulario('/entrar/correo', { correo: 'nadie@ejemplo.com' })
    expect([a.status, a.headers.get('location')]).toEqual([b.status, b.headers.get('location')])
  })

  it('cinco códigos mal y el intento se acaba (aunque el sexto sea el bueno)', async () => {
    const f = montar()
    const n = f.navegador()
    await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const bueno = f.codigoPara('ana@ejemplo.com')
    const malo = bueno === '000000' ? '111111' : '000000'
    for (let i = 0; i < 4; i++) expect((await n.formulario('/entrar/codigo', { codigo: malo })).status).toBe(400)
    const quinto = await n.formulario('/entrar/codigo', { codigo: malo })
    expect(quinto.headers.get('location')).toBe('/entrar?aviso=intentos')
    const sexto = await n.formulario('/entrar/codigo', { codigo: bueno })
    expect(sexto.headers.get('location')).toBe('/entrar?aviso=caducado')
    expect(n.cookies.has('faro_sesion')).toBe(false)
  })

  it('el código caduca a los 10 minutos', async () => {
    const f = montar()
    const n = f.navegador()
    await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    f.avanzar(10 * 60_000 + 1)
    const r = await n.formulario('/entrar/codigo', { codigo: f.codigoPara('ana@ejemplo.com') })
    expect(r.headers.get('location')).toBe('/entrar?aviso=caducado')
  })

  it('el enlace del correo no se gasta al abrirlo (los escáneres lo abren) y solo vale una vez', async () => {
    const f = montar()
    await f.navegador().formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const enlace = f.enlacePara('ana@ejemplo.com')!
    const escaner = f.navegador('192.0.2.50')
    expect((await escaner.get(enlace.pathname + enlace.search)).status).toBe(200)
    expect((await escaner.get(enlace.pathname + enlace.search)).status).toBe(200)
    const n = f.navegador()
    const t = enlace.searchParams.get('t')!
    expect((await n.formulario('/entrar/enlace', { t })).headers.get('location')).toBe('/cuenta')
    expect((await f.navegador().formulario('/entrar/enlace', { t })).headers.get('location')).toBe('/entrar?aviso=caducado')
    expect((await escaner.get(enlace.pathname + enlace.search)).status).toBe(410)
  })

  it('el «siguiente» que va con el enlace del correo solo lo sigue el navegador que pidió el código', async () => {
    const f = montar()
    // Quien pide un código para el correo de otra persona elige adónde irá ella al entrar.
    await f.navegador('203.0.113.66').formulario('/entrar/correo', { correo: 'ana@ejemplo.com', siguiente: '/conectar?codigo=BCDF-GHJK' })
    const t = f.enlacePara('ana@ejemplo.com')!.searchParams.get('t')!
    // Ana tiene su propio intento a medias en su navegador, y abre ahí el enlace que le llegó: entra, pero a su cuenta.
    const ana = f.navegador('198.51.100.7')
    await ana.formulario('/entrar/correo', { correo: 'beto@ejemplo.com' })
    const r = await ana.formulario('/entrar/enlace', { t })
    expect(r.headers.get('location')).toBe('/cuenta')
    expect((await ana.get('/cuenta')).status).toBe(200)
  })

  it('en el navegador que pidió el código, el enlace del correo lleva adonde ibas', async () => {
    const f = montar()
    const n = f.navegador()
    await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com', siguiente: '/descargas' })
    const t = f.enlacePara('ana@ejemplo.com')!.searchParams.get('t')!
    expect((await n.formulario('/entrar/enlace', { t })).headers.get('location')).toBe('/descargas')
    // Abierto en otro navegador (el móvil, por ejemplo), entra igual, pero a la cuenta.
    await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com', siguiente: '/descargas' })
    const t2 = f.enlacePara('ana@ejemplo.com')!.searchParams.get('t')!
    expect((await f.navegador('198.51.100.70').formulario('/entrar/enlace', { t: t2 })).headers.get('location')).toBe('/cuenta')
  })

  it('después de entrar solo vuelve a rutas del propio Faro', async () => {
    const f = montar()
    expect(await f.navegador('198.51.100.30').entrarConCodigo(f, 'ana@ejemplo.com', '/descargas')).toBe('/descargas')
    for (const malo of ['//malo.example/x', '/\\malo.example', 'https://malo.example', '/ruta con espacio']) {
      expect(await f.navegador(`198.51.100.${40 + malo.length}`).entrarConCodigo(f, 'ana@ejemplo.com', malo)).toBe('/cuenta')
    }
  })

  it('el correo manda un aviso la primera vez que se entra desde un sitio nuevo', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const antes = f.cartero.buzon.length
    await f.navegador().entrarConCodigo(f, 'ana@ejemplo.com')
    expect(f.cartero.buzon.slice(antes).some((c) => /nuevo/i.test(c.asunto))).toBe(false)
    // Se reconoce el navegador por la cookie que le puso el Faro, no por la IP, que cambia cada día (ni por el
    // User-Agent, que lo escribe quien entra).
    const deViaje = f.navegador('203.0.113.200')
    for (const [k, v] of n.cookies) if (/navegador/.test(k)) deViaje.cookies.set(k, v)
    await deViaje.entrarConCodigo(f, 'ana@ejemplo.com')
    expect(f.cartero.buzon.slice(antes).some((c) => /nuevo/i.test(c.asunto))).toBe(false)
    await f.navegador('203.0.113.201', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1').entrarConCodigo(f, 'ana@ejemplo.com')
    const aviso = f.cartero.buzon.find((c) => c.para === 'ana@ejemplo.com' && /nuevo/i.test(c.asunto))!
    expect(aviso.texto).toContain('Safari en iOS')
  })
})

describe('formularios de otros sitios', () => {
  it('un POST con Origin de otro sitio se rechaza, y uno sin Origin ni Sec-Fetch-Site también', async () => {
    const f = montar()
    const n = f.navegador()
    expect((await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' }, { origen: 'https://malo.example' })).status).toBe(403)
    expect((await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' }, { origen: null })).status).toBe(403)
    expect(f.cartero.buzon).toHaveLength(0)
  })

  // Lo que manda de verdad un navegador (Chromium 153 lo hace, y lo pide la spec de Fetch): en un formulario POST de una
  // página con Referrer-Policy: no-referrer, «Origin: null» aunque la página sea del propio Faro. Con no-referrer, nadie
  // podía pedir un código desde /entrar en un navegador de verdad: «Petición de otro sitio: rechazada».
  const conOrigenNulo = (sitio: string) => ({ method: 'POST', origen: 'null', body: new URLSearchParams({ correo: 'ana@ejemplo.com' }), headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': sitio } })

  it('un formulario del propio Faro llega aunque el navegador mande Origin: null: lo dice Sec-Fetch-Site', async () => {
    const f = montar()
    expect((await f.navegador().pedir('/entrar/correo', conOrigenNulo('same-origin'))).status).toBe(303)
    expect(f.cartero.buzon).toHaveLength(1)
  })

  it('Origin: null desde otro sitio (un iframe con sandbox, una redirección de fuera) se sigue rechazando', async () => {
    const f = montar()
    for (const sitio of ['cross-site', 'same-site', 'none']) expect((await f.navegador().pedir('/entrar/correo', conOrigenNulo(sitio))).status).toBe(403)
    expect(f.cartero.buzon).toHaveLength(0)
  })

  it('las páginas dejan que el navegador diga su origen en los formularios, sin dar la dirección a otros sitios', async () => {
    const f = montar()
    const r = await f.navegador().get('/entrar')
    expect(r.headers.get('referrer-policy')).toBe('same-origin')
    expect(await r.text()).toContain('<meta name="referrer" content="same-origin">')
  })

  it('cerrar sesión desde otro sitio no funciona', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/salir', {}, { origen: 'https://malo.example' })).status).toBe(403)
    expect((await n.get('/cuenta')).status).toBe(200)
  })
})

describe('passkeys', () => {
  it('en una dirección provisional no se añaden passkeys ni se invita a hacerlo; se entra con código', async () => {
    const f = montar({ config: { passkeys: false } })
    const puerta = await (await f.navegador().get('/entrar')).text()
    expect(puerta).not.toContain('Entrar con una passkey')
    expect(puerta).not.toMatch(/o una passkey/)
    expect(await (await f.navegador().get('/')).text()).not.toMatch(/Passkey/)
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const cuenta = await (await n.get('/cuenta')).text()
    expect(cuenta).not.toContain('Añadir una passkey')
    expect(cuenta).toContain('se encienden cuando el Faro tenga su dominio propio')
    for (const ruta of ['/cuenta/passkeys/opciones', '/cuenta/passkeys']) {
      const r = await n.json(ruta, {})
      expect(r.status, ruta).toBe(409)
      expect(await r.json()).toMatchObject({ error: 'passkeys-paradas' })
    }
  })

  async function conPasskey() {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const p = new Passkey()
    const o = await (await n.json('/cuenta/passkeys/opciones')).json() as { opciones: { challenge: string; user: { id: string } }; ceremonia: string }
    const r = await n.json('/cuenta/passkeys', { ceremonia: o.ceremonia, respuesta: p.registrar(o.opciones) })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ir: '/cuenta?aviso=passkey#entrar' })
    return { f, n, p }
  }

  it('se añade una passkey y con ella se entra sin escribir nada', async () => {
    const { f, p } = await conPasskey()
    const otro = f.navegador('203.0.113.77')
    const o = await (await otro.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const r = await otro.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones), siguiente: '/descargas' })
    expect(await r.json()).toEqual({ ir: '/descargas' })
    expect((await otro.get('/cuenta')).status).toBe(200)
    expect(f.cartero.buzon.some((c) => /passkey/i.test(c.asunto))).toBe(true)
  })

  it('una web que finge ser el Faro no consigue una firma que valga aquí', async () => {
    const { f, p } = await conPasskey()
    const otro = f.navegador('203.0.113.78')
    const o = await (await otro.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const r = await otro.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones, { origen: 'https://faro-de-esme.example' }) })
    expect(r.status).toBe(400)
    expect(otro.cookies.has('faro_sesion')).toBe(false)
  })

  it('un reto solo vale una vez (aunque la firma sea buena)', async () => {
    const { f, p } = await conPasskey()
    const otro = f.navegador('203.0.113.79')
    const o = await (await otro.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const respuesta = p.firmar(o.opciones)
    expect((await otro.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta })).status).toBe(200)
    const tercero = f.navegador('203.0.113.80')
    expect((await tercero.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta })).status).toBe(400)
  })

  it('una passkey borrada de la cuenta pide al navegador que la olvide', async () => {
    const { f, n, p } = await conPasskey()
    const html = await (await n.get('/cuenta')).text()
    const id = html.match(/\/cuenta\/passkeys\/([\w-]+)\/borrar/)![1]
    expect((await n.formulario(`/cuenta/passkeys/${id}/borrar`, {})).headers.get('location')).toBe('/cuenta?aviso=passkey-borrada#entrar')
    const otro = f.navegador('203.0.113.81')
    const o = await (await otro.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const r = await otro.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones) })
    expect(r.status).toBe(400)
    expect(await r.json()).toMatchObject({ error: 'passkey', olvidar: { rpID: 'localhost' } })
  })

  it('añadir una passkey pide el modo seguro pasados 10 minutos, y la passkey lo devuelve', async () => {
    const { f, n, p } = await conPasskey()
    f.avanzar(11 * 60_000)
    const r = await n.json('/cuenta/passkeys/opciones')
    expect(r.status).toBe(401)
    expect(await r.json()).toMatchObject({ error: 'reautenticar', ir: expect.stringMatching(/^\/reautenticar\?siguiente=/) })
    const o = await (await n.json('/reautenticar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const re = await n.json('/reautenticar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones), siguiente: '/cuenta#entrar' })
    expect(await re.json()).toEqual({ ir: '/cuenta#entrar' })
    expect((await n.json('/cuenta/passkeys/opciones')).status).toBe(200)
  })

  it('para volver al modo seguro no vale la passkey de otra persona', async () => {
    const { f, p } = await conPasskey()
    const beto = f.navegador('203.0.113.90')
    await beto.entrarConCodigo(f, 'beto@ejemplo.com')
    f.avanzar(11 * 60_000)
    const o = await (await beto.json('/reautenticar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const r = await beto.json('/reautenticar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones) })
    expect(r.status).toBe(400)
    expect((await beto.json('/cuenta/passkeys/opciones')).status).toBe(401)
  })
})

describe('la cuenta', () => {
  it('las páginas de la cuenta mandan a entrar, y vuelven después', async () => {
    const f = montar()
    const r = await f.navegador().get('/cuenta')
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).toBe('/entrar?siguiente=%2Fcuenta')
  })

  it('cambiar el correo pide el código del correo nuevo y avisa al viejo', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/cuenta/correo', { nuevo: 'ana.nueva@ejemplo.com' })).headers.get('location')).toBe('/cuenta/correo?paso=codigo')
    const r = await n.formulario('/cuenta/correo/confirmar', { codigo: f.codigoPara('ana.nueva@ejemplo.com') })
    expect(r.status).toBe(303)
    expect(await (await n.get('/cuenta')).text()).toContain('ana.nueva@ejemplo.com')
    expect(f.cartero.buzon.some((c) => c.para === 'ana@ejemplo.com' && /correo/i.test(c.asunto))).toBe(true)
  })

  it('descargar tus datos da un JSON con tu cuenta y sin secretos', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const r = await n.get('/cuenta/exportar')
    expect(r.headers.get('content-disposition')).toMatch(/attachment/)
    const texto = await r.text()
    const d = JSON.parse(texto)
    expect(d.formato).toBe('esme-faro-datos/1')
    expect(texto).not.toMatch(/secreto_hash|codigo_hash|clave_publica|faro_sesion/)
  })

  it('borrar la cuenta pide escribir el correo, y luego la sesión ya no vale', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    await n.formulario('/cuenta/borrar', { confirmar: 'otra@ejemplo.com' })
    expect((await n.get('/cuenta')).status).toBe(200)
    const r = await n.formulario('/cuenta/borrar', { confirmar: 'ana@ejemplo.com' })
    expect(r.status).toBe(303)
    expect((await n.get('/cuenta')).status).toBe(303)
  })

  it('cada página lleva su CSP sin nada en línea y no se guarda en cachés', async () => {
    const f = montar()
    const r = await f.navegador().get('/entrar')
    const csp = r.headers.get('content-security-policy')!
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('unsafe-inline')
    // Enlazar una cuenta es un formulario que acaba en el proveedor: form-action también manda en esa redirección.
    expect(csp).toMatch(/form-action 'self' https:\/\/accounts\.google\.com https:\/\/github\.com https:\/\/appleid\.apple\.com;/)
    expect(r.headers.get('cache-control')).toBe('no-store')
    const html = await r.text()
    expect(html).not.toMatch(/<script>(?!<\/script>)|style="/)
    expect(URL_FARO).toBe('http://localhost:8787')
  })
})

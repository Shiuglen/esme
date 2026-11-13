// Entrar y enlazar con Google de punta a punta, con un Google falso (su token y sus llaves). La verificación final de
// la revisión de seguridad (1-nov) encontró que la vuelta de Google caía en la ruta que EMPIEZA la entrada: Hono no
// agrupaba la alternancia `{google|github}` y `/entrar/google/vuelta` casaba con `/entrar/:p`. Google devolvía a la
// vuelta, el Faro volvía a mandar a Google, y así sin fin. Las pruebas de antes solo usaban GitHub.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import { montar, type Faro, type Navegador } from '../ayuda.ts'

const AMBOS = { FARO_GOOGLE_ID: 'go-id', FARO_GOOGLE_SECRETO: 'go-secreto', FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }
type CuentaGoogle = { sub: string; correo: string; verificado?: boolean }

/** Un Google falso: cada `code` es una cuenta. Firma el id_token con su propia llave y con el nonce de la entrada. */
async function googleFalso(f: Faro, cuentas: Record<string, CuentaGoogle>) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  f.ctx.llavesGoogle = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] })
  const nonces = new Map<string, string>()
  f.ctx.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url) !== 'https://oauth2.googleapis.com/token') throw new Error(`fetch inesperado ${url}`)
    const code = new URLSearchParams(String(init?.body)).get('code') ?? ''
    const cuenta = cuentas[code]
    if (!cuenta) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
    const id_token = await new SignJWT({ email: cuenta.correo, email_verified: cuenta.verificado ?? true, name: 'Ana', nonce: nonces.get(code) })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer('https://accounts.google.com').setAudience('go-id')
      .setSubject(cuenta.sub).setIssuedAt(Math.floor(f.ahora / 1000)).setExpirationTime(Math.floor(f.ahora / 1000) + 3600).sign(privateKey)
    return new Response(JSON.stringify({ id_token }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  /** Lo que hace Google al volver: el code de la cuenta, el state y el nonce que el Faro le mandó en `inicio`. */
  return (n: Navegador, inicio: Response, code: string) => {
    expect([302, 303]).toContain(inicio.status)
    const a = new URL(inicio.headers.get('location')!)
    expect(a.origin + a.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    nonces.set(code, a.searchParams.get('nonce')!)
    return n.get(`/entrar/google/vuelta?code=${code}&state=${a.searchParams.get('state')}`)
  }
}

const vivas = (f: Faro, tipo: string) => (f.ctx.db.prepare('select count(*) n from ceremonias where tipo = ?').get(tipo) as { n: number }).n

describe('entrar con Google', () => {
  it('la vuelta de Google llega a la vuelta y la entrada termina (con Google y GitHub configurados)', async () => {
    const f = montar({ env: AMBOS })
    const volver = await googleFalso(f, { 'cod-ana': { sub: 'g-1', correo: 'ana@ejemplo.com' } })
    const n = f.navegador()
    const r = await volver(n, await n.get('/entrar/google?siguiente=/cuenta'), 'cod-ana')
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).not.toMatch(/accounts\.google\.com/)
    expect(n.cookies.has('faro_sesion')).toBe(true)
    expect(n.cookies.has('faro_ceremonia')).toBe(false)
    expect(vivas(f, 'oauth-google')).toBe(0)
  })

  it('una vuelta de Google sin su entrada no empieza otra ni manda a Google', async () => {
    const f = montar({ env: AMBOS })
    const r = await f.navegador().get('/entrar/google/vuelta?code=x&state=y')
    expect(r.status).toBe(400)
    expect(r.headers.get('location')).toBeNull()
    expect(vivas(f, 'oauth-google')).toBe(0)
  })

  it('enlazar Google desde la cuenta termina enlazado', async () => {
    const f = montar({ env: AMBOS })
    const volver = await googleFalso(f, { 'cod-ana': { sub: 'g-1', correo: 'otra@gmail.example' } })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const r = await volver(n, await n.formulario('/cuenta/enlazar/google', {}), 'cod-ana')
    expect(r.headers.get('location')).toBe('/cuenta?aviso=enlazada#entrar')
    expect(f.ctx.db.prepare("select sujeto from identidades where proveedor = 'google'").all()).toEqual([{ sujeto: 'g-1' }])
  })

  it('solo google y github son proveedores: lo que se les parece no es una ruta', async () => {
    const f = montar({ env: AMBOS })
    const n = f.navegador()
    for (const ruta of ['/entrar/googlexyz', '/entrar/xgithub', '/entrar/google/otra', '/entrar/github/vuelta/mas']) {
      expect((await n.get(ruta)).status, ruta).toBe(404)
    }
    expect(vivas(f, 'oauth-google') + vivas(f, 'oauth-github')).toBe(0)
  })

  it('la vuelta por la ruta del otro proveedor no corta la entrada en curso', async () => {
    const f = montar({ env: AMBOS })
    const volver = await googleFalso(f, { 'cod-ana': { sub: 'g-1', correo: 'ana@ejemplo.com' } })
    const n = f.navegador()
    const inicio = await n.get('/entrar/google')
    const cookie = n.cookies.get('faro_ceremonia')
    // Otra página navega la pestaña a la vuelta de GitHub (con un state cualquiera y un error): no es de esta entrada.
    expect((await n.get('/entrar/github/vuelta?state=cualquiera&error=access_denied')).status).toBe(400)
    expect(n.cookies.get('faro_ceremonia')).toBe(cookie)
    expect(vivas(f, 'oauth-google')).toBe(1)
    const r = await volver(n, inicio, 'cod-ana')
    expect(r.status).toBe(303)
    expect(n.cookies.has('faro_sesion')).toBe(true)
  })
})

describe('las acciones sobre una versión', () => {
  it('solo salida, detener y retirar: una ruta que empieza igual no llega a la acción', async () => {
    const f = montar()
    // Sin llave, la acción de verdad responde 401 (pide la llave); lo que no es una acción no llega a pedirla.
    expect((await f.pedir('/v1/versiones/v1/salida', { method: 'POST' })).status).toBe(401)
    expect((await f.pedir('/v1/versiones/v1/salida/mas', { method: 'POST' })).status).not.toBe(401)
    expect((await f.pedir('/v1/versiones/v1/salidax', { method: 'POST' })).status).not.toBe(401)
  })
})

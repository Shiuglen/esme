// Entrar con Apple de punta a punta, con un Apple falso: su autorización (que vuelve por un POST desde
// appleid.apple.com), su token (que exige un client_secret firmado con la llave .p8 del equipo) y su id_token.
//
// Lo delicado de Apple: pide `response_mode=form_post` para dar el nombre, así que la vuelta llega como un POST que viene
// de otro sitio. Ese POST no trae las cookies del Faro (son SameSite=Lax), ni debe hacer falta: el Faro solo lo convierte
// en un GET a sí mismo, que sí las trae y es donde se comprueba todo.
import { generateKeyPairSync, type KeyObject } from 'node:crypto'
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import { leerConfig } from '../../src/config.ts'
import { montar, URL_FARO, type Faro, type Navegador } from '../ayuda.ts'

const EQUIPO = 'EQUIPO1234', LLAVE_ID = 'LLAVE12345', SERVICIO = 'app.esme.faro'

/** Una llave .p8 de Apple (EC P-256, PKCS#8) y cómo va en faro.env: solo lo de dentro, en una línea. */
function llaveP8() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  return { pem, linea: pem.split('\n').filter((l) => l && !l.startsWith('-----')).join(''), publica: publicKey }
}

const P8 = llaveP8()
const APPLE = { FARO_APPLE_ID: SERVICIO, FARO_APPLE_EQUIPO: EQUIPO, FARO_APPLE_LLAVE_ID: LLAVE_ID, FARO_APPLE_LLAVE: P8.linea }
const TODOS = { ...APPLE, FARO_GOOGLE_ID: 'go-id', FARO_GOOGLE_SECRETO: 'go-secreto', FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }

type CuentaApple = { sub: string; correo?: string; verificado?: boolean | 'true' | 'false'; privado?: boolean; nonce?: string; iss?: string; aud?: string }

/** Un Apple falso. Cada `code` es una cuenta. Su /auth/token comprueba el client_secret contra la llave pública del .p8. */
async function appleFalso(f: Faro, cuentas: Record<string, CuentaApple>, publica: KeyObject = P8.publica) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  f.ctx.llavesApple = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'apple-1', alg: 'RS256' }] })
  const nonces = new Map<string, string>()
  const secretos: string[] = []
  f.ctx.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url) !== 'https://appleid.apple.com/auth/token') throw new Error(`fetch inesperado ${url}`)
    const b = new URLSearchParams(String(init?.body))
    secretos.push(b.get('client_secret') ?? '')
    try {
      const { protectedHeader } = await jwtVerify(b.get('client_secret') ?? '', publica, { issuer: EQUIPO, subject: SERVICIO, audience: 'https://appleid.apple.com', algorithms: ['ES256'], currentDate: new Date(f.ahora) })
      if (protectedHeader.kid !== LLAVE_ID) throw new Error('kid')
    } catch { return new Response(JSON.stringify({ error: 'invalid_client' }), { status: 400 }) }
    if (b.get('client_id') !== SERVICIO || b.get('grant_type') !== 'authorization_code' || b.get('redirect_uri') !== `${URL_FARO}/entrar/apple/vuelta`) {
      return new Response(JSON.stringify({ error: 'invalid_request' }), { status: 400 })
    }
    const code = b.get('code') ?? ''
    const cuenta = cuentas[code]
    if (!cuenta) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
    const t = Math.floor(f.ahora / 1000)
    const id_token = await new SignJWT({
      ...(cuenta.correo ? { email: cuenta.correo, email_verified: cuenta.verificado ?? 'true', is_private_email: cuenta.privado ? 'true' : 'false' } : {}),
      nonce: cuenta.nonce ?? nonces.get(code), nonce_supported: true,
    }).setProtectedHeader({ alg: 'RS256', kid: 'apple-1' }).setIssuer(cuenta.iss ?? 'https://appleid.apple.com').setAudience(cuenta.aud ?? SERVICIO)
      .setSubject(cuenta.sub).setIssuedAt(t).setExpirationTime(t + 600).sign(privateKey)
    return new Response(JSON.stringify({ access_token: 'a', token_type: 'Bearer', id_token }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch

  /** Lo que hace Apple al terminar: un POST (form_post) a la vuelta, desde su sitio y sin las cookies del Faro (Lax). */
  const volverPost = async (n: Navegador, inicio: Response, campos: Record<string, string>) => {
    expect(inicio.status).toBe(302)
    const a = new URL(inicio.headers.get('location')!)
    if (campos.code) nonces.set(campos.code, a.searchParams.get('nonce')!)
    const tarro = new Map(n.cookies)
    n.cookies.clear()
    try {
      return await n.formulario('/entrar/apple/vuelta', { state: a.searchParams.get('state')!, ...campos }, { origen: 'https://appleid.apple.com' })
    } finally { n.cookies = tarro }
  }
  /** El POST de Apple y el GET al que manda el Faro (este sí, con las cookies del navegador). */
  const volver = async (n: Navegador, inicio: Response, campos: Record<string, string>) => {
    const post = await volverPost(n, inicio, campos)
    expect(post.status).toBe(303)
    return n.get(post.headers.get('location')!)
  }
  return { volver, volverPost, secretos }
}

const usuario = (f: Faro, correo: string) => f.ctx.db.prepare('select id, nombre, correo from usuarios where correo = ?').get(correo) as { id: string; nombre: string; correo: string } | undefined

describe('entrar con Apple', () => {
  it('manda a Apple con form_post, nombre y correo, y un state y un nonce', async () => {
    const f = montar({ env: APPLE })
    const r = await f.navegador().get('/entrar/apple?siguiente=/cuenta')
    expect(r.status).toBe(302)
    const a = new URL(r.headers.get('location')!)
    expect(a.origin + a.pathname).toBe('https://appleid.apple.com/auth/authorize')
    expect(Object.fromEntries(a.searchParams)).toMatchObject({
      client_id: SERVICIO, redirect_uri: `${URL_FARO}/entrar/apple/vuelta`, response_type: 'code', response_mode: 'form_post', scope: 'name email',
    })
    expect(a.searchParams.get('state')).toMatch(/^[\w-]{20,}$/)
    expect(a.searchParams.get('nonce')).toMatch(/^[\w-]{20,}$/)
  })

  it('crea la cuenta con el correo verificado de Apple y el nombre que da la primera vez', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { 'cod-ana': { sub: '001.ana', correo: 'ana@ejemplo.com' } })
    const n = f.navegador()
    const r = await apple.volver(n, await n.get('/entrar/apple?siguiente=/cuenta'), {
      code: 'cod-ana', user: JSON.stringify({ name: { firstName: 'Ana', lastName: 'García' }, email: 'ana@ejemplo.com' }),
    })
    expect(r.status).toBe(303)
    expect(r.headers.get('location')).toBe('/cuenta')
    expect(n.cookies.has('faro_sesion')).toBe(true)
    expect(n.cookies.has('faro_ceremonia')).toBe(false)
    expect(usuario(f, 'ana@ejemplo.com')?.nombre).toBe('Ana García')
    expect(f.ctx.db.prepare("select sujeto from identidades where proveedor = 'apple'").all()).toEqual([{ sujeto: '001.ana' }])
    expect(f.ctx.db.prepare("select metodo from sesiones").all()).toEqual([{ metodo: 'apple' }])
  })

  it('el client_secret va firmado con la llave del equipo y caduca en minutos', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { 'cod-ana': { sub: '001.ana', correo: 'ana@ejemplo.com' } })
    const n = f.navegador()
    await apple.volver(n, await n.get('/entrar/apple'), { code: 'cod-ana' })
    const { payload } = await jwtVerify(apple.secretos[0], P8.publica, { currentDate: new Date(f.ahora) })
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(600)
  })

  it('con otra llave Apple no da el token y la entrada no termina', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { 'cod-ana': { sub: '001.ana', correo: 'ana@ejemplo.com' } }, llaveP8().publica)
    const n = f.navegador()
    const r = await apple.volver(n, await n.get('/entrar/apple'), { code: 'cod-ana' })
    expect(r.status).toBe(400)
    expect(await r.text()).toMatch(/No se pudo terminar la entrada con Apple/)
    expect(n.cookies.has('faro_sesion')).toBe(false)
  })

  it('la segunda vez (Apple ya no manda ni nombre ni correo en el formulario) entra en la misma cuenta', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { 'cod-1': { sub: '001.ana', correo: 'ana@ejemplo.com' }, 'cod-2': { sub: '001.ana' } })
    const n1 = f.navegador()
    await apple.volver(n1, await n1.get('/entrar/apple'), { code: 'cod-1', user: JSON.stringify({ name: { firstName: 'Ana' } }) })
    const n2 = f.navegador()
    const r = await apple.volver(n2, await n2.get('/entrar/apple'), { code: 'cod-2' })
    expect(r.status).toBe(303)
    expect(n2.cookies.has('faro_sesion')).toBe(true)
    expect((f.ctx.db.prepare('select count(*) n from usuarios').get() as { n: number }).n).toBe(1)
    expect(usuario(f, 'ana@ejemplo.com')?.nombre).toBe('Ana')
  })

  it('email_verified llega como texto («true») o como booleano: los dos valen; «false» no crea cuenta', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, {
      a: { sub: 's-a', correo: 'a@ejemplo.com', verificado: true },
      b: { sub: 's-b', correo: 'b@ejemplo.com', verificado: 'false' },
    })
    const n1 = f.navegador()
    expect((await apple.volver(n1, await n1.get('/entrar/apple'), { code: 'a' })).status).toBe(303)
    const n2 = f.navegador()
    const r = await apple.volver(n2, await n2.get('/entrar/apple'), { code: 'b' })
    expect(r.status).toBe(409)
    expect(usuario(f, 'b@ejemplo.com')).toBeUndefined()
  })

  it('el correo oculto de Apple (privaterelay) también vale para crear la cuenta', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { c: { sub: 's-c', correo: 'x7k2@privaterelay.appleid.com', privado: true } })
    const n = f.navegador()
    expect((await apple.volver(n, await n.get('/entrar/apple'), { code: 'c' })).status).toBe(303)
    expect(usuario(f, 'x7k2@privaterelay.appleid.com')).toBeDefined()
  })

  it('un nonce que no es el de esta entrada, otro emisor u otro destinatario: no entra', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, {
      nonce: { sub: 's', correo: 'a@ejemplo.com', nonce: 'otro-nonce' },
      iss: { sub: 's', correo: 'a@ejemplo.com', iss: 'https://appleid.apple.com.ejemplo' },
      aud: { sub: 's', correo: 'a@ejemplo.com', aud: 'otra.app' },
    })
    for (const code of ['nonce', 'iss', 'aud']) {
      const n = f.navegador()
      const r = await apple.volver(n, await n.get('/entrar/apple'), { code })
      expect(r.status, code).toBe(400)
      expect(n.cookies.has('faro_sesion'), code).toBe(false)
    }
    expect((f.ctx.db.prepare('select count(*) n from usuarios').get() as { n: number }).n).toBe(0)
  })

  it('si cancelas en Apple, lo dice con un texto fijo', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, {})
    const n = f.navegador()
    const r = await apple.volver(n, await n.get('/entrar/apple'), { error: 'user_cancelled_authorize' })
    expect(r.status).toBe(400)
    expect(await r.text()).toMatch(/Cancelaste la entrada con Apple/)
  })

  it('el POST de Apple solo se convierte en un GET a la vuelta: no lee cookies, no pone ninguna y no pasa nada más', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, {})
    const n = f.navegador()
    const r = await apple.volverPost(n, await n.get('/entrar/apple'), {
      code: 'c'.repeat(40), nombre: 'no-viene-de-apple', otra: 'cosa', user: JSON.stringify({ name: { firstName: 'Ana', lastName: 'López' } }),
    })
    expect(r.status).toBe(303)
    expect(r.headers.getSetCookie()).toEqual([])
    const ir = new URL(r.headers.get('location')!, URL_FARO)
    expect(ir.pathname).toBe('/entrar/apple/vuelta')
    expect([...ir.searchParams.keys()].sort()).toEqual(['code', 'nombre', 'state'])
    expect(ir.searchParams.get('nombre')).toBe('Ana López')
    // Lo que no cabe en lo que manda Apple no viaja.
    const largo = await apple.volverPost(n, await n.get('/entrar/apple'), { code: 'x'.repeat(5000), user: '{"name":{"firstName":"' + 'A'.repeat(500) + '"}}' })
    const ir2 = new URL(largo.headers.get('location')!, URL_FARO)
    expect(ir2.searchParams.has('code')).toBe(false)
    expect(ir2.searchParams.get('nombre')!.length).toBeLessThanOrEqual(80)
  })

  it('el resto de POST de otro sitio se siguen rechazando (también desde Apple)', async () => {
    const f = montar({ env: APPLE })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.formulario('/salir', {}, { origen: 'https://appleid.apple.com' })).status).toBe(403)
    expect((await n.formulario('/entrar/correo', { correo: 'b@ejemplo.com' }, { origen: 'https://appleid.apple.com' })).status).toBe(403)
    expect((await n.formulario('/entrar/google/vuelta', {}, { origen: 'https://appleid.apple.com' })).status).toBe(403)
  })

  it('una vuelta sin su entrada no empieza otra ni manda a Apple', async () => {
    const f = montar({ env: APPLE })
    const r = await f.navegador().get('/entrar/apple/vuelta?code=x&state=y')
    expect(r.status).toBe(400)
    expect(r.headers.get('location')).toBeNull()
  })

  it('sin Apple configurado, la vuelta de Apple no es una ruta y el botón no sale', async () => {
    const f = montar()
    const n = f.navegador()
    expect((await n.get('/entrar/apple')).status).toBe(303)
    expect(await (await n.get('/entrar')).text()).not.toMatch(/Apple/)
    // Y su POST vuelve a ser uno más: de otro sitio, rechazado.
    expect((await n.formulario('/entrar/apple/vuelta', { code: 'x', state: 'y' }, { origen: 'https://appleid.apple.com' })).status).toBe(403)
  })

  it('enlazar Apple desde la cuenta termina enlazado', async () => {
    const f = montar({ env: APPLE })
    const apple = await appleFalso(f, { 'cod-ana': { sub: '001.otra', correo: 'otra@privaterelay.appleid.com', privado: true } })
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const inicio = await n.formulario('/cuenta/enlazar/apple', {})
    expect(inicio.status).toBe(303)
    const r = await apple.volver(n, new Response(null, { status: 302, headers: { location: inicio.headers.get('location')! } }), { code: 'cod-ana' })
    expect(r.headers.get('location')).toBe('/cuenta?aviso=enlazada#entrar')
    expect(f.ctx.db.prepare("select sujeto from identidades where proveedor = 'apple'").all()).toEqual([{ sujeto: '001.otra' }])
    // Y se puede quitar.
    expect(await (await n.get('/cuenta')).text()).toMatch(/Apple/)
  })

  it('la puerta ofrece Google, Apple y GitHub, cada uno con «Continuar con …»', async () => {
    const f = montar({ env: TODOS })
    const pagina = await (await f.navegador().get('/entrar')).text()
    const orden = ['Continuar con Google', 'Continuar con Apple', 'Continuar con GitHub'].map((t) => pagina.indexOf(t))
    expect(orden.every((i) => i > 0)).toBe(true)
    expect([...orden].sort((a, b) => a - b)).toEqual(orden)
  })
})

describe('la configuración de Apple', () => {
  const base = { FARO_URL: 'http://localhost:8787', FARO_DATOS: '/tmp/faro-config-prueba' }

  it('con las cuatro piezas hay Apple; sin ninguna, no; con una que falte, no arranca y dice cuál', () => {
    expect(leerConfig({ ...base, ...APPLE }).apple).toMatchObject({ id: SERVICIO, equipo: EQUIPO, llaveId: LLAVE_ID })
    expect(leerConfig(base).apple).toBeNull()
    expect(() => leerConfig({ ...base, ...APPLE, FARO_APPLE_EQUIPO: '' })).toThrow(/FARO_APPLE_EQUIPO/)
    expect(() => leerConfig({ ...base, FARO_APPLE_ID: SERVICIO })).toThrow(/FARO_APPLE_LLAVE/)
  })

  it('la llave vale en una línea, como el .p8 entero o con \\n escritos; otra cosa no arranca', () => {
    expect(leerConfig({ ...base, ...APPLE, FARO_APPLE_LLAVE: P8.pem }).apple).not.toBeNull()
    expect(leerConfig({ ...base, ...APPLE, FARO_APPLE_LLAVE: P8.pem.replace(/\n/g, '\\n') }).apple).not.toBeNull()
    expect(() => leerConfig({ ...base, ...APPLE, FARO_APPLE_LLAVE: 'no-es-una-llave' })).toThrow(/FARO_APPLE_LLAVE/)
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    expect(() => leerConfig({ ...base, ...APPLE, FARO_APPLE_LLAVE: rsa })).toThrow(/P-256/)
  })

  it('el equipo y el id de la llave son los de Apple (10 letras o cifras)', () => {
    expect(() => leerConfig({ ...base, ...APPLE, FARO_APPLE_EQUIPO: 'equipo' })).toThrow(/FARO_APPLE_EQUIPO/)
    expect(() => leerConfig({ ...base, ...APPLE, FARO_APPLE_LLAVE_ID: 'AuthKey_X.p8' })).toThrow(/FARO_APPLE_LLAVE_ID/)
  })

  it('la llave no se cuela al mostrar la configuración', () => {
    const c = leerConfig({ ...base, ...APPLE })
    expect(JSON.stringify(c)).not.toContain(P8.linea.slice(20, 60))
  })

  it('Google o GitHub a medias (el id sin el secreto) tampoco arranca en silencio', () => {
    expect(() => leerConfig({ ...base, FARO_GOOGLE_ID: 'go-id' })).toThrow(/FARO_GOOGLE_SECRETO/)
    expect(() => leerConfig({ ...base, FARO_GITHUB_SECRETO: 'x' })).toThrow(/FARO_GITHUB_ID/)
    expect(leerConfig({ ...base, FARO_GOOGLE_ID: '', FARO_GOOGLE_SECRETO: '' }).google).toBeNull()
  })
})

describe('la verificación del dominio que pide Apple', () => {
  it('si el fichero de Apple está en la carpeta de datos, se sirve tal cual; si no, no existe', async () => {
    const { writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const f = montar({ env: APPLE })
    const ruta = '/.well-known/apple-developer-domain-association.txt'
    expect((await f.pedir(ruta)).status).toBe(404)
    writeFileSync(join(f.datos, 'apple-developer-domain-association.txt'), 'MIIabc-lo-que-da-apple')
    const r = await f.pedir(ruta)
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/^text\/plain/)
    expect(await r.text()).toBe('MIIabc-lo-que-da-apple')
  })
})

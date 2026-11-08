// Lo que habla la app de escritorio con el Faro: conectar Esme (RFC 8628), sus tokens y su refresco que rota, las
// actualizaciones con salida escalonada y firma, el feed de electron-updater, las descargas por rangos y quién ve qué
// canal (Esme Dev solo el equipo).
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createLocalJWKSet, jwtVerify } from 'jose'
import { describe, expect, it } from 'vitest'
import { crearLlave } from '../../src/cuentas/llaves-api.ts'
import { GRACIA_REFRESCO_MS } from '../../src/cuentas/sesiones.ts'
import { cambiarPapel, porCorreo } from '../../src/cuentas/usuarios.ts'
import { canonico } from '../../src/nucleo/canonico.ts'
import { firmarManifiesto, idLlave, leerManifiesto, sha256Hex, type Manifiesto } from '../../src/nucleo/manifiesto.ts'
import { cubo, versionesDe } from '../../src/versiones/versiones.ts'
import { llaveDeVersiones, montar, type Faro, Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'

/** Conecta una Esme de punta a punta: la app pide código, la persona lo aprueba en el navegador, la app recoge. */
async function conectar(f: Faro, n: Navegador, datos: Record<string, string> = {}) {
  const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01', ...datos }))).json() as Record<string, string>
  // La persona escribe el código que ve en su Esme (un enlace con el código puesto no basta).
  const pagina = await n.formulario('/conectar', { codigo: pedido.user_code })
  expect(await pagina.text()).toContain('portátil')
  expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(200)
  f.avanzar(5_000)
  const r = await f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: pedido.device_code }))
  expect(r.status).toBe(200)
  return await r.json() as { access_token: string; refresh_token: string; expires_in: number; usuario: { correo: string; canales: { producto: string; canal: string }[] } }
}

describe('conectar Esme (RFC 8628)', () => {
  it('pendiente, más despacio, aprobado: tokens EdDSA que cualquiera comprueba con el JWKS', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio', nombre: 'portátil' }))).json() as Record<string, string | number>
    expect(pedido.user_code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/)
    expect(pedido.verification_uri_complete).toBe(`http://localhost:8787/conectar?codigo=${pedido.user_code}`)
    const sondeo = () => f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: String(pedido.device_code) }))
    expect(await (await sondeo()).json()).toMatchObject({ error: 'authorization_pending' })
    expect(await (await sondeo()).json()).toMatchObject({ error: 'slow_down' })
    const escrito = String(pedido.user_code).toLowerCase().replace('-', ' ')
    await n.formulario('/conectar', { codigo: escrito })
    await n.formulario('/conectar', { codigo: escrito, decision: 'aprobar' })
    f.avanzar(10_001)
    const t = await (await sondeo()).json() as { access_token: string; refresh_token: string; usuario: { correo: string } }
    expect(t.usuario.correo).toBe('ana@ejemplo.com')
    const jwks = createLocalJWKSet(await (await f.pedir('/.well-known/jwks.json')).json())
    const { payload, protectedHeader } = await jwtVerify(t.access_token, jwks, { issuer: 'http://localhost:8787', audience: 'esme', currentDate: new Date(f.ahora) })
    expect(protectedHeader).toMatchObject({ alg: 'EdDSA', typ: 'at+jwt' })
    expect(payload).toMatchObject({ papel: 'usuario', canales: [{ producto: 'esme', canal: 'estable' }] })
    // El código ya se canjeó: no sirve dos veces.
    f.avanzar(10_001)
    expect(await (await sondeo()).json()).toMatchObject({ error: 'invalid_grant' })
    const yo = await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t.access_token}` } })
    expect(await yo.json()).toMatchObject({ correo: 'ana@ejemplo.com' })
  })

  it('recoger los tokens no espera al correo de aviso: un correo lento dejaría a la app sin ellos', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const intentos: string[] = []
    f.ctx.cartero = { enviar: (c) => { intentos.push(c.asunto); return new Promise<void>(() => {}) } }
    const t = await Promise.race([
      conectar(f, n),
      new Promise<never>((_, mal) => setTimeout(() => mal(new Error('recoger los tokens se quedó esperando al correo')), 2_000)),
    ])
    expect(t.refresh_token).toMatch(/^[\w-]{43}$/)
    expect(intentos).toEqual([expect.stringMatching(/nuevo inicio de sesión/i)])
  })

  it('aprobar pide el modo seguro; rechazar no, y la app recibe access_denied', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    f.avanzar(11 * 60_000)
    const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio' }))).json() as Record<string, string>
    const aprobar = await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })
    expect(aprobar.headers.get('location')).toBe(`/reautenticar?siguiente=${encodeURIComponent(`/conectar?codigo=${pedido.user_code}`)}`)
    expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'denegar' })).status).toBe(200)
    expect(await (await f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: pedido.device_code }))).json()).toMatchObject({ error: 'access_denied' })
  })

  it('un cliente desconocido no pide códigos, y el código caduca a los 10 minutos', async () => {
    const f = montar()
    expect((await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'otro' }))).status).toBe(400)
    const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio' }))).json() as Record<string, string>
    f.avanzar(600_001)
    expect(await (await f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: pedido.device_code }))).json()).toMatchObject({ error: 'expired_token' })
  })

  it('el refresco rota; reusar uno viejo cierra la sesión entera (alguien lo copió)', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t1 = await conectar(f, n)
    const t2 = await (await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: t1.refresh_token }))).json() as { refresh_token: string; access_token: string }
    expect(t2.refresh_token).not.toBe(t1.refresh_token)
    f.avanzar(GRACIA_REFRESCO_MS + 1)
    const robado = await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: t1.refresh_token }))
    expect(await robado.json()).toMatchObject({ error: 'invalid_grant', mensaje: expect.stringMatching(/ya se había usado/) })
    expect(await (await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: t2.refresh_token }))).json()).toMatchObject({ error: 'invalid_grant' })
    // Y el token de acceso de esa sesión deja de valer al momento (el Faro mira la sesión en cada petición).
    expect((await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t2.access_token}` } })).status).toBe(401)
  })

  it('si la respuesta del refresco se pierde, repetirlo enseguida no desconecta (y lo descartado sigue vigilado)', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t1 = await conectar(f, n)
    const refrescar = (rt: string) => f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: rt }))
    // La app manda t1, el Faro rota a t2… y la respuesta no llega (la red se cortó). La app reintenta con t1.
    const perdido = await (await refrescar(t1.refresh_token)).json() as { refresh_token: string }
    f.avanzar(5_000)
    const r = await refrescar(t1.refresh_token)
    expect(r.status).toBe(200)
    const t3 = await r.json() as { refresh_token: string; access_token: string }
    expect(t3.refresh_token).not.toBe(perdido.refresh_token)
    expect((await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t3.access_token}` } })).status).toBe(200)
    // Si el que se «perdió» aparece después, es que lo tenía otro: la sesión entera se cierra.
    expect(await (await refrescar(perdido.refresh_token)).json()).toMatchObject({ error: 'invalid_grant', mensaje: expect.stringMatching(/ya se había usado/) })
    expect(await (await refrescar(t3.refresh_token)).json()).toMatchObject({ error: 'invalid_grant' })
  })

  it('la gracia del refresco no se alarga reintentando: cuenta desde el primer cambio', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t1 = await conectar(f, n)
    const refrescar = (rt: string) => f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: rt }))
    await refrescar(t1.refresh_token)
    f.avanzar(GRACIA_REFRESCO_MS - 5_000)
    expect((await refrescar(t1.refresh_token)).status).toBe(200)
    f.avanzar(10_000)
    expect(await (await refrescar(t1.refresh_token)).json()).toMatchObject({ error: 'invalid_grant', mensaje: expect.stringMatching(/ya se había usado/) })
  })

  it('cerrar la Esme desde la web la desconecta', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t = await conectar(f, n)
    const html = await (await n.get('/cuenta')).text()
    const id = [...html.matchAll(/\/cuenta\/sesiones\/([\w-]+)\/cerrar/g)].map((m) => m[1])
    for (const s of id) await n.formulario(`/cuenta/sesiones/${s}/cerrar`, {})
    expect((await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(401)
  })

  it('un token caducado o de otra llave no vale', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    const t = await conectar(f, n)
    f.avanzar(600_000 + 30_000 + 1) // 10 minutos de vida y 30 s de margen para relojes desajustados
    expect((await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(401)
    const { privateKey } = generateKeyPairSync('ed25519')
    const [cab, cuerpo] = t.access_token.split('.')
    const { sign } = await import('node:crypto')
    const falso = `${cab}.${cuerpo}.${sign(null, Buffer.from(`${cab}.${cuerpo}`), privateKey).toString('base64url')}`
    expect((await f.pedir('/v1/yo', { headers: { authorization: `Bearer ${falso}` } })).status).toBe(401)
  })
})

// ——— Versiones ———

const instalador = (texto: string) => Buffer.from(texto.repeat(2000))
const sha512 = (b: Buffer) => createHash('sha512').update(b).digest('base64')

function publicable(f: Faro, llaves: { privada: string; publica: string }, o: { producto?: 'esme' | 'esme-dev'; canal?: 'estable' | 'beta' | 'dev'; version: string; serie: number }) {
  const ficheros = { 'Esme-x.AppImage': instalador(`linux ${o.version} `), 'Esme-x.exe': instalador(`windows ${o.version} `) }
  // Como los llama electron-builder: los de Esme Dev empiezan por «Esme-Dev-» (electron-builder.dev.yml).
  const pre = o.producto === 'esme-dev' ? 'Esme-Dev' : 'Esme'
  const notas = `- Novedades de la ${o.version}`
  const m: Manifiesto = {
    formato: 'esme-version/1', producto: o.producto ?? 'esme', canal: o.canal ?? 'estable', version: o.version, serie: o.serie,
    emitido: new Date(f.ahora).toISOString(), llave: idLlave(llaves.publica), notas_sha256: sha256Hex(notas),
    ficheros: [
      { nombre: `${pre}-${o.version}.AppImage`, sistema: 'linux-x64', sha512: sha512(ficheros['Esme-x.AppImage']), tamano: ficheros['Esme-x.AppImage'].length },
      { nombre: `${pre}-${o.version}.exe`, sistema: 'win-x64', sha512: sha512(ficheros['Esme-x.exe']), tamano: ficheros['Esme-x.exe'].length },
    ],
  }
  const { texto, firma } = firmarManifiesto(m, llaves.privada)
  return { texto, firma, notas, datos: { [`${pre}-${o.version}.AppImage`]: ficheros['Esme-x.AppImage'], [`${pre}-${o.version}.exe`]: ficheros['Esme-x.exe'] } }
}

async function publicar(f: Faro, llave: string, p: ReturnType<typeof publicable>, porcentaje: number) {
  const auth = { authorization: `Bearer ${llave}` }
  const r = await f.pedir('/v1/versiones', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ manifiesto: p.texto, firma: p.firma, notas: p.notas }) })
  expect(r.status).toBe(201)
  const { id, faltan } = await r.json() as { id: string; faltan: string[] }
  expect(faltan).toHaveLength(2)
  for (const [nombre, cuerpo] of Object.entries(p.datos)) {
    const s = await f.pedir(`/v1/versiones/${id}/ficheros/${encodeURIComponent(nombre)}`, { method: 'PUT', headers: auth, body: cuerpo })
    expect(s.status).toBe(200)
  }
  const salida = await f.pedir(`/v1/versiones/${id}/salida`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ porcentaje }) })
  expect(salida.status).toBe(200)
  return id
}

function conVersiones() {
  const llaves = llaveDeVersiones()
  const f = montar({ config: { llavesVersiones: [llaves.publica] } })
  const { llave } = crearLlave(f.ctx, 'CI', null, null)
  return { f, llaves, llave }
}

/** Cada instalación desde su propia IP (como en la vida real), para no chocar con el límite por IP. */
const ipDe = (inst: string) => { const h = createHash('sha256').update(inst).digest(); return `10.${h[0]}.${h[1]}.${h[2]}` }

const comprobar = (f: Faro, instalacion: string, version = '0.1.0', o: { producto?: string; canal?: string; token?: string; sistema?: string } = {}) =>
  f.pedir(`/v1/actualizaciones/${o.producto ?? 'esme'}/${o.canal ?? 'estable'}?sistema=${o.sistema ?? 'linux-x64'}&version=${version}&instalacion=${instalacion}`,
    { headers: o.token ? { authorization: `Bearer ${o.token}` } : {}, ip: ipDe(instalacion) })

describe('versiones firmadas', () => {
  it('la salida escalonada llega a quien le toca, siempre al mismo, y lo que llega va firmado', async () => {
    const { f, llaves, llave } = conVersiones()
    await publicar(f, llave, publicable(f, llaves, { version: '0.2.0', serie: 1 }), 30)
    const instalaciones = Array.from({ length: 300 }, (_, i) => `inst_${String(i).padStart(4, '0')}_x`)
    let reciben = 0
    for (const inst of instalaciones) {
      const r = await comprobar(f, inst)
      const toca = cubo(inst, '0.2.0') < 30
      expect(r.status).toBe(toca ? 200 : 204)
      if (r.status === 200) {
        reciben++
        const d = await r.json() as { manifiesto: string; firma: string; fichero: { nombre: string; url: string } }
        // La app comprueba la firma con su llave (la de dentro del instalador), no con lo que diga el Faro.
        expect(leerManifiesto(d.manifiesto, d.firma, [llaves.publica]).ok).toBe(true)
        expect(d.fichero.nombre).toBe('Esme-0.2.0.AppImage')
      }
    }
    expect(reciben).toBeGreaterThan(60)
    expect(reciben).toBeLessThan(120)
    // Quien ya la tiene no recibe nada.
    expect((await comprobar(f, instalaciones[0], '0.2.0')).status).toBe(204)
  })

  it('detener frena a los que no la tienen; al 100 % la recibe todo el mundo', async () => {
    const { f, llaves, llave } = conVersiones()
    const id = await publicar(f, llave, publicable(f, llaves, { version: '0.2.0', serie: 1 }), 100)
    expect((await comprobar(f, 'inst_alguien_1')).status).toBe(200)
    const auth = { authorization: `Bearer ${llave}` }
    expect((await f.pedir(`/v1/versiones/${id}/detener`, { method: 'POST', headers: auth })).status).toBe(200)
    expect((await comprobar(f, 'inst_alguien_1')).status).toBe(204)
  })

  it('no entra una versión con firma mala, con notas cambiadas, ni más vieja que la que hay', async () => {
    const { f, llaves, llave } = conVersiones()
    const auth = { authorization: `Bearer ${llave}`, 'content-type': 'application/json' }
    const p = publicable(f, llaves, { version: '0.2.0', serie: 1 })
    const enviar = (cuerpo: object) => f.pedir('/v1/versiones', { method: 'POST', headers: auth, body: JSON.stringify(cuerpo) })
    const otra = llaveDeVersiones()
    expect((await enviar({ manifiesto: p.texto, firma: firmarManifiesto(JSON.parse(p.texto), otra.privada).firma, notas: p.notas })).status).toBe(400)
    expect((await enviar({ manifiesto: p.texto, firma: p.firma, notas: `${p.notas} y algo más` })).status).toBe(400)
    expect((await enviar({ manifiesto: p.texto.replace('"0.2.0"', '"0.2.1"'), firma: p.firma, notas: p.notas })).status).toBe(400)
    await publicar(f, llave, p, 100)
    const vieja = publicable(f, llaves, { version: '0.1.5', serie: 2 })
    expect((await enviar({ manifiesto: vieja.texto, firma: vieja.firma, notas: vieja.notas })).status).toBe(409)
    expect((await f.pedir('/v1/versiones', { method: 'POST', headers: { ...auth, authorization: 'Bearer faro_pub_inventada' }, body: '{}' })).status).toBe(401)
  })

  it('una Esme firmada con instaladores de Esme Dev dentro no entra, y la estable no sirve la Dev', async () => {
    // El error de «firmar» sobre una carpeta con las dos ediciones: el creador lo firmó, pero mezcla las ediciones.
    const { f, llaves, llave } = conVersiones()
    const auth = { authorization: `Bearer ${llave}`, 'content-type': 'application/json' }
    const sha = Buffer.alloc(64, 1).toString('base64')
    const firmarTalCual = (m: Manifiesto) => { const texto = canonico(m); return { manifiesto: texto, firma: sign(null, Buffer.from(texto), llaves.privada).toString('base64'), notas: '' } }
    const base: Manifiesto = { formato: 'esme-version/1', producto: 'esme', canal: 'estable', version: '0.3.0', serie: 1, emitido: new Date(f.ahora).toISOString(),
      llave: idLlave(llaves.publica), notas_sha256: sha256Hex(''), ficheros: [
        { nombre: 'Esme Setup 0.3.0.exe', sistema: 'win-x64', sha512: sha, tamano: 10 },
        { nombre: 'Esme-Dev-0.3.0-x64.exe', sistema: 'win-x64', sha512: sha, tamano: 10 },
      ] }
    const r = await f.pedir('/v1/versiones', { method: 'POST', headers: auth, body: JSON.stringify(firmarTalCual(base)) })
    expect(r.status).toBe(400)
    expect(await r.text()).toContain('Esme-Dev-0.3.0-x64.exe')
    const alReves = await f.pedir('/v1/versiones', { method: 'POST', headers: auth, body: JSON.stringify(firmarTalCual({ ...base, producto: 'esme-dev', canal: 'dev',
      ficheros: [{ ...base.ficheros[1], nombre: 'Esme-Dev-0.3.0-x86_64.AppImage', sistema: 'linux-x64' }, { ...base.ficheros[0], nombre: 'Esme-0.3.0-x86_64.AppImage', sistema: 'linux-x64' }] })) })
    expect(alReves.status).toBe(400)
    expect(versionesDe(f.ctx)).toHaveLength(0)
    expect((await f.pedir('/v1/feed/esme/estable/f/0.3.0/Esme-Dev-0.3.0-x64.exe')).status).toBe(404)
  })

  it('un fichero que no es el firmado no se guarda', async () => {
    const { f, llaves, llave } = conVersiones()
    const p = publicable(f, llaves, { version: '0.2.0', serie: 1 })
    const auth = { authorization: `Bearer ${llave}` }
    const { id } = await (await f.pedir('/v1/versiones', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ manifiesto: p.texto, firma: p.firma, notas: p.notas }) })).json() as { id: string }
    const nombre = 'Esme-0.2.0.AppImage'
    const cambiado = Buffer.from(p.datos[nombre])
    cambiado[10] ^= 1
    expect((await f.pedir(`/v1/versiones/${id}/ficheros/${nombre}`, { method: 'PUT', headers: auth, body: cambiado })).status).toBe(400)
    expect((await f.pedir(`/v1/versiones/${id}/salida`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"porcentaje":100}' })).status).toBe(409)
  })

  it('el feed de electron-updater y la descarga por rangos', async () => {
    const { f, llaves, llave } = conVersiones()
    const p = publicable(f, llaves, { version: '0.2.0', serie: 1 })
    await publicar(f, llave, p, 100)
    expect((await f.pedir('/v1/feed/esme/estable/latest-linux.yml')).status).toBe(400)
    const yml = await (await f.pedir('/v1/feed/esme/estable/latest-linux.yml', { headers: { 'x-esme-instalacion': 'inst_feed_0001' } })).text()
    expect(yml).toContain('version: "0.2.0"')
    expect(yml).toContain(`sha512: "${sha512(p.datos['Esme-0.2.0.AppImage'])}"`)
    const url = '/v1/feed/esme/estable/f/0.2.0/Esme-0.2.0.AppImage'
    const entero = await f.pedir(url)
    expect(Buffer.from(await entero.arrayBuffer()).equals(p.datos['Esme-0.2.0.AppImage'])).toBe(true)
    const trozo = await f.pedir(url, { headers: { range: 'bytes=10-19' } })
    expect(trozo.status).toBe(206)
    expect(trozo.headers.get('content-range')).toBe(`bytes 10-19/${p.datos['Esme-0.2.0.AppImage'].length}`)
    expect(Buffer.from(await trozo.arrayBuffer()).equals(p.datos['Esme-0.2.0.AppImage'].subarray(10, 20))).toBe(true)
    expect((await f.pedir(url, { headers: { range: 'bytes=999999999-' } })).status).toBe(416)
    expect((await f.pedir(url, { headers: { 'if-none-match': entero.headers.get('etag')! } })).status).toBe(304)
  })
})

describe('quién ve qué canal', () => {
  it('Esme Dev solo la ve el equipo: sin cuenta 401, una cuenta normal 403, el equipo sí', async () => {
    const { f, llaves, llave } = conVersiones()
    await publicar(f, llave, publicable(f, llaves, { producto: 'esme-dev', canal: 'dev', version: '0.3.0-dev.1', serie: 1 }), 100)
    const ana = f.navegador()
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const t = await conectar(f, ana)
    const dev = { producto: 'esme-dev', canal: 'dev' }
    expect((await comprobar(f, 'inst_dev_00001', '0.2.0', dev)).status).toBe(401)
    expect((await comprobar(f, 'inst_dev_00001', '0.2.0', { ...dev, token: t.access_token })).status).toBe(403)
    expect((await f.pedir('/v1/feed/esme-dev/dev/f/0.3.0-dev.1/Esme-Dev-0.3.0-dev.1.AppImage', { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(403)
    cambiarPapel(f.ctx, porCorreo(f.ctx, 'ana@ejemplo.com')!.id, 'equipo', 'prueba')
    // El papel nuevo llega con el siguiente token (el refresco), sin volver a conectar.
    const t2 = await (await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: t.refresh_token }))).json() as { access_token: string; usuario: { canales: unknown[] } }
    expect(t2.usuario.canales).toContainEqual({ producto: 'esme-dev', canal: 'dev' })
    expect((await comprobar(f, 'inst_dev_00001', '0.2.0', { ...dev, token: t2.access_token })).status).toBe(200)
    // Y en la web: la página de descargas le enseña Esme Dev; a otra persona, no.
    expect(await (await ana.get('/descargas')).text()).toContain('Esme Dev')
    const beto = f.navegador('198.51.100.99')
    await beto.entrarConCodigo(f, 'beto@ejemplo.com')
    expect(await (await beto.get('/descargas')).text()).not.toContain('0.3.0-dev.1')
    expect((await beto.get('/descargas/esme-dev/dev/0.3.0-dev.1/Esme-Dev-0.3.0-dev.1.AppImage')).status).toBeGreaterThanOrEqual(400)
  })

  it('el panel es solo del creador', async () => {
    const f = montar()
    const n = f.navegador()
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await n.get('/panel')).status).toBe(403)
    const { crearCreador } = await import('../../src/cuentas/usuarios.ts')
    crearCreador(f.ctx, 'usuario@ejemplo.com', 'operador')
    const operador = f.navegador('198.51.100.12')
    await operador.entrarConCodigo(f, 'usuario@ejemplo.com')
    for (const ruta of ['/panel', '/panel/personas', '/panel/versiones', '/panel/buzon', '/panel/registro', '/panel/llaves', '/panel/invitaciones']) {
      expect((await operador.get(ruta)).status, ruta).toBe(200)
    }
    // Dar Esme Dev a alguien pide el modo seguro: una cookie robada de hace una hora no basta.
    f.avanzar(60 * 60_000)
    const ana = porCorreo(f.ctx, 'ana@ejemplo.com')!
    const r = await operador.formulario(`/panel/personas/${ana.id}`, { papel: 'equipo', plan: 'gratis', estado: 'activa' })
    expect(r.headers.get('location')).toMatch(/^\/reautenticar/)
    expect(porCorreo(f.ctx, 'ana@ejemplo.com')!.papel).toBe('usuario')
  })
})

describe('lo que la app sabe del Faro antes de entrar', () => {
  it('cómo se puede entrar y si la cuenta es obligatoria, sin cookies ni token y sin nada privado', async () => {
    const f = montar({ env: { FARO_GOOGLE_ID: 'g', FARO_GOOGLE_SECRETO: 's', FARO_CUENTA_OBLIGATORIA: '1', FARO_NOMBRE: 'Esme' } })
    const r = await f.pedir('/v1/faro')
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toMatch(/max-age=\d+/)
    expect(await r.json()).toEqual({ nombre: 'Esme', cuentaObligatoria: true, entradas: ['google', 'correo', 'passkey'] })
  })

  it('por defecto la cuenta se propone, no se exige', async () => {
    const f = montar()
    expect(await (await f.pedir('/v1/faro')).json()).toEqual({ nombre: 'Esme', cuentaObligatoria: false, entradas: ['correo', 'passkey'] })
  })
})

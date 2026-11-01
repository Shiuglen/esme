// La llave de los tokens de la app: quien la lea de la base (o de una copia) no puede fabricar tokens que sobrevivan a
// rotarla. Una llave retirada solo vale lo que vive un token (10 minutos y su margen), «--comprometida» la borra al
// momento, ningún token vale más de 10 minutos ni antes de su llave, un token solo sirve con una sesión de la app y la
// privada no viaja en las copias.
import { execFile } from 'node:child_process'
import { createPrivateKey } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { SignJWT } from 'jose'
import { afterAll, describe, expect, it } from 'vitest'
import { crearContexto } from '../../src/app.ts'
import { asegurarLlave, rotarLlave } from '../../src/cuentas/tokens.ts'
import { abrirBase } from '../../src/db/base.ts'
import { montar, URL_FARO, type Faro, type Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
type Tokens = { access_token: string; refresh_token: string }
type Fila = { kid: string; privada: string; creada_en: number; retirada_en: number | null }

async function conectar(f: Faro, n: Navegador): Promise<Tokens> {
  const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01' }))).json() as Record<string, string>
  expect((await n.formulario('/conectar', { codigo: pedido.user_code })).status).toBe(200)
  expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(200)
  f.avanzar(5_000)
  return await (await f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: pedido.device_code }))).json() as Tokens
}

const yo = (f: Faro, at: string) => f.pedir('/v1/yo', { headers: { authorization: `Bearer ${at}` } })
const llaves = (f: Faro) => f.ctx.db.prepare('select kid, privada, creada_en, retirada_en from llaves_jwt order by creada_en').all() as Fila[]
const sesion = (f: Faro, tipo: 'web' | 'dispositivo') => f.ctx.db.prepare('select id, usuario_id from sesiones where tipo = ? and revocada_en is null').get(tipo) as { id: string; usuario_id: string }

/** Lo que haría quien se lleva la base: firmar a mano con la privada que encontró, con los tiempos que quiera. */
function forjar(f: Faro, l: { kid: string; privada: string }, s: { id: string; usuario_id: string }, o: { iat?: number; exp?: number } = {}) {
  const ahora = Math.floor(f.ahora / 1000)
  const iat = o.iat ?? ahora
  return new SignJWT({ sid: s.id, papel: 'usuario', plan: 'gratis', canales: [] })
    .setProtectedHeader({ alg: 'EdDSA', kid: l.kid, typ: 'at+jwt' })
    .setIssuer(URL_FARO).setAudience('esme').setSubject(s.usuario_id)
    .setIssuedAt(iat).setExpirationTime(o.exp ?? iat + 600).sign(createPrivateKey(l.privada))
}

async function preparado() {
  const f = montar()
  const n = f.navegador()
  await n.entrarConCodigo(f, 'ana@ejemplo.com')
  const t = await conectar(f, n)
  const [llave] = llaves(f)
  return { f, n, t, llave, app: sesion(f, 'dispositivo') }
}

describe('la llave de los tokens', () => {
  it('rotar corta la llave vieja en lo que vive un token, no en dos días', async () => {
    const { f, t, llave, app } = await preparado()
    rotarLlave(f.ctx)
    // Lo que se firmó antes de rotar sigue valiendo lo que le queda de vida.
    expect((await yo(f, t.access_token)).status).toBe(200)
    f.avanzar(5 * 60_000)
    expect((await yo(f, await forjar(f, llave, app))).status).toBe(200)
    // Pasados los 10 minutos (y el margen de 30 s), nada firmado con la vieja vale, aunque sea recién fabricado.
    f.avanzar(6 * 60_000)
    expect((await yo(f, await forjar(f, llave, app))).status).toBe(401)
    // El JWKS tampoco la publica ya.
    const jwks = await (await f.pedir('/.well-known/jwks.json')).json() as { keys: { kid: string }[] }
    expect(jwks.keys.map((k) => k.kid)).not.toContain(llave.kid)
  })

  it('la privada de la llave retirada sale de la base al rotar', async () => {
    const { f, llave } = await preparado()
    rotarLlave(f.ctx)
    const [vieja, nueva] = llaves(f)
    expect(vieja.kid).toBe(llave.kid)
    expect(vieja.privada).toBe('')
    expect(vieja.retirada_en).not.toBeNull()
    expect(nueva.privada).toMatch(/PRIVATE KEY/)
  })

  it('al rotar, la privada vieja no se queda en los ficheros de la base (ni en páginas libres ni en el WAL)', async () => {
    const f = montar()
    const ruta = join(f.datos, 'faro.db')
    const abrir = () => {
      const db = abrirBase(ruta)
      return { db, ctx: crearContexto(f.ctx.config, { db, almacen: f.ctx.almacen, cartero: f.cartero, secreto: f.ctx.secreto, ahora: () => f.ahora }) }
    }
    // El Faro en marcha tiene su conexión abierta todo el rato; «faro rotar-llave» rota desde otra.
    const servidor = abrir()
    try {
      const viejas: string[] = []
      for (const comprometida of [false, false, true, false]) {
        viejas.push(asegurarLlave(servidor.ctx).privada.split('\n')[1])
        const cli = abrir()
        rotarLlave(cli.ctx, { comprometida })
        cli.db.close()
        f.avanzar(1000)
      }
      const actual = asegurarLlave(servidor.ctx).privada.split('\n')[1]
      const bytes = Buffer.concat(['', '-wal'].filter((s) => existsSync(ruta + s)).map((s) => readFileSync(ruta + s)))
      // La que firma ahora sí está (así se sabe que se busca bien); ninguna de las retiradas o borradas.
      expect(bytes.includes(Buffer.from(actual))).toBe(true)
      for (const vieja of viejas) expect(bytes.includes(Buffer.from(vieja))).toBe(false)
    } finally {
      servidor.db.close()
    }
  })

  it('con --comprometida, la vieja se borra al momento: ni sus tokens de antes valen', async () => {
    const { f, t, llave } = await preparado()
    const nueva = rotarLlave(f.ctx, { comprometida: true })
    expect(llaves(f).map((l) => l.kid)).toEqual([nueva.kid])
    expect((await yo(f, t.access_token)).status).toBe(401)
    // La app renueva con su refresco y sigue, con un token de la llave nueva.
    const r = await f.pedir('/v1/token', form({ grant_type: 'refresh_token', refresh_token: t.refresh_token }))
    const t2 = await r.json() as Tokens
    expect((await yo(f, t2.access_token)).status).toBe(200)
    expect(JSON.parse(Buffer.from(t2.access_token.split('.')[0], 'base64url').toString()).kid).toBe(nueva.kid)
    expect(llave.kid).not.toBe(nueva.kid)
  })

  it('un token de más de 10 minutos de vida no vale, aunque lo firme la llave actual', async () => {
    const { f, llave, app } = await preparado()
    const ahora = Math.floor(f.ahora / 1000)
    expect((await yo(f, await forjar(f, llave, app, { exp: ahora + 365 * 86_400 }))).status).toBe(401)
    expect((await yo(f, await forjar(f, llave, app, { exp: ahora + 601 }))).status).toBe(401)
    expect((await yo(f, await forjar(f, llave, app, { exp: ahora + 600 }))).status).toBe(200)
  })

  it('un token con fecha del futuro, o anterior a su llave, no vale', async () => {
    const { f, llave, app } = await preparado()
    const ahora = Math.floor(f.ahora / 1000)
    expect((await yo(f, await forjar(f, llave, app, { iat: ahora + 3600 }))).status).toBe(401)
    const antes = Math.floor(llave.creada_en / 1000) - 60
    expect((await yo(f, await forjar(f, llave, app, { iat: antes, exp: ahora + 30 }))).status).toBe(401)
  })

  it('un token con el sid de una sesión web no vale: los tokens son solo de la app', async () => {
    const { f, llave, app } = await preparado()
    expect((await yo(f, await forjar(f, llave, app))).status).toBe(200)
    expect((await yo(f, await forjar(f, llave, sesion(f, 'web')))).status).toBe(401)
  })
})

describe('faro rotar-llave en la línea de órdenes', () => {
  const carpetas: string[] = []
  afterAll(() => { for (const d of carpetas) rmSync(d, { recursive: true, force: true }) })
  const correr = promisify(execFile)
  const CLI = join(import.meta.dirname, '..', '..', 'src', 'cli.ts')
  const faro = (datos: string, ...args: string[]) => correr(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
    env: { PATH: process.env.PATH ?? '', FARO_URL: URL_FARO, FARO_DATOS: datos }, timeout: 30_000,
  })
  const kids = (datos: string) => {
    const db = new DatabaseSync(join(datos, 'faro.db'), { readOnly: true })
    try { return db.prepare('select kid, privada != \'\' as con_privada from llaves_jwt order by creada_en').all() as { kid: string; con_privada: number }[] } finally { db.close() }
  }

  it('sin opciones retira la vieja; con --comprometida la borra', async () => {
    const datos = mkdtempSync(join(tmpdir(), 'faro-rotar-'))
    carpetas.push(datos)
    const uno = await faro(datos, 'rotar-llave')
    expect(uno.stdout).toMatch(/10 minutos/)
    const dos = await faro(datos, 'rotar-llave')
    const tras = kids(datos)
    expect(tras).toHaveLength(2)
    expect(tras.map((l) => l.con_privada)).toEqual([0, 1])
    expect(dos.stdout).toContain(tras[1].kid)
    const tres = await faro(datos, 'rotar-llave', '--comprometida')
    const final = kids(datos)
    expect(final).toHaveLength(1)
    expect(tres.stdout).toContain(final[0].kid)
    expect(tres.stdout).toMatch(/borrado/)
  })
})

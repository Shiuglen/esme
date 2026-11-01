// El refresco robado (RFC 9700 §4.14.2): el Faro recuerda la familia entera de refrescos de cada sesión, no solo el
// anterior. Quien roba uno y lo rota varias veces seguidas ya no borra su rastro: cuando la app de verdad usa el suyo,
// la sesión entera se cierra y queda anotado. La gracia de 20 s solo perdona una vez el anterior vigente.
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { GRACIA_REFRESCO_MS } from '../../src/cuentas/sesiones.ts'
import { migrar } from '../../src/db/base.ts'
import { MIGRACIONES } from '../../src/db/esquema.ts'
import { limpiar } from '../../src/mantenimiento.ts'
import { montar, type Faro, type Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ATACANTE = '192.0.2.66'
type Tokens = { access_token: string; refresh_token: string }

async function conectar(f: Faro, n: Navegador): Promise<Tokens> {
  const pedido = await (await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01' }))).json() as Record<string, string>
  expect((await n.formulario('/conectar', { codigo: pedido.user_code })).status).toBe(200)
  expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(200)
  f.avanzar(5_000)
  const r = await f.pedir('/v1/dispositivo/token', form({ grant_type: GRANT, device_code: pedido.device_code }))
  expect(r.status).toBe(200)
  return await r.json() as Tokens
}

const refrescar = (f: Faro, rt: string, ip?: string) => f.pedir('/v1/token', { ...form({ grant_type: 'refresh_token', refresh_token: rt }), ip })
const yo = (f: Faro, at: string) => f.pedir('/v1/yo', { headers: { authorization: `Bearer ${at}` } })
const robos = (f: Faro) => (f.ctx.db.prepare(`select count(*) as n from registro where evento = 'refresco_reutilizado'`).get() as { n: number }).n
const revocada = (f: Faro) => (f.ctx.db.prepare(`select revocada_en from sesiones where tipo = 'dispositivo'`).get() as { revocada_en: number | null }).revocada_en

async function conSesion() {
  const f = montar()
  const n = f.navegador()
  await n.entrarConCodigo(f, 'ana@ejemplo.com')
  return { f, t: await conectar(f, n) }
}

describe('la familia de refrescos', () => {
  it('quien roba un refresco y lo rota dos veces no borra su rastro: el de la app cierra la sesión', async () => {
    const { f, t } = await conSesion()
    f.avanzar(60_000)
    const a1 = await (await refrescar(f, t.refresh_token, ATACANTE)).json() as Tokens
    const a2 = await (await refrescar(f, a1.refresh_token, ATACANTE)).json() as Tokens
    expect(a2.refresh_token).toBeTruthy()
    f.avanzar(10 * 60_000)
    // La app usa el refresco que tenía: no es «desconocido», es uno de la familia que ya se usó.
    const app = await refrescar(f, t.refresh_token)
    expect(await app.json()).toMatchObject({ error: 'invalid_grant', mensaje: expect.stringMatching(/ya se había usado/) })
    expect(revocada(f)).not.toBeNull()
    expect(robos(f)).toBe(1)
    // El ladrón se queda fuera: ni su refresco ni su token valen.
    expect((await refrescar(f, a2.refresh_token, ATACANTE)).status).toBe(400)
    expect((await yo(f, a2.access_token)).status).toBe(401)
  })

  it('vale igual con un refresco robado más tarde, no solo el primero', async () => {
    const { f, t } = await conSesion()
    let app = t.refresh_token
    for (let i = 0; i < 3; i++) { f.avanzar(10 * 60_000); app = (await (await refrescar(f, app)).json() as Tokens).refresh_token }
    f.avanzar(60_000)
    const x1 = await (await refrescar(f, app, ATACANTE)).json() as Tokens
    const x2 = await (await refrescar(f, x1.refresh_token, ATACANTE)).json() as Tokens
    const x3 = await (await refrescar(f, x2.refresh_token, ATACANTE)).json() as Tokens
    f.avanzar(60_000)
    expect(await (await refrescar(f, app)).json()).toMatchObject({ mensaje: expect.stringMatching(/ya se había usado/) })
    expect((await refrescar(f, x3.refresh_token, ATACANTE)).status).toBe(400)
    expect(robos(f)).toBe(1)
  })

  it('dentro de la gracia: el ladrón repite el viejo y rota otra vez, y el refresco de la app sigue vigilado', async () => {
    const { f, t } = await conSesion()
    const r1 = (await (await refrescar(f, t.refresh_token)).json() as Tokens).refresh_token // la app
    f.avanzar(3_000)
    const b1 = await (await refrescar(f, t.refresh_token, ATACANTE)).json() as Tokens // gracia: r1 pasa a descartado
    const b2 = await (await refrescar(f, b1.refresh_token, ATACANTE)).json() as Tokens
    expect(b2.refresh_token).toBeTruthy()
    f.avanzar(9 * 60_000)
    expect(await (await refrescar(f, r1)).json()).toMatchObject({ mensaje: expect.stringMatching(/ya se había usado/) })
    expect((await refrescar(f, b2.refresh_token, ATACANTE)).status).toBe(400)
    expect(robos(f)).toBe(1)
  })

  it('la gracia perdona una sola vez: un tercer uso del viejo, aun dentro de los 20 s, cierra la sesión', async () => {
    const { f, t } = await conSesion()
    await refrescar(f, t.refresh_token) // se pierde la respuesta
    f.avanzar(2_000)
    const segundo = await refrescar(f, t.refresh_token) // la gracia: vale
    expect(segundo.status).toBe(200)
    const t2 = await segundo.json() as Tokens
    f.avanzar(2_000)
    expect(await (await refrescar(f, t.refresh_token)).json()).toMatchObject({ mensaje: expect.stringMatching(/ya se había usado/) })
    expect((await refrescar(f, t2.refresh_token)).status).toBe(400)
  })

  it('la gracia no vale si el sucesor ya se usó, aunque no hayan pasado 20 s', async () => {
    const { f, t } = await conSesion()
    const r1 = (await (await refrescar(f, t.refresh_token)).json() as Tokens).refresh_token
    f.avanzar(1_000)
    const r2 = (await (await refrescar(f, r1)).json() as Tokens).refresh_token
    f.avanzar(1_000)
    expect(GRACIA_REFRESCO_MS).toBeGreaterThan(2_000)
    expect(await (await refrescar(f, t.refresh_token)).json()).toMatchObject({ mensaje: expect.stringMatching(/ya se había usado/) })
    expect((await refrescar(f, r2)).status).toBe(400)
  })

  it('un refresco que nunca existió sigue siendo «desconocido» y no cierra nada', async () => {
    const { f, t } = await conSesion()
    expect(await (await refrescar(f, 'x'.repeat(43))).json()).toMatchObject({ mensaje: expect.stringMatching(/no vale/) })
    expect(revocada(f)).toBeNull()
    expect((await refrescar(f, t.refresh_token)).status).toBe(200)
  })

  it('al migrar, la familia nace con el anterior y el descartado que ya se sabían', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('pragma foreign_keys = on; create table esquema (version integer not null); insert into esquema (version) values (3)')
    for (const m of MIGRACIONES.slice(0, 3)) db.exec(m)
    db.prepare(`insert into usuarios (id, correo, creada_en) values ('u1', 'ana@ejemplo.com', 1)`).run()
    db.prepare(`insert into sesiones (id, usuario_id, tipo, secreto_hash, anterior_hash, descartado_hash, rotado_en, metodo, creada_en, usada_en, autenticada_en, expira_en)
      values ('s1', 'u1', 'dispositivo', 'actual', 'viejo', 'perdido', 500, 'dispositivo', 1, 1, 1, 9e12)`).run()
    migrar(db)
    expect(db.prepare('select hash, sesion_id, tipo, retirado_en from refrescos_retirados order by hash').all()).toEqual([
      { hash: 'perdido', sesion_id: 's1', tipo: 'descartado', retirado_en: 500 },
      { hash: 'viejo', sesion_id: 's1', tipo: 'usado', retirado_en: 500 },
    ])
    db.close()
  })

  it('la familia se borra con la sesión en la limpieza', async () => {
    const { f, t } = await conSesion()
    let rt = t.refresh_token
    for (let i = 0; i < 3; i++) { f.avanzar(60_000); rt = (await (await refrescar(f, rt)).json() as Tokens).refresh_token }
    const familia = () => (f.ctx.db.prepare('select count(*) as n from refrescos_retirados').get() as { n: number }).n
    expect(familia()).toBe(3)
    await f.pedir('/v1/salir', { ...form({ refresh_token: rt }) })
    f.avanzar(31 * 86_400_000)
    expect(limpiar(f.ctx).sesiones).toBe(1)
    expect(familia()).toBe(0)
  })
})

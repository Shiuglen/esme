// La línea de órdenes del Faro contra una base de verdad en disco: un creador perdido o robado se puede quitar o
// suspender (y con él se cierran todas sus sesiones, también las de sus Esme conectadas), crear-creador avisa si ya
// hay otro, y lo que se hace aquí queda en el registro como hecho por la línea de órdenes, no por la persona afectada.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearApp, crearContexto } from '../src/app.ts'
import { leerConfig } from '../src/config.ts'
import type { Ctx } from '../src/contexto.ts'
import { carteroConsola } from '../src/cuentas/cartero.ts'
import { crearSesionDispositivo, crearSesionWeb } from '../src/cuentas/sesiones.ts'
import { obtenerOCrear, porCorreo } from '../src/cuentas/usuarios.ts'
import { todos, uno } from '../src/db/base.ts'
import { Navegador, URL_FARO } from './ayuda.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
let datos: string
let ctx: Ctx
let app: ReturnType<typeof crearApp>

function faro(...args: string[]) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
    env: { PATH: process.env.PATH, FARO_URL: URL_FARO, FARO_DATOS: datos }, encoding: 'utf8', timeout: 30_000,
  })
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` }
}

/** Una persona dentro: una sesión web (con su navegador) y una Esme conectada. */
function dentro(correo: string) {
  const u = porCorreo(ctx, correo) ?? obtenerOCrear(ctx, correo, { via: 'prueba' }).usuario
  const { cookie } = crearSesionWeb(ctx, u, { metodo: 'correo', ip: '203.0.113.66' })
  crearSesionDispositivo(ctx, u, { nombre: 'portátil', ip: '203.0.113.66' })
  const n = new Navegador(app, '203.0.113.66')
  n.cookies.set('faro_sesion', cookie)
  return n
}

const abiertas = (correo: string) => Number(uno<{ n: number }>(ctx.db, 'select count(*) as n from sesiones where usuario_id = ? and revocada_en is null', porCorreo(ctx, correo)!.id)!.n)
const registroDe = (correo: string, evento: string) => todos<{ actor_id: string | null; datos: string }>(ctx.db, 'select actor_id, datos from registro where usuario_id = ? and evento = ? order by id', porCorreo(ctx, correo)!.id, evento)

beforeAll(() => {
  datos = mkdtempSync(join(tmpdir(), 'faro-cli-'))
  expect(faro('crear-creador', '--correo', 'usuario@viejo.com', '--nombre', 'Operador').codigo).toBe(0)
  ctx = crearContexto({ ...leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos }), proxyConfiable: true }, { cartero: carteroConsola(() => {}) })
  app = crearApp(ctx)
})

afterAll(() => {
  ctx?.db.close()
  rmSync(datos, { recursive: true, force: true })
})

describe('un creador perdido o robado se puede sacar', () => {
  it('quitar-creador se niega si es el único creador (antes hay que nombrar otro)', () => {
    const r = faro('quitar-creador', '--correo', 'usuario@viejo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toMatch(/único creador/)
    expect(r.salida).toMatch(/crear-creador --correo/)
    expect(porCorreo(ctx, 'usuario@viejo.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
  })

  it('crear-creador avisa de que ya hay otro creador y dice cómo quitarlo', () => {
    const r = faro('crear-creador', '--correo', 'usuario@nuevo.com', '--nombre', 'Operador')
    expect(r.codigo).toBe(0)
    expect(r.salida).toContain('usuario@viejo.com')
    expect(r.salida).toMatch(/quitar-creador --correo usuario@viejo\.com/)
  })

  it('quitar-creador lo deja en usuario, lo suspende y le cierra todo: la web y sus Esme conectadas', async () => {
    const ladron = dentro('usuario@viejo.com')
    expect((await ladron.get('/panel/personas')).status).toBe(200)
    expect(abiertas('usuario@viejo.com')).toBeGreaterThanOrEqual(2)
    const r = faro('quitar-creador', '--correo', 'usuario@viejo.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(porCorreo(ctx, 'usuario@viejo.com')).toMatchObject({ papel: 'usuario', estado: 'suspendida' })
    expect(abiertas('usuario@viejo.com')).toBe(0)
    expect((await ladron.get('/panel/personas')).status).toBe(303)
    // El nuevo sigue siendo creador.
    expect(porCorreo(ctx, 'usuario@nuevo.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
    // Y el registro dice que lo hizo la línea de órdenes.
    expect(registroDe('usuario@viejo.com', 'papel_cambiado').at(-1)!.actor_id).toBe('linea-de-ordenes')
    expect(registroDe('usuario@viejo.com', 'estado_cambiado').at(-1)!.actor_id).toBe('linea-de-ordenes')
  })

  it('quitar-creador no toca a quien no es creador', () => {
    const r = faro('quitar-creador', '--correo', 'usuario@viejo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toMatch(/no es creador/)
  })

  it('suspender cierra todas las sesiones de cualquiera, también de un creador', async () => {
    const ana = dentro('ana@ejemplo.com')
    expect((await ana.get('/cuenta')).status).toBe(200)
    const r = faro('suspender', '--correo', 'ana@ejemplo.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(porCorreo(ctx, 'ana@ejemplo.com')!.estado).toBe('suspendida')
    expect(abiertas('ana@ejemplo.com')).toBe(0)
    expect((await ana.get('/cuenta')).status).toBe(303)
    expect(registroDe('ana@ejemplo.com', 'estado_cambiado').at(-1)!.actor_id).toBe('linea-de-ordenes')

    dentro('usuario@nuevo.com')
    const s = faro('suspender', '--correo', 'usuario@nuevo.com')
    expect(s.codigo, s.salida).toBe(0)
    expect(s.salida).toMatch(/crear-creador/) // era el único creador activo: dice cómo volver a tener uno
    expect(abiertas('usuario@nuevo.com')).toBe(0)
    // crear-creador la reactiva (y lo anota).
    expect(faro('crear-creador', '--correo', 'usuario@nuevo.com').codigo).toBe(0)
    expect(porCorreo(ctx, 'usuario@nuevo.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
    expect(registroDe('usuario@nuevo.com', 'estado_cambiado').at(-1)).toMatchObject({ actor_id: 'linea-de-ordenes', datos: JSON.stringify({ estado: 'activa' }) })
  })

  it('suspender a alguien que no existe falla y lo dice', () => {
    const r = faro('suspender', '--correo', 'nadie@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toMatch(/nadie@ejemplo\.com/)
  })
})

describe('lo que hace la línea de órdenes lo firma la línea de órdenes', () => {
  it('faro papel anota como autor la línea de órdenes, no a la persona cuyo papel cambia', () => {
    obtenerOCrear(ctx, 'beto@ejemplo.com', { via: 'prueba' })
    expect(faro('papel', '--correo', 'beto@ejemplo.com', '--papel', 'equipo').codigo).toBe(0)
    expect(registroDe('beto@ejemplo.com', 'papel_cambiado').at(-1)!.actor_id).toBe('linea-de-ordenes')
  })

  it('crear-creador también', () => {
    expect(registroDe('usuario@viejo.com', 'papel_cambiado')[0].actor_id).toBe('linea-de-ordenes')
  })
})

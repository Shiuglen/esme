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
import { ejecutar, todos, uno } from '../src/db/base.ts'
import { Navegador, URL_FARO } from './ayuda.ts'

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
let datos: string
let ctx: Ctx
let app: ReturnType<typeof crearApp>
const cartero = carteroConsola(() => {})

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
  ctx = crearContexto({ ...leerConfig({ FARO_URL: URL_FARO, FARO_DATOS: datos }), proxyConfiable: true }, { cartero })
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

  it('lo que dejó hecho el creador robado se corta con él: sus llaves de publicar y sus invitaciones sin usar', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@robado.com').codigo).toBe(0)
    const ladron = dentro('usuario@robado.com')
    // El ladrón se deja una llave de publicar, una invitación sin usar y otra que su cómplice ya aceptó.
    const html = await (await ladron.formulario('/panel/llaves', { nombre: 'mía' })).text()
    const llave = html.match(/faro_pub_[\w-]+/)![0]
    for (const correo of ['complice@ejemplo.com', 'complice2@ejemplo.com']) {
      expect((await ladron.formulario('/panel/invitaciones', { correo, papel: 'equipo' })).headers.get('location')).toBe('/panel/invitaciones?aviso=invitada')
    }
    const tokenDe = (correo: string) => cartero.buzon.filter((c) => c.para === correo).at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]
    expect((await new Navegador(app, '203.0.113.70').formulario(`/invitacion/${tokenDe('complice2@ejemplo.com')}`, {})).status).toBe(303)
    ejecutar(ctx.db, `insert into versiones (id, producto, canal, version, serie, manifiesto, firma, estado, porcentaje, creada_en)
      values ('v_robada', 'esme', 'estable', '9.9.9', 99, '{}', 'x', 'completa', 100, 0)`)

    const r = faro('quitar-creador', '--correo', 'usuario@robado.com')
    expect(r.codigo, r.salida).toBe(0)
    // Dice qué cortó y qué ya no se puede deshacer (la invitación usada: hay que mirar esa cuenta).
    expect(r.salida).toMatch(/«mía»/)
    expect(r.salida).toContain('complice@ejemplo.com')
    expect(r.salida).toMatch(/faro suspender --correo complice2@ejemplo\.com/)

    // La llave ya no publica ni retira nada.
    const retirar = await app.request(`${URL_FARO}/v1/versiones/v_robada/retirar`, { method: 'POST', headers: { authorization: `Bearer ${llave}`, 'x-forwarded-for': '203.0.113.66' } })
    expect(retirar.status).toBe(401)
    expect(uno<{ estado: string }>(ctx.db, `select estado from versiones where id = 'v_robada'`)!.estado).toBe('completa')
    // Y la invitación sin usar ya no deja entrar a nadie.
    const complice = new Navegador(app, '203.0.113.71')
    expect((await complice.formulario(`/invitacion/${tokenDe('complice@ejemplo.com')}`, {})).status).toBe(410)
    expect(porCorreo(ctx, 'complice@ejemplo.com')).toBeUndefined()
    // Todo queda en el registro, hecho por la línea de órdenes.
    expect(registroDe('usuario@robado.com', 'llave_api_revocada').at(-1)!.actor_id).toBe('linea-de-ordenes')
    expect(registroDe('usuario@robado.com', 'invitacion_anulada').map((x) => [x.actor_id, JSON.parse(x.datos).correo])).toEqual([['linea-de-ordenes', 'complice@ejemplo.com']])
  })

  it('suspender también corta lo que esa cuenta dejó hecho', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@otro.com').codigo).toBe(0)
    const otro = dentro('usuario@otro.com')
    const llave = (await (await otro.formulario('/panel/llaves', { nombre: 'otra' })).text()).match(/faro_pub_[\w-]+/)![0]
    const r = faro('suspender', '--correo', 'usuario@otro.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/«otra»/)
    const retirar = await app.request(`${URL_FARO}/v1/versiones/v_robada/retirar`, { method: 'POST', headers: { authorization: `Bearer ${llave}`, 'x-forwarded-for': '203.0.113.66' } })
    expect(retirar.status).toBe(401)
  })

  it('dice a quién subió de papel, cambió de plan, reactivó o suspendió desde el panel, y cómo deshacerlo', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@ladron.com').codigo).toBe(0)
    const ladron = dentro('usuario@ladron.com')
    const cuate = obtenerOCrear(ctx, 'cuate@ejemplo.com', { via: 'prueba' }).usuario
    const dormido = obtenerOCrear(ctx, 'dormido@ejemplo.com', { via: 'prueba' }).usuario
    const leal = obtenerOCrear(ctx, 'leal@ejemplo.com', { via: 'prueba' }).usuario
    ejecutar(ctx.db, `update usuarios set estado = 'suspendida' where id = ?`, dormido.id)
    // El ladrón se deja puertas: un cómplice en «equipo» (Esme Dev) con plan pro, otra cuenta reactivada, y echa a
    // alguien de confianza.
    expect((await ladron.formulario(`/panel/personas/${cuate.id}`, { papel: 'equipo', plan: 'pro' })).status).toBe(303)
    expect((await ladron.formulario(`/panel/personas/${dormido.id}`, { estado: 'activa' })).status).toBe(303)
    expect((await ladron.formulario(`/panel/personas/${leal.id}`, { estado: 'suspendida' })).status).toBe(303)
    expect(porCorreo(ctx, 'cuate@ejemplo.com')!.papel).toBe('equipo')

    const r = faro('quitar-creador', '--correo', 'usuario@ladron.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/cuate@ejemplo\.com/)
    expect(r.salida).toMatch(/papel → equipo/)
    expect(r.salida).toMatch(/plan → pro/)
    expect(r.salida).toMatch(/faro papel --correo cuate@ejemplo\.com --papel usuario/)
    expect(r.salida).toMatch(/faro suspender --correo dormido@ejemplo\.com/)
    expect(r.salida).toMatch(/leal@ejemplo\.com/)
    expect(r.salida).toMatch(/reactíva/i)
    // Lo que hizo la línea de órdenes (al quitarle el papel y suspenderlo) no sale como «cambio de esta cuenta».
    expect(r.salida).not.toMatch(/usuario@ladron\.com \(hoy/)

    // Y suspender a esa misma cuenta otra vez lo vuelve a decir (también sirve para cuentas que no son creadoras).
    const s = faro('suspender', '--correo', 'usuario@ladron.com')
    expect(s.salida).toMatch(/cuate@ejemplo\.com/)
  })

  it('suspender a alguien que no existe falla y lo dice', () => {
    const r = faro('suspender', '--correo', 'nadie@ejemplo.com')
    expect(r.codigo).toBe(1)
    expect(r.salida).toMatch(/nadie@ejemplo\.com/)
  })
})

describe('lo que dejó hecho un creador robado no se esconde detrás de relleno', () => {
  /** Un creador nuevo con su sesión en modo seguro (crear-creador avisa de los demás, pero no hace falta mirarlo). */
  function ladronEn(correo: string) {
    expect(faro('crear-creador', '--correo', correo).codigo).toBe(0)
    return dentro(correo)
  }
  const tokenDe = (correo: string) => cartero.buzon.filter((c) => c.para === correo).at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]

  it('un cómplice subido a equipo sigue saliendo (y primero) aunque luego haya 200 cambios de plan a otra cuenta', async () => {
    const ladron = ladronEn('usuario@relleno.com')
    const cuate = obtenerOCrear(ctx, 'cuate-oculto@ejemplo.com', { via: 'prueba' }).usuario
    const leal = obtenerOCrear(ctx, 'leal-oculto@ejemplo.com', { via: 'prueba' }).usuario
    const relleno = obtenerOCrear(ctx, 'relleno@ejemplo.com', { via: 'prueba' }).usuario
    expect((await ladron.formulario(`/panel/personas/${cuate.id}`, { papel: 'equipo' })).status).toBe(303)
    expect((await ladron.formulario(`/panel/personas/${leal.id}`, { estado: 'suspendida' })).status).toBe(303)
    for (let i = 0; i < 200; i++) expect((await ladron.formulario(`/panel/personas/${relleno.id}`, { plan: i % 2 ? 'gratis' : 'pro' })).status).toBe(303)

    const r = faro('quitar-creador', '--correo', 'usuario@relleno.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/faro papel --correo cuate-oculto@ejemplo\.com --papel usuario/)
    expect(r.salida).toMatch(/faro suspender --correo cuate-oculto@ejemplo\.com/)
    expect(r.salida).toMatch(/leal-oculto@ejemplo\.com/)
    // Primero quien hoy tiene más que una cuenta normal; luego a quien echó; lo que solo cambió de plan, al final.
    const pos = (texto: string) => r.salida.indexOf(texto)
    expect(pos('cuate-oculto@')).toBeLessThan(pos('leal-oculto@'))
    expect(pos('leal-oculto@')).toBeLessThan(pos('relleno@'))
    // El detalle del relleno se corta, y lo dice; la cuenta no.
    expect(r.salida).toMatch(/relleno@ejemplo\.com \(hoy: usuario, plan gratis, activa\)/)
    expect(r.salida).toMatch(/y 195 cambios más: míralos en \/panel\/registro/)
    expect(r.salida.split('\n').length).toBeLessThan(60)
  })

  it('con 67 peticiones que cambian papel, plan y estado a la vez tampoco se pierde el cómplice', async () => {
    const ladron = ladronEn('usuario@relleno3.com')
    const cuate = obtenerOCrear(ctx, 'cuate-tres@ejemplo.com', { via: 'prueba' }).usuario
    const relleno = obtenerOCrear(ctx, 'relleno3@ejemplo.com', { via: 'prueba' }).usuario
    expect((await ladron.formulario(`/panel/personas/${cuate.id}`, { papel: 'equipo' })).status).toBe(303)
    for (let i = 0; i < 67; i++) {
      const par = i % 2 === 0
      await ladron.formulario(`/panel/personas/${relleno.id}`, { papel: par ? 'probador' : 'usuario', plan: par ? 'pro' : 'gratis', estado: par ? 'suspendida' : 'activa' })
    }
    expect(Number(uno<{ n: number }>(ctx.db, `select count(*) as n from registro where usuario_id = ? and actor_id = ?`, relleno.id, porCorreo(ctx, 'usuario@relleno3.com')!.id)!.n)).toBe(201)
    const r = faro('suspender', '--correo', 'usuario@relleno3.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/faro papel --correo cuate-tres@ejemplo\.com --papel usuario/)
    expect(r.salida).toMatch(/y 196 cambios más: míralos en \/panel\/registro/)
  })

  it('la invitación aceptada por el cómplice sale aunque haya 20 de relleno aceptadas después', async () => {
    const ladron = ladronEn('usuario@invita.com')
    const invitarYAceptar = async (correo: string, papel: string, ip: string) => {
      expect((await ladron.formulario('/panel/invitaciones', { correo, papel })).headers.get('location')).toBe('/panel/invitaciones?aviso=invitada')
      expect((await new Navegador(app, ip).formulario(`/invitacion/${tokenDe(correo)}`, {})).status).toBe(303)
    }
    await invitarYAceptar('complice-inv@ejemplo.com', 'equipo', '203.0.113.80')
    for (let i = 0; i < 20; i++) await invitarYAceptar(`relleno-inv${i}@ejemplo.com`, 'usuario', `203.0.113.${100 + i}`)

    const r = faro('quitar-creador', '--correo', 'usuario@invita.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/complice-inv@ejemplo\.com \(hoy: equipo, plan gratis, activa\)/)
    expect(r.salida).toMatch(/faro papel --correo complice-inv@ejemplo\.com --papel usuario/)
    expect(r.salida).toMatch(/faro suspender --correo complice-inv@ejemplo\.com/)
    // Y va antes que el relleno, que sale entero (son cuentas: no se cortan).
    expect(r.salida.indexOf('complice-inv@')).toBeLessThan(r.salida.indexOf('relleno-inv'))
    for (let i = 0; i < 20; i++) expect(r.salida).toContain(`relleno-inv${i}@ejemplo.com`)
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

  it('rotar-llave y llave-publicar también, y el panel lo dice', async () => {
    expect(faro('rotar-llave').codigo).toBe(0)
    expect(faro('llave-publicar', '--nombre', 'CI de GitHub').codigo).toBe(0)
    const de = (evento: string) => todos<{ actor_id: string | null }>(ctx.db, 'select actor_id from registro where evento = ? order by id', evento).at(-1)!.actor_id
    expect(de('llave_jwt_rotada')).toBe('linea-de-ordenes')
    expect(de('llave_api_creada')).toBe('linea-de-ordenes')
    const operador = dentro('usuario@nuevo.com')
    for (const evento of ['llave_jwt_rotada', 'llave_api_creada']) {
      const html = await (await operador.get(`/panel/registro?ver=todo&evento=${evento}`)).text()
      const celdas = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1])).find((f) => f.length)!
      expect(celdas[1], evento).toBe('línea de órdenes')
      expect(celdas[4], evento).toBe('servidor')
    }
  })
})

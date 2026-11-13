// La línea de órdenes del Faro contra una base de verdad en disco: un creador perdido o robado se puede quitar o
// suspender (y con él se cierran todas sus sesiones, también las de sus Esme conectadas), crear-creador avisa si ya
// hay otro, y lo que se hace aquí queda en el registro como hecho por la línea de órdenes, no por la persona afectada.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearApp, crearContexto } from '../src/app.ts'
import { leerConfig } from '../src/config.ts'
import type { Ctx } from '../src/contexto.ts'
import { carteroConsola } from '../src/cuentas/cartero.ts'
import { passkeysDe } from '../src/cuentas/passkeys.ts'
import { identidadesDe, resolver } from '../src/cuentas/proveedores.ts'
import { crearSesionDispositivo, crearSesionWeb } from '../src/cuentas/sesiones.ts'
import { cambiarCorreo, obtenerOCrear, porCorreo } from '../src/cuentas/usuarios.ts'
import { ejecutar, todos, uno } from '../src/db/base.ts'
import { Navegador, Passkey, URL_FARO } from './ayuda.ts'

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

describe('las passkeys y cuentas enlazadas que deja un ladrón no sobreviven sin que nadie las mire', () => {
  type Opciones = { opciones: { challenge: string; user: { id: string } }; ceremonia: string }
  /** El ladrón, con la sesión robada en modo seguro, se deja su passkey y enlaza su GitHub a la cuenta. */
  async function ladronCon(correo: string) {
    expect(faro('crear-creador', '--correo', correo).codigo).toBe(0)
    const ladron = dentro(correo)
    const p = new Passkey()
    const alta = await (await ladron.json('/cuenta/passkeys/opciones')).json() as Opciones
    expect((await ladron.json('/cuenta/passkeys', { ceremonia: alta.ceremonia, respuesta: p.registrar(alta.opciones) })).status).toBe(200)
    const perfil = { sujeto: `gh-${correo}`, correo: 'ladron@gh.example', verificado: true, nombre: 'L', avatar: null }
    expect(resolver(ctx, 'github', perfil, { enlazarA: porCorreo(ctx, correo)!.id, ip: '203.0.113.66' }).ok).toBe(true)
    return { ladron, p }
  }
  /** Entra con esa passkey desde otro sitio y dice si llega al panel. */
  async function panelConPasskey(p: Passkey, ip: string) {
    const n = new Navegador(app, ip)
    const o = await (await n.json('/entrar/passkey/opciones')).json() as Opciones
    await n.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: p.firmar(o.opciones) })
    return (await n.get('/panel')).status
  }
  const accesos = (correo: string) => {
    const id = porCorreo(ctx, correo)!.id
    return { passkeys: passkeysDe(ctx, id).length, identidades: identidadesDe(ctx, id).length }
  }

  it('suspender las nombra (y dónde se añadieron) y dice cómo quitarlas', async () => {
    const { p } = await ladronCon('usuario@llaves1.com')
    expect(await panelConPasskey(p, '203.0.113.90')).toBe(200)
    const s = faro('suspender', '--correo', 'usuario@llaves1.com')
    expect(s.codigo, s.salida).toBe(0)
    expect(s.salida).toMatch(/«Chrome en Linux», añadida el \d{4}-\d{2}-\d{2} desde la IP 203\.0\.113\.66/)
    expect(s.salida).toMatch(/GitHub \(ladron@gh\.example\), enlazada el \d{4}-\d{2}-\d{2} desde la IP 203\.0\.113\.66/)
    expect(s.salida).toMatch(/faro quitar-accesos --correo usuario@llaves1\.com/)
  })

  it('crear-creador sobre esa cuenta suspendida se niega hasta que se decide qué hacer con ellas', async () => {
    const { p } = await ladronCon('usuario@llaves2.com')
    expect(faro('suspender', '--correo', 'usuario@llaves2.com').codigo).toBe(0)
    const c = faro('crear-creador', '--correo', 'usuario@llaves2.com')
    expect(c.codigo).not.toBe(0)
    expect(c.salida).toMatch(/«Chrome en Linux»/)
    expect(c.salida).toMatch(/GitHub \(ladron@gh\.example\)/)
    expect(c.salida).toMatch(/faro crear-creador --correo usuario@llaves2\.com --quitar-accesos/)
    expect(c.salida).toMatch(/--conservar-accesos/)
    // No la ha reactivado: la passkey del ladrón no vuelve a entrar.
    expect(porCorreo(ctx, 'usuario@llaves2.com')).toMatchObject({ papel: 'creador', estado: 'suspendida' })
    expect(await panelConPasskey(p, '203.0.113.91')).not.toBe(200)

    // Con --quitar-accesos las borra (y lo dice), cierra lo que hubiera abierto y sigue.
    const q = faro('crear-creador', '--correo', 'usuario@llaves2.com', '--quitar-accesos')
    expect(q.codigo, q.salida).toBe(0)
    expect(q.salida).toMatch(/«Chrome en Linux»/)
    expect(porCorreo(ctx, 'usuario@llaves2.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
    expect(accesos('usuario@llaves2.com')).toEqual({ passkeys: 0, identidades: 0 })
    expect(await panelConPasskey(p, '203.0.113.92')).not.toBe(200)
    const quitados = registroDe('usuario@llaves2.com', 'accesos_quitados')
    expect(quitados).toHaveLength(1)
    expect(quitados[0].actor_id).toBe('linea-de-ordenes')
    expect(JSON.parse(quitados[0].datos)).toMatchObject({ passkeys: ['Chrome en Linux'], identidades: ['github'] })
    // Y el panel lo cuenta en lo delicado, hecho por la línea de órdenes.
    const html = await (await dentro('usuario@llaves2.com').get('/panel/registro?evento=accesos_quitados')).text()
    expect(html).toContain('Le quitó 1 passkey y 1 cuenta enlazada (GitHub) y cerró 0 sesiones')
    expect(html).toContain('línea de órdenes')
  })

  it('con --conservar-accesos sigue y las deja (lo decide quien tiene el servidor)', async () => {
    const { p } = await ladronCon('usuario@llaves3.com')
    expect(faro('suspender', '--correo', 'usuario@llaves3.com').codigo).toBe(0)
    const c = faro('crear-creador', '--correo', 'usuario@llaves3.com', '--conservar-accesos')
    expect(c.codigo, c.salida).toBe(0)
    expect(porCorreo(ctx, 'usuario@llaves3.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
    expect(accesos('usuario@llaves3.com')).toEqual({ passkeys: 1, identidades: 1 })
    expect(await panelConPasskey(p, '203.0.113.93')).toBe(200)
    expect(faro('crear-creador', '--correo', 'usuario@llaves3.com', '--quitar-accesos', '--conservar-accesos').codigo).not.toBe(0)
  })

  it('para una cuenta nueva o activa, crear-creador no cambia', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@estrenada.com').codigo).toBe(0)
    const { p } = await ladronCon('usuario@llaves4.com')
    const c = faro('crear-creador', '--correo', 'usuario@llaves4.com')
    expect(c.codigo, c.salida).toBe(0)
    expect(accesos('usuario@llaves4.com')).toEqual({ passkeys: 1, identidades: 1 })
    expect(await panelConPasskey(p, '203.0.113.94')).toBe(200)
  })

  it('quitar-creador también las nombra, y quitar-accesos las borra y cierra sus sesiones', async () => {
    const { p } = await ladronCon('usuario@llaves5.com')
    const r = faro('quitar-creador', '--correo', 'usuario@llaves5.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(r.salida).toMatch(/«Chrome en Linux»/)
    expect(r.salida).toMatch(/faro quitar-accesos --correo usuario@llaves5\.com/)

    dentro('usuario@llaves5.com')
    const q = faro('quitar-accesos', '--correo', 'usuario@llaves5.com')
    expect(q.codigo, q.salida).toBe(0)
    expect(q.salida).toMatch(/«Chrome en Linux»/)
    expect(q.salida).toMatch(/GitHub/)
    expect(q.salida).toMatch(/2 sesiones/)
    expect(accesos('usuario@llaves5.com')).toEqual({ passkeys: 0, identidades: 0 })
    expect(abiertas('usuario@llaves5.com')).toBe(0)
    expect(registroDe('usuario@llaves5.com', 'accesos_quitados').map((x) => x.actor_id)).toEqual(['linea-de-ordenes'])
    // Y aunque alguien la reactive desde el panel, esa passkey ya no es de nadie.
    ejecutar(ctx.db, `update usuarios set estado = 'activa' where correo = 'usuario@llaves5.com'`)
    expect(await panelConPasskey(p, '203.0.113.95')).not.toBe(200)

    const otra = faro('quitar-accesos', '--correo', 'usuario@llaves5.com')
    expect(otra.codigo, otra.salida).toBe(0)
    expect(otra.salida).toMatch(/no tenía passkeys ni cuentas enlazadas/)
    expect(faro('quitar-accesos', '--correo', 'nadie@ejemplo.com').codigo).toBe(1)
    expect(faro('ayuda').salida).toMatch(/quitar-accesos --correo/)
  })

  it('quitar-accesos a un creador que sigue activo corta también lo que dejó el ladrón: su llave de publicar y sus invitaciones sin usar', async () => {
    // operador recupera su cuenta sin sacarse a sí mismo: el ladrón ya no entra, pero lo que dejó hecho tampoco puede seguir.
    const { ladron } = await ladronCon('usuario@llaves6.com')
    const llave = (await (await ladron.formulario('/panel/llaves', { nombre: 'del ladrón' })).text()).match(/faro_pub_[\w-]+/)![0]
    expect((await ladron.formulario('/panel/invitaciones', { correo: 'complice6@ejemplo.com', papel: 'equipo' })).headers.get('location')).toBe('/panel/invitaciones?aviso=invitada')
    const token = cartero.buzon.filter((c) => c.para === 'complice6@ejemplo.com').at(-1)!.texto.match(/\/invitacion\/([\w-]+)/)![1]

    const q = faro('quitar-accesos', '--correo', 'usuario@llaves6.com')
    expect(q.codigo, q.salida).toBe(0)
    expect(q.salida).toMatch(/«del ladrón»/)
    expect(q.salida).toContain('complice6@ejemplo.com')
    expect(porCorreo(ctx, 'usuario@llaves6.com')).toMatchObject({ papel: 'creador', estado: 'activa' })
    // La llave ya no publica ni retira nada (sin llave válida, 401; con una válida y sin esa versión sería 404).
    const retirar = await app.request(`${URL_FARO}/v1/versiones/v_robada/retirar`, { method: 'POST', headers: { authorization: `Bearer ${llave}`, 'x-forwarded-for': '203.0.113.66' } })
    expect(retirar.status).toBe(401)
    // Y la invitación ya no deja entrar al cómplice.
    expect((await new Navegador(app, '203.0.113.96').formulario(`/invitacion/${token}`, {})).status).toBe(410)
    expect(porCorreo(ctx, 'complice6@ejemplo.com')).toBeUndefined()
    expect(registroDe('usuario@llaves6.com', 'llave_api_revocada').map((x) => x.actor_id)).toEqual(['linea-de-ordenes'])
    expect(registroDe('usuario@llaves6.com', 'invitacion_anulada').map((x) => [x.actor_id, JSON.parse(x.datos).correo])).toEqual([['linea-de-ordenes', 'complice6@ejemplo.com']])
  })

  it('las órdenes que propone crear-creador se pueden pegar enteras: lo que explica va detrás de un #', async () => {
    await ladronCon('usuario@llaves7.com')
    expect(faro('suspender', '--correo', 'usuario@llaves7.com').codigo).toBe(0)
    const c = faro('crear-creador', '--correo', 'usuario@llaves7.com')
    expect(c.codigo).not.toBe(0)
    const lineas = c.salida.split('\n').filter((l) => l.trim().startsWith('faro crear-creador'))
    expect(lineas).toHaveLength(2)
    for (const l of lineas) expect(l).toMatch(/^ *faro crear-creador --correo usuario@llaves7\.com --(quitar|conservar)-accesos +# \S/)
  })

  it('dice los cambios de correo, y si el correo ya no es de nadie, de qué cuenta fue', async () => {
    const { ladron } = await ladronCon('usuario@llaves6.com')
    expect((await ladron.formulario('/cuenta/correo', { nuevo: 'ladron@robado.example' })).status).toBe(303)
    expect((await ladron.formulario('/cuenta/correo/confirmar', { codigo: cartero.buzon.filter((c) => c.para === 'ladron@robado.example').at(-1)!.texto.match(/\b(\d{6})\b/)![1] })).status).toBe(303)
    expect(porCorreo(ctx, 'ladron@robado.example')).toBeTruthy()

    const viejo = faro('suspender', '--correo', 'usuario@llaves6.com')
    expect(viejo.codigo).toBe(1)
    expect(viejo.salida).toMatch(/faro suspender --correo ladron@robado\.example/)

    const s = faro('suspender', '--correo', 'ladron@robado.example')
    expect(s.codigo, s.salida).toBe(0)
    expect(s.salida).toMatch(/de usuario@llaves6\.com a ladron@robado\.example/)
    expect(s.salida).toMatch(/203\.0\.113\.66/)
  })
})

describe('lo que viene de la base no manda en la terminal del creador', () => {
  /** Los caracteres de control o invisibles que quedan en la salida (los saltos de línea son de la terminal). */
  const crudos = (s: string) => s.replace(/\n/g, '').match(/[\p{Cc}\p{Cf}]/gu) ?? []
  type Opciones = { opciones: { challenge: string; user: { id: string } }; ceremonia: string }

  it('correos, nombres de llaves y de passkeys con caracteres de control o invisibles se ven escapados', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@control.com').codigo).toBe(0)
    const ladron = dentro('usuario@control.com')
    // Cuentas de antes del arreglo, cuando el correo pasaba: una con un CSI 8 m (oculta lo que sigue), otra con un RLO.
    for (const correo of ['cuate\u009b8m@malo.example', 'a\u202eb@malo.example']) {
      const u = obtenerOCrear(ctx, correo, { via: 'prueba' }).usuario
      expect((await ladron.formulario(`/panel/personas/${u.id}`, { papel: 'equipo' })).status).toBe(303)
    }
    expect((await ladron.formulario('/panel/llaves', { nombre: 'mía' })).status).toBe(200)
    const p = new Passkey()
    const alta = await (await ladron.json('/cuenta/passkeys/opciones')).json() as Opciones
    expect((await ladron.json('/cuenta/passkeys', { ceremonia: alta.ceremonia, respuesta: p.registrar(alta.opciones) })).status).toBe(200)
    const id = passkeysDe(ctx, porCorreo(ctx, 'usuario@control.com')!.id)[0].id
    // Hoy los nombres se limpian al guardarlos (nombreLimpio); estos son nombres de antes, que la base aún puede tener.
    ejecutar(ctx.db, `update llaves_api set nombre = ? where nombre = 'mía'`, 'mía\u202e\u2066')
    ejecutar(ctx.db, 'update passkeys set nombre = ? where id = ?', 'Chrome\u202e en Linux', id)

    const r = faro('quitar-creador', '--correo', 'usuario@control.com')
    expect(r.codigo, r.salida).toBe(0)
    expect(crudos(r.salida)).toEqual([])
    expect(r.salida).toContain('cuate\\u{9b}8m@malo.example')
    expect(r.salida).toContain('a\\u{202e}b@malo.example')
    expect(r.salida).toContain('«mía\\u{202e}\\u{2066}»')
    expect(r.salida).toContain('«Chrome\\u{202e} en Linux»')

    // Lo que escribe quien usa la terminal, tampoco.
    const nadie = faro('suspender', '--correo', 'nadie\u009b8m@malo.example')
    expect(nadie.codigo).toBe(1)
    expect(crudos(nadie.salida)).toEqual([])
    expect(nadie.salida).toContain('nadie\\u{9b}8m@malo.example')
    const nuevo = faro('crear-creador', '--correo', 'otro\u009b8m@malo.example')
    expect(nuevo.codigo).toBe(1)
    expect(nuevo.salida).toMatch(/no es válido/)
    expect(crudos(nuevo.salida)).toEqual([])
  })

  it('las órdenes que propone se pegan tal cual en la terminal: encuentran la cuenta y no ejecutan nada', async () => {
    expect(faro('crear-creador', '--correo', 'usuario@pegar.com').codigo).toBe(0)
    const ladron = dentro('usuario@pegar.com')
    // Correos que valen (o valían): con un CSI, con una orden de la terminal entre acentos graves y uno que empieza por
    // «-» (pegado tras --correo con un espacio, la línea de órdenes lo tomaría por otra opción).
    const raros = ['c\u009b8m@pegar.example', 'x`touch${IFS}pegado`@pegar.example', '-guion@pegar.example']
    for (const correo of raros) {
      const u = obtenerOCrear(ctx, correo, { via: 'prueba' }).usuario
      expect((await ladron.formulario(`/panel/personas/${u.id}`, { papel: 'equipo' })).status).toBe(303)
    }
    const r = faro('quitar-creador', '--correo', 'usuario@pegar.com')
    expect(r.codigo, r.salida).toBe(0)
    const ordenes = r.salida.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('para quitarle el papel: ')).map((l) => l.slice('para quitarle el papel: '.length))
    expect(ordenes).toHaveLength(3)

    const carpeta = mkdtempSync(join(tmpdir(), 'faro-pegar-'))
    try {
      for (const orden of ordenes) {
        // Como si el creador la pegara en su terminal, con «faro» siendo esta línea de órdenes.
        const x = spawnSync('bash', ['-c', `faro() { "$NODO" --disable-warning=ExperimentalWarning "$CLI" "$@"; }\n${orden}`], {
          cwd: carpeta, encoding: 'utf8', timeout: 30_000,
          env: { PATH: process.env.PATH, FARO_URL: URL_FARO, FARO_DATOS: datos, NODO: process.execPath, CLI },
        })
        expect(x.status, `${orden}\n${x.stdout}${x.stderr}`).toBe(0)
      }
      expect(readdirSync(carpeta)).toEqual([])
    } finally {
      rmSync(carpeta, { recursive: true, force: true })
    }
    for (const correo of raros) expect(porCorreo(ctx, correo)!.papel).toBe('usuario')
  })

  it('una cuenta de antes con un correo que hoy no valdría se sigue encontrando y cambiando, con su correo tal cual o escrito', () => {
    const vieja = 'vieja‮@antes.example'
    // De antes del arreglo, cuando ese correo pasaba: con su GitHub enlazado y el correo cambiado a ese.
    const { id } = obtenerOCrear(ctx, 'vieja-antes@antes.example', { via: 'prueba' }).usuario
    const perfil = { sujeto: 'gh-vieja', correo: 'vieja@gh.example', verificado: true, nombre: 'V', avatar: null }
    expect(resolver(ctx, 'github', perfil, { enlazarA: id, ip: '203.0.113.67' }).ok).toBe(true)
    expect(cambiarCorreo(ctx, id, vieja, '203.0.113.67')).toBe(true)
    const escrita = 'vieja\\u{202e}@antes.example' // como la enseña la terminal
    // Con el correo tal cual (copiado del panel, por ejemplo).
    const tal = faro('papel', '--correo', vieja, '--papel', 'probador')
    expect(tal.codigo, tal.salida).toBe(0)
    expect(crudos(tal.salida)).toEqual([])
    expect(porCorreo(ctx, vieja)!.papel).toBe('probador')
    // Con la forma escrita (también en mayúsculas).
    const p = faro('papel', '--correo', 'Vieja\\u{202E}@Antes.example', '--papel', 'usuario')
    expect(p.codigo, p.salida).toBe(0)
    expect(p.salida).toContain(escrita)
    expect(porCorreo(ctx, vieja)!.papel).toBe('usuario')
    // A un correo así ya no le llegan códigos (no se puede pedir uno): la terminal no promete que le quede esa entrada.
    const s = faro('suspender', '--correo', escrita)
    expect(s.codigo, s.salida).toBe(0)
    expect(crudos(s.salida)).toEqual([])
    expect(porCorreo(ctx, vieja)!.estado).toBe('suspendida')
    expect(s.salida).toMatch(/GitHub \(vieja@gh\.example\)/)
    expect(s.salida).toContain(`de vieja-antes@antes.example a ${escrita}`)
    expect(s.salida).toMatch(/no le llegan códigos/)
    expect(s.salida).not.toMatch(/le quedará el código|El código para entrar llega/)
    const qa = faro('quitar-accesos', '--correo', escrita)
    expect(qa.codigo, qa.salida).toBe(0)
    expect(qa.salida).toMatch(/1 cuenta enlazada \(GitHub de vieja@gh\.example\)/)
    expect(qa.salida).toMatch(/no le llegan códigos/)
    expect(qa.salida).not.toMatch(/le queda el código/)
    const c = faro('crear-creador', '--correo', escrita)
    expect(c.codigo, c.salida).toBe(0)
    expect(crudos(c.salida)).toEqual([])
    expect(porCorreo(ctx, vieja)).toMatchObject({ papel: 'creador', estado: 'activa' })
    expect(c.salida).toMatch(/no le llegan códigos/)
    expect(c.salida).not.toMatch(/con ese correo/)
    const q = faro('quitar-creador', '--correo', escrita)
    expect(q.codigo, q.salida).toBe(0)
    expect(porCorreo(ctx, vieja)).toMatchObject({ papel: 'usuario', estado: 'suspendida' })
    // Pero un correo así no da cuenta nueva, tampoco escrito.
    const n = faro('crear-creador', '--correo', 'nueva\\u{202e}@antes.example')
    expect(n.codigo).toBe(1)
    expect(n.salida).toMatch(/no es válido/)
    expect(porCorreo(ctx, 'nueva‮@antes.example')).toBeUndefined()
  })

  it('la línea de órdenes solo escribe por decir y avisar, que solo aceptan lo que hace t (la plantilla que escapa)', () => {
    const fuente = readFileSync(CLI, 'utf8')
    expect(fuente.match(/\bconsole\.\w+/g)).toEqual(['console.log', 'console.error'])
    expect(fuente).not.toMatch(/process\.(stdout|stderr)/)
  })

  it('lo que se escribe en la orden tampoco: una opción, una orden o un nombre de llave', () => {
    const opcionRara = faro('suspender', '--correo\u009b8m', 'x@ejemplo.com')
    expect(opcionRara.codigo).toBe(1)
    expect(crudos(opcionRara.salida)).toEqual([])
    expect(opcionRara.salida).toContain('--correo\\u{9b}8m')
    expect(opcionRara.salida).not.toMatch(/\n\s+at /) // un aviso, no una traza
    const ordenRara = faro('suspende‮r')
    expect(ordenRara.codigo).toBe(1)
    expect(crudos(ordenRara.salida)).toEqual([])
    expect(ordenRara.salida).toContain('No conozco «suspende\\u{202e}r»')
    expect(ordenRara.salida).toMatch(/faro quitar-accesos --correo/) // y la ayuda entera, con sus líneas
    const llave = faro('llave-publicar', '--nombre', 'portátil‮\u009b8m')
    expect(llave.codigo, llave.salida).toBe(0)
    expect(crudos(llave.salida)).toEqual([])
    expect(llave.salida).toContain('«portátil\\u{202e}\\u{9b}8m»')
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

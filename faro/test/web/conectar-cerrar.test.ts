// Una Esme aprobada y que aún no ha recogido su sesión vale lo que vale la sesión web que la aprobó. Si esa sesión se
// cierra (salir, cerrarla desde otra, «cerrar en todos», suspender la cuenta), el código ya no da sesión, ni siquiera
// si la cuenta vuelve a estar activa: quien se coló con una cookie robada no se lleva una sesión de un año creada
// después de que la persona cerrara todo.
import { describe, expect, it } from 'vitest'
import { cambiarEstado, crearCreador, porCorreo } from '../../src/cuentas/usuarios.ts'
import { montar, type Faro, type Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const DATOS = { cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01' }
const IP_ESME = '203.0.113.66'

const pedirCodigo = async (f: Faro) => await (await f.pedir('/v1/dispositivo/codigo', { ...form(DATOS), ip: IP_ESME })).json() as Record<string, string>
const sondear = async (f: Faro, deviceCode: string) => {
  f.avanzar(6_000)
  return await (await f.pedir('/v1/dispositivo/token', { ...form({ grant_type: GRANT, device_code: deviceCode }), ip: IP_ESME })).json() as Record<string, unknown>
}

/** Escribe el código en el navegador y lo aprueba, sin que la Esme lo recoja todavía. */
async function aprobada(f: Faro, n: Navegador) {
  const p = await pedirCodigo(f)
  expect((await n.formulario('/conectar', { codigo: p.user_code })).status).toBe(200)
  expect((await n.formulario('/conectar', { codigo: p.user_code, decision: 'aprobar' })).status).toBe(200)
  return p.device_code
}

/** La persona entra y alguien se lleva solo la cookie de su sesión a otro navegador: comparten la sesión. */
async function robada(f: Faro) {
  const victima = f.navegador('192.0.2.10')
  await victima.entrarConCodigo(f, 'ana@ejemplo.com')
  const ladron = f.navegador('203.0.113.200')
  for (const [k, v] of victima.cookies) if (/sesion/.test(k)) ladron.cookies.set(k, v)
  expect((await ladron.get('/cuenta')).status).toBe(200)
  return { victima, ladron }
}

describe('cerrar la sesión que aprobó una Esme anula lo que aprobó', () => {
  it('salir: la Esme del ladrón no recoge la sesión, ni a la segunda', async () => {
    const f = montar()
    const { victima, ladron } = await robada(f)
    const codigo = await aprobada(f, ladron)
    expect((await victima.formulario('/salir', {})).status).toBe(303)
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
    expect(await sondear(f, codigo)).not.toHaveProperty('access_token')
    expect(f.ctx.db.prepare(`select count(*) as n from sesiones where tipo = 'dispositivo'`).get()).toEqual({ n: 0 })
  })

  it('cerrarla desde otra sesión de la cuenta', async () => {
    const f = montar()
    const { ladron } = await robada(f)
    const codigo = await aprobada(f, ladron)
    const otra = f.navegador('192.0.2.11')
    await otra.entrarConCodigo(f, 'ana@ejemplo.com')
    const robadaId = (f.ctx.db.prepare(`select id from sesiones where ip = '192.0.2.10'`).get() as { id: string }).id
    expect((await otra.formulario(`/cuenta/sesiones/${robadaId}/cerrar`, {})).status).toBe(303)
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
  })

  it('«cerrar en todos» desde otra sesión: tampoco a los 9 minutos', async () => {
    const f = montar()
    const { ladron } = await robada(f)
    const codigo = await aprobada(f, ladron)
    const otra = f.navegador('192.0.2.11')
    await otra.entrarConCodigo(f, 'ana@ejemplo.com')
    expect((await otra.formulario('/cuenta/sesiones/cerrar-todas', {})).status).toBe(303)
    f.avanzar(9 * 60_000)
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
  })

  it('«cerrar en todos» desde la sesión que la aprobó no le quita su propia Esme', async () => {
    const f = montar()
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const otra = f.navegador('192.0.2.11')
    await otra.entrarConCodigo(f, 'ana@ejemplo.com')
    const codigo = await aprobada(f, ana)
    expect((await ana.formulario('/cuenta/sesiones/cerrar-todas', {})).status).toBe(303)
    expect(await sondear(f, codigo)).toMatchObject({ token_type: 'Bearer' })
  })

  it('suspender la cuenta desde el panel y reactivarla: el código no revive', async () => {
    const f = montar()
    crearCreador(f.ctx, 'usuario@ejemplo.com', 'Operador')
    const operador = f.navegador('198.51.100.1')
    await operador.entrarConCodigo(f, 'usuario@ejemplo.com')
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const codigo = await aprobada(f, ana)
    const idAna = porCorreo(f.ctx, 'ana@ejemplo.com')!.id
    expect((await operador.formulario(`/panel/personas/${idAna}`, { estado: 'suspendida' })).status).toBe(303)
    expect((await operador.formulario(`/panel/personas/${idAna}`, { estado: 'activa' })).status).toBe(303)
    expect(porCorreo(f.ctx, 'ana@ejemplo.com')!.estado).toBe('activa')
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
  })

  it('suspender y recuperar la cuenta con crear-creador (sin passkeys): ni sondeando entre medias ni después', async () => {
    const f = montar()
    const { ladron } = await robada(f)
    const codigo = await aprobada(f, ladron)
    const ana = porCorreo(f.ctx, 'ana@ejemplo.com')!
    cambiarEstado(f.ctx, ana.id, 'suspendida', 'linea', 'linea')
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
    crearCreador(f.ctx, 'ana@ejemplo.com', '')
    expect(porCorreo(f.ctx, 'ana@ejemplo.com')!.estado).toBe('activa')
    expect(await sondear(f, codigo)).not.toHaveProperty('access_token')
  })

  it('lo que se anula al sondear queda anulado, aunque la sesión que lo aprobó vuelva a valer', async () => {
    const f = montar()
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const codigo = await aprobada(f, ana)
    // Una cuenta inactiva sin que nadie cerrara sus sesiones (ningún camino del Faro lo hace hoy: suspender las cierra).
    f.ctx.db.prepare(`update usuarios set estado = 'suspendida'`).run()
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
    f.ctx.db.prepare(`update usuarios set estado = 'activa'`).run()
    expect((await ana.get('/cuenta')).status).toBe(200)
    expect(await sondear(f, codigo)).not.toHaveProperty('access_token')
  })

  it('suspender y recuperar sin sondear entre medias tampoco la deja entrar', async () => {
    const f = montar()
    const { ladron } = await robada(f)
    const codigo = await aprobada(f, ladron)
    const ana = porCorreo(f.ctx, 'ana@ejemplo.com')!
    cambiarEstado(f.ctx, ana.id, 'suspendida', 'linea', 'linea')
    crearCreador(f.ctx, 'ana@ejemplo.com', '')
    expect(await sondear(f, codigo)).toMatchObject({ error: 'access_denied' })
  })
})

describe('cuando lo anula cerrar la sesión, la Esme no oye «dijiste que no»', () => {
  const ANULADA = { error: 'access_denied', motivo: 'sesion-cerrada', mensaje: 'La sesión del navegador que lo aprobó se cerró antes de que Esme entrara: vuelve a conectarla.' }

  it('quien aprueba su propia Esme y sale antes del siguiente sondeo: la respuesta dice que fue la sesión, también a la segunda', async () => {
    const f = montar()
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const codigo = await aprobada(f, ana)
    expect((await ana.formulario('/salir', {})).status).toBe(303)
    expect(await sondear(f, codigo)).toEqual(ANULADA)
    expect(await sondear(f, codigo)).toEqual(ANULADA)
    expect(f.ctx.db.prepare(`select count(*) as n from sesiones where tipo = 'dispositivo'`).get()).toEqual({ n: 0 })
  })

  it('un «no» en el navegador sigue siendo un «no», sin motivo', async () => {
    const f = montar()
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const p = await pedirCodigo(f)
    expect((await ana.formulario('/conectar', { codigo: p.user_code })).status).toBe(200)
    expect((await ana.formulario('/conectar', { codigo: p.user_code, decision: 'denegar' })).status).toBe(200)
    expect(await sondear(f, p.device_code)).toEqual({ error: 'access_denied', mensaje: 'Se rechazó en el navegador.' })
  })

  it('la página de «Esme conectada» avisa de que salir antes de que entre la desconecta', async () => {
    const f = montar()
    const ana = f.navegador('192.0.2.10')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const p = await pedirCodigo(f)
    expect((await ana.formulario('/conectar', { codigo: p.user_code })).status).toBe(200)
    const html = (await (await ana.formulario('/conectar', { codigo: p.user_code, decision: 'aprobar' })).text()).replace(/\s+/g, ' ')
    expect(html).toContain('Esme conectada')
    expect(html).toContain('No salgas de tu cuenta hasta que Esme te diga que ha entrado: salir la desconecta.')
  })
})

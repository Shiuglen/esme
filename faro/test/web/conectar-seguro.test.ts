// Conectar una Esme sin que otro cuele la suya (RFC 8628 §5.4). Un enlace con el código ya puesto no basta para
// aprobar: la persona escribe el código que ve en su propia Esme. La página dice qué es lo que declara el equipo y qué
// ve el Faro, avisa si el código se pidió desde otra red, no enseña ediciones ni sistemas inventados, y cada Esme que
// entra en la cuenta manda su correo de aviso.
import { describe, expect, it } from 'vitest'
import { ejecutar } from '../../src/db/base.ts'
import { montar, type Faro, type Navegador } from '../ayuda.ts'

const form = (campos: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(campos), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const DATOS = { cliente: 'esme-escritorio', nombre: 'portátil', sistema: 'linux-x64', edicion: 'esme', version: '0.2.0', instalacion: 'inst_portatil_01' }

async function pedirCodigo(f: Faro, datos: Record<string, string> = {}, ip = '198.51.100.7') {
  const r = await f.pedir('/v1/dispositivo/codigo', { ...form({ ...DATOS, ...datos }), ip })
  return { status: r.status, cuerpo: await r.json() as Record<string, string> }
}
const sondear = async (f: Faro, deviceCode: string, ip = '198.51.100.7') => {
  f.avanzar(6_000)
  return await (await f.pedir('/v1/dispositivo/token', { ...form({ grant_type: GRANT, device_code: deviceCode }), ip })).json() as Record<string, unknown>
}
const avisos = (f: Faro, correo: string) => f.cartero.buzon.filter((c) => c.para === correo && /nuevo inicio de sesión/i.test(c.asunto)).length
const texto = async (r: Response) => (await r.text()).replace(/\s+/g, ' ')

async function dentro(correo = 'ana@ejemplo.com', ip = '198.51.100.7') {
  const f = montar()
  const n = f.navegador(ip)
  await n.entrarConCodigo(f, correo)
  return { f, n }
}

/** Lo que hace la persona: escribe el código que le enseña su Esme y lo aprueba. */
async function escribirYAprobar(n: Navegador, codigo: string) {
  const ficha = await n.formulario('/conectar', { codigo })
  expect(ficha.status).toBe(200)
  return n.formulario('/conectar', { codigo, decision: 'aprobar' })
}

describe('un código que llega en el enlace no se da por bueno', () => {
  it('el enlace de otro, tras entrar con siguiente, no enseña su equipo ni deja aprobarlo', async () => {
    const f = montar()
    // El atacante pide un código con un nombre que tranquiliza, desde su red.
    const { cuerpo: pedido } = await pedirCodigo(f, { nombre: 'portatil-de-ana (este equipo)', edicion: 'esme-dev' }, '203.0.113.66')
    // La víctima entra con el enlace que le mandaron y aterriza en /conectar con el código del atacante ya puesto.
    const v = f.navegador('192.0.2.200')
    const ir = await v.entrarConCodigo(f, 'ana@ejemplo.com', `/conectar?codigo=${pedido.user_code}`)
    expect(ir).toBe(`/conectar?codigo=${pedido.user_code}`)
    const pagina = await texto(await v.get(ir!))
    expect(pagina).not.toContain('portatil-de-ana')
    expect(pagina).not.toContain(pedido.user_code)
    expect(pagina).toMatch(/escríbelo tú/i)
    expect(pagina).not.toContain('value="aprobar"')
    // Aunque mande el formulario de aprobar a mano (está en modo seguro: acaba de entrar), no vale.
    const r = await v.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })
    expect(r.status).toBe(400)
    expect(await texto(r)).toMatch(/escribe/i)
    expect(await sondear(f, pedido.device_code, '203.0.113.66')).toMatchObject({ error: 'authorization_pending' })
  })

  it('el camino de siempre: la app abre el enlace, la persona escribe su código y aprueba', async () => {
    const { f, n } = await dentro()
    const { cuerpo: pedido } = await pedirCodigo(f)
    const aterriza = await texto(await n.get(new URL(pedido.verification_uri_complete).pathname + new URL(pedido.verification_uri_complete).search))
    expect(aterriza).toContain('name="codigo"')
    expect(aterriza).not.toContain('portátil')
    // Escribirlo en minúsculas y con un espacio también vale.
    const ficha = await texto(await n.formulario('/conectar', { codigo: pedido.user_code.toLowerCase().replace('-', ' ') }))
    expect(ficha).toContain('portátil')
    expect(ficha).toContain('value="aprobar"')
    expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(200)
    expect(await sondear(f, pedido.device_code)).toMatchObject({ token_type: 'Bearer' })
  })

  it('si hay que confirmar que eres tú, al volver no hay que escribirlo otra vez', async () => {
    const { f, n } = await dentro()
    f.avanzar(11 * 60_000)
    const { cuerpo: pedido } = await pedirCodigo(f)
    await n.formulario('/conectar', { codigo: pedido.user_code })
    const aprobar = await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })
    const reauth = aprobar.headers.get('location')!
    expect(reauth).toMatch(/^\/reautenticar\?siguiente=/)
    const siguiente = new URL(reauth, 'http://x').searchParams.get('siguiente')!
    expect((await n.formulario('/reautenticar/correo', { siguiente })).status).toBe(303)
    const vuelta = await n.formulario('/reautenticar/codigo', { codigo: f.codigoPara('ana@ejemplo.com') })
    expect(vuelta.headers.get('location')).toBe(siguiente)
    // Este navegador ya escribió ese código: vuelve a la ficha, no al formulario.
    expect(await texto(await n.get(siguiente))).toContain('value="aprobar"')
    expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(200)
    expect(await sondear(f, pedido.device_code)).toMatchObject({ token_type: 'Bearer' })
  })

  it('lo que escribió un navegador no lo aprueba otro', async () => {
    const { f, n } = await dentro()
    const otro = f.navegador('198.51.100.8')
    await otro.entrarConCodigo(f, 'ana@ejemplo.com')
    const { cuerpo: pedido } = await pedirCodigo(f)
    await n.formulario('/conectar', { codigo: pedido.user_code })
    expect((await otro.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(400)
    expect(await sondear(f, pedido.device_code)).toMatchObject({ error: 'authorization_pending' })
  })
})

describe('lo que dice el equipo y lo que ve el Faro', () => {
  it('el nombre sale como lo que el equipo dice llamarse, con la IP y la hora que ve el Faro', async () => {
    const { f, n } = await dentro()
    const { cuerpo: pedido } = await pedirCodigo(f, { nombre: 'portátil de Ana' })
    const ficha = await texto(await n.formulario('/conectar', { codigo: pedido.user_code }))
    expect(ficha).toMatch(/dice llamarse <bdi>«portátil de Ana»<\/bdi>/i)
    expect(ficha).toContain('IP 198.51.100.x')
    expect(ficha).toContain('<time')
    expect(ficha).not.toMatch(/otra red/)
  })

  it('avisa en grande si el código se pidió desde otra red', async () => {
    const { f, n } = await dentro()
    const { cuerpo: pedido } = await pedirCodigo(f, {}, '203.0.113.66')
    const ficha = await texto(await n.formulario('/conectar', { codigo: pedido.user_code }))
    expect(ficha).toMatch(/aviso-mal[^>]*>[^<]*Este código se pidió desde otra red/)
    expect(ficha).toContain('IP 203.0.113.x')
    expect(ficha).toContain('IP 198.51.100.x')
  })

  it('la misma red (otra IP del mismo /24) no avisa', async () => {
    const { f, n } = await dentro()
    const { cuerpo: pedido } = await pedirCodigo(f, {}, '198.51.100.200')
    expect(await texto(await n.formulario('/conectar', { codigo: pedido.user_code }))).not.toMatch(/otra red/)
  })

  it('ediciones, sistemas y versiones inventados no piden código', async () => {
    const f = montar()
    const malos: Record<string, string>[] = [{ edicion: 'Esme (verificada)' }, { sistema: 'linux-x64 de Ana' }, { version: 'la de siempre' }]
    for (const malo of malos) {
      const r = await pedirCodigo(f, malo)
      expect(r.status).toBe(400)
      expect(r.cuerpo).toMatchObject({ error: 'invalid_request' })
    }
    expect((await pedirCodigo(f, { edicion: 'esme-dev', sistema: 'mac-arm64', version: '0.3.0-beta.2' })).status).toBe(200)
    // Lo que no se dice, no se inventa: sin edición ni sistema también vale.
    expect((await f.pedir('/v1/dispositivo/codigo', form({ cliente: 'esme-escritorio' }))).status).toBe(200)
  })

  it('un código guardado con una edición que Esme no conoce no se enseña ni se aprueba', async () => {
    const { f, n } = await dentro()
    const { cuerpo: pedido } = await pedirCodigo(f)
    ejecutar(f.ctx.db, `update dispositivos_pendientes set edicion = 'Esme oficial'`)
    const ficha = await texto(await n.formulario('/conectar', { codigo: pedido.user_code }))
    expect(ficha).not.toContain('Esme oficial')
    expect(ficha).not.toContain('value="aprobar"')
    expect((await n.formulario('/conectar', { codigo: pedido.user_code, decision: 'aprobar' })).status).toBe(400)
    expect(await sondear(f, pedido.device_code)).toMatchObject({ error: 'authorization_pending' })
  })
})

describe('el aviso por correo', () => {
  it('cada Esme que entra en la cuenta manda su aviso, aunque diga ser igual que otra', async () => {
    const { f, n } = await dentro()
    for (const ip of ['198.51.100.7', '203.0.113.66']) {
      const { cuerpo: pedido } = await pedirCodigo(f, {}, ip)
      expect((await escribirYAprobar(n, pedido.user_code)).status).toBe(200)
      expect(await sondear(f, pedido.device_code, ip)).toMatchObject({ token_type: 'Bearer' })
    }
    expect(avisos(f, 'ana@ejemplo.com')).toBe(2)
    const ultimo = [...f.cartero.buzon].reverse().find((c) => /nuevo inicio de sesión/i.test(c.asunto))!
    expect(ultimo.texto).toContain('203.0.113.x')
  })
})

describe('el aviso de un navegador nuevo, con lo que ve el Faro', () => {
  const avisosWeb = (f: Faro) => f.cartero.buzon.filter((c) => c.para === 'ana@ejemplo.com' && /nuevo inicio de sesión/i.test(c.asunto))
  const pasarCookieDeNavegador = (de: Navegador, a: Navegador) => { for (const [k, v] of de.cookies) if (/navegador/.test(k)) a.cookies.set(k, v) }

  it('quien entra con un código robado y se hace pasar por el mismo navegador recibe su aviso', async () => {
    const { f } = await dentro()
    // El atacante copia el User-Agent de la víctima (Chrome en Linux), pero entra desde su red y su navegador.
    await f.navegador('203.0.113.66').entrarConCodigo(f, 'ana@ejemplo.com')
    const avisos = avisosWeb(f)
    expect(avisos).toHaveLength(1)
    expect(avisos[0].texto).toContain('203.0.113.x')
  })

  it('el mismo navegador no avisa aunque cambie de red', async () => {
    const { f, n } = await dentro()
    await n.formulario('/salir', {})
    const deViaje = f.navegador('203.0.113.66')
    pasarCookieDeNavegador(n, deViaje)
    await deViaje.entrarConCodigo(f, 'ana@ejemplo.com')
    expect(avisosWeb(f)).toHaveLength(0)
  })

  it('una ventana privada en la misma red y con el mismo navegador no avisa', async () => {
    const { f } = await dentro()
    await f.navegador('198.51.100.9').entrarConCodigo(f, 'ana@ejemplo.com')
    expect(avisosWeb(f)).toHaveLength(0)
  })

  it('otro navegador en la misma red sí avisa', async () => {
    const { f } = await dentro()
    await f.navegador('198.51.100.9', 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0').entrarConCodigo(f, 'ana@ejemplo.com')
    expect(avisosWeb(f)).toHaveLength(1)
  })
})

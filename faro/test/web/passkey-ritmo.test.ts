// Entrar con passkey frente a quien inunda: POST /entrar/passkey tiene su propio límite por IP (pedir las opciones
// tiene el suyo, y el autorrelleno lo gasta en cada carga de /entrar), una petición sin ceremonia (un `{}` repetido sin
// navegador) no escribe en el registro, y las entradas fallidas tienen un tope por hora: pasado el tope, una sola fila
// las cuenta. Pedir opciones para añadir una passkey también tiene límite. Son los ataques de la revisión de seguridad
// del 31-oct que tapaban el registro del panel con «entradas fallidas» y llenaban la tabla de ceremonias.
import { describe, expect, it } from 'vitest'
import { anotar, anotarEntradaFallida, registroReciente, TOPE_FALLIDAS_POR_HORA } from '../../src/cuentas/registro.ts'
import { montar, Passkey, type Faro, type Navegador } from '../ayuda.ts'

const HORA = 60 * 60_000
const fallidas = (f: Faro) => (f.ctx.db.prepare("select count(*) n from registro where evento = 'entrada_fallida'").get() as { n: number }).n
const resumenes = (f: Faro) => (f.ctx.db.prepare("select * from registro where evento = 'entradas_fallidas_resumidas' order by id").all() as { datos: string; ip: string | null }[])
  .map((r) => ({ ...JSON.parse(r.datos) as { cuenta: number; desde: number; hasta: number }, ip: r.ip }))
type Opciones = { opciones: { challenge: string; user: { id: string } }; ceremonia: string }

/** Un intento de entrar de verdad (con su ceremonia) con una passkey que no es de nadie: falla y se anota. */
async function fallarConPasskey(n: Navegador) {
  const o = await (await n.json('/entrar/passkey/opciones')).json() as Opciones
  expect((await n.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: new Passkey().firmar(o.opciones) })).status).toBe(400)
}

describe('entrar con passkey: límite y registro', () => {
  it('un anónimo que repite POST /entrar/passkey choca con el límite y no llena el registro', async () => {
    const f = montar()
    const n = f.navegador('203.0.113.66')
    const estados: number[] = []
    for (let i = 0; i < 40; i++) estados.push((await n.json('/entrar/passkey', {})).status)
    expect(estados.slice(0, 30).every((s) => s === 400)).toBe(true)
    expect(estados.slice(30).every((s) => s === 429)).toBe(true)
    expect(fallidas(f)).toBe(0)
    // Otra IP no paga lo de esta.
    expect((await f.navegador('203.0.113.67').json('/entrar/passkey', {})).status).toBe(400)
  })

  it('un fallo de verdad (con su ceremonia) sí queda en el registro', async () => {
    const f = montar()
    await fallarConPasskey(f.navegador('203.0.113.68'))
    expect(fallidas(f)).toBe(1)
  })

  it('pedir las opciones (el autorrelleno lo hace en cada carga de /entrar) no gasta el cupo de entrar', async () => {
    const f = montar()
    const ana = f.navegador('198.51.100.20')
    await ana.entrarConCodigo(f, 'ana@ejemplo.com')
    const p = new Passkey()
    const alta = await (await ana.json('/cuenta/passkeys/opciones')).json() as Opciones
    expect((await ana.json('/cuenta/passkeys', { ceremonia: alta.ceremonia, respuesta: p.registrar(alta.opciones) })).status).toBe(200)

    // Detrás del mismo NAT: treinta cargas de /entrar (cada una pide opciones) y luego alguien entra con su passkey.
    const n = f.navegador('203.0.113.69')
    let o: Opciones | null = null
    for (let i = 0; i < 30; i++) o = await (await n.json('/entrar/passkey/opciones')).json() as Opciones
    const r = await n.json('/entrar/passkey', { ceremonia: o!.ceremonia, respuesta: p.firmar(o!.opciones) })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ir: '/cuenta' })
  })
})

describe('las entradas fallidas tienen un tope por hora en el registro', () => {
  it('pasado el tope, se deja de anotar fila a fila y una sola fila de la hora las cuenta', () => {
    const f = montar()
    for (let i = 0; i < TOPE_FALLIDAS_POR_HORA; i++) anotarEntradaFallida(f.ctx, { ip: `198.51.100.${i % 250}`, datos: { via: 'passkey' } })
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA)
    expect(resumenes(f)).toEqual([])

    anotarEntradaFallida(f.ctx, { ip: '203.0.113.1', datos: { via: 'passkey' } })
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA)
    const desde = f.ahora - (f.ahora % HORA)
    expect(resumenes(f)).toEqual([{ cuenta: 1, desde, hasta: desde + HORA, ip: null }])

    f.avanzar(30 * 60_000)
    for (let i = 0; i < 4; i++) anotarEntradaFallida(f.ctx, { ip: '203.0.113.2', datos: { via: 'codigo' } })
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA)
    expect(resumenes(f)).toEqual([{ cuenta: 5, desde, hasta: desde + HORA, ip: null }])

    // Si la fila del resumen ya no está, la siguiente la vuelve a crear con la cuenta entera.
    f.ctx.db.prepare("delete from registro where evento = 'entradas_fallidas_resumidas'").run()
    anotarEntradaFallida(f.ctx, { ip: '203.0.113.2', datos: { via: 'codigo' } })
    expect(resumenes(f)).toEqual([{ cuenta: 6, desde, hasta: desde + HORA, ip: null }])

    // La hora siguiente vuelve a anotar una a una; su resumen, si hace falta, es otra fila.
    f.avanzar(HORA)
    anotarEntradaFallida(f.ctx, { ip: '203.0.113.3', datos: { via: 'passkey' } })
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA + 1)
    expect(resumenes(f)).toHaveLength(1)

    // Las cuentas de las horas de hace más de un día se olvidan: la tabla de topes no crece.
    const topes = () => (f.ctx.db.prepare('select count(*) n from topes_registro').get() as { n: number }).n
    expect(topes()).toBe(2)
    f.avanzar(25 * HORA)
    anotarEntradaFallida(f.ctx, { ip: '203.0.113.4', datos: { via: 'passkey' } })
    expect(topes()).toBe(1)
  })

  it('muchas IP a la vez ya no sacan de la vista del creador lo delicado que acaba de pasar', async () => {
    const f = montar()
    anotar(f.ctx, 'papel_cambiado', { usuario: 'u_alguien', actor: 'u_creador', ip: '203.0.113.66', datos: { papel: 'equipo' } })
    // Treinta IP distintas, ninguna pasa de su límite, fallan diez veces cada una con passkeys en el mismo rato.
    for (let i = 1; i <= 30; i++) {
      const n = f.navegador(`198.51.100.${i}`)
      for (let j = 0; j < 10; j++) await fallarConPasskey(n)
    }
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA)
    expect(resumenes(f).map((r) => r.cuenta)).toEqual([300 - TOPE_FALLIDAS_POR_HORA])
    expect(registroReciente(f.ctx, 300).some((r) => r.evento === 'papel_cambiado')).toBe(true)

    // Un código mal escrito en esa misma hora también cuenta en el resumen, no en una fila nueva.
    const ana = f.navegador('198.51.100.200')
    await ana.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const bueno = f.codigoPara('ana@ejemplo.com')
    expect((await ana.formulario('/entrar/codigo', { codigo: String((Number(bueno) + 1) % 1_000_000).padStart(6, '0') })).status).toBe(400)
    expect(fallidas(f)).toBe(TOPE_FALLIDAS_POR_HORA)
    expect(resumenes(f).map((r) => r.cuenta)).toEqual([301 - TOPE_FALLIDAS_POR_HORA])
  })
})

describe('añadir una passkey', () => {
  it('pedir las opciones tiene límite por IP: no se llena la tabla de ceremonias desde una cuenta', async () => {
    const f = montar()
    const n = f.navegador('203.0.113.80')
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    for (let i = 0; i < 20; i++) expect((await n.json('/cuenta/passkeys/opciones')).status).toBe(200)
    const r = await n.json('/cuenta/passkeys/opciones')
    expect(r.status).toBe(429)
    expect(await r.json()).toMatchObject({ error: 'demasiadas', mensaje: expect.stringContaining('Espera unos minutos') })
    expect((f.ctx.db.prepare("select count(*) n from ceremonias where tipo = 'passkey-registro'").get() as { n: number }).n).toBe(20)
    // Otra persona desde otra IP sigue pudiendo.
    const beto = f.navegador('203.0.113.81')
    await beto.entrarConCodigo(f, 'beto@ejemplo.com')
    expect((await beto.json('/cuenta/passkeys/opciones')).status).toBe(200)
  })
})

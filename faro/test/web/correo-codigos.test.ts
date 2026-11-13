// Los códigos por correo frente a quien prueba: cambiar el correo no dice si otro correo tiene cuenta, los fallos se
// suman por correo (no por código ni por IP) y paran la entrada con código un día con un solo aviso, y un código nuevo
// anula los anteriores. Cada prueba es un ataque de la revisión de seguridad del 31-oct convertido en prueba.
import { describe, expect, it } from 'vitest'
import { montar, type Faro } from '../ayuda.ts'

const HORA = 60 * 60_000
const correosA = (f: Faro, para: string) => f.cartero.buzon.filter((c) => c.para === para)
const avisosDeBloqueo = (f: Faro, para: string) => correosA(f, para).filter((c) => /parado|bloque/i.test(c.asunto))
const codigosA = (f: Faro, para: string) => correosA(f, para).filter((c) => /\b\d{6}\b/.test(c.asunto)).map((c) => c.asunto.match(/\b(\d{6})\b/)![1])
const malo = (bueno: string, k = 0) => String((Number(bueno) + 1 + k) % 1_000_000).padStart(6, '0')

describe('cambiar el correo no revela quién tiene cuenta', () => {
  it('un correo con cuenta y uno sin ella reciben la misma respuesta, y los dos reciben su código', async () => {
    const f = montar()
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'victima@ejemplo.com')
    const atacante = f.navegador('203.0.113.66')
    await atacante.entrarConCodigo(f, 'atacante@malo.example')
    const existe = await atacante.formulario('/cuenta/correo', { nuevo: 'victima@ejemplo.com' })
    const noExiste = await atacante.formulario('/cuenta/correo', { nuevo: 'nadie@ejemplo.com' })
    expect([existe.status, existe.headers.get('location')]).toEqual([303, '/cuenta/correo?paso=codigo'])
    expect([noExiste.status, noExiste.headers.get('location')]).toEqual([existe.status, existe.headers.get('location')])
    expect(correosA(f, 'victima@ejemplo.com').some((c) => /Confirma tu nuevo correo/.test(c.asunto))).toBe(true)
  })

  it('el conflicto solo lo ve quien tiene el código del correo nuevo', async () => {
    const f = montar()
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'victima@ejemplo.com')
    const n = f.navegador('203.0.113.66')
    await n.entrarConCodigo(f, 'otra@ejemplo.com')
    await n.formulario('/cuenta/correo', { nuevo: 'victima@ejemplo.com' })
    // Un código inventado no dice nada del correo.
    const mal = await n.formulario('/cuenta/correo/confirmar', { codigo: malo(f.codigoPara('victima@ejemplo.com')) })
    expect(mal.status).toBe(400)
    expect(await mal.text()).not.toContain('otra cuenta')
    // Con el código de verdad (solo lo tiene quien lee ese buzón), sí.
    await n.formulario('/cuenta/correo', { nuevo: 'victima@ejemplo.com' })
    const r = await n.formulario('/cuenta/correo/confirmar', { codigo: f.codigoPara('victima@ejemplo.com') })
    expect(r.status).toBe(409)
    expect(await r.text()).toContain('Ese correo ya es de otra cuenta de Esme.')
    expect(await (await n.get('/cuenta')).text()).toContain('otra@ejemplo.com')
  })

  it('preguntar por correos con cuenta gasta el límite igual que los demás', async () => {
    const f = montar()
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'victima@ejemplo.com')
    await f.navegador('198.51.100.11').entrarConCodigo(f, 'otra.victima@ejemplo.com')
    const atacante = f.navegador('203.0.113.66')
    await atacante.entrarConCodigo(f, 'atacante@malo.example')
    // Por dirección (5 por hora, y la víctima ya gastó uno al entrar): luego 429, exista o no la cuenta (antes, 409 sin fin).
    for (let i = 0; i < 4; i++) expect((await atacante.formulario('/cuenta/correo', { nuevo: 'victima@ejemplo.com' })).status).toBe(303)
    expect((await atacante.formulario('/cuenta/correo', { nuevo: 'victima@ejemplo.com' })).status).toBe(429)
    // Por IP (20 por hora): agotado con correos sin cuenta, uno con cuenta tampoco responde ni manda nada.
    for (let i = 0; i < 20; i++) await atacante.formulario('/cuenta/correo', { nuevo: `nadie${i}@ejemplo.com` })
    const correos = f.cartero.buzon.length
    expect((await atacante.formulario('/cuenta/correo', { nuevo: 'nadie99@ejemplo.com' })).status).toBe(429)
    expect((await atacante.formulario('/cuenta/correo', { nuevo: 'otra.victima@ejemplo.com' })).status).toBe(429)
    expect(f.cartero.buzon.length).toBe(correos)
  })
})

describe('códigos fallados: un tope por correo', () => {
  /** Pide un código desde una IP nueva y lo falla `veces` veces. Devuelve las respuestas a los fallos. */
  async function fallar(f: Faro, correo: string, ip: string, veces = 5) {
    const n = f.navegador(ip)
    expect((await n.formulario('/entrar/correo', { correo })).status).toBe(303)
    const bueno = f.codigoPara(correo)
    const r: Response[] = []
    for (let k = 0; k < veces; k++) r.push(await n.formulario('/entrar/codigo', { codigo: malo(bueno, k) }))
    return { n, bueno, r }
  }

  it('veinte fallos en un día paran la entrada con código para ese correo, con un solo aviso', async () => {
    const f = montar()
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'ana@ejemplo.com')
    // Cuatro códigos desde cuatro IP distintas: el tope es por correo, no por IP.
    for (let i = 0; i < 3; i++) { await fallar(f, 'ana@ejemplo.com', `203.0.113.${10 + i}`); f.avanzar(20 * 60_000) }
    expect(avisosDeBloqueo(f, 'ana@ejemplo.com')).toHaveLength(0)
    const { r } = await fallar(f, 'ana@ejemplo.com', '203.0.113.13')
    expect(r.at(-1)!.headers.get('location')).toBe('/entrar?aviso=codigo-parado')
    expect(avisosDeBloqueo(f, 'ana@ejemplo.com')).toHaveLength(1)
    expect((f.ctx.db.prepare("select count(*) n from registro where evento = 'codigo_parado'").get() as { n: number }).n).toBe(1)

    // Ni siquiera el código bueno entra ahora, y no llegan más avisos por insistir.
    f.avanzar(20 * 60_000)
    const n = f.navegador('203.0.113.20')
    await n.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const r2 = await n.formulario('/entrar/codigo', { codigo: f.codigoPara('ana@ejemplo.com') })
    expect(r2.headers.get('location')).toBe('/entrar?aviso=codigo-parado')
    expect(n.cookies.has('faro_sesion')).toBe(false)
    expect(avisosDeBloqueo(f, 'ana@ejemplo.com')).toHaveLength(1)
    expect(await (await n.get('/entrar?aviso=codigo-parado')).text()).toContain('enlace del correo')

    // La persona de verdad no se queda fuera: el enlace del mismo correo sí entra.
    const enlace = f.enlacePara('ana@ejemplo.com')!
    expect((await f.navegador('198.51.100.10').formulario('/entrar/enlace', { t: enlace.searchParams.get('t')! })).headers.get('location')).toBe('/cuenta')

    // Pasado un día, el código vuelve a valer: los fallos de antes ya no cuentan (uno nuevo no la vuelve a parar).
    f.avanzar(24 * HORA)
    const { r: otro } = await fallar(f, 'ana@ejemplo.com', '203.0.113.21', 1)
    expect(otro[0].status).toBe(400)
    expect(await f.navegador('198.51.100.10').entrarConCodigo(f, 'ana@ejemplo.com')).toBe('/cuenta')
    expect(avisosDeBloqueo(f, 'ana@ejemplo.com')).toHaveLength(1)
  })

  it('los fallos de hace más de un día ya no cuentan', async () => {
    const f = montar()
    for (let i = 0; i < 3; i++) await fallar(f, 'ana@ejemplo.com', `203.0.113.${40 + i}`)
    await fallar(f, 'ana@ejemplo.com', '203.0.113.43', 4) // 19 fallos, todos ahora
    f.avanzar(24 * HORA + 5 * 60_000) // sus entradas aún se guardan, pero ya son de hace más de un día
    const { r } = await fallar(f, 'ana@ejemplo.com', '203.0.113.44', 1)
    expect(r[0].status).toBe(400)
    expect(avisosDeBloqueo(f, 'ana@ejemplo.com')).toHaveLength(0)
  })

  it('un día entero de ataque desde una IP deja como mucho veinte adivinanzas y un aviso', async () => {
    const f = montar()
    await f.navegador('198.51.100.10').entrarConCodigo(f, 'creador@esme.example')
    let adivinanzas = 0
    // 24 horas justas (el tope dura un día desde el primer bloqueo): 8 intentos de pedir código por hora, como la PoC.
    for (let hora = 0; hora < 24; hora++) {
      for (let i = 0; i < 8; i++) {
        const a = f.navegador('203.0.113.66')
        f.avanzar(60_000)
        if ((await a.formulario('/entrar/correo', { correo: 'creador@esme.example' })).status === 429) continue
        const bueno = f.codigoPara('creador@esme.example')
        for (let k = 0; k < 5; k++) {
          const g = await a.formulario('/entrar/codigo', { codigo: malo(bueno, k) })
          if (g.status === 400 || g.headers.get('location') === '/entrar?aviso=intentos') { adivinanzas++; continue }
          expect(g.headers.get('location')).toBe('/entrar?aviso=codigo-parado')
          break
        }
      }
      f.avanzar(HORA - 8 * 60_000)
    }
    expect(adivinanzas).toBeLessThanOrEqual(20)
    expect(avisosDeBloqueo(f, 'creador@esme.example')).toHaveLength(1)
  })

  it('reautenticarse con código también respeta el tope', async () => {
    const f = montar()
    const n = f.navegador('198.51.100.10')
    await n.entrarConCodigo(f, 'ana@ejemplo.com')
    for (let i = 0; i < 4; i++) { await fallar(f, 'ana@ejemplo.com', `203.0.113.${30 + i}`); f.avanzar(20 * 60_000) }
    expect((await n.formulario('/reautenticar/correo', {})).status).toBe(303)
    const r = await n.formulario('/reautenticar/codigo', { codigo: f.codigoPara('ana@ejemplo.com') })
    expect(r.status).toBe(429)
    expect(await r.text()).toContain('enlace del correo')
  })

  it('pedir un código nuevo anula los anteriores (sus enlaces siguen valiendo)', async () => {
    const f = montar()
    const a = f.navegador('198.51.100.10')
    const b = f.navegador('198.51.100.11')
    await a.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const enlaceViejo = f.enlacePara('ana@ejemplo.com')!
    await b.formulario('/entrar/correo', { correo: 'ana@ejemplo.com' })
    const [primero, segundo] = codigosA(f, 'ana@ejemplo.com')
    expect((await a.formulario('/entrar/codigo', { codigo: primero })).headers.get('location')).toBe('/entrar?aviso=codigo-anulado')
    expect(a.cookies.has('faro_sesion')).toBe(false)
    expect((await b.formulario('/entrar/codigo', { codigo: segundo })).headers.get('location')).toBe('/cuenta')
    expect((await f.navegador('198.51.100.12').formulario('/entrar/enlace', { t: enlaceViejo.searchParams.get('t')! })).headers.get('location')).toBe('/cuenta')
  })
})

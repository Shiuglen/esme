// Los límites de ritmo por IP cuentan una IPv6 por su /64: quien tiene una IPv6 suele tener el /64 entero (2^64
// direcciones), y rotar dentro de él daba cupo nuevo en cada petición. Es un resto de la revisión de seguridad del
// 31-oct: el límite por IP no frenaba a quien cambiaba de dirección.
import { describe, expect, it } from 'vitest'
import { ipDeLimite } from '../../src/web/http.ts'
import { montar, Passkey } from '../ayuda.ts'

const GITHUB = { FARO_GITHUB_ID: 'gh-id', FARO_GITHUB_SECRETO: 'gh-secreto' }

describe('la IP con la que cuentan los límites', () => {
  it('todas las direcciones de un /64 son la misma clave, y otro /64 es otra', () => {
    const una = ipDeLimite('2001:db8:1:2::1')
    expect(ipDeLimite('2001:DB8:1:2:ffff:eeee:dddd:cccc')).toBe(una)
    expect(ipDeLimite('2001:0db8:0001:0002:0:0:0:9')).toBe(una)
    expect(ipDeLimite('2001:db8:1:2:1:2:3.4.5.6')).toBe(una)
    expect(ipDeLimite('2001:db8:1:3::1')).not.toBe(una)
    expect(ipDeLimite('2001:db8::1')).toBe(ipDeLimite('2001:db8:0:0:1::'))
    expect(ipDeLimite('2001:db8::1')).not.toBe(ipDeLimite('2001:db9::1'))
    expect(ipDeLimite('fe80::1%eth0')).toBe(ipDeLimite('fe80::2'))
  })

  it('una IPv4 sigue contando sola, también si llega escrita como IPv6', () => {
    expect(ipDeLimite('203.0.113.5')).toBe('203.0.113.5')
    expect(ipDeLimite('::ffff:203.0.113.5')).toBe('203.0.113.5')
    expect(ipDeLimite('::FFFF:cb00:7105')).toBe('203.0.113.5')
    expect(ipDeLimite('203.0.113.6')).not.toBe(ipDeLimite('203.0.113.5'))
    expect(ipDeLimite('desconocida')).toBe('desconocida')
  })
})

describe('rotar direcciones dentro de un /64 no da cupo nuevo', () => {
  it('al empezar con GitHub', async () => {
    const f = montar({ env: GITHUB })
    for (let i = 1; i <= 30; i++) expect((await f.navegador(`2001:db8:66:1::${i.toString(16)}`).get('/entrar/github')).status).toBe(302)
    expect((await f.navegador('2001:db8:66:1:abcd:ef01:2345:6789').get('/entrar/github')).status).toBe(429)
    // Otro /64 es otra casa.
    expect((await f.navegador('2001:db8:66:2::1').get('/entrar/github')).status).toBe(302)
  })

  it('al fallar con passkeys: veinte direcciones de un /64 ya no sacan 300 entradas fallidas en un minuto', async () => {
    const f = montar()
    for (let i = 1; i <= 20; i++) {
      const n = f.navegador(`2001:db8:88:1::${i.toString(16)}`)
      for (let j = 0; j < 15; j++) {
        const o = await n.json('/entrar/passkey/opciones')
        if (o.status === 429) continue
        const { opciones, ceremonia } = await o.json() as { opciones: { challenge: string }; ceremonia: string }
        await n.json('/entrar/passkey', { ceremonia, respuesta: new Passkey().firmar(opciones) })
      }
    }
    expect((f.ctx.db.prepare("select count(*) n from registro where evento = 'entrada_fallida'").get() as { n: number }).n).toBe(30)
  })

  it('al pedir códigos por correo', async () => {
    const f = montar()
    for (let i = 1; i <= 20; i++) {
      const r = await f.navegador(`2001:db8:77:1:${i.toString(16)}::1`).formulario('/entrar/correo', { correo: `persona${i}@ejemplo.com` })
      expect(r.status).toBe(303)
    }
    expect((await f.navegador('2001:db8:77:1:ffff::1').formulario('/entrar/correo', { correo: 'otra@ejemplo.com' })).status).toBe(429)
  })
})

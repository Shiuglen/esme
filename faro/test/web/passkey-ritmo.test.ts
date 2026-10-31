// Entrar con passkey frente a quien inunda: POST /entrar/passkey tiene el mismo límite por IP que pedir las opciones,
// y una petición sin ceremonia (un `{}` repetido sin navegador) no escribe en el registro. Es el ataque de la revisión
// de seguridad del 31-oct que tapaba el registro del panel con «entradas fallidas».
import { describe, expect, it } from 'vitest'
import { montar, Passkey, type Faro } from '../ayuda.ts'

const fallidas = (f: Faro) => (f.ctx.db.prepare("select count(*) n from registro where evento = 'entrada_fallida'").get() as { n: number }).n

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
    const n = f.navegador('203.0.113.68')
    const o = await (await n.json('/entrar/passkey/opciones')).json() as { opciones: { challenge: string }; ceremonia: string }
    const r = await n.json('/entrar/passkey', { ceremonia: o.ceremonia, respuesta: new Passkey().firmar(o.opciones) })
    expect(r.status).toBe(400)
    expect(fallidas(f)).toBe(1)
  })
})

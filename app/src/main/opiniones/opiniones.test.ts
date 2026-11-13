import { describe, expect, it } from 'vitest'
import { crearOpiniones } from './opiniones'

type Llamada = { url: string; init: RequestInit }
function faro(respuesta: () => Response | Promise<Response>) {
  const llamadas: Llamada[] = []
  const http = (async (url: string, init: RequestInit) => { llamadas.push({ url, init }); return respuesta() }) as unknown as typeof fetch
  return { http, llamadas }
}
const json = (estado: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } })
const base = (http: typeof fetch, o: { faro?: string | null; token?: string | null } = {}) => crearOpiniones({
  faro: () => (o.faro === undefined ? 'https://faro.esme.app' : o.faro), http,
  token: async () => (o.token === undefined ? 'a1' : o.token),
  datos: () => ({ version: '0.3.0', edicion: 'esme-dev', sistema: 'linux-x64' }),
})

describe('Contar algo', () => {
  it('manda lo que cuentas con tu versión, tu edición y tu sistema, y devuelve el id', async () => {
    const { http, llamadas } = faro(() => json(201, { id: 'o_1' }))
    expect(await base(http).enviar({ tipo: 'idea', texto: '  que el Taller suene al terminar  ' })).toEqual({ ok: true, id: 'o_1' })
    expect(llamadas).toHaveLength(1)
    expect(llamadas[0].url).toBe('https://faro.esme.app/v1/opiniones')
    expect(llamadas[0].init.method).toBe('POST')
    expect((llamadas[0].init.headers as Record<string, string>).Authorization).toBe('Bearer a1')
    expect(JSON.parse(String(llamadas[0].init.body))).toEqual({ tipo: 'idea', texto: 'que el Taller suene al terminar', version: '0.3.0', edicion: 'esme-dev', sistema: 'linux-x64' })
  })
  it('no sale nada si lo que cuentas no vale', async () => {
    const { http, llamadas } = faro(() => json(201, { id: 'o_1' }))
    const o = base(http)
    expect(await o.enviar({ tipo: 'queja', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/fallo, una idea/) })
    expect(await o.enviar({ tipo: 'fallo', texto: '   ' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/alguna palabra/) })
    expect(await o.enviar({ tipo: 'fallo', texto: 'a'.repeat(8001) })).toMatchObject({ ok: false, motivo: expect.stringMatching(/8000/) })
    expect(await o.enviar(null)).toMatchObject({ ok: false })
    expect(llamadas).toHaveLength(0)
  })
  it('sin Faro o sin cuenta lo dice, sin llamar a nadie', async () => {
    const { http, llamadas } = faro(() => json(201, { id: 'o_1' }))
    expect(await base(http, { faro: null }).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/Faro/) })
    expect(await base(http, { token: null }).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/Entra con tu cuenta/) })
    expect(llamadas).toHaveLength(0)
  })
  it('si has contado mucho en poco rato, te lo dice como persona', async () => {
    const { http } = faro(() => json(429, { error: 'demasiadas' }))
    expect(await base(http).enviar({ tipo: 'fallo', texto: 'x' })).toEqual({ ok: false, motivo: 'Has contado mucho en poco rato: prueba en un rato.' })
  })
  it('los demás tropiezos también se dicen con palabras', async () => {
    expect(await base(faro(() => json(401, { error: 'sin_sesion' })).http).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/vuelve a entrar/) })
    expect(await base(faro(() => json(413, {})).http).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/largo/) })
    expect(await base(faro(() => json(400, { error: 'invalido', mensaje: 'Cuéntalo con alguna palabra.' })).http).enviar({ tipo: 'fallo', texto: 'x' }))
      .toEqual({ ok: false, motivo: 'Cuéntalo con alguna palabra.' })
    expect(await base(faro(() => json(503, {})).http).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/503/) })
    expect(await base(faro(() => { throw new TypeError('fetch failed') }).http).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false, motivo: expect.stringMatching(/No se llega al Faro/) })
    expect(await base(faro(() => json(201, {})).http).enviar({ tipo: 'fallo', texto: 'x' })).toMatchObject({ ok: false })
  })
})

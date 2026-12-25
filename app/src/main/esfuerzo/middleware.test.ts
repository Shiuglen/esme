import { afterEach, describe, expect, it } from 'vitest'
import { APICallError, type LanguageModel } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { conEsfuerzo, olvidarRechazos, rechazaEsfuerzo, rechazoDeEsfuerzo } from './middleware'

type Llamada = { reasoning?: unknown; providerOptions?: Record<string, Record<string, unknown>> }
const RESPUESTA = { content: [{ type: 'text', text: 'ok' }], finishReason: 'stop', usage: {}, warnings: [] }
const PROMPT = { prompt: [{ role: 'user', content: [{ type: 'text', text: 'hola' }] }] }
const rechazo = (status = 400, cuerpo = '{"error":"reasoning_effort is not supported for this model"}') =>
  new APICallError({ message: 'Bad Request', url: 'https://x/v1/chat', requestBodyValues: {}, statusCode: status, responseBody: cuerpo })

/** Un modelo que rechaza el razonamiento si `rechaza`, y apunta lo que le llega. */
function modelo(o: { rechaza?: APICallError } = {}) {
  const llamadas: Llamada[] = []
  const responder = async (opts: Llamada) => {
    llamadas.push({ reasoning: opts.reasoning, providerOptions: opts.providerOptions })
    if (o.rechaza && (opts.reasoning !== undefined || opts.providerOptions?.openrouter?.reasoning !== undefined)) throw o.rechaza
    return RESPUESTA
  }
  const m = new MockLanguageModelV4({ doGenerate: responder as never, doStream: (async (opts: Llamada) => { await responder(opts); return { stream: new ReadableStream() } }) as never })
  return { m, llamadas }
}
const generar = (m: LanguageModel) => (m as unknown as MockLanguageModelV4).doGenerate(PROMPT as never)
const fluir = (m: LanguageModel) => (m as unknown as MockLanguageModelV4).doStream(PROMPT as never)

afterEach(() => olvidarRechazos())

describe('el esfuerzo total: el razonamiento en cada llamada de la IA propia', () => {
  it('sin nada que mandar, el mismo modelo, sin envoltorio', () => {
    const { m } = modelo()
    expect(conEsfuerzo(m, { como: '' }, 'a/b')).toBe(m)
  })

  it('pone el razonamiento del nivel, sin pisar uno que ya traiga la llamada', async () => {
    const { m, llamadas } = modelo()
    await generar(conEsfuerzo(m, { reasoning: 'xhigh', como: '' }, 'anthropic/opus'))
    expect(llamadas[0].reasoning).toBe('xhigh')
    await (conEsfuerzo(m, { reasoning: 'xhigh', como: '' }, 'anthropic/opus') as unknown as MockLanguageModelV4).doGenerate({ ...PROMPT, reasoning: 'low' } as never)
    expect(llamadas[1].reasoning).toBe('low')
  })

  it('junta lo propio de un proveedor con lo que ya traía la llamada', async () => {
    const { m, llamadas } = modelo()
    const e = conEsfuerzo(m, { providerOptions: { openrouter: { reasoning: { effort: 'high' } } }, como: '' }, 'openrouter/x') as unknown as MockLanguageModelV4
    await e.doGenerate({ ...PROMPT, providerOptions: { openrouter: { usage: { include: true } } } } as never)
    expect(llamadas[0].providerOptions).toEqual({ openrouter: { usage: { include: true }, reasoning: { effort: 'high' } } })
  })

  it('si el proveedor lo rechaza, repite la llamada sin él y ese modelo no lo vuelve a recibir', async () => {
    const { m, llamadas } = modelo({ rechaza: rechazo() })
    const e = conEsfuerzo(m, { reasoning: 'high', como: '' }, 'deepseek/r1')
    await expect(generar(e)).resolves.toMatchObject({ content: [{ text: 'ok' }] })
    expect(llamadas.map((l) => l.reasoning)).toEqual(['high', undefined])
    expect(rechazaEsfuerzo('deepseek/r1')).toBe(true)
    await generar(e)
    expect(llamadas.map((l) => l.reasoning)).toEqual(['high', undefined, undefined])
    // otro modelo sí lo sigue recibiendo
    const otro = modelo()
    await generar(conEsfuerzo(otro.m, { reasoning: 'high', como: '' }, 'deepseek/v3'))
    expect(otro.llamadas[0].reasoning).toBe('high')
  })

  it('también en flujo, y quitando solo lo suyo de las opciones del proveedor', async () => {
    const { m, llamadas } = modelo({ rechaza: rechazo(422, 'unknown field: reasoning') })
    const e = conEsfuerzo(m, { providerOptions: { openrouter: { reasoning: { effort: 'high' } } }, como: '' }, 'openrouter/x') as unknown as MockLanguageModelV4
    await e.doStream({ ...PROMPT, providerOptions: { openrouter: { usage: { include: true } } } } as never)
    expect(llamadas.map((l) => l.providerOptions)).toEqual([
      { openrouter: { usage: { include: true }, reasoning: { effort: 'high' } } },
      { openrouter: { usage: { include: true } } },
    ])
    await fluir(e)
    expect(llamadas).toHaveLength(3)
  })

  it('cualquier otro fallo sube tal cual: no es cosa del razonamiento', async () => {
    for (const err of [rechazo(400, 'context length exceeded'), rechazo(500), rechazo(401, 'invalid api key'), new Error('reasoning')]) {
      const { m, llamadas } = modelo({ rechaza: err as APICallError })
      await expect(generar(conEsfuerzo(m, { reasoning: 'high', como: '' }, 'x/y'))).rejects.toBe(err)
      expect(llamadas).toHaveLength(1)
      expect(rechazaEsfuerzo('x/y')).toBe(false)
    }
    expect(rechazoDeEsfuerzo(rechazo(400, '{"error":{"message":"thinking budget too large"}}'))).toBe(true)
  })
})

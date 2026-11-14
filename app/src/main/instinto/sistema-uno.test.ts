import { describe, expect, it, vi } from 'vitest'
import type { Pregunta } from './preguntas'
import { baseLocal, decisorSistemaUno, modelosDe } from './sistema-uno'

const siONo: Pregunta = { tipo: 'si-o-no', pide: '¿Lo dejarías?' }
const elegir: Pregunta = { tipo: 'elegir', pide: '¿Quién?', opciones: [{ id: 'a' }, { id: 'b' }] }
const contesta = (cuerpo: unknown, estado = 200) => vi.fn(async () => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status: estado }))

describe('el cliente de /v1/systemone', () => {
  it('solo habla con tu ordenador', () => {
    expect(baseLocal('http://127.0.0.1:11435')).toBe('http://127.0.0.1:11435')
    expect(baseLocal('http://localhost:11434/')).toBe('http://localhost:11434')
    expect(baseLocal('http://[::1]:11435')).toBe('http://[::1]:11435')
    for (const fuera of ['https://api.typesafe.ai', 'http://192.168.1.10:11435', 'http://127.0.0.1.evil.example:11435', 'http://usuario:clave@127.0.0.1:11435', 'file:///etc/passwd', 'ftp://127.0.0.1', 'no es una url', 7, null])
      expect(baseLocal(fuera)).toBeNull()
    expect(decisorSistemaUno({ url: 'https://api.typesafe.ai', modelo: 'jev-latest' })).toBeNull()
    expect(decisorSistemaUno({ url: 'http://127.0.0.1:11435', modelo: 'con espacio' })).toBeNull()
  })

  it('manda la pregunta con la forma del cable y lee el reparto', async () => {
    const fetch = contesta({ model: 'winnow:e4b', answers: { q: { type: 'noul', noul: 0.9 } }, usage: { input_tokens: 12, output_tokens: 0 } })
    const d = decisorSistemaUno({ url: 'http://127.0.0.1:11435/', modelo: 'winnow:e4b', fetch })!
    expect(d.id).toBe('s1:winnow:e4b@127.0.0.1:11435')
    expect(await d.responder({ estado: { accion: 'npm test' }, pregunta: siONo })).toEqual([expect.closeTo(0.1, 6), 0.9])
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:11435/v1/systemone')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer local')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(init.body as string)).toEqual({ model: 'winnow:e4b', state: { accion: 'npm test' }, questions: { q: { type: 'noul', instructions: '¿Lo dejarías?' } } })
  })

  it('el estado viaja como texto, objeto o lista; lo demás, como texto', async () => {
    const fetch = contesta({ answers: { q: { noul: 0.5 } } })
    const d = decisorSistemaUno({ url: 'http://localhost:11434', modelo: 'nimble', fetch })!
    for (const estado of ['texto', ['a'], 7, undefined]) await d.responder({ estado, pregunta: siONo })
    expect(fetch.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string).state)).toEqual(['texto', ['a'], '7', 'null'])
  })

  it('lo que no cuadra, falla o tarda es que no contestó: nunca lanza', async () => {
    const con = (fetch: typeof globalThis.fetch, pregunta: Pregunta = siONo) => decisorSistemaUno({ url: 'http://127.0.0.1:11435', modelo: 'laya', fetch, plazoMs: 20 })!.responder({ estado: '', pregunta })
    expect(await con(contesta({ answers: { q: { noul: 1.4 } } }))).toBeNull()
    expect(await con(contesta({ answers: { otra: { noul: 0.9 } } }))).toBeNull()
    expect(await con(contesta({ answers: { q: { probabilities: { a: 0.6, c: 0.4 } } } }), elegir)).toBeNull()
    expect(await con(contesta({ error: 'model "laya" not found, try pulling it first', code: 'MODEL_NOT_FOUND' }, 404))).toBeNull()
    expect(await con(contesta({ answers: { q: { noul: 0.9 } } }, 500))).toBeNull()                      // un error con cara de respuesta
    expect(await con(contesta('<html>no es json'))).toBeNull()
    expect(await con(contesta({ answers: { q: { noul: 0.9 } }, relleno: 'x'.repeat(300 * 1024) }))).toBeNull()   // demasiado grande para ser una decisión
    expect(await con(vi.fn(async () => { throw new Error('ECONNREFUSED') }))).toBeNull()
    const colgado = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_ok, no) => init?.signal?.addEventListener('abort', () => no(new Error('aborted')))))
    expect(await con(colgado as unknown as typeof globalThis.fetch)).toBeNull()
  })

  it('con clave, la manda', async () => {
    const fetch = contesta({ answers: { q: { noul: 0.2 } } })
    await decisorSistemaUno({ url: 'http://127.0.0.1:11435', modelo: 'laya', clave: 'mi-clave', fetch })!.responder({ estado: '', pregunta: siONo })
    expect(((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>).authorization).toBe('Bearer mi-clave')
  })

  it('lista los modelos que sirve un servidor local', async () => {
    const fetch = contesta({ models: [{ name: 'laya:en', description: '', release_date: '2026-09-20' }, { name: 'winnow:e4b' }, { name: 'con espacio' }, { otra: 1 }, 'suelto'] })
    expect(await modelosDe('http://127.0.0.1:11435', { fetch })).toEqual(['laya:en', 'winnow:e4b'])
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe('http://127.0.0.1:11435/v1/models')
    expect(await modelosDe('https://fuera.example', { fetch })).toBeNull()
    expect(await modelosDe('http://127.0.0.1:11435', { fetch: contesta({ models: 'no' }) })).toBeNull()
    expect(await modelosDe('http://127.0.0.1:11435', { fetch: vi.fn(async () => { throw new Error('ECONNREFUSED') }) })).toBeNull()
  })
})

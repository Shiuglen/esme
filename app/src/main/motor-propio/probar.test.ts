// «Comprobar» decía de Esme «Respondió en 0,0 s con X: su cuenta gratis estaba agotada…» sin preguntar a nadie.
import { describe, expect, it } from 'vitest'
import { probarEsme, type Preguntar } from './probar'

const SIN = 'Esme aún no tiene con qué trabajar.'
const reloj = (...t: number[]) => { let i = 0; return () => t[Math.min(i++, t.length - 1)] }

describe('la prueba de cuenta de Esme', () => {
  it('sin modelos, pide una clave (no dice que está lista)', async () => {
    expect(await probarEsme([], async () => 'ok', SIN)).toEqual({ estado: 'entrar', motivo: SIN, metodos: [] })
  })

  it('pregunta de verdad al primer modelo y mide lo que tarda', async () => {
    const preguntados: string[] = []
    const r = await probarEsme([{ id: 'openrouter/a' }, { id: 'groq/b' }], async (id) => { preguntados.push(id) }, SIN, 30_000, reloj(1_000, 2_400))
    expect(preguntados).toEqual(['openrouter/a'])
    expect(r).toEqual({ estado: 'lista', ms: 1_400 })
  })

  it('si la cuenta del primero está agotada, prueba otro proveedor y lo dice', async () => {
    const preguntar: Preguntar = async (id) => { if (id.startsWith('openrouter/')) throw new Error('Insufficient credits (402)') }
    const r = await probarEsme([{ id: 'openrouter/a' }, { id: 'openrouter/b' }, { id: 'groq/c' }], preguntar, SIN, 30_000, reloj(0, 900))
    expect(r).toEqual({ estado: 'lista', ms: 900, modelo: 'groq/c' })
  })

  it('agotada y sin otro proveedor: sin cuota', async () => {
    const r = await probarEsme([{ id: 'openrouter/a' }], async () => { throw new Error('Insufficient credits (402)') }, SIN)
    expect(r.estado).toBe('sin-cuota')
  })

  it('una clave rechazada pide entrar (pegar otra), no «no arranca»', async () => {
    const r = await probarEsme([{ id: 'openai/a' }], async () => { throw new Error('Incorrect API key provided: sk-…') }, SIN)
    expect(r.estado).toBe('entrar')
  })

  it('otro fallo se cuenta tal cual', async () => {
    const r = await probarEsme([{ id: 'openai/a' }], async () => { throw new Error('model not found') }, SIN)
    expect(r).toEqual({ estado: 'no-arranca', motivo: 'model not found' })
  })

  it('si no contesta a tiempo, lo dice', async () => {
    const r = await probarEsme([{ id: 'openai/a' }], (_id, senal) => new Promise((_, rej) => senal.addEventListener('abort', () => rej(new Error('aborted')))), SIN, 20)
    expect(r).toEqual({ estado: 'no-arranca', motivo: 'El modelo no respondió en 0 s.' })
  })
})

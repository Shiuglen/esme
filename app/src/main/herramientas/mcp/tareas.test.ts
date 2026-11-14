import { describe, it, expect, vi } from 'vitest'
import { esperarTarea, intervaloDe, type Enviar, type Tarea } from './tareas'
import { leerSondeo, pareceModerno, VersionIncompatible } from './version'

const creada: Tarea = { taskId: 't1', status: 'working', ttlMs: 60_000, pollIntervalMs: 500 }
/** un reloj falso: dormir avanza el tiempo, nada espera de verdad */
const reloj = () => { let t = 0; const esperas: number[] = []; return { esperas, ahora: () => t, dormir: async (ms: number, s?: AbortSignal) => { if (s?.aborted) throw new Error('parada'); esperas.push(ms); t += ms } } }
const servidor = (estados: Partial<Tarea>[]) => {
  const pedidas: { method: string; params: Record<string, unknown> }[] = []
  const enviar: Enviar = async (p) => { pedidas.push(p); if (p.method === 'tasks/cancel') return { result: {} }; return { result: { ...creada, ...(estados.shift() ?? {}) } } }
  return { pedidas, enviar }
}

describe('una llamada larga por tareas', () => {
  it('pregunta con tasks/get al ritmo del servidor hasta que acaba y devuelve su resultado', async () => {
    const r = reloj(), s = servidor([{}, { pollIntervalMs: 2000 }, { status: 'completed', result: { content: [{ type: 'text', text: 'listo' }] } }])
    const fin = await esperarTarea(creada, { enviar: s.enviar, ahora: r.ahora, dormir: r.dormir, meta: { v: 1 } })
    expect(fin).toEqual({ tipo: 'resultado', result: { content: [{ type: 'text', text: 'listo' }], resultType: 'complete' } })
    expect(r.esperas).toEqual([500, 500, 2000])        // el intervalo puede cambiar a mitad
    expect(s.pedidas.map((p) => p.method)).toEqual(['tasks/get', 'tasks/get', 'tasks/get'])
    expect(s.pedidas[0].params).toEqual({ taskId: 't1', _meta: { v: 1 } })
  })
  it('si la paras, avisa con tasks/cancel y no sigue preguntando', async () => {
    const c = new AbortController(), s = servidor([{}, {}, {}])
    let vueltas = 0
    const dormir = async (_ms: number, senal?: AbortSignal) => { if (++vueltas === 2) c.abort(); if (senal?.aborted) throw new Error('parada') }
    const fin = await esperarTarea(creada, { enviar: s.enviar, dormir, senal: c.signal })
    expect(fin).toEqual({ tipo: 'parada' })
    expect(s.pedidas.map((p) => p.method)).toEqual(['tasks/get', 'tasks/cancel'])
  })
  it('no espera más de lo que vive la tarea (ttlMs) ni de su plazo, y la cancela', async () => {
    const r = reloj(), s = servidor(Array(100).fill({}))
    const fin = await esperarTarea({ ...creada, ttlMs: 1200 }, { enviar: s.enviar, ahora: r.ahora, dormir: r.dormir })
    expect(fin).toMatchObject({ tipo: 'error', error: { message: expect.stringMatching(/caducó/) } })
    expect(s.pedidas.at(-1)?.method).toBe('tasks/cancel')
    const r2 = reloj(), s2 = servidor(Array(100).fill({}))
    const fin2 = await esperarTarea({ ...creada, ttlMs: null }, { enviar: s2.enviar, ahora: r2.ahora, dormir: r2.dormir, plazoMs: 3000 })
    expect(fin2).toMatchObject({ tipo: 'error', error: { message: expect.stringMatching(/plazo/) } })
    expect(r2.ahora()).toBe(3000)
  })
  it('un fallo del protocolo sale como error; un isError de la herramienta, como resultado', async () => {
    const r = reloj()
    expect(await esperarTarea(creada, { enviar: servidor([{ status: 'failed', error: { code: -32603, message: 'límite de la API' } }]).enviar, ahora: r.ahora, dormir: r.dormir }))
      .toEqual({ tipo: 'error', error: { code: -32603, message: 'límite de la API' } })
    expect(await esperarTarea(creada, { enviar: servidor([{ status: 'completed', result: { content: [], isError: true } }]).enviar, ahora: r.ahora, dormir: r.dormir }))
      .toMatchObject({ tipo: 'resultado', result: { isError: true } })
  })
  it('si pide datos a mitad (input_required), la cancela y lo dice: aún no se sabe contestar', async () => {
    const r = reloj(), s = servidor([{ status: 'input_required' }])
    expect(await esperarTarea(creada, { enviar: s.enviar, ahora: r.ahora, dormir: r.dormir })).toMatchObject({ tipo: 'error' })
    expect(s.pedidas.map((p) => p.method)).toEqual(['tasks/get', 'tasks/cancel'])
  })
  it('una tarea que ya llega acabada no hace ni una pregunta', async () => {
    const enviar = vi.fn<Enviar>()
    expect(await esperarTarea({ ...creada, status: 'completed', result: { content: [] } }, { enviar })).toMatchObject({ tipo: 'resultado' })
    expect(enviar).not.toHaveBeenCalled()
  })
  it('el intervalo: el del servidor, sin martillear ni dormirse', () => {
    expect(intervaloDe({ pollIntervalMs: 0 })).toBe(100)
    expect(intervaloDe({ pollIntervalMs: 5000 })).toBe(5000)
    expect(intervaloDe({ pollIntervalMs: 10 ** 9 })).toBe(30_000)
    expect(intervaloDe({})).toBe(1000)
  })
})

describe('qué versión habla cada servidor', () => {
  it('moderno si server/discover dice 2026-07-28', () => {
    expect(leerSondeo({ result: { supportedVersions: ['2026-07-28'], capabilities: {} } })).toMatchObject({ era: 'moderna', versiones: ['2026-07-28'] })
  })
  it('antiguo si no contesta, si contesta con un error que no es moderno, o si solo admite versiones viejas', () => {
    expect(leerSondeo(null).era).toBe('antigua')
    expect(leerSondeo({ error: { code: -32601, message: 'Method not found' } }).era).toBe('antigua')
    expect(leerSondeo({ error: { code: -32022, data: { supported: ['2027-01-01', '2025-11-25'] } } })).toMatchObject({ era: 'antigua', versiones: ['2027-01-01', '2025-11-25'] })
  })
  it('sin versión en común, o un error moderno que no es la versión: se dice, no se cae a ciegas', () => {
    expect(() => leerSondeo({ error: { code: -32022, data: { supported: ['2027-01-01'] } } })).toThrow(VersionIncompatible)
    expect(() => leerSondeo({ result: { supportedVersions: ['2027-01-01'] } })).toThrow(VersionIncompatible)
    expect(() => leerSondeo({ error: { code: -32020, message: 'Header mismatch' } })).toThrow(/-32020/)
  })
  it('si se fue directo a initialize: un error JSON-RPC o no contestar dicen «sondea otra vez»; que no arranque, no', () => {
    expect(pareceModerno(Object.assign(new Error('This server only speaks 2026-07-28'), { code: -32601 }))).toBe(true)
    expect(pareceModerno(new Error('MCP client initialization timed out after 30000ms'))).toBe(true)
    expect(pareceModerno(new Error('spawn npx ENOENT'))).toBe(false)
    expect(pareceModerno(new Error("Server's protocol version is not supported: 2024-11-05"))).toBe(false)
  })
})

// El vigía de bucles contra el AI SDK de verdad (streamText real, modelos simulados de ai/test, herramientas reales en una
// carpeta temporal): que prepareStep reciba los pasos con sus tool-call, que la parada deje al modelo sin herramientas y
// que el SDK corte tras el resumen; y que la conversación guarde los mensajes de TODOS los pasos. Lo que las pruebas con
// un `correr` falso no pueden asegurar. Sin red.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LanguageModel } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import type { EventoMotor } from '../motores/sesion-acp'
import { abrirSesionPropia } from './sesion'

const uso = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
const flujo = (partes: unknown[]) => ({ stream: new ReadableStream({ start(c) { for (const p of partes) c.enqueue(p); c.close() } }) })
type Opciones = { tools?: unknown[]; toolChoice?: { type: string } }
const sinHerramientas = (o: Opciones) => !o.tools?.length || o.toolChoice?.type === 'none'

/** Un modelo que, mientras tenga herramientas, lee siempre el mismo fichero; sin ellas, resume. */
const atascado = (id: string) => {
  let n = 0
  return new MockLanguageModelV4({ provider: id.split('/')[0], modelId: id, doStream: async (o) => flujo(sinHerramientas(o as Opciones)
    ? [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: `resumen de ${id}` }, { type: 'text-end', id: 't' },
      { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: uso }]
    : [{ type: 'stream-start', warnings: [] }, { type: 'tool-call', toolCallId: `${id}-${n++}`, toolName: 'leer', input: JSON.stringify({ ruta: 'a.ts' }) },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage: uso }]) })
}
const responde = (id: string) => new MockLanguageModelV4({ provider: id.split('/')[0], modelId: id, doStream: async () => flujo([
  { type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'hecho' }, { type: 'text-end', id: 't' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: uso }]) })

let dir = ''
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-vigia-')); await writeFile(join(dir, 'a.ts'), 'export const a = 1\n') })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

describe('el vigía de bucles con el AI SDK de verdad', () => {
  it('el modelo atascado para a la 5.ª lectura igual, resume sin herramientas y el turno sigue con un gratis de otro proveedor', async () => {
    const A = 'openrouter/qwen/qwen3-coder:free', B = 'cerebras/llama3.1-8b#gratis'
    const modelos: Record<string, MockLanguageModelV4> = { [A]: atascado(A), [B]: responde(B) }
    const ev: EventoMotor[] = []
    const s = await abrirSesionPropia({ comando: 'esme:propio', args: [], cwd: dir, alEvento: (e) => ev.push(e), alPedirPermiso: async () => 'permitir' }, {
      modelos: async () => [{ id: A, nombre: 'Qwen3 Coder (gratis)' }, { id: B, nombre: 'Llama 3.1 8B (gratis)' }],
      hacerModelo: (id) => modelos[id] as unknown as LanguageModel, entorno: { PATH: '/usr/bin:/bin' },
      generar: async () => ({ text: '' }),
    })
    expect(await s.preguntar('Arregla a.ts')).toBe('end_turn')
    const llamadasA = modelos[A].doStreamCalls
    expect(llamadasA).toHaveLength(6)   // 5 lecturas iguales + el paso de resumen, y ni uno más
    expect((llamadasA[5] as Opciones).toolChoice?.type === 'none' || !(llamadasA[5] as Opciones).tools?.length).toBe(true)
    expect(JSON.stringify(llamadasA[3].prompt)).toMatch(/repites la misma llamada \(leer\) 3 veces/)   // el aviso llegó antes
    expect(ev).toContainEqual({ tipo: 'texto', texto: `resumen de ${A}` })
    expect(ev).toContainEqual({ tipo: 'reintento', ms: 0, motivo: `Bucle: repites la misma llamada (leer) 5 veces seguidas · paso a ${B}` })
    const promptB = JSON.stringify(modelos[B].doStreamCalls[0].prompt)
    expect(promptB).toMatch(/se atascó en un bucle/)
    expect(promptB).toMatch(/export const a = 1/)   // hereda lo que leyó el anterior
    expect(ev).toContainEqual({ tipo: 'texto', texto: 'hecho' })
  })

  it('la conversación guarda lo de todos los pasos (lo leído también), no solo el último mensaje', async () => {
    const A = 'openrouter/qwen/qwen3-coder:free'
    let n = 0
    const m = new MockLanguageModelV4({ provider: 'openrouter', modelId: A, doStream: async () => flujo(n++ === 0
      ? [{ type: 'stream-start', warnings: [] }, { type: 'tool-call', toolCallId: 'l1', toolName: 'leer', input: JSON.stringify({ ruta: 'a.ts' }) },
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage: uso }]
      : [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'listo' }, { type: 'text-end', id: 't' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: uso }]) })
    const s = await abrirSesionPropia({ comando: 'esme:propio', args: [], cwd: dir, alEvento: () => {}, alPedirPermiso: async () => 'permitir' }, {
      modelos: async () => [{ id: A, nombre: 'Qwen3 Coder (gratis)' }], hacerModelo: () => m as unknown as LanguageModel, entorno: { PATH: '/usr/bin:/bin' } })
    await s.preguntar('Mira a.ts')
    await s.preguntar('¿Y ahora?')
    expect(JSON.stringify(m.doStreamCalls[2].prompt)).toMatch(/export const a = 1/)
  })
})

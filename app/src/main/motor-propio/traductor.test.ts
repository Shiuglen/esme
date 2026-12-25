import { describe, expect, it } from 'vitest'
import type { EventoMotor } from '../motores/sesion-acp'
import { nuevoUso, Traductor } from './traductor'

const traducir = (partes: unknown[]) => {
  const ev: EventoMotor[] = []
  const t = new Traductor((e) => ev.push(e))
  for (const p of partes) t.parte(p)
  return { ev, t }
}

describe('el idioma del AI SDK, traducido al del Taller', () => {
  it('lo que escribe y lo que piensa', () => {
    expect(traducir([{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', text: 'Hola' }, { type: 'reasoning-delta', id: 'r', text: 'pienso' }, { type: 'text-delta', id: 't', text: '' }]).ev)
      .toEqual([{ tipo: 'texto', texto: 'Hola' }, { tipo: 'pensamiento', texto: 'pienso' }])
  })

  it('cada herramienta con su título, su clase y sus rutas; al acabar, su estado (y lo que dijo la orden)', () => {
    const { ev } = traducir([
      { type: 'tool-call', toolCallId: 'a', toolName: 'leer', input: { ruta: 'src/reloj.ts' } },
      { type: 'tool-result', toolCallId: 'a', toolName: 'leer', input: { ruta: 'src/reloj.ts' }, output: 'x'.repeat(50_000) },
      { type: 'tool-call', toolCallId: 'b', toolName: 'ejecutar', input: { orden: 'pnpm test' } },
      { type: 'tool-result', toolCallId: 'b', toolName: 'ejecutar', input: { orden: 'pnpm test' }, output: '12 passed' },
      { type: 'tool-call', toolCallId: 'c', toolName: 'editar', input: { ruta: 'a.ts', viejo: 'x', nuevo: 'y' } },
      { type: 'tool-error', toolCallId: 'c', toolName: 'editar', input: {}, error: new Error('No te dio permiso: Editar a.ts.') },
    ])
    expect(ev).toEqual([
      { tipo: 'herramienta', id: 'a', titulo: 'Leer src/reloj.ts', clase: 'read', nombre: 'leer', estado: 'in_progress', rutas: ['src/reloj.ts'] },
      { tipo: 'herramienta', id: 'a', estado: 'completed' },   // lo que leyó no viaja: pesa y no se pinta
      { tipo: 'herramienta', id: 'b', titulo: 'pnpm test', clase: 'execute', nombre: 'ejecutar', estado: 'in_progress' },
      { tipo: 'herramienta', id: 'b', estado: 'completed', detalle: '12 passed' },
      { tipo: 'herramienta', id: 'c', titulo: 'Editar a.ts', clase: 'edit', nombre: 'editar', estado: 'in_progress', rutas: ['a.ts'] },
      { tipo: 'herramienta', id: 'c', estado: 'failed', detalle: 'No te dio permiso: Editar a.ts.' },
    ])
  })

  it('el uso, acumulado en la sesión y sin cobrar dos veces la caché (como el chat)', () => {
    const { ev } = traducir([
      { type: 'finish-step', usage: { inputTokens: 1000, outputTokens: 100, inputTokenDetails: { noCacheTokens: 800, cacheReadTokens: 200 } } },
      { type: 'finish-step', usage: { inputTokens: 1500, outputTokens: 50, outputTokenDetails: { reasoningTokens: 20 } } },
    ])
    expect(ev).toMatchObject([
      { tipo: 'uso', entrada: 800, salida: 100, pensamiento: 0, cacheLectura: 200, cacheEscritura: 0 },
      { tipo: 'uso', entrada: 2300, salida: 150, pensamiento: 20, cacheLectura: 200, cacheEscritura: 0 },
    ])
  })

  it('dice su idioma, cuenta cada llamada al modelo y la primera de la sesión trae la mochila', () => {
    const { ev } = traducir([
      { type: 'finish-step', usage: { inputTokens: 9_000, outputTokens: 100, inputTokenDetails: { noCacheTokens: 1_000, cacheReadTokens: 0, cacheWriteTokens: 8_000 } } },
      { type: 'finish-step', usage: { inputTokens: 9_500, outputTokens: 50, inputTokenDetails: { noCacheTokens: 500, cacheReadTokens: 9_000, cacheWriteTokens: 0 } } },
    ])
    expect(ev).toEqual([
      // la mochila: lo que leyó la primera llamada antes de trabajar (instrucciones, herramientas y tu encargo): 1.000 + 0 + 8.000
      { tipo: 'uso', entrada: 1_000, salida: 100, pensamiento: 0, cacheLectura: 0, cacheEscritura: 8_000, modo: 'acumulado', llamadas: 1, base: 9_000 },
      { tipo: 'uso', entrada: 1_500, salida: 150, pensamiento: 0, cacheLectura: 9_000, cacheEscritura: 8_000, modo: 'acumulado', llamadas: 1 },
    ])
  })

  it('la mochila es de la sesión, no del turno: el segundo turno ya lleva conversación y no la da', () => {
    const ev: EventoMotor[] = [], uso = nuevoUso()
    const paso = { type: 'finish-step', usage: { inputTokens: 4_000, outputTokens: 10 } }
    new Traductor((e) => ev.push(e), uso).parte(paso)
    new Traductor((e) => ev.push(e), uso).parte(paso)
    expect(ev.map((e) => (e as { base?: number }).base)).toEqual([4_000, undefined])
    expect(ev.map((e) => (e as { llamadas?: number }).llamadas)).toEqual([1, 1])
  })

  it('la mochila cuenta también lo que la primera llamada encontró ya en caché (otra tarea la dejó ahí hace un momento)', () => {
    const { ev } = traducir([{ type: 'finish-step', usage: { inputTokens: 9_000, outputTokens: 10, inputTokenDetails: { noCacheTokens: 300, cacheReadTokens: 8_500, cacheWriteTokens: 200 } } }])
    expect(ev[0]).toMatchObject({ base: 9_000, cacheLectura: 8_500 })
  })

  it('si el proveedor no cuenta su caché, calla: un 0 diría que no releyó nada', () => {
    const mudo = { type: 'finish-step', usage: { inputTokens: 1_000, outputTokens: 10, inputTokenDetails: { noCacheTokens: 1_000, cacheReadTokens: 0 } } }
    const { ev } = traducir([mudo, mudo,
      // en cuanto cuenta algo, la caché viaja, acumulada como lo demás
      { type: 'finish-step', usage: { inputTokens: 3_000, outputTokens: 10, inputTokenDetails: { noCacheTokens: 500, cacheReadTokens: 2_500 } } }, mudo])
    expect(ev.map((e) => 'cacheLectura' in e)).toEqual([false, false, true, true])
    expect(ev.map((e) => 'cacheEscritura' in e)).toEqual([false, false, true, true])
    expect(ev[3]).toMatchObject({ entrada: 3_500, cacheLectura: 2_500, cacheEscritura: 0 })
  })

  it('un error del proveedor llega como una parte más del flujo: se guarda para decirlo, no se traga', () => {
    expect(traducir([{ type: 'error', error: { message: 'Rate limit exceeded' } }]).t.error).toBe('Rate limit exceeded')
    expect(traducir([{ type: 'error', error: 'Quota exceeded' }]).t.error).toBe('Quota exceeded')
    expect(traducir([{ type: 'raw' }, { type: 'start-step' }, { type: 'finish' }]).ev).toEqual([])
  })
})

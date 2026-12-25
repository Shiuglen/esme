// Esme como un motor más del Taller, de punta a punta: una tarea entera con su copia real en disco, sus permisos, su traza
// y la disponibilidad (si la cuenta de un proveedor se agota, sigue con el gratis de otro). El «modelo» es falso: decide un
// guion y llama a las herramientas de verdad, como hace el AI SDK. Sin red.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LanguageModel } from 'ai'
import { Taller, type MotorElegido, type OperacionesCopia } from '../taller/taller'
import { abrirSesionPropia, MOTOR_PROPIO, type Correr } from './sesion'

const ESME: MotorElegido = { id: 'esme', nombre: 'Esme', comando: MOTOR_PROPIO, args: [] }
const MODELOS = [{ id: 'openrouter/qwen/qwen3-coder:free', nombre: 'Qwen3 Coder (gratis) · OpenRouter' }, { id: 'cerebras/llama3.1-8b#gratis', nombre: 'Llama 3.1 8B (gratis) · Cerebras' }]
const AGOTADO = 'Free usage limit reached: you have exhausted your daily quota'

let dir = ''
let t: Taller | null = null
const usados: string[] = []

const copias = (): OperacionesCopia => ({
  crear: vi.fn(async (o: { id: string; dirCopias: string }) => {
    const ruta = join(o.dirCopias, o.id)
    await mkdir(ruta, { recursive: true })
    await writeFile(join(ruta, 'reloj.ts'), 'export const hora = () => "12:00"\n')
    return { id: o.id, ruta, rama: null, base: 'b', repo: null }
  }) as never,
  cambios: vi.fn(async () => ({ ficheros: 1, mas: 1, menos: 1, lista: [{ ruta: 'reloj.ts', mas: 1, menos: 1, binario: false }] })), diff: vi.fn(async () => ({ texto: '', truncado: false })),
  quitar: vi.fn(async () => {}), parche: vi.fn(async () => ''), aplicar: vi.fn(async () => ({ ok: true as const })), commit: vi.fn(async () => 'abc1234'),
  exportar: vi.fn(async () => {}), puntos: vi.fn(async () => []), volver: vi.fn(async () => {}),
})

/** El «modelo»: por cada llamada, un guion de herramientas que se ejecutan de verdad (o el error de su proveedor). */
const modeloFalso = (guiones: ({ herramienta: string; input: Record<string, unknown> }[] | { error: string })[]): Correr => {
  let n = 0
  return (o) => {
    const g = guiones[n++]
    return {
      fullStream: (async function* () {
        if ('error' in g) { yield { type: 'error', error: { message: g.error } }; return }
        for (const [i, p] of g.entries()) {
          const id = `t${n}-${i}`
          yield { type: 'tool-call', toolCallId: id, toolName: p.herramienta, input: p.input }
          try {
            const salida = await (o.tools[p.herramienta] as { execute(i: unknown, x: unknown): Promise<unknown> }).execute(p.input, { toolCallId: id, messages: [] })
            yield { type: 'tool-result', toolCallId: id, toolName: p.herramienta, input: p.input, output: salida }
          } catch (e) { yield { type: 'tool-error', toolCallId: id, toolName: p.herramienta, input: p.input, error: e } }
          yield { type: 'finish-step', finishReason: 'tool-calls', usage: { inputTokens: 100, outputTokens: 10 } }
        }
        yield { type: 'text-delta', text: 'Listo: el reloj marca 12:01.' }
        yield { type: 'finish-step', finishReason: 'stop', usage: { inputTokens: 50, outputTokens: 20 } }
      })(),
      responseMessages: Promise.resolve([{ role: 'assistant' as const, content: 'Listo: el reloj marca 12:01.' }]),
    }
  }
}

const taller = (correr: Correr) => (t = new Taller({
  dir, emitir: () => {}, copias: copias(),
  abrirSesion: (x) => abrirSesionPropia(x, { modelos: async () => MODELOS, correr, entorno: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
    hacerModelo: (id) => { usados.push(id); return { id } as unknown as LanguageModel } }),
}))
const esperar = (id: string, estado: string) => vi.waitFor(() => expect(t!.lista().find((x) => x.id === id)?.estado).toBe(estado), { timeout: 4000 })

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'esme-propio-')); usados.length = 0 })
afterEach(async () => { t?.cerrarTodo(); t = null; await rm(dir, { recursive: true, force: true }) })

describe('Esme, motor propio, dentro del Taller', () => {
  it('trabaja de verdad en la copia: lee, edita (lo permite tu modo de acceso), ejecuta con tu permiso, y su traza lo cuenta', async () => {
    const tl = taller(modeloFalso([[
      { herramienta: 'leer', input: { ruta: 'reloj.ts' } },
      { herramienta: 'editar', input: { ruta: 'reloj.ts', viejo: '12:00', nuevo: '12:01' } },
      { herramienta: 'ejecutar', input: { orden: 'cat reloj.ts' } },
    ]]))
    const tarea = tl.crear({ motor: ESME, carpeta: '/proyecto', texto: 'Arregla el reloj' })
    await esperar(tarea.id, 'esperando')                     // ejecutar: con «ediciones», te lo pregunta
    expect(tl.lista()[0].permiso).toMatchObject({ titulo: 'cat reloj.ts', clase: 'execute' })
    tl.responder(tarea.id, 'permitir')
    await esperar(tarea.id, 'lista')
    const copia = tl.lista()[0].copia!.ruta
    expect(await readFile(join(copia, 'reloj.ts'), 'utf8')).toContain('12:01')
    const ev = await tl.eventos(tarea.id)
    expect(ev.filter((e) => e.tipo === 'herramienta' && 'titulo' in e).map((e) => (e as { titulo: string }).titulo)).toEqual(['Leer reloj.ts', 'Editar reloj.ts', 'cat reloj.ts'])
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'aprobado', titulo: 'Editar reloj.ts' }))
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'permiso', titulo: 'cat reloj.ts', concedido: true }))
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'herramienta', estado: 'completed', detalle: expect.stringContaining('12:01') }))
    const traza = await tl.traza(tarea.id)
    expect(traza.porClase.map((c) => c.clase).sort()).toEqual(['edit', 'execute', 'read'])
    expect(traza.turnos[0].tokens).toEqual({ entrada: 350, salida: 50, pensamiento: 0 })
    // y el Uso sabe adónde se fue: cuatro llamadas al modelo y la mochila de la primera. De la caché calla: este proveedor no la cuenta.
    expect(tl.lista()[0].uso).toMatchObject({ entrada: 350, salida: 50, llamadas: 4, base: 100 })
    expect(tl.lista()[0].uso.cacheLectura).toBeUndefined()
  })

  it('la disponibilidad: si la cuenta de OpenRouter se agota, sigue con el gratis de otro proveedor, sin que hagas nada', async () => {
    const tl = taller(modeloFalso([{ error: AGOTADO }, [{ herramienta: 'leer', input: { ruta: 'reloj.ts' } }]]))
    const tarea = tl.crear({ motor: ESME, carpeta: '/proyecto', texto: 'Mira el reloj' })
    await esperar(tarea.id, 'lista')
    expect(usados).toEqual(['openrouter/qwen/qwen3-coder:free', 'cerebras/llama3.1-8b#gratis'])
    const ev = await tl.eventos(tarea.id)
    expect(ev).toContainEqual(expect.objectContaining({ tipo: 'reintento', motivo: expect.stringContaining('cerebras/llama3.1-8b#gratis') }))
    expect(tl.lista()[0].relevoA).toBeUndefined()   // no hizo falta otro motor: Esme siguió sola
  })
})

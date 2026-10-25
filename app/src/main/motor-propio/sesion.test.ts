import { describe, expect, it, vi } from 'vitest'
import type { LanguageModel, ModelMessage, ToolSet } from 'ai'
import type { EventoMotor } from '../motores/sesion-acp'
import { abrirSesionPropia, CIERRE, prepararPaso, type Correr, type DepsPropio } from './sesion'

type Llamada = { modelo: string; messages: ModelMessage[]; abortSignal: AbortSignal; tools: ToolSet; system: string }
const MODELOS = [{ id: 'openrouter/qwen/qwen3-coder:free', nombre: 'Qwen3 Coder (gratis)' }, { id: 'google/gemini-2.5-flash', nombre: 'Gemini 2.5 Flash' }]
const paso = { type: 'finish-step', usage: { inputTokens: 10, outputTokens: 2 } }

/** Un `correr` falso: cada llamada sigue su guion (las partes del flujo) y contesta con su respuesta. */
function falso(guiones: ((signal: AbortSignal) => AsyncIterable<unknown>)[]) {
  const llamadas: Llamada[] = []
  const correr: Correr = (o) => {
    const n = llamadas.length
    llamadas.push({ modelo: (o.model as unknown as { id: string }).id, messages: [...o.messages], abortSignal: o.abortSignal, tools: o.tools, system: o.system })
    return { fullStream: guiones[n](o.abortSignal), response: Promise.resolve({ messages: [{ role: 'assistant' as const, content: `respuesta ${n + 1}` }] }) }
  }
  return { correr, llamadas }
}
async function* de(...partes: unknown[]) { for (const p of partes) yield p }

const abrir = async (correr: Correr, extra: Partial<DepsPropio> = {}, config?: Record<string, string>, mcp?: { nombre: string; url: string; token: string }) => {
  const ev: EventoMotor[] = []
  const deps: DepsPropio = { modelos: async () => MODELOS, hacerModelo: (id) => ({ id }) as unknown as LanguageModel, correr, entorno: { PATH: '/usr/bin:/bin' }, ...extra }
  const s = await abrirSesionPropia({ comando: 'esme:propio', args: [], cwd: '/tmp', ...(config ? { config } : {}), ...(mcp ? { mcp } : {}), alEvento: (e) => ev.push(e), alPedirPermiso: async () => 'permitir' }, deps)
  return { s, ev }
}

describe('Esme, motor propio: la sesión', () => {
  it('anuncia sus modelos al abrir (con ellos el Taller cambia de modelo cuando uno se agota) y trabaja con el elegido', async () => {
    const f = falso([() => de({ type: 'text-delta', text: 'Hola' }, paso)])
    const { s, ev } = await abrir(f.correr, {}, { model: 'google/gemini-2.5-flash' })
    expect(ev[0]).toEqual({ tipo: 'opciones', opciones: [{ id: 'model', nombre: 'Modelo', actual: 'google/gemini-2.5-flash', valores: MODELOS }] })
    expect(await s.preguntar('Arregla el reloj')).toBe('end_turn')
    expect(f.llamadas[0].modelo).toBe('google/gemini-2.5-flash')
    expect(ev).toContainEqual({ tipo: 'texto', texto: 'Hola' })
  })

  it('la conversación sigue de un turno al siguiente', async () => {
    const f = falso([() => de(paso), () => de(paso)])
    const { s } = await abrir(f.correr)
    await s.preguntar('uno'); await s.preguntar('dos')
    expect(f.llamadas[1].messages).toEqual([{ role: 'user', content: 'uno' }, { role: 'assistant', content: 'respuesta 1' }, { role: 'user', content: 'dos' }])
  })

  it('si el proveedor falla, se lanza su error tal cual; y el reintento del Taller no duplica tu mensaje', async () => {
    const f = falso([() => de({ type: 'error', error: { message: 'Rate limit exceeded' } }), () => de(paso)])
    const { s } = await abrir(f.correr)
    await expect(s.preguntar('uno')).rejects.toThrow('Rate limit exceeded')
    await s.preguntar('uno')
    expect(f.llamadas[1].messages).toEqual([{ role: 'user', content: 'uno' }])
  })

  it('configurar cambia de modelo y lo anuncia; uno que no tiene, no', async () => {
    const f = falso([() => de(paso)])
    const { s, ev } = await abrir(f.correr)
    await s.configurar('model', 'nada/de/esto')
    await s.configurar('model', 'google/gemini-2.5-flash')
    await s.preguntar('uno')
    expect(f.llamadas[0].modelo).toBe('google/gemini-2.5-flash')
    expect(ev.filter((e) => e.tipo === 'opciones').map((e) => (e as Extract<EventoMotor, { tipo: 'opciones' }>).opciones[0].actual))
      .toEqual(['openrouter/qwen/qwen3-coder:free', 'google/gemini-2.5-flash'])
  })

  it('cancelar corta el turno; lo hecho queda en la conversación, para que tu corrección sepa de qué va', async () => {
    const f = falso([
      (signal) => (async function* () {
        yield { type: 'tool-call', toolCallId: 'a', toolName: 'leer', input: { ruta: 'src/reloj.ts' } }
        yield { type: 'tool-result', toolCallId: 'a', toolName: 'leer', output: '…' }
        await new Promise((ok) => signal.addEventListener('abort', ok))
        yield { type: 'abort' }
      })(),
      () => de(paso),
    ])
    const { s } = await abrir(f.correr)
    const turno = s.preguntar('Arregla el reloj')
    await new Promise((ok) => setTimeout(ok, 20))
    await s.cancelar()
    expect(await turno).toBe('cancelled')
    await s.preguntar('Mejor en verde')
    const m = f.llamadas[1].messages
    expect(m[0]).toEqual({ role: 'user', content: 'Arregla el reloj' })
    expect(m[1]).toMatchObject({ role: 'assistant' })
    expect(String(m[1].content)).toContain('Leer src/reloj.ts')
    expect(m[2]).toEqual({ role: 'user', content: 'Mejor en verde' })
  })

  it('el uso se acumula en la sesión, no en el turno: el Taller saca el delta de cada uno sin contar nada dos veces', async () => {
    const f = falso([() => de(paso), () => de(paso, paso)])
    const { s, ev } = await abrir(f.correr)
    await s.preguntar('uno'); await s.preguntar('dos')
    expect(ev.filter((e) => e.tipo === 'uso').map((e) => (e as Extract<EventoMotor, { tipo: 'uso' }>).entrada)).toEqual([10, 20, 30])   // nunca baja
  })

  it('si agota sus pasos lo dice (max_turn_requests), sin darlo por terminado', async () => {
    const f = falso([() => de(paso, paso)])
    const { s } = await abrir(f.correr, { pasos: 2 })
    expect(await s.preguntar('uno')).toBe('max_turn_requests')
  })

  it('sin ningún modelo con el que trabajar, lo dice al abrir y dice cómo arreglarlo', async () => {
    await expect(abrir(falso([]).correr, { modelos: async () => [] })).rejects.toThrow(/proveedor/)
  })

  it('con tu mente en marcha, Esme puede recordar a mitad de la tarea (solo leer: no escribe en tu memoria) y la cierra al acabar', async () => {
    const recordar = { description: 'recuerda', inputSchema: { type: 'object' }, execute: async () => 'prefiere nombres en español' } as unknown as ToolSet[string]
    const cerrar = vi.fn(async () => {})
    const conectarMente = vi.fn(async () => ({ tools: { recordar }, cerrar }))
    const f = falso([() => de(paso)])
    const { s } = await abrir(f.correr, { conectarMente }, undefined, { nombre: 'esme', url: 'http://127.0.0.1:47321/mcp', token: 't' })
    await s.preguntar('uno')
    expect(conectarMente).toHaveBeenCalledWith({ nombre: 'esme', url: 'http://127.0.0.1:47321/mcp', token: 't' })
    expect(Object.keys(f.llamadas[0].tools)).toContain('recordar')
    expect(f.llamadas[0].system).toMatch(/recordar/)
    s.cerrar()
    await vi.waitFor(() => expect(cerrar).toHaveBeenCalled())
  })

  it('sin mente (no arrancó o no hay), trabaja igual y no le habla de una herramienta que no tiene', async () => {
    const f = falso([() => de(paso), () => de(paso)])
    const sinMente = await abrir(f.correr, { conectarMente: async () => null }, undefined, { nombre: 'esme', url: 'http://x/mcp', token: 't' })
    await sinMente.s.preguntar('uno')
    const sinMcp = await abrir(f.correr, { conectarMente: vi.fn() })
    await sinMcp.s.preguntar('dos')
    for (const l of f.llamadas) { expect(Object.keys(l.tools)).not.toContain('recordar'); expect(l.system).not.toMatch(/recordar/) }
  })

  it('«tenerlos todos»: con otros modelos gratis a mano puede consultarlos, y lo que gastan cuenta en su uso', async () => {
    const generar = vi.fn(async () => ({ text: 'otra vista', usage: { inputTokens: 40, outputTokens: 5 } }))
    let respuesta = '', sistema = ''
    const correr: Correr = (o) => {
      sistema = o.system
      return { fullStream: (async function* () {
        respuesta = await (o.tools.consultar as unknown as { execute(i: unknown, x: unknown): Promise<string> }).execute({ pregunta: '¿Por qué falla?' }, { toolCallId: 'c', messages: [] })
        yield { type: 'finish-step', usage: { inputTokens: 10, outputTokens: 2 } }
      })(), response: Promise.resolve({ messages: [] }) }
    }
    const { s, ev } = await abrir(correr, { generar, modelos: async () => [...MODELOS, { id: 'cerebras/llama3.1-8b#gratis', nombre: 'Llama 3.1 8B (gratis) · Cerebras' }] })
    await s.preguntar('uno')
    expect(respuesta).toContain('Llama 3.1 8B (gratis) · Cerebras')
    expect(respuesta).toContain('otra vista')
    expect(sistema).toMatch(/consultar/)
    expect(ev.filter((e) => e.tipo === 'uso').at(-1)).toMatchObject({ entrada: 50, salida: 7 })   // 10 + 40 · 2 + 5
  })

  it('sin otros modelos gratis no hay a quién consultar: ni herramienta ni promesa en el prompt', async () => {
    const f = falso([() => de(paso)])
    const { s } = await abrir(f.correr, { generar: vi.fn() })   // Qwen gratis + Gemini de pago: nadie más gratis
    await s.preguntar('uno')
    expect(Object.keys(f.llamadas[0].tools)).not.toContain('consultar')
    expect(f.llamadas[0].system).not.toMatch(/consultar/)
  })

  it('cerrar bien el bucle: desde el 75 % sabe cuánto le queda; en el último paso no hay herramientas y tiene que resumir', () => {
    expect(prepararPaso(0, 60, 'S')).toBeUndefined()
    expect(prepararPaso(45, 60, 'S')).toEqual({ system: 'S\n\n<presupuesto>Te quedan 15 pasos: sé directa, agrupa llamadas y termina.</presupuesto>' })
    expect(prepararPaso(59, 60, 'S')).toEqual({ system: `S\n\n${CIERRE}`, toolChoice: 'none', activeTools: [] })
    expect(CIERRE).toMatch(/qué hiciste, qué falta y qué recomiendas/)
  })

  it('la sesión le da al bucle ese cierre en cada paso', async () => {
    let paso59: unknown
    const correr: Correr = (o) => { paso59 = o.prepareStep?.({ stepNumber: 59 }); return { fullStream: de(paso), response: Promise.resolve({ messages: [] }) } }
    const { s } = await abrir(correr)
    await s.preguntar('uno')
    expect(paso59).toMatchObject({ toolChoice: 'none', activeTools: [] })
  })

  it('una llamada con el nombre o las claves de otro agente se repara en local, sin gastar otra vuelta', async () => {
    let reparada: unknown
    const correr: Correr = (o) => {
      void o.repairToolCall?.({ toolCall: { type: 'tool-call', toolCallId: 't1', toolName: 'read_file', input: '{"file_path":"a.ts"}' } } as never).then((x) => { reparada = x })
      return { fullStream: de(paso), response: Promise.resolve({ messages: [] }) }
    }
    const { s } = await abrir(correr)
    await s.preguntar('uno')
    await vi.waitFor(() => expect(reparada).toMatchObject({ toolCallId: 't1', toolName: 'leer', input: '{"ruta":"a.ts"}' }))
  })
})


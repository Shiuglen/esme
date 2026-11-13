import { jsonSchema, tool } from 'ai'
import { describe, expect, it } from 'vitest'
import { Conocidas } from '../herramientas/permisos'
import type { Paso, Respuesta } from '../herramientas/propias'
import { capacidadesDeMcp, esquemaDeSdk, resultadoDeMcp } from './mcp'
import { pasosDeConversacion, permisoDeConversacion, permisoDeTarea } from './para-la-ia'
import type { Capacidad } from './tipos'

describe('MCP como capacidades', () => {
  it('envuelve el ToolSet sin tocarlo: id, esquema, clase execute', async () => {
    const vistos: unknown[] = []
    const tools = {
      notas_buscar: tool({ description: 'Busca notas', inputSchema: jsonSchema<{ q: string }>({ type: 'object', properties: { q: { type: 'string' } } }),
        execute: async (a) => { vistos.push(a); return { content: [{ type: 'text', text: 'nota 1' }, { type: 'image' }] } } }),
      sin_ejecutar: { description: 'x' },
    }
    const [c, ...resto] = capacidadesDeMcp(tools)
    expect(resto).toEqual([])
    expect(c).toMatchObject({ id: 'mcp:notas_buscar', origen: 'mcp', clase: 'execute', esquema: { type: 'object', properties: { q: { type: 'string' } } } })
    expect(await c.ejecutar({ q: 'hola' }, {})).toEqual({ ok: true, texto: 'nota 1\n[image]' })
    expect(vistos).toEqual([{ q: 'hola' }])
  })
  it('isError y los «no» del guardián son fallos', () => {
    expect(resultadoDeMcp({ content: [{ type: 'text', text: 'no hay' }], isError: true })).toEqual({ ok: false, fallo: 'servidor', texto: 'no hay' })
    expect(resultadoDeMcp('La herramienta x falló: pum')).toMatchObject({ ok: false, fallo: 'servidor' })
    expect(resultadoDeMcp('El usuario tiene bloqueada la herramienta x. No la uses')).toMatchObject({ ok: false, fallo: 'rechazo' })
    expect(resultadoDeMcp({ content: [], structuredContent: { n: 2 } })).toEqual({ ok: true, texto: '{"n":2}', datos: { n: 2 } })
    expect(esquemaDeSdk(undefined)).toEqual({ type: 'object' })
  })
})

const cap = (clase: Capacidad['clase'] = 'execute'): Capacidad => ({ id: 'openapi:api:borrar', origen: 'openapi', fuente: 'api', nombre: 'borrar', descripcion: '', esquema: {}, clase, ejecutar: async () => ({ ok: true, texto: '' }) })

describe('los permisos', () => {
  function manos(respuesta: Respuesta, politicas: Record<string, 'siempre' | 'preguntar' | 'nunca'> = {}) {
    const pasos: Paso[] = [], guardadas: string[] = [], preguntas: string[] = []
    return { pasos, guardadas, preguntas, m: { politicas, conocidas: new Conocidas(), alPaso: (p: Paso) => void pasos.push(p),
      guardarPolitica: (n: string) => void guardadas.push(n), preguntar: async (n: string) => { preguntas.push(n); return respuesta } } }
  }
  it('conversación: pregunta, y «siempre» se recuerda por capacidad', async () => {
    const x = manos('siempre')
    expect(await permisoDeConversacion(x.m)(cap(), {}, 'l1')).toBeNull()
    expect(x.preguntas).toEqual(['capacidad:openapi:api:borrar'])
    expect(x.guardadas).toEqual(['capacidad:openapi:api:borrar'])
    expect(await permisoDeConversacion(x.m)(cap(), {}, 'l2')).toBeNull()
    expect(x.preguntas).toHaveLength(1)                                          // ya no vuelve a preguntar
  })
  it('conversación: un «no» y un bloqueo devuelven el texto para la IA', async () => {
    expect(await permisoDeConversacion(manos('no').m)(cap(), {}, 'l')).toContain('no dio permiso')
    expect(await permisoDeConversacion(manos('una', { 'capacidad:openapi:api:borrar': 'nunca' }).m)(cap(), {}, 'l')).toContain('bloqueada')
  })
  it('los pasos se ven en la conversación', () => {
    const x = manos('una'), p = pasosDeConversacion(x.m)
    p.antes!(cap(), { a: 1 }, 'l'); p.despues!(cap(), false, 'roto', 'l')
    expect(x.pasos).toEqual([{ fase: 'llama', id: 'l', nombre: 'capacidad:openapi:api:borrar', args: { a: 1 } }, { fase: 'error', id: 'l', nombre: 'capacidad:openapi:api:borrar', error: 'roto' }])
  })
  it('motor propio: el permiso de la tarea, con la clase de la capacidad', async () => {
    const pedidos: unknown[] = []
    const permiso = permisoDeTarea(async (p) => { pedidos.push(p); return p.clase !== 'execute' })
    expect(await permiso(cap('execute'), {}, 'l')).toContain('No hubo permiso')
    expect(await permiso(cap('edit'), {}, 'l')).toBeNull()
    expect(pedidos[0]).toEqual({ titulo: 'Usar borrar (openapi: api)', clase: 'execute' })
  })
})

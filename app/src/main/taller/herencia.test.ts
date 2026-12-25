import { describe, it, expect, vi } from 'vitest'
import { bloqueEquipo, bloqueHerencia, eventoHerencia, heredar, heredarEquipo } from './herencia'

const mente = { url: 'http://127.0.0.1:7777', token: 'tok' }
const json = (x: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => x }) as Response

describe('la herencia: lo que la mente le pasa al motor', () => {
  it('pregunta a la mente por el encargo y devuelve lo que sabe', async () => {
    const f = vi.fn(async () => json({ context: 'el proyecto usa vitest', tokens: 812, ids: ['a', 'b', 'c'] }))
    const h = await heredar(mente, 'arregla el examen', { fetch: f as unknown as typeof fetch })
    expect(h).toEqual({ texto: 'el proyecto usa vitest', tokens: 812, ids: ['a', 'b', 'c'] })
    const [url, o] = (f.mock.calls[0] as unknown as [string, RequestInit])
    expect(url).toBe('http://127.0.0.1:7777/recall')
    expect(o.headers).toMatchObject({ Authorization: 'Bearer tok' })
    expect(JSON.parse(o.body as string)).toMatchObject({ query: 'arregla el examen', who: 'taller' })
  })
  // Hechos con tiempo: con la carpeta de la tarea, la mente pone delante lo que vale hoy de ti y de ese proyecto.
  it('lo que vale hoy va delante de lo recordado, y cuenta en el peso y en los recuerdos', async () => {
    const nucleo = { texto: '[lo que sé hoy] Lo que vale ahora.\nDe tienda:\n- gestor de paquetes: se instala con pnpm', ids: ['h1'], tokens: 30, hechos: 1, por_aclarar: 1 }
    const f = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: 'el carrito suma mal', tokens: 70, ids: ['a'], nucleo }) : json({}, false))
    const h = await heredar(mente, 'arregla el carrito', { fetch: f as unknown as typeof fetch, carpeta: '/p/tienda', equipo: null })
    expect(h?.texto).toBe(`${nucleo.texto}\n\nel carrito suma mal`)
    expect(h).toMatchObject({ tokens: 100, ids: ['a', 'h1'], nucleo: { hechos: 1, tokens: 30, porAclarar: 1 } })
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ carpeta: '/p/tienda' })
  })
  // Memoria atada a resultados: las tareas parecidas de antes van entre lo que vale hoy y lo recordado.
  it('las tareas parecidas van entre lo que vale hoy y el contexto, cuentan en el peso y llegan a la hoja', async () => {
    const nucleo = { texto: '[lo que sé hoy]\nDe tienda:\n- iconos: van en build/icons', ids: ['h1'], tokens: 30, hechos: 1 }
    const ep = { tarea: 'k3j9x2ab', id: 'e1', ambito: 'proyecto:/p/tienda', donde: 'tienda', titulo: 'Arregla el icono ' + 'x'.repeat(300), motor: 'qwen', motor_nombre: null,
      modelo: null, veredicto: 'descartada' as const, recibo: 'falla', prueba: null, correcciones: ['el icono va en build/icons'], ficheros: 1, turnos: 2, fin: null,
      apuntado: '2026-11-10T10:00:00+00:00', desenlace: 'la descartaste', enseña: true, parecido: 0.9, aqui: true }
    const parecidas = { texto: '[tareas parecidas] Cómo acabaron antes.\n- 10-nov · qwen · la descartaste: «Arregla el icono».', ids: ['e1'], tokens: 25, tareas: [ep] }
    const f = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: 'el instalador es NSIS', tokens: 70, ids: ['a'], nucleo, parecidas }) : json({}, false))
    const h = await heredar(mente, 'arregla el icono', { fetch: f as unknown as typeof fetch, carpeta: '/p/tienda', equipo: null, tarea: 'zz11zz11' })
    expect(h?.texto).toBe(`${nucleo.texto}\n\n${parecidas.texto}\n\nel instalador es NSIS`)
    expect(h).toMatchObject({ tokens: 125, ids: ['a', 'h1', 'e1'] })
    expect(h?.parecidas).toEqual([{ tarea: 'k3j9x2ab', titulo: expect.stringMatching(/^Arregla el icono x+…$/), desenlace: 'la descartaste', quien: 'qwen', correcciones: ['el icono va en build/icons'] }])
    expect(h!.parecidas![0].titulo.length).toBeLessThanOrEqual(200)
    expect(eventoHerencia(h!)).toMatchObject({ tipo: 'herencia', tokens: 125, recuerdos: 3, parecidas: h!.parecidas })
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ carpeta: '/p/tienda', tarea: 'zz11zz11' })
    // solo con tareas parecidas (ni hechos ni recuerdos) también hay herencia
    const solo = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: '', tokens: 0, ids: [], parecidas: { ...parecidas, tareas: [{ ...ep, aqui: false }] } }) : json({}, false))
    const g = await heredar(mente, 'arregla el icono', { fetch: solo as unknown as typeof fetch, carpeta: '/p/blog', equipo: null })
    expect(g).toMatchObject({ texto: parecidas.texto, tokens: 25, ids: ['e1'], parecidas: [{ donde: 'tienda' }] })
    expect(eventoHerencia({ texto: 'x', tokens: 1, ids: ['a'] })).toEqual({ tipo: 'herencia', tokens: 1, recuerdos: 1 })
  })
  it('sin nada recordado pero con hechos, la herencia son los hechos; y sin carpeta se pide lo tuyo', async () => {
    const nucleo = { texto: '[lo que sé hoy]\nDe ti:\n- estilo: prefieres respuestas cortas', ids: ['h2'], tokens: 20, hechos: 1 }
    const f = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: '', tokens: 0, ids: [], nucleo }) : json({}, false))
    const h = await heredar(mente, 'escribe el correo', { fetch: f as unknown as typeof fetch, equipo: null })
    expect(h).toMatchObject({ texto: nucleo.texto, tokens: 20, ids: ['h2'], nucleo: { hechos: 1, tokens: 20, porAclarar: 0 } })
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toHaveProperty('carpeta', null)
  })
  it('sin mente, sin contexto o con la mente caída: no hay herencia, pero no hay error', async () => {
    expect(await heredar(null, 'algo')).toBeNull()
    expect(await heredar(mente, '   ')).toBeNull()
    const caida = vi.fn(async () => { throw new Error('conexión rechazada') })
    expect(await heredar(mente, 'algo', { fetch: caida as unknown as typeof fetch })).toBeNull()
    const error = vi.fn(async () => json({}, false))
    expect(await heredar(mente, 'algo', { fetch: error as unknown as typeof fetch })).toBeNull()
  })
  // «Me acuerdo: …» (P0-1): la persona ve el recuerdo más cercano y de cuándo es; los ids llegan por orden de cercanía
  it('trae el recuerdo más cercano con su fecha y su fuente, para decirlo antes de contestar', async () => {
    const f = vi.fn(async (url: string) => url.endsWith('/recall')
      ? json({ context: 'la web usa Next 15\nsale los viernes', tokens: 90, ids: ['a1b2', 'c3d4'] })
      : json({ id: 'a1b2', text: 'La web usa Next 15.', source: 'mcp', ts: '2026-11-03T10:00:00', kind: 'note', trust: 1 }))
    const h = await heredar(mente, 'arregla la web', { fetch: f as unknown as typeof fetch })
    expect(h?.primero).toEqual({ texto: 'La web usa Next 15.', cuando: '2026-11-03T10:00:00', fuente: 'mcp' })
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe('http://127.0.0.1:7777/memory/a1b2')
  })
  it('sin el recuerdo concreto la herencia sigue: con un contexto débil no se presume, y si no se puede leer, no se dice', async () => {
    const debil = vi.fn(async (url: string) => url.endsWith('/recall')
      ? json({ context: '[contexto débil: no hay recuerdos muy parecidos]\nalgo lejano', tokens: 20, ids: ['a1b2'] })
      : json({ id: 'a1b2', text: 'algo lejano', source: 'mcp', ts: '2026-11-03T10:00:00' }))
    const h = await heredar(mente, 'otra cosa', { fetch: debil as unknown as typeof fetch })
    expect(h).toMatchObject({ tokens: 20, ids: ['a1b2'] })
    expect(h?.primero).toBeUndefined()
    expect(debil).toHaveBeenCalledTimes(1)
    const sinEse = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: 'del equipo', tokens: 5, ids: ['eq01'] }) : json({ error: 'no existe' }, false))
    const g = await heredar(mente, 'algo', { fetch: sinEse as unknown as typeof fetch })
    expect(g).toMatchObject({ texto: 'del equipo', ids: ['eq01'] })
    expect(g?.primero).toBeUndefined()
  })
  it('el recuerdo que se guarda en la tarea es corto: lo que se enseña es una línea', async () => {
    const f = vi.fn(async (url: string) => url.endsWith('/recall') ? json({ context: 'x', tokens: 1, ids: ['a1b2'] }) : json({ text: 'z'.repeat(5000), source: 'mcp', ts: '' }))
    const h = await heredar(mente, 'algo', { fetch: f as unknown as typeof fetch })
    expect(h?.primero?.texto.length).toBe(400)
  })
  it('el bloque dice qué es y que no se repita', () => {
    const b = bloqueHerencia({ texto: 'el proyecto usa vitest', tokens: 812, ids: ['a'] })
    expect(b).toContain('1 recuerdo, 812 tokens')
    expect(b).toContain('el proyecto usa vitest')
    expect(b).toContain('no lo repitas')
    expect(bloqueHerencia(null)).toBe('')
  })
})

describe('lo que la mente aprendió del equipo', () => {
  it('la herencia del equipo pregunta por los motores y trae la lección', async () => {
    const llamadas: string[] = []
    const f = vi.fn(async (url: string, o?: { body?: string }) => {
      llamadas.push(url)
      expect(JSON.parse(o?.body ?? '{}').query).toContain('equipo')
      expect(JSON.parse(o?.body ?? '{}').budget).toBeLessThanOrEqual(400)
      return { ok: true, json: async () => ({ context: 'Del equipo: con opencode te quedaste 2 de 3 tareas.', tokens: 20, ids: ['a1'] }) } as Response
    })
    const r = await heredarEquipo({ url: 'http://mente', token: 't' }, { fetch: f as unknown as typeof fetch })
    expect(r?.texto).toContain('opencode')
    expect(llamadas[0]).toBe('http://mente/recall')
  })

  it('sin mente no hay lección, pero la tarea sigue', async () => {
    expect(await heredarEquipo(null)).toBeNull()
    expect(bloqueEquipo(null)).toBe('')
  })

  it('el bloque del equipo se le pasa al motor como contexto', () => {
    const b = bloqueEquipo({ texto: 'Del equipo: con opencode te quedaste 2 de 3 tareas.', tokens: 20, ids: ['a1'] })
    expect(b).toContain('Del equipo')
    expect(b).toContain('---')
  })
})

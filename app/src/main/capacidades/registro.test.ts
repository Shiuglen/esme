import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { herramientasDeCapacidades, pesoHerramientas, textoDeBusqueda, usar, type Permiso } from './para-la-ia'
import { notaFinal, RegistroCapacidades, relevancia, type Llavero } from './registro'
import type { Capacidad, ManifiestoPrograma } from './tipos'

const dirs: string[] = []
const carpeta = () => { const d = mkdtempSync(join(tmpdir(), 'esme-reg-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

const CLIMA = JSON.stringify({
  openapi: '3.1.0', info: { title: 'Clima Falso', version: '1' }, servers: [{ url: 'https://clima.example/v1' }],
  components: { securitySchemes: { k: { type: 'apiKey', in: 'header', name: 'X-Key' } } },
  paths: {
    '/prevision': { get: { operationId: 'prevision', summary: 'Previsión del tiempo de una ciudad', tags: ['tiempo'], parameters: [{ name: 'ciudad', in: 'query', required: true, schema: { type: 'string' } }] } },
    '/alertas': { post: { operationId: 'crearAlerta', summary: 'Crea una alerta de lluvia', tags: ['alertas'], requestBody: { content: { 'application/json': { schema: { type: 'object' } } } } } },
  },
})
const ECO: ManifiestoPrograma = { nombre: 'contar_palabras', descripcion: 'Cuenta las palabras de un texto', orden: process.execPath,
  argumentos: ['-e', 'process.stdout.write(String(process.argv[1].split(" ").length))', '{texto}'], parametros: [{ nombre: 'texto', tipo: 'texto', requerido: true }] }

function llaveroFalso(): Llavero & { datos: Map<string, string> } {
  const datos = new Map<string, string>()
  return { datos, get: (k) => datos.get(k), set: (k, v) => void datos.set(k, v), remove: (k) => void datos.delete(k) }
}
function fetchClima(llamadas: string[] = []) {
  return (async (url: URL | string, init?: RequestInit) => {
    llamadas.push(`${init?.method ?? 'GET'} ${String(url)} ${(init?.headers as Record<string, string> | undefined)?.['X-Key'] ?? ''}`)
    if (String(url).includes('/prevision')) return new Response('{"cielo":"despejado"}', { headers: { 'content-type': 'application/json' } })
    if (String(url).endsWith('agent-card.json')) return new Response(JSON.stringify({ name: 'Traductor', supportedInterfaces: [{ url: 'https://trad.example/rpc', protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
      skills: [{ id: 'traducir', name: 'Traducir', description: 'Traduce textos entre idiomas', tags: ['idiomas'] }] }), { headers: { 'content-type': 'application/json' } })
    return new Response('{"error":"no"}', { status: 500, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
}
const nuevo = (dir = carpeta(), o: { mcp?: () => Promise<Capacidad[]>; fetch?: typeof fetch; llavero?: Llavero } = {}) =>
  new RegistroCapacidades({ dir, fetch: o.fetch ?? fetchClima(), spawn, llavero: o.llavero ?? llaveroFalso(), env: { PATH: process.env.PATH }, mcp: o.mcp })
const capFalsa = (id: string, descripcion: string, ok: () => boolean, clase: Capacidad['clase'] = 'read'): Capacidad =>
  ({ id, origen: 'mcp', fuente: 'mcp', nombre: id.split(':').pop()!, descripcion, esquema: { type: 'object' }, clase, ejecutar: async () => (ok() ? { ok: true, texto: 'hecho' } : { ok: false, fallo: 'servidor', texto: 'roto' }) })

describe('añadir y guardar', () => {
  it('una API con OpenAPI: una capacidad por operación; el secreto al llavero y nunca al disco', async () => {
    const dir = carpeta(), llavero = llaveroFalso(), r = nuevo(dir, { llavero })
    const res = await r.anadirOpenApi({ texto: CLIMA, auth: { tipo: 'apiKey', en: 'header', nombre: 'X-Key', secreto: 'clave-falsa-xyz' } })
    expect(res).toMatchObject({ ok: true, capacidades: 2, fuente: { id: 'clima-falso', tipo: 'openapi', detalle: 'https://clima.example/v1/', conSecreto: true } })
    expect(llavero.datos.get('cap:clima-falso')).toBe('clave-falsa-xyz')
    for (const f of readdirSync(dir, { recursive: true }) as string[]) {
      try { expect(readFileSync(join(dir, f), 'utf8')).not.toContain('clave-falsa-xyz') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EISDIR') throw e }
    }
    const l = await nuevo(dir, { llavero }).lista()           // otra instancia: lo lee del disco
    expect(l.capacidades.map((c) => [c.id, c.clase, c.encendida])).toEqual([['openapi:clima-falso:prevision', 'read', true], ['openapi:clima-falso:crearAlerta', 'execute', true]])
  })
  it('una API grande pide elegir etiquetas, y con ellas entra', async () => {
    const paths = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`/r${i}`, { get: { operationId: `op${i}`, tags: [i < 5 ? 'pocas' : 'resto'] } }]))
    const grande = JSON.stringify({ openapi: '3.0.0', info: { title: 'Grande' }, servers: [{ url: 'https://g.example' }], paths })
    const r = nuevo()
    expect(await r.anadirOpenApi({ texto: grande })).toMatchObject({ ok: false, total: 50, etiquetas: [{ nombre: 'resto', operaciones: 45 }, { nombre: 'pocas', operaciones: 5 }] })
    expect(await r.anadirOpenApi({ texto: grande, etiquetas: ['pocas'] })).toMatchObject({ ok: true, capacidades: 5, omitidas: 45 })
  })
  it('por dirección, la trae; si no es http o https, no', async () => {
    const fx = (async () => new Response(CLIMA)) as unknown as typeof fetch
    expect(await nuevo(carpeta(), { fetch: fx }).anadirOpenApi({ url: 'https://clima.example/openapi.json' })).toMatchObject({ ok: true, capacidades: 2 })
    expect(await nuevo().anadirOpenApi({ url: 'file:///etc/passwd' })).toMatchObject({ ok: false })
  })
  it('un programa, validado; se guarda solo lo que se valida', async () => {
    const dir = carpeta(), r = nuevo(dir)
    expect(await r.anadirPrograma({ ...ECO, nombre: 'mal nombre' })).toMatchObject({ ok: false })
    expect(await r.anadirPrograma({ ...ECO, deMas: 'x' } as ManifiestoPrograma)).toMatchObject({ ok: true, capacidades: 1 })
    expect(readFileSync(join(dir, 'fuentes.json'), 'utf8')).not.toContain('deMas')
    expect(await r.probar('programa:contar-palabras:contar_palabras', { texto: 'uno dos tres' })).toMatchObject({ ok: true, resultado: { ok: true, texto: '3' } })
  })
  it('un agente A2A desde su tarjeta, con su token al llavero', async () => {
    const llavero = llaveroFalso(), r = nuevo(carpeta(), { llavero })
    expect(await r.anadirAgente('https://trad.example', { token: 'token-falso' })).toMatchObject({ ok: true, capacidades: 1, fuente: { tipo: 'a2a', detalle: 'https://trad.example/rpc' } })
    expect(llavero.datos.get('cap:traductor')).toBe('token-falso')
    expect((await r.lista()).capacidades.map((c) => c.id)).toEqual(['a2a:traductor:traducir'])
  })
  it('encender, apagar (una fuente o una capacidad suelta) y quitar, que borra su secreto', async () => {
    const llavero = llaveroFalso(), r = nuevo(carpeta(), { llavero })
    await r.anadirOpenApi({ texto: CLIMA, auth: { tipo: 'apiKey', en: 'header', nombre: 'X-Key', secreto: 's' } })
    expect(r.encender('openapi:clima-falso:crearAlerta', false)).toEqual({ ok: true })
    expect((await r.activas()).map((c) => c.id)).toEqual(['openapi:clima-falso:prevision'])
    expect(r.encender('clima-falso', false)).toEqual({ ok: true })
    expect(await r.activas()).toEqual([])
    expect(r.hayPropiasEncendidas()).toBe(false)
    expect(r.quitar('clima-falso')).toEqual({ ok: true })
    expect(llavero.datos.size).toBe(0)
    expect(r.quitar('nadie').ok).toBe(false)
  })
  it('las de MCP se envuelven sin tocar su cliente, y sus fallos no tumban la lista', async () => {
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:notas_buscar', 'Busca notas', () => true)] })
    const l = await r.lista()
    expect(l.capacidades.map((c) => [c.id, c.origen])).toEqual([['mcp:notas_buscar', 'mcp']])
    expect(l.fuentes).toMatchObject([{ id: 'mcp', tipo: 'mcp', capacidades: 1 }])
    const roto = nuevo(carpeta(), { mcp: async () => { throw new Error('no arranca') } })
    expect((await roto.lista()).fallos).toEqual(['MCP: no arranca'])
  })
})

describe('cada uso pasa por la fiabilidad', () => {
  it('apunta ok, fallo y tiempo; una excepción es un fallo, no un cuelgue', async () => {
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:a', 'a', () => true), { ...capFalsa('mcp:b', 'b', () => true), ejecutar: async () => { throw new Error('pum') } }] })
    await r.probar('mcp:a'); await r.probar('mcp:a')
    expect(await r.probar('mcp:b')).toMatchObject({ ok: true, resultado: { ok: false, fallo: 'otro' } })
    expect(r.fiabilidad('mcp:a')[0]).toMatchObject({ usos: 2, bien: 2 })
    expect(r.fiabilidad('mcp:b')[0]).toMatchObject({ usos: 1, bien: 0, fallos: { otro: 1 } })
  })
  it('a igual relevancia, gana la que funciona (medido), no la que se describe mejor', async () => {
    let rotaVa = false
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:rota', 'Traduce textos al inglés', () => rotaVa), capFalsa('mcp:buena', 'Traduce textos al inglés', () => true)] })
    for (let i = 0; i < 8; i++) { await r.probar('mcp:rota'); await r.probar('mcp:buena') }
    rotaVa = true
    const orden = (await r.buscar('traducir un texto')).map((x) => x.c.id)
    expect(orden).toEqual(['mcp:buena', 'mcp:rota'])
  })
  it('relevancia: palabras y raíces, sin tildes', () => {
    const c = { nombre: 'crearAlerta', descripcion: 'Crea una alerta de lluvia', etiquetas: ['alertas'], origen: 'openapi' as const }
    expect(relevancia('alertas lluvia', c)).toBe(1)
    expect(relevancia('crear alerta', c)).toBe(1)
    expect(relevancia('previsión del tiempo', c)).toBe(0)
    expect(notaFinal(0, null)).toBe(0)
    expect(notaFinal(1, null)).toBeCloseTo(0.7, 5)
  })
})

describe('las dos herramientas para la IA, de punta a punta', () => {
  const siempre: Permiso = async () => null
  it('sin nada tuyo encendido, ninguna: la mochila no paga', async () => {
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:a', 'a', () => true)] })
    expect(herramientasDeCapacidades(r, { permiso: siempre })).toEqual({})
  })
  it('pesan lo mismo con 2 capacidades que con 200, y poco', async () => {
    const r = nuevo()
    await r.anadirPrograma(ECO)
    const tools = herramientasDeCapacidades(r, { permiso: siempre })
    expect(Object.keys(tools)).toEqual(['buscar_capacidad', 'usar_capacidad'])
    expect(pesoHerramientas()).toBeLessThan(1500)                         // ~350 fichas
    expect((await r.lista()).paraLaIA).toEqual({ activas: true, caracteres: pesoHerramientas() })
  })
  it('buscar → usar: lo de mirar no pregunta, lo que actúa sí, y un «no» no ejecuta nada', async () => {
    const llamadas: string[] = []
    const r = nuevo(carpeta(), { fetch: fetchClima(llamadas) })
    await r.anadirOpenApi({ texto: CLIMA, auth: { tipo: 'apiKey', en: 'header', nombre: 'X-Key', secreto: 'clave-falsa' } })
    const pedidos: string[] = []
    const permiso: Permiso = async (c) => { pedidos.push(c.id); return c.id.endsWith('crearAlerta') ? 'El usuario no dio permiso.' : null }
    const tools = herramientasDeCapacidades(r, { permiso })
    const ejecutar = (n: string, a: unknown) => (tools[n].execute as unknown as (a: unknown, o: { toolCallId: string; messages: [] }) => Promise<string>)(a, { toolCallId: 'l1', messages: [] })
    const hallados = JSON.parse(await ejecutar('buscar_capacidad', { consulta: 'previsión del tiempo en una ciudad' })) as Array<{ id: string; pide_permiso: boolean; fiabilidad: unknown; esquema: unknown }>
    expect(hallados[0]).toMatchObject({ id: 'openapi:clima-falso:prevision', pide_permiso: false, fiabilidad: 'sin usos aún' })
    expect(await ejecutar('usar_capacidad', { id: hallados[0].id, entrada: { ciudad: 'Madrid' } })).toBe('{"cielo":"despejado"}')
    expect(llamadas).toEqual(['GET https://clima.example/v1/prevision?ciudad=Madrid clave-falsa'])
    expect(pedidos).toEqual([])                                            // mirar no pregunta
    expect(await ejecutar('usar_capacidad', { id: 'openapi:clima-falso:crearAlerta', entrada: { cuerpo: {} } })).toBe('El usuario no dio permiso.')
    expect(pedidos).toEqual(['openapi:clima-falso:crearAlerta'])
    expect(llamadas).toHaveLength(1)                                       // el «no» no salió a la red
    const tras = JSON.parse(await textoDeBusqueda(r, 'previsión del tiempo')) as Array<{ fiabilidad: { usos: number } }>
    expect(tras[0].fiabilidad).toMatchObject({ usos: 1 })                 // y el uso ya cuenta
  })
  it('si falla, lo dice con su clase y propone otras', async () => {
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:mala', 'Traduce textos', () => false), capFalsa('mcp:otra', 'Traduce textos', () => true)] })
    await r.anadirPrograma(ECO)
    const t = await usar(r, 'mcp:mala', {}, { permiso: siempre, llamada: 'x' })
    expect(t).toBe('Falló (servidor): roto\nOtras que podrían servir: mcp:otra')
    expect(await usar(r, 'no:existe', {}, { permiso: siempre, llamada: 'x' })).toContain('No hay ninguna capacidad encendida')
  })
  it('la tarea en el contexto llega al libro', async () => {
    const r = nuevo(carpeta(), { mcp: async () => [capFalsa('mcp:a', 'a', () => true)] })
    await usar(r, 'mcp:a', {}, { permiso: siempre, llamada: 'x', ctx: { tarea: 'ab12' } })
    r.libro.cerrarTarea('ab12', true)
    expect(r.fiabilidad('mcp:a')[0].tareas).toEqual({ comprobadas: 1, fallidas: 0 })
  })
})

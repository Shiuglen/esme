// De punta a punta: el servidor de verdad en el puerto 0, con un Taller falso. MCP 2026-07-28 y 2025-11-25 a mano con
// fetch, un cliente MCP de verdad (@ai-sdk/mcp) y A2A con JSON-RPC como en los ejemplos de su especificación.
import { afterEach, describe, expect, it } from 'vitest'
import { request } from 'node:http'
import { createMCPClient } from '@ai-sdk/mcp'
import { crearNucleo } from './nucleo'
import { nuevoCliente, POLITICA_DE_SERIE, type PoliticaPuerta } from './politica'
import { arrancarServidor, MAX_CUERPO, type ServidorPuerta } from './servidor'
import { tallerFalso, terminada } from './taller-falso'
import { EXT_TAREAS, HERRAMIENTAS } from './mcp'

let abiertos: ServidorPuerta[] = []
afterEach(async () => { await Promise.all(abiertos.map((s) => s.cerrar())); abiertos = [] })

async function montar(mas: Partial<PoliticaPuerta> = {}) {
  const taller = tallerFalso()
  let politica: PoliticaPuerta = { ...POLITICA_DE_SERIE, encendida: true, ...mas }
  const a = nuevoCliente(politica, 'Claude Code', { ahora: 1 }); if (!a.ok) throw new Error(a.error)
  const b = nuevoCliente(a.politica, 'Codex', { ahora: 2 }); if (!b.ok) throw new Error(b.error)
  politica = b.politica
  const usados: string[] = []
  const nucleo = crearNucleo({ taller, politica: () => politica })
  const s = await arrancarServidor({ nucleo, politica: () => politica, version: '9.9.9', alUsar: (c) => usados.push(c.nombre), esperaA2aMs: 2_000 }, 0)
  abiertos.push(s)
  return { taller, s, token: a.token, otro: b.token, usados, cambiar: (p: Partial<PoliticaPuerta>) => { politica = { ...politica, ...p } } }
}

const META = (mas: Record<string, unknown> = {}) => ({ 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': mas, 'io.modelcontextprotocol/clientInfo': { name: 'prueba', version: '1' } })
async function moderna(s: ServidorPuerta, token: string, method: string, params: Record<string, unknown> = {}, o: { caps?: Record<string, unknown>; nombre?: string; cabeceras?: Record<string, string> } = {}) {
  const nombre = o.nombre ?? (method === 'tools/call' ? params.name : method.startsWith('tasks/') ? params.taskId : undefined)
  const r = await fetch(`${s.url}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: META(o.caps) } }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method,
      ...(nombre !== undefined ? { 'Mcp-Name': String(nombre) } : {}), ...o.cabeceras } })
  return { estado: r.status, cuerpo: await r.json() as Record<string, any> }
}
async function vieja(s: ServidorPuerta, token: string, method: string, params: Record<string, unknown> = {}, version = '2025-11-25') {
  const r = await fetch(`${s.url}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}`, ...(method === 'initialize' ? {} : { 'MCP-Protocol-Version': version }) } })
  return { estado: r.status, cuerpo: r.status === 202 ? null : await r.json() as Record<string, any> }
}
async function a2a(s: ServidorPuerta, token: string, method: string, params: Record<string, unknown> = {}, version: string | null = '1.0') {
  const r = await fetch(`${s.url}/a2a`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(version ? { 'A2A-Version': version } : {}) } })
  return { estado: r.status, cuerpo: await r.json() as Record<string, any> }
}
/** Una petición con el Host o el Origin que yo diga (fetch no deja cambiar Host). */
function cruda(s: ServidorPuerta, o: { ruta?: string; metodo?: string; host?: string; origen?: string; token?: string; cuerpo?: string; tipo?: string; trozos?: number }): Promise<number> {
  return new Promise((listo, falla) => {
    const metodo = o.metodo ?? 'POST'
    const req = request({ host: '127.0.0.1', port: s.puerto, path: o.ruta ?? '/mcp', method: metodo, agent: false,
      headers: { Host: o.host ?? `127.0.0.1:${s.puerto}`, ...(o.origen ? { Origin: o.origen } : {}), ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), 'Content-Type': o.tipo ?? 'application/json' } },
    (res) => { res.resume(); listo(res.statusCode ?? 0) })
    req.on('error', (e: NodeJS.ErrnoException) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? undefined : falla(e)))
    // a trozos y sin Content-Length: el tope se cuenta mientras llega, no por lo que se declara
    if (o.trozos) { const t = Buffer.alloc(64 * 1024, 'a'); for (let i = 0; i < o.trozos; i++) req.write(t); req.end(); return }
    if (o.cuerpo !== undefined) req.end(o.cuerpo)
    else if (metodo !== 'GET' && metodo !== 'HEAD') req.end('{"jsonrpc":"2.0","id":1,"method":"ping"}')
    else req.end()
  })
}

describe('la puerta, por fuera', () => {
  it('escucha solo en 127.0.0.1 y responde a la salud sin token', async () => {
    const { s } = await montar()
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(await (await fetch(`${s.url}/salud`)).json()).toEqual({ ok: true, nombre: 'Esme', version: '9.9.9' })
  })

  it('rechaza un Host o un Origin de fuera (DNS rebinding), un token malo y la puerta apagada', async () => {
    const { s, token, cambiar } = await montar()
    expect(await cruda(s, { token })).toBe(200)
    expect(await cruda(s, { token, host: 'malo.example:80' })).toBe(403)
    expect(await cruda(s, { token, host: `malo.example:${s.puerto}` })).toBe(403)
    expect(await cruda(s, { token, origen: 'http://malo.example' })).toBe(403)
    expect(await cruda(s, { token, origen: `http://localhost:${s.puerto}` })).toBe(200)
    expect(await cruda(s, { ruta: '/.well-known/agent-card.json', metodo: 'GET', host: 'malo.example' })).toBe(403)
    expect(await cruda(s, {})).toBe(401)
    expect(await cruda(s, { token: token + 'x' })).toBe(401)
    expect(await cruda(s, { token: 'esme_inventado' })).toBe(401)
    expect(await cruda(s, { token, tipo: 'text/plain' })).toBe(415)
    expect(await cruda(s, { token, cuerpo: '{no es json' })).toBe(400)
    expect(await cruda(s, { token, cuerpo: JSON.stringify({ x: 'a'.repeat(MAX_CUERPO) }) })).toBe(413)
    expect(await cruda(s, { token, trozos: 6 })).toBe(413)
    expect(await cruda(s, { token, metodo: 'GET' })).toBe(405)
    expect(await cruda(s, { token, metodo: 'DELETE' })).toBe(405)
    expect(await cruda(s, { token, ruta: '/otra' })).toBe(404)
    cambiar({ encendida: false })
    expect(await cruda(s, { token })).toBe(401)
  })
})

describe('MCP 2026-07-28', () => {
  it('server/discover dice versiones, la extensión de tareas y quién es', async () => {
    const { s, token, usados } = await montar()
    const r = await moderna(s, token, 'server/discover')
    expect(r.estado).toBe(200)
    expect(r.cuerpo.result).toMatchObject({ resultType: 'complete', supportedVersions: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'],
      capabilities: { tools: {}, extensions: { [EXT_TAREAS]: {} } }, _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'esme-puerta', version: '9.9.9' } }, ttlMs: expect.any(Number), cacheScope: 'private' })
    expect(usados).toEqual(['Claude Code'])
  })

  it('tools/list: las seis, en orden fijo, con ttlMs y cacheScope', async () => {
    const { s, token } = await montar()
    const a = await moderna(s, token, 'tools/list'), b = await moderna(s, token, 'tools/list')
    expect(a.cuerpo.result.tools.map((t: { name: string }) => t.name)).toEqual(['hazlo_comprobado', 'ver_tarea', 'aplicar_tarea', 'deshacer_tarea', 'parar_tarea', 'tareas_recientes'])
    expect(JSON.stringify(a.cuerpo.result.tools)).toBe(JSON.stringify(b.cuerpo.result.tools))
    expect(a.cuerpo.result).toMatchObject({ resultType: 'complete', ttlMs: expect.any(Number), cacheScope: 'private' })
  })

  it('cabeceras que no casan con el cuerpo, versión desconocida o sin capacidades: 400 con el error moderno', async () => {
    const { s, token } = await montar()
    expect((await moderna(s, token, 'tools/list', {}, { cabeceras: { 'Mcp-Method': 'tools/call' } })).cuerpo.error.code).toBe(-32020)
    expect((await moderna(s, token, 'tools/call', { name: 'ver_tarea', arguments: {} }, { nombre: 'otra' })).cuerpo.error.code).toBe(-32020)
    // Mcp-Name en Base64 con su centinela vale
    const b64 = `=?base64?${Buffer.from('tareas_recientes').toString('base64')}?=`
    expect((await moderna(s, token, 'tools/call', { name: 'tareas_recientes', arguments: {} }, { nombre: b64 })).cuerpo.result.isError).toBe(false)
    const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': '2027-01-01', 'Mcp-Method': 'tools/list' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { ...META(), 'io.modelcontextprotocol/protocolVersion': '2027-01-01' } } }) })
    expect(r.status).toBe(400)
    expect((await r.json() as any).error).toMatchObject({ code: -32022, data: { requested: '2027-01-01', supported: expect.arrayContaining(['2026-07-28']) } })
    const sinCaps = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } }) })
    expect(sinCaps.status).toBe(400)
    expect((await sinCaps.json() as any).error.code).toBe(-32602)
    const desconocido = await moderna(s, token, 'resources/list')
    expect(desconocido.estado).toBe(404)
    expect(desconocido.cuerpo.error.code).toBe(-32601)
  })

  it('con la extensión de tareas: el asa al momento, tasks/get hasta el recibo, y tasks/cancel', async () => {
    const { s, token, taller, otro } = await montar()
    const caps = { extensions: { [EXT_TAREAS]: {} } }
    const r = await moderna(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'Arregla el login' } }, { caps })
    expect(r.cuerpo.result).toMatchObject({ resultType: 'task', status: 'working', taskId: expect.any(String), pollIntervalMs: expect.any(Number), ttlMs: null })
    const taskId = r.cuerpo.result.taskId
    expect((await moderna(s, token, 'tasks/get', { taskId }, { caps })).cuerpo.result).toMatchObject({ resultType: 'complete', status: 'working' })
    taller.mover(taskId, terminada())
    const fin = (await moderna(s, token, 'tasks/get', { taskId }, { caps })).cuerpo.result
    expect(fin).toMatchObject({ resultType: 'complete', status: 'completed', result: { isError: false, structuredContent: { id: taskId, recibo: { estado: 'verificado', prueba: 'npm test' } } } })
    expect(fin.result.content[0].text).toContain('Recibo: verificado')
    // otro programa no ve el asa
    const codex = await moderna(s, otro, 'tasks/get', { taskId }, { caps })
    expect(codex.cuerpo.error.code).toBe(-32602)
    // sin declarar la extensión, tasks/get no
    expect((await moderna(s, token, 'tasks/get', { taskId })).cuerpo.error.code).toBe(-32021)
    const otra = (await moderna(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'Otra' } }, { caps })).cuerpo.result.taskId
    expect((await moderna(s, token, 'tasks/cancel', { taskId: otra }, { caps })).cuerpo.result).toMatchObject({ resultType: 'complete' })
    expect((await moderna(s, token, 'tasks/get', { taskId: otra }, { caps })).cuerpo.result.status).toBe('cancelled')
  })

  it('sin la extensión de tareas: espera lo pedido y devuelve id y estado', async () => {
    const { s, token, taller } = await montar()
    setTimeout(() => { const id = [...taller.tareas.keys()][0]; taller.mover(id, terminada()) }, 30)
    const r = await moderna(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'Arregla el login', esperar_segundos: 5 } })
    expect(r.cuerpo.result).toMatchObject({ resultType: 'complete', isError: false, structuredContent: { estado: 'para-revisar', recibo: { estado: 'verificado' } } })
    const rapida = await moderna(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'Otra', esperar_segundos: 0 } })
    expect(rapida.cuerpo.result.structuredContent).toMatchObject({ estado: 'trabajando', recibo: { estado: 'pendiente' } })
  })

  it('un no de la política es un error de la herramienta, que la IA puede leer', async () => {
    const { s, token } = await montar()
    const r = await moderna(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'x', carpeta: '/etc' } })
    expect(r.cuerpo.result).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringContaining('no está entre las que la persona permite') }] })
    const desconocida = await moderna(s, token, 'tools/call', { name: 'borrar_todo', arguments: {} })
    expect(desconocida.cuerpo.error.code).toBe(-32602)
  })
})

describe('MCP 2025-11-25 (con initialize)', () => {
  it('initialize, notifications/initialized, tools/list y tools/call sin sesión', async () => {
    const { s, token, taller } = await montar()
    const ini = await vieja(s, token, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } })
    expect(ini.cuerpo!.result).toMatchObject({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'esme-puerta' } })
    expect((await vieja(s, token, 'initialize', { protocolVersion: '2024-01-01' })).cuerpo!.result.protocolVersion).toBe('2025-11-25')
    const r = await fetch(`${s.url}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'MCP-Protocol-Version': '2025-11-25' } })
    expect(r.status).toBe(202)
    expect(r.headers.get('mcp-session-id')).toBeNull()
    expect((await vieja(s, token, 'tools/list')).cuerpo!.result.tools).toHaveLength(HERRAMIENTAS.length)
    expect((await vieja(s, token, 'tools/list', {}, '2025-06-18')).cuerpo!.result.tools).toHaveLength(HERRAMIENTAS.length)
    const hecha = await vieja(s, token, 'tools/call', { name: 'hazlo_comprobado', arguments: { tarea: 'x', esperar_segundos: 0 } })
    const id = hecha.cuerpo!.result.structuredContent.id
    taller.mover(id, terminada())
    const v = await vieja(s, token, 'tools/call', { name: 'ver_tarea', arguments: { id } })
    expect(v.cuerpo!.result.structuredContent).toMatchObject({ estado: 'para-revisar', recibo: { estado: 'verificado' } })
    expect((await vieja(s, token, 'tools/list', {}, '1999-01-01')).estado).toBe(400)
  })
})

describe('un cliente MCP de verdad (@ai-sdk/mcp)', () => {
  it('llama a hazlo_comprobado por HTTP y recibe el recibo', async () => {
    const { s, token, taller } = await montar()
    const cliente = await createMCPClient({ transport: { type: 'http', url: `${s.url}/mcp`, headers: { Authorization: `Bearer ${token}` } } })
    try {
      const herramientas = await cliente.tools()
      expect(Object.keys(herramientas)).toEqual(expect.arrayContaining(['hazlo_comprobado', 'ver_tarea', 'tareas_recientes']))
      setTimeout(() => { const id = [...taller.tareas.keys()][0]; if (id) taller.mover(id, terminada()) }, 50)
      const r = await herramientas.hazlo_comprobado.execute!({ tarea: 'Arregla el login', esperar_segundos: 5 }, { toolCallId: '1', messages: [], context: {} } as never) as any
      const estructura = r.structuredContent ?? JSON.parse(r.content[1].text)
      expect(estructura).toMatchObject({ estado: 'para-revisar', recibo: { estado: 'verificado', prueba: 'npm test' }, pidio: 'Claude Code' })
      expect(r.content[0].text).toContain('Recibo: verificado')
    } finally { await cliente.close() }
  })
})

describe('A2A 1.0 (JSON-RPC)', () => {
  it('la tarjeta: la habilidad, el binding JSON-RPC y el esquema bearer', async () => {
    const { s } = await montar()
    const r = await fetch(`${s.url}/.well-known/agent-card.json`)
    expect(r.status).toBe(200)
    const t = await r.json() as any
    expect(t).toMatchObject({ name: 'Esme', version: '9.9.9', supportedInterfaces: [{ url: `${s.url}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
      securitySchemes: { esme: { httpAuthSecurityScheme: { scheme: 'Bearer' } } }, securityRequirements: [{ schemes: { esme: { list: [] } } }],
      skills: [{ id: 'cambios-comprobados', tags: expect.any(Array) }], capabilities: { streaming: false, pushNotifications: false } })
    for (const k of ['name', 'description', 'supportedInterfaces', 'version', 'capabilities', 'defaultInputModes', 'defaultOutputModes', 'skills']) expect(t[k], k).toBeDefined()
  })

  it('SendMessage sin bloquear, GetTask hasta los artefactos (recibo y diff) y CancelTask', async () => {
    const { s, token, taller } = await montar()
    const enviar = await a2a(s, token, 'SendMessage', { message: { messageId: 'm1', role: 'ROLE_USER', parts: [{ text: 'Arregla el login' }] }, configuration: { returnImmediately: true } })
    const task = enviar.cuerpo.result.task
    expect(task).toMatchObject({ id: expect.any(String), contextId: task.id, status: { state: 'TASK_STATE_WORKING', message: { role: 'ROLE_AGENT' } } })
    expect(task.artifacts).toBeUndefined()
    taller.mover(task.id, { estado: 'esperando', permiso: { titulo: 'npm install', opciones: [] } })
    expect((await a2a(s, token, 'GetTask', { id: task.id })).cuerpo.result.status.state).toBe('TASK_STATE_INPUT_REQUIRED')
    taller.mover(task.id, terminada())
    const fin = (await a2a(s, token, 'GetTask', { id: task.id })).cuerpo.result
    expect(fin.status.state).toBe('TASK_STATE_COMPLETED')
    expect(fin.artifacts.map((a: { artifactId: string }) => a.artifactId)).toEqual(['recibo', 'diff'])
    expect(fin.artifacts[0].parts[1]).toMatchObject({ mediaType: 'application/json', data: { recibo: { estado: 'verificado' } } })
    expect(fin.artifacts[1].parts[0]).toMatchObject({ mediaType: 'text/x-diff', text: expect.stringContaining('diff --git') })
    expect((await a2a(s, token, 'CancelTask', { id: task.id })).cuerpo.error.code).toBe(-32002)
    const otra = (await a2a(s, token, 'SendMessage', { message: { messageId: 'm2', role: 'ROLE_USER', parts: [{ text: 'Otra' }] }, configuration: { returnImmediately: true } })).cuerpo.result.task
    expect((await a2a(s, token, 'CancelTask', { id: otra.id })).cuerpo.result.status.state).toBe('TASK_STATE_CANCELED')
    expect((await a2a(s, token, 'ListTasks')).cuerpo.result).toMatchObject({ pageSize: 2, totalSize: 2, nextPageToken: '' })
  })

  it('bloqueando (lo de serie) espera al final; carpeta y esfuerzo por metadatos o datos', async () => {
    const { s, token, taller } = await montar()
    setTimeout(() => { const id = [...taller.tareas.keys()][0]; taller.mover(id, terminada()) }, 30)
    const r = await a2a(s, token, 'SendMessage', { message: { messageId: 'm1', role: 'ROLE_USER', parts: [{ text: 'Arregla' }, { data: { esfuerzo: 'rapido' } }] } })
    expect(r.cuerpo.result.task.status.state).toBe('TASK_STATE_COMPLETED')
    expect(taller.hechos[0]).toContain(' rapido ')
    const no = await a2a(s, token, 'SendMessage', { message: { messageId: 'm2', role: 'ROLE_USER', parts: [{ text: 'x' }] }, metadata: { carpeta: '/etc' }, configuration: { returnImmediately: true } })
    expect(no.cuerpo.result.message).toMatchObject({ role: 'ROLE_AGENT', parts: [{ text: expect.stringContaining('no está entre las que la persona permite') }] })
  })

  it('errores de la especificación: versión, tarea ajena, sin partes, streaming', async () => {
    const { s, token, otro } = await montar()
    expect((await a2a(s, token, 'GetTask', { id: 'x' }, null)).cuerpo.error.code).toBe(-32009)   // sin cabecera = 0.3
    expect((await a2a(s, token, 'GetTask', { id: 'x' }, '0.3')).cuerpo.error.code).toBe(-32009)
    const t = (await a2a(s, token, 'SendMessage', { message: { messageId: 'm', role: 'ROLE_USER', parts: [{ text: 'x' }] }, configuration: { returnImmediately: true } })).cuerpo.result.task
    expect((await a2a(s, otro, 'GetTask', { id: t.id })).cuerpo.error).toMatchObject({ code: -32001, data: [{ reason: 'TASK_NOT_FOUND' }] })
    expect((await a2a(s, token, 'SendMessage', { message: { messageId: 'm', role: 'ROLE_USER', parts: [] } })).cuerpo.error.code).toBe(-32602)
    expect((await a2a(s, token, 'SendStreamingMessage', {})).cuerpo.error.code).toBe(-32004)
    expect((await a2a(s, token, 'CreateTaskPushNotificationConfig', {})).cuerpo.error.code).toBe(-32003)
    expect((await a2a(s, token, 'message/send', {})).cuerpo.error.code).toBe(-32601)
  })
})

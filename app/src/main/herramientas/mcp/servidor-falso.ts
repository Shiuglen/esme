// Un servidor MCP falso para las pruebas de conformidad del cliente de Esme. Habla 2026-07-28 tal como lo escribe la
// especificación (docs/specification/2026-07-28): sin sesiones ni `initialize`, con `server/discover`, la versión en el
// `_meta` de cada petición, `resultType` en cada resultado, `ttlMs`/`cacheScope` en `tools/list` y la extensión de
// tareas (`tasks/get`, `tasks/cancel`). Con un interruptor habla 2025-11-25 o 2025-06-18 (con `initialize` y sesión).
// Se sirve por HTTP (puerto 0, solo 127.0.0.1), en memoria o por stdio (`node servidor-falso.ts --stdio '<json>'`).
// Solo importa de Node y solo usa tipos que se pueden borrar: Node lo arranca tal cual, quitándole los tipos.
import { createServer, type IncomingMessage } from 'node:http'
import { createInterface } from 'node:readline'

export type VersionFalsa = '2026-07-28' | '2025-11-25' | '2025-06-18'
export type HerramientaFalsa = {
  name: string; description: string; inputSchema: Record<string, unknown>
  title?: string; outputSchema?: Record<string, unknown>; annotations?: Record<string, unknown>; _meta?: Record<string, unknown>
  /** cuántos `tasks/get` tarda en acabar; sin pasos, contesta al momento */
  pasos?: number
  texto?: string
  /** contesta con `isError: true` (la herramienta falló, el protocolo no) */
  falla?: boolean
}
export type OpcionesFalso = {
  version: VersionFalsa
  /** una 2026-07-28 que además entiende `initialize` (doble era) */
  dobleEra?: boolean
  herramientas?: HerramientaFalsa[]
  ttlMs?: number
  cacheScope?: 'public' | 'private'
  /** declara la extensión de tareas */
  tareas?: boolean
  pollIntervalMs?: number
  ttlTareaMs?: number | null
  /** declara la extensión de Apps y sirve un recurso `ui://` */
  apps?: boolean
  /** un servidor antiguo que calla ante lo que no conoce, en vez de contestar con un error */
  mudo?: boolean
  /** contesta a `tools/call` como flujo SSE */
  sse?: boolean
  /** lo que tarda en contestar la primera petición (un arranque en frío) */
  retrasoMs?: number
}
export type MensajeFalso = { jsonrpc: '2.0'; id?: string | number; method?: string; params?: Record<string, any>; result?: any; error?: any }
export type Visto = { metodo: string; version?: string; cabeceras: Record<string, string>; extensiones: string[] }
type Respuesta = { estado: number; mensaje?: MensajeFalso; cabeceras?: Record<string, string> }
type Sesion = { inicializada: boolean }
type TareaFalsa = { taskId: string; status: string; herramienta: HerramientaFalsa; sondeos: number; createdAt: string; cancelada: boolean }

export const MODERNA = '2026-07-28'
const TAREAS = 'io.modelcontextprotocol/tasks', UI = 'io.modelcontextprotocol/ui', MIME_APP = 'text/html;profile=mcp-app'
const V = 'io.modelcontextprotocol/protocolVersion', CAPS = 'io.modelcontextprotocol/clientCapabilities'
const INFO = { name: 'servidor-falso', version: '1.0.0' }
export const HTML_APP = '<!doctype html><title>App</title><p>hola</p>'

export const HERRAMIENTAS_FALSAS: HerramientaFalsa[] = [
  { name: 'saludar', description: 'Saluda a quien le digas.', inputSchema: { type: 'object', properties: { nombre: { type: 'string' } }, required: ['nombre'] }, texto: 'hola' },
  { name: 'informe_largo', description: 'Prepara un informe que tarda.', inputSchema: { type: 'object', properties: {} }, pasos: 3, texto: 'informe listo' },
]

export function servidorFalso(o: OpcionesFalso) {
  const vistos: Visto[] = []
  const sesiones = new Set<string>()
  const tareas = new Map<string, TareaFalsa>()
  const herramientas = o.herramientas ?? HERRAMIENTAS_FALSAS
  let primera = true, n = 0

  const ok = (id: MensajeFalso['id'], result: Record<string, unknown>): Respuesta => ({ estado: 200, mensaje: { jsonrpc: '2.0', id, result } })
  const ko = (id: MensajeFalso['id'], code: number, message: string, data?: unknown, estado = 200): Respuesta =>
    ({ estado, mensaje: { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } } })
  const extensionesDe = (m: MensajeFalso): string[] => Object.keys(m.params?._meta?.[CAPS]?.extensions ?? m.params?.capabilities?.extensions ?? {})
  const listaDeHerramientas = () => herramientas.map(({ pasos: _p, texto: _t, falla: _f, ...t }) => t)
  const resultadoDe = (h: HerramientaFalsa) => ({ content: [{ type: 'text', text: h.texto ?? h.name }], isError: !!h.falla })
  const capacidades = () => ({
    tools: { listChanged: false }, ...(o.apps ? { resources: {} } : {}),
    ...(o.tareas || o.apps ? { extensions: { ...(o.tareas ? { [TAREAS]: {} } : {}), ...(o.apps ? { [UI]: { mimeTypes: [MIME_APP] } } : {}) } } : {}),
  })
  const recursoApp = (uri: string) => ({ uri, mimeType: MIME_APP, text: HTML_APP, _meta: { ui: { csp: { connectDomains: ['https://api.ejemplo.com'], resourceDomains: ['https://cdn.ejemplo.com', '*', 'javascript:alert(1)'] }, permissions: { camera: {} } } } })
  const vistaTarea = (t: TareaFalsa) => ({
    taskId: t.taskId, status: t.status, createdAt: t.createdAt, lastUpdatedAt: new Date().toISOString(),
    ttlMs: o.ttlTareaMs === undefined ? 60_000 : o.ttlTareaMs, pollIntervalMs: o.pollIntervalMs ?? 20,
    ...(t.status === 'completed' ? { result: resultadoDe(t.herramienta) } : {}),
  })

  // las cabeceras de 2026-07-28 tienen que decir lo mismo que el cuerpo (si no, 400 y HeaderMismatch)
  function cabecerasMal(m: MensajeFalso, cab: Record<string, string>): string | null {
    if (cab['mcp-protocol-version'] !== m.params?._meta?.[V]) return 'MCP-Protocol-Version'
    if (cab['mcp-method'] !== m.method) return 'Mcp-Method'
    const nombre = m.method === 'tools/call' ? m.params?.name : m.method === 'resources/read' ? m.params?.uri : m.method?.startsWith('tasks/') ? m.params?.taskId : undefined
    if (nombre !== undefined && cab['mcp-name'] !== nombre) return 'Mcp-Name'
    return null
  }

  function moderna(m: MensajeFalso, cab: Record<string, string> | undefined): Respuesta {
    const id = m.id, version = m.params?._meta?.[V]
    if (version !== MODERNA) return ko(id, -32022, 'Unsupported protocol version', { supported: o.dobleEra ? [MODERNA, '2025-11-25'] : [MODERNA], requested: version ?? null }, cab ? 400 : 200)
    if (cab) { const mal = cabecerasMal(m, cab); if (mal) return ko(id, -32020, `Header mismatch: ${mal}`, undefined, 400) }
    const declara = extensionesDe(m).includes(TAREAS)
    const completo = (r: Record<string, unknown>) => ok(id, { resultType: 'complete', ...r, _meta: { 'io.modelcontextprotocol/serverInfo': INFO } })
    switch (m.method) {
      case 'server/discover':
        return completo({ supportedVersions: o.dobleEra ? [MODERNA, '2025-11-25'] : [MODERNA], capabilities: capacidades(), ttlMs: o.ttlMs ?? 0, cacheScope: o.cacheScope ?? 'public' })
      case 'tools/list':
        return completo({ tools: listaDeHerramientas(), ttlMs: o.ttlMs ?? 0, cacheScope: o.cacheScope ?? 'public' })
      case 'tools/call': {
        const h = herramientas.find((x) => x.name === m.params?.name)
        if (!h) return ko(id, -32602, `Unknown tool: ${m.params?.name}`)
        if (!h.pasos) return completo(resultadoDe(h))
        if (!o.tareas || !declara) return ko(id, -32021, 'Missing required client capability', { requiredCapabilities: { extensions: { [TAREAS]: {} } } })
        const t: TareaFalsa = { taskId: `tarea-${++n}`, status: 'working', herramienta: h, sondeos: 0, createdAt: new Date().toISOString(), cancelada: false }
        tareas.set(t.taskId, t)
        return ok(id, { resultType: 'task', ...vistaTarea(t) })
      }
      case 'tasks/get': case 'tasks/cancel': {
        if (!declara) return ko(id, -32021, 'Missing required client capability')
        const t = tareas.get(m.params?.taskId)
        if (!t) return ko(id, -32602, 'Failed to retrieve task: Task not found')
        if (m.method === 'tasks/cancel') { t.cancelada = true; if (t.status === 'working') t.status = 'cancelled'; return completo({}) }
        t.sondeos++
        if (t.status === 'working' && t.sondeos >= (t.herramienta.pasos ?? 0)) t.status = 'completed'
        return completo(vistaTarea(t))
      }
      case 'resources/read':
        if (!o.apps) return ko(id, -32601, 'Method not found')
        return completo({ contents: [recursoApp(m.params?.uri)], ttlMs: o.ttlMs ?? 0, cacheScope: 'private' })
      default:
        return ko(id, -32601, 'Method not found')
    }
  }

  function antigua(m: MensajeFalso, sesion: Sesion, cab: Record<string, string> | undefined): Respuesta {
    const id = m.id
    if (m.method === 'initialize') {
      const pedida = m.params?.protocolVersion
      const version = o.version === '2025-06-18' ? '2025-06-18' : pedida === '2025-06-18' ? '2025-06-18' : '2025-11-25'
      sesion.inicializada = true
      const r = ok(id, { protocolVersion: version, capabilities: { tools: {} }, serverInfo: INFO })
      if (cab) { const s = `sesion-${++n}`; sesiones.add(s); r.cabeceras = { 'mcp-session-id': s } }
      return r
    }
    if (m.method === 'notifications/initialized') return { estado: 202 }
    if (!sesion.inicializada) return o.mudo ? { estado: 202 } : ko(id, cab ? -32000 : -32601, cab ? 'Bad Request: Server not initialized' : 'Method not found', undefined, cab ? 400 : 200)
    if (cab && o.version === '2025-06-18' && cab['mcp-protocol-version'] && cab['mcp-protocol-version'] !== '2025-06-18') return ko(id, -32000, 'Bad Request: Unsupported protocol version', undefined, 400)
    if (m.method === 'tools/list') return ok(id, { tools: listaDeHerramientas() })
    if (m.method === 'tools/call') {
      const h = herramientas.find((x) => x.name === m.params?.name)
      return h ? ok(id, resultadoDe(h)) : ko(id, -32602, `Unknown tool: ${m.params?.name}`)
    }
    return ko(id, -32601, 'Method not found')
  }

  async function manejar(m: MensajeFalso, cab?: Record<string, string>, sesion: Sesion = { inicializada: false }): Promise<Respuesta> {
    if (primera && o.retrasoMs) await new Promise((r) => setTimeout(r, o.retrasoMs))
    primera = false
    vistos.push({ metodo: m.method ?? '(respuesta)', ...(m.params?._meta?.[V] ? { version: m.params._meta[V] } : m.method === 'initialize' ? { version: m.params?.protocolVersion } : {}), cabeceras: cab ?? {}, extensiones: extensionesDe(m) })
    const esModerna = o.version === MODERNA && (m.params?._meta?.[V] !== undefined || m.method === 'server/discover' || !o.dobleEra)
    if (esModerna && !(o.dobleEra && m.method === 'initialize')) {
      if (m.method === 'initialize') return ko(m.id, -32601, `This server only speaks ${MODERNA}`)
      return moderna(m, cab)
    }
    if (o.version === MODERNA && !o.dobleEra) return ko(m.id, -32601, 'Method not found')
    return antigua(m, sesion, cab)
  }

  const leer = (req: IncomingMessage) => new Promise<string>((r) => { let s = ''; req.setEncoding('utf8'); req.on('data', (c) => (s += c)); req.on('end', () => r(s)) })

  async function http(): Promise<{ url: string; cerrar(): Promise<void> }> {
    const servidor = createServer(async (req, res) => {
      if (req.method === 'DELETE') { res.writeHead(200).end(); return }
      if (req.method !== 'POST') { res.writeHead(405).end(); return }
      const cab = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]))
      let m: MensajeFalso
      try { m = JSON.parse(await leer(req)) } catch { res.writeHead(400).end(); return }
      const sesion = { inicializada: !!cab['mcp-session-id'] && sesiones.has(cab['mcp-session-id']) }
      const r = await manejar(m, cab, sesion)
      if (!r.mensaje) { res.writeHead(r.estado, r.cabeceras).end(); return }
      const sse = o.sse && m.method === 'tools/call' && r.estado === 200
      res.writeHead(r.estado, { 'content-type': sse ? 'text/event-stream' : 'application/json', ...r.cabeceras })
      res.end(sse ? `event: message\ndata: ${JSON.stringify(r.mensaje)}\n\n` : JSON.stringify(r.mensaje))
    })
    await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
    const { port } = servidor.address() as { port: number }
    return { url: `http://127.0.0.1:${port}/mcp`, cerrar: () => new Promise<void>((r) => { servidor.closeAllConnections(); servidor.close(() => r()) }) }
  }

  /** Un transporte en memoria que se porta como el de stdio de la librería: no sabe sondear la versión. */
  function transporte() {
    const sesion: Sesion = { inicializada: false }
    const t = {
      onmessage: undefined as ((m: MensajeFalso) => void) | undefined, onclose: undefined as (() => void) | undefined, onerror: undefined as ((e: Error) => void) | undefined,
      async start() {},
      async send(m: MensajeFalso) { const r = await manejar(m, undefined, sesion); if (r.mensaje) setTimeout(() => t.onmessage?.(r.mensaje!), 0) },
      async close() { t.onclose?.() },
    }
    return t
  }

  return { manejar, http, transporte, vistos, tareas }
}

// por stdio: una línea JSON por mensaje, como un servidor MCP de verdad
if (process.argv[1]?.endsWith('servidor-falso.ts') && process.argv[2] === '--stdio') {
  const s = servidorFalso(JSON.parse(process.argv[3] ?? '{"version":"2026-07-28"}') as OpcionesFalso)
  const sesion: Sesion = { inicializada: false }
  createInterface({ input: process.stdin }).on('line', async (linea) => {
    if (!linea.trim()) return
    const r = await s.manejar(JSON.parse(linea) as MensajeFalso, undefined, sesion)
    if (r.mensaje) process.stdout.write(`${JSON.stringify(r.mensaje)}\n`)
  })
}

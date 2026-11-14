// Lo que le falta a @ai-sdk/mcp 2.0.80 para hablar con cualquier servidor (medido con el servidor falso, ver
// docs/superpowers/specs/2026-11-13-cliente-mcp.md), puesto entre la librería y el cable sin tocar la librería:
//   1. Por stdio no sondea la versión: un servidor solo-2026 falla. El TransporteIntermediario pregunta con
//      `server/discover` al arrancar (esperando lo que tarde npx en bajar el paquete) y, si no lo entiende, cae a
//      `initialize`.
//   2. Por HTTP sondea con un plazo fijo de 1 s: un servidor solo-2026 en frío se trata como viejo y falla. Esme
//      sondea antes, con calma (sondearHttp), y luego le da a la librería esa misma respuesta (fetchIntermediario).
//   3. No entiende la extensión de tareas (`resultType: "task"` rompe al leer). Las dos piezas siguen la tarea con
//      tasks/get y le entregan a la librería el resultado final, como si hubiera llegado al momento.
import type { JSONRPCMessage, MCPTransport, MCPTransportSendOptions } from '@ai-sdk/mcp'
import { esperarTarea, esTarea, type FinTarea, type RespuestaRpc, type Tarea } from './tareas'
import { esModerna, leerSondeo, MODERNA, type Sondeo } from './version'

type Peticion = { jsonrpc: '2.0'; id: string | number; method: string; params?: Record<string, unknown> }
type Mensaje = Record<string, unknown> & { id?: string | number; method?: string; result?: unknown; error?: RespuestaRpc['error'] }
export type Observador = { tarea?(fin: FinTarea['tipo']): void }
export type OpcionesIntermediario = {
  /** el `_meta` moderno para el sondeo: versión, capacidades y quién es Esme */
  meta: Record<string, unknown>
  plazoSondeoMs?: number
  plazoTareaMs?: number
  observador?: Observador
  /** la última vez era viejo: directo a `initialize`, sin sondear (un viejo que calla costaría el plazo entero) */
  sinSondeo?: boolean
}

export const PLAZO_SONDEO = 20_000   // lo que tarda npx/uvx en bajar un paquete la primera vez
const esPeticion = (m: unknown): m is Peticion => !!m && typeof m === 'object' && typeof (m as Peticion).method === 'string' && 'id' in (m as object)
const respuestaDe = (id: string | number, fin: Exclude<FinTarea, { tipo: 'parada' }>) =>
  (fin.tipo === 'resultado' ? { jsonrpc: '2.0', id, result: fin.result } : { jsonrpc: '2.0', id, error: fin.error }) as JSONRPCMessage

/** Envuelve un transporte que no sabe sondear (el de stdio de la librería): sondea al arrancar y sigue las tareas. */
export class TransporteIntermediario implements MCPTransport {
  supportsProtocolVersionDiscovery = false
  onclose?: () => void
  onerror?: (e: Error) => void
  onmessage?: (m: JSONRPCMessage) => void
  sondeo?: Sondeo
  private propias = new Map<string | number, (m: Mensaje) => void>()
  private llamadas = new Map<string | number, { senal?: AbortSignal; meta?: Record<string, unknown> }>()
  private n = 0

  constructor(private readonly interior: MCPTransport, private readonly o: OpcionesIntermediario) {}

  get protocolVersion() { return this.interior.protocolVersion }
  set protocolVersion(v: string | undefined) { this.interior.protocolVersion = v }
  setProtocolVersion(v: string) { if (this.interior.setProtocolVersion) this.interior.setProtocolVersion(v); else this.interior.protocolVersion = v }

  async start(): Promise<void> {
    this.interior.onmessage = (m) => this.recibir(m as unknown as Mensaje)
    this.interior.onerror = (e) => this.onerror?.(e)
    this.interior.onclose = () => { for (const f of this.propias.values()) f({ error: { code: -32000, message: 'El servidor se cerró.' } }); this.propias.clear(); this.onclose?.() }
    await this.interior.start()
    if (this.o.sinSondeo) { this.sondeo = { era: 'antigua', motivo: 'la última vez era viejo' }; return }
    const r = await this.pedir('server/discover', { _meta: this.o.meta }, this.o.plazoSondeoMs ?? PLAZO_SONDEO)
    if (r && 'error' in r && r.error?.code === -32000 && r.error.message === 'El servidor se cerró.') throw new Error('El servidor se cerró antes de contestar.')
    this.sondeo = leerSondeo(r)
    this.supportsProtocolVersionDiscovery = this.sondeo.era === 'moderna'
  }

  async send(m: JSONRPCMessage, opciones?: MCPTransportSendOptions): Promise<void> {
    // la librería pregunta otra vez lo que ya se sabe: se le contesta sin volver a molestar al servidor
    if (esPeticion(m) && m.method === 'server/discover' && this.sondeo?.era === 'moderna') {
      const result = this.sondeo.descubrimiento
      setTimeout(() => this.onmessage?.({ jsonrpc: '2.0', id: m.id, result } as JSONRPCMessage), 0)
      return
    }
    if (esPeticion(m) && m.method === 'tools/call' && esModerna(m)) this.llamadas.set(m.id, { senal: opciones?.signal, meta: (m.params?._meta as Record<string, unknown>) })
    return opciones ? this.interior.send(m, opciones) : this.interior.send(m)
  }

  close(o?: { signal?: AbortSignal }) { return this.interior.close(o) }

  private recibir(m: Mensaje) {
    if (m.id !== undefined && m.method === undefined) {
      const propia = this.propias.get(m.id)
      if (propia) { this.propias.delete(m.id); propia(m); return }
      const llamada = this.llamadas.get(m.id)
      if (llamada) {
        this.llamadas.delete(m.id)
        if (esTarea(m.result)) { void this.seguir(m.id, m.result, llamada); return }
      }
    }
    this.onmessage?.(m as unknown as JSONRPCMessage)
  }

  private async seguir(id: string | number, creada: Tarea, ll: { senal?: AbortSignal; meta?: Record<string, unknown> }) {
    const fin = await esperarTarea(creada, {
      enviar: async (p, senal) => (await this.pedir(p.method, p.params, undefined, senal)) ?? { error: { code: -32001, message: 'sin respuesta' } },
      meta: ll.meta, senal: ll.senal, plazoMs: this.o.plazoTareaMs,
    })
    this.o.observador?.tarea?.(fin.tipo)
    // si la paraste tú, la librería ya dio la llamada por cancelada: no hay a quién contestar
    if (fin.tipo !== 'parada') this.onmessage?.(respuestaDe(id, fin))
  }

  /** Una petición propia de Esme por el mismo cable (null si no contestó a tiempo). */
  private pedir(method: string, params: Record<string, unknown>, plazoMs?: number, senal?: AbortSignal): Promise<RespuestaRpc | null> {
    const id = `esme-${++this.n}`
    return new Promise((ok, no) => {
      const reloj = plazoMs ? setTimeout(() => { this.propias.delete(id); ok(null) }, plazoMs) : undefined
      const alParar = () => { clearTimeout(reloj); this.propias.delete(id); no(senal?.reason ?? new Error('parada')) }
      senal?.addEventListener('abort', alParar, { once: true })
      this.propias.set(id, (r) => { clearTimeout(reloj); senal?.removeEventListener('abort', alParar); ok(r) })
      this.interior.send({ jsonrpc: '2.0', id, method, params } as JSONRPCMessage).catch((e) => { clearTimeout(reloj); this.propias.delete(id); no(e) })
    })
  }
}

// ── HTTP ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Los mensajes de una respuesta HTTP de MCP: JSON (uno o varios) o un flujo SSE ya acabado. */
export function mensajesDe(texto: string, tipo: string): Mensaje[] {
  const leer = (s: string): Mensaje[] => { try { const j = JSON.parse(s); return (Array.isArray(j) ? j : [j]).filter((x) => x && typeof x === 'object') } catch { return [] } }
  if (!tipo.includes('text/event-stream')) return leer(texto)
  return texto.split(/\r?\n\r?\n/).flatMap((evento) => {
    const datos = evento.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, ''))
    return datos.length ? leer(datos.join('\n')) : []
  })
}
const json = (m: unknown, estado = 200) => new Response(JSON.stringify(m), { status: estado, headers: { 'content-type': 'application/json' } })

/** Pregunta a un servidor HTTP qué versión habla, con calma (la librería solo espera 1 s). Lanza si no se llega. */
export async function sondearHttp(url: string, cabeceras: Record<string, string>, o: { meta: Record<string, unknown>; plazoMs?: number; fetch?: typeof fetch }): Promise<Sondeo> {
  const f = o.fetch ?? fetch
  const r = await f(url, {
    method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(o.plazoMs ?? PLAZO_SONDEO),
    headers: { ...cabeceras, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': MODERNA, 'mcp-method': 'server/discover' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'esme-sondeo', method: 'server/discover', params: { _meta: o.meta } }),
  })
  // sin sesión iniciada no se sabe nada: que la librería pida la sesión y sondee ella
  if (r.status === 401 || r.status === 403) return { era: 'sin-decidir', motivo: `HTTP ${r.status}` }
  const texto = await r.text().catch(() => '')
  const m = mensajesDe(texto, r.headers.get('content-type') ?? '').find((x) => x.id === 'esme-sondeo' || ('error' in x && x.id == null))
  if (m && ('result' in m || 'error' in m)) return leerSondeo(m)
  if (r.ok) return { era: 'antigua', motivo: 'contestó sin JSON-RPC' }
  // un 400/404/405 sin error moderno es de servidor viejo (Streamable HTTP, «Backward Compatibility»)
  if ([400, 404, 405].includes(r.status)) return { era: 'antigua', motivo: `HTTP ${r.status}` }
  return { era: 'sin-decidir', motivo: `HTTP ${r.status}` }
}

/** El `fetch` que se le da al transporte HTTP de la librería: contesta `server/discover` con lo ya sondeado y
 * sigue las tareas de `tools/call` hasta su final. Todo lo demás pasa tal cual. */
export function fetchIntermediario(base: typeof fetch, o: { descubrimiento?: () => Record<string, unknown> | undefined; plazoTareaMs?: number; observador?: Observador }): typeof fetch {
  let n = 0
  return async (entrada, init) => {
    let m: unknown
    try { m = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined } catch { m = undefined }
    if (!esPeticion(m)) return base(entrada, init)
    const d = m.method === 'server/discover' ? o.descubrimiento?.() : undefined
    if (d) return json({ jsonrpc: '2.0', id: m.id, result: d })
    const r = await base(entrada, init)
    if (m.method !== 'tools/call' || !esModerna(m) || r.status !== 200) return r
    const tipo = r.headers.get('content-type') ?? '', texto = await r.text()
    const propia = mensajesDe(texto, tipo).find((x) => x.id === m.id)
    if (!propia || !esTarea(propia.result)) return new Response(texto, { status: r.status, headers: r.headers })
    const meta = m.params?._meta as Record<string, unknown> | undefined
    const enviar = async (p: { method: string; params: Record<string, unknown> }, senal?: AbortSignal): Promise<RespuestaRpc> => {
      const id = `esme-tarea-${++n}`
      const cab = new Headers(init?.headers)
      cab.set('mcp-method', p.method); cab.set('mcp-name', String(p.params.taskId))   // SEP-2663: Mcp-Name = taskId
      const rr = await base(entrada, { ...init, headers: cab, body: JSON.stringify({ jsonrpc: '2.0', id, method: p.method, params: p.params }), signal: senal })
      const x = mensajesDe(await rr.text(), rr.headers.get('content-type') ?? '').find((y) => y.id === id || ('error' in y && y.id == null))
      if (!x) throw new Error(`HTTP ${rr.status} sin respuesta`)
      return x
    }
    const fin = await esperarTarea(propia.result, { enviar, meta, senal: init?.signal ?? undefined, plazoMs: o.plazoTareaMs })
    o.observador?.tarea?.(fin.tipo)
    if (fin.tipo === 'parada') throw init?.signal?.reason ?? new DOMException('Parada', 'AbortError')
    return json(respuestaDe(m.id, fin))
  }
}

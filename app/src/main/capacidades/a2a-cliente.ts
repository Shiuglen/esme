// Cliente A2A (Agent2Agent, v1.0): otro agente como capacidad. Sigue la especificación clonada en
// a2aproject/a2a/docs/specification.md: la AgentCard en `/.well-known/agent-card.json` (§8.2), la primera interfaz de
// `supportedInterfaces` que sabemos hablar (§8.3.2: JSONRPC o HTTP+JSON), la cabecera `A2A-Version: 1.0` en cada
// petición (§3.6.1), `SendMessage` / `GetTask` / `CancelTask` (§5.3), campos en camelCase y enums en SCREAMING_SNAKE (§5.5).
//
// Cómo se usa una habilidad: se manda el mensaje con `returnImmediately` (§3.2.2) y se sigue la tarea con `GetTask`
// hasta un estado final o de pausa; si pasa el plazo, se cancela (`CancelTask`) y se dice. Lo que devuelve son los
// artefactos en texto. El token, si hay, solo va a la interfaz elegida al añadirlo, y una redirección no se sigue.
import type { Capacidad, ClaseFallo, Resultado } from './tipos'

export const VERSION_A2A = '1.0'
export const PLAZO_A2A_MS = 5 * 60_000
const TOPE_TEXTO = 20_000
const FINALES = new Set(['TASK_STATE_COMPLETED', 'TASK_STATE_FAILED', 'TASK_STATE_CANCELED', 'TASK_STATE_REJECTED'])
const PAUSAS = new Set(['TASK_STATE_INPUT_REQUIRED', 'TASK_STATE_AUTH_REQUIRED'])

type Obj = Record<string, unknown>
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

export type Habilidad = { id: string; nombre: string; descripcion: string; etiquetas: string[]; ejemplos: string[] }
export type Interfaz = { url: string; enlace: 'JSONRPC' | 'HTTP+JSON'; tenant?: string; version: string }
export type Tarjeta = { nombre: string; descripcion: string; version?: string; interfaz: Interfaz; habilidades: Habilidad[]; urlTarjeta: string }
export type Parte = { text?: string; data?: unknown; url?: string; raw?: string; filename?: string; mediaType?: string }
export type Tarea = { id: string; contextId?: string; status: { state: string; message?: { parts?: Parte[] } }; artifacts?: Array<{ artifactId?: string; name?: string; parts?: Parte[] }> }

export type DepsA2A = {
  fetch: typeof fetch
  token?: () => Promise<string | null>
  esperar?: (ms: number) => Promise<void>
  ahora?: () => number
  nuevoId?: () => string
}

/** La dirección de la tarjeta: la que das si ya apunta a un JSON, o la conocida del dominio. */
export function urlDeTarjeta(entrada: string): URL | null {
  let u: URL
  try { u = new URL(entrada.trim()) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (u.username || u.password) return null
  if (u.pathname.endsWith('.json')) return u
  return new URL('/.well-known/agent-card.json', u.origin)
}

/** Valida la tarjeta y elige la interfaz: la primera que hablamos, en el orden que prefiere el agente (§8.3.2). */
export function leerTarjeta(x: unknown, urlTarjeta: string): { ok: true; tarjeta: Tarjeta } | { ok: false; error: string } {
  if (!esObj(x) || typeof x.name !== 'string' || !x.name.trim()) return { ok: false, error: 'No es una AgentCard de A2A (falta «name»).' }
  const interfaces = Array.isArray(x.supportedInterfaces) ? x.supportedInterfaces.filter(esObj) : []
  if (!interfaces.length) return { ok: false, error: 'La tarjeta no declara «supportedInterfaces» (A2A 1.0).' }
  let interfaz: Interfaz | null = null
  for (const i of interfaces) {
    const enlace = typeof i.protocolBinding === 'string' ? i.protocolBinding.toUpperCase() : ''
    if ((enlace !== 'JSONRPC' && enlace !== 'HTTP+JSON') || typeof i.url !== 'string') continue
    let u: URL
    try { u = new URL(i.url, urlTarjeta) } catch { continue }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue
    interfaz = { url: u.toString().replace(/\/+$/, ''), enlace, version: typeof i.protocolVersion === 'string' ? i.protocolVersion : '', ...(typeof i.tenant === 'string' && i.tenant ? { tenant: i.tenant } : {}) }
    break
  }
  if (!interfaz) return { ok: false, error: 'El agente no ofrece JSONRPC ni HTTP+JSON (gRPC aún no).' }
  const habilidades: Habilidad[] = (Array.isArray(x.skills) ? x.skills.filter(esObj) : []).flatMap((s) =>
    typeof s.id === 'string' && s.id ? [{ id: s.id, nombre: typeof s.name === 'string' ? s.name : s.id, descripcion: typeof s.description === 'string' ? s.description : '',
      etiquetas: Array.isArray(s.tags) ? s.tags.filter((t): t is string => typeof t === 'string') : [],
      ejemplos: Array.isArray(s.examples) ? s.examples.filter((t): t is string => typeof t === 'string').slice(0, 3) : [] }] : [])
  return { ok: true, tarjeta: { nombre: x.name.trim(), descripcion: typeof x.description === 'string' ? x.description : '', ...(typeof x.version === 'string' ? { version: x.version } : {}), interfaz, habilidades, urlTarjeta } }
}

/** Las partes en texto: lo que la IA puede leer. Un fichero se nombra, no se vuelca. */
export function textoDePartes(partes: Parte[] | undefined): string {
  return (partes ?? []).map((p) => {
    if (typeof p.text === 'string') return p.text
    if (p.data !== undefined) return JSON.stringify(p.data)
    if (typeof p.url === 'string') return `[fichero${p.filename ? ` ${p.filename}` : ''}${p.mediaType ? ` (${p.mediaType})` : ''}: ${p.url}]`
    if (typeof p.raw === 'string') return `[fichero${p.filename ? ` ${p.filename}` : ''}${p.mediaType ? ` (${p.mediaType})` : ''}, ${Math.floor(p.raw.length * 3 / 4)} bytes]`
    return ''
  }).filter(Boolean).join('\n')
}

const recortar = (s: string) => (s.length > TOPE_TEXTO ? `${s.slice(0, TOPE_TEXTO)}\n… (recortado)` : s)
const claseDeCodigo = (c: number): ClaseFallo => (c === -32602 || c === -32600 || c === -32005 ? 'entrada' : c === -32603 || c === -32006 ? 'servidor' : c === -32700 ? 'servidor' : 'rechazo')
class ErrorA2A extends Error { constructor(public clase: ClaseFallo, m: string) { super(m) } }

/** Habla con un agente por su interfaz: las tres operaciones que hacen falta, en cualquiera de los dos enlaces. */
export class ClienteA2A {
  private sec = 0
  constructor(private readonly interfaz: Interfaz, private readonly d: DepsA2A) {}

  private async pedir(operacion: 'SendMessage' | 'GetTask' | 'CancelTask', params: Obj, senal?: AbortSignal): Promise<Obj> {
    const i = this.interfaz, rest = i.enlace === 'HTTP+JSON'
    const cabeceras: Record<string, string> = { 'A2A-Version': VERSION_A2A, accept: 'application/json', 'content-type': rest ? 'application/a2a+json' : 'application/json' }
    const token = this.d.token ? await this.d.token() : null
    if (token) cabeceras.authorization = `Bearer ${token}`
    const conTenant = i.tenant ? { tenant: i.tenant, ...params } : params
    let url: string, metodo = 'POST', cuerpo: string | undefined
    if (!rest) { url = i.url; cuerpo = JSON.stringify({ jsonrpc: '2.0', id: ++this.sec, method: operacion, params: conTenant }) }
    else if (operacion === 'SendMessage') { url = `${i.url}/message:send`; cuerpo = JSON.stringify(conTenant) }
    else if (operacion === 'GetTask') { url = `${i.url}/tasks/${encodeURIComponent(String(params.id))}`; metodo = 'GET' }
    else { url = `${i.url}/tasks/${encodeURIComponent(String(params.id))}:cancel`; cuerpo = JSON.stringify(conTenant) }
    let res: Response
    try { res = await this.d.fetch(url, { method: metodo, headers: cabeceras, body: cuerpo, redirect: 'manual', signal: senal }) } catch (e) {
      if (senal?.aborted) throw new ErrorA2A('tiempo', 'Cortado.')
      throw new ErrorA2A('red', `No se pudo llegar al agente: ${(e as Error).message}`)
    }
    if (res.status >= 300 && res.status < 400) throw new ErrorA2A('jaula', 'El agente redirige a otra dirección: no se sigue.')
    let json: unknown
    try { json = await res.json() } catch { throw new ErrorA2A(res.ok ? 'servidor' : res.status === 401 || res.status === 403 ? 'credencial' : 'servidor', `El agente contestó ${res.status} sin JSON.`) }
    if (!rest) {
      if (!esObj(json)) throw new ErrorA2A('servidor', 'Respuesta JSON-RPC no válida.')
      if (esObj(json.error)) throw new ErrorA2A(res.status === 401 || res.status === 403 ? 'credencial' : claseDeCodigo(Number(json.error.code)), `El agente dice: ${String(json.error.message ?? 'error')}`)
      if (!esObj(json.result)) throw new ErrorA2A('servidor', 'Respuesta JSON-RPC sin «result».')
      return json.result
    }
    if (!res.ok) {
      const msg = esObj(json) && esObj(json.error) ? String(json.error.message ?? '') : ''
      throw new ErrorA2A(res.status === 401 || res.status === 403 ? 'credencial' : res.status >= 500 ? 'servidor' : res.status === 400 ? 'entrada' : 'rechazo', `El agente contestó ${res.status}${msg ? `: ${msg}` : ''}`)
    }
    if (!esObj(json)) throw new ErrorA2A('servidor', 'Respuesta no válida.')
    return json
  }

  /** Manda un mensaje y sigue la tarea hasta acabar, pausarse o pasar el plazo (y entonces la cancela). */
  async preguntar(texto: string, o: { contextId?: string; taskId?: string; plazoMs?: number; senal?: AbortSignal } = {}): Promise<Resultado> {
    const ahora = this.d.ahora ?? Date.now, esperar = this.d.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)))
    const limite = ahora() + (o.plazoMs ?? PLAZO_A2A_MS)
    const message = { messageId: this.d.nuevoId?.() ?? crypto.randomUUID(), role: 'ROLE_USER', parts: [{ text: texto }],
      ...(o.contextId ? { contextId: o.contextId } : {}), ...(o.taskId ? { taskId: o.taskId } : {}) }
    let tarea: Tarea | null = null
    try {
      const r = await this.pedir('SendMessage', { message, configuration: { returnImmediately: true, acceptedOutputModes: ['text/plain', 'application/json'] } }, o.senal)
      if (esObj(r.message)) return { ok: true, texto: recortar(textoDePartes((r.message as { parts?: Parte[] }).parts) || '(sin texto)'), datos: { contextId: r.message.contextId } }
      if (!esObj(r.task)) throw new ErrorA2A('servidor', 'El agente no devolvió ni tarea ni mensaje.')
      tarea = r.task as unknown as Tarea
      for (let espera = 500; !FINALES.has(tarea.status?.state) && !PAUSAS.has(tarea.status?.state); espera = Math.min(espera * 2, 5000)) {
        if (o.senal?.aborted) throw new ErrorA2A('tiempo', 'Cortado.')
        if (ahora() >= limite) throw new ErrorA2A('tiempo', 'El agente no acabó a tiempo.')
        await esperar(Math.min(espera, Math.max(0, limite - ahora())))
        const t = await this.pedir('GetTask', { id: tarea.id }, o.senal)
        if (typeof t.id === 'string' && esObj(t.status)) tarea = t as unknown as Tarea
      }
    } catch (e) {
      const err = e instanceof ErrorA2A ? e : new ErrorA2A('otro', (e as Error).message)
      // lo que se queda a medias en el otro lado se cancela: no dejamos trabajo (ni gasto) huérfano
      if (err.clase === 'tiempo' && tarea && !FINALES.has(tarea.status?.state)) { try { await this.pedir('CancelTask', { id: tarea.id }) } catch { /* que lo intente él */ } }
      return { ok: false, fallo: err.clase, texto: err.message }
    }
    const estado = tarea.status.state
    const artefactos = (tarea.artifacts ?? []).map((a) => `${a.name ? `## ${a.name}\n` : ''}${textoDePartes(a.parts)}`).filter(Boolean).join('\n\n')
    const nota = textoDePartes(tarea.status.message?.parts)
    const datos = { estado, taskId: tarea.id, contextId: tarea.contextId, artefactos: (tarea.artifacts ?? []).length }
    if (estado === 'TASK_STATE_COMPLETED') return { ok: true, texto: recortar(artefactos || nota || '(acabó sin artefactos)'), datos }
    if (estado === 'TASK_STATE_INPUT_REQUIRED') return { ok: true, texto: recortar(`El agente necesita más para seguir: ${nota || '(sin detalle)'}\nPara contestarle, usa la misma capacidad con «tarea»: ${tarea.id}.`), datos }
    if (estado === 'TASK_STATE_AUTH_REQUIRED') return { ok: false, fallo: 'credencial', texto: recortar(`El agente pide autorización: ${nota || '(sin detalle)'}`), datos }
    return { ok: false, fallo: estado === 'TASK_STATE_FAILED' ? 'servidor' : estado === 'TASK_STATE_REJECTED' ? 'rechazo' : 'otro',
      texto: recortar(`La tarea acabó en ${estado}${nota ? `: ${nota}` : ''}${artefactos ? `\n${artefactos}` : ''}`), datos }
  }
}

/** Trae y lee la tarjeta. La tarjeta es pública (§8.2): no se manda el token para leerla. */
export async function descubrir(direccion: string, f: typeof fetch): Promise<{ ok: true; tarjeta: Tarjeta } | { ok: false; error: string }> {
  const u = urlDeTarjeta(direccion)
  if (!u) return { ok: false, error: 'La dirección del agente tiene que ser http o https, sin usuario ni contraseña.' }
  let res: Response
  try { res = await f(u, { headers: { accept: 'application/json', 'A2A-Version': VERSION_A2A }, redirect: 'manual' }) } catch (e) {
    return { ok: false, error: `No se pudo llegar a ${u.origin}: ${(e as Error).message}` }
  }
  if (!res.ok) return { ok: false, error: `${u} contestó ${res.status}.` }
  try { return leerTarjeta(await res.json(), u.toString()) } catch { return { ok: false, error: 'La tarjeta no es JSON.' } }
}

export const ESQUEMA_A2A = {
  type: 'object', additionalProperties: false, required: ['mensaje'],
  properties: {
    mensaje: { type: 'string', description: 'Lo que le pides al agente, en lenguaje natural.' },
    tarea: { type: 'string', description: 'Para contestar a un agente que pidió más: el id de su tarea.' },
    contexto: { type: 'string', description: 'Para seguir una conversación anterior con el agente: su contextId.' },
  },
}

/** Una capacidad por habilidad de la tarjeta (o una para todo el agente si no declara ninguna). Todas son 'execute':
 *  mandan lo que escribas a otro agente. */
export function capacidadesDeAgente(fuente: string, t: Tarjeta, d: DepsA2A & { plazoMs?: number }): Capacidad[] {
  const cliente = new ClienteA2A(t.interfaz, d)
  const sanear = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'agente'
  const habilidades = t.habilidades.length ? t.habilidades : [{ id: 'agente', nombre: t.nombre, descripcion: t.descripcion, etiquetas: [], ejemplos: [] }]
  return habilidades.map((h) => ({
    id: `a2a:${fuente}:${sanear(h.id)}`, origen: 'a2a' as const, fuente, nombre: sanear(h.id), clase: 'execute' as const, etiquetas: h.etiquetas,
    descripcion: `${t.nombre} · ${h.nombre}: ${h.descripcion}${h.ejemplos.length ? ` Ejemplos: ${h.ejemplos.join(' | ')}` : ''}`.slice(0, 500),
    esquema: ESQUEMA_A2A,
    ejecutar: async (entrada, ctx) => {
      const mensaje = typeof entrada?.mensaje === 'string' ? entrada.mensaje.trim() : ''
      if (!mensaje) return { ok: false, fallo: 'entrada', texto: 'Falta «mensaje».' }
      return cliente.preguntar(mensaje, { plazoMs: d.plazoMs, senal: ctx.senal,
        ...(typeof entrada.tarea === 'string' ? { taskId: entrada.tarea } : {}), ...(typeof entrada.contexto === 'string' ? { contextId: entrada.contexto } : {}) })
    },
  }))
}

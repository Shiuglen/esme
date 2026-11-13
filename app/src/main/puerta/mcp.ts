// La puerta por MCP: Claude Code, Codex, Cursor, Gemini o VS Code le piden a Esme «hazlo comprobado» como una herramienta
// más, y reciben el resultado con su recibo.
//
// Habla dos épocas a la vez en el mismo sitio (lo que la especificación 2026-07-28 llama «dual-era»):
// - **2026-07-28 (moderna)**: sin sesiones ni `initialize`; cada petición trae en `_meta` su versión y lo que sabe hacer el
//   cliente, y las cabeceras `MCP-Protocol-Version`, `Mcp-Method` y `Mcp-Name` tienen que casar con el cuerpo. Con la
//   extensión de tareas (`io.modelcontextprotocol/tasks`), `hazlo_comprobado` devuelve el asa de la tarea al momento y el
//   cliente pregunta con `tasks/get`; sin ella, espera lo que se le pida y devuelve el id y cómo va.
// - **2025-11-25, 2025-06-18 y 2025-03-26 (con `initialize`)**: las que hablan hoy Claude Code y Codex. Sin sesión: cada
//   petición vale por sí misma (la especificación vieja deja que el servidor no asigne `Mcp-Session-Id`).
//
// Puro: recibe el cuerpo ya leído, las cabeceras y quién llama (el servidor ya miró su token), y devuelve el estado HTTP y
// el cuerpo. Las formas JSON salen de docs/specification/2026-07-28 y de la SEP-2663 (la extensión de tareas).
import type { AccionFuera, Nucleo, Quien, Res, TareaFuera } from './nucleo'
import { NIVELES } from '../esfuerzo/niveles'

export const VERSION_MODERNA = '2026-07-28'
export const VERSIONES_VIEJAS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
export const EXT_TAREAS = 'io.modelcontextprotocol/tasks'
const M = 'io.modelcontextprotocol/'
export const NOMBRE_SERVIDOR = 'esme-puerta'
// cuánto espera hazlo_comprobado sin la extensión de tareas si no se dice: menos que el minuto que aguantan muchos clientes
export const ESPERA_DE_SERIE_S = 50
export const ESPERA_MAX_S = 600
const SONDEO_MS = 5_000

type Json = Record<string, unknown>
export type RespuestaMcp = { estado: number; cuerpo?: Json }
export type PeticionMcp = { cuerpo: unknown; cabeceras: Record<string, string | string[] | undefined>; quien: Quien; nucleo: Nucleo; version: string }

const INSTRUCCIONES = 'Esme hace tareas de código en una copia aislada de una carpeta y devuelve el resultado con su recibo: si se ' +
  'corrió una comprobación (pruebas, tipos, compilación) y si pasó, lo que cambió y lo que costó. Pide con hazlo_comprobado y ' +
  'mira con ver_tarea. Los cambios no tocan la carpeta hasta que se aplican, y eso lo decide la persona.'

const ID = { type: 'string', description: 'El id de la tarea (lo devuelve hazlo_comprobado).' }
const ESPERAR = { type: 'integer', minimum: 0, maximum: ESPERA_MAX_S, description: 'Segundos que esperar a que acabe antes de contestar.' }
/** Las herramientas, siempre en el mismo orden (la caché del cliente y la del proveedor lo agradecen). */
export const HERRAMIENTAS = [
  { name: 'hazlo_comprobado', title: 'Hazlo comprobado',
    description: 'Pide a Esme una tarea de código. Trabaja en una copia aislada (de la carpeta dada o de una nueva) con la IA que tenga sitio, y al acabar da un recibo: verificado, falla, sin-pruebas o texto, según lo que de verdad corrió.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['tarea'], properties: {
      tarea: { type: 'string', description: 'Qué hay que hacer, en una o varias frases.' },
      carpeta: { type: 'string', description: 'Ruta completa de la carpeta (tiene que estar entre las que la persona permite). Sin ella, una carpeta nueva y vacía.' },
      esfuerzo: { type: 'string', enum: [...NIVELES], description: 'Cuánto razonar y comprobar. Se recorta al tope de la persona.' },
      esperar_segundos: { ...ESPERAR, description: `Sin tareas MCP: segundos que esperar a que acabe (por defecto ${ESPERA_DE_SERIE_S}).` },
    } } },
  { name: 'ver_tarea', title: 'Ver una tarea', description: 'Cómo va una tarea: estado, recibo, ficheros cambiados, diff (recortado), coste, tiempo y qué se puede hacer ahora.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: ID, esperar_segundos: ESPERAR } },
    annotations: { readOnlyHint: true } },
  { name: 'aplicar_tarea', title: 'Aplicar sus cambios', description: 'Lleva los cambios de la copia a la carpeta, si la persona lo permite (puede decir nunca o preguntárselo).',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: ID } }, annotations: { destructiveHint: true } },
  { name: 'deshacer_tarea', title: 'Deshacer lo aplicado', description: 'Quita de la carpeta lo que se aplicó de esa tarea.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: ID } } },
  { name: 'parar_tarea', title: 'Parar una tarea', description: 'Para una tarea que trabaja.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: ID } } },
  { name: 'tareas_recientes', title: 'Tus tareas recientes', description: 'Las últimas tareas que pediste tú, con su estado y su recibo.',
    inputSchema: { type: 'object', additionalProperties: false }, annotations: { readOnlyHint: true } },
] as const

// --- el texto legible -------------------------------------------------------------------------------------------------
const QUE_HACER: Record<AccionFuera, string> = { ver: 'ver_tarea', esperar: 'ver_tarea con esperar_segundos', parar: 'parar_tarea', aplicar: 'aplicar_tarea', deshacer: 'deshacer_tarea' }
const segundos = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`)
/** Lo que lee la IA que llama: corto y en orden (estado, recibo, cambios, coste, siguiente paso). El detalle va estructurado. */
export function textoTarea(t: TareaFuera): string {
  const l = [`Tarea ${t.id} · ${t.titulo}`, `Estado: ${t.estado}. ${t.frase}`, `Recibo: ${t.recibo.estado}. ${t.recibo.frase}`]
  if (t.cambios) l.push(`Cambios: ${t.cambios.ficheros} ficheros (+${t.cambios.mas} −${t.cambios.menos})${t.cambios.lista.length ? `: ${t.cambios.lista.slice(0, 10).map((f) => f.ruta).join(', ')}${t.cambios.ficheros > 10 ? '…' : ''}` : ''}.`)
  if (t.aplicacion) l.push(`Aplicar: ${t.aplicacion.estado}. ${t.aplicacion.frase}`)
  l.push(`Con ${t.ia}${t.modelo ? ` (${t.modelo})` : ''} · ${segundos(t.tiempoMs)}${t.coste ? ` · ${t.coste.cantidad.toFixed(4)} ${t.coste.moneda}` : ''} · ${t.fichas.entrada + t.fichas.salida} fichas.`)
  if (t.respuesta) l.push(`Dijo: ${t.respuesta}`)
  const siguiente = t.puedes.filter((a) => a !== 'ver').map((a) => QUE_HACER[a])
  if (siguiente.length) l.push(`Ahora puedes: ${siguiente.join(', ')}.`)
  if (t.diff?.texto) l.push('', `Diff${t.diff.truncado ? ' (recortado)' : ''}:`, t.diff.texto)
  return l.join('\n')
}

// --- ayudas de JSON-RPC -----------------------------------------------------------------------------------------------
const objeto = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)
const cabecera = (c: PeticionMcp['cabeceras'], n: string): string | undefined => { const v = c[n.toLowerCase()]; return Array.isArray(v) ? v[0] : v }
const error = (estado: number, id: unknown, code: number, message: string, data?: unknown): RespuestaMcp =>
  ({ estado, cuerpo: { jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } } })
/** El valor de `Mcp-Name`, que puede venir en Base64 con su centinela (=?base64?…?=). */
export function decodificarNombre(v: string): string | null {
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v)
  if (!m) return v
  try { return Buffer.from(m[1], 'base64').toString('utf8') } catch { return null }
}

/** Una petición o notificación MCP. El servidor HTTP ya validó Host, Origin, el token y el tamaño. */
export async function manejarMcp(p: PeticionMcp): Promise<RespuestaMcp> {
  const c = p.cuerpo
  if (Array.isArray(c)) return error(400, null, -32600, 'Un mensaje JSON-RPC por petición: no se aceptan lotes.')
  if (!objeto(c) || c.jsonrpc !== '2.0' || typeof c.method !== 'string') return error(400, objeto(c) ? c.id : null, -32600, 'Petición JSON-RPC no válida.')
  const esNotificacion = !('id' in c)
  if (esNotificacion) return { estado: 202 }   // notifications/initialized y compañía: aceptadas, sin cuerpo
  const id = c.id
  if (typeof id !== 'string' && typeof id !== 'number') return error(400, null, -32600, 'El id tiene que ser texto o número.')
  const params = objeto(c.params) ? c.params : {}
  const meta = objeto(params._meta) ? params._meta : {}
  const versionCabecera = cabecera(p.cabeceras, 'mcp-protocol-version')

  // --- la época vieja: initialize, o sin la versión en _meta
  if (c.method === 'initialize' || meta[`${M}protocolVersion`] === undefined) {
    if (versionCabecera === VERSION_MODERNA) return error(400, id, -32602, `Falta _meta["${M}protocolVersion"] (obligatorio en ${VERSION_MODERNA}).`)
    if (versionCabecera && !(VERSIONES_VIEJAS as readonly string[]).includes(versionCabecera))
      return error(400, id, -32022, 'Unsupported protocol version', { supported: [VERSION_MODERNA, ...VERSIONES_VIEJAS], requested: versionCabecera })
    return vieja(p, id, c.method, params)
  }

  // --- la moderna (2026-07-28)
  const pedida = meta[`${M}protocolVersion`]
  if (versionCabecera === undefined) return error(400, id, -32020, 'Header mismatch: falta la cabecera MCP-Protocol-Version.')
  if (versionCabecera !== pedida) return error(400, id, -32020, `Header mismatch: MCP-Protocol-Version «${versionCabecera}» no casa con _meta «${String(pedida)}».`)
  if (pedida !== VERSION_MODERNA) return error(400, id, -32022, 'Unsupported protocol version', { supported: [VERSION_MODERNA, ...VERSIONES_VIEJAS], requested: pedida })
  const metodo = cabecera(p.cabeceras, 'mcp-method')
  if (metodo !== c.method) return error(400, id, -32020, `Header mismatch: Mcp-Method «${metodo ?? ''}» no casa con el método «${c.method}».`)
  const nombreCuerpo = c.method === 'tools/call' ? params.name : c.method.startsWith('tasks/') ? params.taskId : undefined
  if (nombreCuerpo !== undefined) {
    const enCabecera = cabecera(p.cabeceras, 'mcp-name')
    if (enCabecera === undefined) return error(400, id, -32020, 'Header mismatch: falta la cabecera Mcp-Name.')
    if (decodificarNombre(enCabecera) !== nombreCuerpo) return error(400, id, -32020, `Header mismatch: Mcp-Name «${enCabecera}» no casa con «${String(nombreCuerpo)}».`)
  }
  const capacidades = meta[`${M}clientCapabilities`]
  if (!objeto(capacidades)) return error(400, id, -32602, `Falta _meta["${M}clientCapabilities"].`)
  const conTareas = objeto(capacidades.extensions) && objeto(capacidades.extensions[EXT_TAREAS])
  const servidor = { [`${M}serverInfo`]: { name: NOMBRE_SERVIDOR, title: 'Esme', version: p.version } }
  const ok = (result: Json): RespuestaMcp => ({ estado: 200, cuerpo: { jsonrpc: '2.0', id, result: { resultType: 'complete', ...result, _meta: servidor } } })

  switch (c.method) {
    case 'server/discover':
      return ok({ supportedVersions: [VERSION_MODERNA, ...VERSIONES_VIEJAS], capabilities: { tools: { listChanged: false }, extensions: { [EXT_TAREAS]: {} } },
        instructions: INSTRUCCIONES, ttlMs: 3_600_000, cacheScope: 'private' })
    case 'tools/list':
      // privada: la lista no cambia por persona, pero va detrás de su token y no hay intermediarios que deban guardarla
      return ok({ tools: HERRAMIENTAS, ttlMs: 3_600_000, cacheScope: 'private' })
    case 'tools/call': {
      const r = await llamar(p, params, conTareas)
      if ('error' in r) return error(200, id, r.error.code, r.error.message)
      return ok(r.result)
    }
    case 'tasks/get': case 'tasks/cancel': case 'tasks/update': {
      if (!conTareas) return error(400, id, -32021, 'Missing required client capability', { requiredCapabilities: { extensions: { [EXT_TAREAS]: {} } } })
      if (typeof params.taskId !== 'string') return error(200, id, -32602, 'Falta taskId.')
      if (c.method === 'tasks/cancel') {
        const r = await p.nucleo.parar(params.taskId, p.quien)
        return r.ok ? ok({}) : error(200, id, -32602, `Failed to cancel task: ${r.error}`)
      }
      if (c.method === 'tasks/update') {   // Esme no pide nada a la IA de fuera: lo que espera, lo da la persona en Esme
        const r = await p.nucleo.ver(params.taskId, p.quien, { diff: false })
        return r.ok ? ok({}) : error(200, id, -32602, `Failed to update task: ${r.error}`)
      }
      const r = await p.nucleo.ver(params.taskId, p.quien)
      if (!r.ok) return error(200, id, -32602, `Failed to retrieve task: ${r.error}`)
      return ok(tareaMcp(r.tarea))
    }
    default:
      return error(404, id, -32601, `Method not found: ${c.method}`)
  }
}

/** Una tarea de Esme como Task de la extensión de tareas (SEP-2663). Que falle su trabajo no es un error JSON-RPC: es un
 *  resultado `completed` con `isError`, como manda la extensión. Parada, `cancelled`. */
export function tareaMcp(t: TareaFuera, ahora = Date.now()): Json {
  const base = { taskId: t.id, statusMessage: t.frase, createdAt: new Date(ahora - t.tiempoMs).toISOString(), lastUpdatedAt: new Date(ahora).toISOString(), ttlMs: null, pollIntervalMs: SONDEO_MS }
  if (!t.final) return { ...base, status: 'working' }
  if (t.estado === 'parada') return { ...base, status: 'cancelled' }
  return { ...base, status: 'completed', result: resultadoTarea(t) }
}
const resultadoTarea = (t: TareaFuera): Json =>
  ({ content: [{ type: 'text', text: textoTarea(t) }, { type: 'text', text: JSON.stringify(t) }], structuredContent: t, isError: t.estado === 'fallo' })
const fallo = (r: { error: string }): Json => ({ content: [{ type: 'text', text: r.error }], isError: true })

async function llamar(p: PeticionMcp, params: Json, conTareas: boolean): Promise<{ result: Json } | { error: { code: number; message: string } }> {
  const n = p.nucleo, quien = p.quien
  const a = objeto(params.arguments) ? params.arguments : {}
  const espera = (x: unknown, defecto: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(x, ESPERA_MAX_S)) : defecto) * 1000
  const deTarea = (r: Res<{ tarea: TareaFuera }>) => ({ result: r.ok ? resultadoTarea(r.tarea) : fallo(r) })
  switch (params.name) {
    case 'hazlo_comprobado': {
      const r = await n.hazlo({ texto: a.tarea, carpeta: a.carpeta, esfuerzo: a.esfuerzo, quien })
      if (!r.ok) return { result: fallo(r) }
      if (conTareas) {
        const v = await n.ver(r.id, quien, { diff: false })
        if (!v.ok) return { result: fallo(v) }
        return { result: { ...tareaMcp(v.tarea), resultType: 'task' } }
      }
      const e = await n.esperar(r.id, quien, espera(a.esperar_segundos, ESPERA_DE_SERIE_S))
      if (!e.ok) return { result: fallo(e) }
      const res = resultadoTarea(e.tarea)
      if (r.aviso) (res.content as Json[]).unshift({ type: 'text', text: r.aviso })
      return { result: res }
    }
    case 'ver_tarea': {
      if (a.esperar_segundos) return deTarea(await n.esperar(a.id, quien, espera(a.esperar_segundos, 0)))
      return deTarea(await n.ver(a.id, quien))
    }
    case 'aplicar_tarea': return deTarea(await n.aplicar(a.id, quien))
    case 'deshacer_tarea': return deTarea(await n.deshacer(a.id, quien))
    case 'parar_tarea': return deTarea(await n.parar(a.id, quien))
    case 'tareas_recientes': {
      const r = n.recientes(quien)
      if (!r.ok) return { result: fallo(r) }
      const texto = r.tareas.length ? r.tareas.map((t) => `${t.id} · ${t.estado} · recibo ${t.recibo.estado} · ${t.titulo}`).join('\n') : 'Aún no has pedido ninguna tarea.'
      return { result: { content: [{ type: 'text', text: texto }, { type: 'text', text: JSON.stringify({ tareas: r.tareas }) }], structuredContent: { tareas: r.tareas }, isError: false } }
    }
    default: return { error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } }
  }
}

// --- la época vieja ---------------------------------------------------------------------------------------------------
async function vieja(p: PeticionMcp, id: string | number, metodo: string, params: Json): Promise<RespuestaMcp> {
  const ok = (result: Json): RespuestaMcp => ({ estado: 200, cuerpo: { jsonrpc: '2.0', id, result } })
  switch (metodo) {
    case 'initialize': {
      const pide = params.protocolVersion
      const version = typeof pide === 'string' && (VERSIONES_VIEJAS as readonly string[]).includes(pide) ? pide : VERSIONES_VIEJAS[0]
      return ok({ protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: { name: NOMBRE_SERVIDOR, title: 'Esme', version: p.version }, instructions: INSTRUCCIONES })
    }
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: HERRAMIENTAS })
    case 'tools/call': {
      const r = await llamar(p, params, false)
      return 'error' in r ? error(200, id, r.error.code, r.error.message) : ok(r.result)
    }
    default: return error(200, id, -32601, `Method not found: ${metodo}`)
  }
}

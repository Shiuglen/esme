// Las llamadas largas por la extensión de tareas de MCP (io.modelcontextprotocol/tasks, SEP-2663). Un servidor puede
// contestar a `tools/call` con una tarea (`resultType: "task"`) en vez de con el resultado: entonces Esme pregunta con
// `tasks/get` cada lo que diga el servidor (`pollIntervalMs`) hasta que acaba, la cancela con `tasks/cancel` si tú
// paras, y no espera más de lo que vive la tarea (`ttlMs`) ni de su propio plazo. Puro: el envío, el reloj y la
// espera se inyectan, así que vale igual para stdio y para HTTP.
import type { ErrorRpc } from './version'

export type EstadoTarea = 'working' | 'input_required' | 'completed' | 'failed' | 'cancelled'
export type Tarea = {
  taskId: string; status: EstadoTarea; statusMessage?: string; createdAt?: string; lastUpdatedAt?: string
  ttlMs?: number | null; pollIntervalMs?: number; result?: Record<string, unknown>; error?: ErrorRpc
}
export type RespuestaRpc = { result?: unknown; error?: ErrorRpc }
export type Enviar = (p: { method: string; params: Record<string, unknown> }, senal?: AbortSignal) => Promise<RespuestaRpc>
export type FinTarea = { tipo: 'resultado'; result: Record<string, unknown> } | { tipo: 'error'; error: ErrorRpc } | { tipo: 'parada' }

export const PLAZO_TAREA = 30 * 60_000      // ninguna llamada a una herramienta espera más de media hora
export const INTERVALO_MINIMO = 100         // aunque el servidor diga 0, no se le martillea
export const INTERVALO_MAXIMO = 30_000
const INTERVALO_SIN_DATO = 1000

export const esTarea = (r: unknown): r is Tarea & { resultType: 'task' } =>
  !!r && typeof r === 'object' && (r as { resultType?: unknown }).resultType === 'task' && typeof (r as { taskId?: unknown }).taskId === 'string'

/** Cada cuánto preguntar: lo que pide el servidor, dentro de unos límites. */
export const intervaloDe = (t: Pick<Tarea, 'pollIntervalMs'>): number => {
  const x = t.pollIntervalMs
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(INTERVALO_MAXIMO, Math.max(INTERVALO_MINIMO, x)) : INTERVALO_SIN_DATO
}

const dormirDe = (ms: number, senal?: AbortSignal) => new Promise<void>((ok, no) => {
  if (senal?.aborted) { no(senal.reason); return }
  const fin = () => { clearTimeout(t); no(senal?.reason) }
  const t = setTimeout(() => { senal?.removeEventListener('abort', fin); ok() }, ms)
  senal?.addEventListener('abort', fin, { once: true })
})

export type OpcionesTarea = {
  enviar: Enviar
  /** el `_meta` de la petición original: la misma versión y las mismas capacidades en cada sondeo */
  meta?: Record<string, unknown>
  senal?: AbortSignal
  ahora?: () => number
  dormir?: (ms: number, senal?: AbortSignal) => Promise<void>
  plazoMs?: number
  alEstado?: (t: Tarea) => void
}

/** Sigue una tarea hasta su final. Nunca lanza: devuelve el resultado, el error del servidor o que la paraste tú. */
export async function esperarTarea(creada: Tarea, o: OpcionesTarea): Promise<FinTarea> {
  const ahora = o.ahora ?? Date.now, dormir = o.dormir ?? dormirDe
  const inicio = ahora(), plazo = o.plazoMs ?? PLAZO_TAREA
  const params = (extra: Record<string, unknown> = {}) => ({ taskId: creada.taskId, ...extra, ...(o.meta ? { _meta: o.meta } : {}) })
  // cancelar es cooperativo y solo un aviso: no se espera más de 5 s ni se mira la respuesta
  const cancelar = async () => { try { await o.enviar({ method: 'tasks/cancel', params: params() }, AbortSignal.timeout(5000)) } catch { /* el aviso no llegó: el servidor la caducará */ } }
  const error = (message: string, code = -32603): FinTarea => ({ tipo: 'error', error: { code, message } })
  let t: Tarea = creada
  for (;;) {
    o.alEstado?.(t)
    if (t.status === 'completed') return { tipo: 'resultado', result: { ...(t.result ?? { content: [] }), resultType: 'complete' } }
    if (t.status === 'failed') return { tipo: 'error', error: t.error ?? { code: -32603, message: t.statusMessage ?? 'La tarea falló en el servidor.' } }
    if (t.status === 'cancelled') return error(`El servidor canceló la tarea${t.statusMessage ? `: ${t.statusMessage}` : '.'}`)
    if (t.status === 'input_required') { await cancelar(); return error('El servidor pide datos a mitad de la tarea y Esme aún no sabe dárselos; se canceló.') }
    if (t.status !== 'working') { await cancelar(); return error(`La tarea quedó en un estado que no existe: ${String(t.status)}.`) }
    // la vida de la tarea se cuenta desde que llegó (el reloj del servidor puede ir desfasado)
    const vida = typeof t.ttlMs === 'number' && t.ttlMs >= 0 ? t.ttlMs : Infinity
    if (ahora() - inicio >= Math.min(plazo, vida)) {
      await cancelar()
      return error(ahora() - inicio >= plazo ? `Se acabó el plazo (${Math.round(plazo / 1000)} s) y se canceló la tarea.` : 'La tarea caducó en el servidor antes de acabar.')
    }
    try { await dormir(intervaloDe(t), o.senal) } catch { await cancelar(); return { tipo: 'parada' } }
    let r: RespuestaRpc
    try { r = await o.enviar({ method: 'tasks/get', params: params() }, o.senal) } catch (e) {
      if (o.senal?.aborted) { await cancelar(); return { tipo: 'parada' } }
      return error(`Se perdió la tarea: ${e instanceof Error ? e.message : String(e)}`)
    }
    if (r.error) return { tipo: 'error', error: r.error }
    const x = r.result as Partial<Tarea> | undefined
    if (!x || typeof x !== 'object' || typeof x.status !== 'string') return error('El servidor contestó a tasks/get sin estado.')
    t = { ...t, ...x, taskId: creada.taskId }
  }
}

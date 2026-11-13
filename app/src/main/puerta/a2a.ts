// La puerta por A2A (Agent2Agent, versión 1.0, binding JSON-RPC): cualquier agente que hable A2A descubre a Esme por su
// tarjeta (/.well-known/agent-card.json), le manda un mensaje con la tarea y recibe una Task con dos artefactos: el
// recibo y el diff. Los nombres y las formas JSON salen de a2aproject/a2a (docs/specification.md y a2a.proto, en ProtoJSON:
// campos en camelCase y enumerados como texto, «TASK_STATE_WORKING»).
//
// Puro, como mcp.ts: el servidor ya validó Host, Origin y el token.
import type { Nucleo, Quien, TareaFuera } from './nucleo'
import { textoTarea } from './mcp'
import { NIVELES } from '../esfuerzo/niveles'

export const VERSION_A2A = '1.0'
/** Esperar sin `returnImmediately`: la especificación pide hasta un estado final o interrumpido; Esme lo corta aquí para
 *  que la conexión no quede colgada horas (la tarea sigue y se mira con GetTask). */
export const ESPERA_A2A_MS = 120_000
type Json = Record<string, unknown>
const objeto = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)

export function tarjeta(urlBase: string, version: string): Json {
  return {
    name: 'Esme',
    description: 'Hace tareas de código en una copia aislada de una carpeta, con la IA que tenga sitio, y entrega el resultado con su recibo: qué comprobación corrió de verdad y si pasó, qué cambió y cuánto costó. Los cambios no tocan la carpeta hasta que la persona lo permite.',
    supportedInterfaces: [{ url: `${urlBase}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: VERSION_A2A }],
    version,
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    securitySchemes: { esme: { httpAuthSecurityScheme: { scheme: 'Bearer', description: 'El token que da Esme a cada programa (se crea y se revoca en Esme).' } } },
    securityRequirements: [{ schemes: { esme: { list: [] } } }],
    defaultInputModes: ['text/plain', 'application/json'],
    defaultOutputModes: ['text/plain', 'application/json', 'text/x-diff'],
    skills: [{
      id: 'cambios-comprobados', name: 'Cambios comprobados en una carpeta',
      description: `Una tarea de código en una copia aislada. Al acabar, un recibo honesto: verificado, falla, sin-pruebas o texto. Opcional, en metadata o en una parte de datos: carpeta (ruta completa permitida por la persona) y esfuerzo (${NIVELES.join(', ')}).`,
      tags: ['código', 'pruebas', 'recibo', 'diff'],
      examples: ['Arregla el test que falla en src/login.ts y comprueba que pasa la suite.', '{"tarea": "Añade validación al formulario", "carpeta": "/home/ana/web", "esfuerzo": "normal"}'],
      inputModes: ['text/plain', 'application/json'], outputModes: ['text/plain', 'application/json', 'text/x-diff'],
    }],
  }
}

const ESTADO: Record<TareaFuera['estado'], string> = {
  'trabajando': 'TASK_STATE_WORKING', 'te-necesita': 'TASK_STATE_INPUT_REQUIRED', 'para-revisar': 'TASK_STATE_COMPLETED', 'fallo': 'TASK_STATE_FAILED', 'parada': 'TASK_STATE_CANCELED',
}
const mensajeAgente = (texto: string, id: string, extra: Json = {}): Json =>
  ({ messageId: `${id}-${Date.now().toString(36)}`, role: 'ROLE_AGENT', parts: [{ text: texto }], ...extra })

/** Una tarea de Esme como Task de A2A. El contexto es la propia tarea: cada «hazlo» es una conversación aparte. Los
 *  artefactos solo cuando acabó: antes no hay nada que demostrar. */
export function tareaA2a(t: TareaFuera, ahora = Date.now()): Json {
  const frase = t.estado === 'te-necesita' ? `${t.frase} Desde aquí no se puede contestar: se da en Esme.` : t.frase
  const artefactos: Json[] = []
  if (t.final) {
    artefactos.push({ artifactId: 'recibo', name: 'Recibo', description: `Recibo: ${t.recibo.estado}`,
      parts: [{ text: textoTarea({ ...t, diff: undefined }), mediaType: 'text/plain' }, { data: { ...t, diff: undefined }, mediaType: 'application/json' }] })
    if (t.diff?.texto) artefactos.push({ artifactId: 'diff', name: 'Diff', description: t.diff.truncado ? 'Recortado: el entero está en Esme.' : 'Los cambios, en una copia aparte.',
      parts: [{ text: t.diff.texto, mediaType: 'text/x-diff', filename: 'cambios.diff' }] })
  }
  return {
    id: t.id, contextId: t.id,
    status: { state: ESTADO[t.estado], message: mensajeAgente(frase, t.id, { taskId: t.id, contextId: t.id }), timestamp: new Date(ahora).toISOString() },
    ...(artefactos.length ? { artifacts: artefactos } : {}),
    metadata: { recibo: t.recibo.estado, puedes: t.puedes },
  }
}

const respuesta = (id: unknown, result: Json) => ({ jsonrpc: '2.0', id: id ?? null, result })
const fallo = (id: unknown, code: number, message: string, reason?: string) => ({ jsonrpc: '2.0', id: id ?? null,
  error: { code, message, ...(reason ? { data: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'a2a-protocol.org' }] } : {}) } })

/** Lo que pide el mensaje: el texto de sus partes, y carpeta y esfuerzo de los metadatos o de una parte de datos. */
export function leerMensaje(params: Json): { texto: string; carpeta?: unknown; esfuerzo?: unknown; taskId?: unknown } | null {
  const m = params.message
  if (!objeto(m) || !Array.isArray(m.parts) || !m.parts.length) return null
  const textos: string[] = []
  let datos: Json = {}
  for (const p of m.parts) {
    if (!objeto(p)) return null
    if (typeof p.text === 'string') textos.push(p.text)
    else if (objeto(p.data)) datos = { ...datos, ...p.data }
  }
  if (typeof datos.tarea === 'string') textos.push(datos.tarea)
  const meta = { ...(objeto(params.metadata) ? params.metadata : {}), ...(objeto(m.metadata) ? m.metadata : {}), ...datos }
  return { texto: textos.join('\n').trim(), carpeta: meta.carpeta, esfuerzo: meta.esfuerzo, taskId: m.taskId }
}

export async function manejarA2a(p: { cuerpo: unknown; version: string | undefined; quien: Quien; nucleo: Nucleo; esperaMs?: number }): Promise<Json> {
  const c = p.cuerpo
  if (!objeto(c) || c.jsonrpc !== '2.0' || typeof c.method !== 'string') return fallo(objeto(c) ? c.id : null, -32600, 'Request payload validation error')
  const id = c.id
  // sin cabecera, la especificación manda leerlo como 0.3: esa no la habla Esme
  if (!p.version || !/^1\.0(\.\d+)?$/.test(p.version.trim())) return fallo(id, -32009, `Versión de A2A no soportada: «${p.version || '0.3'}». Esme habla ${VERSION_A2A} (cabecera A2A-Version: ${VERSION_A2A}).`, 'VERSION_NOT_SUPPORTED')
  const params = objeto(c.params) ? c.params : {}
  const n = p.nucleo, quien = p.quien
  switch (c.method) {
    case 'SendMessage': {
      const m = leerMensaje(params)
      if (!m || !m.texto) return fallo(id, -32602, 'Invalid parameters: el mensaje necesita al menos una parte con texto (la tarea).', 'INVALID_PARAMS')
      if (m.taskId !== undefined && m.taskId !== '') {
        const v = await n.ver(m.taskId, quien, { diff: false })
        if (!v.ok) return fallo(id, -32001, 'Task not found', 'TASK_NOT_FOUND')
        return fallo(id, -32004, 'Seguir una tarea desde fuera aún no se puede: lo que espera lo da la persona en Esme. Pide otra tarea nueva.', 'UNSUPPORTED_OPERATION')
      }
      const r = await n.hazlo({ texto: m.texto, carpeta: m.carpeta, esfuerzo: m.esfuerzo, quien })
      if (!r.ok) return respuesta(id, { message: mensajeAgente(r.error, 'rechazo') })
      const config = objeto(params.configuration) ? params.configuration : {}
      const v = config.returnImmediately === true ? await n.ver(r.id, quien) : await n.esperar(r.id, quien, p.esperaMs ?? ESPERA_A2A_MS)
      if (!v.ok) return fallo(id, -32603, v.error)
      return respuesta(id, { task: tareaA2a(v.tarea) })
    }
    case 'GetTask': {
      const v = await n.ver(params.id, quien)
      return v.ok ? respuesta(id, tareaA2a(v.tarea)) : fallo(id, -32001, 'Task not found', 'TASK_NOT_FOUND')
    }
    case 'CancelTask': {
      const v = await n.ver(params.id, quien, { diff: false })
      if (!v.ok) return fallo(id, -32001, 'Task not found', 'TASK_NOT_FOUND')
      if (v.tarea.final) return fallo(id, -32002, 'Task cannot be canceled: ya terminó.', 'TASK_NOT_CANCELABLE')
      const r = await n.parar(params.id, quien)
      return r.ok ? respuesta(id, tareaA2a(r.tarea)) : fallo(id, -32603, r.error)
    }
    case 'ListTasks': {
      const r = n.recientes(quien)
      if (!r.ok) return fallo(id, -32603, r.error)
      const tasks = r.tareas.map((t) => tareaA2a(t))
      return respuesta(id, { tasks, nextPageToken: '', pageSize: tasks.length, totalSize: tasks.length })
    }
    case 'SendStreamingMessage': case 'SubscribeToTask':
      return fallo(id, -32004, 'Unsupported operation: sin streaming (usa SendMessage y GetTask).', 'UNSUPPORTED_OPERATION')
    case 'CreateTaskPushNotificationConfig': case 'GetTaskPushNotificationConfig': case 'ListTaskPushNotificationConfigs': case 'DeleteTaskPushNotificationConfig':
      return fallo(id, -32003, 'Push notifications not supported', 'PUSH_NOTIFICATION_NOT_SUPPORTED')
    case 'GetExtendedAgentCard':
      return fallo(id, -32007, 'Extended agent card not configured', 'EXTENDED_AGENT_CARD_NOT_CONFIGURED')
    default:
      return fallo(id, -32601, 'Method not found')
  }
}

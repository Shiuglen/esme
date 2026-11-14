// Qué versión de MCP habla cada servidor (docs/specification/2026-07-28/basic/versioning.mdx). Esme es «de doble era»:
// pregunta con `server/discover` y, si el servidor no lo entiende, cae a `initialize` (2025-11-25 o 2025-06-18).
// Aquí solo se lee la respuesta: el sondeo de verdad lo hace el intermediario (stdio y HTTP).
export const MODERNA = '2026-07-28'
export const ANTIGUAS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
/** Los errores que solo da un servidor moderno: si llegan, el servidor es de 2026 y no hay que caer a `initialize`. */
export const CODIGOS_MODERNOS = [-32020, -32021, -32022]
export const META_VERSION = 'io.modelcontextprotocol/protocolVersion'
export const META_CAPACIDADES = 'io.modelcontextprotocol/clientCapabilities'
export const META_CLIENTE = 'io.modelcontextprotocol/clientInfo'
export const EXT_TAREAS = 'io.modelcontextprotocol/tasks'
export const EXT_APPS = 'io.modelcontextprotocol/ui'

export type ErrorRpc = { code: number; message?: string; data?: unknown }
export type Sondeo =
  | { era: 'moderna'; descubrimiento: Record<string, unknown>; versiones: string[] }
  | { era: 'antigua'; motivo: string; versiones?: string[] }
  | { era: 'sin-decidir'; motivo: string }

export class VersionIncompatible extends Error {
  constructor(readonly versiones: string[]) {
    super(`El servidor solo habla ${versiones.join(', ') || 'versiones que no dice'} y Esme habla ${[MODERNA, ...ANTIGUAS].join(', ')}.`)
  }
}

const lista = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [])

/** De las versiones que dice un servidor moderno, ¿con cuál se habla? */
function elegir(versiones: string[], motivo: string): Sondeo | null {
  if (versiones.includes(MODERNA)) return null
  if (versiones.some((v) => (ANTIGUAS as readonly string[]).includes(v))) return { era: 'antigua', motivo, versiones }
  throw new VersionIncompatible(versiones)
}

/** Lee la respuesta a `server/discover` (null: no contestó a tiempo). Lanza si el servidor es moderno pero no hay
 * versión en común o si rechaza la petición por algo que no es la versión. */
export function leerSondeo(r: { result?: unknown; error?: ErrorRpc } | null): Sondeo {
  // por stdio, callar es de servidor antiguo: la especificación dice caer a `initialize`
  if (!r) return { era: 'antigua', motivo: 'no contestó a server/discover' }
  if (r.error) {
    const e = r.error
    if (e.code === -32022) {
      const versiones = lista((e.data as { supported?: unknown } | undefined)?.supported)
      return elegir(versiones, 'no admite 2026-07-28') ?? { era: 'sin-decidir', motivo: 'dice admitir 2026-07-28 y la rechaza' }
    }
    if (CODIGOS_MODERNOS.includes(e.code)) throw new Error(`El servidor rechazó server/discover (${e.code}): ${e.message ?? ''}`.trim())
    return { era: 'antigua', motivo: `server/discover: ${e.code}` }
  }
  const x = r.result as Record<string, unknown> | undefined
  if (!x || typeof x !== 'object') return { era: 'antigua', motivo: 'respuesta sin resultado' }
  const versiones = lista(x.supportedVersions)
  const antigua = elegir(versiones, 'no admite 2026-07-28')
  if (antigua) return antigua
  return { era: 'moderna', descubrimiento: x, versiones }
}

/** Lo que va en el `_meta` de cada petición moderna (la librería hace lo mismo con las suyas). */
export const metaModerna = (capacidades: Record<string, unknown>, cliente: { name: string; version: string }) =>
  ({ [META_VERSION]: MODERNA, [META_CAPACIDADES]: capacidades, [META_CLIENTE]: cliente })

/** ¿Es una petición de 2026-07-28? (las antiguas no llevan la versión en el `_meta`) */
export const esModerna = (m: unknown): boolean =>
  !!m && typeof m === 'object' && typeof ((m as { params?: { _meta?: Record<string, unknown> } }).params?._meta?.[META_VERSION]) === 'string'

/** Cuando se fue directo a `initialize` porque la última vez el servidor era viejo: ¿el fallo dice que ya es moderno?
 * Un servidor viejo nunca rechaza `initialize` con un error JSON-RPC (negocia a la baja), así que cualquier error así
 * —o que no conteste— es motivo para volver a sondear. Que el proceso no arranque, no: eso no es la versión. */
export function pareceModerno(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown } | null
  return typeof x?.code === 'number' || /timed out|se acabó el tiempo/i.test(String(x?.message ?? e))
}

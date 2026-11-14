// Las herramientas MCP ya conectadas, vistas como capacidades. No se toca su cliente (`herramientas/lanzar-mcp.ts`, que
// otro bloque pondrá al día con MCP 2026-07-28): se recibe su ToolSet tal cual y se envuelve. Su clase es 'execute'
// —MCP no garantiza que sus pistas de «solo lectura» sean ciertas—, así que actuar con ellas siempre pasa por permiso.
import type { Capacidad, ClaseFallo, Esquema, Resultado } from './tipos'

type HerramientaSdk = { description?: string; inputSchema?: unknown; execute?: (a: unknown, o: { toolCallId: string; messages: unknown[] }) => unknown }
const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** El JSON Schema que lleva dentro una herramienta del AI SDK (de `jsonSchema()` o de MCP). */
export function esquemaDeSdk(s: unknown): Esquema {
  if (esObj(s) && esObj(s.jsonSchema)) return s.jsonSchema
  if (esObj(s) && (s.type === 'object' || esObj(s.properties))) return s
  return { type: 'object' }
}

/** Lo que devuelve una herramienta MCP (CallToolResult, un texto del guardián o lo que sea) en un Resultado. */
export function resultadoDeMcp(x: unknown): Resultado {
  if (typeof x === 'string') {
    // los textos del guardián de la conversación cuando no se puede usar: son un «no», no un resultado
    if (/^La herramienta .+ falló: /.test(x)) return { ok: false, fallo: 'servidor', texto: x }
    if (/^El usuario (tiene bloqueada|no dio permiso)/.test(x)) return { ok: false, fallo: 'rechazo', texto: x }
    return { ok: true, texto: x }
  }
  if (esObj(x) && Array.isArray(x.content)) {
    const texto = x.content.map((c) => (esObj(c) && typeof c.text === 'string' ? c.text : esObj(c) && typeof c.type === 'string' ? `[${c.type}]` : '')).filter(Boolean).join('\n')
    const datos = esObj(x.structuredContent) ? x.structuredContent : undefined
    const fallo: ClaseFallo = 'servidor'
    return x.isError === true ? { ok: false, fallo, texto: texto || 'La herramienta devolvió un error.' } : { ok: true, texto: texto || (datos ? JSON.stringify(datos) : '(sin texto)'), ...(datos ? { datos } : {}) }
  }
  return { ok: true, texto: JSON.stringify(x) ?? '(nada)' }
}

let sec = 0
/** Cada herramienta del ToolSet, una capacidad de origen 'mcp'. */
export function capacidadesDeMcp(tools: Record<string, unknown>): Capacidad[] {
  return Object.entries(tools).flatMap(([nombre, t0]) => {
    const t = t0 as HerramientaSdk
    if (typeof t?.execute !== 'function') return []
    return [{ id: `mcp:${nombre}`, origen: 'mcp' as const, fuente: 'mcp', nombre, descripcion: (t.description ?? nombre).slice(0, 500), esquema: esquemaDeSdk(t.inputSchema), clase: 'execute' as const,
      ejecutar: async (entrada: Record<string, unknown>) => resultadoDeMcp(await t.execute!(entrada, { toolCallId: `capacidad-${++sec}`, messages: [] })) }]
  })
}

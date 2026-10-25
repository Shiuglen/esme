// La mente del creador como herramienta del motor propio: Esme puede recordar A MITAD de la tarea, no solo al empezar
// (eso ya lo hace la herencia). Solo `recall`, de lectura: escribir en tu memoria es otra decisión, y lo que llega por MCP
// no pasa por la puerta de permisos de las manos. Si tu cerebro no está en marcha, Esme trabaja igual, sin ella.
import { createMCPClient } from '@ai-sdk/mcp'
import type { ToolSet } from 'ai'

export type Mente = { tools: ToolSet; cerrar(): Promise<void> }

/** De todo lo que ofrece el cerebro, solo recordar (su `recall`); null si no lo ofrece. */
export function soloRecordar(todas: ToolSet): ToolSet | null {
  return todas.recall ? { recordar: todas.recall } : null
}

export async function conectarMente(mcp: { url: string; token: string }): Promise<Mente | null> {
  try {
    const c = await createMCPClient({ transport: { type: 'http', url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } }, initializationOptions: { timeout: 10_000 } })
    const tools = soloRecordar(await c.tools())
    if (!tools) { await c.close(); return null }
    return { tools, cerrar: () => c.close() }
  } catch { return null }
}

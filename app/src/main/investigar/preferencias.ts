// Cuándo viaja la herramienta `investigar`. De serie, solo cuando el mensaje lo pide: cada herramienta que va en cada
// llamada cuesta fichas (la mochila justa), y esta además lee la web y gasta, así que no se lleva por si acaso.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { PreferenciasInvestigar } from './tipos'

export const PREFERENCIAS_BASE: PreferenciasInvestigar = { enConversacion: false, enTareas: false }

export function preferenciasValidas(x: unknown, base: PreferenciasInvestigar = PREFERENCIAS_BASE): PreferenciasInvestigar {
  const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {}
  return {
    enConversacion: typeof o.enConversacion === 'boolean' ? o.enConversacion : base.enConversacion,
    enTareas: typeof o.enTareas === 'boolean' ? o.enTareas : base.enTareas,
  }
}

export async function leerPreferencias(f: string): Promise<PreferenciasInvestigar> {
  try { return preferenciasValidas(JSON.parse(await readFile(f, 'utf8'))) } catch { return { ...PREFERENCIAS_BASE } }
}
export async function guardarPreferencias(f: string, cambio: unknown): Promise<PreferenciasInvestigar> {
  const p = preferenciasValidas(cambio, await leerPreferencias(f))
  await mkdir(dirname(f), { recursive: true })
  await writeFile(f, JSON.stringify(p, null, 2), 'utf8')
  return p
}

// «investiga…», «investigación a fondo», «research», «deep research»: el mensaje pide investigar
const PIDE = /\binvestig|\bdeep research\b|\bresearch\b|\bcon fuentes\b|\bcita(s)? (literal|comprobad)/i
/** ¿Viaja la herramienta en esta conversación? Si la persona la encendió, o si el mensaje lo pide. */
export const viajaEnConversacion = (p: PreferenciasInvestigar, ultimoMensaje: string): boolean => p.enConversacion || PIDE.test(ultimoMensaje)

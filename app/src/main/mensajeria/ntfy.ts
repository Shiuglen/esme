// ntfy, para quien no quiera Telegram: un POST a <servidor>/<tema> y el aviso llega a su móvil (app de ntfy, sin cuenta).
// De serie sin detalles: solo «Esme te necesita», porque ntfy.sh es público y el tema es lo único que lo protege. Con
// `detalles`, el título y la frase del aviso. El tema nunca sale en un error (quien lo lea podría leer tus avisos).
import type { AvisoFondo } from '../fondo/avisos'
import type { Fetch } from './telegram'
import type { NtfyAjustes } from './tipos'

export type MensajeNtfy = { cuerpo: string; prioridad: 'high' | 'default' }

export function mensajeNtfy(a: Pick<AvisoFondo, 'titulo' | 'cuerpo' | 'urgente'>, detalles: boolean): MensajeNtfy {
  const prioridad = a.urgente ? 'high' : 'default'
  if (!detalles) return { cuerpo: a.urgente ? 'Esme te necesita' : 'Esme tiene novedades', prioridad }
  return { cuerpo: [a.titulo, a.cuerpo].filter(Boolean).join('\n').slice(0, 1000), prioridad }
}

export async function enviarNtfy(f: Fetch, n: Pick<NtfyAjustes, 'servidor' | 'tema'>, m: MensajeNtfy): Promise<void> {
  let r: Response
  // las cabeceras van en ASCII (fetch no deja otra cosa): lo que dice el aviso viaja en el cuerpo, en UTF-8
  try {
    r = await f(`${n.servidor}/${n.tema}`, { method: 'POST', body: m.cuerpo, headers: { 'content-type': 'text/plain; charset=utf-8', Title: 'Esme', Priority: m.prioridad, Tags: 'bell' }, signal: AbortSignal.timeout(15_000) })
  } catch (e) {
    const causa = (e as { cause?: { code?: string } })?.cause?.code
    throw new Error(`No llego a ntfy (${new URL(n.servidor).host}): ${causa ?? 'sin red'}`)
  }
  if (!r.ok) throw new Error(`ntfy dijo que no (HTTP ${r.status}).`)
}

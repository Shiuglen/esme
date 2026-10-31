// Dónde está el Faro, el servidor de Esme (spec 2026-10-31-esme-dev-y-faro): cuentas, sesiones y versiones firmadas.
// Manda ESME_FARO si lo pones (para probar contra un Faro local); si no, la dirección guardada en Ajustes › Cuenta; si no,
// la de serie. Por la dirección viajan tokens, así que por internet solo vale https; sin cifrar, solo dentro de tu
// máquina o de una red privada (como con el equipo: una VPN o Tailscale ya cifran el camino).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { redPrivada } from '../equipo/equipo'

/** La dirección del Faro de Esme. Vacía hasta que se despliegue: se rellena entonces (y sale en la versión siguiente). */
export const FARO_POR_DEFECTO = ''

export type OrigenFaro = 'entorno' | 'ajustes' | 'serie' | 'ninguno'
export type Faro = { url: string | null; origen: OrigenFaro; aviso?: string }

export function validarFaro(texto: string): { ok: true; url: string } | { ok: false; motivo: string } {
  let u: URL
  try { u = new URL(String(texto ?? '').trim()) } catch { return { ok: false, motivo: 'Eso no es una dirección: escribe algo como https://faro.ejemplo.com' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, motivo: 'La dirección del Faro empieza por https://' }
  if (u.username || u.password || u.search || u.hash) return { ok: false, motivo: 'La dirección del Faro va sin usuario, sin «?» y sin «#».' }
  if (u.protocol === 'http:' && !redPrivada(u.hostname)) return { ok: false, motivo: 'Por internet, el Faro tiene que ir por https: por esa dirección viajan tus sesiones.' }
  return { ok: true, url: `${u.origin}${u.pathname.replace(/\/+$/, '')}` }
}

/** El Faro de esta Esme y de dónde salió. Una dirección que no es segura no se usa: se dice por qué. */
export function faroDe(o: { env: Record<string, string | undefined>; guardada: string | null; porDefecto?: string }): Faro {
  const candidatos: [string | null | undefined, OrigenFaro][] = [[o.env.ESME_FARO, 'entorno'], [o.guardada, 'ajustes'], [o.porDefecto ?? FARO_POR_DEFECTO, 'serie']]
  for (const [texto, origen] of candidatos) {
    if (!texto || !texto.trim()) continue
    const v = validarFaro(texto)
    return v.ok ? { url: v.url, origen } : { url: null, origen, aviso: v.motivo }
  }
  return { url: null, origen: 'ninguno' }
}

const leer = (fichero: string): Record<string, unknown> => { try { return JSON.parse(readFileSync(fichero, 'utf8')) as Record<string, unknown> } catch { return {} } }

/** Las páginas de la web del Faro a las que la app puede llevarte (la ventana pide un nombre, nunca una dirección). */
const PAGINAS = { cuenta: '/cuenta', sesiones: '/cuenta#sesiones', descargas: '/descargas' } as const
export type PaginaFaro = keyof typeof PAGINAS
export const enlaceDelFaro = (faro: string, pagina: PaginaFaro): string | null =>
  Object.hasOwn(PAGINAS, pagina) ? `${faro}${PAGINAS[pagina]}` : null

export function leerFaroGuardado(fichero: string): string | null {
  const v = leer(fichero).faro
  return typeof v === 'string' && v ? v : null
}

/** Guarda (o quita, con null) la dirección en ajustes.json sin tocar lo demás que haya. */
export function guardarFaro(fichero: string, url: string | null): void {
  const { faro: _antes, ...resto } = leer(fichero)
  mkdirSync(dirname(fichero), { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify(url ? { ...resto, faro: url } : resto), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
}

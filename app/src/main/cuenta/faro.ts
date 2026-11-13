// Dónde está el Faro, el servidor de Esme (spec 2026-10-31-esme-dev-y-faro): cuentas, sesiones y versiones firmadas.
// Manda ESME_FARO si lo pones (para probar contra un Faro local); si no, la dirección guardada en Ajustes › Cuenta; si no,
// la de serie. Por la dirección viajan tokens, así que por internet solo vale https; sin cifrar, solo dentro de tu
// máquina o de una red privada (como con el equipo: una VPN o Tailscale ya cifran el camino).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { redPrivada } from '../equipo/equipo'

/** La dirección del Faro de Esme: el del 101, servido por Tailscale Funnel (https de verdad, con su certificado). Por
 *  aquí una Esme recién instalada sabe dónde preguntar por versiones y dónde contar un fallo, sin configurar nada.
 *  Cuando haya dominio propio se cambia aquí y sale en la versión siguiente (la vieja seguirá llegando mientras el
 *  Funnel viva). Se puede tapar con ESME_FARO o en Ajustes › Cuenta. */
export const FARO_POR_DEFECTO = 'https://faro.ejemplo.ts.net'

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

// ——— Cómo se entra en este Faro (lo cuenta él mismo en /v1/faro) ———
// La app lo pregunta para proponerte la cuenta al abrir Esme con los botones que de verdad funcionan en tu Faro, y para
// saber si tu Faro la pide siempre (FARO_CUENTA_OBLIGATORIA). Si el Faro no responde, la app no espera ni bloquea nada.

/** Las entradas que la app sabe enseñar, en el orden en que salen: las de cada marca, el correo y las passkeys. */
export const ENTRADAS = ['google', 'apple', 'github', 'correo', 'passkey'] as const
export type EntradaFaro = (typeof ENTRADAS)[number]
export type InfoFaro = { obligatoria: boolean; entradas: EntradaFaro[] }

/** Lo que dijo el Faro, con solo lo que la app conoce. Sin ninguna entrada conocida, queda el correo: con el código del
 *  navegador siempre se puede entrar. */
export function leerInfoFaro(j: unknown): InfoFaro | null {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  const o = j as Record<string, unknown>
  const dichas: unknown[] = Array.isArray(o.entradas) ? o.entradas : []
  const entradas = ENTRADAS.filter((e) => dichas.includes(e))
  return { obligatoria: o.cuentaObligatoria === true, entradas: entradas.length ? entradas : ['correo'] }
}

const CON_MARCA: ReadonlySet<unknown> = new Set(['google', 'apple', 'github'])
/** La misma regla con la que el Faro acepta adónde volver (siguienteSeguro): una ruta suya, sin espacios, corta. */
const VUELTA_VALIDA = /^\/(?![/\\])[^\s\\]*$/

/** Adónde abrir el navegador para entrar. Con Google, Apple o GitHub, derecho a esa entrada del Faro y de vuelta a la
 *  página del código; con lo demás (el correo, una passkey), la página del código, que pide entrar si hace falta. Solo se
 *  compone dentro del mismo Faro: si algo no casa, se abre la página del código tal cual. */
export function enlaceDeEntrada(faro: string, pagina: string, con: unknown): string {
  if (!CON_MARCA.has(con) || !pagina.startsWith(`${faro}/`)) return pagina
  const vuelta = pagina.slice(faro.length)
  if (vuelta.length > 300 || !VUELTA_VALIDA.test(vuelta)) return pagina
  return `${faro}/entrar/${con as string}?siguiente=${encodeURIComponent(vuelta)}`
}

const ESPERA_INFO = 4000
const VIDA_INFO = 5 * 60_000
const VIDA_FALLO = 30_000

/** Pregunta al Faro cómo se entra: como mucho cuatro segundos, y lo recuerda cinco minutos (lo mismo que dice su
 *  cabecera de caché). Un fallo se recuerda solo treinta segundos. Nunca lanza: si no se sabe, null. */
export function crearInfoFaro(d: { http: typeof fetch; ahora?: () => number }) {
  const ahora = d.ahora ?? Date.now
  let ultima: { faro: string; hasta: number; info: InfoFaro | null } | null = null
  return async (faro: string | null): Promise<InfoFaro | null> => {
    if (!faro) return null
    if (ultima && ultima.faro === faro && ahora() < ultima.hasta) return ultima.info
    const corte = new AbortController()
    const reloj = setTimeout(() => corte.abort(new Error('El Faro tardó demasiado en responder.')), ESPERA_INFO)
    let info: InfoFaro | null = null
    try {
      const r = await d.http(`${faro}/v1/faro`, { signal: corte.signal, headers: { accept: 'application/json' } })
      if (r.ok) info = leerInfoFaro(await r.json().catch(() => null))
    } catch { info = null } finally { clearTimeout(reloj) }
    ultima = { faro, hasta: ahora() + (info ? VIDA_INFO : VIDA_FALLO), info }
    return info
  }
}

// Las preferencias de mensajería: apagado de serie, solo lo urgente, botones de permiso solo en lo pedido desde el chat, y
// ntfy apagado y sin detalles. Lo que llega de la ventana se valida campo a campo; lo guardado que no se entiende vuelve al
// valor de serie (nunca a uno más permisivo). Puro: el azar del tema de ntfy se inyecta.
import { randomBytes } from 'node:crypto'
import type { AvisosMensajeria, CambioMensajeria, NtfyAjustes, PermisosMensajeria, PreferenciasMensajeria } from './tipos'

export const NTFY_DE_SERIE = 'https://ntfy.sh'
export const PREFERENCIAS_DE_SERIE: Readonly<PreferenciasMensajeria> = Object.freeze({
  encendido: false, avisos: 'urgentes', permisos: 'mias', ntfy: Object.freeze({ encendido: false, servidor: NTFY_DE_SERIE, tema: '', detalles: false }),
}) as PreferenciasMensajeria
const AVISOS: readonly AvisosMensajeria[] = ['urgentes', 'todos', 'nada']
const PERMISOS: readonly PermisosMensajeria[] = ['mias', 'todas']
/** Un tema de ntfy es como una contraseña (quien lo sepa lee tus avisos): largo y sin nada que se adivine. */
const TEMA = /^[A-Za-z0-9_-]{16,64}$/
type Fallo = { ok: false; error: string }

/** 128 bits de azar: nadie lo adivina en ntfy.sh, que es público. */
export const temaNuevo = (azar: (n: number) => Buffer = randomBytes): string => `esme-${azar(16).toString('hex')}`

/** https, o http solo en este ordenador (un ntfy propio en casa). Sin usuario, sin consulta: solo el servidor. */
export function servidorValido(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 200) return null
  let u: URL
  try { u = new URL(x.trim()) } catch { return null }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'
  if (u.username || u.password || u.search || u.hash || !(u.protocol === 'https:' || (u.protocol === 'http:' && local))) return null
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`
}

function ntfyDe(g: unknown): NtfyAjustes {
  const x = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>
  const tema = typeof x.tema === 'string' && TEMA.test(x.tema) ? x.tema : ''
  return { encendido: x.encendido === true && !!tema, servidor: servidorValido(x.servidor) ?? NTFY_DE_SERIE, tema, detalles: x.detalles === true }
}

export function preferenciasDe(guardado: unknown): PreferenciasMensajeria {
  const g = (guardado && typeof guardado === 'object' ? guardado : {}) as Record<string, unknown>
  return {
    encendido: g.encendido === true,
    avisos: AVISOS.includes(g.avisos as AvisosMensajeria) ? (g.avisos as AvisosMensajeria) : PREFERENCIAS_DE_SERIE.avisos,
    permisos: PERMISOS.includes(g.permisos as PermisosMensajeria) ? (g.permisos as PermisosMensajeria) : PREFERENCIAS_DE_SERIE.permisos,
    ntfy: ntfyDe(g.ntfy),
  }
}

/** Un cambio de la ventana: solo ajustes conocidos y con valores válidos. */
export function validarCambio(v: unknown): { ok: true; valor: CambioMensajeria } | Fallo {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Datos no válidos.' }
  const out: CambioMensajeria = {}
  for (const [k, x] of Object.entries(v)) {
    if (k === 'encendido') { if (typeof x !== 'boolean') return { ok: false, error: 'Encendido es sí o no.' }; out.encendido = x }
    else if (k === 'avisos') { if (!AVISOS.includes(x as AvisosMensajeria)) return { ok: false, error: 'Avisos: urgentes, todos o nada.' }; out.avisos = x as AvisosMensajeria }
    else if (k === 'permisos') { if (!PERMISOS.includes(x as PermisosMensajeria)) return { ok: false, error: 'Permisos: mias o todas.' }; out.permisos = x as PermisosMensajeria }
    else if (k === 'ntfy') {
      if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, error: 'ntfy no válido.' }
      const n: Partial<NtfyAjustes> = {}
      for (const [kn, xn] of Object.entries(x)) {
        if (kn === 'encendido' || kn === 'detalles') { if (typeof xn !== 'boolean') return { ok: false, error: `ntfy: ${kn} es sí o no.` }; n[kn] = xn }
        else if (kn === 'servidor') { const s = servidorValido(xn); if (!s) return { ok: false, error: 'El servidor de ntfy tiene que ser https (o http en este ordenador).' }; n.servidor = s }
        else if (kn === 'tema') { if (typeof xn !== 'string' || !TEMA.test(xn)) return { ok: false, error: 'El tema de ntfy: de 16 a 64 letras, números, «-» o «_» (que nadie lo adivine).' }; n.tema = xn }
        else return { ok: false, error: `No conozco el ajuste ntfy.${kn}.` }
      }
      out.ntfy = n
    }
    else return { ok: false, error: `No conozco el ajuste «${k}».` }
  }
  if (!Object.keys(out).length) return { ok: false, error: 'No hay nada que cambiar.' }
  return { ok: true, valor: out }
}

/** Aplica un cambio ya validado. Encender ntfy sin tema le da uno nuevo al azar. */
export function aplicarCambio(p: PreferenciasMensajeria, c: CambioMensajeria, azar?: (n: number) => Buffer): PreferenciasMensajeria {
  const ntfy = { ...p.ntfy, ...(c.ntfy ?? {}) }
  if (ntfy.encendido && !ntfy.tema) ntfy.tema = temaNuevo(azar)
  return { ...p, ...c, ntfy }
}

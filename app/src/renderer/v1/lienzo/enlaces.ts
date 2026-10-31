// Los enlaces de un lienzo que se va a exportar como plantilla: el kit solo admite https a un dominio de internet, sin
// usuario ni contraseña (core/paquetes/lienzo.ts, problemaDeUrl). Esme lo dice antes de exportar, con el motivo, y ofrece
// quitarlo o, si es http a un sitio público, pasarlo a https. Exportar el lienzo para ti lo guarda tal cual. Puro.
import type { Lienzo } from './modelo'

const DOMINIOS_LOCALES = ['localhost', 'local', 'internal', 'home.arpa']
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const TOPE_URL = 2048
export type ProblemaEnlace = { motivo: string; https?: string }

export function problemaDeEnlace(u: string): ProblemaEnlace | null {
  if (u.length > TOPE_URL) return { motivo: `pasa de ${TOPE_URL} caracteres` }
  let url: URL
  try { url = new URL(u) } catch { return { motivo: 'no es una dirección que se pueda abrir' } }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { motivo: 'no es una dirección web (http o https)' }
  if (url.username || url.password) return { motivo: 'lleva usuario o contraseña dentro de la dirección' }
  const host = url.hostname, nombre = host.endsWith('.') ? host.slice(0, -1) : host
  if (host.startsWith('[') || IPV4.test(nombre) || !nombre.includes('.') || DOMINIOS_LOCALES.some((d) => nombre === d || nombre.endsWith(`.${d}`)))
    return { motivo: `«${host}» es de tu equipo o de tu red, no de internet: quien instale la plantilla no lo verá` }
  if (url.protocol === 'http:') { url.protocol = 'https:'; return { motivo: 'es http: una plantilla solo enlaza con https', https: url.href } }
  return null
}

export type EnlaceDudoso = ProblemaEnlace & { pieza: string; url: string }
export const enlacesDudosos = (l: Lienzo): EnlaceDudoso[] =>
  l.piezas.flatMap((p) => { if (p.tipo !== 'enlace' || !p.url) return []; const x = problemaDeEnlace(p.url); return x ? [{ pieza: p.id, url: p.url, ...x }] : [] })

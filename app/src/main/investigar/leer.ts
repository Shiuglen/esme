// Leer una fuente para investigar. Como `leerPagina` (herramientas/web.ts), pero guarda más texto (una cita del final
// de una página larga también tiene que poder comprobarse) y no entra en direcciones de tu red: las direcciones las
// propone un buscador, y una que apunte a 127.0.0.1 o al router de casa no es una fuente, es un riesgo.
import { textoDeHtml } from '../herramientas/web'
import { MAX_TEXTO_LEIDO } from './nucleo'

const UA = 'Esme/0.1 (investigar; https://github.com/Shiuglen/esme)'
const MAX_BYTES = 3_000_000
const MAX_SALTOS = 5

/** ¿Es una dirección de esta máquina o de la red local? Por el nombre escrito (no resuelve DNS). */
export function esDireccionPrivada(url: string): boolean {
  let h: string
  try { h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '') } catch { return true }
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === '0.0.0.0') return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 127 || a === 10 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  if (h.includes(':')) return h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith('::ffff:')
  return false
}

export async function leerFuente(url: string, f: typeof fetch = fetch, signal?: AbortSignal): Promise<{ titulo: string; texto: string; url: string }> {
  if (!/^https?:\/\//i.test(url)) throw new Error('Solo se pueden leer direcciones http o https.')
  if (esDireccionPrivada(url)) throw new Error('No se leen direcciones de este ordenador ni de tu red.')
  const tiempo = AbortSignal.timeout(20_000)
  const cabeceras = { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' }
  // Las redirecciones se siguen a mano: con `follow`, la petición a la dirección de tu red ya se habría hecho cuando
  // nos enteramos (y un GET a un router puede tener consecuencias). Cada salto se mira antes de pedirlo.
  let actual = url
  let r: Response
  for (let salto = 0; ; salto++) {
    r = await f(actual, { headers: cabeceras, redirect: 'manual', signal: signal ? AbortSignal.any([signal, tiempo]) : tiempo })
    const destino = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null
    if (!destino) break
    if (salto >= MAX_SALTOS) throw new Error('La página redirige demasiadas veces.')
    let siguiente: string
    try { siguiente = new URL(destino, actual).href } catch { throw new Error('La página redirigía a una dirección que no se entiende.') }
    if (!/^https?:\/\//i.test(siguiente)) throw new Error('La página redirigía fuera de http o https.')
    if (esDireccionPrivada(siguiente)) throw new Error('La página redirigía a una dirección de tu red.')
    actual = siguiente
  }
  if (!r.ok) throw new Error(`La página respondió ${r.status}.`)
  // por si quien pide siguió una redirección por su cuenta: tampoco puede acabar en tu red
  if (r.url && esDireccionPrivada(r.url)) throw new Error('La página redirigía a una dirección de tu red.')
  const tipo = r.headers.get('content-type') ?? ''
  if (/^(image|audio|video)\/|application\/(zip|octet-stream)/.test(tipo)) throw new Error('No es una página de texto.')
  const crudo = (await r.text()).slice(0, MAX_BYTES)
  const pg = tipo.includes('html') || /^\s*</.test(crudo) ? textoDeHtml(crudo, MAX_TEXTO_LEIDO) : { titulo: '', texto: crudo.slice(0, MAX_TEXTO_LEIDO) }
  return { url: r.url || actual, ...pg }
}

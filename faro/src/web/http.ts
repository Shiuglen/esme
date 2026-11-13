// Lo común de la web del Faro: cabeceras de seguridad, cookies, la IP de quien llama, la comprobación de origen de
// los formularios y quién es quien llama (por cookie en la web, por token en la API).
import { isIPv6 } from 'node:net'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { Ctx } from '../contexto.ts'
import { comprobarAcceso } from '../cuentas/tokens.ts'
import { enModoSeguro, leerSesionPorId, leerSesionWeb, redAproximada, type Sesion } from '../cuentas/sesiones.ts'
import type { Usuario } from '../cuentas/usuarios.ts'

export type Yo = { usuario: Usuario; sesion: Sesion }
export type Entorno = { Variables: { yo?: Yo; ip: string } }
export type C = Context<Entorno>

// `ceremonia` es la de Google y GitHub; `cambio`, la del cambio de correo (cada una la suya: empezar una no rompe la otra).
export const COOKIES = { sesion: 'faro_sesion', intento: 'faro_intento', ceremonia: 'faro_ceremonia', cambio: 'faro_cambio_correo', navegador: 'faro_navegador' } as const
type NombreCookie = keyof typeof COOKIES

/** Con https, `__Host-`: el navegador exige Secure, ruta / y ningún Domain (nadie de un subdominio puede pisarla). */
export const nombreCookie = (ctx: Ctx, n: NombreCookie) => (ctx.config.segura ? `__Host-${COOKIES[n]}` : COOKIES[n])

export function ponerCookie(c: C, ctx: Ctx, n: NombreCookie, valor: string, segundos: number) {
  setCookie(c, nombreCookie(ctx, n), valor, { path: '/', httpOnly: true, secure: ctx.config.segura, sameSite: 'Lax', maxAge: segundos })
}
export const leerCookie = (c: C, ctx: Ctx, n: NombreCookie) => getCookie(c, nombreCookie(ctx, n))
export const quitarCookie = (c: C, ctx: Ctx, n: NombreCookie) => deleteCookie(c, nombreCookie(ctx, n), { path: '/', secure: ctx.config.segura })

/** La IP de quien llama. `X-Forwarded-For` solo si el Faro está detrás de un proxy en el que se confía (Caddy). */
export function ipDe(c: Context, ctx: Ctx): string {
  if (ctx.config.proxyConfiable) {
    // La última entrada es la que puso el proxy de confianza; las de antes las pudo escribir cualquiera.
    const xff = c.req.header('x-forwarded-for')
    if (xff) return (xff.split(',').at(-1) ?? '').trim().slice(0, 64) || 'desconocida'
  }
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined
  return env?.incoming?.socket?.remoteAddress ?? 'desconocida'
}

/** La IP con la que cuentan los límites de ritmo. Una IPv6 cuenta por su /64: quien tiene una suele tener el /64
 *  entero, y rotar dentro de él no puede dar cupo nuevo. Una IPv4 escrita como IPv6 (::ffff:a.b.c.d) es esa IPv4. */
export function ipDeLimite(ip: string): string {
  const sinZona = ip.split('%')[0]
  if (!isIPv6(sinZona)) return ip
  const g = gruposIPv6(sinZona)
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.')
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`
}

/** Los 8 grupos de 16 bits de una IPv6 ya validada (con `::` y con la cola en IPv4 desplegados). */
function gruposIPv6(ip: string): number[] {
  let s = ip.toLowerCase()
  const cola = s.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (cola) {
    const [a, b, c, d] = cola.slice(2).map(Number)
    s = `${cola[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [izq, der] = s.split('::')
  const antes = izq ? izq.split(':') : []
  const despues = der === undefined ? [] : der ? der.split(':') : []
  const todos = der === undefined ? antes : [...antes, ...Array<string>(8 - antes.length - despues.length).fill('0'), ...despues]
  return todos.map((x) => parseInt(x, 16))
}

/** La IP recortada para enseñarla (de 203.0.113.42 a 203.0.113.x): basta para reconocerse, no para localizar. Una IPv4
 *  escrita como IPv6 (::ffff:203.0.113.42) se enseña como IPv4. */
export const ipAproximada = (ip: string | null | undefined) => {
  if (!ip) return null
  const v4 = ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '')
  return /^\d+\.\d+\.\d+\.\d+$/.test(v4) ? v4.replace(/\.\d+$/, '.x') : v4.includes(':') ? `${v4.split(':').slice(0, 3).join(':')}:…` : v4
}

const familiaIp = (ip: string | null | undefined): 4 | 6 | null => {
  const v4 = ip?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '')
  return !v4 ? null : /^\d+\.\d+\.\d+\.\d+$/.test(v4) ? 4 : v4.includes(':') ? 6 : null
}

/** Cómo son las redes de dos IP (`redAproximada`): la misma, otra, de familias distintas o sin datos. Una IPv4 y una
 *  IPv6 no se pueden comparar: una casa con las dos sale por una u otra según el programa. Una IPv4 escrita como IPv6
 *  (::ffff:…) cuenta como IPv4. */
export function compararRedes(a: string | null | undefined, b: string | null | undefined): 'misma' | 'otra' | 'otra-familia' | 'sin-datos' {
  const x = redAproximada(a), y = redAproximada(b), fa = familiaIp(a), fb = familiaIp(b)
  if (!x || !y || !fa || !fb) return 'sin-datos'
  if (fa !== fb) return 'otra-familia'
  return x === y ? 'misma' : 'otra'
}

export function cabeceras(ctx: Ctx): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    c.set('ip', ipDe(c, ctx))
    await next()
    const h = c.res.headers
    // El formulario de /autorizar acaba en la vuelta de la app (http://127.0.0.1:<puerto>/esme/vuelta), y los navegadores
    // aplican form-action también a las redirecciones de un formulario: solo esa página puede volver ahí.
    const aEsme = c.req.path === '/autorizar' ? ' http://127.0.0.1:*' : ''
    h.set('content-security-policy', `default-src 'self'; img-src 'self' data: https://avatars.githubusercontent.com https://lh3.googleusercontent.com; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com https://github.com https://appleid.apple.com${aEsme}; object-src 'none'`)
    h.set('x-content-type-options', 'nosniff')
    // same-origin y no no-referrer: con no-referrer, el navegador manda «Origin: null» en los formularios del propio
    // Faro (lo pide la spec de Fetch) y mismoOrigen no puede saber de dónde vienen. A otros sitios no les llega nada.
    h.set('referrer-policy', 'same-origin')
    h.set('cross-origin-opener-policy', 'same-origin')
    h.set('x-frame-options', 'DENY')
    h.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()')
    if (ctx.config.segura) h.set('strict-transport-security', 'max-age=63072000; includeSubDomains')
    if (!c.req.path.startsWith('/estaticos/') && !h.has('cache-control')) h.set('cache-control', 'no-store')
  }
}

/** Los POST con cookie solo valen si vienen de una página del propio Faro (contra CSRF, junto a SameSite=Lax). Un
 *  «Origin: null» no dice de dónde viene (un navegador lo manda también desde una página del propio Faro si su política
 *  de referente lo pide): ahí decide Sec-Fetch-Site, que pone el navegador y ninguna página puede cambiar. */
export function mismoOrigen(c: Context, ctx: Ctx): boolean {
  const origen = c.req.header('origin')
  if (origen && origen !== 'null') return origen === ctx.config.origen
  return c.req.header('sec-fetch-site') === 'same-origin'
}

/** La única petición que puede llegar de otro sitio: la vuelta de Apple (un POST desde appleid.apple.com). Su ruta
 * no lee cookies ni escribe nada: solo la pasa a un GET del propio Faro (rutas/entrar.ts). */
const VUELTA_APPLE = '/entrar/apple/vuelta'

export function soloMismoOrigen(ctx: Ctx): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const deFuera = c.req.method === 'POST' && c.req.path === VUELTA_APPLE && !!ctx.config.apple
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !deFuera && !mismoOrigen(c, ctx)) return c.text('Petición de otro sitio: rechazada.', 403)
    await next()
  }
}

/** Quién eres en la web (si hay sesión). No obliga: las páginas que lo exigen usan `conSesion`. */
export function quienEres(ctx: Ctx): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const r = leerSesionWeb(ctx, leerCookie(c, ctx, 'sesion'))
    if (r) c.set('yo', r)
    await next()
  }
}

const aEntrar = (c: C) => c.redirect(`/entrar?siguiente=${encodeURIComponent(c.req.path + (new URL(c.req.url).search || ''))}`, 303)

export const conSesion: MiddlewareHandler<Entorno> = async (c, next) => {
  if (!c.get('yo')) return aEntrar(c)
  await next()
}

export const soloCreador: MiddlewareHandler<Entorno> = async (c, next) => {
  const yo = c.get('yo')
  if (!yo) return aEntrar(c)
  if (yo.usuario.papel !== 'creador') return c.text('Esto es solo para el creador de Esme.', 403)
  await next()
}

/** Lo delicado pide haber entrado hace menos de 10 minutos; si no, a reautenticar y de vuelta. */
export function modoSeguro(ctx: Ctx): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const yo = c.get('yo')
    if (!yo) return aEntrar(c)
    if (!enModoSeguro(ctx, yo.sesion)) {
      // De vuelta adonde estaba, con su consulta: desde «/cuenta/correo?paso=codigo» se vuelve al código, no a pedir otro.
      // Menos el aviso: es de la acción anterior, y al volver enseñaría como hecha esta, que no se hizo.
      const desde = c.req.method === 'GET' ? new URL(c.req.url) : (c.req.header('referer') ? new URL(c.req.header('referer')!) : null)
      desde?.searchParams.delete('aviso')
      const volver = desde ? desde.pathname + desde.search : '/cuenta'
      if (c.req.header('accept')?.includes('application/json')) return c.json({ error: 'reautenticar', ir: `/reautenticar?siguiente=${encodeURIComponent(volver)}` }, 401)
      return c.redirect(`/reautenticar?siguiente=${encodeURIComponent(volver)}`, 303)
    }
    await next()
  }
}

/** Quién eres en la API: un token de acceso vigente cuya sesión siga abierta. Los tokens solo se dan a la app, así que
 *  su sesión tiene que ser de un dispositivo: un token con el `sid` de una sesión web lo ha fabricado otro. */
export async function deToken(c: Context, ctx: Ctx): Promise<Yo | null> {
  const a = c.req.header('authorization') ?? ''
  if (!a.startsWith('Bearer ')) return null
  const acceso = await comprobarAcceso(ctx, a.slice(7).trim())
  if (!acceso) return null
  const r = leerSesionPorId(ctx, acceso.sid)
  return r && r.usuario.id === acceso.sub && r.sesion.tipo === 'dispositivo' ? r : null
}

export const errorApi = (c: Context, http: 400 | 401 | 403 | 404 | 409 | 429, error: string, mensaje: string) =>
  c.json({ error, mensaje }, http)

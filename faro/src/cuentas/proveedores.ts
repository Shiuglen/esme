// Entrar con Google, Apple o GitHub: código de autorización con `state` (y `nonce` en Google y Apple; PKCE en Google y
// GitHub, que lo admiten; Apple exige en su lugar un client_secret firmado), todo atado a una ceremonia de este navegador. Se enlaza con una cuenta del mismo correo solo si el proveedor lo da por verificado:
// un correo sin verificar en otro sitio no abre la puerta de nadie aquí.
import { createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose'
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { igualSeguro, secreto } from '../nucleo/azar.ts'
import { crearCeremonia, gastarCeremoniaSi, VIDA_CEREMONIA_FUERA_MS } from './passkeys.ts'
import { anotar } from './registro.ts'
import { normalizarCorreo, obtenerOCrear, porCorreo, porId, type Usuario } from './usuarios.ts'

export type ProveedorId = 'google' | 'apple' | 'github'
export type Perfil = { sujeto: string; correo: string | null; verificado: boolean; nombre: string; avatar: string | null }
export const NOMBRES: Record<ProveedorId, string> = { google: 'Google', apple: 'Apple', github: 'GitHub' }
/** En este orden salen los botones: los dos que tiene casi todo el mundo, y GitHub para quien programa. */
export const PROVEEDORES: readonly ProveedorId[] = ['google', 'apple', 'github']

const conf = (ctx: Ctx, p: ProveedorId) => ctx.config[p]
export const activos = (ctx: Ctx): ProveedorId[] => PROVEEDORES.filter((p) => conf(ctx, p))
const vuelta = (ctx: Ctx, p: ProveedorId) => `${ctx.config.url}/entrar/${p}/vuelta`
const retoPkce = (v: string) => createHash('sha256').update(v).digest('base64url')

/** Adónde mandar a la persona para que el proveedor la reconozca, y la ceremonia que lo ata a este navegador. */
export function empezar(ctx: Ctx, p: ProveedorId, o: { siguiente: string | null; enlazarA?: string | null }): { url: string; ceremonia: string } {
  const c = conf(ctx, p)
  if (!c) throw new Error(`${NOMBRES[p]} no está configurado en este Faro.`)
  const state = secreto(), verificador = secreto(48), nonce = secreto()
  const ceremonia = crearCeremonia(ctx, `oauth-${p}`, state, o.enlazarA ?? null, { verificador, nonce, siguiente: o.siguiente }, VIDA_CEREMONIA_FUERA_MS)
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: vuelta(ctx, p), response_type: 'code', state })
  if (p === 'apple') {
    // Apple solo da el nombre y el correo si la vuelta es un POST (form_post). No admite PKCE: lo que prueba que el
    // código es para este Faro es el client_secret, firmado con su llave al cambiarlo.
    q.set('response_mode', 'form_post'); q.set('scope', 'name email'); q.set('nonce', nonce)
    return { url: `https://appleid.apple.com/auth/authorize?${q}`, ceremonia }
  }
  q.set('code_challenge', retoPkce(verificador)); q.set('code_challenge_method', 'S256')
  if (p === 'google') { q.set('scope', 'openid email profile'); q.set('nonce', nonce); q.set('prompt', 'select_account') }
  else q.set('scope', 'read:user user:email')
  const base = p === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://github.com/login/oauth/authorize'
  return { url: `${base}?${q}`, ceremonia }
}

/** `ajena`: la respuesta no traía el state de la ceremonia; la ceremonia sigue viva (y su cookie debe quedarse). */
export type Vuelta = { ok: true; perfil: Perfil; enlazarA: string | null; siguiente: string | null } | { ok: false; motivo: string; ajena?: true }

/** Lo que vuelve del proveedor: comprueba el state, cambia el código por la identidad y la lee. */
export async function terminar(ctx: Ctx, p: ProveedorId, ceremoniaId: string | undefined, q: { code?: string; state?: string; error?: string; nombre?: string }): Promise<Vuelta> {
  // Primero el state: sin él, la dirección la pudo escribir cualquiera (otro sitio que navega esta pestaña). Nada de
  // ella se enseña (ni su ?error=) y la ceremonia no se gasta: no corta la entrada que está en curso.
  const c = gastarCeremoniaSi(ctx, ceremoniaId, `oauth-${p}`, (x) => !!q.state && igualSeguro(q.state, x.reto))
  if (c === 'no-casa') return { ok: false, motivo: 'La respuesta no es de la entrada que empezaste.', ajena: true }
  if (!c) return { ok: false, motivo: 'La entrada caducó o se abrió en otro navegador. Vuelve a intentarlo.' }
  // El error del proveedor se dice con un texto fijo: el valor de la dirección nunca se pinta en la página.
  if (q.error) return { ok: false, motivo: q.error === 'access_denied' || q.error === 'user_cancelled_authorize' ? `Cancelaste la entrada con ${NOMBRES[p]}.` : `${NOMBRES[p]} no completó la entrada. Vuelve a intentarlo.` }
  if (!q.code) return { ok: false, motivo: `${NOMBRES[p]} no devolvió el código.` }
  const d = c.datosObj as { verificador: string; nonce: string; siguiente: string | null }
  try {
    const perfil = p === 'google' ? await perfilGoogle(ctx, q.code, d.verificador, d.nonce)
      : p === 'apple' ? await perfilApple(ctx, q.code, d.nonce, q.nombre ?? '')
        : await perfilGithub(ctx, q.code, d.verificador)
    return { ok: true, perfil, enlazarA: c.usuario_id, siguiente: d.siguiente }
  } catch (e) {
    return { ok: false, motivo: `No se pudo terminar la entrada con ${NOMBRES[p]}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

let llavesGoogle: ReturnType<typeof createRemoteJWKSet> | null = null

async function perfilGoogle(ctx: Ctx, code: string, verificador: string, nonce: string): Promise<Perfil> {
  const c = ctx.config.google!
  const r = await ctx.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secreto, redirect_uri: vuelta(ctx, 'google'), grant_type: 'authorization_code', code_verifier: verificador }),
  })
  const t = (await r.json()) as { id_token?: string; error?: string }
  if (!r.ok || !t.id_token) throw new Error(t.error ?? `respondió ${r.status}`)
  const llaves = ctx.llavesGoogle ?? (llavesGoogle ??= createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')))
  const { payload } = await jwtVerify(t.id_token, llaves, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: c.id, currentDate: new Date(ctx.ahora()) })
  if (payload.nonce !== nonce) throw new Error('el nonce no coincide')
  if (typeof payload.sub !== 'string') throw new Error('sin sujeto')
  return {
    sujeto: payload.sub, correo: normalizarCorreo(payload.email), verificado: payload.email_verified === true,
    nombre: String(payload.name ?? '').slice(0, 80), avatar: typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture : null,
  }
}

let llavesApple: ReturnType<typeof createRemoteJWKSet> | null = null

/** El client_secret de Apple: un JWT que el Faro firma con la llave .p8 del equipo cada vez que cambia un código. Dura
 * cinco minutos (Apple acepta hasta seis meses; aquí no hace falta guardarlo). */
async function secretoApple(ctx: Ctx): Promise<string> {
  const a = ctx.config.apple!
  const t = Math.floor(ctx.ahora() / 1000)
  return new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: a.llaveId }).setIssuer(a.equipo).setSubject(a.id)
    .setAudience('https://appleid.apple.com').setIssuedAt(t).setExpirationTime(t + 300).sign(a.llave)
}

/** Apple no da el nombre en su token: llega una sola vez, la primera, en el formulario de la vuelta (`nombre`). Se usa
 * para la cuenta nueva y nada más. El correo y si está verificado salen del id_token, nunca del formulario. */
async function perfilApple(ctx: Ctx, code: string, nonce: string, nombre: string): Promise<Perfil> {
  const a = ctx.config.apple!
  const r = await ctx.fetch('https://appleid.apple.com/auth/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: a.id, client_secret: await secretoApple(ctx), code, grant_type: 'authorization_code', redirect_uri: vuelta(ctx, 'apple') }),
  })
  const t = (await r.json().catch(() => ({}))) as { id_token?: string; error?: string }
  if (!r.ok || !t.id_token) throw new Error(t.error ?? `respondió ${r.status}`)
  const llaves = ctx.llavesApple ?? (llavesApple ??= createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')))
  const { payload } = await jwtVerify(t.id_token, llaves, { issuer: 'https://appleid.apple.com', audience: a.id, currentDate: new Date(ctx.ahora()) })
  if (payload.nonce !== nonce) throw new Error('el nonce no coincide')
  if (typeof payload.sub !== 'string') throw new Error('sin sujeto')
  // Apple manda los booleanos como texto («true») o como booleanos, según el caso.
  const verificado = payload.email_verified === true || payload.email_verified === 'true'
  return { sujeto: payload.sub, correo: normalizarCorreo(payload.email), verificado, nombre: nombre.trim().slice(0, 80), avatar: null }
}

async function perfilGithub(ctx: Ctx, code: string, verificador: string): Promise<Perfil> {
  const c = ctx.config.github!
  const r = await ctx.fetch('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secreto, redirect_uri: vuelta(ctx, 'github'), code_verifier: verificador }),
  })
  const t = (await r.json()) as { access_token?: string; error?: string }
  if (!r.ok || !t.access_token) throw new Error(t.error ?? `respondió ${r.status}`)
  const h = { authorization: `Bearer ${t.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'esme-faro' }
  const [ru, re] = await Promise.all([ctx.fetch('https://api.github.com/user', { headers: h }), ctx.fetch('https://api.github.com/user/emails', { headers: h })])
  if (!ru.ok) throw new Error(`GitHub /user respondió ${ru.status}`)
  const usuario = (await ru.json()) as { id?: number; name?: string; login?: string; avatar_url?: string }
  const correos = re.ok ? ((await re.json()) as { email: string; primary: boolean; verified: boolean }[]) : []
  const principal = correos.find((x) => x.primary && x.verified) ?? null
  if (typeof usuario.id !== 'number') throw new Error('sin id de usuario')
  return {
    sujeto: String(usuario.id), correo: principal ? normalizarCorreo(principal.email) : null, verificado: !!principal,
    nombre: String(usuario.name || usuario.login || '').slice(0, 80), avatar: typeof usuario.avatar_url === 'string' && usuario.avatar_url.startsWith('https://') ? usuario.avatar_url : null,
  }
}

export type Identidad = { ok: true; usuario: Usuario; nueva: boolean; enlazada: boolean } | { ok: false; motivo: string }

/** Quién es esta identidad aquí: la cuenta ya enlazada, la del mismo correo verificado (y se enlaza) o una nueva. */
export function resolver(ctx: Ctx, p: ProveedorId, perfil: Perfil, o: { enlazarA?: string | null; ip?: string | null }): Identidad {
  return enTransaccion(ctx.db, () => {
    const hay = uno<{ usuario_id: string }>(ctx.db, 'select usuario_id from identidades where proveedor = ? and sujeto = ?', p, perfil.sujeto)
    if (o.enlazarA) {
      if (hay && hay.usuario_id !== o.enlazarA) return { ok: false, motivo: `Esa cuenta de ${NOMBRES[p]} ya está enlazada a otra cuenta de Esme.` }
      const u = porId(ctx, o.enlazarA)
      if (!u) return { ok: false, motivo: 'Tu cuenta ya no existe.' }
      if (!hay) enlazar(ctx, p, perfil, u.id, o.ip)
      return { ok: true, usuario: u, nueva: false, enlazada: !hay }
    }
    if (hay) {
      const u = porId(ctx, hay.usuario_id)
      return u ? { ok: true, usuario: u, nueva: false, enlazada: false } : { ok: false, motivo: 'Esa cuenta ya no existe.' }
    }
    if (!perfil.correo || !perfil.verificado) return { ok: false, motivo: `Tu cuenta de ${NOMBRES[p]} no tiene un correo verificado. Entra con tu correo.` }
    const existia = !!porCorreo(ctx, perfil.correo)
    const { usuario, nueva } = obtenerOCrear(ctx, perfil.correo, { nombre: perfil.nombre, avatar: perfil.avatar, ip: o.ip, via: p })
    enlazar(ctx, p, perfil, usuario.id, o.ip)
    if (!usuario.avatar && perfil.avatar) ejecutar(ctx.db, 'update usuarios set avatar = ? where id = ?', perfil.avatar, usuario.id)
    return { ok: true, usuario: porId(ctx, usuario.id)!, nueva, enlazada: existia }
  })
}

function enlazar(ctx: Ctx, p: ProveedorId, perfil: Perfil, usuario: string, ip?: string | null) {
  ejecutar(ctx.db, 'insert into identidades (proveedor, sujeto, usuario_id, correo, creada_en) values (?, ?, ?, ?, ?)', p, perfil.sujeto, usuario, perfil.correo, ctx.ahora())
  anotar(ctx, 'identidad_enlazada', { usuario, ip, datos: { proveedor: p } })
}

/** Quita una cuenta enlazada de esa persona (solo de ella). La cuenta nunca se queda sin entrada: el código por correo
 *  vale siempre (`usuarios.correo` es obligatorio en el esquema). */
export function desenlazar(ctx: Ctx, usuario: string, p: ProveedorId, sujeto: string, ip?: string | null): boolean {
  return enTransaccion(ctx.db, () => {
    const r = ejecutar(ctx.db, 'delete from identidades where usuario_id = ? and proveedor = ? and sujeto = ?', usuario, p, sujeto)
    if (Number(r.changes) !== 1) return false
    anotar(ctx, 'identidad_quitada', { usuario, ip, datos: { proveedor: p } })
    return true
  })
}

export type IdentidadEnlazada = { proveedor: ProveedorId; sujeto: string; correo: string | null; creada_en: number }
export const identidadesDe = (ctx: Ctx, usuario: string) =>
  (ctx.db.prepare('select proveedor, sujeto, correo, creada_en from identidades where usuario_id = ? order by creada_en').all(usuario) as IdentidadEnlazada[])

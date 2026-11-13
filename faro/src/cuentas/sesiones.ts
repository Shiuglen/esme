// Las sesiones: la de la web (una cookie) y la de cada dispositivo (la app, con su refresco). En la base solo está la
// huella de cada secreto. El refresco rota en cada uso y, si alguien usa uno que ya rotó (cualquiera de la familia de
// esa sesión), la sesión entera se cierra (RFC 9700 §4.14.2): el ladrón y la víctima no pueden convivir.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId, secreto, sha256 } from '../nucleo/azar.ts'
import { anotar } from './registro.ts'
import { porId, type Usuario } from './usuarios.ts'

const DIA = 86_400_000
export const DURACION = {
  webSinUso: 14 * DIA, webMaxima: 60 * DIA,
  dispositivoSinUso: 60 * DIA, dispositivoMaxima: 365 * DIA,
  modoSeguro: 10 * 60_000,
}

export type Metodo = 'correo' | 'enlace' | 'passkey' | 'google' | 'apple' | 'github' | 'invitacion' | 'dispositivo'
export type Sesion = {
  id: string; usuario_id: string; tipo: 'web' | 'dispositivo'; secreto_hash: string; anterior_hash: string | null; rotado_en: number | null; descartado_hash: string | null
  metodo: Metodo; creada_en: number; usada_en: number; autenticada_en: number; expira_en: number
  ip: string | null; agente: string | null; nombre: string | null; sistema: string | null; edicion: string | null
  version: string | null; instalacion: string | null; revocada_en: number | null; motivo: string | null
  /** Solo en la web: la huella (SHA-256) de la cookie que marca el navegador. */
  navegador: string | null
}
export type DatosDispositivo = { nombre?: string | null; sistema?: string | null; edicion?: string | null; version?: string | null; instalacion?: string | null }

const vigente = (s: Sesion, ahora: number) => {
  if (s.revocada_en) return false
  if (ahora >= s.expira_en) return false
  const sinUso = s.tipo === 'web' ? DURACION.webSinUso : DURACION.dispositivoSinUso
  return ahora - s.usada_en < sinUso
}

/** «Chrome en Linux», para que la persona reconozca sus sesiones (y para saber si un dispositivo es nuevo). */
export function familiaDeAgente(ua: string | null | undefined): string {
  const a = String(ua ?? '')
  // Electron y Edge dicen también «Chrome/»: van antes.
  const nav = /Electron\//.test(a) ? 'Esme' : /Edg\//.test(a) ? 'Edge' : /OPR\/|Opera/.test(a) ? 'Opera' : /Firefox\//.test(a) ? 'Firefox'
    : /Chrome\//.test(a) ? 'Chrome' : /Safari\//.test(a) ? 'Safari' : null
  const so = /Android/.test(a) ? 'Android' : /iPhone|iPad|iOS/.test(a) ? 'iOS' : /Windows/.test(a) ? 'Windows'
    : /Mac OS X|Macintosh/.test(a) ? 'macOS' : /Linux|X11/.test(a) ? 'Linux' : null
  return nav && so ? `${nav} en ${so}` : nav ?? (so ? `un navegador en ${so}` : 'un navegador sin nombre')
}

/** Abre una sesión web. `navegador` es el valor de la cookie que marca este navegador (en la base solo su huella). */
export function crearSesionWeb(ctx: Ctx, u: Usuario, o: { metodo: Metodo; ip?: string | null; agente?: string | null; navegador?: string | null }): { sesion: Sesion; cookie: string } {
  const valor = secreto(), ahora = ctx.ahora(), id = nuevoId('s')
  ejecutar(ctx.db, `insert into sesiones (id, usuario_id, tipo, secreto_hash, metodo, creada_en, usada_en, autenticada_en, expira_en, ip, agente, navegador)
    values (?, ?, 'web', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, u.id, sha256(valor), o.metodo, ahora, ahora, ahora, ahora + DURACION.webMaxima,
  o.ip ?? null, (o.agente ?? '').slice(0, 300) || null, o.navegador ? sha256(o.navegador) : null)
  anotar(ctx, 'entro', { usuario: u.id, ip: o.ip, datos: { metodo: o.metodo, donde: familiaDeAgente(o.agente) } })
  return { sesion: porIdSesion(ctx, id)!, cookie: valor }
}

export const porIdSesion = (ctx: Ctx, id: string) => uno<Sesion>(ctx.db, 'select * from sesiones where id = ?', id)

/** La sesión web de esta cookie, si sigue viva y la cuenta está activa. Apunta el uso (una vez por minuto). */
export function leerSesionWeb(ctx: Ctx, cookie: string | undefined | null): { sesion: Sesion; usuario: Usuario } | null {
  if (!cookie || cookie.length > 100) return null
  const s = uno<Sesion>(ctx.db, `select * from sesiones where secreto_hash = ? and tipo = 'web'`, sha256(cookie))
  return s ? viva(ctx, s) : null
}

/** La sesión de un token de acceso (`sid`): el Faro mira que no la hayan cerrado aunque el token aún no caduque. */
export function leerSesionPorId(ctx: Ctx, id: string): { sesion: Sesion; usuario: Usuario } | null {
  const s = porIdSesion(ctx, id)
  return s ? viva(ctx, s) : null
}

function viva(ctx: Ctx, s: Sesion): { sesion: Sesion; usuario: Usuario } | null {
  const ahora = ctx.ahora()
  if (!vigente(s, ahora)) return null
  const u = porId(ctx, s.usuario_id)
  if (!u || u.estado !== 'activa') return null
  if (ahora - s.usada_en > 60_000) ejecutar(ctx.db, 'update sesiones set usada_en = ? where id = ?', ahora, s.id)
  if (!u.ultima_vez || ahora - u.ultima_vez > 60_000) ejecutar(ctx.db, 'update usuarios set ultima_vez = ? where id = ?', ahora, u.id)
  return { sesion: s, usuario: u }
}

export const enModoSeguro = (ctx: Ctx, s: Sesion) => ctx.ahora() - s.autenticada_en < DURACION.modoSeguro

/** Volver a demostrar quién eres (passkey o código) abre el modo seguro otros 10 minutos. */
export const reautenticada = (ctx: Ctx, id: string) => ejecutar(ctx.db, 'update sesiones set autenticada_en = ? where id = ?', ctx.ahora(), id)

export function crearSesionDispositivo(ctx: Ctx, u: Usuario, d: DatosDispositivo & { ip?: string | null }): { sesion: Sesion; refresco: string } {
  const refresco = secreto(), ahora = ctx.ahora(), id = nuevoId('s')
  const t = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n) : null) || null
  ejecutar(ctx.db, `insert into sesiones (id, usuario_id, tipo, secreto_hash, metodo, creada_en, usada_en, autenticada_en, expira_en, ip, nombre, sistema, edicion, version, instalacion)
    values (?, ?, 'dispositivo', ?, 'dispositivo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, u.id, sha256(refresco), ahora, ahora, ahora,
  ahora + DURACION.dispositivoMaxima, d.ip ?? null, t(d.nombre, 80), t(d.sistema, 20), t(d.edicion, 20), t(d.version, 40), t(d.instalacion, 64))
  anotar(ctx, 'dispositivo_conectado', { usuario: u.id, ip: d.ip, datos: { nombre: t(d.nombre, 80), sistema: t(d.sistema, 20), edicion: t(d.edicion, 20) } })
  return { sesion: porIdSesion(ctx, id)!, refresco }
}

export type Refresco = { ok: true; sesion: Sesion; usuario: Usuario; refresco: string } | { ok: false; motivo: 'desconocido' | 'reutilizado' | 'cerrada' | 'suspendida' }

/** Lo que tarda una respuesta perdida en reintentarse (la red se cortó justo al contestar). Okta deja hasta 60 s. */
export const GRACIA_REFRESCO_MS = 20_000

/** Cambia un refresco por otro. El viejo deja de valer y queda en la familia de la sesión (todos los refrescos que tuvo,
 *  mientras viva). Si uno de la familia vuelve a aparecer, alguien lo copió: se cierra la sesión entera. Recordar solo
 *  el anterior no basta: quien roba uno y lo rota dos veces borraría su rastro.
 *  Con una excepción, la de RFC 9700 §4.14.2: si el anterior llega otra vez a los pocos segundos de cambiarlo, lo normal
 *  es que la respuesta se perdiera. Se da otro nuevo y el que no llegó queda «descartado»: si algún día aparece, quien
 *  lo tiene no es la app (que nunca lo recibió) y la sesión se cierra igual. La gracia cuenta desde el cambio, vale una
 *  sola vez y solo para el anterior vigente: si su sucesor ya se usó, ese ya no es el anterior. */
export function refrescar(ctx: Ctx, refresco: string, ip?: string | null): Refresco {
  if (typeof refresco !== 'string' || refresco.length < 20 || refresco.length > 100) return { ok: false, motivo: 'desconocido' }
  const h = sha256(refresco), ahora = ctx.ahora()
  return enTransaccion(ctx.db, () => {
    const robo = (s: Sesion): Refresco => {
      if (!s.revocada_en) {
        ejecutar(ctx.db, `update sesiones set revocada_en = ?, motivo = 'refresco reutilizado' where id = ?`, ahora, s.id)
        anotar(ctx, 'refresco_reutilizado', { usuario: s.usuario_id, ip, datos: { sesion: s.id } })
      }
      return { ok: false, motivo: 'reutilizado' }
    }
    const vigenteYActiva = (s: Sesion): Usuario | Refresco => {
      if (!vigente(s, ahora)) return { ok: false, motivo: 'cerrada' }
      const u = porId(ctx, s.usuario_id)
      return u && u.estado === 'activa' ? u : { ok: false, motivo: 'suspendida' }
    }
    const retirar = (hash: string, sesion: string, tipo: 'usado' | 'descartado') =>
      ejecutar(ctx.db, 'insert into refrescos_retirados (hash, sesion_id, tipo, retirado_en) values (?, ?, ?, ?)', hash, sesion, tipo, ahora)
    const s = uno<Sesion>(ctx.db, `select * from sesiones where secreto_hash = ? and tipo = 'dispositivo'`, h)
    if (!s) {
      const retirado = uno<{ sesion_id: string; tipo: 'usado' | 'descartado' }>(ctx.db, 'select sesion_id, tipo from refrescos_retirados where hash = ?', h)
      const familia = retirado ? porIdSesion(ctx, retirado.sesion_id) : undefined
      if (!retirado || !familia || familia.tipo !== 'dispositivo') return { ok: false, motivo: 'desconocido' }
      const gracia = retirado.tipo === 'usado' && familia.anterior_hash === h && !familia.revocada_en &&
        familia.rotado_en !== null && ahora - familia.rotado_en <= GRACIA_REFRESCO_MS
      if (!gracia) return robo(familia)
      const u = vigenteYActiva(familia)
      if (!('id' in u)) return u
      // Reintento dentro de la gracia: el que se entregó (y quizá no llegó) pasa a descartado, y la gracia se gasta.
      const nuevo = secreto()
      retirar(familia.secreto_hash, familia.id, 'descartado')
      ejecutar(ctx.db, 'update sesiones set secreto_hash = ?, anterior_hash = null, ip = coalesce(?, ip) where id = ?', sha256(nuevo), ip ?? null, familia.id)
      return { ok: true, sesion: porIdSesion(ctx, familia.id)!, usuario: u, refresco: nuevo }
    }
    const u = vigenteYActiva(s)
    if (!('id' in u)) return u
    const nuevo = secreto()
    retirar(h, s.id, 'usado')
    ejecutar(ctx.db, 'update sesiones set anterior_hash = ?, secreto_hash = ?, rotado_en = ?, usada_en = ?, ip = coalesce(?, ip) where id = ?', h, sha256(nuevo), ahora, ahora, ip ?? null, s.id)
    if (!u.ultima_vez || ahora - u.ultima_vez > 60_000) ejecutar(ctx.db, 'update usuarios set ultima_vez = ? where id = ?', ahora, u.id)
    return { ok: true, sesion: porIdSesion(ctx, s.id)!, usuario: u, refresco: nuevo }
  })
}

export function cerrarSesion(ctx: Ctx, id: string, motivo: string, o: { usuario?: string; ip?: string | null } = {}) {
  ejecutar(ctx.db, 'update sesiones set revocada_en = ?, motivo = ? where id = ? and revocada_en is null', ctx.ahora(), motivo, id)
  if (o.usuario) anotar(ctx, 'sesion_cerrada', { usuario: o.usuario, ip: o.ip, datos: { sesion: id, motivo } })
}

/** «Cerrar sesión en todos»: todas menos (si se dice) la que lo pide. */
export function cerrarTodas(ctx: Ctx, usuario: string, salvo: string | null, ip?: string | null): number {
  const r = ejecutar(ctx.db, `update sesiones set revocada_en = ?, motivo = 'cerrar todas' where usuario_id = ? and revocada_en is null and id != ?`,
    ctx.ahora(), usuario, salvo ?? '')
  anotar(ctx, 'sesiones_cerradas', { usuario, ip, datos: { cerradas: Number(r.changes) } })
  return Number(r.changes)
}

/** Las sesiones abiertas de una persona, de la más reciente a la más vieja. */
export function sesionesDe(ctx: Ctx, usuario: string): Sesion[] {
  const ahora = ctx.ahora()
  return todos<Sesion>(ctx.db, 'select * from sesiones where usuario_id = ? and revocada_en is null order by usada_en desc', usuario).filter((s) => vigente(s, ahora))
}

/** ¿Es la primera vez que esta cuenta entra desde este navegador? (para avisar por correo). La primera sesión de una
 *  cuenta no avisa: es el alta. Solo para la web: cada Esme que se conecta avisa siempre (lo que dice de sí misma lo
 *  elige quien pide el código, así que no sirve para saber si es nueva).
 *  Se decide con lo que ve el Faro, no con el User-Agent (que lo escribe quien entra): el navegador es conocido si trae
 *  la cookie de un navegador donde ya entraste, o si entra desde la misma red (la IP recortada) que una sesión de antes
 *  y con el mismo navegador (una ventana privada en casa). Quien copia tu User-Agent desde otra red recibe su aviso. */
export function esNavegadorNuevo(ctx: Ctx, usuario: string, actual: Sesion): boolean {
  const antes = todos<Sesion>(ctx.db, 'select * from sesiones where usuario_id = ? and id != ?', usuario, actual.id)
  if (!antes.length) return false
  const web = antes.filter((s) => s.tipo === 'web')
  if (actual.navegador && web.some((s) => s.navegador === actual.navegador)) return false
  const red = redAproximada(actual.ip), huella = familiaDeAgente(actual.agente)
  return !(red && web.some((s) => redAproximada(s.ip) === red && familiaDeAgente(s.agente) === huella))
}

/** La red de una IP, para comparar: 203.0.113.42 → 203.0.113; una IPv6, sus tres primeros grupos. Sin IP, null. */
export function redAproximada(ip: string | null | undefined): string | null {
  const limpia = ip && ip !== 'desconocida' ? ip.replace(/^::ffff:/i, '') : null
  if (!limpia) return null
  if (/^\d+\.\d+\.\d+\.\d+$/.test(limpia)) return limpia.replace(/\.\d+$/, '')
  return limpia.includes(':') ? limpia.toLowerCase().split(':').slice(0, 3).join(':') : limpia
}

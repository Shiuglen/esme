// Entrar desde la app (RFC 8628, Device Authorization Grant). La app pide un código; tú lo confirmas en el navegador,
// donde ya tienes tu sesión, tus passkeys y tu Google; la app sondea y recibe sus tokens. La app nunca ve tu passkey
// ni tu contraseña de Google, y el navegador te enseña qué dispositivo pide entrar y el mismo código que ves en la
// app: si no coinciden, no lo apruebes (§5.4 del RFC: defensa contra el phishing de códigos).
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { codigoDispositivo, hmac, normalizarCodigoDispositivo, secreto, sha256 } from '../nucleo/azar.ts'
import { anotar } from './registro.ts'
import { crearSesionDispositivo, type DatosDispositivo, type Sesion } from './sesiones.ts'
import { porId, type Usuario } from './usuarios.ts'

export const CLIENTES = ['esme-escritorio'] as const
export const VIDA_CODIGO_S = 600
export const INTERVALO_S = 5

export type Pendiente = {
  codigo_hash: string; usuario_codigo_hash: string; cliente: string; nombre: string | null; sistema: string | null; edicion: string | null
  version: string | null; instalacion: string | null; ip: string | null; estado: 'pendiente' | 'aprobado' | 'denegado' | 'canjeado'
  usuario_id: string | null; intervalo: number; ultimo_sondeo: number | null; creado_en: number; expira_en: number
}

const huellaUsuario = (ctx: Ctx, normalizado: string) => hmac(ctx.secreto, `dispositivo:${normalizado}`)
const texto = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : '') || null

export function pedirCodigo(ctx: Ctx, d: { cliente?: unknown } & Record<string, unknown>, ip: string | null) {
  if (!CLIENTES.includes(d.cliente as (typeof CLIENTES)[number])) return null
  const ahora = ctx.ahora()
  ejecutar(ctx.db, 'delete from dispositivos_pendientes where expira_en < ?', ahora - 3_600_000)
  const deviceCode = secreto()
  let userCode = codigoDispositivo()
  // Choque de códigos (1 entre 25.600 millones): se saca otro.
  while (uno(ctx.db, 'select 1 from dispositivos_pendientes where usuario_codigo_hash = ?', huellaUsuario(ctx, userCode.replace('-', '')))) userCode = codigoDispositivo()
  ejecutar(ctx.db, `insert into dispositivos_pendientes (codigo_hash, usuario_codigo_hash, cliente, nombre, sistema, edicion, version, instalacion, ip, intervalo, creado_en, expira_en)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, sha256(deviceCode), huellaUsuario(ctx, userCode.replace('-', '')), String(d.cliente),
  texto(d.nombre, 80), texto(d.sistema, 20), texto(d.edicion, 20), texto(d.version, 40), texto(d.instalacion, 64), ip, INTERVALO_S, ahora, ahora + VIDA_CODIGO_S * 1000)
  return {
    device_code: deviceCode, user_code: userCode,
    verification_uri: `${ctx.config.url}/conectar`, verification_uri_complete: `${ctx.config.url}/conectar?codigo=${userCode}`,
    expires_in: VIDA_CODIGO_S, interval: INTERVALO_S,
  }
}

/** El dispositivo que espera con ese código (para enseñarlo antes de aprobar), o null. */
export function verPendiente(ctx: Ctx, codigo: string): Pendiente | null {
  const n = normalizarCodigoDispositivo(codigo)
  if (!n) return null
  const p = uno<Pendiente>(ctx.db, 'select * from dispositivos_pendientes where usuario_codigo_hash = ?', huellaUsuario(ctx, n))
  return p && p.estado === 'pendiente' && ctx.ahora() < p.expira_en ? p : null
}

export function decidir(ctx: Ctx, codigo: string, u: Usuario, aprobar: boolean, ip: string | null): boolean {
  return enTransaccion(ctx.db, () => {
    const p = verPendiente(ctx, codigo)
    if (!p) return false
    ejecutar(ctx.db, 'update dispositivos_pendientes set estado = ?, usuario_id = ? where codigo_hash = ?', aprobar ? 'aprobado' : 'denegado', u.id, p.codigo_hash)
    if (!aprobar) anotar(ctx, 'dispositivo_denegado', { usuario: u.id, ip, datos: { nombre: p.nombre, sistema: p.sistema } })
    return true
  })
}

export type Sondeo =
  | { estado: 'pendiente' | 'despacio' | 'caducado' | 'denegado' | 'invalido' }
  | { estado: 'aprobado'; usuario: Usuario; sesion: Sesion; refresco: string }

/** Un sondeo de la app. Si llega antes de su intervalo, `slow_down` y el intervalo crece 5 s (RFC 8628 §3.5). */
export function sondear(ctx: Ctx, deviceCode: string, ip: string | null): Sondeo {
  if (typeof deviceCode !== 'string' || deviceCode.length < 20 || deviceCode.length > 100) return { estado: 'invalido' }
  return enTransaccion(ctx.db, () => {
    const p = uno<Pendiente>(ctx.db, 'select * from dispositivos_pendientes where codigo_hash = ?', sha256(deviceCode))
    if (!p || p.estado === 'canjeado') return { estado: 'invalido' as const }
    const ahora = ctx.ahora()
    if (ahora >= p.expira_en) return { estado: 'caducado' as const }
    if (p.estado === 'denegado') { ejecutar(ctx.db, 'delete from dispositivos_pendientes where codigo_hash = ?', p.codigo_hash); return { estado: 'denegado' as const } }
    if (p.ultimo_sondeo && ahora - p.ultimo_sondeo < p.intervalo * 1000) {
      ejecutar(ctx.db, 'update dispositivos_pendientes set intervalo = intervalo + 5, ultimo_sondeo = ? where codigo_hash = ?', ahora, p.codigo_hash)
      return { estado: 'despacio' as const }
    }
    ejecutar(ctx.db, 'update dispositivos_pendientes set ultimo_sondeo = ? where codigo_hash = ?', ahora, p.codigo_hash)
    if (p.estado === 'pendiente') return { estado: 'pendiente' as const }
    const u = p.usuario_id ? porId(ctx, p.usuario_id) : undefined
    if (!u || u.estado !== 'activa') return { estado: 'denegado' as const }
    ejecutar(ctx.db, `update dispositivos_pendientes set estado = 'canjeado' where codigo_hash = ?`, p.codigo_hash)
    const datos: DatosDispositivo = { nombre: p.nombre, sistema: p.sistema, edicion: p.edicion, version: p.version, instalacion: p.instalacion }
    const { sesion, refresco } = crearSesionDispositivo(ctx, u, { ...datos, ip })
    return { estado: 'aprobado' as const, usuario: u, sesion, refresco }
  })
}

// Entrar desde la app (RFC 8628, Device Authorization Grant). La app pide un código; tú lo confirmas en el navegador,
// donde ya tienes tu sesión, tus passkeys y tu Google; la app sondea y recibe sus tokens. La app nunca ve tu passkey
// ni tu contraseña de Google, y el navegador te enseña qué dispositivo pide entrar y el mismo código que ves en la
// app: si no coinciden, no lo apruebes (§5.4 del RFC: defensa contra el phishing de códigos).
// Un código que llega en un enlace no basta para aprobar: la persona lo escribe ella misma, tal como lo ve en su Esme,
// y solo la sesión web que lo escribió puede aprobarlo. Así un enlace de otro (o un «siguiente» tras entrar) no lleva a
// nadie a aprobar el equipo de otra persona con un clic. Lo que el equipo dice de sí mismo (edición, sistema y versión)
// solo vale si Esme lo conoce: no se enseña como dato un texto que escribió quien pide el código.
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { codigoDispositivo, hmac, normalizarCodigoDispositivo, secreto, sha256 } from '../nucleo/azar.ts'
import { PRODUCTOS, SISTEMAS } from '../nucleo/manifiesto.ts'
import { leerSemver } from '../nucleo/semver.ts'
import { anotar } from './registro.ts'
import { crearSesionDispositivo, leerSesionPorId, type DatosDispositivo, type Sesion } from './sesiones.ts'
import type { Usuario } from './usuarios.ts'

export const CLIENTES = ['esme-escritorio'] as const
export const VIDA_CODIGO_S = 600
export const INTERVALO_S = 5

export type Pendiente = {
  codigo_hash: string; usuario_codigo_hash: string; cliente: string; nombre: string | null; sistema: string | null; edicion: string | null
  version: string | null; instalacion: string | null; ip: string | null; estado: 'pendiente' | 'aprobado' | 'denegado' | 'canjeado'
  usuario_id: string | null; intervalo: number; ultimo_sondeo: number | null; creado_en: number; expira_en: number
  /** La sesión web que escribió el código: la única que puede aprobarlo. */
  escrito_por: string | null
  /** Por qué se anuló lo aprobado ('sesion-cerrada'), o null si se rechazó en el navegador. */
  motivo: string | null
}

const huellaUsuario = (ctx: Ctx, normalizado: string) => hmac(ctx.secreto, `dispositivo:${normalizado}`)
/** Un texto que manda el equipo, sin lo invisible: controles (también los C1), caracteres de formato (los bidi, que dan
 *  la vuelta a lo que se lee, los de anchura cero, el guion blando…) y separadores de línea. Lo que se enseña es lo que
 *  hay. */
const texto = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, n) : '') || null

/** Lo más largo que puede ser el pre-release de una versión de Esme. Las de Esme Dev que hace la CI son
 *  «-dev.<fecha>.<número de ejecución>» (.github/workflows/versiones.yml): caben hasta con 7 cifras; una frase, no. */
export const PRE_RELEASE_MAXIMO = 20

/** Si es una versión que puede llevar una Esme: semver sin «+…» y con un pre-release corto. */
export function versionDeEsme(v: string): boolean {
  if (!leerSemver(v) || v.includes('+')) return false
  const guion = v.indexOf('-')
  return guion < 0 || v.length - guion - 1 <= PRE_RELEASE_MAXIMO
}

/** Lo que el equipo dice de sí mismo, si Esme no lo conoce (una edición, un sistema o una versión inventados), o null.
 *  El nombre es libre: la página lo enseña como lo que el equipo «dice llamarse». */
export function problemaDeDatos(d: { edicion?: string | null; sistema?: string | null; version?: string | null }): string | null {
  if (d.edicion != null && !(PRODUCTOS as readonly string[]).includes(d.edicion)) return 'Esa edición de Esme no existe.'
  if (d.sistema != null && !(SISTEMAS as readonly string[]).includes(d.sistema)) return 'Esme no se publica para ese sistema: no se puede conectar desde él.'
  if (d.version != null && !versionDeEsme(d.version)) return 'La versión que manda Esme no es válida.'
  return null
}

/** Lo que el equipo dice de sí mismo, limpio y recortado (lo usan el código de dispositivo y la entrada con un clic). */
export const datosDelEquipo = (d: Record<string, unknown>) =>
  ({ nombre: texto(d.nombre, 80), sistema: texto(d.sistema, 20), edicion: texto(d.edicion, 20), version: texto(d.version, 40), instalacion: texto(d.instalacion, 64) })

export type CodigoPedido = { device_code: string; user_code: string; verification_uri: string; verification_uri_complete: string; expires_in: number; interval: number }

export function pedirCodigo(ctx: Ctx, d: { cliente?: unknown } & Record<string, unknown>, ip: string | null): CodigoPedido | { problema: string } {
  if (!CLIENTES.includes(d.cliente as (typeof CLIENTES)[number])) return { problema: 'Cliente desconocido.' }
  const datos = datosDelEquipo(d)
  const problema = problemaDeDatos(datos)
  if (problema) return { problema }
  const ahora = ctx.ahora()
  ejecutar(ctx.db, 'delete from dispositivos_pendientes where expira_en < ?', ahora - 3_600_000)
  const deviceCode = secreto()
  let userCode = codigoDispositivo()
  // Choque de códigos (1 entre 25.600 millones): se saca otro.
  while (uno(ctx.db, 'select 1 from dispositivos_pendientes where usuario_codigo_hash = ?', huellaUsuario(ctx, userCode.replace('-', '')))) userCode = codigoDispositivo()
  ejecutar(ctx.db, `insert into dispositivos_pendientes (codigo_hash, usuario_codigo_hash, cliente, nombre, sistema, edicion, version, instalacion, ip, intervalo, creado_en, expira_en)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, sha256(deviceCode), huellaUsuario(ctx, userCode.replace('-', '')), String(d.cliente),
  datos.nombre, datos.sistema, datos.edicion, datos.version, datos.instalacion, ip, INTERVALO_S, ahora, ahora + VIDA_CODIGO_S * 1000)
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

/** La persona ha escrito el código en su navegador (no ha llegado en un enlace): se apunta qué sesión lo escribió. */
export function escribirCodigo(ctx: Ctx, codigo: string, sesion: string): Pendiente | null {
  return enTransaccion(ctx.db, () => {
    const p = verPendiente(ctx, codigo)
    if (!p) return null
    ejecutar(ctx.db, 'update dispositivos_pendientes set escrito_por = ? where codigo_hash = ?', sesion, p.codigo_hash)
    return { ...p, escrito_por: sesion }
  })
}

/** Aprobar exige que esta sesión haya escrito el código y que el equipo no diga ser algo que Esme no conoce.
 *  Rechazar, no: rechazar un código de otro no hace daño a nadie. */
export function decidir(ctx: Ctx, codigo: string, u: Usuario, aprobar: boolean, ip: string | null, sesion: string): 'hecho' | 'no-vale' | 'sin-escribir' | 'desconocido' {
  return enTransaccion(ctx.db, () => {
    const p = verPendiente(ctx, codigo)
    if (!p) return 'no-vale'
    if (aprobar && p.escrito_por !== sesion) return 'sin-escribir'
    if (aprobar && problemaDeDatos(p)) return 'desconocido'
    ejecutar(ctx.db, 'update dispositivos_pendientes set estado = ?, usuario_id = ? where codigo_hash = ?', aprobar ? 'aprobado' : 'denegado', u.id, p.codigo_hash)
    if (!aprobar) anotar(ctx, 'dispositivo_denegado', { usuario: u.id, ip, datos: { nombre: p.nombre, sistema: p.sistema } })
    return 'hecho'
  })
}

export type Sondeo =
  | { estado: 'pendiente' | 'despacio' | 'caducado' | 'denegado' | 'anulado' | 'invalido' }
  | { estado: 'aprobado'; usuario: Usuario; sesion: Sesion; refresco: string }

/** Un sondeo de la app. Si llega antes de su intervalo, `slow_down` y el intervalo crece 5 s (RFC 8628 §3.5). */
export function sondear(ctx: Ctx, deviceCode: string, ip: string | null): Sondeo {
  if (typeof deviceCode !== 'string' || deviceCode.length < 20 || deviceCode.length > 100) return { estado: 'invalido' }
  return enTransaccion(ctx.db, () => {
    const p = uno<Pendiente>(ctx.db, 'select * from dispositivos_pendientes where codigo_hash = ?', sha256(deviceCode))
    if (!p || p.estado === 'canjeado') return { estado: 'invalido' as const }
    const ahora = ctx.ahora()
    if (ahora >= p.expira_en) return { estado: 'caducado' as const }
    if (p.estado === 'denegado') {
      ejecutar(ctx.db, 'delete from dispositivos_pendientes where codigo_hash = ?', p.codigo_hash)
      return { estado: p.motivo === 'sesion-cerrada' ? 'anulado' as const : 'denegado' as const }
    }
    if (p.ultimo_sondeo && ahora - p.ultimo_sondeo < p.intervalo * 1000) {
      ejecutar(ctx.db, 'update dispositivos_pendientes set intervalo = intervalo + 5, ultimo_sondeo = ? where codigo_hash = ?', ahora, p.codigo_hash)
      return { estado: 'despacio' as const }
    }
    ejecutar(ctx.db, 'update dispositivos_pendientes set ultimo_sondeo = ? where codigo_hash = ?', ahora, p.codigo_hash)
    if (p.estado === 'pendiente') return { estado: 'pendiente' as const }
    // Lo aprobado vale lo que la sesión web que lo aprobó: si se cerró (salir, cerrarla desde otra, «cerrar en todos»,
    // suspender la cuenta) o la cuenta no está activa, se anula aquí mismo, y no revive si la cuenta vuelve a estarlo.
    // Se apunta por qué: la persona dijo que sí, y la app no le puede contar que dijo que no.
    const quien = p.escrito_por ? leerSesionPorId(ctx, p.escrito_por) : null
    if (!quien || quien.usuario.id !== p.usuario_id) {
      ejecutar(ctx.db, `update dispositivos_pendientes set estado = 'denegado', motivo = 'sesion-cerrada' where codigo_hash = ?`, p.codigo_hash)
      return { estado: 'anulado' as const }
    }
    const u = quien.usuario
    ejecutar(ctx.db, `update dispositivos_pendientes set estado = 'canjeado' where codigo_hash = ?`, p.codigo_hash)
    const datos: DatosDispositivo = { nombre: p.nombre, sistema: p.sistema, edicion: p.edicion, version: p.version, instalacion: p.instalacion }
    const { sesion, refresco } = crearSesionDispositivo(ctx, u, { ...datos, ip })
    return { estado: 'aprobado' as const, usuario: u, sesion, refresco }
  })
}

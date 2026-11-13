// Entrar desde la app con un clic, como en Claude: código de autorización con PKCE (RFC 7636) para apps nativas, con la
// vuelta a un puerto de este mismo equipo (RFC 8252 §7.3) y la petición mandada por detrás (PAR, RFC 9126).
// 1. La app manda por detrás lo que pide: adónde volver, su reto PKCE, su estado y lo que dice de sí misma. Recibe una
//    referencia opaca, y la dirección que abre en el navegador solo lleva esa referencia: cabe en «siguiente» si hay que
//    entrar antes, y nadie puede cambiar en ella adónde vuelve el código.
// 2. En el navegador, la persona (que entra si hace falta) ve qué Esme pide entrar y la aprueba. Aprobar pide el modo
//    seguro, como conectar con un código: se le da a un equipo una sesión de un año.
// 3. El Faro manda el navegador a http://127.0.0.1:<puerto>/esme/vuelta con un código de un solo uso que vale 60 s. Ese
//    código solo llega a este mismo equipo y, sin el secreto PKCE que guarda la app, no sirve: por eso aquí no hace falta
//    escribir nada. Con el código de dispositivo es al revés: el código puede ser de otra persona, y se escribe a mano.
// 4. La app lo canjea en /v1/token con su secreto y recibe sus tokens, como con el código de dispositivo. Lo aprobado vale
//    lo que la sesión web que lo aprobó: si se cerró antes del canje, no hay tokens.
import { createHash } from 'node:crypto'
import type { Ctx } from '../contexto.ts'
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import { igualSeguro, secreto, sha256 } from '../nucleo/azar.ts'
import { CLIENTES, datosDelEquipo, problemaDeDatos } from './dispositivo.ts'
import { anotar } from './registro.ts'
import { cerrarSesion, crearSesionDispositivo, leerSesionPorId, type Sesion } from './sesiones.ts'
import type { Usuario } from './usuarios.ts'

export const VIDA_PEDIDO_S = 600
export const VIDA_CODIGO_AUTORIZACION_S = 60
export const PREFIJO_REFERENCIA = 'urn:ietf:params:oauth:request_uri:'
export const RUTA_VUELTA = '/esme/vuelta'

/** Un puerto alto de 127.0.0.1 y la ruta fija, escrito tal cual: nada de localhost (puede no resolver a este equipo,
 *  RFC 8252 §8.3), ni otra IP, ni usuario, consulta o fragmento. Se compara el texto, no una URL ya normalizada: así
 *  «http://127.1:…» o «HTTP://…» no pasan por lo que no son. */
export function vueltaValida(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/esme\/vuelta$/.exec(v)
  return m && Number(m[1]) >= 1024 && Number(m[1]) <= 65535 ? v : null
}
const ESTADO = /^[A-Za-z0-9._~-]{16,128}$/
const RETO = /^[A-Za-z0-9_-]{43}$/          // base64url de un SHA-256
const VERIFICADOR = /^[A-Za-z0-9._~-]{43,128}$/  // RFC 7636 §4.1

export type Autorizacion = {
  pedido_hash: string; codigo_hash: string | null; cliente: string; vuelta: string; reto: string; estado_app: string
  nombre: string | null; sistema: string | null; edicion: string | null; version: string | null; instalacion: string | null; ip: string | null
  estado: 'pedida' | 'aprobada' | 'denegada' | 'canjeada'; usuario_id: string | null; aprobada_por: string | null; sesion_id: string | null
  creada_en: number; expira_en: number
}

/** La referencia de la dirección que abre la app, o null si no tiene su forma. */
function idDeReferencia(referencia: unknown): string | null {
  if (typeof referencia !== 'string' || !referencia.startsWith(PREFIJO_REFERENCIA)) return null
  const id = referencia.slice(PREFIJO_REFERENCIA.length)
  return /^[A-Za-z0-9_-]{43}$/.test(id) ? id : null
}

export type Pedido = { request_uri: string; expires_in: number }

/** La app pide entrar (por detrás, sin cookies). Lo que no tiene su forma se rechaza aquí, antes de abrir el navegador. */
export function pedirAutorizacion(ctx: Ctx, d: Record<string, unknown>, ip: string | null): Pedido | { problema: string } {
  if (!CLIENTES.includes(d.client_id as (typeof CLIENTES)[number])) return { problema: 'Cliente desconocido.' }
  const vuelta = vueltaValida(d.redirect_uri)
  if (!vuelta) return { problema: `La vuelta tiene que ser http://127.0.0.1:<puerto>${RUTA_VUELTA}.` }
  if (d.code_challenge_method !== 'S256') return { problema: 'El reto PKCE tiene que ser S256.' }
  if (typeof d.code_challenge !== 'string' || !RETO.test(d.code_challenge)) return { problema: 'Falta el reto PKCE o no tiene su forma.' }
  if (typeof d.state !== 'string' || !ESTADO.test(d.state)) return { problema: 'Falta el estado o no tiene su forma.' }
  const datos = datosDelEquipo(d)
  const problema = problemaDeDatos(datos)
  if (problema) return { problema }
  const ahora = ctx.ahora(), id = secreto()
  ejecutar(ctx.db, 'delete from autorizaciones where expira_en < ?', ahora - 3_600_000)
  ejecutar(ctx.db, `insert into autorizaciones (pedido_hash, cliente, vuelta, reto, estado_app, nombre, sistema, edicion, version, instalacion, ip, creada_en, expira_en)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, sha256(id), String(d.client_id), vuelta, d.code_challenge, d.state,
  datos.nombre, datos.sistema, datos.edicion, datos.version, datos.instalacion, ip, ahora, ahora + VIDA_PEDIDO_S * 1000)
  return { request_uri: `${PREFIJO_REFERENCIA}${id}`, expires_in: VIDA_PEDIDO_S }
}

/** La petición que espera con esa referencia (para enseñarla antes de aprobar), o null: no existe, ya se decidió o
 *  caducó. La referencia vale una vez (RFC 9126 §4). */
export function verAutorizacion(ctx: Ctx, cliente: unknown, referencia: unknown): Autorizacion | null {
  const id = idDeReferencia(referencia)
  if (!id) return null
  const a = uno<Autorizacion>(ctx.db, 'select * from autorizaciones where pedido_hash = ?', sha256(id))
  return a && a.cliente === cliente && a.estado === 'pedida' && ctx.ahora() < a.expira_en ? a : null
}

/** Adónde vuelve el navegador, con el código (si se aprueba) o con access_denied. Lleva siempre el estado de la app y
 *  quién lo emite (iss, RFC 9207): la app comprueba las dos cosas. */
export function decidirAutorizacion(ctx: Ctx, cliente: unknown, referencia: unknown, u: Usuario, aprobar: boolean, ip: string | null, sesionWeb: string):
  { vuelta: string } | 'no-vale' | 'desconocido' {
  return enTransaccion(ctx.db, () => {
    const a = verAutorizacion(ctx, cliente, referencia)
    if (!a) return 'no-vale' as const
    if (aprobar && problemaDeDatos(a)) return 'desconocido' as const
    const comun = `state=${encodeURIComponent(a.estado_app)}&iss=${encodeURIComponent(ctx.config.url)}`
    if (!aprobar) {
      ejecutar(ctx.db, `update autorizaciones set estado = 'denegada', usuario_id = ? where pedido_hash = ?`, u.id, a.pedido_hash)
      anotar(ctx, 'dispositivo_denegado', { usuario: u.id, ip, datos: { nombre: a.nombre, sistema: a.sistema } })
      return { vuelta: `${a.vuelta}?error=access_denied&${comun}` }
    }
    const codigo = secreto()
    ejecutar(ctx.db, `update autorizaciones set estado = 'aprobada', codigo_hash = ?, usuario_id = ?, aprobada_por = ?, expira_en = ? where pedido_hash = ?`,
      sha256(codigo), u.id, sesionWeb, ctx.ahora() + VIDA_CODIGO_AUTORIZACION_S * 1000, a.pedido_hash)
    return { vuelta: `${a.vuelta}?code=${codigo}&${comun}` }
  })
}

const s256 = (verificador: string) => createHash('sha256').update(verificador, 'ascii').digest('base64url')

export type Canje =
  | { ok: true; usuario: Usuario; sesion: Sesion; refresco: string }
  | { ok: false; error: 'invalid_request' | 'invalid_grant' | 'invalid_client'; mensaje: string }

/** La app canjea el código con su secreto. Un intento que no casa (otra vuelta, otro secreto, otro cliente) quema el
 *  código: el que lo robe no tiene más de una oportunidad, y la app vuelve a empezar. Si el código ya se canjeó, la
 *  sesión que dio se cierra (RFC 6749 §4.1.2): alguien más lo tenía. */
export function canjearCodigo(ctx: Ctx, b: Record<string, unknown>, ip: string | null): Canje {
  if (!CLIENTES.includes(b.client_id as (typeof CLIENTES)[number])) return { ok: false, error: 'invalid_client', mensaje: 'Cliente desconocido.' }
  const codigo = typeof b.code === 'string' ? b.code : '', verificador = typeof b.code_verifier === 'string' ? b.code_verifier : ''
  if (codigo.length < 20 || codigo.length > 100 || !VERIFICADOR.test(verificador)) return { ok: false, error: 'invalid_request', mensaje: 'Faltan el código o el verificador PKCE, o no tienen su forma.' }
  const no = (mensaje: string): Canje => ({ ok: false, error: 'invalid_grant', mensaje })
  return enTransaccion(ctx.db, () => {
    const a = uno<Autorizacion>(ctx.db, 'select * from autorizaciones where codigo_hash = ?', sha256(codigo))
    if (!a) return no('Ese código no vale.')
    const quemar = () => ejecutar(ctx.db, `update autorizaciones set estado = 'denegada' where pedido_hash = ?`, a.pedido_hash)
    if (a.estado === 'canjeada') {
      quemar()
      if (a.sesion_id) cerrarSesion(ctx, a.sesion_id, 'código de entrada usado dos veces', { usuario: a.usuario_id ?? undefined, ip })
      return no('Ese código ya se había usado: por seguridad, la sesión que dio se ha cerrado. Vuelve a entrar desde Esme.')
    }
    if (a.estado !== 'aprobada') return no('Ese código no vale.')
    if (ctx.ahora() >= a.expira_en) { quemar(); return no('El código caducó (dura un minuto). Vuelve a entrar desde Esme.') }
    if (a.cliente !== b.client_id || a.vuelta !== b.redirect_uri || !igualSeguro(s256(verificador), a.reto)) {
      quemar()
      return no('Ese código no es de esta petición.')
    }
    // Lo aprobado vale lo que la sesión web que lo aprobó: si se cerró (salir, cerrarla desde otra, «cerrar en todos»,
    // quitar los accesos) o la cuenta no está activa, no hay tokens.
    const quien = a.aprobada_por ? leerSesionPorId(ctx, a.aprobada_por) : null
    if (!quien || quien.usuario.id !== a.usuario_id) { quemar(); return no('La sesión del navegador que lo aprobó ya no está abierta. Vuelve a entrar desde Esme.') }
    const { sesion, refresco } = crearSesionDispositivo(ctx, quien.usuario, { nombre: a.nombre, sistema: a.sistema, edicion: a.edicion, version: a.version, instalacion: a.instalacion, ip })
    ejecutar(ctx.db, `update autorizaciones set estado = 'canjeada', sesion_id = ? where pedido_hash = ?`, sesion.id, a.pedido_hash)
    return { ok: true, usuario: quien.usuario, sesion, refresco }
  })
}

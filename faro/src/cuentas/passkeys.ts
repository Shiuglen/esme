// Las passkeys (WebAuthn) con SimpleWebAuthn, que hace la parte delicada (CBOR, COSE, firmas). Credenciales
// detectables (se entra sin escribir el correo) y verificación del usuario obligatoria (huella, cara o PIN). Cada
// reto vive en una «ceremonia» de 5 minutos y de un solo uso, atada a la cookie de ese navegador.
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import { nombreLimpio } from '../nucleo/texto.ts'
import { anotar } from './registro.ts'
import { porId, type Usuario } from './usuarios.ts'

/** Lo que vive una ceremonia: la de una passkey, 5 minutos (lo que tarda una huella). Las que esperan a la persona fuera
 *  del Faro (abrir el buzón nuevo y copiar el código; Google, Apple o GitHub, con su alta o su segundo factor) viven
 *  10, como el código para entrar. Su cookie y lo que se le dice a la persona salen de aquí. */
export const VIDA_CEREMONIA_MS = 5 * 60_000
export const VIDA_CEREMONIA_FUERA_MS = 10 * 60_000
export type Passkey = {
  id: string; usuario_id: string; clave_publica: Uint8Array; contador: number; transportes: string; tipo_dispositivo: string | null
  respaldada: number; aaguid: string | null; nombre: string; creada_en: number; usada_en: number | null
}
type Ceremonia = { id: string; tipo: string; reto: string; usuario_id: string | null; datos: string; expira_en: number }

export function crearCeremonia(ctx: Ctx, tipo: string, reto: string, usuario: string | null, datos: Record<string, unknown> = {}, vidaMs = VIDA_CEREMONIA_MS): string {
  const id = nuevoId('c'), ahora = ctx.ahora()
  ejecutar(ctx.db, 'delete from ceremonias where expira_en < ?', ahora)
  ejecutar(ctx.db, 'insert into ceremonias (id, tipo, reto, usuario_id, datos, expira_en) values (?, ?, ?, ?, ?, ?)', id, tipo, reto, usuario, JSON.stringify(datos), ahora + vidaMs)
  return id
}

/** Saca la ceremonia y la borra: un reto no se puede usar dos veces, ni aunque falle la primera. */
export function gastarCeremonia(ctx: Ctx, id: string | undefined | null, tipo: string): (Ceremonia & { datosObj: Record<string, unknown> }) | null {
  const g = gastarCeremoniaSi(ctx, id, tipo, () => true)
  return g === 'no-casa' ? null : g
}

/** Como gastarCeremonia, pero solo si `casa` la reconoce (el `state` de OAuth). Si no casa, la deja viva: una petición
 *  que no sabe el reto no es de esta ceremonia, y no puede cortar la entrada que está en curso en este navegador. Una
 *  ceremonia de otro tipo tampoco es de esta petición (la vuelta de GitHub con la cookie de una entrada con Google):
 *  se deja como estaba. */
export function gastarCeremoniaSi(ctx: Ctx, id: string | undefined | null, tipo: string, casa: (c: Ceremonia) => boolean): (Ceremonia & { datosObj: Record<string, unknown> }) | 'no-casa' | null {
  if (!id) return null
  return enTransaccion(ctx.db, () => {
    const c = uno<Ceremonia>(ctx.db, 'select * from ceremonias where id = ?', id)
    if (c && c.tipo !== tipo) return 'no-casa'
    const viva = !!c && ctx.ahora() < c.expira_en
    if (viva && !casa(c)) return 'no-casa'
    if (c) ejecutar(ctx.db, 'delete from ceremonias where id = ?', id)
    if (!c || !viva) return null
    return { ...c, datosObj: JSON.parse(c.datos) as Record<string, unknown> }
  })
}

export const passkeysDe = (ctx: Ctx, usuario: string) => todos<Passkey>(ctx.db, 'select * from passkeys where usuario_id = ? order by creada_en', usuario)

const transportes = (p: Passkey) => JSON.parse(p.transportes) as ('ble' | 'cable' | 'hybrid' | 'internal' | 'nfc' | 'smart-card' | 'usb')[]

export async function opcionesRegistro(ctx: Ctx, u: Usuario) {
  const opciones = await generateRegistrationOptions({
    rpName: ctx.config.nombre, rpID: ctx.config.rpId, userName: u.correo, userDisplayName: u.nombre || u.correo,
    userID: new TextEncoder().encode(u.id), attestationType: 'none',
    excludeCredentials: passkeysDe(ctx, u.id).map((p) => ({ id: p.id, transports: transportes(p) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  return { opciones, ceremonia: crearCeremonia(ctx, 'passkey-registro', opciones.challenge, u.id) }
}

/** `sinCeremonia`: no había una ceremonia viva (nadie pidió las opciones): no es un intento de entrar, es ruido. */
export type Resultado<T> = { ok: true } & T | { ok: false; motivo: string; desconocida?: true; sinCeremonia?: true }

export async function registrar(ctx: Ctx, u: Usuario, ceremonia: string | undefined, respuesta: RegistrationResponseJSON, nombre: string, ip?: string | null): Promise<Resultado<{ passkey: Passkey }>> {
  const c = gastarCeremonia(ctx, ceremonia, 'passkey-registro')
  if (!c || c.usuario_id !== u.id) return { ok: false, motivo: 'La petición caducó. Vuelve a intentarlo.' }
  let v
  try {
    v = await verifyRegistrationResponse({ response: respuesta, expectedChallenge: c.reto, expectedOrigin: ctx.config.origen, expectedRPID: ctx.config.rpId, requireUserVerification: true })
  } catch (e) {
    return { ok: false, motivo: `La passkey no se pudo comprobar: ${e instanceof Error ? e.message : String(e)}` }
  }
  if (!v.verified) return { ok: false, motivo: 'La passkey no se pudo comprobar.' }
  const cred = v.registrationInfo.credential
  if (uno(ctx.db, 'select 1 from passkeys where id = ?', cred.id)) return { ok: false, motivo: 'Esa passkey ya está en una cuenta.' }
  const limpio = nombreLimpio(nombre) || 'Passkey'
  ejecutar(ctx.db, `insert into passkeys (id, usuario_id, clave_publica, contador, transportes, tipo_dispositivo, respaldada, aaguid, nombre, creada_en)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, cred.id, u.id, cred.publicKey, cred.counter, JSON.stringify(cred.transports ?? []),
  v.registrationInfo.credentialDeviceType, v.registrationInfo.credentialBackedUp ? 1 : 0, v.registrationInfo.aaguid, limpio, ctx.ahora())
  // El id va en el evento para saber luego desde dónde se añadió cada passkey (al sacar a alguien que no debía estar).
  anotar(ctx, 'passkey_anadida', { usuario: u.id, ip, datos: { nombre: limpio, id: cred.id } })
  return { ok: true, passkey: uno<Passkey>(ctx.db, 'select * from passkeys where id = ?', cred.id)! }
}

export async function opcionesEntrada(ctx: Ctx) {
  const opciones = await generateAuthenticationOptions({ rpID: ctx.config.rpId, userVerification: 'required', allowCredentials: [] })
  return { opciones, ceremonia: crearCeremonia(ctx, 'passkey-entrada', opciones.challenge, null) }
}

/** Entrar (o reautenticarse, con `usuarioEsperado`) con una passkey. */
export async function entrar(ctx: Ctx, ceremonia: string | undefined, respuesta: AuthenticationResponseJSON, usuarioEsperado?: string): Promise<Resultado<{ usuario: Usuario }>> {
  const c = gastarCeremonia(ctx, ceremonia, 'passkey-entrada')
  if (!c) return { ok: false, motivo: 'La petición caducó. Vuelve a intentarlo.', sinCeremonia: true }
  const p = typeof respuesta?.id === 'string' ? uno<Passkey>(ctx.db, 'select * from passkeys where id = ?', respuesta.id) : undefined
  // desconocida: la página pide al navegador que la olvide (Signal API), para que no la vuelva a ofrecer.
  if (!p) return { ok: false, motivo: 'Esa passkey no es de ninguna cuenta de aquí. Entra con tu correo y añádela.', desconocida: true }
  if (usuarioEsperado && p.usuario_id !== usuarioEsperado) return { ok: false, motivo: 'Esa passkey es de otra cuenta.' }
  let v
  try {
    v = await verifyAuthenticationResponse({
      response: respuesta, expectedChallenge: c.reto, expectedOrigin: ctx.config.origen, expectedRPID: ctx.config.rpId,
      credential: { id: p.id, publicKey: new Uint8Array(p.clave_publica), counter: p.contador, transports: transportes(p) },
      requireUserVerification: true,
    })
  } catch (e) {
    return { ok: false, motivo: `La passkey no se pudo comprobar: ${e instanceof Error ? e.message : String(e)}` }
  }
  if (!v.verified) return { ok: false, motivo: 'La passkey no se pudo comprobar.' }
  const u = porId(ctx, p.usuario_id)
  if (!u) return { ok: false, motivo: 'Esa cuenta ya no existe.' }
  if (u.estado !== 'activa') return { ok: false, motivo: 'Tu cuenta está suspendida.' }
  ejecutar(ctx.db, 'update passkeys set contador = ?, usada_en = ?, respaldada = ? where id = ?', v.authenticationInfo.newCounter, ctx.ahora(), v.authenticationInfo.credentialBackedUp ? 1 : 0, p.id)
  return { ok: true, usuario: u }
}

/** Cambia el nombre de una passkey de esa cuenta y lo deja en el registro, con el nombre de antes y el de ahora: el
 *  nombre es lo que mira la persona para saber cuáles son suyas, así que no se puede cambiar sin rastro. `vacio`: el
 *  nombre no tenía nada que se vea (no cambia nada); `igual`: ya se llamaba así (no se anota). */
export function renombrar(ctx: Ctx, usuario: string, id: string, nombre: string, ip?: string | null): 'cambiado' | 'igual' | 'vacio' | 'no-existe' {
  const limpio = nombreLimpio(nombre)
  if (!limpio) return 'vacio'
  return enTransaccion(ctx.db, () => {
    const p = uno<Passkey>(ctx.db, 'select * from passkeys where id = ? and usuario_id = ?', id, usuario)
    if (!p) return 'no-existe'
    if (p.nombre === limpio) return 'igual'
    ejecutar(ctx.db, 'update passkeys set nombre = ? where id = ?', limpio, id)
    anotar(ctx, 'passkey_renombrada', { usuario, ip, datos: { id, de: nombreLimpio(p.nombre), a: limpio } })
    return 'cambiado'
  })
}

export function borrar(ctx: Ctx, usuario: string, id: string, ip?: string | null): boolean {
  const p = uno<Passkey>(ctx.db, 'select * from passkeys where id = ? and usuario_id = ?', id, usuario)
  if (!p) return false
  ejecutar(ctx.db, 'delete from passkeys where id = ?', id)
  anotar(ctx, 'passkey_borrada', { usuario, ip, datos: { nombre: p.nombre } })
  return true
}

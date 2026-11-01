// Los tokens de acceso de la app: JWT firmados con Ed25519 (EdDSA), de 10 minutos. Cualquier servicio de Esme (la
// mente de equipo, el relevo de sesiones, la Tienda) puede comprobarlos solo con /.well-known/jwks.json, sin
// preguntar al Faro. El Faro, además, mira en cada petición que la sesión (`sid`) siga abierta.
// Quien lea la llave privada de la base podría fabricar tokens: por eso rotarla los corta en lo que vive un token (o al
// momento, si se rota por comprometida), ningún token vale más de 10 minutos, y la privada no viaja en las copias.
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT, type JWK, type KeyObject } from 'jose'
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import type { Sesion } from './sesiones.ts'
import { canalesDe, type Usuario } from './usuarios.ts'

export const DURACION_ACCESO_S = 600
export const AUDIENCIA = 'esme'
/** El margen para relojes desajustados. */
const TOLERANCIA_S = 30
/** Lo que vale una llave después de retirarla: lo que puede vivir un token que firmó justo antes. */
export const VIDA_LLAVE_RETIRADA_MS = (DURACION_ACCESO_S + TOLERANCIA_S) * 1000
type Llave = { kid: string; privada: string; publica: string; creada_en: number; retirada_en: number | null }
const cache = new WeakMap<Ctx, Map<string, { firmar?: CryptoKey | KeyObject; comprobar: CryptoKey | KeyObject }>>()

/** La llave con la que se firma ahora. Si no hay (la primera vez, o un Faro restaurado de una copia, que no lleva la
 *  privada), se crea. Se llama también al arrancar. */
export function asegurarLlave(ctx: Ctx): Llave {
  const hay = uno<Llave>(ctx.db, `select * from llaves_jwt where retirada_en is null and privada != '' order by creada_en desc limit 1`)
  if (hay) return hay
  return rotarLlave(ctx)
}

/** Crea una llave nueva y retira las anteriores. La privada de una retirada ya no firma nada: sale de la base. La
 *  pública vale lo que viven los tokens que firmó (`VIDA_LLAVE_RETIRADA_MS`). Con `comprometida`, las anteriores se
 *  borran al momento y sus tokens dejan de valer ya: la app renueva el suyo con el refresco, sin que nadie lo note. */
export function rotarLlave(ctx: Ctx, o: { comprometida?: boolean } = {}): Llave {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const kid = nuevoId('k').slice(2)
  const privada = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const publica = publicKey.export({ type: 'spki', format: 'pem' }) as string
  const nueva = enTransaccion(ctx.db, () => {
    if (o.comprometida) ejecutar(ctx.db, 'delete from llaves_jwt')
    else ejecutar(ctx.db, `update llaves_jwt set retirada_en = coalesce(retirada_en, ?), privada = '' where retirada_en is null or privada != ''`, ctx.ahora())
    ejecutar(ctx.db, 'insert into llaves_jwt (kid, privada, publica, creada_en) values (?, ?, ?, ?)', kid, privada, publica, ctx.ahora())
    return uno<Llave>(ctx.db, 'select * from llaves_jwt where kid = ?', kid)!
  })
  // La base borra con ceros (secure_delete, en abrirBase), pero el WAL guarda las versiones de antes de cada página
  // hasta que se vacía: se pasa a la base y se deja en cero bytes, para que la privada vieja no se quede ahí. Dentro de
  // otra transacción no se puede: entonces lo hará el siguiente checkpoint de SQLite.
  try { ctx.db.exec('pragma wal_checkpoint(truncate)') } catch { /* se vaciará en el siguiente checkpoint */ }
  return nueva
}

async function importada(ctx: Ctx, l: Llave) {
  let m = cache.get(ctx)
  if (!m) { m = new Map(); cache.set(ctx, m) }
  let k = m.get(l.kid)
  if (!k) {
    k = { firmar: l.privada ? await importPKCS8(l.privada, 'EdDSA') : undefined, comprobar: await importSPKI(l.publica, 'EdDSA') }
    m.set(l.kid, k)
  }
  return k
}

export type Acceso = { sub: string; sid: string; papel: string; plan: string; canales: { producto: string; canal: string }[] }

export async function emitirAcceso(ctx: Ctx, u: Usuario, s: Sesion): Promise<string> {
  const l = asegurarLlave(ctx)
  const k = await importada(ctx, l)
  const ahora = Math.floor(ctx.ahora() / 1000)
  return new SignJWT({ sid: s.id, papel: u.papel, plan: u.plan, canales: canalesDe(u.papel) })
    .setProtectedHeader({ alg: 'EdDSA', kid: l.kid, typ: 'at+jwt' })
    .setIssuer(ctx.config.url).setAudience(AUDIENCIA).setSubject(u.id)
    .setIssuedAt(ahora).setExpirationTime(ahora + DURACION_ACCESO_S).setJti(randomUUID())
    .sign(k.firmar!)
}

/** Comprueba firma, emisor, audiencia y caducidad, y que el token tenga la forma de los que firma el Faro: emitido en
 *  el pasado, después de crear su llave, con 10 minutos de vida como mucho, y con una llave vigente o retirada hace
 *  menos de lo que vive un token. No mira la sesión: eso lo hace quien llama (`deToken`). */
export async function comprobarAcceso(ctx: Ctx, token: string): Promise<Acceso | null> {
  if (typeof token !== 'string' || token.length > 4000) return null
  try {
    const cabecera = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')) as { kid?: unknown; alg?: unknown }
    if (cabecera.alg !== 'EdDSA' || typeof cabecera.kid !== 'string') return null
    const l = uno<Llave>(ctx.db, 'select * from llaves_jwt where kid = ?', cabecera.kid)
    if (!l) return null
    const ahora = ctx.ahora()
    if (l.retirada_en !== null && ahora > l.retirada_en + VIDA_LLAVE_RETIRADA_MS) return null
    const k = await importada(ctx, l)
    const { payload } = await jwtVerify(token, k.comprobar, {
      issuer: ctx.config.url, audience: AUDIENCIA, algorithms: ['EdDSA'], typ: 'at+jwt',
      currentDate: new Date(ahora), clockTolerance: TOLERANCIA_S, requiredClaims: ['iat', 'exp'], maxTokenAge: DURACION_ACCESO_S,
    })
    const { iat, exp } = payload
    if (typeof iat !== 'number' || typeof exp !== 'number' || exp - iat > DURACION_ACCESO_S || iat < Math.floor(l.creada_en / 1000)) return null
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null
    return { sub: payload.sub, sid: payload.sid, papel: String(payload.papel), plan: String(payload.plan), canales: (payload.canales ?? []) as Acceso['canales'] }
  } catch {
    return null
  }
}

/** Las llaves públicas: la actual y las retiradas hace menos de lo que vive un token (pueden quedar tokens vivos
 *  firmados con ellas). */
export async function jwks(ctx: Ctx): Promise<{ keys: JWK[] }> {
  asegurarLlave(ctx)
  const desde = ctx.ahora() - VIDA_LLAVE_RETIRADA_MS
  const llaves = todos<Llave>(ctx.db, 'select * from llaves_jwt where retirada_en is null or retirada_en > ? order by creada_en desc', desde)
  const keys: JWK[] = []
  for (const l of llaves) {
    const jwk = await exportJWK((await importada(ctx, l)).comprobar)
    keys.push({ ...jwk, kid: l.kid, alg: 'EdDSA', use: 'sig' })
  }
  return { keys }
}

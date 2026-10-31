// Los tokens de acceso de la app: JWT firmados con Ed25519 (EdDSA), de 10 minutos. Cualquier servicio de Esme (la
// mente de equipo, el relevo de sesiones, la Tienda) puede comprobarlos solo con /.well-known/jwks.json, sin
// preguntar al Faro. El Faro, además, mira en cada petición que la sesión (`sid`) siga abierta.
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT, type JWK, type KeyObject } from 'jose'
import { ejecutar, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import type { Sesion } from './sesiones.ts'
import { canalesDe, type Usuario } from './usuarios.ts'

export const DURACION_ACCESO_S = 600
export const AUDIENCIA = 'esme'
type Llave = { kid: string; privada: string; publica: string; creada_en: number; retirada_en: number | null }
const cache = new WeakMap<Ctx, Map<string, { firmar?: CryptoKey | KeyObject; comprobar: CryptoKey | KeyObject }>>()

/** La llave con la que se firma ahora (se crea la primera vez). */
function llaveActual(ctx: Ctx): Llave {
  const hay = uno<Llave>(ctx.db, 'select * from llaves_jwt where retirada_en is null order by creada_en desc limit 1')
  if (hay) return hay
  return rotarLlave(ctx)
}

/** Crea una llave nueva y retira las anteriores (siguen publicadas un día para los tokens que aún vivan). */
export function rotarLlave(ctx: Ctx): Llave {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const kid = nuevoId('k').slice(2)
  const privada = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const publica = publicKey.export({ type: 'spki', format: 'pem' }) as string
  ejecutar(ctx.db, 'update llaves_jwt set retirada_en = ? where retirada_en is null', ctx.ahora())
  ejecutar(ctx.db, 'insert into llaves_jwt (kid, privada, publica, creada_en) values (?, ?, ?, ?)', kid, privada, publica, ctx.ahora())
  return uno<Llave>(ctx.db, 'select * from llaves_jwt where kid = ?', kid)!
}

async function importada(ctx: Ctx, l: Llave) {
  let m = cache.get(ctx)
  if (!m) { m = new Map(); cache.set(ctx, m) }
  let k = m.get(l.kid)
  if (!k) {
    k = { firmar: await importPKCS8(l.privada, 'EdDSA'), comprobar: await importSPKI(l.publica, 'EdDSA') }
    m.set(l.kid, k)
  }
  return k
}

export type Acceso = { sub: string; sid: string; papel: string; plan: string; canales: { producto: string; canal: string }[] }

export async function emitirAcceso(ctx: Ctx, u: Usuario, s: Sesion): Promise<string> {
  const l = llaveActual(ctx)
  const k = await importada(ctx, l)
  const ahora = Math.floor(ctx.ahora() / 1000)
  return new SignJWT({ sid: s.id, papel: u.papel, plan: u.plan, canales: canalesDe(u.papel) })
    .setProtectedHeader({ alg: 'EdDSA', kid: l.kid, typ: 'at+jwt' })
    .setIssuer(ctx.config.url).setAudience(AUDIENCIA).setSubject(u.id)
    .setIssuedAt(ahora).setExpirationTime(ahora + DURACION_ACCESO_S).setJti(randomUUID())
    .sign(k.firmar!)
}

/** Comprueba firma, emisor, audiencia y caducidad. No mira la sesión: eso lo hace quien llama (`leerSesionPorId`). */
export async function comprobarAcceso(ctx: Ctx, token: string): Promise<Acceso | null> {
  if (typeof token !== 'string' || token.length > 4000) return null
  try {
    const cabecera = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')) as { kid?: unknown; alg?: unknown }
    if (cabecera.alg !== 'EdDSA' || typeof cabecera.kid !== 'string') return null
    const l = uno<Llave>(ctx.db, 'select * from llaves_jwt where kid = ?', cabecera.kid)
    if (!l) return null
    const k = await importada(ctx, l)
    const { payload } = await jwtVerify(token, k.comprobar, {
      issuer: ctx.config.url, audience: AUDIENCIA, algorithms: ['EdDSA'], typ: 'at+jwt',
      currentDate: new Date(ctx.ahora()), clockTolerance: 30,
    })
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null
    return { sub: payload.sub, sid: payload.sid, papel: String(payload.papel), plan: String(payload.plan), canales: (payload.canales ?? []) as Acceso['canales'] }
  } catch {
    return null
  }
}

/** Las llaves públicas: la actual y las retiradas hace menos de un día (pueden quedar tokens vivos firmados con ellas). */
export async function jwks(ctx: Ctx): Promise<{ keys: JWK[] }> {
  llaveActual(ctx)
  const desde = ctx.ahora() - 86_400_000
  const llaves = todos<Llave>(ctx.db, 'select * from llaves_jwt where retirada_en is null or retirada_en > ? order by creada_en desc', desde)
  const keys: JWK[] = []
  for (const l of llaves) {
    const jwk = await exportJWK((await importada(ctx, l)).comprobar)
    keys.push({ ...jwk, kid: l.kid, alg: 'EdDSA', use: 'sig' })
  }
  return { keys }
}

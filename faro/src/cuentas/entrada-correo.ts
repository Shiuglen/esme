// Entrar con el correo: un código de 6 cifras y un enlace en el mismo correo, válidos 10 minutos y de un solo uso
// (usar uno gasta el otro). El código solo vale para el intento de ese navegador (su cookie) y aguanta 5 fallos. Si el
// correo no tiene cuenta, se crea al verificarlo: el alta es abierta.
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { codigoCorreo, hmac, igualSeguro, nuevoId, secreto, sha256 } from '../nucleo/azar.ts'
import { cartas } from './cartero.ts'

export const VIDA_ENTRADA_MS = 10 * 60_000
export const INTENTOS_MAXIMOS = 5

type Fila = { id: string; correo: string; codigo_hash: string; enlace_hash: string; siguiente: string | null; intentos: number; ip: string | null; creada_en: number; expira_en: number; usada_en: number | null }

/** Solo rutas de aquí mismo: «/conectar?codigo=…» sí; «//otro.com», «https://…» o «/\\otro» no (redirección abierta). */
export function siguienteSeguro(s: unknown): string | null {
  const v = typeof s === 'string' ? s : ''
  return /^\/(?![/\\])[^\s\\]*$/.test(v) && v.length <= 300 ? v : null
}

const huellaCodigo = (ctx: Ctx, id: string, codigo: string) => hmac(ctx.secreto, `codigo:${id}:${codigo}`)

/** Crea la entrada y manda el correo. Devuelve el id del intento (va en una cookie del navegador). */
export async function emitirEntrada(ctx: Ctx, correo: string, o: { ip?: string | null; siguiente?: string | null }): Promise<string> {
  const id = nuevoId('e'), codigo = codigoCorreo(), enlace = secreto(), ahora = ctx.ahora()
  ejecutar(ctx.db, `insert into entradas_correo (id, correo, codigo_hash, enlace_hash, siguiente, ip, creada_en, expira_en) values (?, ?, ?, ?, ?, ?, ?, ?)`,
    id, correo, huellaCodigo(ctx, id, codigo), sha256(enlace), siguienteSeguro(o.siguiente), o.ip ?? null, ahora, ahora + VIDA_ENTRADA_MS)
  // Las entradas viejas no sirven para nada: se barren aquí (sin un proceso aparte).
  ejecutar(ctx.db, 'delete from entradas_correo where expira_en < ?', ahora - 86_400_000)
  await ctx.cartero.enviar(cartas.codigo(correo, codigo, `${ctx.config.url}/entrar/enlace?t=${enlace}`))
  return id
}

export const intento = (ctx: Ctx, id: string | undefined | null) =>
  id ? uno<Fila>(ctx.db, 'select * from entradas_correo where id = ?', id) : undefined

/** `id` es el del intento: el «siguiente» lo eligió quien lo pidió, y solo vale en el navegador con su cookie. */
export type Comprobacion = { ok: true; id: string; correo: string; siguiente: string | null } | { ok: false; motivo: 'desconocido' | 'caducado' | 'intentos' | 'incorrecto' }

export function comprobarCodigo(ctx: Ctx, id: string, codigo: string): Comprobacion {
  const limpio = String(codigo ?? '').replace(/\D/g, '')
  return enTransaccion(ctx.db, () => {
    const f = intento(ctx, id)
    if (!f) return { ok: false, motivo: 'desconocido' }
    if (f.usada_en || ctx.ahora() >= f.expira_en) return { ok: false, motivo: 'caducado' }
    if (f.intentos >= INTENTOS_MAXIMOS) return { ok: false, motivo: 'intentos' }
    // El intento se cuenta antes de comparar: un error a mitad no regala intentos.
    ejecutar(ctx.db, 'update entradas_correo set intentos = intentos + 1 where id = ?', id)
    if (limpio.length !== 6 || !igualSeguro(huellaCodigo(ctx, id, limpio), f.codigo_hash)) {
      return { ok: false, motivo: f.intentos + 1 >= INTENTOS_MAXIMOS ? 'intentos' : 'incorrecto' }
    }
    ejecutar(ctx.db, 'update entradas_correo set usada_en = ? where id = ?', ctx.ahora(), id)
    return { ok: true, id, correo: f.correo, siguiente: f.siguiente }
  })
}

/** El enlace del correo, para la página que lo confirma (no lo gasta: los escáneres de correo abren enlaces solos). */
export function verEnlace(ctx: Ctx, token: string): Fila | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const f = uno<Fila>(ctx.db, 'select * from entradas_correo where enlace_hash = ?', sha256(token))
  return f && !f.usada_en && ctx.ahora() < f.expira_en ? f : null
}

export function consumirEnlace(ctx: Ctx, token: string): Comprobacion {
  return enTransaccion(ctx.db, () => {
    const f = verEnlace(ctx, token)
    if (!f) return { ok: false, motivo: 'caducado' }
    ejecutar(ctx.db, 'update entradas_correo set usada_en = ? where id = ?', ctx.ahora(), f.id)
    return { ok: true, id: f.id, correo: f.correo, siguiente: f.siguiente }
  })
}

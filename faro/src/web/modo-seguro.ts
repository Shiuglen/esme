// Volver al modo seguro deja rastro. Quien tiene una cookie robada y consigue el modo seguro (cambiar papeles, crear
// llaves, mover versiones) tiene que quedar en el registro, y también quien lo intenta y falla. Se mira la sesión
// antes y después de la petición: si su `autenticada_en` cambió, se abrió el modo seguro; si no, el intento falló.
import type { MiddlewareHandler } from 'hono'
import type { Ctx } from '../contexto.ts'
import { anotar } from '../cuentas/registro.ts'
import { uno } from '../db/base.ts'
import type { Limite } from '../nucleo/limites.ts'
import type { Entorno } from './http.ts'

/** Los fallos se anotan como mucho 10 cada 10 minutos por cuenta: basta para verlos, y una cuenta cualquiera no
 * puede llenar el registro a base de intentos. */
export const FALLOS_ANOTADOS: Limite = { max: 10, ventanaMs: 600_000 }

const autenticadaEn = (ctx: Ctx, sesion: string) =>
  uno<{ autenticada_en: number }>(ctx.db, 'select autenticada_en from sesiones where id = ?', sesion)?.autenticada_en ?? null

/** Para las rutas que abren el modo seguro (`/reautenticar/passkey`, `/reautenticar/codigo`). */
export function anotarModoSeguro(ctx: Ctx, via: 'passkey' | 'codigo'): MiddlewareHandler<Entorno> {
  return async (c, next) => {
    const yo = c.get('yo')
    if (c.req.method !== 'POST' || !yo) return next()
    const antes = autenticadaEn(ctx, yo.sesion.id)
    await next()
    const despues = autenticadaEn(ctx, yo.sesion.id)
    const de = { usuario: yo.usuario.id, actor: yo.usuario.id, ip: c.get('ip'), datos: { via } }
    if (despues !== null && despues !== antes) anotar(ctx, 'modo_seguro', de)
    else if (ctx.limites.permitir(`modo-seguro-fallido:${yo.usuario.id}`, FALLOS_ANOTADOS, ctx.ahora())) anotar(ctx, 'modo_seguro_fallido', de)
  }
}

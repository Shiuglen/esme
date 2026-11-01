// Entrar con el correo: un código de 6 cifras y un enlace en el mismo correo, válidos 10 minutos y de un solo uso
// (usar uno gasta el otro). El código solo vale para el intento de ese navegador (su cookie) y aguanta 5 fallos. Si el
// correo no tiene cuenta, se crea al verificarlo: el alta es abierta.
// Contra quien prueba códigos sin parar: solo vale el último código pedido para cada correo (pedir otro anula los
// anteriores) y los fallos se suman por correo, vengan de la IP que vengan. A los 20 en un día, la entrada con código
// de ese correo se para un día, con un solo aviso. El enlace del correo sigue valiendo: la persona de verdad no se
// queda fuera, y un enlace de 32 bytes no se adivina.
import { ejecutar, enTransaccion, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { codigoCorreo, hmac, igualSeguro, nuevoId, secreto, sha256 } from '../nucleo/azar.ts'
import { cartas } from './cartero.ts'
import { anotar } from './registro.ts'
import { porCorreo } from './usuarios.ts'

export const VIDA_ENTRADA_MS = 10 * 60_000
export const INTENTOS_MAXIMOS = 5
/** Códigos fallados de un mismo correo en un día (en cualquier código y desde cualquier IP) que paran la entrada con código. */
export const TOPE_FALLOS_CORREO = 20
export const VENTANA_FALLOS_MS = 24 * 3_600_000
/** Cuánto dura parada la entrada con código de un correo. Lo mismo que la ventana: cuando acaba la parada, los fallos
 *  que la causaron ya no cuentan, y hacen falta otros 20 para volver a pararla (con otro aviso). */
export const PARADA_CODIGO_MS = VENTANA_FALLOS_MS

type Fila = {
  id: string; correo: string; codigo_hash: string; enlace_hash: string; siguiente: string | null; intentos: number; fallos: number
  codigo_anulado_en: number | null; ip: string | null; creada_en: number; expira_en: number; usada_en: number | null
}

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
  // Los códigos anteriores de este correo dejan de valer (sus enlaces, no): con un solo código vivo por correo, abrir
  // muchos intentos a la vez no multiplica las adivinanzas. Va junto al alta, sin esperas en medio: de dos peticiones
  // a la vez, solo queda viva la última.
  ejecutar(ctx.db, 'update entradas_correo set codigo_anulado_en = ? where correo = ? and id <> ? and usada_en is null and codigo_anulado_en is null and expira_en > ?',
    ahora, correo, id, ahora)
  // Las entradas viejas no sirven para nada: se barren aquí (sin un proceso aparte). Las paradas, al acabar.
  ejecutar(ctx.db, 'delete from entradas_correo where expira_en < ?', ahora - 86_400_000)
  ejecutar(ctx.db, 'delete from codigos_parados where hasta <= ?', ahora)
  await ctx.cartero.enviar(cartas.codigo(correo, codigo, `${ctx.config.url}/entrar/enlace?t=${enlace}`))
  return id
}

export const intento = (ctx: Ctx, id: string | undefined | null) =>
  id ? uno<Fila>(ctx.db, 'select * from entradas_correo where id = ?', id) : undefined

/** `id` es el del intento: el «siguiente» lo eligió quien lo pidió, y solo vale en el navegador con su cookie.
 *  `parado`: la entrada con código de ese correo está parada; `recienParado`, si la ha parado este intento (toca avisar). */
export type Comprobacion = { ok: true; id: string; correo: string; siguiente: string | null }
  | { ok: false; motivo: 'desconocido' | 'caducado' | 'anulado' | 'intentos' | 'incorrecto' | 'parado'; recienParado?: true }

const paradaDe = (ctx: Ctx, correo: string) => uno<{ desde: number; hasta: number }>(ctx.db, 'select desde, hasta from codigos_parados where correo = ?', correo)

/** Los códigos fallados de un correo en el último día (las entradas se guardan un día más de lo que viven: están todas). */
const fallosDe = (ctx: Ctx, correo: string) =>
  uno<{ n: number }>(ctx.db, 'select coalesce(sum(fallos), 0) n from entradas_correo where correo = ? and creada_en > ?', correo, ctx.ahora() - VENTANA_FALLOS_MS)!.n

export function comprobarCodigo(ctx: Ctx, id: string, codigo: string, ip?: string | null): Comprobacion {
  const limpio = String(codigo ?? '').replace(/\D/g, '')
  return enTransaccion(ctx.db, () => {
    const f = intento(ctx, id)
    if (!f) return { ok: false, motivo: 'desconocido' }
    if (f.usada_en || ctx.ahora() >= f.expira_en) return { ok: false, motivo: 'caducado' }
    if (f.codigo_anulado_en) return { ok: false, motivo: 'anulado' }
    if (f.intentos >= INTENTOS_MAXIMOS) return { ok: false, motivo: 'intentos' }
    // Con la entrada con código parada para este correo ni se compara: no acierta nadie y no cuenta ningún intento.
    const parada = paradaDe(ctx, f.correo)
    if (parada && ctx.ahora() < parada.hasta) return { ok: false, motivo: 'parado' }
    // El intento se cuenta antes de comparar: un error a mitad no regala intentos.
    ejecutar(ctx.db, 'update entradas_correo set intentos = intentos + 1 where id = ?', id)
    if (limpio.length !== 6 || !igualSeguro(huellaCodigo(ctx, id, limpio), f.codigo_hash)) {
      ejecutar(ctx.db, 'update entradas_correo set fallos = fallos + 1 where id = ?', id)
      if (fallosDe(ctx, f.correo) >= TOPE_FALLOS_CORREO) {
        const ahora = ctx.ahora()
        ejecutar(ctx.db, 'insert into codigos_parados (correo, desde, hasta) values (?, ?, ?) on conflict (correo) do update set desde = excluded.desde, hasta = excluded.hasta',
          f.correo, ahora, ahora + PARADA_CODIGO_MS)
        anotar(ctx, 'codigo_parado', { usuario: porCorreo(ctx, f.correo)?.id ?? null, ip })
        return { ok: false, motivo: 'parado', recienParado: true }
      }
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

// El registro de lo que pasa en el Faro: entradas, sesiones, passkeys, papeles, versiones. Nunca guarda secretos ni
// códigos; solo qué pasó, a quién, quién lo hizo y desde qué IP. Lo ven la persona (su actividad) y el creador.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'

export type Evento =
  | 'entro' | 'entrada_fallida' | 'entradas_fallidas_resumidas' | 'salio' | 'cuenta_creada' | 'cuenta_borrada' | 'perfil_cambiado' | 'correo_cambiado'
  | 'passkey_anadida' | 'passkey_borrada' | 'identidad_enlazada' | 'identidad_quitada' | 'codigo_parado'
  | 'sesion_cerrada' | 'sesiones_cerradas'
  | 'dispositivo_conectado' | 'dispositivo_denegado' | 'refresco_reutilizado'
  | 'papel_cambiado' | 'plan_cambiado' | 'estado_cambiado' | 'invitacion_creada' | 'invitacion_usada'
  | 'llave_api_creada' | 'llave_api_revocada' | 'version_recibida' | 'version_salida' | 'version_detenida'
  | 'version_retirada' | 'datos_exportados' | 'llave_jwt_rotada'

export type FilaRegistro = { id: number; evento: Evento; usuario_id: string | null; actor_id: string | null; datos: string; ip: string | null; creado_en: number }

export function anotar(ctx: Ctx, evento: Evento, o: { usuario?: string | null; actor?: string | null; ip?: string | null; datos?: Record<string, unknown> } = {}) {
  ejecutar(ctx.db, 'insert into registro (evento, usuario_id, actor_id, datos, ip, creado_en) values (?, ?, ?, ?, ?, ?)',
    evento, o.usuario ?? null, o.actor ?? o.usuario ?? null, JSON.stringify(o.datos ?? {}), o.ip ?? null, ctx.ahora())
}

/** Las entradas fallidas que se anotan una a una en cada hora. Cualquiera puede fallar al entrar, desde muchas IP a la
 *  vez: sin tope, el registro crecía sin techo y empujaba fuera de la vista del creador lo que acababa de pasar. */
export const TOPE_FALLIDAS_POR_HORA = 100
const HORA_MS = 3_600_000

/** Una entrada fallida. Hasta el tope de la hora, una fila cada una; pasado el tope, una sola fila de esa hora
 *  (`entradas_fallidas_resumidas`) dice cuántas más hubo (`cuenta`) entre `desde` y `hasta`. */
export function anotarEntradaFallida(ctx: Ctx, o: { ip?: string | null; datos?: Record<string, unknown> } = {}) {
  const ahora = ctx.ahora(), desde = ahora - (ahora % HORA_MS)
  enTransaccion(ctx.db, () => {
    const t = uno<{ cuenta: number; resumen_id: number | null }>(ctx.db, `insert into topes_registro (evento, hora, cuenta) values ('entrada_fallida', ?, 1)
      on conflict (evento, hora) do update set cuenta = cuenta + 1 returning cuenta, resumen_id`, desde)!
    // Una vez por hora se olvidan las cuentas de días pasados: la tabla no crece.
    if (t.cuenta === 1) ejecutar(ctx.db, "delete from topes_registro where evento = 'entrada_fallida' and hora < ?", desde - 24 * HORA_MS)
    if (t.cuenta <= TOPE_FALLIDAS_POR_HORA) {
      anotar(ctx, 'entrada_fallida', o)
      return
    }
    const datos = JSON.stringify({ cuenta: t.cuenta - TOPE_FALLIDAS_POR_HORA, desde, hasta: desde + HORA_MS })
    if (t.resumen_id !== null && ejecutar(ctx.db, 'update registro set datos = ? where id = ?', datos, t.resumen_id).changes > 0) return
    const fila = ejecutar(ctx.db, "insert into registro (evento, datos, creado_en) values ('entradas_fallidas_resumidas', ?, ?)", datos, ahora)
    ejecutar(ctx.db, "update topes_registro set resumen_id = ? where evento = 'entrada_fallida' and hora = ?", Number(fila.lastInsertRowid), desde)
  })
}

export const actividadDe = (ctx: Ctx, usuario: string, limite = 50) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro where usuario_id = ? order by id desc limit ?', usuario, limite)

export const registroReciente = (ctx: Ctx, limite = 200) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro order by id desc limit ?', limite)

// El registro de lo que pasa en el Faro: entradas, sesiones, passkeys, papeles, versiones. Nunca guarda secretos ni
// códigos; solo qué pasó, a quién, quién lo hizo y desde qué IP. Lo ven la persona (su actividad) y el creador.
import { ejecutar, todos } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'

export type Evento =
  | 'entro' | 'entrada_fallida' | 'salio' | 'cuenta_creada' | 'cuenta_borrada' | 'perfil_cambiado' | 'correo_cambiado'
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

export const actividadDe = (ctx: Ctx, usuario: string, limite = 50) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro where usuario_id = ? order by id desc limit ?', usuario, limite)

export const registroReciente = (ctx: Ctx, limite = 200) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro order by id desc limit ?', limite)

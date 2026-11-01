// El registro de lo que pasa en el Faro: entradas, sesiones, passkeys, papeles, versiones. Nunca guarda secretos ni
// códigos; solo qué pasó, a quién, quién lo hizo y desde qué IP. Lo ven la persona (su actividad) y el creador.
import { ejecutar, todos } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'

export const EVENTOS = [
  'entro', 'entrada_fallida', 'salio', 'cuenta_creada', 'cuenta_borrada', 'perfil_cambiado', 'correo_cambiado',
  'passkey_anadida', 'passkey_borrada', 'identidad_enlazada', 'sesion_cerrada', 'sesiones_cerradas',
  'dispositivo_conectado', 'dispositivo_denegado', 'refresco_reutilizado', 'modo_seguro', 'modo_seguro_fallido',
  'papel_cambiado', 'plan_cambiado', 'estado_cambiado', 'invitacion_creada', 'invitacion_usada', 'invitacion_anulada',
  'llave_api_creada', 'llave_api_revocada', 'version_recibida', 'version_salida', 'version_detenida',
  'version_retirada', 'datos_exportados', 'llave_jwt_rotada',
] as const
export type Evento = (typeof EVENTOS)[number]
export const esEvento = (e: unknown): e is Evento => (EVENTOS as readonly unknown[]).includes(e)

/** Quien actúa desde la línea de órdenes del servidor (no es una persona con cuenta: es quien tiene la máquina). */
export const ACTOR_LINEA = 'linea-de-ordenes'

export type FilaRegistro = { id: number; evento: Evento; usuario_id: string | null; actor_id: string | null; datos: string; ip: string | null; creado_en: number; de_creador: number }

/** Apunta lo que pasó. `de_creador` guarda si la cuenta era de un creador en ese momento: lo que hizo mientras lo
 * era sigue en lo delicado aunque luego deje de serlo (un creador robado al que se saca). */
export function anotar(ctx: Ctx, evento: Evento, o: { usuario?: string | null; actor?: string | null; ip?: string | null; datos?: Record<string, unknown> } = {}) {
  ejecutar(ctx.db, `insert into registro (evento, usuario_id, actor_id, datos, ip, creado_en, de_creador)
    values (?, ?, ?, ?, ?, ?, coalesce((select papel = 'creador' from usuarios where id = ?), 0))`,
  evento, o.usuario ?? null, o.actor ?? o.usuario ?? null, JSON.stringify(o.datos ?? {}), o.ip ?? null, ctx.ahora(), o.usuario ?? null)
}

export const actividadDe = (ctx: Ctx, usuario: string, limite = 50) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro where usuario_id = ? order by id desc limit ?', usuario, limite)

export const registroReciente = (ctx: Ctx, limite = 200) =>
  todos<FilaRegistro>(ctx.db, 'select * from registro order by id desc limit ?', limite)

// ——— Lo que mira el creador en el panel ———

/** Lo delicado, venga de quien venga: quién tiene qué papel y qué cuenta está activa, las versiones, las llaves. */
export const DELICADOS: readonly Evento[] = [
  'papel_cambiado', 'plan_cambiado', 'estado_cambiado', 'invitacion_creada', 'invitacion_usada', 'invitacion_anulada',
  'llave_api_creada', 'llave_api_revocada', 'llave_jwt_rotada',
  'version_recibida', 'version_salida', 'version_detenida', 'version_retirada',
]
/** Y lo que pasa en la cuenta de un creador (que lo era cuando pasó): quien entra en ella, o vuelve al modo seguro,
 * tiene el panel entero. */
export const DELICADOS_DEL_CREADOR: readonly Evento[] = [
  'entro', 'modo_seguro', 'modo_seguro_fallido', 'passkey_anadida', 'passkey_borrada', 'correo_cambiado',
  'identidad_enlazada', 'dispositivo_conectado', 'refresco_reutilizado', 'sesiones_cerradas',
]

export type VistaRegistro = 'delicado' | 'todo'
export type FilaPanel = FilaRegistro & { afectado: string | null; actor_correo: string | null; llave_nombre: string | null; version_nombre: string | null }

/** Una página del registro para el panel, de lo más nuevo a lo más viejo. «delicado» no se puede llenar de ruido sin
 * cuenta (las entradas fallidas no están). `antes` es el id de la última fila de la página anterior; `siguiente`, el
 * de esta si hay más. */
export function registroPanel(ctx: Ctx, o: { ver: VistaRegistro; evento?: Evento | null; antes?: number | null; limite?: number }): { filas: FilaPanel[]; siguiente: number | null } {
  const limite = o.limite ?? 100
  const donde: string[] = []
  const p: (string | number)[] = []
  if (o.evento) { donde.push('r.evento = ?'); p.push(o.evento) }
  if (o.ver === 'delicado') {
    // Todo con «evento in (…)»: así la consulta usa el índice por evento y no recorre el ruido.
    donde.push(`r.evento in (${[...DELICADOS, ...DELICADOS_DEL_CREADOR].map(() => '?').join(', ')})`, `(r.evento in (${DELICADOS.map(() => '?').join(', ')}) or r.de_creador = 1)`)
    p.push(...DELICADOS, ...DELICADOS_DEL_CREADOR, ...DELICADOS)
  }
  if (o.antes) { donde.push('r.id < ?'); p.push(o.antes) }
  const filas = todos<FilaPanel>(ctx.db, `select r.*, u.correo as afectado, a.correo as actor_correo, l.nombre as llave_nombre, v.version as version_nombre
    from registro r
    left join usuarios u on u.id = r.usuario_id
    left join usuarios a on a.id = r.actor_id
    left join llaves_api l on r.actor_id like 'llave:%' and l.id = substr(r.actor_id, 7)
    left join versiones v on r.evento in ('version_detenida', 'version_retirada') and v.id = json_extract(r.datos, '$.id')
    ${donde.length ? `where ${donde.join(' and ')}` : ''}
    order by r.id desc limit ?`, ...p, limite + 1)
  const hay = filas.length > limite
  if (hay) filas.pop()
  return { filas, siguiente: hay ? filas[filas.length - 1].id : null }
}

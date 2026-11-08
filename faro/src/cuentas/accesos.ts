// Lo que deja entrar en una cuenta sin pedir un código al correo: sus passkeys y sus cuentas enlazadas (Google, Apple,
// GitHub). Quien roba la sesión de alguien y abre el modo seguro puede dejarse una de cada. Suspender la cuenta no las
// borra (una cuenta suspendida no entra con nada), así que si se reactiva vuelven a abrirle la puerta. Aquí se
// enumeran, con dónde y cuándo se añadieron, y desde la línea de órdenes se quitan.
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { anotar } from './registro.ts'
import { cortarLoHecho, type Cortado } from './usuarios.ts'

export type PasskeyDeCuenta = { nombre: string; creada_en: number; usada_en: number | null; ip: string | null }
export type IdentidadDeCuenta = { proveedor: string; correo: string | null; creada_en: number; ip: string | null }
export type CambioDeCorreo = { de: string | null; a: string | null; creado_en: number; ip: string | null }
export type Accesos = {
  passkeys: PasskeyDeCuenta[]; identidades: IdentidadDeCuenta[]
  /** Los últimos cambios de correo (los más nuevos primero) y cuántos más hubo antes. */
  correos: CambioDeCorreo[]; correosMas: number
}

/** Cuántos cambios de correo se enseñan. */
export const CAMBIOS_DE_CORREO = 5
/** La fila del registro de un alta se escribe justo después de crearla: se busca en el minuto siguiente. */
const MINUTO = 60_000

/** Las passkeys y cuentas enlazadas de esa cuenta, con la IP desde la que se añadieron si consta en el registro (el
 *  evento lleva el id de la passkey; los de antes se casan por la hora), y sus últimos cambios de correo. */
export function accesosDe(ctx: Ctx, usuario: string): Accesos {
  const passkeys = todos<PasskeyDeCuenta>(ctx.db, `select p.nombre, p.creada_en, p.usada_en, (select r.ip from registro r
      where r.usuario_id = p.usuario_id and r.evento = 'passkey_anadida'
        and (json_extract(r.datos, '$.id') = p.id or (json_extract(r.datos, '$.id') is null and r.creado_en between p.creada_en and p.creada_en + ?))
      order by json_extract(r.datos, '$.id') = p.id desc, abs(r.creado_en - p.creada_en) limit 1) as ip
    from passkeys p where p.usuario_id = ? order by p.creada_en, p.id`, MINUTO, usuario)
  const identidades = todos<IdentidadDeCuenta>(ctx.db, `select i.proveedor, i.correo, i.creada_en, (select r.ip from registro r
      where r.usuario_id = i.usuario_id and r.evento = 'identidad_enlazada' and json_extract(r.datos, '$.proveedor') = i.proveedor
        and r.creado_en between i.creada_en and i.creada_en + ?
      order by abs(r.creado_en - i.creada_en) limit 1) as ip
    from identidades i where i.usuario_id = ? order by i.creada_en, i.proveedor`, MINUTO, usuario)
  const correos = todos<CambioDeCorreo>(ctx.db, `select json_extract(datos, '$.de') as de, json_extract(datos, '$.a') as a, creado_en, ip
    from registro where usuario_id = ? and evento = 'correo_cambiado' order by id desc limit ?`, usuario, CAMBIOS_DE_CORREO)
  const total = Number(uno<{ n: number }>(ctx.db, `select count(*) as n from registro where usuario_id = ? and evento = 'correo_cambiado'`, usuario)?.n ?? 0)
  return { passkeys, identidades, correos, correosMas: total - correos.length }
}

export type Quitado = { passkeys: string[]; identidades: { proveedor: string; correo: string | null }[]; sesiones: number } & Cortado

/** Borra las passkeys y las cuentas enlazadas de esa cuenta y cierra todas sus sesiones (y las Esme que alguien
 *  aprobó y aún no han recogido su sesión). Para entrar le queda el código que llega a su correo. Corta también lo que
 *  quien la robó pudo dejar hecho (sus llaves de publicar y sus invitaciones sin usar): la cuenta puede seguir activa
 *  (el creador que recupera la suya) y, si no, eso seguiría valiendo. */
export function quitarAccesos(ctx: Ctx, usuario: string, actor: string, ip: string | null): Quitado {
  return enTransaccion(ctx.db, () => {
    const passkeys = todos<{ nombre: string }>(ctx.db, 'select nombre from passkeys where usuario_id = ? order by creada_en, id', usuario).map((p) => p.nombre)
    const identidades = todos<{ proveedor: string; correo: string | null }>(ctx.db, 'select proveedor, correo from identidades where usuario_id = ? order by creada_en, proveedor', usuario)
    ejecutar(ctx.db, 'delete from passkeys where usuario_id = ?', usuario)
    ejecutar(ctx.db, 'delete from identidades where usuario_id = ?', usuario)
    const sesiones = Number(ejecutar(ctx.db, `update sesiones set revocada_en = ?, motivo = 'accesos quitados' where usuario_id = ? and revocada_en is null`, ctx.ahora(), usuario).changes)
    ejecutar(ctx.db, `update dispositivos_pendientes set estado = 'denegado' where usuario_id = ? and estado = 'aprobado'`, usuario)
    ejecutar(ctx.db, `update autorizaciones set estado = 'denegada' where usuario_id = ? and estado = 'aprobada'`, usuario)
    anotar(ctx, 'accesos_quitados', { usuario, actor, ip, datos: { passkeys, identidades: identidades.map((i) => i.proveedor), sesiones } })
    return { passkeys, identidades, sesiones, ...cortarLoHecho(ctx, usuario, actor, ip) }
  })
}

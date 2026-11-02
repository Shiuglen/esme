// Las llaves de publicar: para que la línea de órdenes (o la CI) suba versiones sin tu sesión. Se enseñan una sola
// vez; aquí solo queda su huella. Publicar una versión no basta para instalarla: además tiene que estar firmada con la
// llave de versiones, que no vive en el Faro.
import { ejecutar, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId, secreto, sha256 } from '../nucleo/azar.ts'
import { nombreLimpio } from '../nucleo/texto.ts'
import { anotar } from './registro.ts'

export const PREFIJO_LLAVE = 'faro_pub_'
export type LlaveApi = { id: string; nombre: string; hash: string; alcance: 'publicar'; creada_por: string | null; creada_en: number; usada_en: number | null; revocada_en: number | null }

/** `actor` es quien la crea si no es una cuenta (la línea de órdenes del servidor). */
export function crearLlave(ctx: Ctx, nombre: string, quien: string | null, ip: string | null, actor: string | null = quien): { id: string; llave: string } {
  const llave = `${PREFIJO_LLAVE}${secreto()}`, id = nuevoId('a')
  // El nombre sale en el registro dentro de una frase («Creó la llave de publicar «…»»): sin «», saltos ni invisibles.
  const limpio = nombreLimpio(nombre) || 'sin nombre'
  ejecutar(ctx.db, `insert into llaves_api (id, nombre, hash, alcance, creada_por, creada_en) values (?, ?, ?, 'publicar', ?, ?)`, id, limpio, sha256(llave), quien, ctx.ahora())
  anotar(ctx, 'llave_api_creada', { usuario: quien, actor, ip, datos: { nombre: limpio } })
  return { id, llave }
}

export function comprobarLlave(ctx: Ctx, llave: string): LlaveApi | null {
  if (typeof llave !== 'string' || !llave.startsWith(PREFIJO_LLAVE) || llave.length > 100) return null
  const l = uno<LlaveApi>(ctx.db, 'select * from llaves_api where hash = ? and revocada_en is null', sha256(llave))
  if (l) ejecutar(ctx.db, 'update llaves_api set usada_en = ? where id = ?', ctx.ahora(), l.id)
  return l ?? null
}

export function revocarLlave(ctx: Ctx, id: string, quien: string, ip: string | null) {
  ejecutar(ctx.db, 'update llaves_api set revocada_en = ? where id = ? and revocada_en is null', ctx.ahora(), id)
  anotar(ctx, 'llave_api_revocada', { usuario: quien, ip, datos: { id } })
}

export const llaves = (ctx: Ctx) => todos<LlaveApi>(ctx.db, 'select * from llaves_api order by creada_en desc')

// Las versiones de Esme en el Faro (spec §5): se reciben firmadas, se completan con sus ficheros y salen por su canal
// poco a poco. El Faro decide quién ve qué y cuándo; lo que es auténtico lo decide la firma del creador, que el Faro
// también comprueba al recibir (no guarda nada que la app vaya a rechazar).
import { createHash } from 'node:crypto'
import type { Readable } from 'node:stream'
import { ejecutar, enTransaccion, todos, uno } from '../db/base.ts'
import type { Ctx } from '../contexto.ts'
import { nuevoId } from '../nucleo/azar.ts'
import { leerManifiesto, sha256Hex, type Canal, type Manifiesto, type Producto, type Sistema } from '../nucleo/manifiesto.ts'
import { compararSemver } from '../nucleo/semver.ts'
import { anotar } from '../cuentas/registro.ts'

export type Estado = 'subiendo' | 'lista' | 'saliendo' | 'completa' | 'detenida' | 'retirada'
export type Version = {
  id: string; producto: Producto; canal: Canal; version: string; serie: number; manifiesto: string; firma: string; notas: string
  estado: Estado; porcentaje: number; autor: string | null; creada_en: number; publicada_en: number | null
}
export type Fichero = { version_id: string; nombre: string; sistema: Sistema; sha512: string; tamano: number; recibido: number; sha256: string | null }
type Fallo = { ok: false; motivo: string; http: 400 | 404 | 409 }

export const porIdVersion = (ctx: Ctx, id: string) => uno<Version>(ctx.db, 'select * from versiones where id = ?', id)
export const ficherosDe = (ctx: Ctx, id: string) => todos<Fichero>(ctx.db, 'select * from ficheros where version_id = ? order by nombre', id)
const faltan = (ctx: Ctx, id: string) => ficherosDe(ctx, id).filter((f) => !f.recibido).map((f) => f.nombre)

/** Recibe una versión firmada. Los ficheros que el almacén ya tiene (una versión ascendida) cuentan como recibidos. */
export function recibirVersion(ctx: Ctx, d: { manifiesto?: unknown; firma?: unknown; notas?: unknown }, autor: string): { ok: true; id: string; faltan: string[]; nueva: boolean } | Fallo {
  const notas = typeof d.notas === 'string' ? d.notas : ''
  if (notas.length > 50_000) return { ok: false, motivo: 'Las notas son demasiado largas.', http: 400 }
  const l = leerManifiesto(String(d.manifiesto ?? ''), String(d.firma ?? ''), ctx.config.llavesVersiones)
  if (!l.ok) return { ok: false, motivo: l.motivo, http: 400 }
  const m = l.manifiesto
  if (sha256Hex(notas) !== m.notas_sha256) return { ok: false, motivo: 'Las notas no son las que se firmaron.', http: 400 }
  return enTransaccion(ctx.db, () => {
    const previas = todos<Version>(ctx.db, 'select * from versiones where producto = ? and canal = ?', m.producto, m.canal)
    // La misma versión otra vez (una subida que se cortó): se sigue donde se quedó, no se rechaza.
    const misma = previas.find((v) => v.serie === m.serie && v.manifiesto === String(d.manifiesto))
    if (misma) return { ok: true as const, id: misma.id, faltan: faltan(ctx, misma.id), nueva: false }
    const choque = previas.find((v) => v.serie >= m.serie)
    if (choque) return { ok: false as const, motivo: `La serie ${m.serie} no es nueva en ${m.producto}/${m.canal} (ya hay la ${choque.serie}).`, http: 409 as const }
    const mayor = previas.find((v) => compararSemver(v.version, m.version) >= 0)
    if (mayor) return { ok: false as const, motivo: `La ${m.version} no es más nueva que la ${mayor.version} de ${m.canal}.`, http: 409 as const }
    const id = nuevoId('v')
    ejecutar(ctx.db, `insert into versiones (id, producto, canal, version, serie, manifiesto, firma, notas, estado, autor, creada_en) values (?, ?, ?, ?, ?, ?, ?, ?, 'subiendo', ?, ?)`,
      id, m.producto, m.canal, m.version, m.serie, String(d.manifiesto), String(d.firma), notas, autor, ctx.ahora())
    for (const f of m.ficheros) ejecutar(ctx.db, `insert into ficheros (version_id, nombre, sistema, sha512, tamano, recibido, sha256)
      values (?, ?, ?, ?, ?, ?, (select sha256 from ficheros where sha512 = ? and sha256 is not null limit 1))`,
      id, f.nombre, f.sistema, f.sha512, f.tamano, ctx.almacen.tiene(f.sha512) && ctx.almacen.tamano(f.sha512) === f.tamano ? 1 : 0, f.sha512)
    anotar(ctx, 'version_recibida', { actor: autor, datos: { producto: m.producto, canal: m.canal, version: m.version } })
    completarSiToca(ctx, id)
    return { ok: true as const, id, faltan: faltan(ctx, id), nueva: true }
  })
}

function completarSiToca(ctx: Ctx, id: string) {
  if (!faltan(ctx, id).length) ejecutar(ctx.db, `update versiones set estado = 'lista' where id = ? and estado = 'subiendo'`, id)
}

/** Un trozo de un instalador: del byte `inicio` al `fin` (los dos dentro) de un fichero de `total` bytes. */
export type Trozo = { inicio: number; fin: number; total: number }

function ficheroDe(ctx: Ctx, id: string, nombre: string): { ok: true; version: Version; fichero: Fichero } | Fallo {
  const v = porIdVersion(ctx, id)
  if (!v) return { ok: false, motivo: 'Esa versión no existe.', http: 404 }
  const f = ficherosDe(ctx, id).find((x) => x.nombre === nombre)
  return f ? { ok: true, version: v, fichero: f } : { ok: false, motivo: `«${nombre}» no está en el manifiesto de la ${v.version}.`, http: 404 }
}

/** Por dónde va un fichero: si ya está o cuántos bytes lleva su subida a trozos (quien sube sigue desde ahí). */
export function estadoFichero(ctx: Ctx, id: string, nombre: string): { ok: true; recibido: boolean; llevados: number; tamano: number } | Fallo {
  const r = ficheroDe(ctx, id, nombre)
  if (!r.ok) return r
  const f = r.fichero
  return { ok: true, recibido: !!f.recibido, llevados: f.recibido ? f.tamano : ctx.almacen.llevados(f.sha512), tamano: f.tamano }
}

/** Recibe un instalador, entero o un trozo (`trozo`). Entero o con el último trozo, el fichero queda recibido
 *  (`faltan`); con un trozo de en medio, dice por dónde va (`llevados`). Si el trozo no empieza donde se quedó la
 *  subida, 409 y por dónde va de verdad. */
export async function recibirFichero(ctx: Ctx, id: string, nombre: string, cuerpo: ReadableStream<Uint8Array> | Readable, trozo?: Trozo): Promise<
  { ok: true; completo: true; faltan: string[] } | { ok: true; completo: false; llevados: number } | (Fallo & { llevados?: number })> {
  const r0 = ficheroDe(ctx, id, nombre)
  if (!r0.ok) return r0
  const f = r0.fichero
  if (!f.recibido) {
    if (!ctx.almacen.tiene(f.sha512)) {
      if (trozo) {
        if (trozo.total !== f.tamano) return { ok: false, motivo: `«${nombre}» no vale: el trozo dice que el fichero pesa ${trozo.total} bytes y el manifiesto dice ${f.tamano}.`, http: 400 }
        const r = await ctx.almacen.trozo(cuerpo, { sha512: f.sha512, tamano: f.tamano }, trozo)
        if (!r.ok) return r.choque ? { ok: false, motivo: `«${nombre}»: ${r.motivo}.`, http: 409, llevados: r.llevados } : { ok: false, motivo: `«${nombre}» no vale: ${r.motivo}.`, http: 400, llevados: r.llevados }
        if (!r.completo) return { ok: true, completo: false, llevados: r.llevados }
      } else {
        const r = await ctx.almacen.guardar(cuerpo, { sha512: f.sha512, tamano: f.tamano })
        if (!r.ok) return { ok: false, motivo: `«${nombre}» no vale: ${r.motivo}.`, http: 400 }
      }
    }
    ejecutar(ctx.db, 'update ficheros set recibido = 1 where version_id = ? and nombre = ?', id, nombre)
    completarSiToca(ctx, id)
    // El SHA-256 para la página de descargas, ahora que el fichero está en disco. Si falla, se calcula al verla.
    await sha256De(ctx, f).catch(() => null)
  }
  return { ok: true, completo: true, faltan: faltan(ctx, id) }
}

/** El SHA-256 de un fichero recibido: el guardado o, si es de antes de guardarlo, calculado una vez y apuntado en
 *  todas las versiones que comparten ese fichero (una ascendida de beta a estable). */
export async function sha256De(ctx: Ctx, f: Fichero): Promise<string | null> {
  if (f.sha256) return f.sha256
  if (!ctx.almacen.tiene(f.sha512)) return null
  const hex = await ctx.almacen.sha256(f.sha512)
  ejecutar(ctx.db, 'update ficheros set sha256 = ? where sha512 = ?', hex, f.sha512)
  return hex
}

/** Abre (o mueve) la tirada: 1-99 % sale poco a poco, 100 % es completa. */
export function fijarSalida(ctx: Ctx, id: string, porcentaje: number, actor: string, ip?: string | null): { ok: true; version: Version } | Fallo {
  const v = porIdVersion(ctx, id)
  if (!v) return { ok: false, motivo: 'Esa versión no existe.', http: 404 }
  if (!Number.isInteger(porcentaje) || porcentaje < 1 || porcentaje > 100) return { ok: false, motivo: 'El porcentaje va de 1 a 100.', http: 400 }
  if (!['lista', 'saliendo', 'completa', 'detenida'].includes(v.estado)) return { ok: false, motivo: v.estado === 'subiendo' ? `Aún faltan ficheros: ${faltan(ctx, id).join(', ')}.` : 'Esa versión está retirada.', http: 409 }
  if (v.estado === 'completa' && porcentaje < 100) return { ok: false, motivo: 'Ya salió entera: para frenarla, detenla.', http: 409 }
  const estado: Estado = porcentaje === 100 ? 'completa' : 'saliendo'
  ejecutar(ctx.db, 'update versiones set estado = ?, porcentaje = ?, publicada_en = coalesce(publicada_en, ?) where id = ?', estado, porcentaje, ctx.ahora(), id)
  anotar(ctx, 'version_salida', { actor, ip, datos: { version: v.version, canal: v.canal, porcentaje } })
  return { ok: true, version: porIdVersion(ctx, id)! }
}

/** Nadie nuevo la recibe (quien ya la tiene, la conserva). Se reanuda con fijarSalida. */
export function detener(ctx: Ctx, id: string, actor: string, ip?: string | null): boolean {
  const r = ejecutar(ctx.db, `update versiones set estado = 'detenida' where id = ? and estado in ('saliendo','completa')`, id)
  if (Number(r.changes)) anotar(ctx, 'version_detenida', { actor, ip, datos: { id } })
  return Number(r.changes) === 1
}

export function retirar(ctx: Ctx, id: string, actor: string, ip?: string | null): boolean {
  const r = ejecutar(ctx.db, `update versiones set estado = 'retirada' where id = ? and estado != 'retirada'`, id)
  if (Number(r.changes)) anotar(ctx, 'version_retirada', { actor, ip, datos: { id } })
  return Number(r.changes) === 1
}

/** De 0 a 99: dónde cae esta instalación para esta versión. Siempre el mismo lado para la misma pareja. */
export function cubo(instalacion: string, version: string): number {
  return createHash('sha256').update(`${instalacion}:${version}`).digest().readUInt32BE(0) % 100
}

/** La versión que le toca a esta instalación: la más nueva que esté completa o cuya tirada la incluya (spec §5.3). */
export function elegir(ctx: Ctx, producto: string, canal: string, instalacion: string): Version | null {
  const vs = todos<Version>(ctx.db, `select * from versiones where producto = ? and canal = ? and estado in ('saliendo','completa') order by serie desc`, producto, canal)
  return vs.find((v) => v.estado === 'completa' || cubo(instalacion, v.version) < v.porcentaje) ?? null
}

/** La última versión publicada entera de un canal (la que se descarga desde la web). */
export const ultimaCompleta = (ctx: Ctx, producto: string, canal: string) =>
  uno<Version>(ctx.db, `select * from versiones where producto = ? and canal = ? and estado in ('completa','saliendo') order by (estado = 'completa') desc, serie desc limit 1`, producto, canal) ?? null

export const versionesDe = (ctx: Ctx) => todos<Version>(ctx.db, 'select * from versiones order by producto, canal, serie desc')

export const manifiestoDe = (v: Version) => JSON.parse(v.manifiesto) as Manifiesto

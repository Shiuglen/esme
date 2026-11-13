// Servir un instalador: con su tamaño, su huella como ETag y rangos (un solo trozo), para que una descarga cortada
// siga donde iba (electron-updater y los navegadores lo hacen solos).
import { Readable } from 'node:stream'
import type { Context } from 'hono'
import type { Ctx } from '../contexto.ts'
import type { Fichero } from '../versiones/versiones.ts'

const TIPOS: [RegExp, string][] = [
  [/\.AppImage$/i, 'application/vnd.appimage'], [/\.deb$/i, 'application/vnd.debian.binary-package'], [/\.rpm$/i, 'application/x-rpm'],
  [/\.exe$/i, 'application/vnd.microsoft.portable-executable'], [/\.dmg$/i, 'application/x-apple-diskimage'], [/\.zip$/i, 'application/zip'],
  [/\.blockmap$/i, 'application/octet-stream'],
]

export function servirFichero(c: Context, ctx: Ctx, f: Fichero, o: { descarga: boolean }): Response {
  if (!ctx.almacen.tiene(f.sha512)) return c.json({ error: 'no_esta', mensaje: 'Ese fichero aún no ha llegado al Faro.' }, 404)
  const total = ctx.almacen.tamano(f.sha512)
  const etag = `"${Buffer.from(f.sha512, 'base64').toString('hex').slice(0, 32)}"`
  const cabeceras: Record<string, string> = {
    'content-type': TIPOS.find(([re]) => re.test(f.nombre))?.[1] ?? 'application/octet-stream',
    'accept-ranges': 'bytes', etag, 'cache-control': 'private, max-age=86400, immutable',
    'content-disposition': `${o.descarga ? 'attachment' : 'inline'}; filename="${f.nombre}"`,
  }
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag } })
  const rango = c.req.header('range')
  if (rango) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(rango.trim())
    let inicio = m && m[1] ? Number(m[1]) : NaN, fin = m && m[2] ? Number(m[2]) : NaN
    if (m && !m[1] && m[2]) { inicio = Math.max(0, total - Number(m[2])); fin = total - 1 } // «los últimos N»
    else if (m && m[1] && !m[2]) fin = total - 1
    const ifRange = c.req.header('if-range')
    const vale = !ifRange || ifRange === etag
    if (vale) {
      if (!m || !Number.isSafeInteger(inicio) || !Number.isSafeInteger(fin) || inicio > fin || inicio >= total) {
        return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } })
      }
      fin = Math.min(fin, total - 1)
      const cuerpo = c.req.method === 'HEAD' ? null : Readable.toWeb(ctx.almacen.leer(f.sha512, { inicio, fin })) as ReadableStream
      return new Response(cuerpo, { status: 206, headers: { ...cabeceras, 'content-length': String(fin - inicio + 1), 'content-range': `bytes ${inicio}-${fin}/${total}` } })
    }
  }
  const cuerpo = c.req.method === 'HEAD' ? null : Readable.toWeb(ctx.almacen.leer(f.sha512)) as ReadableStream
  return new Response(cuerpo, { status: 200, headers: { ...cabeceras, 'content-length': String(total) } })
}

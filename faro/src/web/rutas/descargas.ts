// Descargas desde la web: lo que tu papel ve (o solo la estable, sin cuenta, si el Faro la hace pública).
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { canalesDe, puedeVer } from '../../cuentas/usuarios.ts'
import { uno } from '../../db/base.ts'
import { ficherosDe, manifiestoDe, sha256De, ultimaCompleta, type Version } from '../../versiones/versiones.ts'
import type { Entorno } from '../http.ts'
import { servirFichero } from '../servir.ts'
import * as v from '../vistas/descargas.ts'

export function rutasDescargas(ctx: Ctx) {
  const r = new Hono<Entorno>()
  const visibles = (c: { get(k: 'yo'): Entorno['Variables']['yo'] }) => {
    const yo = c.get('yo')
    if (yo) return canalesDe(yo.usuario.papel)
    return ctx.config.establePublico ? [{ producto: 'esme' as const, canal: 'estable' as const }] : null
  }

  r.get('/descargas', async (c) => {
    const canales = visibles(c)
    if (!canales) return c.redirect('/entrar?siguiente=%2Fdescargas', 303)
    return c.html(v.descargas({
      usuario: c.get('yo')?.usuario ?? null,
      firmados: ctx.config.firmados,
      canales: await Promise.all(canales.map(async ({ producto, canal }) => {
        const version = ultimaCompleta(ctx, producto, canal)
        const ficheros = version ? ficherosDe(ctx, version.id) : []
        // El SHA-256 de lo que se enseña: guardado al recibirlo o, en una versión de antes, calculado ahora una vez.
        for (const f of ficheros) if (f.recibido && !f.sha256) f.sha256 = await sha256De(ctx, f).catch(() => null)
        return { producto, canal, version, ficheros, manifiesto: version ? manifiestoDe(version) : null }
      })),
    }))
  })

  r.get('/descargas/:producto/:canal/:version/:nombre', (c) => {
    const { producto, canal, version, nombre } = c.req.param()
    const yo = c.get('yo')
    const permitido = yo ? puedeVer(yo.usuario.papel, producto, canal) : ctx.config.establePublico && producto === 'esme' && canal === 'estable'
    if (!permitido) return yo ? c.text('Ese canal no es de tu cuenta.', 403) : c.redirect(`/entrar?siguiente=${encodeURIComponent('/descargas')}`, 303)
    const ver = uno<Version>(ctx.db, `select * from versiones where producto = ? and canal = ? and version = ? and estado in ('saliendo','completa')`, producto, canal, version)
    const f = ver && ficherosDe(ctx, ver.id).find((x) => x.nombre === nombre && x.recibido)
    if (!f) return c.text('Ese fichero no existe.', 404)
    return servirFichero(c, ctx, f, { descarga: true })
  })

  return r
}

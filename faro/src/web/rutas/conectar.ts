// Conectar una Esme: la página a la que lleva el código de la app. Aprobar pide el modo seguro (le das a un aparato
// una sesión de un año); rechazar, no.
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { decidir, verPendiente } from '../../cuentas/dispositivo.ts'
import { enModoSeguro } from '../../cuentas/sesiones.ts'
import { normalizarCodigoDispositivo } from '../../nucleo/azar.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { conSesion, type Entorno } from '../http.ts'
import * as v from '../vistas/conectar.ts'
import { mensaje } from '../vistas/entrar.ts'
import { formulario, permitir } from './comun.ts'

const bonito = (n: string) => `${n.slice(0, 4)}-${n.slice(4)}`

export function rutasConectar(ctx: Ctx) {
  const r = new Hono<Entorno>()
  r.use('/conectar', conSesion)

  r.get('/conectar', (c) => {
    const yo = c.get('yo')!
    const escrito = c.req.query('codigo')
    if (!escrito) return c.html(v.pedirCodigo({ usuario: yo.usuario }))
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Demasiados códigos seguidos. Espera unos minutos.' }), 429)
    const n = normalizarCodigoDispositivo(escrito)
    const p = n ? verPendiente(ctx, n) : null
    if (!n || !p) return c.html(v.pedirCodigo({ usuario: yo.usuario, codigo: escrito.slice(0, 12), error: 'Ese código no existe o ya caducó (duran 10 minutos). Pide otro en Esme.' }), 404)
    return c.html(v.confirmar({ usuario: yo.usuario, p, codigo: bonito(n) }))
  })

  r.post('/conectar', async (c) => {
    const yo = c.get('yo')!
    const f = await formulario(c)
    const n = normalizarCodigoDispositivo(f.codigo ?? '')
    if (!n) return c.redirect('/conectar', 303)
    const aprobar = f.decision === 'aprobar'
    if (aprobar && !enModoSeguro(ctx, yo.sesion)) return c.redirect(`/reautenticar?siguiente=${encodeURIComponent(`/conectar?codigo=${bonito(n)}`)}`, 303)
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Demasiados códigos seguidos. Espera unos minutos.' }), 429)
    if (!decidir(ctx, n, yo.usuario, aprobar, c.get('ip'))) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Ese código ya no vale. Pide otro en Esme.' }), 410)
    return c.html(aprobar
      ? mensaje({ titulo: 'Esme conectada', antes: 'Conectar Esme', texto: 'Listo. Vuelve a Esme: en unos segundos verá tu cuenta. Ya puedes cerrar esta página.', tipo: 'bien', usuario: yo.usuario })
      : mensaje({ titulo: 'Rechazado', antes: 'Conectar Esme', texto: 'Ese dispositivo no entrará en tu cuenta. Si no lo pediste tú, añade una passkey y revisa dónde estás dentro.', tipo: 'info', usuario: yo.usuario, boton: { texto: 'Revisar mi cuenta', url: '/cuenta#sesiones' } }))
  })

  return r
}

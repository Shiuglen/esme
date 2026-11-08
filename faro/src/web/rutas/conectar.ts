// Conectar una Esme: la página a la que lleva el código de la app. La persona escribe el código que ve en su Esme
// (un código que llega en un enlace no se da por bueno: puede ser de otro) y solo entonces ve qué equipo es y puede
// aprobarlo. Aprobar pide el modo seguro (le das a un aparato una sesión de un año); rechazar, no.
import { Hono, type Context } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { decidir, escribirCodigo, problemaDeDatos, verPendiente, type Pendiente } from '../../cuentas/dispositivo.ts'
import { enModoSeguro } from '../../cuentas/sesiones.ts'
import { normalizarCodigoDispositivo } from '../../nucleo/azar.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { conSesion, type Entorno } from '../http.ts'
import * as v from '../vistas/conectar.ts'
import { mensaje } from '../vistas/entrar.ts'
import { formulario, permitir } from './comun.ts'

const bonito = (n: string) => `${n.slice(0, 4)}-${n.slice(4)}`
const DEMASIADOS = 'Demasiados códigos seguidos. Espera unos minutos.'
const NO_EXISTE = 'Ese código no existe o ya caducó (duran 10 minutos). Pide otro en Esme.'

export function rutasConectar(ctx: Ctx) {
  const r = new Hono<Entorno>()
  r.use('/conectar', conSesion)

  const ficha = (c: Context<Entorno>, p: Pendiente, n: string) => {
    const yo = c.get('yo')!
    const problema = problemaDeDatos(p)
    return c.html(problema ? v.noSeConoce({ usuario: yo.usuario, codigo: bonito(n), problema }) : v.confirmar({ usuario: yo.usuario, p, codigo: bonito(n), ipNavegador: c.get('ip') }))
  }

  r.get('/conectar', (c) => {
    const yo = c.get('yo')!
    const escrito = c.req.query('codigo')
    if (!escrito) return c.html(v.pedirCodigo({ usuario: yo.usuario }))
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: DEMASIADOS }), 429)
    const n = normalizarCodigoDispositivo(escrito)
    const p = n ? verPendiente(ctx, n) : null
    // Solo se enseña el equipo si este navegador ya escribió su código (por ejemplo, al volver de confirmar que eres
    // tú). Si no, el formulario vacío: ni el código ni lo que dice ser el equipo, que pueden ser de otra persona.
    if (n && p && p.escrito_por === yo.sesion.id) return ficha(c, p, n)
    return c.html(v.pedirCodigo({ usuario: yo.usuario, delEnlace: true }))
  })

  r.post('/conectar', async (c) => {
    const yo = c.get('yo')!
    const f = await formulario(c)
    const n = normalizarCodigoDispositivo(f.codigo ?? '')
    const decision = f.decision === 'aprobar' || f.decision === 'denegar' ? f.decision : null
    if (!decision) {
      // La persona acaba de escribir el código: se apunta que lo escribió este navegador y se enseña el equipo.
      if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: DEMASIADOS }), 429)
      const p = n ? escribirCodigo(ctx, n, yo.sesion.id) : null
      if (!n || !p) return c.html(v.pedirCodigo({ usuario: yo.usuario, codigo: (f.codigo ?? '').slice(0, 12), error: NO_EXISTE }), 404)
      return ficha(c, p, n)
    }
    if (!n) return c.redirect('/conectar', 303)
    const aprobar = decision === 'aprobar'
    if (aprobar && !enModoSeguro(ctx, yo.sesion)) return c.redirect(`/reautenticar?siguiente=${encodeURIComponent(`/conectar?codigo=${bonito(n)}`)}`, 303)
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.pedirCodigo({ usuario: yo.usuario, error: DEMASIADOS }), 429)
    switch (decidir(ctx, n, yo.usuario, aprobar, c.get('ip'), yo.sesion.id)) {
      case 'sin-escribir': return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Para conectarla, escribe tú el código que enseña tu Esme.' }), 400)
      case 'desconocido': return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Ese equipo dice ser una Esme que no existe. No se puede conectar.' }), 400)
      case 'no-vale': return c.html(v.pedirCodigo({ usuario: yo.usuario, error: 'Ese código ya no vale. Pide otro en Esme.' }), 410)
      case 'hecho': break
    }
    return c.html(aprobar
      ? mensaje({ titulo: 'Esme conectada', antes: '', texto: 'Listo. Vuelve a Esme: en unos segundos verá tu cuenta. Ya puedes cerrar esta página. No salgas de tu cuenta hasta que Esme te diga que ha entrado: salir la desconecta.', tipo: 'bien', usuario: yo.usuario, destello: true })
      : mensaje({ titulo: 'Rechazado', antes: '', texto: 'Ese dispositivo no entrará en tu cuenta. Si no lo pediste tú, añade una passkey y revisa dónde estás dentro.', tipo: 'info', usuario: yo.usuario, boton: { texto: 'Revisar mi cuenta', url: '/cuenta#sesiones' } }))
  })

  return r
}

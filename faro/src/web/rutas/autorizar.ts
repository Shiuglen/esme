// Entrar desde la app con un clic (cuentas/autorizacion.ts): la página que abre la app. Pide sesión (si no la hay, se
// entra y se vuelve aquí), enseña qué Esme pide entrar y, al aprobar, manda el navegador a la vuelta de la app en
// 127.0.0.1 con el código. Aprobar pide el modo seguro; decir que no, no. /conectado es la página a la que la app manda
// el navegador cuando ya tiene sus tokens (o cuando algo falló al canjearlos).
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { decidirAutorizacion, PREFIJO_REFERENCIA, verAutorizacion } from '../../cuentas/autorizacion.ts'
import { problemaDeDatos } from '../../cuentas/dispositivo.ts'
import { enModoSeguro } from '../../cuentas/sesiones.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { conSesion, type Entorno } from '../http.ts'
import * as v from '../vistas/autorizar.ts'
import { mensaje } from '../vistas/entrar.ts'
import { formulario, permitir } from './comun.ts'

const CLIENTE = 'esme-escritorio'
const DEMASIADOS = 'Demasiados intentos seguidos. Espera unos minutos y vuelve a pulsar «Entrar» en Esme.'
/** La dirección de la ficha (la misma que abre la app): adónde volver tras demostrar que eres tú. */
const pagina = (referencia: string) => `/autorizar?client_id=${CLIENTE}&request_uri=${encodeURIComponent(referencia)}`

export function rutasAutorizar(ctx: Ctx) {
  const r = new Hono<Entorno>()
  r.use('/autorizar', conSesion)

  r.get('/autorizar', (c) => {
    const yo = c.get('yo')!
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.noVale({ usuario: yo.usuario, motivo: DEMASIADOS }), 429)
    const referencia = c.req.query('request_uri') ?? ''
    const a = verAutorizacion(ctx, c.req.query('client_id'), referencia)
    if (!a) return c.html(v.noVale({ usuario: yo.usuario }), 410)
    const problema = problemaDeDatos(a)
    return c.html(problema ? v.noSeConoce({ usuario: yo.usuario, referencia, problema }) : v.confirmar({ usuario: yo.usuario, a, referencia }))
  })

  r.post('/autorizar', async (c) => {
    const yo = c.get('yo')!
    const f = await formulario(c)
    const referencia = (f.request_uri ?? '').slice(0, PREFIJO_REFERENCIA.length + 64)
    const aprobar = f.decision === 'aprobar'
    if (!aprobar && f.decision !== 'denegar') return c.redirect(pagina(referencia), 303)
    if (aprobar && !enModoSeguro(ctx, yo.sesion)) return c.redirect(`/reautenticar?siguiente=${encodeURIComponent(pagina(referencia))}`, 303)
    if (!permitir(c, ctx, `conectar:${yo.usuario.id}`, LIMITES.conectarPorUsuario)) return c.html(v.noVale({ usuario: yo.usuario, motivo: DEMASIADOS }), 429)
    const d = decidirAutorizacion(ctx, CLIENTE, referencia, yo.usuario, aprobar, c.get('ip'), yo.sesion.id)
    if (d === 'no-vale') return c.html(v.noVale({ usuario: yo.usuario }), 410)
    if (d === 'desconocido') return c.html(v.noVale({ usuario: yo.usuario, motivo: 'Ese equipo dice ser una Esme que no existe. No se puede conectar.' }), 400)
    return c.redirect(d.vuelta, 303)
  })

  // Lo que dice la app al mandar aquí el navegador: ?fallo (no pudo canjear), ?no (dijiste «Ahora no»), o nada (entró).
  r.get('/conectado', (c) => {
    const usuario = c.get('yo')?.usuario
    if (c.req.query('fallo')) return c.html(mensaje({ titulo: 'No se pudo terminar', antes: '', texto: 'Esme no pudo recoger tu sesión. Vuelve a Esme y pulsa «Entrar» otra vez.', tipo: 'mal', usuario }))
    if (c.req.query('no')) return c.html(mensaje({ titulo: 'No has entrado', antes: '', texto: 'Esme sigue sin tu cuenta en ese equipo. Si fue sin querer, vuelve a Esme y pulsa «Entrar». Puedes cerrar esta pestaña.', tipo: 'info', usuario }))
    return c.html(mensaje({ titulo: 'Esme ya tiene tu cuenta', antes: '', texto: 'Vuelve a Esme: ya has entrado. Puedes cerrar esta pestaña.', tipo: 'bien', usuario, destello: true }))
  })

  return r
}

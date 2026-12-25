// El panel del creador. Mirar no pide nada más; cambiar papeles, suspender, invitar, mover versiones o crear llaves
// pide el modo seguro (una cookie robada no basta para darle Esme Dev a nadie).
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { cifras } from '../../cifras/cifras.ts'
import { anularInvitacion, invitacionesRecientes, invitar } from '../../cuentas/invitaciones.ts'
import { crearLlave, llaves, revocarLlave } from '../../cuentas/llaves-api.ts'
import { esEvento, registroPanel, type VistaRegistro } from '../../cuentas/registro.ts'
import { cambiarEstado, cambiarPapel, cambiarPlan, PAPELES, PLANES, porId, type Papel, type Plan, type Usuario } from '../../cuentas/usuarios.ts'
import { todos, uno } from '../../db/base.ts'
import { agrupados, marcar as marcarFallo, saludDe, type EstadoFallo } from '../../fallos/fallos.ts'
import { nombreLimpio } from '../../nucleo/texto.ts'
import { buzon, marcar, type Opinion } from '../../opiniones/opiniones.ts'
import { detener, ficherosDe, fijarSalida, retirar, versionesDe } from '../../versiones/versiones.ts'
import { modoSeguro, soloCreador, type Entorno } from '../http.ts'
import * as v from '../vistas/panel.ts'
import { avisoDe, formulario } from './comun.ts'

export function rutasPanel(ctx: Ctx) {
  const r = new Hono<Entorno>()
  const seguro = modoSeguro(ctx)
  r.use('/panel', soloCreador)
  r.use('/panel/*', soloCreador)
  const base = (c: { get(k: 'yo'): Entorno['Variables']['yo'] } & Parameters<typeof avisoDe>[0]) => ({ usuario: c.get('yo')!.usuario, aviso: avisoDe(c), ahora: ctx.ahora() })

  r.get('/panel', (c) => c.html(v.cifras({ ...base(c), c: cifras(ctx) })))

  // ——— Personas ———
  r.get('/panel/personas', (c) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 100)
    const patron = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
    const lista = todos<Usuario & { dispositivos: number }>(ctx.db, `select u.*, (select count(*) from sesiones s where s.usuario_id = u.id and s.tipo = 'dispositivo' and s.revocada_en is null and s.expira_en > ?) as dispositivos
      from usuarios u ${q ? `where u.correo like ? escape '\\' or u.nombre like ? escape '\\'` : ''} order by u.creada_en desc limit 500`, ctx.ahora(), ...(q ? [patron, patron] : []))
    const total = Number(uno<{ n: number }>(ctx.db, 'select count(*) as n from usuarios')?.n ?? 0)
    return c.html(v.personas({ ...base(c), lista, q, total }))
  })

  r.post('/panel/personas/:id', seguro, async (c) => {
    const yo = c.get('yo')!
    const u = porId(ctx, c.req.param('id'))
    if (!u || u.papel === 'creador' || u.id === yo.usuario.id) return c.redirect('/panel/personas', 303)
    const f = await formulario(c), ip = c.get('ip')
    if (PAPELES.includes(f.papel as Papel) && f.papel !== 'creador' && f.papel !== u.papel) cambiarPapel(ctx, u.id, f.papel as Papel, yo.usuario.id, ip)
    if (PLANES.includes(f.plan as Plan) && f.plan !== u.plan) cambiarPlan(ctx, u.id, f.plan as Plan, yo.usuario.id, ip)
    if ((f.estado === 'activa' || f.estado === 'suspendida') && f.estado !== u.estado) cambiarEstado(ctx, u.id, f.estado, yo.usuario.id, ip)
    return c.redirect('/panel/personas?aviso=cambiado', 303)
  })

  // ——— Invitaciones ———
  r.get('/panel/invitaciones', (c) => c.html(v.invitaciones({ ...base(c), lista: invitacionesRecientes(ctx) })))

  r.post('/panel/invitaciones', seguro, async (c) => {
    const f = await formulario(c)
    const r1 = await invitar(ctx, { correo: f.correo, papel: f.papel, nota: f.nota }, c.get('yo')!.usuario, c.get('ip')).catch(() => ({ ok: false as const, motivo: 'correo' }))
    return c.redirect(`/panel/invitaciones?aviso=${r1.ok ? 'invitada' : 'invitacion-mal'}`, 303)
  })

  // Una invitación mandada por error (o por quien robó la sesión del creador) se anula antes de que alguien la use.
  r.post('/panel/invitaciones/:id/anular', seguro, (c) => {
    const yo = c.get('yo')!
    const hecho = anularInvitacion(ctx, c.req.param('id'), yo.usuario.id, yo.usuario.id, c.get('ip'))
    return c.redirect(`/panel/invitaciones?aviso=${hecho ? 'anulada' : 'anulada-mal'}`, 303)
  })

  // ——— Versiones ———
  // Cada versión que está saliendo lleva lo mismo que mira el freno: cuántas de sus instalaciones han caído.
  r.get('/panel/versiones', (c) => c.html(v.versiones({ ...base(c), freno: ctx.config.freno, lista: versionesDe(ctx).map((x) => ({
    ...x, ficheros: ficherosDe(ctx, x.id), salud: ['saliendo', 'completa', 'detenida'].includes(x.estado) ? saludDe(ctx, x.producto, x.version) : null,
  })) })))

  r.post('/panel/versiones/:id/:accion{(?:salida|detener|retirar)}', seguro, async (c) => {
    const yo = c.get('yo')!, id = c.req.param('id'), ip = c.get('ip')
    const accion = c.req.param('accion')
    const hecho = accion === 'salida' ? fijarSalida(ctx, id, Number((await formulario(c)).porcentaje), yo.usuario.id, ip).ok
      : accion === 'detener' ? detener(ctx, id, yo.usuario.id, ip) : retirar(ctx, id, yo.usuario.id, ip)
    return c.redirect(`/panel/versiones?aviso=${hecho ? 'cambiado' : 'version-mal'}`, 303)
  })

  // ——— Buzón ———
  r.get('/panel/buzon', (c) => c.html(v.buzon({ ...base(c), lista: buzon(ctx) })))
  r.post('/panel/buzon/:id', async (c) => {
    marcar(ctx, c.req.param('id'), (await formulario(c)).estado as Opinion['estado'])
    return c.redirect('/panel/buzon', 303)
  })

  // ——— Fallos ———
  r.get('/panel/fallos', (c) => c.html(v.fallos({ ...base(c), lista: agrupados(ctx), freno: ctx.config.freno })))
  r.post('/panel/fallos/:huella', async (c) => {
    marcarFallo(ctx, c.req.param('huella'), (await formulario(c)).estado as EstadoFallo)
    return c.redirect('/panel/fallos', 303)
  })

  // ——— Registro ———
  // Por defecto, lo delicado: el ruido (entradas fallidas sin cuenta) no puede empujarlo fuera de la vista. «Todo» va
  // por páginas y se filtra por evento, así que nada queda fuera de alcance.
  r.get('/panel/registro', (c) => {
    const ver: VistaRegistro = c.req.query('ver') === 'todo' ? 'todo' : 'delicado'
    const e = c.req.query('evento')
    const evento = esEvento(e) ? e : null
    const a = Number(c.req.query('antes'))
    const antes = Number.isSafeInteger(a) && a > 0 ? a : null
    const { filas, siguiente } = registroPanel(ctx, { ver, evento, antes })
    return c.html(v.registro({ ...base(c), lista: filas, ver, evento, antes, siguiente }))
  })

  // ——— Llaves de publicar ———
  r.get('/panel/llaves', (c) => c.html(v.llavesApi({ ...base(c), lista: llaves(ctx) })))

  r.post('/panel/llaves', seguro, async (c) => {
    const nombre = nombreLimpio((await formulario(c)).nombre)
    if (!nombre) return c.redirect('/panel/llaves?aviso=nombre-vacio', 303)
    const { llave } = crearLlave(ctx, nombre, c.get('yo')!.usuario.id, c.get('ip'))
    // La llave se enseña una vez, en esta respuesta (no viaja por la dirección ni queda en el historial).
    return c.html(v.llavesApi({ ...base(c), lista: llaves(ctx), nueva: llave }))
  })

  r.post('/panel/llaves/:id/revocar', seguro, (c) => {
    revocarLlave(ctx, c.req.param('id'), c.get('yo')!.usuario.id, c.get('ip'))
    return c.redirect('/panel/llaves?aviso=revocada', 303)
  })

  return r
}

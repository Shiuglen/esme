// Tu cuenta: perfil, passkeys, cuentas enlazadas, sesiones, cambiar el correo, descargar tus datos y borrarte. Lo
// delicado (añadir, quitar o renombrar una forma de entrar, cambiar el correo, exportar, borrar) pide el modo seguro.
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { cartas } from '../../cuentas/cartero.ts'
import { fallosDe } from '../../fallos/fallos.ts'
import { opinionesDe } from '../../opiniones/opiniones.ts'
import { borrar, crearCeremonia, gastarCeremonia, opcionesRegistro, passkeysDe, registrar, renombrar, VIDA_CEREMONIA_FUERA_MS } from '../../cuentas/passkeys.ts'
import { activos, desenlazar, empezar, identidadesDe, type ProveedorId } from '../../cuentas/proveedores.ts'
import { actividadDe, anotar } from '../../cuentas/registro.ts'
import { cerrarSesion, cerrarTodas, enModoSeguro, familiaDeAgente, sesionesDe } from '../../cuentas/sesiones.ts'
import { borrarCuenta, cambiarCorreo, cambiarPerfil, comoSeGuarda, normalizarCorreo } from '../../cuentas/usuarios.ts'
import { codigoCorreo, hmac, igualSeguro } from '../../nucleo/azar.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { conSesion, leerCookie, modoSeguro, ponerCookie, quitarCookie, type Entorno } from '../http.ts'
import * as v from '../vistas/cuenta.ts'
import { avisar, avisoDe, formulario, json, permitir, porIp } from './comun.ts'

export function rutasCuenta(ctx: Ctx) {
  const r = new Hono<Entorno>()
  const seguro = modoSeguro(ctx)
  r.use('/cuenta', conSesion)
  r.use('/cuenta/*', conSesion)

  r.get('/cuenta', (c) => {
    const yo = c.get('yo')!
    return c.html(v.cuenta({
      usuario: yo.usuario, sesionActual: yo.sesion.id, enModoSeguro: enModoSeguro(ctx, yo.sesion),
      passkeys: passkeysDe(ctx, yo.usuario.id), passkeysActivas: ctx.config.passkeys, identidades: identidadesDe(ctx, yo.usuario.id), proveedores: activos(ctx),
      sesiones: sesionesDe(ctx, yo.usuario.id), actividad: actividadDe(ctx, yo.usuario.id, 25), ahora: ctx.ahora(), aviso: avisoDe(c),
    }))
  })

  r.post('/cuenta/perfil', async (c) => {
    const f = await formulario(c)
    cambiarPerfil(ctx, c.get('yo')!.usuario.id, { nombre: f.nombre, avisos_producto: f.avisos_producto === '1' }, c.get('ip'))
    return c.redirect('/cuenta?aviso=guardado#perfil', 303)
  })

  // ——— Passkeys ———
  // En una dirección provisional no se añaden: una passkey atada a ella se rehace al pasar al dominio propio.
  r.post('/cuenta/passkeys/opciones', seguro, async (c) => {
    if (!ctx.config.passkeys) return c.json({ error: 'passkeys-paradas', mensaje: v.PASSKEYS_PARADAS }, 409)
    // Cada llamada crea una ceremonia, y el alta es abierta: sin límite, cualquiera con una cuenta llenaba la tabla.
    if (!permitir(c, ctx, porIp(c, 'passkey-alta'), LIMITES.passkeyAltaPorIp)) return c.json({ error: 'demasiadas', mensaje: 'Demasiados intentos. Espera unos minutos.' }, 429)
    return c.json(await opcionesRegistro(ctx, c.get('yo')!.usuario))
  })

  r.post('/cuenta/passkeys', seguro, async (c) => {
    if (!ctx.config.passkeys) return c.json({ error: 'passkeys-paradas', mensaje: v.PASSKEYS_PARADAS }, 409)
    const yo = c.get('yo')!
    const b = await json(c)
    if (!b) return c.json({ error: 'peticion', mensaje: 'Petición mal formada.' }, 400)
    const nombre = familiaDeAgente(c.req.header('user-agent'))
    const r1 = await registrar(ctx, yo.usuario, typeof b.ceremonia === 'string' ? b.ceremonia : undefined, b.respuesta as never, nombre, c.get('ip'))
    if (!r1.ok) return c.json({ error: 'passkey', mensaje: r1.motivo }, 400)
    await avisar(ctx, () => cartas.passkeyNueva(yo.usuario.correo, r1.passkey.nombre, `${ctx.config.url}/cuenta#entrar`))
    return c.json({ ir: '/cuenta?aviso=passkey#entrar' })
  })

  // El nombre es lo que mira la persona para saber qué passkeys son suyas: con una cookie robada no se puede disfrazar
  // una (modo seguro), y cada cambio queda en el registro.
  r.post('/cuenta/passkeys/:id/nombre', seguro, async (c) => {
    const r1 = renombrar(ctx, c.get('yo')!.usuario.id, c.req.param('id'), (await formulario(c)).nombre ?? '', c.get('ip'))
    return c.redirect(r1 === 'vacio' ? '/cuenta?aviso=nombre-vacio#entrar' : r1 === 'no-existe' ? '/cuenta#entrar' : '/cuenta?aviso=guardado#entrar', 303)
  })

  r.post('/cuenta/passkeys/:id/borrar', seguro, (c) => {
    borrar(ctx, c.get('yo')!.usuario.id, c.req.param('id'), c.get('ip'))
    return c.redirect('/cuenta?aviso=passkey-borrada#entrar', 303)
  })

  // ——— Enlazar Google, Apple o GitHub: un POST desde el formulario de la cuenta (pasa por la comprobación de origen), nunca un
  // GET que cualquier sitio pueda poner en marcha. Quitar una, también en modo seguro. ———
  r.post('/cuenta/enlazar/:p{(?:google|apple|github)}', seguro, (c) => {
    const p = c.req.param('p') as ProveedorId
    if (!activos(ctx).includes(p)) return c.redirect('/cuenta#entrar', 303)
    if (!permitir(c, ctx, porIp(c, 'oauth'), LIMITES.oauthPorIp)) return c.redirect('/cuenta?aviso=demasiados#entrar', 303)
    const { url, ceremonia } = empezar(ctx, p, { siguiente: '/cuenta', enlazarA: c.get('yo')!.usuario.id })
    ponerCookie(c, ctx, 'ceremonia', ceremonia, VIDA_CEREMONIA_FUERA_MS / 1000)
    return c.redirect(url, 303)
  })

  r.post('/cuenta/enlazadas/:p{(?:google|apple|github)}/:sujeto/quitar', seguro, (c) => {
    const quitada = desenlazar(ctx, c.get('yo')!.usuario.id, c.req.param('p') as ProveedorId, c.req.param('sujeto'), c.get('ip'))
    return c.redirect(quitada ? '/cuenta?aviso=enlace-quitado#entrar' : '/cuenta#entrar', 303)
  })

  // ——— Sesiones ———
  r.post('/cuenta/sesiones/cerrar-todas', (c) => {
    const yo = c.get('yo')!
    cerrarTodas(ctx, yo.usuario.id, yo.sesion.id, c.get('ip'))
    // Cerrar sesiones no quita las cuentas enlazadas: si hay, se recuerda revisarlas (son otra forma de entrar).
    if (identidadesDe(ctx, yo.usuario.id).length) return c.redirect('/cuenta?aviso=sesiones-cerradas-enlazadas#entrar', 303)
    return c.redirect('/cuenta?aviso=sesiones-cerradas#sesiones', 303)
  })

  r.post('/cuenta/sesiones/:id/cerrar', (c) => {
    const yo = c.get('yo')!
    const id = c.req.param('id')
    if (!sesionesDe(ctx, yo.usuario.id).some((s) => s.id === id)) return c.redirect('/cuenta#sesiones', 303)
    cerrarSesion(ctx, id, id === yo.sesion.id ? 'salió' : 'cerrada desde la cuenta', { usuario: yo.usuario.id, ip: c.get('ip') })
    if (id === yo.sesion.id) { quitarCookie(c, ctx, 'sesion'); return c.redirect('/entrar?aviso=salio', 303) }
    return c.redirect('/cuenta?aviso=sesion-cerrada#sesiones', 303)
  })

  // ——— Cambiar el correo: un código al nuevo (un intento) y un aviso al viejo. Pedirlo no dice si el correo nuevo ya es
  // de otra cuenta: el código sale igual, y el conflicto solo lo ve al confirmar quien tiene ese buzón. ———
  r.get('/cuenta/correo', seguro, (c) => c.html(v.cambiarCorreo({ usuario: c.get('yo')!.usuario, paso: leerCookie(c, ctx, 'cambio') && c.req.query('paso') === 'codigo' ? 'codigo' : 'pedir' })))

  r.post('/cuenta/correo', seguro, async (c) => {
    const yo = c.get('yo')!
    const f = await formulario(c)
    const nuevo = normalizarCorreo(f.nuevo)
    const fallo = (error: string, status: 400 | 409 | 429 | 503 = 400) => c.html(v.cambiarCorreo({ usuario: yo.usuario, paso: 'pedir', error, nuevo: String(f.nuevo ?? '').slice(0, 254) }), status)
    if (!nuevo) return fallo('Ese correo no parece válido.')
    if (nuevo === yo.usuario.correo) return fallo('Ese ya es tu correo.')
    if (!permitir(c, ctx, porIp(c, 'correo'), LIMITES.correoPorIp) || !permitir(c, ctx, `correo:${nuevo}`, LIMITES.correoPorDireccion)) return fallo('Has pedido muchos códigos seguidos. Espera un rato.', 429)
    const codigo = codigoCorreo()
    const ceremonia = crearCeremonia(ctx, 'cambio-correo', hmac(ctx.secreto, `cambio:${codigo}`), yo.usuario.id, { correo: nuevo }, VIDA_CEREMONIA_FUERA_MS)
    try { await ctx.cartero.enviar(cartas.cambioCorreo(nuevo, codigo, VIDA_CEREMONIA_FUERA_MS)) } catch { return fallo('No hemos podido mandar el correo ahora mismo.', 503) }
    ponerCookie(c, ctx, 'cambio', ceremonia, VIDA_CEREMONIA_FUERA_MS / 1000)
    return c.redirect('/cuenta/correo?paso=codigo', 303)
  })

  r.post('/cuenta/correo/confirmar', seguro, async (c) => {
    const yo = c.get('yo')!
    const codigo = ((await formulario(c)).codigo ?? '').replace(/\D/g, '')
    const ce = gastarCeremonia(ctx, leerCookie(c, ctx, 'cambio'), 'cambio-correo')
    quitarCookie(c, ctx, 'cambio')
    if (!ce || ce.usuario_id !== yo.usuario.id || codigo.length !== 6 || !igualSeguro(hmac(ctx.secreto, `cambio:${codigo}`), ce.reto)) {
      return c.html(v.cambiarCorreo({ usuario: yo.usuario, paso: 'pedir', error: 'Ese código no es o caducó. Pide otro.' }), 400)
    }
    const nuevo = String(ce.datosObj.correo)
    if (!cambiarCorreo(ctx, yo.usuario.id, nuevo, c.get('ip'))) return c.html(v.cambiarCorreo({ usuario: yo.usuario, paso: 'pedir', error: 'Ese correo ya es de otra cuenta de Esme.' }), 409)
    await avisar(ctx, () => cartas.correoCambiado(yo.usuario.correo, nuevo, `${ctx.config.url}/cuenta`))
    // Las cuentas enlazadas no dependen del correo: siguen pudiendo entrar. Si hay, se recuerda revisarlas.
    if (identidadesDe(ctx, yo.usuario.id).length) return c.redirect('/cuenta?aviso=correo-enlazadas#entrar', 303)
    return c.redirect('/cuenta?aviso=correo#perfil', 303)
  })

  // ——— Tus datos ———
  r.get('/cuenta/exportar', seguro, (c) => {
    const yo = c.get('yo')!
    const u = yo.usuario
    anotar(ctx, 'datos_exportados', { usuario: u.id, ip: c.get('ip') })
    const datos = {
      formato: 'esme-faro-datos/1', exportado: new Date(ctx.ahora()).toISOString(),
      cuenta: { id: u.id, correo: u.correo, nombre: u.nombre, avatar: u.avatar, idioma: u.idioma, papel: u.papel, plan: u.plan, estado: u.estado, avisos_producto: !!u.avisos_producto, creada: iso(u.creada_en), ultima_vez: iso(u.ultima_vez) },
      cuentas_enlazadas: identidadesDe(ctx, u.id).map((i) => ({ proveedor: i.proveedor, correo: i.correo, enlazada: iso(i.creada_en) })),
      passkeys: passkeysDe(ctx, u.id).map((p) => ({ nombre: p.nombre, creada: iso(p.creada_en), usada: iso(p.usada_en), sincronizada: !!p.respaldada, tipo: p.tipo_dispositivo })),
      sesiones: sesionesDe(ctx, u.id).map((s) => ({ tipo: s.tipo, donde: v.nombreSesion(s), metodo: s.metodo, creada: iso(s.creada_en), usada: iso(s.usada_en), ip: s.ip, version: s.version })),
      actividad: actividadDe(ctx, u.id, 1000).map((f) => ({ que: v.textoEvento(f), evento: f.evento, cuando: iso(f.creado_en), ip: f.ip })),
      opiniones: opinionesDe(ctx, u.id).map((o) => ({ tipo: o.tipo, texto: o.texto, version: o.version, estado: o.estado, cuando: iso(o.creada_en) })),
      // Los fallos que mandó tu app con tu cuenta (los que llegaron sin cuenta no se pueden saber tuyos).
      fallos: fallosDe(ctx, u.id).map((x) => ({
        producto: x.producto, version: x.version, sistema: x.sistema, proceso: x.proceso, tipo: x.tipo, mensaje: x.mensaje, pila: x.pila,
        veces: x.veces, primera: iso(x.primera), ultima: iso(x.ultima), tras_actualizar: !!x.tras_actualizar,
      })),
    }
    c.header('content-disposition', 'attachment; filename="esme-cuenta.json"')
    return c.body(JSON.stringify(datos, null, 2), 200, { 'content-type': 'application/json; charset=utf-8' })
  })

  r.post('/cuenta/borrar', seguro, async (c) => {
    const yo = c.get('yo')!
    if (yo.usuario.papel === 'creador') return c.redirect('/cuenta#datos', 303)
    // Se compara con el correo tal como se guarda, sin validarlo: una cuenta de antes con un correo que hoy no valdría
    // también tiene que poder borrarse.
    if (comoSeGuarda((await formulario(c)).confirmar) !== yo.usuario.correo) return c.redirect('/cuenta?aviso=no-confirmado#datos', 303)
    const correo = yo.usuario.correo
    borrarCuenta(ctx, yo.usuario.id, c.get('ip'))
    quitarCookie(c, ctx, 'sesion')
    await avisar(ctx, () => cartas.cuentaBorrada(correo))
    return c.redirect('/entrar?aviso=borrada', 303)
  })

  return r
}

const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null)

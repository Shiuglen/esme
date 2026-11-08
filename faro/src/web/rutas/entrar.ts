// Entrar y salir: código por correo (y su enlace), passkey, Google, Apple y GitHub, volver a demostrar quién eres e
// invitaciones. Las respuestas no dicen si un correo tiene cuenta: el alta es abierta y el código llega igual.
import { Hono } from 'hono'
import type { Ctx } from '../../contexto.ts'
import { comprobarCodigo, consumirEnlace, emitirEntrada, INTENTOS_MAXIMOS, intento, siguienteSeguro, verEnlace, VIDA_ENTRADA_MS } from '../../cuentas/entrada-correo.ts'
import { aceptar, NOMBRE_PAPEL, verInvitacion } from '../../cuentas/invitaciones.ts'
import { entrar as entrarConPasskey, opcionesEntrada, passkeysDe, VIDA_CEREMONIA_FUERA_MS } from '../../cuentas/passkeys.ts'
import { cartas } from '../../cuentas/cartero.ts'
import { activos, empezar, NOMBRES, resolver, terminar, type Perfil, type ProveedorId } from '../../cuentas/proveedores.ts'
import { anotar, anotarEntradaFallida } from '../../cuentas/registro.ts'
import { cerrarSesion, reautenticada } from '../../cuentas/sesiones.ts'
import { normalizarCorreo, obtenerOCrear, porId, type Usuario } from '../../cuentas/usuarios.ts'
import { LIMITES } from '../../nucleo/limites.ts'
import { conSesion, leerCookie, ponerCookie, quitarCookie, type Entorno } from '../http.ts'
import * as v from '../vistas/entrar.ts'
import { avisar, AVISOS, avisoDe, entrarComo, formulario, json, permitir, porIp } from './comun.ts'

const CODIGO_PARADO = 'Hubo demasiados códigos fallados con este correo y la entrada con código está parada un día. Usa el enlace del correo o una passkey.'

export function rutasEntrar(ctx: Ctx) {
  const r = new Hono<Entorno>()
  const proveedores = () => activos(ctx)

  r.get('/entrar', (c) => {
    const siguiente = siguienteSeguro(c.req.query('siguiente'))
    if (c.get('yo')) return c.redirect(siguiente ?? '/cuenta', 303)
    const a = avisoDe(c)
    return c.html(v.entrar({ siguiente, proveedores: proveedores(), passkeys: ctx.config.passkeys, error: a?.tipo === 'mal' ? a.texto : null, info: a?.tipo !== 'mal' ? a?.texto : null }))
  })

  // ——— Código por correo ———
  r.post('/entrar/correo', async (c) => {
    const f = await formulario(c)
    const siguiente = siguienteSeguro(f.siguiente)
    const correo = normalizarCorreo(f.correo)
    const volver = (error: string, status: 400 | 429 | 503 = 400) =>
      c.html(v.entrar({ siguiente, proveedores: proveedores(), passkeys: ctx.config.passkeys, error, correo: String(f.correo ?? '').slice(0, 254) }), status)
    if (!correo) return volver('Ese correo no parece válido. Revísalo.')
    if (!permitir(c, ctx, porIp(c, 'correo'), LIMITES.correoPorIp) || !permitir(c, ctx, `correo:${correo}`, LIMITES.correoPorDireccion)) {
      return volver('Has pedido muchos códigos seguidos. Espera un rato y vuelve a intentarlo.', 429)
    }
    let id: string
    try { id = await emitirEntrada(ctx, correo, { ip: c.get('ip'), siguiente }) } catch (e) {
      console.error(`[faro] no se pudo mandar el código: ${e instanceof Error ? e.message : String(e)}`)
      return volver('No hemos podido mandar el correo ahora mismo. Inténtalo en un rato.', 503)
    }
    ponerCookie(c, ctx, 'intento', id, VIDA_ENTRADA_MS / 1000)
    return c.redirect('/entrar/codigo', 303)
  })

  r.get('/entrar/codigo', (c) => {
    const f = intento(ctx, leerCookie(c, ctx, 'intento'))
    if (!f || f.usada_en || ctx.ahora() >= f.expira_en) return c.redirect('/entrar?aviso=caducado', 303)
    return c.html(v.codigo({ correo: f.correo, siguiente: f.siguiente, accion: '/entrar/codigo' }))
  })

  r.post('/entrar/codigo', async (c) => {
    const id = leerCookie(c, ctx, 'intento')
    const f = intento(ctx, id)
    if (!id || !f) return c.redirect('/entrar?aviso=caducado', 303)
    if (!permitir(c, ctx, porIp(c, 'codigo'), LIMITES.codigoPorIp)) {
      return c.html(v.codigo({ correo: f.correo, siguiente: f.siguiente, accion: '/entrar/codigo', error: 'Demasiados intentos desde aquí. Espera unos minutos.' }), 429)
    }
    const r1 = comprobarCodigo(ctx, id, (await formulario(c)).codigo ?? '', c.get('ip'))
    if (!r1.ok) {
      if (r1.motivo === 'incorrecto') {
        const quedan = INTENTOS_MAXIMOS - (intento(ctx, id)?.intentos ?? INTENTOS_MAXIMOS)
        anotarEntradaFallida(ctx, { ip: c.get('ip'), datos: { via: 'codigo' } })
        return c.html(v.codigo({ correo: f.correo, siguiente: f.siguiente, accion: '/entrar/codigo', error: `Ese código no es. ${quedan === 1 ? 'Te queda un intento.' : `Te quedan ${quedan} intentos.`}` }), 400)
      }
      if (r1.recienParado) await avisar(ctx, () => cartas.codigoParado(f.correo))
      quitarCookie(c, ctx, 'intento')
      const aviso = r1.motivo === 'intentos' ? 'intentos' : r1.motivo === 'parado' ? 'codigo-parado' : r1.motivo === 'anulado' ? 'codigo-anulado' : 'caducado'
      return c.redirect(`/entrar?aviso=${aviso}`, 303)
    }
    const { usuario } = obtenerOCrear(ctx, r1.correo, { ip: c.get('ip'), via: 'correo' })
    const e = await entrarComo(c, ctx, usuario, 'correo', r1.siguiente)
    return e.ok ? c.redirect(e.ir, 303) : c.html(v.mensaje({ titulo: 'No puedes entrar', antes: 'Tu cuenta', texto: e.motivo, tipo: 'mal' }), 403)
  })

  // ——— El enlace del correo: se confirma con un botón (los escáneres de correo abren enlaces solos) ———
  r.get('/entrar/enlace', (c) => {
    const t = c.req.query('t') ?? ''
    const f = verEnlace(ctx, t)
    if (!f) return c.html(v.mensaje({ titulo: 'Ese enlace ya no vale', antes: 'Enlace del correo', texto: AVISOS.caducado.texto, tipo: 'mal', boton: { texto: 'Volver a entrar', url: '/entrar' } }), 410)
    return c.html(v.confirmarEnlace({ correo: f.correo, token: t }))
  })

  r.post('/entrar/enlace', async (c) => {
    const r1 = consumirEnlace(ctx, (await formulario(c)).t ?? '')
    if (!r1.ok) return c.redirect('/entrar?aviso=caducado', 303)
    const { usuario } = obtenerOCrear(ctx, r1.correo, { ip: c.get('ip'), via: 'enlace' })
    // Adónde ir después lo eligió quien pidió el código, que puede no ser quien abre el correo: solo se sigue en el
    // navegador que lo pidió (trae la cookie de ese intento). Abierto en otro, se entra igual, pero a la cuenta.
    const siguiente = leerCookie(c, ctx, 'intento') === r1.id ? r1.siguiente : null
    const e = await entrarComo(c, ctx, usuario, 'enlace', siguiente)
    return e.ok ? c.redirect(e.ir, 303) : c.html(v.mensaje({ titulo: 'No puedes entrar', antes: 'Tu cuenta', texto: e.motivo, tipo: 'mal' }), 403)
  })

  // ——— Passkey ———
  r.post('/entrar/passkey/opciones', async (c) => {
    if (!permitir(c, ctx, porIp(c, 'passkey'), LIMITES.passkeyPorIp)) return c.json({ error: 'demasiadas', mensaje: 'Demasiados intentos. Espera unos minutos.' }, 429)
    return c.json(await opcionesEntrada(ctx))
  })

  r.post('/entrar/passkey', async (c) => {
    // Con su propio límite (no gasta el de las opciones) y sin anotar nada si no había reto: si no, cualquiera sin
    // cuenta llenaría el registro (y el disco) a base de peticiones vacías.
    if (!permitir(c, ctx, porIp(c, 'passkey-entrar'), LIMITES.passkeyEntrarPorIp)) return c.json({ error: 'demasiadas', mensaje: 'Demasiados intentos. Espera unos minutos.' }, 429)
    const b = await json(c)
    if (!b) return c.json({ error: 'peticion', mensaje: 'Petición mal formada.' }, 400)
    const r1 = await entrarConPasskey(ctx, typeof b.ceremonia === 'string' ? b.ceremonia : undefined, b.respuesta as never)
    if (!r1.ok) {
      // Solo es un intento de entrar el que traía una ceremonia viva (pedida en /opciones, que tiene su límite): un
      // cuerpo vacío repetido no escribe en el registro.
      if (!r1.sinCeremonia) anotarEntradaFallida(ctx, { ip: c.get('ip'), datos: { via: 'passkey' } })
      return c.json({ error: 'passkey', mensaje: r1.motivo, ...(r1.desconocida ? { olvidar: { rpID: ctx.config.rpId } } : {}) }, 400)
    }
    const e = await entrarComo(c, ctx, r1.usuario, 'passkey', b.siguiente)
    return e.ok ? c.json({ ir: e.ir }) : c.json({ error: 'suspendida', mensaje: e.motivo }, 403)
  })

  // ——— Google, Apple y GitHub ———
  const proveedor = (p: string): ProveedorId | null => (proveedores() as string[]).includes(p) ? p as ProveedorId : null

  /** Una cuenta de Google, Apple o GitHub se acaba de enlazar a `u` (a mano o por su correo verificado): se le avisa por correo. */
  const avisarEnlace = (u: Usuario, p: ProveedorId, perfil: Perfil) =>
    avisar(ctx, () => cartas.identidadEnlazada(u.correo, NOMBRES[p], perfil.correo, `${ctx.config.url}/cuenta#entrar`))

  r.get('/entrar/:p{(?:google|apple|github)}', (c) => {
    const p = proveedor(c.req.param('p'))
    if (!p) return c.redirect('/entrar', 303)
    const siguiente = siguienteSeguro(c.req.query('siguiente'))
    if (!permitir(c, ctx, porIp(c, 'oauth'), LIMITES.oauthPorIp)) {
      return c.html(v.entrar({ siguiente, proveedores: proveedores(), passkeys: ctx.config.passkeys, error: 'Demasiados intentos desde aquí. Espera unos minutos y vuelve a intentarlo.' }), 429)
    }
    const { url, ceremonia } = empezar(ctx, p, { siguiente })
    ponerCookie(c, ctx, 'ceremonia', ceremonia, VIDA_CEREMONIA_FUERA_MS / 1000)
    return c.redirect(url, 302)
  })

  // Apple vuelve con un POST desde appleid.apple.com (form_post: es la única forma de que dé el nombre). Ese POST no
  // trae las cookies del Faro (SameSite=Lax), así que aquí no se comprueba nada: solo se pasa lo que manda Apple al GET
  // de la vuelta, que sí las trae y lo comprueba todo, como con Google. Por eso este POST puede venir de otro sitio
  // (http.ts lo deja pasar): no lee cookies, no escribe nada y no hace nada que no haga ya ese GET, que cualquier
  // página puede abrir. Solo viajan los campos de Apple, acotados; del `user` (JSON) solo el nombre: el correo sale
  // del id_token, que va firmado.
  r.post('/entrar/apple/vuelta', async (c) => {
    const f = await formulario(c)
    const q = new URLSearchParams()
    const campo = (k: string, max: number) => { const x = f[k]; if (typeof x === 'string' && x && x.length <= max) q.set(k, x) }
    campo('code', 2048); campo('state', 256); campo('error', 64)
    const nombre = nombreDeApple(f.user)
    if (nombre) q.set('nombre', nombre)
    return c.redirect(`/entrar/apple/vuelta?${q}`, 303)
  })

  r.get('/entrar/:p{(?:google|apple|github)}/vuelta', async (c) => {
    const p = proveedor(c.req.param('p'))
    if (!p) return c.redirect('/entrar', 303)
    const vuelta = await terminar(ctx, p, leerCookie(c, ctx, 'ceremonia'), {
      code: c.req.query('code'), state: c.req.query('state'), error: c.req.query('error'), ...(p === 'apple' ? { nombre: c.req.query('nombre') } : {}),
    })
    // Una vuelta sin el state de la ceremonia no es de ella: la cookie se queda para la vuelta de verdad.
    if (vuelta.ok || !vuelta.ajena) quitarCookie(c, ctx, 'ceremonia')
    const fallo = (motivo: string, status: 400 | 403 | 409 = 400) => c.html(v.entrar({ siguiente: null, proveedores: proveedores(), passkeys: ctx.config.passkeys, error: motivo }), status)
    if (!vuelta.ok) return fallo(vuelta.motivo)
    if (vuelta.enlazarA) {
      const yo = c.get('yo')
      if (!yo || yo.usuario.id !== vuelta.enlazarA) return fallo('Para enlazar una cuenta tienes que seguir dentro de la tuya. Vuelve a intentarlo.', 403)
      const id = resolver(ctx, p, vuelta.perfil, { enlazarA: yo.usuario.id, ip: c.get('ip') })
      if (id.ok && id.enlazada) await avisarEnlace(id.usuario, p, vuelta.perfil)
      return c.redirect(`/cuenta?aviso=${id.ok ? 'enlazada' : 'enlace-ocupado'}#entrar`, 303)
    }
    const id = resolver(ctx, p, vuelta.perfil, { ip: c.get('ip') })
    if (!id.ok) return fallo(id.motivo, 409)
    if (id.enlazada) await avisarEnlace(id.usuario, p, vuelta.perfil)
    const e = await entrarComo(c, ctx, id.usuario, p, vuelta.siguiente)
    return e.ok ? c.redirect(e.ir, 303) : fallo(e.motivo, 403)
  })

  // ——— Salir ———
  r.post('/salir', (c) => {
    const yo = c.get('yo')
    if (yo) {
      cerrarSesion(ctx, yo.sesion.id, 'salió')
      anotar(ctx, 'salio', { usuario: yo.usuario.id, ip: c.get('ip') })
    }
    quitarCookie(c, ctx, 'sesion')
    return c.redirect('/entrar?aviso=salio', 303)
  })

  // ——— Modo seguro: volver a demostrar quién eres ———
  r.get('/reautenticar', conSesion, (c) => {
    const yo = c.get('yo')!
    return c.html(v.reautenticar({ usuario: yo.usuario, siguiente: siguienteSeguro(c.req.query('siguiente')), tienePasskeys: passkeysDe(ctx, yo.usuario.id).length > 0 }))
  })

  r.post('/reautenticar/passkey/opciones', conSesion, async (c) => {
    if (!permitir(c, ctx, porIp(c, 'passkey'), LIMITES.passkeyPorIp)) return c.json({ error: 'demasiadas', mensaje: 'Demasiados intentos. Espera unos minutos.' }, 429)
    return c.json(await opcionesEntrada(ctx))
  })

  r.post('/reautenticar/passkey', conSesion, async (c) => {
    const yo = c.get('yo')!
    const b = await json(c)
    if (!b) return c.json({ error: 'peticion', mensaje: 'Petición mal formada.' }, 400)
    const r1 = await entrarConPasskey(ctx, typeof b.ceremonia === 'string' ? b.ceremonia : undefined, b.respuesta as never, yo.usuario.id)
    if (!r1.ok) return c.json({ error: 'passkey', mensaje: r1.motivo }, 400)
    reautenticada(ctx, yo.sesion.id)
    return c.json({ ir: siguienteSeguro(b.siguiente) ?? '/cuenta' })
  })

  r.post('/reautenticar/correo', conSesion, async (c) => {
    const yo = c.get('yo')!
    const siguiente = siguienteSeguro((await formulario(c)).siguiente)
    const fallo = (error: string, status: 429 | 503) => c.html(v.reautenticar({ usuario: yo.usuario, siguiente, tienePasskeys: passkeysDe(ctx, yo.usuario.id).length > 0, error }), status)
    if (!permitir(c, ctx, porIp(c, 'correo'), LIMITES.correoPorIp) || !permitir(c, ctx, `correo:${yo.usuario.correo}`, LIMITES.correoPorDireccion)) {
      return fallo('Has pedido muchos códigos seguidos. Espera un rato.', 429)
    }
    try { ponerCookie(c, ctx, 'intento', await emitirEntrada(ctx, yo.usuario.correo, { ip: c.get('ip'), siguiente }), VIDA_ENTRADA_MS / 1000) } catch {
      return fallo('No hemos podido mandar el correo ahora mismo. Inténtalo en un rato.', 503)
    }
    return c.redirect('/reautenticar/codigo', 303)
  })

  r.get('/reautenticar/codigo', conSesion, (c) => {
    const f = intento(ctx, leerCookie(c, ctx, 'intento'))
    if (!f || f.usada_en || ctx.ahora() >= f.expira_en) return c.redirect('/reautenticar', 303)
    return c.html(v.codigo({ correo: f.correo, siguiente: f.siguiente, accion: '/reautenticar/codigo', titulo: 'Confirma que eres tú' }))
  })

  r.post('/reautenticar/codigo', conSesion, async (c) => {
    const yo = c.get('yo')!
    const id = leerCookie(c, ctx, 'intento')
    const f = intento(ctx, id)
    if (!id || !f) return c.redirect('/reautenticar', 303)
    if (!permitir(c, ctx, porIp(c, 'codigo'), LIMITES.codigoPorIp)) return c.redirect('/reautenticar', 303)
    const r1 = comprobarCodigo(ctx, id, (await formulario(c)).codigo ?? '', c.get('ip'))
    if (!r1.ok) {
      if (r1.motivo === 'incorrecto') return c.html(v.codigo({ correo: f.correo, siguiente: f.siguiente, accion: '/reautenticar/codigo', titulo: 'Confirma que eres tú', error: 'Ese código no es.' }), 400)
      quitarCookie(c, ctx, 'intento')
      if (r1.motivo === 'parado') {
        if (r1.recienParado) await avisar(ctx, () => cartas.codigoParado(f.correo))
        return c.html(v.reautenticar({ usuario: yo.usuario, siguiente: f.siguiente, tienePasskeys: passkeysDe(ctx, yo.usuario.id).length > 0, error: CODIGO_PARADO }), 429)
      }
      return c.redirect('/reautenticar', 303)
    }
    quitarCookie(c, ctx, 'intento')
    if (r1.correo !== yo.usuario.correo) return c.redirect('/reautenticar', 303)
    reautenticada(ctx, yo.sesion.id)
    return c.redirect(r1.siguiente ?? '/cuenta', 303)
  })

  // ——— Invitaciones ———
  r.get('/invitacion/:t', (c) => {
    const t = c.req.param('t')
    const i = verInvitacion(ctx, t)
    if (!i) return c.html(v.mensaje({ titulo: 'Esa invitación ya no vale', antes: 'Invitación', texto: 'Ya se usó o caducó (duran 7 días). Pide a quien te invitó que te mande otra.', tipo: 'mal', usuario: c.get('yo')?.usuario }), 410)
    const quien = (i.invitado_por && porId(ctx, i.invitado_por)?.nombre) || 'El equipo de Esme'
    return c.html(v.invitacion({ quien, papel: NOMBRE_PAPEL[i.papel], nota: i.nota, correo: i.correo, token: t, usuario: c.get('yo')?.usuario, passkeys: ctx.config.passkeys }))
  })

  r.post('/invitacion/:t', async (c) => {
    const r1 = aceptar(ctx, c.req.param('t'), c.get('ip'))
    if (!r1.ok) return c.html(v.mensaje({ titulo: 'Esa invitación ya no vale', antes: 'Invitación', texto: r1.motivo, tipo: 'mal' }), 410)
    const e = await entrarComo(c, ctx, r1.usuario, 'invitacion', ctx.config.passkeys ? '/cuenta?aviso=bienvenida' : '/cuenta?aviso=dentro')
    return e.ok ? c.redirect(e.ir, 303) : c.html(v.mensaje({ titulo: 'No puedes entrar', antes: 'Invitación', texto: e.motivo, tipo: 'mal' }), 403)
  })

  return r
}

/** El nombre del `user` que manda Apple la primera vez: `{"name":{"firstName":"Ana","lastName":"García"}}`. */
export function nombreDeApple(user: unknown): string {
  if (typeof user !== 'string' || user.length > 4096) return ''
  try {
    const n = (JSON.parse(user) as { name?: { firstName?: unknown; lastName?: unknown } }).name
    const partes = [n?.firstName, n?.lastName].filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean)
    return partes.join(' ').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80)
  } catch { return '' }
}

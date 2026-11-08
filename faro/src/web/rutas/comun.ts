// Lo que comparten las rutas: abrir una sesión web (con su aviso por correo si el dispositivo es nuevo), leer
// formularios y JSON con tope, los límites de ritmo y los avisos que viajan por la dirección (por código, nunca texto).
import type { Ctx } from '../../contexto.ts'
import { cartas } from '../../cuentas/cartero.ts'
import { siguienteSeguro } from '../../cuentas/entrada-correo.ts'
import { secreto } from '../../nucleo/azar.ts'
import { cerrarSesion, crearSesionWeb, DURACION, esNavegadorNuevo, familiaDeAgente, type Metodo } from '../../cuentas/sesiones.ts'
import type { Usuario } from '../../cuentas/usuarios.ts'
import type { Limite } from '../../nucleo/limites.ts'
import { ipAproximada, ipDeLimite, leerCookie, ponerCookie, quitarCookie, type C } from '../http.ts'
import { fechaTexto } from '../vistas/plantilla.ts'

export type Entrada = { ok: true; ir: string } | { ok: false; motivo: string }

/** Lo que dura la cookie que marca el navegador (el máximo que guardan los navegadores). No da acceso a nada: solo dice
 *  «aquí ya se entró», para no avisar cada vez. */
const VIDA_NAVEGADOR_S = 400 * 86_400

/** Abre la sesión web de `u` en este navegador (cierra la que hubiera) y avisa por correo si el sitio es nuevo. */
export async function entrarComo(c: C, ctx: Ctx, u: Usuario, metodo: Metodo, siguiente: unknown): Promise<Entrada> {
  if (u.estado !== 'activa') return { ok: false, motivo: 'Tu cuenta está suspendida. Si crees que es un error, escribe al equipo de Esme.' }
  const antes = c.get('yo')
  if (antes) cerrarSesion(ctx, antes.sesion.id, 'nueva entrada')
  const agente = c.req.header('user-agent') ?? null
  const previa = leerCookie(c, ctx, 'navegador')
  const navegador = previa && /^[\w-]{20,100}$/.test(previa) ? previa : secreto()
  const { sesion, cookie } = crearSesionWeb(ctx, u, { metodo, ip: c.get('ip'), agente, navegador })
  ponerCookie(c, ctx, 'sesion', cookie, DURACION.webMaxima / 1000)
  ponerCookie(c, ctx, 'navegador', navegador, VIDA_NAVEGADOR_S)
  quitarCookie(c, ctx, 'intento')
  if (esNavegadorNuevo(ctx, u.id, sesion)) {
    await avisar(ctx, () => cartas.dispositivoNuevo(u.correo, familiaDeAgente(agente), fechaTexto(sesion.creada_en), ipAproximada(c.get('ip')), `${ctx.config.url}/cuenta#sesiones`))
  }
  return { ok: true, ir: siguienteSeguro(siguiente) ?? '/cuenta' }
}

/** Manda un correo de aviso sin tumbar la petición si el correo falla (el aviso es un extra, no una condición). */
export async function avisar(ctx: Ctx, carta: () => ReturnType<(typeof cartas)[keyof typeof cartas]>) {
  try { await ctx.cartero.enviar(carta()) } catch (e) { console.error(`[faro] no se pudo mandar un aviso: ${e instanceof Error ? e.message : String(e)}`) }
}

export const permitir = (c: C, ctx: Ctx, clave: string, l: Limite) => ctx.limites.permitir(clave, l, ctx.ahora())
/** La clave de un límite por IP: una IPv6 cuenta por su /64 (ver ipDeLimite). */
export const porIp = (c: C, nombre: string) => `${nombre}:${ipDeLimite(c.get('ip'))}`

/** Un formulario como mapa de textos (los ficheros no se aceptan en la web). */
export async function formulario(c: C): Promise<Record<string, string>> {
  const tipo = c.req.header('content-type') ?? ''
  if (!tipo.startsWith('application/x-www-form-urlencoded') && !tipo.startsWith('multipart/form-data')) return {}
  const b = await c.req.parseBody({ all: false })
  const r: Record<string, string> = {}
  for (const [k, v] of Object.entries(b)) if (typeof v === 'string') r[k] = v
  return r
}

/** El JSON del cuerpo, o null si no es JSON (o no es un objeto). */
export async function json(c: C): Promise<Record<string, unknown> | null> {
  if (!(c.req.header('content-type') ?? '').startsWith('application/json')) return null
  try {
    const v = await c.req.json()
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
  } catch { return null }
}

/** Avisos que viajan en la dirección (`?aviso=guardado`): solo códigos conocidos, nunca texto de fuera. */
export const AVISOS: Record<string, { texto: string; tipo: 'bien' | 'mal' | 'info' }> = {
  caducado: { texto: 'Ese código o enlace caducó o ya se usó. Pide otro.', tipo: 'mal' },
  intentos: { texto: 'Demasiados intentos con ese código. Pide otro.', tipo: 'mal' },
  'codigo-anulado': { texto: 'Ese código ya no vale: pediste otro después. Entra con el enlace del último correo o pide otro código.', tipo: 'mal' },
  'codigo-parado': { texto: 'Hubo demasiados códigos fallados con ese correo y la entrada con código está parada un día. Entra con el enlace del correo que te mandamos o con una passkey.', tipo: 'mal' },
  salio: { texto: 'Has salido de tu cuenta.', tipo: 'info' },
  borrada: { texto: 'Tu cuenta se ha borrado. Gracias por probar Esme.', tipo: 'info' },
  guardado: { texto: 'Guardado.', tipo: 'bien' },
  'nombre-vacio': { texto: 'Ese nombre se queda en blanco: solo tenía espacios, comillas «» o caracteres que no se ven. Escribe uno con letras o números; no se ha cambiado nada.', tipo: 'mal' },
  bienvenida: { texto: 'Ya estás dentro. Añade una passkey para entrar sin códigos la próxima vez.', tipo: 'bien' },
  dentro: { texto: 'Ya estás dentro. La próxima vez entras con un código que te llega al correo.', tipo: 'bien' },
  passkey: { texto: 'Passkey añadida: ya puedes entrar con ella.', tipo: 'bien' },
  'passkey-borrada': { texto: 'Passkey borrada.', tipo: 'info' },
  enlazada: { texto: 'Cuenta enlazada: ya puedes entrar con ella.', tipo: 'bien' },
  'enlace-ocupado': { texto: 'Esa cuenta ya está enlazada a otra cuenta de Esme.', tipo: 'mal' },
  'enlace-quitado': { texto: 'Cuenta enlazada quitada: ya no se puede entrar con ella.', tipo: 'info' },
  demasiados: { texto: 'Demasiados intentos seguidos. Espera unos minutos y vuelve a intentarlo.', tipo: 'mal' },
  'sesion-cerrada': { texto: 'Sesión cerrada.', tipo: 'info' },
  'sesiones-cerradas': { texto: 'Has cerrado tus otras sesiones.', tipo: 'info' },
  'sesiones-cerradas-enlazadas': { texto: 'Has cerrado tus otras sesiones. Tus cuentas enlazadas (Google, Apple o GitHub) siguen pudiendo entrar: revisa que sean tuyas y quita las que no.', tipo: 'info' },
  correo: { texto: 'Tu correo ha cambiado.', tipo: 'bien' },
  'correo-enlazadas': { texto: 'Tu correo ha cambiado. Tus cuentas enlazadas (Google, Apple o GitHub) siguen pudiendo entrar: revisa que sean tuyas y quita las que no.', tipo: 'bien' },
  'correo-mal': { texto: 'Ese código no es el que mandamos. Pide otro.', tipo: 'mal' },
  'no-confirmado': { texto: 'Para borrar la cuenta, escribe tu correo exactamente.', tipo: 'mal' },
  invitada: { texto: 'Invitación mandada.', tipo: 'bien' },
  'invitacion-mal': { texto: 'No se pudo invitar: revisa el correo.', tipo: 'mal' },
  anulada: { texto: 'Invitación anulada: ese enlace ya no sirve.', tipo: 'info' },
  'anulada-mal': { texto: 'Esa invitación ya se usó o ya no vale, así que no hay nada que anular.', tipo: 'mal' },
  cambiado: { texto: 'Cambiado.', tipo: 'bien' },
  'version-mal': { texto: 'Esa versión no admite ese cambio ahora.', tipo: 'mal' },
  revocada: { texto: 'Llave revocada.', tipo: 'info' },
  conectado: { texto: 'Listo: vuelve a Esme, ya está conectada.', tipo: 'bien' },
}
export const avisoDe = (c: C) => AVISOS[c.req.query('aviso') ?? ''] ?? null

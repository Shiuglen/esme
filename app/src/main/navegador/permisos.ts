// Lo que tiene consecuencias no se hace sin la persona: «te necesita». Regla pura, con mutantes en su prueba.
//
// Tiene consecuencias: pulsar algo cuyo nombre es comprar, pagar, enviar, borrar, publicar, confirmar…; enviar un
// formulario que pide una contraseña o un pago (con el botón o con Intro); escribir en un campo de contraseña o de
// tarjeta; y descargar. Y hay algo que no se hace NUNCA, ni con permiso: teclear en una página una clave del llavero
// (o algo con forma de clave). Si la IA quiere, que te lo pida a ti.
import type { AccionNavegador, Consecuencia, ElementoFoto, Foto } from './tipos'

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

// Verbos que se hacen y no se deshacen. Estrechos a propósito («Métodos de pago» o «Ver mi pedido» no cuentan).
const CONSECUENTES = [
  'comprar', 'compra ya', 'compra ahora', 'finalizar compra', 'confirmar compra', 'pagar', 'paga', 'pagar ahora',
  'realizar pedido', 'hacer pedido', 'tramitar pedido', 'tramitar', 'enviar', 'envia', 'mandar', 'borrar', 'borra',
  'eliminar', 'elimina', 'suprimir', 'publicar', 'publica', 'confirmar', 'confirma', 'firmar', 'transferir',
  'donar', 'suscribirse', 'suscribirme', 'darse de baja', 'darme de baja', 'reservar', 'contratar',
  'buy', 'buy now', 'purchase', 'pay', 'pay now', 'place order', 'order now', 'checkout', 'check out', 'send',
  'submit', 'delete', 'remove', 'publish', 'post', 'confirm', 'transfer', 'donate', 'subscribe', 'unsubscribe', 'book now',
]
const VERBO = new RegExp(`(^|[^a-z0-9])(${CONSECUENTES.map((v) => v.replace(/ /g, '\\s+')).join('|')})([^a-z0-9]|$)`)
const PULSABLES = new Set(['button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'option'])

/** ¿El nombre de este control dice que hace algo que no se deshace? */
export const nombreConsecuente = (nombre: string): boolean => VERBO.test(norm(nombre))

const PAGO = /tarjeta|\bcard\b|cardnumber|card.?number|\bcc.?(num|number|csc|cvc|exp)|\bcvc\b|\bcvv\b|\biban\b|caducidad|expir|codigo de seguridad|security code/
/** Un campo de tarjeta o de pago: por su autocomplete (cc-…) o por su nombre. */
export function esCampoPago(e: Pick<ElementoFoto, 'auto' | 'clave' | 'nombre'>): boolean {
  const ultimo = (e.auto ?? '').trim().split(/\s+/).pop() ?? ''
  if (/^(cc-|transaction-amount)/i.test(ultimo)) return true
  return PAGO.test(norm(`${e.clave ?? ''} ${e.nombre}`))
}
/** Un campo de contraseña: por su tipo o por su autocomplete. */
export const esContrasena = (e: Pick<ElementoFoto, 'tipo' | 'auto'>): boolean =>
  e.tipo === 'password' || /(^|\s)(current|new)-password$/i.test((e.auto ?? '').trim())

/** Lo que se sabe de cada formulario: si pide contraseña o pago. */
export function formulariosDe(elementos: readonly ElementoFoto[]): Foto['formularios'] {
  const m = new Map<number, { pid: number; contrasena: boolean; pago: boolean }>()
  for (const e of elementos) {
    if (e.form === undefined) continue
    const f = m.get(e.form) ?? { pid: e.form, contrasena: false, pago: false }
    if (esContrasena(e)) f.contrasena = true
    if (esCampoPago(e)) f.pago = true
    m.set(e.form, f)
  }
  return [...m.values()]
}

const sensible = (foto: Pick<Foto, 'formularios'>, form?: number) => {
  const f = form === undefined ? undefined : foto.formularios.find((x) => x.pid === form)
  return f && (f.contrasena || f.pago) ? f : null
}
const queLleva = (f: { contrasena: boolean; pago: boolean }) => (f.contrasena && f.pago ? 'contraseña y datos de pago' : f.contrasena ? 'contraseña' : 'datos de pago')
/** ¿Este control envía su formulario? Un botón sin tipo dentro de un form también envía. */
const envia = (e: ElementoFoto) => e.rol === 'button' && (e.tipo === 'submit' || e.tipo === 'image' || (e.tipo === undefined && e.form !== undefined))

/** ¿Necesita a la persona esta acción? `el` es el elemento de su ref en la foto de ahora (si la tiene). */
export function consecuenciaDe(a: AccionNavegador, foto: Pick<Foto, 'formularios' | 'elementos'>, el?: ElementoFoto): Consecuencia | null {
  if (a.op === 'descargar') return { clase: 'descarga', motivo: `Descargar un fichero${el ? ` desde «${el.nombre || el.ref}»` : ''} a la carpeta de la tarea` }
  if (a.op === 'escribir' && el) {
    if (esContrasena(el)) return { clase: 'campo-sensible', motivo: `Escribir en el campo de contraseña «${el.nombre || el.ref}»` }
    if (esCampoPago(el)) return { clase: 'campo-sensible', motivo: `Escribir en el campo de pago «${el.nombre || el.ref}»` }
    const f = a.enviar ? sensible(foto, el.form) : null
    if (f) return { clase: 'tecla-envia', motivo: `Enviar con Intro un formulario con ${queLleva(f)}` }
    return null
  }
  if ((a.op === 'clic' || a.op === 'marcar') && el) {
    if (PULSABLES.has(el.rol) && nombreConsecuente(el.nombre)) return { clase: 'boton', motivo: `Pulsar «${el.nombre}»` }
    const f = envia(el) ? sensible(foto, el.form) : null
    if (f) return { clase: 'formulario-sensible', motivo: `Enviar un formulario con ${queLleva(f)} («${el.nombre || el.ref}»)` }
    return null
  }
  if (a.op === 'tecla' && /^(enter|intro|return|numpadenter)$/i.test((a.tecla ?? '').trim())) {
    const foco = foto.elementos.find((e) => e.estados.includes('con foco'))
    const f = foco ? sensible(foto, foco.form) : null
    if (f) return { clase: 'tecla-envia', motivo: `Enviar con Intro un formulario con ${queLleva(f)}` }
  }
  return null
}

// Formas de clave conocidas (las mismas que busca la verificación de secretos de la casa).
const FORMAS_DE_CLAVE = [
  /sk-ant-[A-Za-z0-9_-]{20,}/, /\bsk-(proj-)?[A-Za-z0-9_-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/, /\bxox[bap]-[A-Za-z0-9-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/,
]
/** ¿Lleva este texto un secreto? Las claves del llavero (enteras, desde 8 caracteres) o algo con forma de clave. Esto
 *  no se pregunta: no se escribe nunca en una página. */
export function llevaSecreto(texto: string, secretos: readonly string[]): string | null {
  for (const s of secretos) if (s && s.length >= 8 && texto.includes(s)) return 'una clave de tu llavero'
  if (FORMAS_DE_CLAVE.some((r) => r.test(texto))) return 'algo con forma de clave'
  return null
}

// Lo aleatorio y las huellas del Faro. Los secretos largos (sesiones, refrescos, enlaces, llaves) se guardan como su
// SHA-256: con 32 bytes de azar no hay fuerza bruta posible. Los cortos (el código de 6 cifras, el código del
// dispositivo) se guardan con HMAC y el secreto del servidor: si alguien se lleva la base, no los saca probando.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

/** 32 bytes de azar en base64url (43 caracteres): sesiones, refrescos, enlaces, invitaciones. */
export const secreto = (bytes = 32) => randomBytes(bytes).toString('base64url')

/** Un id con su prefijo (`u_`, `s_`, `v_`…): 16 caracteres de azar, no adivinables. */
export const nuevoId = (prefijo: string) => `${prefijo}_${randomBytes(12).toString('base64url')}`

export const sha256 = (texto: string) => createHash('sha256').update(texto, 'utf8').digest('hex')

export const hmac = (clave: string, texto: string) => createHmac('sha256', clave).update(texto, 'utf8').digest('hex')

/** Compara dos huellas en tiempo constante (las dos en hex de la misma longitud). */
export function igualSeguro(a: string, b: string): boolean {
  const x = Buffer.from(String(a), 'utf8'), y = Buffer.from(String(b), 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** El código que llega por correo: 6 cifras, con ceros a la izquierda. */
export const codigoCorreo = () => String(randomInt(0, 1_000_000)).padStart(6, '0')

/** Alfabeto del código de dispositivo (RFC 8628 §6.1): 20 consonantes, sin vocales para no formar palabras. */
export const ALFABETO_DISPOSITIVO = 'BCDFGHJKLMNPQRSTVWXZ'

/** El código que la app enseña y tú confirmas en el navegador: «BCDF-GHJK». */
export function codigoDispositivo(): string {
  let s = ''
  for (let i = 0; i < 8; i++) s += ALFABETO_DISPOSITIVO[randomInt(0, ALFABETO_DISPOSITIVO.length)]
  return `${s.slice(0, 4)}-${s.slice(4)}`
}

/** Lo que alguien escribe («bcdf ghjk», «BCDF-GHJK») a su forma única («BCDFGHJK»), o null si no puede ser un código. */
export function normalizarCodigoDispositivo(texto: string): string | null {
  const s = String(texto ?? '').toUpperCase().replace(/[\s-]/g, '')
  return s.length === 8 && [...s].every((c) => ALFABETO_DISPOSITIVO.includes(c)) ? s : null
}

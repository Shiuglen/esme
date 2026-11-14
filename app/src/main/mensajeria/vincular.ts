// Qué chats pueden hablar con tu Esme. Un bot de Telegram es público (cualquiera puede escribirle), así que la regla es
// dura: **solo los chats que tú vinculaste existen**; lo que llega de cualquier otro se ignora y se cuenta. Y dentro de un
// chat, **solo la persona que lo vinculó**: en un grupo, un compañero no puede pedir ni aprobar nada en tu nombre (en
// privado es lo mismo: el chat es la persona). Añadir más personas a un chat, a propósito, queda para más adelante.
//
// Vincular: la app enseña un código de un solo uso (6 cifras, 10 minutos) y quien manda «/vincular <código>» al bot queda
// vinculado. Cinco intentos fallidos matan el código (adivinar 6 cifras así es 5 entre un millón). El código vive solo en
// memoria; lo guardado (mensajeria.json) son los chats, sin ningún token. Puro: el azar y el reloj se inyectan.
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'

export const VIDA_CODIGO = 10 * 60_000
export const MAX_FALLOS = 5
export const MAX_CHATS = 10
const CODIGO = /^\d{6}$/

/** `persona`: la huella de quien mandó «/vincular» (su id de Telegram, no el del chat). Solo ella manda en ese chat. */
export type Vinculo = { chat: string; huella: string; persona: string; nombre: string; desde: number }
export type CodigoVivo = { codigo: string; caduca: number; fallos: number }
export type Vinculos = { vinculados: Vinculo[]; ignorados: number; codigo: CodigoVivo | null }
type Motivo = 'sin-codigo' | 'caducado' | 'malo' | 'lleno'

export const VINCULOS_VACIOS: Vinculos = Object.freeze({ vinculados: [], ignorados: 0, codigo: null }) as Vinculos

/** La huella de un chat: lo que va al rastro y a la ventana en vez de su número. */
export const huellaChat = (canal: string, chat: string): string => createHash('sha256').update(`${canal}:${chat}`, 'utf8').digest('hex').slice(0, 12)
/** La huella de una persona (quien escribe), distinta de la de su chat aunque en privado el número sea el mismo. */
export const huellaPersona = (canal: string, autor: string): string => huellaChat(canal, `u${autor}`)
const HUELLA = /^[0-9a-f]{12}$/

const nombreLimpio = (x: unknown): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '') || 'Telegram'

/** Un código nuevo: el anterior deja de valer. */
export function nuevoCodigo(v: Vinculos, ahora: number, azar: (max: number) => number = randomInt): { vinculos: Vinculos; codigo: string; caduca: number } {
  const codigo = String(azar(1_000_000)).padStart(6, '0')
  const caduca = ahora + VIDA_CODIGO
  return { vinculos: { ...v, codigo: { codigo, caduca, fallos: 0 } }, codigo, caduca }
}

const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** «/vincular <código>» desde un chat. Bien: el chat queda vinculado y el código ya no vale para nadie más. */
export function vincular(v: Vinculos, p: { canal: string; chat: string; autor: string; nombre: string; codigo: string; ahora: number }):
  { ok: true; vinculos: Vinculos; vinculo: Vinculo; yaEstaba: boolean } | { ok: false; vinculos: Vinculos; motivo: Motivo; frase: string } {
  const ya = v.vinculados.find((x) => x.chat === p.chat)
  if (ya) return { ok: true, vinculos: v, vinculo: ya, yaEstaba: true }
  const c = v.codigo
  if (!c) return { ok: false, vinculos: v, motivo: 'sin-codigo', frase: 'No hay ningún código activo: pide uno en Esme (Ajustes) y mándalo aquí.' }
  if (p.ahora > c.caduca) return { ok: false, vinculos: { ...v, codigo: null }, motivo: 'caducado', frase: 'Ese código caducó: pide otro en Esme.' }
  const limpio = p.codigo.trim()
  if (!CODIGO.test(limpio) || !igual(limpio, c.codigo)) {
    const fallos = c.fallos + 1
    const agotado = fallos >= MAX_FALLOS
    return { ok: false, vinculos: { ...v, codigo: agotado ? null : { ...c, fallos } }, motivo: 'malo',
      frase: agotado ? 'Código incorrecto. Demasiados intentos: pide otro en Esme.' : 'Código incorrecto.' }
  }
  if (v.vinculados.length >= MAX_CHATS) return { ok: false, vinculos: v, motivo: 'lleno', frase: `Ya hay ${MAX_CHATS} chats vinculados: quita alguno en Esme.` }
  const vinculo: Vinculo = { chat: p.chat, huella: huellaChat(p.canal, p.chat), persona: huellaPersona(p.canal, p.autor), nombre: nombreLimpio(p.nombre), desde: p.ahora }
  return { ok: true, vinculos: { ...v, vinculados: [...v.vinculados, vinculo], codigo: null }, vinculo, yaEstaba: false }
}

/** ¿Este chat es de los tuyos? */
export const vinculado = (v: Vinculos, chat: string): Vinculo | null => v.vinculados.find((x) => x.chat === chat) ?? null
/** ¿Lo manda quien vinculó el chat? Lo de cualquier otra persona del mismo chat (un grupo) no cuenta. */
export const esDeLaPersona = (x: Vinculo, canal: string, autor: string): boolean => x.persona === huellaPersona(canal, autor)

/** Lo que llega de un chat ajeno no hace nada: solo se cuenta. */
export const ignorar = (v: Vinculos): Vinculos => ({ ...v, ignorados: v.ignorados + 1 })

export function desvincular(v: Vinculos, huella: unknown): { ok: true; vinculos: Vinculos; vinculo: Vinculo } | { ok: false; error: string } {
  const x = v.vinculados.find((c) => c.huella === huella)
  if (!x) return { ok: false, error: 'No conozco ese chat.' }
  return { ok: true, vinculos: { ...v, vinculados: v.vinculados.filter((c) => c !== x) }, vinculo: x }
}

/** Lo guardado, validado: lo que no se entiende se cae. El código nunca se guarda (al abrir Esme no hay ninguno vivo). */
export function vinculosDe(guardado: unknown, canal: string): Vinculos {
  const g = (guardado && typeof guardado === 'object' ? guardado : {}) as Record<string, unknown>
  const lista = Array.isArray(g.vinculados) ? g.vinculados : []
  const vinculados: Vinculo[] = []
  for (const x of lista as Record<string, unknown>[]) {
    // sin la persona que lo vinculó no hay a quién obedecer: ese chat hay que vincularlo otra vez
    if (!x || typeof x.chat !== 'string' || !/^-?\d{1,20}$/.test(x.chat) || typeof x.persona !== 'string' || !HUELLA.test(x.persona) || vinculados.some((y) => y.chat === x.chat)) continue
    vinculados.push({ chat: x.chat, huella: huellaChat(canal, x.chat), persona: x.persona, nombre: nombreLimpio(x.nombre), desde: typeof x.desde === 'number' ? x.desde : 0 })
  }
  const ignorados = typeof g.ignorados === 'number' && Number.isInteger(g.ignorados) && g.ignorados >= 0 ? g.ignorados : 0
  return { vinculados: vinculados.slice(0, MAX_CHATS), ignorados, codigo: null }
}
/** Lo que se guarda: los chats y la cuenta de ignorados. Ni el código ni el token. */
export const guardable = (v: Vinculos) => ({ vinculados: v.vinculados.map(({ chat, persona, nombre, desde }) => ({ chat, persona, nombre, desde })), ignorados: v.ignorados })

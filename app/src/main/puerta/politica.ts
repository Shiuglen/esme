// La política de la puerta de fuera: quién puede pedirle trabajo a Esme desde otro programa (Claude Code, Codex, un
// agente A2A…), en qué carpetas y hasta dónde llega. Apagada de serie y con lo más prudente en cada ajuste: quien paga y
// quien manda es la persona, no la IA que llama.
//
// Puro: sin disco, sin red y sin Electron (el azar del token se inyecta). Lo guarda puerta/almacen.ts.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { NIVELES, nivelValido, type NivelEsfuerzo } from '../esfuerzo/niveles'

/** Llevar los cambios a la carpeta de la persona desde fuera: nunca, preguntándole cada vez, o siempre. */
export type AplicarFuera = 'nunca' | 'preguntar' | 'siempre'
/** Un programa con llave. Del token solo queda su huella: en claro se enseña una vez, al crearlo. */
export type ClientePuerta = { id: string; nombre: string; hash: string; creado: number; usado?: number }
export type PoliticaPuerta = {
  encendida: boolean
  puerto: number
  /** Las carpetas donde se puede pedir trabajo desde fuera (ellas y lo que cuelga de ellas). Vacía: solo carpeta nueva. */
  carpetas: string[]
  aplicar: AplicarFuera
  esfuerzoMax: NivelEsfuerzo
  maxALaVez: number
  clientes: ClientePuerta[]
}
/** Lo que la persona puede cambiar de un golpe (los clientes van por su propia puerta: nuevoCliente y quitarCliente). */
export type CambioPuerta = Partial<Omit<PoliticaPuerta, 'clientes'>>

export const PUERTO_PUERTA = 47331
export const MAX_CLIENTES = 20
export const MAX_CARPETAS = 50
export const TOPE_A_LA_VEZ = 10
export const PREFIJO_TOKEN = 'esme_'
export const POLITICA_DE_SERIE: Readonly<PoliticaPuerta> = Object.freeze({
  encendida: false, puerto: PUERTO_PUERTA, carpetas: [], aplicar: 'nunca', esfuerzoMax: 'normal', maxALaVez: 3, clientes: [],
})

const APLICAR: readonly AplicarFuera[] = ['nunca', 'preguntar', 'siempre']
const HEX64 = /^[0-9a-f]{64}$/
const ID_CLIENTE = /^[a-z0-9]{8,24}$/
type Fallo = { ok: false; error: string }

// --- el token ---------------------------------------------------------------------------------------------------------
/** La huella de un token. SHA-256 basta: el token son 256 bits de azar, no una contraseña que se pueda adivinar. */
export const huella = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex')
export const nuevoToken = (azar: (n: number) => Buffer = randomBytes): string => PREFIJO_TOKEN + azar(32).toString('base64url')

/** De quién es ese token, o null. Compara huellas en tiempo constante y sin cortar en la primera que no casa. */
export function clienteDe(p: PoliticaPuerta, token: unknown): ClientePuerta | null {
  if (typeof token !== 'string' || !token.startsWith(PREFIJO_TOKEN) || token.length > 200) return null
  const h = Buffer.from(huella(token), 'hex')
  let quien: ClientePuerta | null = null
  for (const c of p.clientes) {
    if (!HEX64.test(c.hash)) continue
    if (timingSafeEqual(h, Buffer.from(c.hash, 'hex'))) quien = c
  }
  return quien
}

const nombreLimpio = (x: unknown): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '')

/** Un cliente nuevo con su token. El token sale de aquí una sola vez: la política solo se queda con la huella. */
export function nuevoCliente(p: PoliticaPuerta, nombre: unknown, o: { ahora: number; azar?: (n: number) => Buffer }):
  { ok: true; politica: PoliticaPuerta; cliente: ClientePuerta; token: string } | Fallo {
  const limpio = nombreLimpio(nombre)
  if (!limpio) return { ok: false, error: 'Ponle un nombre al programa (por ejemplo, «Claude Code»).' }
  if (p.clientes.length >= MAX_CLIENTES) return { ok: false, error: `Ya hay ${MAX_CLIENTES} programas con llave. Quita alguno antes de añadir otro.` }
  const azar = o.azar ?? randomBytes
  const token = nuevoToken(azar)
  let id = azar(6).toString('hex')
  while (p.clientes.some((c) => c.id === id)) id = azar(6).toString('hex')
  const cliente: ClientePuerta = { id, nombre: limpio, hash: huella(token), creado: o.ahora }
  return { ok: true, politica: { ...p, clientes: [...p.clientes, cliente] }, cliente, token }
}

/** Quitarle la llave a un programa: su token deja de valer en la siguiente llamada. */
export function quitarCliente(p: PoliticaPuerta, id: unknown): { ok: true; politica: PoliticaPuerta } | Fallo {
  if (!p.clientes.some((c) => c.id === id)) return { ok: false, error: 'No conozco ese programa.' }
  return { ok: true, politica: { ...p, clientes: p.clientes.filter((c) => c.id !== id) } }
}

export const marcarUso = (p: PoliticaPuerta, id: string, ahora: number): PoliticaPuerta =>
  ({ ...p, clientes: p.clientes.map((c) => (c.id === id ? { ...c, usado: ahora } : c)) })

// --- las carpetas -----------------------------------------------------------------------------------------------------
const dentro = (base: string, ruta: string): boolean => {
  const r = relative(base, ruta)
  return r === '' || (!r.startsWith('..' + sep) && r !== '..' && !isAbsolute(r))
}

/** ¿Se puede trabajar ahí desde fuera? Sin carpeta: una nueva y vacía, siempre. Con carpeta: solo una de las permitidas o
 *  lo que cuelga de ellas. `real` resuelve los enlaces (un enlace dentro de una carpeta permitida no saca de ella). */
export function carpetaPermitida(p: PoliticaPuerta, pedida: unknown, real: (ruta: string) => string = (r) => r):
  { ok: true; carpeta: string | null } | Fallo {
  if (pedida === undefined || pedida === null || pedida === '') return { ok: true, carpeta: null }
  if (typeof pedida !== 'string' || pedida.includes('\0')) return { ok: false, error: 'La carpeta tiene que ser una ruta de texto.' }
  if (!isAbsolute(pedida)) return { ok: false, error: `«${pedida}» no es una ruta completa: da la carpeta desde la raíz, o no des ninguna y trabajaré en una nueva.` }
  let ruta: string
  try { ruta = real(resolve(pedida)) } catch { return { ok: false, error: `No encuentro la carpeta «${pedida}».` } }
  for (const permitida of p.carpetas) {
    let base: string
    try { base = real(resolve(permitida)) } catch { continue }
    if (dentro(base, ruta)) return { ok: true, carpeta: ruta }
  }
  const cuales = p.carpetas.length ? `Las permitidas son: ${p.carpetas.join(', ')}.` : 'Ahora mismo no hay ninguna permitida.'
  return { ok: false, error: `La carpeta «${pedida}» no está entre las que la persona permite desde fuera. ${cuales} Se añaden en Esme; sin carpeta, trabajo en una nueva y vacía.` }
}

// --- el esfuerzo, el cupo y aplicar -------------------------------------------------------------------------------------
/** El esfuerzo con que se hará: el pedido, recortado al tope de la política (y se dice que se recortó). */
export function esfuerzoPermitido(p: PoliticaPuerta, pedido: unknown): { ok: true; esfuerzo?: NivelEsfuerzo; recortado: boolean } | Fallo {
  if (pedido === undefined || pedido === null || pedido === '') return { ok: true, recortado: false }
  if (!nivelValido(pedido)) return { ok: false, error: `No conozco el esfuerzo «${String(pedido)}». Vale: ${NIVELES.join(', ')}.` }
  const tope = NIVELES.indexOf(p.esfuerzoMax)
  return NIVELES.indexOf(pedido) > tope ? { ok: true, esfuerzo: p.esfuerzoMax, recortado: true } : { ok: true, esfuerzo: pedido, recortado: false }
}

/** ¿Cabe otra tarea de fuera? `activas`: las que ya trabajan (o esperan a la persona) pedidas por la puerta. */
export function puedeEmpezar(p: PoliticaPuerta, activas: number): { ok: true } | Fallo {
  if (activas >= p.maxALaVez) return { ok: false, error: `Ya hay ${activas} ${activas === 1 ? 'tarea pedida' : 'tareas pedidas'} desde fuera a la vez (el tope es ${p.maxALaVez}). Espera a que acabe alguna o párala.` }
  return { ok: true }
}

// --- leer lo guardado y validar lo que llega ----------------------------------------------------------------------------
const puertoValido = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && (x === 0 || (x >= 1024 && x <= 65535))
const carpetasLimpias = (x: unknown): string[] | null => {
  if (!Array.isArray(x)) return null
  const out: string[] = []
  for (const c of x) {
    if (typeof c !== 'string' || !isAbsolute(c) || c.includes('\0')) return null
    const r = resolve(c)
    if (!out.includes(r)) out.push(r)
  }
  return out.length > MAX_CARPETAS ? null : out
}
const clienteValido = (c: unknown): c is ClientePuerta => {
  const x = c as Partial<ClientePuerta> | null
  return !!x && typeof x === 'object' && typeof x.id === 'string' && ID_CLIENTE.test(x.id) && typeof x.nombre === 'string' && !!nombreLimpio(x.nombre)
    && typeof x.hash === 'string' && HEX64.test(x.hash) && typeof x.creado === 'number'
}

/** Lo guardado, y lo que falte o no se entienda, con su valor de serie (nunca más permisivo que el de serie). */
export function politicaDe(guardado: unknown, puertoDeSerie = PUERTO_PUERTA): PoliticaPuerta {
  const g = (guardado && typeof guardado === 'object' && !Array.isArray(guardado) ? guardado : {}) as Record<string, unknown>
  const clientes = Array.isArray(g.clientes) ? g.clientes.filter(clienteValido).slice(0, MAX_CLIENTES)
    .map((c) => ({ id: c.id, nombre: nombreLimpio(c.nombre), hash: c.hash, creado: c.creado, ...(typeof c.usado === 'number' ? { usado: c.usado } : {}) })) : []
  return {
    encendida: g.encendida === true,
    puerto: puertoValido(g.puerto) ? g.puerto : puertoDeSerie,
    carpetas: carpetasLimpias(g.carpetas) ?? [],
    aplicar: APLICAR.includes(g.aplicar as AplicarFuera) ? (g.aplicar as AplicarFuera) : 'nunca',
    esfuerzoMax: nivelValido(g.esfuerzoMax) ? g.esfuerzoMax : POLITICA_DE_SERIE.esfuerzoMax,
    maxALaVez: typeof g.maxALaVez === 'number' && Number.isInteger(g.maxALaVez) && g.maxALaVez >= 1 && g.maxALaVez <= TOPE_A_LA_VEZ ? g.maxALaVez : POLITICA_DE_SERIE.maxALaVez,
    clientes,
  }
}

/** Un cambio que llega de la ventana: solo ajustes conocidos y con valores válidos. Los clientes no se cambian por aquí. */
export function validarCambio(v: unknown): { ok: true; valor: CambioPuerta } | Fallo {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Datos no válidos.' }
  const out: CambioPuerta = {}
  for (const [k, x] of Object.entries(v)) {
    if (k === 'encendida') { if (typeof x !== 'boolean') return { ok: false, error: 'Encendida es sí o no.' }; out.encendida = x }
    else if (k === 'puerto') { if (!puertoValido(x) || x === 0) return { ok: false, error: 'El puerto tiene que ser un número entre 1024 y 65535.' }; out.puerto = x }
    else if (k === 'carpetas') {
      const c = carpetasLimpias(x)
      if (!c) return { ok: false, error: `Las carpetas tienen que ser rutas completas (${MAX_CARPETAS} como mucho).` }
      out.carpetas = c
    }
    else if (k === 'aplicar') { if (!APLICAR.includes(x as AplicarFuera)) return { ok: false, error: `«${String(x)}» no vale: nunca, preguntar o siempre.` }; out.aplicar = x as AplicarFuera }
    else if (k === 'esfuerzoMax') { if (!nivelValido(x)) return { ok: false, error: `No conozco el esfuerzo «${String(x)}».` }; out.esfuerzoMax = x }
    else if (k === 'maxALaVez') {
      if (typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > TOPE_A_LA_VEZ) return { ok: false, error: `A la vez, entre 1 y ${TOPE_A_LA_VEZ}.` }
      out.maxALaVez = x
    }
    else return { ok: false, error: `No conozco el ajuste «${k}».` }
  }
  if (!Object.keys(out).length) return { ok: false, error: 'No hay nada que cambiar.' }
  return { ok: true, valor: out }
}

// --- de quién es cada tarea ---------------------------------------------------------------------------------------------
/** El origen que lleva una tarea pedida por la puerta: quién la pidió, para que la persona lo vea y para que cada programa
 *  solo vea las suyas. El id no cambia aunque se renombre; el nombre es el de cuando la pidió. */
export const PREFIJO_ORIGEN = 'puerta:'
export const origenDe = (c: { id: string; nombre: string }): string => `${PREFIJO_ORIGEN}${c.id}:${c.nombre}`
export function quienPidio(origen: string | undefined): { id: string; nombre: string } | null {
  if (!origen?.startsWith(PREFIJO_ORIGEN)) return null
  const resto = origen.slice(PREFIJO_ORIGEN.length), i = resto.indexOf(':')
  return i <= 0 ? null : { id: resto.slice(0, i), nombre: resto.slice(i + 1) }
}

// El informe de fallos, la parte que no necesita Electron (contrato con el Faro: POST /v1/fallos, «esme-fallos/1»).
// Aquí se decide qué sale de tu ordenador cuando algo falla: el mensaje y la pila, sin secretos (los tapa la misma red
// que el registro de errores), sin correos y sin tus carpetas (tu casa pasa a ser «~»; la carpeta donde está instalada
// Esme desaparece). Y la huella: el mismo fallo en dos ordenadores, o en dos versiones, tiene que agrupar en el Faro.
import { createHash } from 'node:crypto'
import { tapar } from '../red-de-errores'

export const PROCESOS = ['principal', 'ventana', 'cerebro', 'nativo', 'gpu', 'otro'] as const
export const TIPOS = ['excepcion', 'promesa', 'caida', 'cuelgue', 'salida', 'arranque'] as const
export type Proceso = (typeof PROCESOS)[number]
export type Tipo = (typeof TIPOS)[number]

export const MAX_MENSAJE = 500
export const MAX_PILA = 4000

/** Dónde vive esto: tu casa (sale como «~») y las raíces de la app (lo que hay delante de ellas no sale). */
export type Contexto = { casa: string; raices: string[] }

export type Entrada = { proceso: Proceso; tipo: Tipo; nombre: string; mensaje: string; pila: string }
export type Fallo = { huella: string; proceso: Proceso; tipo: Tipo; mensaje: string; pila: string }

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const barras = (s: string) => s.replace(/\\/g, '/')

// Los invisibles que pueden esconder o dar la vuelta a un texto (como en los nombres del Faro) y los de control, salvo
// el salto de línea y el tabulador, que hacen falta para leer una pila.
const INVISIBLES = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁩﻿]/g
const CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
// La carpeta de casa de cualquiera, aunque no sea la tuya (un fichero de otro usuario, una ruta copiada): Linux, macOS y
// Windows, con barras de un tipo o del otro.
const CASAS = [/\/home\/[^/\s"'()]+/g, /\/Users\/[^/\s"'()]+/g, /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'()]+/g]
// Todo lo que hay delante del paquete de la app (la carpeta de instalación, el montaje temporal del AppImage).
const HASTA_ASAR = /[^\s"'()]*?app\.asar(?:\.unpacked)?[\\/]/g

/** Quita lo que no debe salir: invisibles, secretos, correos, la carpeta de la app y la de casa. */
export function limpiar(texto: string, ctx: Contexto): string {
  let t = String(texto ?? '').replace(INVISIBLES, '')
  t = tapar(t).replace(CORREO, '«correo»')
  t = t.replace(HASTA_ASAR, '')
  for (const r of [...ctx.raices].filter(Boolean).sort((a, b) => b.length - a.length)) {
    for (const forma of new Set([r, barras(r)])) t = t.replace(new RegExp(`${escapar(forma)}[\\\\/]`, 'g'), '')
  }
  if (ctx.casa) for (const forma of new Set([ctx.casa, barras(ctx.casa)])) t = t.replace(new RegExp(`${escapar(forma)}(?=[\\\\/]|$|[^A-Za-z0-9_.-])`, 'g'), '~')
  for (const re of CASAS) t = t.replace(re, '~')
  return t
}

/** Una ruta de una pila, como se vería en cualquier ordenador: desde dentro de la app, del paquete de Python o de casa. */
function rutaComun(ruta: string, ctx: Contexto): string {
  let r = barras(ruta.replace(/^file:\/\/\/?/, ''))
  const asar = r.search(/app\.asar(?:\.unpacked)?\//)
  const sp = r.lastIndexOf('site-packages/')
  const raiz = [...ctx.raices].map(barras).filter(Boolean).sort((a, b) => b.length - a.length).find((x) => r.startsWith(`${x}/`) || r.startsWith(`${x.replace(/^\//, '')}/`))
  if (asar !== -1) r = r.slice(r.indexOf('/', asar) + 1)
  else if (sp !== -1) r = r.slice(sp + 'site-packages/'.length)   // los paquetes de Python, vengan de donde vengan
  else if (raiz) r = r.slice(r.indexOf(raiz.replace(/^\//, '')) + raiz.replace(/^\//, '').length + 1)
  else {
    const d = r.lastIndexOf('/daimon/')
    r = d !== -1 ? r.slice(d + 1) : limpiar(r, ctx)
  }
  // Los nombres con huella del empaquetador (index-Bx9k2LmQ.js) cambian en cada versión.
  return r.replace(/-[A-Za-z0-9_]{8}\.(m?js|cjs|css)$/, '-#.$1')
}

/** Los marcos de una pila (de JavaScript o de Python), ya comunes: «función (fichero:línea)» o «fichero:línea in función». */
export function marcosDe(pila: string, ctx: Contexto): string[] {
  const marcos: string[] = []
  for (const linea of String(pila ?? '').split('\n')) {
    const py = /^\s*File "(.+)", line (\d+)(?:, in (.+))?\s*$/.exec(linea)
    if (py) { marcos.push(`${rutaComun(py[1], ctx)}:${py[2]}${py[3] ? ` in ${py[3].trim()}` : ''}`); continue }
    const js = /^\s*at\s+(.+?)\s*$/.exec(linea)
    if (!js) continue
    let funcion: string | null = null
    let donde = js[1]
    const abre = donde.lastIndexOf(' (')
    if (donde.endsWith(')') && abre !== -1) { funcion = donde.slice(0, abre); donde = donde.slice(abre + 2, -1) }
    if (/^node:|^native$|^index \d+$|^<anonymous>$/.test(donde)) continue
    const m = /^(.*?):(\d+)(?::\d+)?$/.exec(donde)
    const ruta = rutaComun(m ? m[1] : donde, ctx)
    const linea_ = m ? `:${m[2]}` : ''
    marcos.push(funcion ? `${funcion} (${ruta}${linea_})` : `${ruta}${linea_}`)
  }
  return marcos
}

/** La huella de un fallo: 16 hex. Con pila, por los cinco primeros marcos sin su línea (cambia de una versión a otra);
 *  sin pila, por el mensaje sin números (una duración o un pid no hacen otro fallo). */
export function huellaDe(e: Entrada, ctx: Contexto): string {
  const marcos = marcosDe(e.pila, ctx).slice(0, 5).map((m) => m.replace(/:\d+(?=\)$| in |$)/, ''))
  const partes = [e.proceso, e.tipo, e.nombre || '', ...(marcos.length ? marcos : [limpiar(e.mensaje, ctx).replace(/\d+/g, '#').trim()])]
  return createHash('sha256').update(partes.join('\n')).digest('hex').slice(0, 16)
}

const cortar = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n - 1)}…`)

/** Cualquier cosa que se lanzó, descrita sin lanzar otra vez. */
export function describirError(e: unknown): { nombre: string; mensaje: string; pila: string } {
  if (e instanceof Error) return { nombre: e.name || 'Error', mensaje: e.message ?? '', pila: e.stack ?? '' }
  if (typeof e === 'string') return { nombre: '', mensaje: e, pila: '' }
  let mensaje: string
  try { mensaje = JSON.stringify(e) ?? String(e) } catch { try { mensaje = String(e) } catch { mensaje = 'un valor que no se puede describir' } }
  return { nombre: '', mensaje, pila: '' }
}

/** El fallo como sale de tu ordenador: limpio, con su tope y con su huella. */
export function nuevoFallo(e: Entrada, ctx: Contexto): Fallo {
  const crudo = e.mensaje?.trim() ? (e.nombre && !e.mensaje.startsWith(e.nombre) ? `${e.nombre}: ${e.mensaje}` : e.mensaje) : (e.nombre || 'Sin mensaje')
  const mensaje = cortar(limpiar(crudo, ctx).replace(/\s+/g, ' ').trim(), MAX_MENSAJE) || 'Sin mensaje'
  return { huella: huellaDe(e, ctx), proceso: e.proceso, tipo: e.tipo, mensaje, pila: cortar(limpiar(e.pila ?? '', ctx).trimEnd(), MAX_PILA) }
}

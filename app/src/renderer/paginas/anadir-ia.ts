// Añadir una IA: lo que el buscador de «Tus IAs» enseña y en qué orden. Junta las dos fuentes que hay: las tarjetas de
// siempre (las suscripciones y las claves que Esme conoce de cerca, con sus ventanas) y el enchufe universal (cualquier
// proveedor del catálogo de models.dev con tu clave, lo encendido en este ordenador y tus direcciones). Una IA sale una
// sola vez, y lo ya conectado no sale: eso vive arriba, en «Tus conexiones» o en «En este ordenador».
// Puro: lo usan la página y sus pruebas.
import type { Tarjeta } from '../../main/conexiones/componer'
import type { VistaConexion } from '../../main/enchufe/servicio'
import { ICONO_DEL_CATALOGO } from '../marca/iconos-de-proveedor'

/** Del catálogo, lo que se puede conectar con una clave (o con nada) y lo que todavía no, con su motivo. */
export type DelCatalogo = { conectables: VistaConexion[]; todaviaNo: VistaConexion[] }

/** Las del catálogo que faltan por conectar, sin repetir ninguna de las tarjetas (ni por su id ni por su llave). */
export function delCatalogo(vistas: readonly VistaConexion[], tarjetas: readonly Tarjeta[]): DelCatalogo {
  const ya = new Set(tarjetas.flatMap((t) => [t.id, ...t.conexiones.map((c) => c.con)]))
  const faltan = vistas.filter((v) => v.origen === 'catalogo' && !v.local && !v.conectada && !v.claveGuardada && !ya.has(v.id))
  const porNombre = (a: VistaConexion, b: VistaConexion) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
  return { conectables: faltan.filter((v) => v.dialecto !== null).sort(porNombre), todaviaNo: faltan.filter((v) => v.dialecto === null).sort(porNombre) }
}

/** Sin buscar, solo las que se reconocen a la vista (las que tienen la marca de su empresa), las de más modelos antes;
 *  el resto sale al escribir. Con 224 en la lista, nadie elige: se busca. */
export function destacadas(vs: readonly VistaConexion[], cuantas = 8): VistaConexion[] {
  return vs.filter((v) => !!ICONO_DEL_CATALOGO[v.id]).sort((a, b) => b.modelos - a.modelos || a.nombre.localeCompare(b.nombre)).slice(0, cuantas)
}

const plural = (n: number, una: string, varias: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? una : varias}`

/** Lo que dice su fila en la lista: cuántos modelos trae y cuántos gratis, o por qué aún no se puede. */
export function detalleDe(v: VistaConexion): string {
  if (v.dialecto === null) return v.motivo ?? 'Todavía no se puede conectar.'
  const partes = [v.modelos > 0 ? plural(v.modelos, 'modelo', 'modelos') : null, v.gratis > 0 && !v.local ? `${v.gratis} gratis` : null].filter(Boolean)
  return partes.length ? partes.join(', ') : 'Sus modelos se ven al conectarla'
}

/** Lo que hay que pedir para conectarla: la clave (si la pide) y los datos de su dirección, con su nombre de persona. */
export function formularioDe(v: VistaConexion): { clave: 'necesaria' | 'opcional' | 'no'; campos: { variable: string; etiqueta: string }[] } {
  return { clave: v.clave, campos: v.campos }
}

/** Lo que pasa con tus datos, dicho como lo diría alguien: nunca «retiene: depends». */
export function datosDichos(v: Pick<VistaConexion, 'local' | 'retiene'>): string {
  if (v.local) return 'Nada sale de tu ordenador.'
  if (v.retiene === false) return 'No guarda lo que le mandas para entrenar.'
  if (v.retiene === true) return 'Puede guardar lo que le mandas: no le pases nada privado.'
  return 'Lo que guarda depende del modelo: mira su página antes de mandarle algo privado.'
}

// ── Tu dirección ──

const HOST = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\]|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)$/i

/** Si lo escrito es una dirección (con o sin http, con puerto o con ruta), la dirección completa; si no, null.
 *  «groq» no lo es; «localhost:8000», «192.168.1.20:11434/v1» y «llm.miempresa.com» sí. */
export function esDireccion(q: string): string | null {
  const t = q.trim()
  if (!t || /\s/.test(t)) return null
  const con = /^https?:\/\//i.test(t)
  let u: URL
  try { u = new URL(con ? t : `http://${t}`) } catch { return null }
  if (!HOST.test(u.hostname)) return null
  const local = u.hostname === 'localhost' || /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(u.hostname) || u.hostname.endsWith('.local')
  // sin protocolo: lo de tu red habla http y lo de internet, https; un dominio a secas solo cuenta con un punto y sin
  // parecer un nombre de proveedor (openrouter.ai sí es una dirección; «openrouter» no)
  if (!con && !u.port && !local && !t.includes('/') && !/\.[a-z]{2,}$/i.test(u.hostname)) return null
  const base = con ? t : `${local ? 'http' : 'https'}://${t}`
  return base.replace(/\/+$/, '')
}

// ── En este ordenador ──

/** Lo que vive en tu máquina (encendido, conectado o que añadiste tú) y tus direcciones de fuera, cada grupo con lo
 *  encendido primero. */
export function enEsteOrdenador(vistas: readonly VistaConexion[]): { locales: VistaConexion[]; direcciones: VistaConexion[] } {
  const orden = (a: VistaConexion, b: VistaConexion) => Number(b.viva) - Number(a.viva) || Number(b.conectada) - Number(a.conectada) || a.nombre.localeCompare(b.nombre)
  return {
    locales: vistas.filter((v) => v.local && (v.viva || v.conectada || v.origen === 'propia' || v.origen === 'local')).sort(orden),
    direcciones: vistas.filter((v) => !v.local && v.origen === 'propia').sort(orden),
  }
}

/** Dónde está, sin el protocolo: «localhost:11434». */
export const dondeDicho = (baseURL: string): string => baseURL.replace(/^https?:\/\//, '').replace(/\/v1$/, '')

/** Su estado en una frase corta. */
export function estadoLocal(v: VistaConexion): string {
  if (v.local && !v.viva) return v.origen === 'propia' ? 'No contesta ahora' : 'Apagado ahora'
  if (!v.conectada) return v.faltan.includes('clave') ? 'Le falta su clave' : 'Le falta un paso'
  const modelos = v.modelos > 0 ? plural(v.modelos, 'modelo', 'modelos') : null
  return [v.local ? 'Encendido' : 'Conectada', modelos].filter(Boolean).join(', ')
}

/** Cuántas hay en total y cuántos modelos traen, para la cabecera del buscador. */
export function cuantas(vistas: readonly VistaConexion[], tarjetas: readonly Tarjeta[]): { ias: number; modelos: number } {
  const ids = new Set([...vistas.filter((v) => v.dialecto !== null).map((v) => v.id), ...tarjetas.map((t) => t.id)])
  return { ias: ids.size, modelos: vistas.reduce((s, v) => s + (v.dialecto !== null ? v.modelos : 0), 0) }
}

// ── El filtro del buscador ──

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** El filtro de la lista (el de cmdk perdona demasiado: con «deep» sacaba Qwen y OpenCode). Cada palabra buscada tiene
 *  que estar entera en el nombre o en sus palabras clave, sin mirar tildes ni mayúsculas; lo que empieza por lo buscado
 *  va antes. Una dirección pegada no filtra nada: su fila sale siempre y el resto no estorba. */
export function filtroIA(valor: string, busca: string, claves: readonly string[] = []): number {
  const q = plano(busca).trim()
  if (!q) return 1
  if (esDireccion(busca)) return valor.startsWith('direccion ') ? 1 : 0
  const texto = plano([valor, ...claves].join(' '))
  const palabras = q.split(/\s+/)
  if (!palabras.every((p) => texto.includes(p))) return 0
  return plano(valor).startsWith(q) ? 1 : texto.split(/[\s().,/-]+/).some((w) => w.startsWith(palabras[0])) ? 0.8 : 0.5
}

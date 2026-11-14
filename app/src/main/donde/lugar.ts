// Dónde trabaja una tarea (spec 2026-11-13-donde-trabaja): la interfaz común y sus reglas puras.
//
// Un Lugar prepara una Sesion sobre la copia aislada de la tarea: en tu ordenador, en un contenedor, en un servidor tuyo
// por SSH o en una nube con tu clave. En todos, la copia de tu ordenador sigue siendo la de verdad: lo que una orden
// cambia fuera vuelve como parche a ella, así que ver, aplicar y deshacer no cambian. Lo que corre fuera no hereda tus
// credenciales: solo las que la tarea declara (la jaula, motores/jaula.ts).
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { enjaular, pareceCredencial } from '../motores/jaula'
import type { ClaseLugar, ConfigLugar } from './tipos'

/** Cómo acabó una orden. `codigo` null: no llegó a acabar sola (`motivo` dice por qué). */
export type Ejecutado = { codigo: number | null; salida: string; motivo?: 'tiempo' | 'parada' | 'no-corre' }
/** `cwd`, relativa a la raíz de la copia («app»); `entorno`, el ya limpio (entornoParaFuera). */
export type OpcionesOrden = { cwd?: string; plazoMs?: number; senal?: AbortSignal; entorno?: Record<string, string> }

export interface Sesion {
  readonly clase: ClaseLugar
  /** true si la copia del sitio es la misma carpeta de tu ordenador (en tu ordenador, o montada en el contenedor). */
  readonly montada: boolean
  ejecutar(orden: string, o?: OpcionesOrden): Promise<Ejecutado>
  leer(ruta: string): Promise<string>
  escribir(ruta: string, datos: string | Uint8Array): Promise<void>
  listar(ruta: string): Promise<string[]>
  /** Lo que cambió en el sitio desde la última vez que se trajo (o desde preparar), como parche unificado de git. */
  traerCambios(): Promise<string>
  /** Borra lo suyo (el contenedor, la carpeta del servidor, el sandbox) aunque algo falle. Se puede llamar dos veces. */
  cerrar(): Promise<void>
}

/** La copia de tu ordenador que se lleva al sitio: su raíz (la del repositorio de la copia) y el entorno limpio. */
export type CopiaLocal = { ruta: string; entorno: Record<string, string>; senal?: AbortSignal }

export interface Lugar {
  readonly id: string
  readonly clase: ClaseLugar
  readonly nombre: string
  preparar(copia: CopiaLocal): Promise<Sesion>
}

/** Un argumento para un shell POSIX: entre comillas simples, sin nada que el shell interprete dentro. */
export const citar = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

/** Una ruta dentro de la copia, normalizada y relativa («.» es la raíz). Lanza si sale de ella o es absoluta: en un
 *  sitio remoto no hay realpath que mirar, así que la regla es por letras. */
export function rutaRelativa(ruta: string): string {
  if (ruta.includes('\0')) throw new Error('Una ruta no puede llevar el carácter nulo.')
  const r = ruta.replace(/\\/g, '/')
  if (r.startsWith('/') || /^[A-Za-z]:/.test(r)) throw new Error(`«${ruta}» es absoluta: solo se trabaja dentro de la copia.`)
  const n = posix.normalize(r || '.')
  if (n === '..' || n.startsWith('../')) throw new Error(`«${ruta}» está fuera de la copia de la tarea.`)
  return n.replace(/\/$/, '') || '.'
}

// Lo que pasa fuera además de lo declarado: el idioma y la zona, que cambian salidas y no son de nadie.
const BASICOS = new Set(['LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'TZ'])
const NOMBRE = /^[A-Za-z_][A-Za-z0-9_]*$/

/** El entorno de lo que corre fuera de tu ordenador: ni tu PATH ni tu HOME (allí no significan nada) ni tus credenciales,
 *  salvo las que la tarea declara. Solo nombres que un shell acepta. */
export function entornoParaFuera(env: Record<string, string | undefined>, declaradas: readonly string[]): Record<string, string> {
  const { env: enjaulado } = enjaular(env, [...declaradas])
  const fuera: Record<string, string> = {}
  for (const [k, v] of Object.entries(enjaulado)) if (NOMBRE.test(k) && (BASICOS.has(k) || pareceCredencial(k))) fuera[k] = v
  return fuera
}

/** ¿El trabajo sale de tu ordenador? Un contenedor corre en él. */
export const sale = (clase: ClaseLugar): boolean => clase === 'ssh' || clase === 'nube'

/** Lo que se le pregunta a tu organización antes de llevar la copia (empresa/gancho.ts → salidaVetada). */
export function salidaDe(c: ConfigLugar): { proveedor: string; nombre: string; local: boolean } {
  if (c.clase === 'ssh') return { proveedor: `ssh:${c.host}`, nombre: c.nombre, local: false }
  if (c.clase === 'nube') return { proveedor: `nube:${c.servicio}`, nombre: c.nombre, local: false }
  return { proveedor: c.clase, nombre: c.nombre, local: true }
}

/** La huella del destino: dos tareas en el mismo servidor llevan la misma, y no deja leer la dirección. */
export function huellaDe(c: ConfigLugar): string | undefined {
  const destino = c.clase === 'ssh' ? `ssh\0${c.usuario ?? ''}@${c.host}:${c.puerto ?? 22}` : c.clase === 'nube' ? `nube\0${c.servicio}\0${c.url ?? ''}` : null
  return destino ? createHash('sha256').update(destino, 'utf8').digest('hex').slice(0, 16) : undefined
}

/** Una línea que dice cómo es el sitio: «docker · sin red · node:22-bookworm-slim». */
export function detalleDe(c: ConfigLugar): string {
  switch (c.clase) {
    case 'local': return 'en tu ordenador, como siempre'
    case 'contenedor': return [c.programa ?? 'docker o podman', c.red ? 'con red' : 'sin red', c.imagen ?? 'imagen según el proyecto'].join(' · ')
    case 'ssh': return [`${c.usuario ? `${c.usuario}@` : ''}${c.host}${c.puerto && c.puerto !== 22 ? `:${c.puerto}` : ''}`, c.identidad ? 'con tu fichero de clave' : 'con tu ssh-agent'].join(' · ')
    case 'nube': return [c.servicio, c.red ? 'con red' : 'sin red', 'con tu clave'].join(' · ')
  }
}

/** Lo que dice el recibo de dónde trabajó. */
export function fraseDonde(c: ConfigLugar): string {
  switch (c.clase) {
    case 'local': return 'Trabajó en tu ordenador.'
    case 'contenedor': return `Sus órdenes corrieron en un contenedor de tu ordenador (${detalleDe(c)}).`
    case 'ssh': return `Sus órdenes corrieron en tu servidor «${c.nombre}»; los cambios volvieron como parche a la copia.`
    case 'nube': return `Sus órdenes corrieron en un sandbox de ${c.servicio} con tu clave${c.red ? '' : ', sin red'}; los cambios volvieron como parche a la copia.`
  }
}

// Lo que dice una orden que no encontró la red: si el sitio la tiene apagada, se explica por qué y dónde se enciende.
const SIN_RED = /ENOTFOUND|EAI_AGAIN|getaddrinfo|Temporary failure in name resolution|Could not resolve host|Network is unreachable|network unreachable|ECONNREFUSED.*443/i

/** La nota que se añade a la salida de una orden que falló por falta de red en un sitio sin red. */
export function notaSinRed(c: ConfigLugar, salida: string): string | null {
  if ((c.clase !== 'contenedor' && c.clase !== 'nube') || c.red || !SIN_RED.test(salida)) return null
  return `[Esme] Este sitio no tiene red: está apagada de serie. Si la tarea necesita instalar dependencias, enciéndela en «${c.nombre}».`
}

/** Las líneas y ficheros de un parche, para el recibo. */
export function medirParche(p: string): { ficheros: number; lineas: number } {
  let ficheros = 0, lineas = 0
  for (const l of p.split('\n')) {
    if (l.startsWith('diff --git ')) ficheros++
    else if ((l.startsWith('+') && !l.startsWith('+++')) || (l.startsWith('-') && !l.startsWith('---'))) lineas++
  }
  return { ficheros, lineas }
}

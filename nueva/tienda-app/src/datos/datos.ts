import crudo from "./fichas.json"
import tintesCrudos from "./tintes.json"
import ambientesCrudos from "./ambiente.json"

export interface Capacidad {
  n: string
  d: string
  u: number
  ult: string
}

export interface Agente {
  n: string
  d: string
}

export type ClaveToca = "programas" | "hooks" | "servicios" | "herramientas" | "solo_texto"

export interface Toca {
  clave: ClaveToca | string
  texto: string
  detalle: string
}

export interface App {
  id: string
  nombre: string
  autor: string | null
  linea: string
  descripcion: string
  /** La descripción en español; `linea` y `descripcion` son las del autor. */
  d_es?: string
  icono: string | null
  version: string | null
  licencia: string | null
  web: string | null
  repositorio: string | null
  categorias: string[]
  origen: string
  skills: Capacidad[]
  agentes: Agente[]
  ordenes: string[]
  servidores: string[]
  usos: number
  ult: string
  peso: number
  toca: Toca[]
  novedades: { version: string; texto: string } | null
  leeme: string | null
  imagenes: number
}

export interface Tinte {
  /** Matiz OKLCH principal, de 0 a 360. */
  h: number
  /** Los otros dos colores del icono (o vecinos del principal). */
  h2: number
  h3: number
  /** Cuánto color toma la ficha, de 0 a 1. */
  c: number
  /** El icono es una silueta sobre transparente: va sobre una placa. */
  logo: boolean
  /** Esa silueta es clara: la placa es oscura. */
  claro: boolean
}

interface Fichero {
  generado: string
  totales: { apps: number; con_icono: number; skills: number; usadas: number; sesiones: number }
  apps: App[]
}

const datos = crudo as unknown as Fichero
const tintes = tintesCrudos as Record<string, Tinte>

export const generado = datos.generado
export const totales = datos.totales
export const apps: App[] = datos.apps
export const DESTACADA = "ambition-lenses"

const ambientes = ambientesCrudos as Record<string, { claro: string; oscuro: string }>

/** Los colores del propio icono, difuminados, para detrás de la cabecera (scripts/ambiente.py). Solo si el icono es una imagen con color. */
export function ambienteDe(app: App): { claro: string; oscuro: string } | undefined {
  return ambientes[app.id]
}

const porId = new Map(apps.map((a) => [a.id, a]))

export function appPorId(id: string | null | undefined): App | undefined {
  return id ? porId.get(id) : undefined
}

/** Un número estable por texto: la misma app da siempre el mismo matiz. */
function semilla(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Matices que se ven bien en claro y en oscuro (se evita la franja oliva, que en oscuro queda turbia). */
const MATICES = [18, 40, 152, 176, 200, 226, 252, 278, 304, 330, 352]

export function tinteDe(app: App): Tinte {
  const t = tintes[app.id]
  if (t) return t
  const h = MATICES[semilla(app.id) % MATICES.length]
  return { h, h2: (h + 40) % 360, h3: (h + 325) % 360, c: 0.6, logo: false, claro: false }
}

const alfabetico = (a: App, b: App) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })

export const enUso: App[] = apps.filter((a) => a.usos > 0).sort((a, b) => b.usos - a.usos || alfabetico(a, b))
export const sinEstrenar: App[] = apps.filter((a) => a.usos === 0).sort(alfabetico)

/** Capacidades de una app: primero las que se han usado. El orden del autor desempata. */
export function capacidadesDe(app: App): Capacidad[] {
  return app.skills
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.u - a.s.u || a.i - b.i)
    .map((x) => x.s)
}

/** Otras apps reales para saltar: del mismo autor, luego las que usas, luego las que traen icono. */
export function masApps(app: App, cuantas = 12): App[] {
  const puntos = (a: App) =>
    (app.autor && a.autor === app.autor ? 8 : 0) + (a.usos > 0 ? 4 : 0) + (a.icono ? 2 : 0)
  return apps
    .filter((a) => a.id !== app.id)
    .map((a) => ({ a, p: puntos(a), s: semilla(app.id + a.id) }))
    .sort((x, y) => y.p - x.p || x.s - y.s)
    .slice(0, cuantas)
    .map((x) => x.a)
}

/* El catálogo: lo destacado viaja dentro de la página; el resto (74.999 filas) se pide a trozos,
   solo cuando alguien busca, a los ficheros publicados al lado: fetch('catalogo/<fichero>'). */
import { useSyncExternalStore } from "react"

import destacadosCrudos from "./destacados.json"
import hoyCrudo from "./hoy.json"
import tintesCrudos from "./tintes-catalogo.json"
import type { Tinte } from "./datos"
import { legible } from "@/lib/texto"

/** [id, tipo, nombre, título, descripción, autor, fuente, origen, orden, imagen?, d_es?] (catalogo/FORMATO.md). `d_es` es la descripción en español; la de [4] es la original, como la escribió su autor. */
export type Fila = string[]
export type Tipo = "servidor" | "paquete" | "skill" | "modelo"

export interface Coleccion {
  clave: string
  titulo: string
  total: number
  filas: Fila[]
}
interface Hoy {
  generado: string
  total: number
  por_tipo: Record<Tipo, number>
  recientes: { fila: Fila; fecha: string }[]
  dias: [string, number][]
  anthropic: string[]
  colecciones: Coleccion[]
}

export const hoy = hoyCrudo as unknown as Hoy
export const destacados = destacadosCrudos as unknown as Fila[]
const tintes = tintesCrudos as unknown as Record<string, Tinte>

export const TOTAL = hoy.total
export const POR_TIPO = hoy.por_tipo
export const TIPOS: { tipo: Tipo; uno: string; varios: string }[] = [
  { tipo: "servidor", uno: "Conector", varios: "Conectores" },
  { tipo: "paquete", uno: "Paquete", varios: "Paquetes" },
  { tipo: "skill", uno: "Skill", varios: "Skills" },
  { tipo: "modelo", uno: "IA", varios: "IAs" },
]
export const tipoEnLlano = (t: string) => TIPOS.find((x) => x.tipo === t)?.uno ?? t

const FUENTES: Record<string, string> = {
  registro: "Registro oficial de MCP",
  plugins: "Plugins de Claude",
  skills: "Skills de Anthropic",
  modelsdev: "models.dev",
  openrouter: "OpenRouter",
}
export const fuenteEnLlano = (f: string) => FUENTES[f] ?? f

/* ───────── lectura de una fila ───────── */

export const idDe = (f: Fila) => f[0]
export const tipoDe = (f: Fila) => f[1] as Tipo
/** La descripción que se enseña: la española si existe (`d_es`), si no la del autor. */
export const descripcionDe = (f: Fila) => f[10] || f[4] || ""
/** La descripción tal como la escribió su autor (suele ser inglés). */
export const descripcionOriginalDe = (f: Fila) => f[4] ?? ""
/** La descripción en español, si hay. */
export const descripcionEsDe = (f: Fila) => f[10] ?? ""
export const ordenDe = (f: Fila) => f[8] ?? ""
export const origenDe = (f: Fila) => f[7] ?? ""

/** El nombre para enseñar: el título de la fuente; si no lo da, el último tramo del identificador, legible. */
export function nombreDe(f: Fila): string {
  if (f[3]) return f[3]
  const tramo = f[2].split("/").pop() ?? f[2]
  return legible(tramo.replace(/[-_.]?mcp([-_.]server)?$/i, "") || tramo)
}
/** Quién lo firma: el autor si la fuente lo da; si no, el espacio de nombres del registro. */
export function autorDe(f: Fila): string {
  if (f[5]) return f[5]
  if (f[1] === "servidor" && f[2].includes("/")) {
    const espacio = f[2].split("/")[0]
    const gh = /^io\.github\.(.+)$/i.exec(espacio)
    return gh ? `${gh[1]} en GitHub` : espacio.split(".").reverse().join(".")
  }
  return ""
}

/** Las variables que la orden pide rellenar: NOMBRE=<NOMBRE>. Nunca traen un valor. */
export function clavesDe(orden: string): string[] {
  return [...orden.matchAll(/\b([A-Z][A-Z0-9_]*)=<[^>]*>/g)].map((m) => m[1])
}
/** Cómo se instala, en una palabra. */
export function viaDe(f: Fila): string {
  const o = ordenDe(f)
  if (/\bnpx\b/.test(o)) return "npx"
  if (/\buvx\b/.test(o)) return "uvx"
  if (/--transport (http|sse)/.test(o)) return "Remoto"
  if (/^claude plugin install/.test(o)) return "Plugin"
  return ""
}

const porIdBase = new Map<string, Fila>()
for (const f of destacados) porIdBase.set(f[0], f)
for (const c of hoy.colecciones) for (const f of c.filas) if (!porIdBase.has(f[0])) porIdBase.set(f[0], f)
for (const r of hoy.recientes) if (!porIdBase.has(r.fila[0])) porIdBase.set(r.fila[0], r.fila)

export const imagenDe = (id: string): string => porIdBase.get(id)?.[9] ?? ""

function semilla(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
const MATICES = [18, 40, 152, 176, 200, 226, 252, 278, 304, 330, 352]
export function tinteCosa(id: string): Tinte {
  const t = tintes[id]
  if (t) return t
  const h = MATICES[semilla(id) % MATICES.length]
  return { h, h2: (h + 40) % 360, h3: (h + 325) % 360, c: 0.6, logo: false, claro: false }
}

export const conImagen: Fila[] = destacados.filter((f) => f[9])
export const destacadosDe = (t: Tipo): Fila[] => destacados.filter((f) => f[1] === t)
/** Una fila por cosa: dos filas con el mismo nombre y el mismo autor se enseñan una vez. */
const claveDe = (f: Fila) => `${nombreDe(f).toLowerCase()}|${autorDe(f).toLowerCase()}`
export function sinRepetir(filas: Fila[]): Fila[] {
  const vistas = new Set<string>()
  return filas.filter((f) => {
    const k = claveDe(f)
    if (vistas.has(k)) return false
    vistas.add(k)
    return true
  })
}
for (const c of hoy.colecciones) c.filas = sinRepetir(c.filas)
export const coleccion = (clave: string | null) => hoy.colecciones.find((c) => c.clave === clave)
export const anthropic: Fila[] = hoy.anthropic.map((id) => porIdBase.get(id)).filter((f): f is Fila => !!f)

/** Otras cosas para saltar desde una ficha: las de su misma colección; si no está en ninguna, destacadas de su tipo. */
export function parecidas(f: Fila, cuantas = 12): Fila[] {
  const col = hoy.colecciones.find((c) => c.filas.some((x) => x[0] === f[0]))
  const lista = col ? col.filas : destacadosDe(tipoDe(f))
  const s = semilla(f[0])
  return lista
    .filter((x) => x[0] !== f[0])
    .map((x, i) => ({ x, k: (imagenDe(x[0]) ? 0 : 1e6) + (col ? i : semilla(x[0]) ^ s) }))
    .sort((a, b) => a.k - b.k)
    .slice(0, cuantas)
    .map((o) => o.x)
}

/* ───────── el catálogo entero, a trozos ───────── */

const FRAGMENTOS: { fichero: string; tipo: Tipo; filas: number }[] = [
  { fichero: "paquetes.json", tipo: "paquete", filas: POR_TIPO.paquete },
  { fichero: "skills.json", tipo: "skill", filas: POR_TIPO.skill },
  { fichero: "servidores-1.json", tipo: "servidor", filas: 0 },
  { fichero: "servidores-2.json", tipo: "servidor", filas: 0 },
  { fichero: "modelos.json", tipo: "modelo", filas: POR_TIPO.modelo },
]

const ASCII = /^[\x00-\x7f]*$/
export function llano(texto: string): string {
  const t = texto.toLowerCase()
  return ASCII.test(t) ? t : t.normalize("NFD").replace(/[̀-ͯ]/g, "")
}
const pajarDe = (f: Fila) => llano(`${f[3]} ${f[2]}\n${f[4]} ${f[10] ?? ""} ${f[5]}`)

interface Almacen {
  filas: Fila[]
  pajar: string[]
  /** Fragmentos ya leídos. */
  leidos: number
  estado: "reposo" | "pidiendo" | "completo" | "fallo"
  version: number
}
const almacen: Almacen = { filas: [], pajar: [], leidos: 0, estado: "reposo", version: 0 }
const vistos = new Set<string>()
const porId = new Map<string, Fila>(porIdBase)
for (const f of porIdBase.values()) {
  almacen.filas.push(f)
  almacen.pajar.push(pajarDe(f))
  vistos.add(f[0])
}

const oyentes = new Set<() => void>()
function avisa() {
  almacen.version++
  for (const o of oyentes) o()
}
const respiro = () => new Promise<void>((r) => setTimeout(r, 0))

async function trae(fichero: string) {
  const r = await fetch(`catalogo/${fichero}`)
  if (!r.ok) throw new Error(`${fichero}: ${r.status}`)
  const filas = (await r.json()) as Fila[]
  // Se incorporan a tandas para que el dedo no note la llegada de 30.000 filas.
  for (let i = 0; i < filas.length; i += 4000) {
    const tope = Math.min(filas.length, i + 4000)
    for (let j = i; j < tope; j++) {
      const f = filas[j]
      if (vistos.has(f[0])) continue
      vistos.add(f[0])
      porId.set(f[0], f)
      almacen.filas.push(f)
      almacen.pajar.push(pajarDe(f))
    }
    await respiro()
  }
}

let enMarcha: Promise<void> | null = null
/** Pide lo que falta del catálogo. Se llama al enfocar el campo de búsqueda o al abrir una ficha que no está en lo destacado. */
export function pideCatalogo(): Promise<void> {
  if (enMarcha || almacen.estado === "completo") return enMarcha ?? Promise.resolve()
  almacen.estado = "pidiendo"
  avisa()
  enMarcha = (async () => {
    try {
      for (let i = almacen.leidos; i < FRAGMENTOS.length; i++) {
        await trae(FRAGMENTOS[i].fichero)
        almacen.leidos = i + 1
        avisa()
      }
      almacen.estado = "completo"
    } catch {
      almacen.estado = "fallo"
    }
    enMarcha = null
    avisa()
  })()
  return enMarcha
}

export interface EstadoCatalogo {
  estado: Almacen["estado"]
  /** Filas en las que ya se puede buscar. */
  cargadas: number
  version: number
}
let foto: EstadoCatalogo = { estado: almacen.estado, cargadas: almacen.filas.length, version: 0 }
function fotoActual(): EstadoCatalogo {
  if (foto.version !== almacen.version) foto = { estado: almacen.estado, cargadas: almacen.filas.length, version: almacen.version }
  return foto
}
export function useCatalogo(): EstadoCatalogo {
  return useSyncExternalStore(
    (aviso) => {
      oyentes.add(aviso)
      return () => oyentes.delete(aviso)
    },
    fotoActual,
    fotoActual,
  )
}

export const cosaPorId = (id: string | null | undefined): Fila | undefined => (id ? porId.get(id) : undefined)

export interface Resultado {
  total: number
  filas: Fila[]
  porTipo: Record<string, number>
}

/** Busca en todo lo cargado. Todas las palabras tienen que estar; manda el nombre sobre la descripción. */
export function busca(consulta: string, tipo: Tipo | "todo", tope: number): Resultado {
  const palabras = llano(consulta).split(/\s+/).filter(Boolean)
  const porTipo: Record<string, number> = {}
  if (!palabras.length) return { total: 0, filas: [], porTipo }
  const { filas, pajar } = almacen
  const dados: number[] = []
  const puntos: number[] = []
  const entera = palabras.join(" ")
  for (let i = 0; i < pajar.length; i++) {
    const p = pajar[i]
    let nota = 0
    let casa = true
    const corte = p.indexOf("\n")
    for (const w of palabras) {
      const en = p.indexOf(w)
      if (en < 0) {
        casa = false
        break
      }
      nota += en < corte ? (en === 0 || p.charCodeAt(en - 1) === 32 || p.charCodeAt(en - 1) === 47 ? 60 : 30) : 8
    }
    if (!casa) continue
    const f = filas[i]
    porTipo[f[1]] = (porTipo[f[1]] ?? 0) + 1
    if (tipo !== "todo" && f[1] !== tipo) continue
    if (p.startsWith(entera)) nota += 80
    if (f.length > 9 && f[9]) nota += 6
    dados.push(i)
    puntos.push(nota)
  }
  const orden = dados.map((_, k) => k).sort((a, b) => puntos[b] - puntos[a] || dados[a] - dados[b])
  const unicas = sinRepetir(orden.map((k) => filas[dados[k]]))
  return { total: unicas.length, filas: unicas.slice(0, tope), porTipo }
}

/** Las palabras de una colección, para buscarlas de verdad en el catálogo. */
export function terminosDe(clave: string): string[] {
  return TERMINOS[clave] ?? []
}
const TERMINOS: Record<string, string[]> = {
  "diseno-figma": ["figma", "penpot", "canva", "sketch", "design system"],
  "bases-de-datos": ["postgres", "mysql", "sqlite", "mongodb", "redis", "supabase"],
  "pdf-documentos": ["pdf", "docx", "ocr", "google docs"],
  navegador: ["browser", "playwright", "puppeteer", "selenium", "chrome"],
  "github-codigo": ["github", "gitlab", "pull request", "codebase"],
  "correo-calendario": ["gmail", "email", "calendar", "outlook"],
  pagos: ["stripe", "payment", "paypal", "invoice"],
  "busqueda-web": ["web search", "brave", "tavily", "crawl", "scrape"],
  memoria: ["memory", "knowledge graph", "mem0"],
  "video-audio": ["video", "audio", "speech", "transcription", "youtube", "ffmpeg"],
  "datos-hojas": ["spreadsheet", "excel", "csv", "google sheets", "airtable"],
  seguridad: ["security", "vulnerability", "pentest", "cve", "secrets"],
  mensajeria: ["slack", "discord", "telegram", "whatsapp", "teams"],
}

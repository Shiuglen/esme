// La ficha medida de cada servidor MCP: lo que ningún cliente dice. Al conectar y en cada uso se apuntan la versión
// negociada, las extensiones, cuántas herramientas trae, cuántas fichas pesan sus esquemas en cada llamada a la IA, lo
// que tarda y si acierta. Y una huella sha256 por herramienta: si un servidor cambia la descripción o el esquema de
// una herramienta entre dos conexiones (el «rug pull» de MCP: te la aprueban inocente y luego la cambian), esa
// herramienta se aparta hasta que la vuelvas a aprobar.
// Puro (sin Electron ni disco). Reglas:
// 1. **Solo números y huellas.** Nunca un argumento, un resultado ni el texto de un error.
// 2. **La primera vez se confía** (como `known_hosts` de SSH): lo que trae al conectarlo es lo que aprobaste.
// 3. **La fiabilidad es la cota inferior de Wilson** (la de capacidades/fiabilidad.ts): 2 de 2 aún no es «fiable».
import { createHash } from 'node:crypto'
import { seEstropea, wilson } from '../../capacidades/fiabilidad'
import type { ClaseFallo } from '../../capacidades/tipos'
import type { Ambito } from './cache-lista'
import type { CambiosServidor, FichaServidor, ParteHerramienta } from './tipos'

export type HerramientaMcp = { name: string; title?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown }
export type Huella = { total: string } & Record<ParteHerramienta, string>
export type Medida = {
  v: 1
  version?: string; era?: 'moderna' | 'antigua'; extensiones: string[]
  herramientas: number; fichasEsquemas: number
  aprobadas?: Record<string, Huella>; aprobadasEn?: number
  actuales?: Record<string, Huella>
  conexiones: { veces: number; bien: number; ms: number[] }
  llamadas: { veces: number; bien: number; ms: number[]; fallos: Partial<Record<ClaseFallo, number>>; ultimas: boolean[] }
  lista: { pedidas: number; ahorradas: number; ttlMs: number; ambito: Ambito | null }
  tareas: { veces: number; acabadas: number; paradas: number; fallidas: number }
  apps?: Record<string, string>; appsActuales?: Record<string, string>
  ultima?: number
}

export const VENTANA = 50          // de lo que tarda, se guardan las últimas 50 medidas
const HISTORIA = 40                // y los últimos 40 aciertos/fallos, para ver si se estropea

export const medidaVacia = (): Medida => ({
  v: 1, extensiones: [], herramientas: 0, fichasEsquemas: 0,
  conexiones: { veces: 0, bien: 0, ms: [] }, llamadas: { veces: 0, bien: 0, ms: [], fallos: {}, ultimas: [] },
  lista: { pedidas: 0, ahorradas: 0, ttlMs: 0, ambito: null }, tareas: { veces: 0, acabadas: 0, paradas: 0, fallidas: 0 },
})

/** JSON con las claves ordenadas: el mismo esquema escrito en otro orden da la misma huella. */
export function canonico(x: unknown): string {
  if (x === undefined || x === null || typeof x !== 'object') return JSON.stringify(x ?? null)
  if (Array.isArray(x)) return `[${x.map(canonico).join(',')}]`
  const o = x as Record<string, unknown>
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** La huella de una herramienta, entera y por partes (para decir qué cambió). */
export function huellaDe(t: HerramientaMcp): Huella {
  const partes: Record<ParteHerramienta, unknown> = { descripcion: { title: t.title, description: t.description }, entrada: t.inputSchema, salida: t.outputSchema, anotaciones: t.annotations }
  return {
    total: sha(canonico({ name: t.name, ...partes })),
    descripcion: sha(canonico(partes.descripcion)).slice(0, 16), entrada: sha(canonico(partes.entrada)).slice(0, 16),
    salida: sha(canonico(partes.salida)).slice(0, 16), anotaciones: sha(canonico(partes.anotaciones)).slice(0, 16),
  }
}
export const huellas = (ts: HerramientaMcp[]): Record<string, Huella> => Object.fromEntries(ts.map((t) => [t.name, huellaDe(t)]))

/** Lo que pesa una herramienta en cada llamada a la IA: nombre, descripción y esquema de entrada (4 caracteres ≈ 1 ficha,
 * la misma cuenta que medios/herramienta.ts e investigar/herramienta.ts). */
export const fichasDe = (t: HerramientaMcp): number => Math.ceil((t.name.length + (t.description ?? '').length + JSON.stringify(t.inputSchema ?? {}).length) / 4)

export function compararHuellas(aprobadas: Record<string, Huella> | undefined, actuales: Record<string, Huella> | undefined): Pick<CambiosServidor, 'nuevas' | 'quitadas' | 'cambiadas'> {
  const a = aprobadas ?? {}, b = actuales ?? {}
  const partes: ParteHerramienta[] = ['descripcion', 'entrada', 'salida', 'anotaciones']
  return {
    nuevas: Object.keys(b).filter((n) => !a[n]).sort(),
    quitadas: Object.keys(a).filter((n) => !b[n]).sort(),
    cambiadas: Object.keys(b).filter((n) => a[n] && a[n].total !== b[n].total).sort()
      .map((nombre) => ({ nombre, partes: partes.filter((p) => a[nombre][p] !== b[nombre][p]) })),
  }
}

/** Las herramientas que no viajan hasta que las apruebes: las nuevas y las que cambiaron. */
export function apartadasDe(m: Medida): Set<string> {
  const c = compararHuellas(m.aprobadas, m.actuales)
  return new Set([...c.nuevas, ...c.cambiadas.map((x) => x.nombre)])
}

const ultimas = <T>(xs: T[], x: T, n: number) => [...xs, x].slice(-n)

export function anotarConexion(m: Medida, o: { ms: number; ok: boolean; ahora: number; version?: string; extensiones?: string[] }): Medida {
  return {
    ...m, ultima: o.ahora,
    ...(o.ok && o.version ? { version: o.version, era: o.version === '2026-07-28' ? 'moderna' as const : 'antigua' as const } : {}),
    ...(o.ok && o.extensiones ? { extensiones: [...o.extensiones].sort() } : {}),
    conexiones: { veces: m.conexiones.veces + 1, bien: m.conexiones.bien + (o.ok ? 1 : 0), ms: o.ok ? ultimas(m.conexiones.ms, Math.round(o.ms), VENTANA) : m.conexiones.ms },
  }
}

/** Una lista recién pedida: sus huellas (la primera vez quedan aprobadas) y lo que pesa lo que viaja. */
export function anotarLista(m: Medida, o: { tools: HerramientaMcp[]; viajan: (nombre: string) => boolean; ahora: number; ttlMs: number; ambito: Ambito | null }): Medida {
  const actuales = huellas(o.tools)
  const primera = !m.aprobadas
  const n: Medida = {
    ...m, actuales, herramientas: o.tools.length, ultima: o.ahora,
    ...(primera ? { aprobadas: actuales, aprobadasEn: o.ahora } : {}),
    lista: { ...m.lista, pedidas: m.lista.pedidas + 1, ttlMs: o.ttlMs, ambito: o.ambito },
  }
  const fuera = apartadasDe(n)
  return { ...n, fichasEsquemas: o.tools.filter((t) => o.viajan(t.name) && !fuera.has(t.name)).reduce((s, t) => s + fichasDe(t), 0) }
}
export const anotarAhorro = (m: Medida): Medida => ({ ...m, lista: { ...m.lista, ahorradas: m.lista.ahorradas + 1 } })

export function anotarLlamada(m: Medida, o: { ms: number; ok: boolean; fallo?: ClaseFallo; ahora: number }): Medida {
  const fallos = { ...m.llamadas.fallos }
  if (!o.ok) { const c = o.fallo ?? 'otro'; fallos[c] = (fallos[c] ?? 0) + 1 }
  return { ...m, ultima: o.ahora, llamadas: {
    veces: m.llamadas.veces + 1, bien: m.llamadas.bien + (o.ok ? 1 : 0), fallos,
    ms: ultimas(m.llamadas.ms, Math.round(o.ms), VENTANA), ultimas: ultimas(m.llamadas.ultimas, o.ok, HISTORIA),
  } }
}

export function anotarTarea(m: Medida, fin: 'resultado' | 'error' | 'parada'): Medida {
  const t = m.tareas
  return { ...m, tareas: { veces: t.veces + 1, acabadas: t.acabadas + (fin === 'resultado' ? 1 : 0), paradas: t.paradas + (fin === 'parada' ? 1 : 0), fallidas: t.fallidas + (fin === 'error' ? 1 : 0) } }
}

/** La huella de un recurso de interfaz (MCP Apps): la primera vez queda aprobada, como las herramientas. */
export const anotarApp = (m: Medida, uri: string, huella: string): Medida =>
  ({ ...m, apps: { ...m.apps, [uri]: m.apps?.[uri] ?? huella }, appsActuales: { ...m.appsActuales, [uri]: huella } })

export const aprobar = (m: Medida, ahora: number): Medida =>
  ({ ...m, aprobadas: m.actuales ?? m.aprobadas, aprobadasEn: ahora, ...(m.appsActuales ? { apps: { ...m.apps, ...m.appsActuales } } : {}) })

export function cambiosDe(slug: string, m: Medida): CambiosServidor {
  const c = compararHuellas(m.aprobadas, m.actuales)
  const apps = Object.keys(m.appsActuales ?? {}).filter((u) => m.apps?.[u] !== m.appsActuales![u]).sort()
  return { slug, desde: m.aprobadasEn ?? null, ...c, apps, hayCambios: !!(c.nuevas.length || c.quitadas.length || c.cambiadas.length || apps.length) }
}

export function percentil(xs: number[], p: number): number | null {
  if (!xs.length) return null
  const o = [...xs].sort((a, b) => a - b)
  return o[Math.min(o.length - 1, Math.max(0, Math.ceil(p * o.length) - 1))]
}

export function vistaFicha(slug: string, m: Medida): FichaServidor {
  const l = m.llamadas
  return {
    slug, version: m.version ?? null, era: m.era ?? null, extensiones: m.extensiones, herramientas: m.herramientas,
    apartadas: apartadasDe(m).size, fichasEsquemas: m.fichasEsquemas,
    conexiones: { veces: m.conexiones.veces, bien: m.conexiones.bien, msMediana: percentil(m.conexiones.ms, 0.5) },
    llamadas: { veces: l.veces, bien: l.bien, fiabilidad: l.veces ? wilson(l.bien, l.veces) : null, tasa: l.veces ? l.bien / l.veces : null,
      msMediana: percentil(l.ms, 0.5), msP95: percentil(l.ms, 0.95), fallos: l.fallos, seEstropea: seEstropea(l.ultimas) },
    lista: m.lista, tareas: m.tareas, ultima: m.ultima ?? null,
  }
}

/** La clase de un fallo, por su forma (el texto no se guarda: solo la clase). */
export function claseDeFallo(e: unknown): ClaseFallo {
  const t = e instanceof Error ? `${e.name} ${e.message}` : String(e)
  if (/abort|timed? ?out|plazo|tiempo/i.test(t)) return 'tiempo'
  if (/\b40[13]\b|unauthori[sz]ed|forbidden|invalid_token|iniciar sesión/i.test(t)) return 'credencial'
  if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|fetch failed|socket|network|se cerró/i.test(t)) return 'red'
  if (/-32602|invalid param/i.test(t)) return 'entrada'
  if (/\b5\d\d\b|-32603|internal/i.test(t)) return 'servidor'
  return 'otro'
}

/** Una medida leída del disco: lo que no tiene la forma esperada se descarta sin romper nada. */
export function medidaValida(x: unknown): Medida | null {
  const m = x as Partial<Medida> | null
  if (!m || typeof m !== 'object' || m.v !== 1 || !m.conexiones || !m.llamadas || !m.lista || !m.tareas || !Array.isArray(m.extensiones)) return null
  return { ...medidaVacia(), ...m } as Medida
}

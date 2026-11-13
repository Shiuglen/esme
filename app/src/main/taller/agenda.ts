// La agenda del Taller: encargos que tus IAs hacen solas, a una hora («esta noche a las 3»), cada día («a las 7, de lunes
// a viernes») o cada cierto tiempo («cada 30 minutos»). Cada minuto se mira qué toca y se lanza como un encargo normal
// (con su copia aislada, sus permisos, su esfuerzo y, si no elegiste IA, la que tenga sitio en ese momento). Si el
// ordenador estuvo apagado, lo atrasado se lanza una vez al volver, no una por cada vez perdida; y si lo de la vez
// anterior sigue en marcha, espera a que acabe en vez de amontonar tareas.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { esEsfuerzo, type Esfuerzo } from './esfuerzo'

export type Cuando = { tipo: 'una'; ms: number } | { tipo: 'diaria'; hora: number; minuto: number; dias?: number[] } | { tipo: 'cada'; minutos: number }
/** `motor`: null, la IA que tenga sitio al lanzarse (lo pagado con sitio, primero). `ultimaTarea`: la que lanzó la última
 *  vez (no se lanza otra mientras siga en marcha). `fallo`: la última vez que no pudo empezar, y por qué. */
export type Programado = { id: string; motor: string | null; carpeta: string | null; texto: string; cuando: Cuando; activo: boolean; creado: number; ultima?: number
  esfuerzo?: Esfuerzo; ultimaTarea?: string; fallo?: { cuando: number; motivo: string } }
export type NuevoProgramado = Pick<Programado, 'motor' | 'carpeta' | 'texto' | 'cuando' | 'esfuerzo'>
/** De 15 minutos (menos sería gastar por gastar) a una semana. */
export const CADA_MIN = 15, CADA_MAX = 7 * 24 * 60
export const seRepite = (c: Cuando) => c.tipo !== 'una'

export const nuevoIdProgramado = () => `p-${randomBytes(4).toString('hex')}`

// la primera vez que toca estrictamente después de «desde» (para una diaria) o su hora fija (para una de una vez)
function siguienteTras(p: Programado, desde: number): number | null {
  const c = p.cuando
  if (c.tipo === 'una') return p.ultima === undefined ? c.ms : null
  if (c.tipo === 'cada') return desde + c.minutos * 60_000
  const d = new Date(desde)
  for (let i = 0; i <= 8; i++) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, c.hora, c.minuto)
    if (x.getTime() > desde && (!c.dias?.length || c.dias.includes(x.getDay()))) return x.getTime()
  }
  return null
}

/** Cuándo se lanzará la próxima vez (para mostrarlo); null si ya no toca más o está en pausa. */
export function proximaVez(p: Programado, ahora: number): number | null {
  if (!p.activo) return null
  // cada cierto tiempo cuenta desde la última vez: lo atrasado sale ya (en la próxima revisión)
  if (p.cuando.tipo === 'cada') return Math.max(ahora, siguienteTras(p, p.ultima ?? p.creado)!)
  return siguienteTras(p, p.cuando.tipo === 'una' ? ahora : Math.max(ahora, p.ultima ?? 0))
}

/** Los encargos que vencieron desde la última vez que se lanzaron (o desde que se crearon). `enMarcha`: si la tarea que
 *  lanzó la vez anterior sigue trabajando o esperándote, este espera a que acabe (sale entonces, una vez). */
export function tocan(lista: Programado[], ahora: number, enMarcha: (tarea: string) => boolean = () => false): Programado[] {
  return lista.filter((p) => {
    if (!p.activo || (p.ultimaTarea && enMarcha(p.ultimaTarea))) return false
    const s = siguienteTras(p, p.ultima ?? p.creado); return s !== null && s <= ahora
  })
}

export type DepsLanzar = {
  enMarcha(tarea: string): boolean
  /** Como un encargo tuyo (main/ipc-taller.ts, encargarDesdeChat): lanza si no puede empezar (sin IA, sin carpeta…). */
  encargar(p: Programado): Promise<{ id: string }>
  alLanzar(p: Programado, tarea: string): void
  alFallar(p: Programado, motivo: string): void
}
/** Lanza lo que toca. Cada uno se da por hecho ANTES de lanzarlo: dos revisiones a la vez (el minuto y el despertar del
 *  ordenador) no lo lanzan dos veces, y lo que no pudo empezar se avisa una vez, no cada minuto. Devuelve cuántos cambió. */
export async function lanzarProgramadas(lista: Programado[], ahora: number, d: DepsLanzar): Promise<number> {
  const toca = tocan(lista, ahora, d.enMarcha)
  for (const p of toca) { p.ultima = ahora; if (p.cuando.tipo === 'una') p.activo = false }
  for (const p of toca) {
    try { const t = await d.encargar(p); p.ultimaTarea = t.id; delete p.fallo; d.alLanzar(p, t.id) }
    catch (e) { const motivo = e instanceof Error ? e.message : String(e); p.fallo = { cuando: ahora, motivo }; d.alFallar(p, motivo) }
  }
  return toca.length
}

const entero = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
export function validarProgramado(v: unknown): { ok: true; valor: NuevoProgramado } | { ok: false; motivo: string } {
  const x = v as Partial<NuevoProgramado> | null
  if (!x || typeof x !== 'object') return { ok: false, motivo: 'Datos no válidos.' }
  if (x.motor !== null && (typeof x.motor !== 'string' || !/^[a-z0-9._@/-]{1,80}$/i.test(x.motor))) return { ok: false, motivo: 'Elige una IA.' }
  if (x.esfuerzo !== undefined && !esEsfuerzo(x.esfuerzo)) return { ok: false, motivo: 'Ese esfuerzo no existe.' }
  if (!(x.carpeta === null || (typeof x.carpeta === 'string' && x.carpeta.length > 0 && x.carpeta.length < 4096))) return { ok: false, motivo: 'La carpeta no es válida.' }
  if (typeof x.texto !== 'string' || !x.texto.trim() || x.texto.length > 20_000) return { ok: false, motivo: 'Escribe qué tiene que hacer.' }
  const cuando = cuandoValido(x.cuando)
  if (typeof cuando === 'string') return { ok: false, motivo: cuando }
  return { ok: true, valor: { motor: x.motor, carpeta: x.carpeta, texto: x.texto, cuando, ...(x.esfuerzo ? { esfuerzo: x.esfuerzo } : {}) } }
}

// la regla limpia, o el motivo para no aceptarla
function cuandoValido(v: unknown): Cuando | string {
  const c = v as { tipo?: unknown; ms?: unknown; hora?: unknown; minuto?: unknown; dias?: unknown; minutos?: unknown } | undefined
  if (c?.tipo === 'una' && typeof c.ms === 'number' && Number.isFinite(c.ms)) return { tipo: 'una', ms: c.ms }
  if (c?.tipo === 'diaria') {
    const { hora, minuto, dias } = c
    if (!entero(hora, 0, 23) || !entero(minuto, 0, 59)) return 'Esa hora no existe.'
    if (dias !== undefined && !(Array.isArray(dias) && dias.length <= 7 && dias.every((d) => entero(d, 0, 6)))) return 'Esos días no existen.'
    return { tipo: 'diaria', hora, minuto, ...(Array.isArray(dias) && dias.length ? { dias: [...new Set(dias as number[])].sort() } : {}) }
  }
  if (c?.tipo === 'cada') return entero(c.minutos, CADA_MIN, CADA_MAX) ? { tipo: 'cada', minutos: c.minutos } : 'Cada cuánto: de 15 minutos a una semana.'
  return 'Elige cuándo.'
}

export function leerAgenda(fichero: string): Programado[] {
  try { const l = JSON.parse(readFileSync(fichero, 'utf8')); return Array.isArray(l) ? l : [] } catch { return [] }
}

// se escribe a un temporal y se renombra: un cierre a medias no deja la agenda rota
export function guardarAgenda(fichero: string, lista: Programado[]): void {
  mkdirSync(dirname(fichero), { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify(lista), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
}


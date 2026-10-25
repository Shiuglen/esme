// Cómo se lee la traza de una tarea (el Desglose), de un vistazo: en qué se fue el tiempo (en partes que suman 100), cómo se llama
// cada clase de herramienta y la frase de cada turno. Los números salen de la traza del Taller (main/taller/traza.ts).
import type { Cascada, Tiempo, Tramo, Traza, TurnoTraza } from '../../main/taller/traza'
import { fmtTokens } from '../chat/formatos'
import { cifra } from '../lib/cifras'
import { duracion, motivoFin } from './vista'

export type Parte = { clave: keyof Tiempo; etiqueta: string; ms: number; pct: number }
const ETIQUETAS: Record<keyof Tiempo, string> = {
  modelo: 'Pensando y escribiendo', herramientas: 'Herramientas', espera: 'Esperándote', proveedor: 'Esperando al proveedor',
}

/** El reparto del tiempo en partes que suman 100: el punto que sobra al redondear va a la que más perdió (resto mayor). */
export function repartoDe(t: Tiempo): Parte[] {
  const total = t.modelo + t.herramientas + t.espera + t.proveedor
  if (total <= 0) return []
  const partes = (Object.keys(ETIQUETAS) as (keyof Tiempo)[]).filter((k) => t[k] > 0)
    .map((clave) => { const exacto = (100 * t[clave]) / total; return { clave, etiqueta: ETIQUETAS[clave], ms: t[clave], pct: Math.floor(exacto), resto: exacto % 1 } })
  let falta = 100 - partes.reduce((s, p) => s + p.pct, 0)
  for (const p of [...partes].sort((a, b) => b.resto - a.resto)) { if (falta-- <= 0) break; p.pct++ }
  return partes.map(({ resto: _, ...p }) => p)
}

const CLASES: Record<string, string> = {
  read: 'Leer', edit: 'Editar', delete: 'Borrar', move: 'Mover', search: 'Buscar', execute: 'Ejecutar', fetch: 'Consultar',
  think: 'Pensar', switch_mode: 'Cambiar de modo', other: 'Otras',
}
export const nombreClase = (c: string) => CLASES[c] ?? c

/** «14 herramientas (1 falló)». */
const herramientas = (n: number, fallidas: number) =>
  `${cifra(n)} ${n === 1 ? 'herramienta' : 'herramientas'}${fallidas ? ` (${fallidas === 1 ? '1 falló' : `${cifra(fallidas)} fallaron`})` : ''}`
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/** La tarea en una frase, como se cuenta (los registros que se leen como frases, no como salida de un sistema). */
export function fraseDesglose(t: Traza): string {
  if (!t.turnos.length) return ''
  const turnos = `${cifra(t.turnos.length)} ${t.turnos.length === 1 ? 'turno' : 'turnos'}`
  const n = t.porClase.reduce((s, c) => s + c.veces, 0)
  const enHerramientas = n ? herramientas(n, t.porClase.reduce((s, c) => s + c.fallidas, 0)) : ''
  if (!t.tiempo) return `${lista([turnos, enHerramientas].filter(Boolean))}.`
  const x = t.tiempo
  const partes = [
    x.modelo ? `${duracion(x.modelo)} pensando y escribiendo` : '',
    x.herramientas ? `${duracion(x.herramientas)} en ${enHerramientas || 'herramientas'}` : '',
    x.espera ? `${duracion(x.espera)} esperándote` : '',
    x.proveedor ? `${duracion(x.proveedor)} esperando al proveedor` : '',
  ].filter(Boolean)
  return `${duracion(x.modelo + x.herramientas + x.espera + x.proveedor)} de trabajo en ${turnos}${partes.length ? `: ${lista(partes)}` : ''}.`
}

/** «3:20 · 14 herramientas (1 falló) · 12,4 mil → 1,2 mil tokens». Lo que no se sabe no se dice. */
export function fraseTurno(t: TurnoTraza): string {
  const partes: string[] = []
  if (t.ms !== null) partes.push(duracion(t.ms))
  if (t.herramientas) partes.push(herramientas(t.herramientas, t.fallidas))
  if (t.tokens) partes.push(`${fmtTokens(t.tokens.entrada)} → ${fmtTokens(t.tokens.salida + t.tokens.pensamiento)} tokens`)
  return partes.join(' · ')
}

/** Cómo acabó el turno, con las palabras de la línea de tiempo. */
export const finDeTurno = (t: Pick<TurnoTraza, 'motivo' | 'error'>) => (t.motivo ? motivoFin(t.motivo) : t.error ? 'Falló' : 'En marcha')

/** Lo que dura una herramienta: con décimas por debajo de 10 s, en segundos hasta el minuto, y luego como el resto. */
export function duracionFina(ms: number): string {
  if (ms >= 60_000) return duracion(ms)
  const s = ms / 1000
  return `${s < 10 ? s.toFixed(1).replace('.', ',') : Math.round(s)} s`
}

export const MIN_ANCHO = 0.6   // % del turno: lo que dura un instante también se ve
type Trozo = { izq: number; ancho: number }
const pct = (ms: number, de: number) => (100 * ms) / de

/** La cascada de un turno en porcentajes: cada barra en su sitio (sin salirse del turno), tu espera dentro de su barra, y
 *  las marcas del eje. La vista solo coloca: aquí se decide qué ocupa cuánto. */
export function geometriaCascada(c: Cascada) {
  const total = Math.max(1, c.total)
  const trozo = ([a, b]: Tramo): Trozo => ({ izq: pct(a, total), ancho: pct(b - a, total) })
  return {
    barras: c.barras.map((b) => {
      const ancho = Math.max(MIN_ANCHO, pct(b.ms, total))
      const esperas = b.ms <= 0 ? [] : c.esperas.flatMap(([x, y]) => {
        const i = Math.max(x, b.desde), f = Math.min(y, b.desde + b.ms)
        return f > i ? [{ izq: pct(i - b.desde, b.ms), ancho: pct(f - i, b.ms) }] : []
      })
      return { ...b, izq: Math.min(pct(b.desde, total), 100 - ancho), ancho, esperas }
    }),
    esperas: c.esperas.map(trozo), proveedor: c.proveedor.map(trozo), silencios: c.silencios.map(trozo),
    marcas: [0, 0.25, 0.5, 0.75, 1].map((f) => ({ pct: f * 100, texto: duracion(f * c.total) })),
  }
}

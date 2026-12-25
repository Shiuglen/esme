// Lo que eliges de esfuerzo, recordado (13-nov-2026): un nivel para siempre, uno por tipo de tarea, uno por carpeta, y
// lo que le cambiaste a mano a cada nivel. Gana lo más concreto: lo que pides en esta tarea, luego la carpeta, luego el
// tipo, luego lo de siempre, y si no hay nada, Auto. Se guarda en `<datos>/esfuerzo.json`.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { TIPOS, type TipoTarea } from '../taller/resultados'
import { ajustesValidos, eleccionValida, nivelValido, type Ajustes, type EleccionEsfuerzo, type NivelEsfuerzo } from './niveles'

export type Preferencias = {
  v: 1
  siempre?: EleccionEsfuerzo
  porTipo: Partial<Record<TipoTarea, EleccionEsfuerzo>>
  porCarpeta: Record<string, EleccionEsfuerzo>
  ajustes: Partial<Record<NivelEsfuerzo, Ajustes>>
}
export const VACIAS: Preferencias = { v: 1, porTipo: {}, porCarpeta: {}, ajustes: {} }
export const MAX_CARPETAS = 200

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {})
const tipoValido = (x: unknown): x is TipoTarea => typeof x === 'string' && (TIPOS as readonly string[]).includes(x)
const carpetaValida = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 4096 && !x.includes('\0')

/** Lo leído del disco, pieza a pieza: lo que no se entiende se ignora y lo demás queda. */
export function preferenciasValidas(x: unknown): Preferencias {
  const a = objeto(x)
  const out: Preferencias = { v: 1, porTipo: {}, porCarpeta: {}, ajustes: {} }
  if (eleccionValida(a.siempre)) out.siempre = a.siempre
  for (const [k, v] of Object.entries(objeto(a.porTipo))) if (tipoValido(k) && eleccionValida(v)) out.porTipo[k] = v
  for (const [k, v] of Object.entries(objeto(a.porCarpeta)).slice(0, MAX_CARPETAS)) if (carpetaValida(k) && eleccionValida(v)) out.porCarpeta[k] = v
  for (const [k, v] of Object.entries(objeto(a.ajustes))) {
    if (!nivelValido(k)) continue
    const aj = ajustesValidos(v)
    if (Object.keys(aj).length) out.ajustes[k] = aj
  }
  return out
}

export type DeDonde = 'pedida' | 'carpeta' | 'tipo' | 'siempre' | 'auto'
export function eleccionPara(p: Preferencias, o: { pedida?: EleccionEsfuerzo; carpeta: string | null; tipo: TipoTarea }): { eleccion: EleccionEsfuerzo; de: DeDonde } {
  if (o.pedida) return { eleccion: o.pedida, de: 'pedida' }
  const c = o.carpeta ? p.porCarpeta[o.carpeta] : undefined
  if (c) return { eleccion: c, de: 'carpeta' }
  const t = p.porTipo[o.tipo]
  if (t) return { eleccion: t, de: 'tipo' }
  if (p.siempre) return { eleccion: p.siempre, de: 'siempre' }
  return { eleccion: 'auto', de: 'auto' }
}

/** Un cambio: `eleccion: null` lo borra (vuelve a decidir lo de arriba); `ajustes: null`, deja el nivel como viene. */
export type Cambio =
  | { siempre: EleccionEsfuerzo | null }
  | { tipo: TipoTarea; eleccion: EleccionEsfuerzo | null }
  | { carpeta: string; eleccion: EleccionEsfuerzo | null }
  | { nivel: NivelEsfuerzo; ajustes: Ajustes | null }

export function cambioValido(x: unknown): Cambio | null {
  const a = objeto(x)
  const eleccion = (v: unknown) => (v === null ? null : eleccionValida(v) ? v : undefined)
  if ('siempre' in a) { const e = eleccion(a.siempre); return e === undefined ? null : { siempre: e } }
  if ('tipo' in a) { const e = eleccion(a.eleccion); return tipoValido(a.tipo) && e !== undefined ? { tipo: a.tipo, eleccion: e } : null }
  if ('carpeta' in a) { const e = eleccion(a.eleccion); return carpetaValida(a.carpeta) && e !== undefined ? { carpeta: a.carpeta, eleccion: e } : null }
  if ('nivel' in a && nivelValido(a.nivel)) return { nivel: a.nivel, ajustes: a.ajustes === null ? null : ajustesValidos(a.ajustes) }
  return null
}

export function aplicarCambio(p: Preferencias, c: Cambio): Preferencias {
  const out: Preferencias = { ...p, porTipo: { ...p.porTipo }, porCarpeta: { ...p.porCarpeta }, ajustes: { ...p.ajustes } }
  if ('siempre' in c) { if (c.siempre) out.siempre = c.siempre; else delete out.siempre }
  else if ('tipo' in c) { if (c.eleccion) out.porTipo[c.tipo] = c.eleccion; else delete out.porTipo[c.tipo] }
  else if ('carpeta' in c) {
    delete out.porCarpeta[c.carpeta]
    if (c.eleccion) out.porCarpeta[c.carpeta] = c.eleccion
    const ks = Object.keys(out.porCarpeta)
    for (const k of ks.slice(0, Math.max(0, ks.length - MAX_CARPETAS))) delete out.porCarpeta[k]   // se olvidan las más viejas
  } else if (c.ajustes && Object.keys(c.ajustes).length) out.ajustes[c.nivel] = c.ajustes
  else delete out.ajustes[c.nivel]
  return out
}

export function leerPreferencias(archivo: string): Preferencias {
  try { return existsSync(archivo) ? preferenciasValidas(JSON.parse(readFileSync(archivo, 'utf8'))) : VACIAS } catch { return VACIAS }
}
/** Escribe en otro fichero y lo cambia de nombre: un corte a mitad no deja el de antes roto. */
export function guardarPreferencias(archivo: string, p: Preferencias): void {
  mkdirSync(dirname(archivo), { recursive: true })
  const tmp = `${archivo}.tmp`
  writeFileSync(tmp, JSON.stringify(p, null, 2))
  renameSync(tmp, archivo)
}

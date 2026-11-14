// Las noches de Esme: si se mejora sola de noche, con qué IA, entre qué horas y cuánto corre, y lo que pasó cada noche.
//
// Vive en `<datos>/taller/nocturno.json`, junto al genoma y al archivo de variantes. Apagado hasta que la persona lo
// enciende. Lo que no se entiende del fichero vuelve a su valor de siempre: un fichero roto no enciende nada.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Informe } from './noche'

export type PreferenciasNoche = {
  encendido: boolean
  /** La IA con que se prueba («proveedor/modelo»), gratis o local. null: la primera gratis o local que haya. */
  ia: string | null
  /** Entre qué horas de tu reloj puede trabajar (de `desde` a `hasta`, que puede ser del día siguiente). */
  desde: number
  hasta: number
  /** Cuántas tareas corre como mucho cada noche, entre la que manda y la que prueba. */
  corridas: number
  /** La carpeta del repositorio de donde salen tus tareas de examen. null: se busca. */
  repo: string | null
}
export const PREFERENCIAS_NOCHE: Readonly<PreferenciasNoche> = { encendido: false, ia: null, desde: 1, hasta: 7, corridas: 20, repo: null }
export const MAX_CORRIDAS = 60
export const MAX_HISTORIA = 60

/** Algo que decirte cuando estés delante. `deshacer`: es una mejora, y el aviso lleva el gesto de deshacerla. */
export type AvisoNoche = { titulo: string; cuerpo?: string; urgente: boolean; deshacer?: boolean }
/** Lo que dijo una noche (cada cambio que juzgó o dejó a medias es una línea). */
export type NocheHecha = { noche: string; cuando: number; ia: string; resultado: Informe['resultado'] | 'fallo'; frase: string; corridas: number; variante?: string }
export type Guardado = {
  v: 1
  preferencias: PreferenciasNoche
  /** La noche en curso: cuántas tareas lleva corridas y si ya no da más de sí. */
  noche: { clave: string; corridas: number; cerrada: boolean } | null
  historia: NocheHecha[]
  /** Las IAs de las que ya se avisó que no dan para medir nada: con una vez basta. */
  sinVara: string[]
  /** Lo que pasó de noche y aún no se te ha dicho: se dice cuando vuelves, aunque Esme se haya cerrado entre medias. */
  porDecir: AvisoNoche | null
}

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const entero = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max
const texto = (x: unknown, max: number): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= max

const REGLAS: { [K in keyof PreferenciasNoche]: (x: unknown) => boolean } = {
  encendido: (x) => typeof x === 'boolean',
  ia: (x) => x === null || texto(x, 200),
  desde: (x) => entero(x, 0, 23),
  hasta: (x) => entero(x, 0, 23),
  corridas: (x) => entero(x, 1, MAX_CORRIDAS),
  repo: (x) => x === null || texto(x, 1000),
}
const CLAVES = Object.keys(REGLAS) as (keyof PreferenciasNoche)[]

function preferenciasDe(x: unknown): PreferenciasNoche {
  const out = { ...PREFERENCIAS_NOCHE }
  if (esObjeto(x)) for (const k of CLAVES) if (REGLAS[k](x[k])) (out as Record<string, unknown>)[k] = x[k]
  return out
}
const esAviso = (x: unknown): x is AvisoNoche => esObjeto(x) && typeof x.titulo === 'string' && (x.cuerpo === undefined || typeof x.cuerpo === 'string')
  && typeof x.urgente === 'boolean' && (x.deshacer === undefined || typeof x.deshacer === 'boolean')
const esHecha = (x: unknown): x is NocheHecha => esObjeto(x) && typeof x.noche === 'string' && typeof x.cuando === 'number' && typeof x.ia === 'string'
  && typeof x.resultado === 'string' && typeof x.frase === 'string' && typeof x.corridas === 'number'

/** Lo guardado, con lo que falte o no se entienda en su valor de siempre. */
export function leerGuardado(x: unknown): Guardado {
  const g = esObjeto(x) && x.v === 1 ? x : {}
  const n = g.noche
  return {
    v: 1,
    preferencias: preferenciasDe(g.preferencias),
    noche: esObjeto(n) && typeof n.clave === 'string' && entero(n.corridas, 0, 1e6) && typeof n.cerrada === 'boolean' ? { clave: n.clave, corridas: n.corridas, cerrada: n.cerrada } : null,
    historia: Array.isArray(g.historia) ? g.historia.filter(esHecha).slice(-MAX_HISTORIA) : [],
    sinVara: Array.isArray(g.sinVara) ? g.sinVara.filter((s): s is string => typeof s === 'string').slice(-50) : [],
    porDecir: esAviso(g.porDecir) ? g.porDecir : null,
  }
}

/** Un cambio que llega de la ventana: solo claves conocidas y valores válidos; vacío no es un cambio. */
export function validarCambioNoche(v: unknown): { ok: true; valor: Partial<PreferenciasNoche> } | { ok: false; error: string } {
  if (!esObjeto(v)) return { ok: false, error: 'Datos no válidos.' }
  const out: Partial<PreferenciasNoche> = {}
  for (const [k, x] of Object.entries(v)) {
    if (!(CLAVES as string[]).includes(k)) return { ok: false, error: `No conozco el ajuste «${k}».` }
    if (!REGLAS[k as keyof PreferenciasNoche](x)) return { ok: false, error: `«${String(x)}» no es un valor de «${k}».` }
    ;(out as Record<string, unknown>)[k] = x
  }
  if (!Object.keys(out).length) return { ok: false, error: 'No hay nada que cambiar.' }
  return { ok: true, valor: out }
}

const HORA = 3_600_000
const dos = (n: number) => String(n).padStart(2, '0')

/** ¿Es de noche para Esme? De `desde` a `hasta` en tu reloj; si son la misma hora, siempre. */
export function enVentana(ahora: number, p: Pick<PreferenciasNoche, 'desde' | 'hasta'>): boolean {
  const horas = (p.hasta - p.desde + 24) % 24 || 24
  return (new Date(ahora).getHours() - p.desde + 24) % 24 < horas
}

/** El nombre de la noche a la que pertenece un momento: el día en que empezó (a las 5 de la madrugada de una noche que
 *  empieza a las 23, sigue siendo la del día anterior). El tope de cada noche se lleva con este nombre. */
export function claveDeNoche(ahora: number, p: Pick<PreferenciasNoche, 'desde'>): string {
  const d = new Date(ahora - p.desde * HORA)
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`
}

export function leerNoche(fichero: string): Guardado {
  try { return leerGuardado(JSON.parse(readFileSync(fichero, 'utf8'))) } catch { return leerGuardado(null) }
}

/** Entero y de una vez (a un temporal y renombrando): un corte a mitad no deja medio fichero. */
export function guardarNoche(fichero: string, g: Guardado): void {
  mkdirSync(dirname(fichero), { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify(g, null, 1), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
}

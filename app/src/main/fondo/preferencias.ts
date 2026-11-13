// Cómo trabaja Esme sin ti: qué hace al cerrar su ventana, si arranca con el ordenador, si retoma sola lo que se cortó, si
// mantiene despierto el ordenador mientras trabaja y de qué te avisa. Se guarda en ajustes.json junto a lo demás que haya.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export type PreferenciasFondo = {
  /** Al cerrar la ventana: quedarse junto al reloj si hay algo pendiente (auto), siempre o nunca (salir). */
  alCerrar: 'auto' | 'siempre' | 'nunca'
  /** Arrancar al encender el ordenador, sin ventana: solo mientras haya algo programado o en marcha (auto), siempre o nunca. */
  conElOrdenador: 'auto' | 'siempre' | 'nunca'
  /** Lo que se cortó (Esme se cerró, se cayó o el ordenador se apagó) sigue solo donde iba, o te espera. */
  retomar: 'si' | 'no'
  /** Que el ordenador no se duerma mientras una tarea trabaja (la tapa cerrada sigue mandando: eso lo decide el sistema). */
  despierto: 'trabajando' | 'nunca'
  /** Avisos fuera de la ventana: todo (también lo que termina), solo lo que te necesita, o nada. */
  avisos: 'todo' | 'te-necesita' | 'nada'
}

export const PREFERENCIAS_FONDO: Readonly<PreferenciasFondo> = { alCerrar: 'auto', conElOrdenador: 'auto', retomar: 'si', despierto: 'trabajando', avisos: 'todo' }

const VALORES: { [K in keyof PreferenciasFondo]: readonly PreferenciasFondo[K][] } = {
  alCerrar: ['auto', 'siempre', 'nunca'],
  conElOrdenador: ['auto', 'siempre', 'nunca'],
  retomar: ['si', 'no'],
  despierto: ['trabajando', 'nunca'],
  avisos: ['todo', 'te-necesita', 'nada'],
}
const CLAVES = Object.keys(VALORES) as (keyof PreferenciasFondo)[]
const vale = <K extends keyof PreferenciasFondo>(k: K, v: unknown): v is PreferenciasFondo[K] => (VALORES[k] as readonly unknown[]).includes(v)

function leerFichero(fichero: string): Record<string, unknown> {
  try { const v = JSON.parse(readFileSync(fichero, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
}

/** Lo guardado, y lo que falte o no se entienda, con su valor de siempre. */
export function leerPreferenciasFondo(fichero: string): PreferenciasFondo {
  const f = leerFichero(fichero)
  const out = { ...PREFERENCIAS_FONDO }
  for (const k of CLAVES) if (vale(k, f[k])) (out as Record<string, unknown>)[k] = f[k]
  return out
}

/** Un cambio que llega de la ventana: solo claves conocidas y valores válidos; vacío no es un cambio. */
export function validarCambio(v: unknown): { ok: true; valor: Partial<PreferenciasFondo> } | { ok: false; error: string } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, error: 'Datos no válidos.' }
  const out: Partial<PreferenciasFondo> = {}
  for (const [k, x] of Object.entries(v)) {
    if (!(CLAVES as string[]).includes(k)) return { ok: false, error: `No conozco el ajuste «${k}».` }
    if (!vale(k as keyof PreferenciasFondo, x)) return { ok: false, error: `«${String(x)}» no es un valor de «${k}».` }
    ;(out as Record<string, unknown>)[k] = x
  }
  if (!Object.keys(out).length) return { ok: false, error: 'No hay nada que cambiar.' }
  return { ok: true, valor: out }
}

/** Guarda el cambio sin tocar lo demás de ajustes.json (la cuenta y otros guardan ahí lo suyo). Se escribe a un temporal y se
 *  renombra: un cierre a medias no deja el fichero roto. */
export function guardarPreferenciasFondo(fichero: string, cambio: Partial<PreferenciasFondo>): PreferenciasFondo {
  const previo = leerFichero(fichero)
  mkdirSync(dirname(fichero), { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify({ ...previo, ...cambio }), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
  return leerPreferenciasFondo(fichero)
}

// Lo que el instinto guarda en `<datos>/instinto/` además del libro del examen: sus ajustes (a qué servidores locales
// de modelos de decisión pregunta) y la sal con la que sella las huellas. Sin Electron: ipc.ts pone la carpeta.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseLocal } from './sistema-uno'
import type { AjustesInstinto, Servidor } from './tipos'

export type { AjustesInstinto, Servidor } from './tipos'
export const MAX_SERVIDORES = 4
const MODELO = /^[A-Za-z0-9_][A-Za-z0-9_.:/@-]{0,159}$/
const objeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** Los ajustes, limpios: solo servidores de tu ordenador con un nombre de modelo, sin repetir y con tope. */
export function ajustesLimpios(x: unknown): AjustesInstinto {
  const vistos = new Set<string>(), servidores: Servidor[] = []
  for (const s of objeto(x) && Array.isArray(x.servidores) ? x.servidores : []) {
    const url = objeto(s) ? baseLocal(s.url) : null
    if (!url || !objeto(s) || typeof s.modelo !== 'string' || !MODELO.test(s.modelo) || vistos.has(`${url}|${s.modelo}`)) continue
    vistos.add(`${url}|${s.modelo}`)
    servidores.push({ url, modelo: s.modelo })
    if (servidores.length >= MAX_SERVIDORES) break
  }
  return { servidores }
}

export function leerAjustes(dir: string): AjustesInstinto {
  try { return ajustesLimpios(JSON.parse(readFileSync(join(dir, 'ajustes.json'), 'utf8'))) } catch { return { servidores: [] } }
}

/** Guarda los ajustes ya limpios y los devuelve. Si no puede escribir, lanza: quien ajusta tiene que saberlo. */
export function guardarAjustes(dir: string, x: unknown): AjustesInstinto {
  const limpios = ajustesLimpios(x)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'ajustes.json'), `${JSON.stringify(limpios, null, 2)}\n`, { mode: 0o600 })
  return limpios
}

/** La sal de esta instalación (32 bytes en `<dir>/sal`, solo para ti). Si no hay disco, una de usar y tirar: la
 *  costumbre no recordará de un arranque a otro, pero nada se rompe. */
export function salDe(dir: string): Buffer {
  const fichero = join(dir, 'sal')
  try { const s = readFileSync(fichero); if (s.length >= 16) return s } catch { /* aún no hay */ }
  const nueva = randomBytes(32)
  try { mkdirSync(dir, { recursive: true }); writeFileSync(fichero, nueva, { mode: 0o600 }) } catch { /* sin disco */ }
  return nueva
}

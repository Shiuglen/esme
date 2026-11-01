// Claves de IA cifradas con el llavero del sistema (safeStorage). Nunca salen del proceso main.
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProviderId } from './providers'

// además de los proveedores: la clave de Brave (buscar) y las de cada herramienta conectada (mcp:<herramienta>:<variable>);
// «cuenta» es la sesión de tu cuenta de Esme (el token de refresco del Faro; el de acceso nunca se guarda), y solo cuando
// secure(): sin un llavero de verdad la sesión vive en memoria, y la que dejara aquí una versión anterior sale en cuanto se
// rota (cuenta/cuenta.ts, guardadoDeSesion)
export type IdClave = ProviderId | 'brave' | 'mente' | 'equipo' | 'cuenta' | `mcp:${string}`
const file = () => join(app.getPath('userData'), 'keys.json')
/** keys.json tal cual; `null` si está roto (por ejemplo, truncado por un corte a mitad de escribirlo). Así, quien solo lee
 *  ve un llavero vacío y no tumba a nadie (ni el arranque de Esme), y quien escribe no lo pisa: lo que hay dentro quizá se
 *  pueda recuperar a mano. */
const leer = (): Record<string, string> | null => {
  try {
    if (!existsSync(file())) return {}
    const x: unknown = JSON.parse(readFileSync(file(), 'utf8'))
    return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, string>) : null
  } catch { return null }
}
const load = (): Record<string, string> => leer() ?? {}
const ROTO = 'keys.json está roto y no se puede leer: para no perder lo que hay dentro, no se escribe encima. Apártalo (o arréglalo) y vuelve a guardar la clave.'

export const keys = {
  backend(): string {
    try { return (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.() ?? 'desconocido' } catch { return 'desconocido' }
  },
  /** true si el cifrado es real (no el modo texto plano de Linux sin llavero) */
  secure(): boolean { return safeStorage.isEncryptionAvailable() && keys.backend() !== 'basic_text' },
  has(id: IdClave) { return id in load() },
  get(id: IdClave): string | undefined {
    const v = load()[id]
    return v ? safeStorage.decryptString(Buffer.from(v, 'base64')) : undefined
  },
  set(id: IdClave, value: string) {
    const all = leer()
    if (!all) throw new Error(ROTO)
    all[id] = safeStorage.encryptString(value).toString('base64'); writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
  },
  /** En un keys.json roto no hay nada que se pueda quitar sin perder lo demás: no lanza y no lo toca. */
  remove(id: IdClave) { const all = leer(); if (!all) return; delete all[id]; writeFileSync(file(), JSON.stringify(all), { mode: 0o600 }) },
}

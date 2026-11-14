// Claves de IA cifradas con el llavero del sistema (safeStorage). Nunca salen del proceso main.
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProviderId } from './providers'

// además de los proveedores: la clave de Brave (buscar) y las de cada herramienta conectada (mcp:<herramienta>:<variable>);
// «telegram» es el token de tu bot (mensajeria/: nunca en un fichero plano); «cuenta» es la sesión de tu cuenta de Esme (el token de refresco del Faro; el de acceso nunca se guarda), y solo cuando
// secure(): sin un llavero de verdad la sesión vive en memoria, y la que dejara aquí una versión anterior sale en cuanto se
// rota (cuenta/cuenta.ts, guardadoDeSesion)
// las del enchufe universal (enchufe/conexiones.ts, llaveDe): md:<proveedor de models.dev>, local:<servidor>, propia:<la tuya>
export type IdClave = ProviderId | 'brave' | 'mente' | 'equipo' | 'cuenta' | 'telegram' | `mcp:${string}` | `md:${string}` | `local:${string}` | `propia:${string}` | `donde:${string}`
const file = () => join(app.getPath('userData'), 'keys.json')
// Un keys.json que no se puede leer no tumba a nadie: se aparta tal cual (keys.json.roto-<fecha>, para no perder nada)
// y se sigue con el llavero vacío. Antes un JSON roto hacía lanzar a toda lectura de claves, también al arrancar.
const load = (): Record<string, string> => {
  if (!existsSync(file())) return {}
  try {
    const datos: unknown = JSON.parse(readFileSync(file(), 'utf8'))
    if (datos && typeof datos === 'object' && !Array.isArray(datos)) return datos as Record<string, string>
    throw new Error('no es un objeto')
  } catch (e) {
    const apartado = `${file()}.roto-${new Date().toISOString().replace(/[:.]/g, '-')}`
    try { renameSync(file(), apartado) } catch { /* si ni se puede apartar, al menos no se lanza */ }
    console.error(`[llavero] keys.json no se podía leer (${e instanceof Error ? e.message : e}); se apartó en ${apartado}`)
    return {}
  }
}

// En un Linux sin llavero del sistema (sin gnome-keyring ni kwallet: i3, sway, un servidor, una sesión sin D-Bus) Electron
// elige `basic_text` y no cifra nada hasta que se le pide: encryptString lanzaba «Encryption is not available» y eso
// tumbaba el arranque. Ahí se pide el modo de texto plano de Electron (lo que hace Chromium en el mismo caso): las claves
// se guardan, y secure() sigue diciendo que el cifrado no es real para que la app lo cuente. En Windows y macOS no hace nada.
const asegurarCifrado = () => {
  if (safeStorage.isEncryptionAvailable() || keys.backend() !== 'basic_text') return
  ;(safeStorage as unknown as { setUsePlainTextEncryption?: (v: boolean) => void }).setUsePlainTextEncryption?.(true)
}

// Lo que se guardó en el modo de texto plano (Linux sin llavero: «v10», ofuscado con una clave conocida) se vuelve a guardar
// cifrado con el llavero la primera vez que se lee con uno de verdad («v11»). Si no, una clave guardada en una sesión sin
// llavero se quedaba así para siempre. Solo en Linux: en Windows y macOS «v10» es el cifrado de verdad.
const LLAVEROS_LINUX = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'])
function reforzar(id: IdClave, guardado: string, claro: string) {
  if (!LLAVEROS_LINUX.has(keys.backend()) || !safeStorage.isEncryptionAvailable()) return
  if (Buffer.from(guardado, 'base64').subarray(0, 3).toString('latin1') !== 'v10') return
  try {
    const nuevo = safeStorage.encryptString(claro)
    if (nuevo.subarray(0, 3).toString('latin1') !== 'v11') return
    const all = load(); all[id] = nuevo.toString('base64'); writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
  } catch { /* reforzar nunca impide leer la clave */ }
}

export const keys = {
  backend(): string {
    try { return (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.() ?? 'desconocido' } catch { return 'desconocido' }
  },
  /** true si el cifrado es real (no el modo texto plano de Linux sin llavero) */
  secure(): boolean { return safeStorage.isEncryptionAvailable() && keys.backend() !== 'basic_text' },
  has(id: IdClave) { return id in load() },
  /** Los nombres de lo guardado (nunca su valor): para ver muchas conexiones con una sola lectura. */
  guardadas(): string[] { return Object.keys(load()) },
  get(id: IdClave): string | undefined {
    const v = load()[id]
    if (!v) return undefined
    asegurarCifrado()
    // una clave cifrada con otro llavero (otro escritorio, otro equipo) ya no se puede leer: cuenta como ausente
    try {
      const claro = safeStorage.decryptString(Buffer.from(v, 'base64'))
      reforzar(id, v, claro)
      return claro
    } catch (e) {
      console.error(`[llavero] la clave «${id.startsWith('mcp:') ? 'mcp' : id}» no se pudo descifrar: ${e instanceof Error ? e.message : e}`)
      return undefined
    }
  },
  set(id: IdClave, value: string) {
    asegurarCifrado()
    const all = load(); all[id] = safeStorage.encryptString(value).toString('base64'); writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
  },
  remove(id: IdClave) { const all = load(); delete all[id]; writeFileSync(file(), JSON.stringify(all), { mode: 0o600 }) },
}

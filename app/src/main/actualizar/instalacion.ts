// Esta instalación, como la ve el Faro (spec 2026-10-31-esme-dev-y-faro §3 y §5.3): un id aleatorio que nace la primera
// vez y no dice nada de ti (sirve para contar instalaciones activas y para que la salida gradual te deje siempre del
// mismo lado), y el sistema con el nombre que usan los manifiestos. Nada más: ni tu nombre ni tu equipo.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Sistema } from './manifiesto'

/** El id de la instalación que vive en esta carpeta de datos (instalacion.json): se crea una vez y no cambia. */
export function instalacionDe(carpetaDatos: string): string {
  const fichero = join(carpetaDatos, 'instalacion.json')
  try {
    const id = (JSON.parse(readFileSync(fichero, 'utf8')) as { id?: unknown }).id
    if (typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)) return id
  } catch { /* primera vez, o el fichero se rompió: nace otro */ }
  const id = randomBytes(16).toString('hex')
  mkdirSync(carpetaDatos, { recursive: true })
  writeFileSync(`${fichero}.tmp`, JSON.stringify({ id, creada: new Date().toISOString() }), { mode: 0o600 })
  renameSync(`${fichero}.tmp`, fichero)
  return id
}

/** El sistema con el nombre de los manifiestos, o null si todavía no hay versiones para él. */
export function sistemaDe(plataforma: NodeJS.Platform, arquitectura: string): Sistema | null {
  if (plataforma === 'linux' && (arquitectura === 'x64' || arquitectura === 'arm64')) return `linux-${arquitectura}`
  if (plataforma === 'win32' && arquitectura === 'x64') return 'win-x64'
  if (plataforma === 'darwin' && (arquitectura === 'x64' || arquitectura === 'arm64')) return `mac-${arquitectura}`
  return null
}

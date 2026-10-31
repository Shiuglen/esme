// Lo que lee electron-updater (proveedor «generic»): latest.yml (Windows), latest-linux.yml, latest-linux-arm64.yml y
// latest-mac.yml. Se genera de la misma versión que /v1/actualizaciones elige para esa instalación, así que la app
// puede comparar el sha512 de aquí con el del manifiesto firmado antes de descargar nada.
import type { Sistema } from '../nucleo/manifiesto.ts'
import type { Fichero, Version } from './versiones.ts'

export const SISTEMAS_DE_YML: Record<string, Sistema[]> = {
  'latest.yml': ['win-x64'],
  'latest-linux.yml': ['linux-x64'],
  'latest-linux-arm64.yml': ['linux-arm64'],
  'latest-mac.yml': ['mac-arm64', 'mac-x64'],
}

export const urlFichero = (v: Version, nombre: string) => `f/${encodeURIComponent(v.version)}/${encodeURIComponent(nombre)}`

/** El yml de una versión para unos sistemas, o null si no tiene ficheros para ellos. Cadenas entre comillas JSON
 *  (son YAML válido y no hay forma de que un nombre rompa el formato). */
export function yml(v: Version, ficheros: Fichero[], sistemas: Sistema[]): string | null {
  const fs = ficheros.filter((f) => sistemas.includes(f.sistema) && f.recibido)
  if (!fs.length) return null
  const q = JSON.stringify
  const lineas = [`version: ${q(v.version)}`, 'files:']
  for (const f of fs) lineas.push(`  - url: ${q(urlFichero(v, f.nombre))}`, `    sha512: ${q(f.sha512)}`, `    size: ${f.tamano}`)
  lineas.push(`path: ${q(urlFichero(v, fs[0].nombre))}`, `sha512: ${q(fs[0].sha512)}`, `releaseDate: ${q(new Date(v.publicada_en ?? v.creada_en).toISOString())}`)
  return `${lineas.join('\n')}\n`
}

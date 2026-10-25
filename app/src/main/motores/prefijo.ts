// El sitio propio de los motores. Esme instala los motores del registro en una carpeta suya y no en el npm global
// de la versión de Node que esté activa: con mise o nvm, cambiar de Node cambia de carpeta global y los motores
// «desaparecen» sin avisar (medido el 24-oct: al subir a Node 26 se fue Qwen Code, que el 20-oct estaba en 0.25.3).
// En su carpeta sobreviven a cualquier cambio de Node; la detección y el puente miran ahí primero.
import { join } from 'node:path'

export const prefijoMotores = (datos: string) => join(datos, 'motores', 'npm')

/** Dónde deja npm los ejecutables de un prefijo: `bin/` en Linux y macOS, la raíz en Windows. */
export const binDePrefijo = (prefijo: string, plataforma: NodeJS.Platform = process.platform) =>
  plataforma === 'win32' ? prefijo : join(prefijo, 'bin')

/** El nombre de un paquete sin su versión (`@a/b@1.2.3` → `@a/b`). */
export const sinVersion = (paquete: string) => paquete.replace(/(?<=.)@[^@/]*$/, '')

/** Los argumentos de npm para instalar un motor en su prefijo. Solo se permite el script de instalación del propio
 *  paquete (el que elegiste instalar); los de sus dependencias siguen bloqueados, como npm hace por defecto. */
export function argsInstalar(paquete: string, prefijo: string): string[] {
  return ['install', '-g', '--prefix', prefijo, '--no-audit', '--no-fund', `--allow-scripts=${sinVersion(paquete)}`, paquete]
}

/** El PATH con la carpeta de los motores de Esme delante (una sola vez): lo de Esme se encuentra primero y no se
 *  pierde nada de lo que ya había. */
export function pathConPrefijo(pathEnv: string | undefined, prefijo: string, plataforma: NodeJS.Platform = process.platform): string {
  const sep = plataforma === 'win32' ? ';' : ':'
  const bin = binDePrefijo(prefijo, plataforma)
  return [bin, ...(pathEnv ?? '').split(sep).filter((d) => d && d !== bin)].join(sep)
}

// Dónde vive cada cosa de Esme. En desarrollo, todo en el repositorio local (~/esme, su .venv y su mente). Instalada, el cerebro
// viaja dentro de la app (resources/cerebro: un Python autónomo y sus paquetes aparte) y la memoria vive en la carpeta de
// datos del sistema. DAIMON_ROOT y DAIMON_HOME mandan si los pones. Ver docs/superpowers/specs/2026-10-18-versiones.md.
// Esme Dev (spec 2026-10-31-esme-dev-y-faro) nunca toca la mente de verdad: desde el código usa ~/esme/data/mente_dev
// e instalada la de su propia carpeta de datos; DAIMON_HOME (que apunta a la de verdad) no la mueve, ESME_DEV_HOME sí.
import { join, resolve } from 'node:path'
import { EDICIONES, type Edicion } from './edicion'

export type Rutas = { python: string; extraPython: string | null; mente: string; cwdTerminal: string }

export function rutasDe(o: { empaquetada: boolean; plataforma: NodeJS.Platform; home: string; userData: string; resources: string; env: Record<string, string | undefined>; edicion?: Edicion }): Rutas {
  const win = o.plataforma === 'win32'
  const dev = o.edicion === 'esme-dev'
  const menteElegida = dev ? o.env.ESME_DEV_HOME : o.env.DAIMON_HOME
  if (!o.empaquetada || o.env.DAIMON_ROOT) {
    const raiz = resolve(o.env.DAIMON_ROOT ?? join(o.home, 'esme'))
    return {
      python: win ? join(raiz, '.venv', 'Scripts', 'python.exe') : join(raiz, '.venv', 'bin', 'python3'),
      extraPython: null,
      mente: resolve(menteElegida ?? join(raiz, 'data', EDICIONES[o.edicion ?? 'esme'].menteDesarrollo)),
      cwdTerminal: raiz,
    }
  }
  const cerebro = join(o.resources, 'cerebro')
  return {
    python: win ? join(cerebro, 'python', 'python.exe') : join(cerebro, 'python', 'bin', 'python3'),
    extraPython: join(cerebro, 'paquetes'),
    mente: menteElegida ? resolve(menteElegida) : join(o.userData, 'mente'),
    cwdTerminal: o.home,
  }
}

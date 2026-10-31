// En macOS, electron-updater instala con Squirrel.Mac, y Squirrel solo acepta la versión nueva si va firmada igual que
// la que corre: con un Developer ID de Apple. Las versiones que salen de Actions van sin firmar (o con firma ad hoc en
// Apple Silicon), y con ellas la descarga acabaría en un error de Squirrel que nadie entiende. Así que se mira antes,
// una vez al arrancar, y si la app no va firmada para actualizarse sola, la nueva se ofrece desde la web del Faro.
import { execFile } from 'node:child_process'

export const MOTIVO_MAC = 'Esta Esme de macOS aún no va firmada por Apple, y sin esa firma macOS no deja que se actualice sola. Descarga la nueva desde la web: tus datos se quedan donde están.'

/** Lo que dice `codesign -dv --verbose=2`: ¿firma de un Developer ID (y no ad hoc)? Se miran las líneas enteras. */
export function firmadaParaActualizar(salida: string): boolean {
  return /^Authority=Developer ID Application: /m.test(salida) && !/^Signature=adhoc$/m.test(salida)
}

/** «/Applications/Esme.app/Contents/MacOS/Esme» → «/Applications/Esme.app»; null si no corre desde un paquete .app. */
export function paqueteDe(ejecutable: string): string | null {
  const m = /^(.+?\.app)\/Contents\/MacOS\/[^/]+$/.exec(ejecutable)
  return m ? m[1] : null
}

/** Por qué esta Esme se actualiza desde la web, o null si macOS la deja instalarse sola. Si no se puede comprobar, web. */
export async function motivoWebMac(ejecutable: string, correr: (paquete: string) => Promise<string> = codesign): Promise<string | null> {
  const paquete = paqueteDe(ejecutable)
  if (!paquete) return MOTIVO_MAC
  try { return firmadaParaActualizar(await correr(paquete)) ? null : MOTIVO_MAC } catch { return MOTIVO_MAC }
}

/** `codesign` cuenta la firma por stderr, y sale con error si no hay ninguna: lo que importa es lo que escribió. */
function codesign(paquete: string): Promise<string> {
  return new Promise((ok) => {
    execFile('/usr/bin/codesign', ['-dv', '--verbose=2', paquete], { timeout: 10_000 }, (_e, stdout, stderr) => ok(`${stdout}\n${stderr}`))
  })
}

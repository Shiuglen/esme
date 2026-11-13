// electron-updater, adaptado a lo que pide el Faro (spec 2026-10-31-esme-dev-y-faro §5.4). Aquí no se decide nada: lee
// el feed, descarga y reinicia. Quién decide si lo ofrecido vale es actualizar.ts (la firma y el sha512 del manifiesto,
// comprobados ANTES de descargar). Por eso electron-updater no hace nada por su cuenta: ni busca, ni descarga, ni va
// hacia atrás, ni baja trozos sueltos (la descarga diferencial se fía de un blockmap que nadie ha firmado). Instalar al
// salir solo cuando actualizar.ts lo pide (`alSalir`), con lo descargado ya comprobado contra el manifiesto firmado.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { InfoFeed } from './decidir'
import type { Motor } from './actualizar'

/** Lo que se usa de `autoUpdater` (así se prueba con uno de mentira y no hace falta Electron). */
export interface AutoUpdaterComo {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowDowngrade: boolean
  disableDifferentialDownload: boolean
  disableWebInstaller: boolean
  logger: { info(m?: unknown): void; warn(m?: unknown): void; error(m?: unknown): void; debug?(m: string): void } | null
  requestHeaders: Record<string, string> | null
  updateConfigPath: string | null
  setFeedURL(o: { provider: 'generic'; url: string }): void
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: unknown } | null>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(silencioso?: boolean, abrirDespues?: boolean): void
  on(evento: 'download-progress', f: (p: { percent: number }) => void): unknown
  on(evento: 'error', f: (e: Error) => void): unknown
  removeListener(evento: 'download-progress', f: (p: { percent: number }) => void): unknown
  removeListener(evento: 'error', f: (e: Error) => void): unknown
}

// Nunca lleva cabeceras ni tokens: lo que electron-updater cuenta va a la consola sin datos de nadie.
const registro = {
  info: (m?: unknown) => console.log('[actualizar]', String(m ?? '')),
  warn: (m?: unknown) => console.warn('[actualizar]', String(m ?? '')),
  error: (m?: unknown) => console.error('[actualizar]', m instanceof Error ? m.message : String(m ?? '')),
}

export function motorDe(au: AutoUpdaterComo, o: { carpeta: string; cache: string }): Motor {
  au.autoDownload = false
  au.autoInstallOnAppQuit = false
  au.allowDowngrade = false
  au.disableDifferentialDownload = true
  au.disableWebInstaller = true
  au.logger = registro

  return {
    async buscar({ url, cabeceras }) {
      // electron-updater necesita su app-update.yml (de ahí saca dónde guardar las descargas). Se escribe el nuestro, con
      // el feed del Faro: la app no lleva uno dentro porque la dirección del Faro cambia sin reinstalar.
      mkdirSync(o.carpeta, { recursive: true })
      const ruta = join(o.carpeta, 'app-update.yml')
      writeFileSync(ruta, `provider: generic\nurl: ${JSON.stringify(url)}\nupdaterCacheDirName: ${JSON.stringify(o.cache)}\n`, { mode: 0o600 })
      au.updateConfigPath = ruta
      // Después de la ruta: poner la ruta no toca el feed, pero el feed es lo que manda en esta búsqueda.
      au.setFeedURL({ provider: 'generic', url })
      au.requestHeaders = { ...cabeceras }
      const r = await au.checkForUpdates()
      if (!r) return null
      const info = r.updateInfo as InfoFeed
      if (!r.isUpdateAvailable) throw new Error(`el feed ofrece ${info?.version ?? 'una versión'} y no es más nueva que la tuya`)
      return info
    },

    async descargar({ cabeceras, alProgreso }) {
      // Las cabeceras de ahora (el token de acceso puede haberse renovado desde que se buscó).
      au.requestHeaders = { ...cabeceras }
      const oyente = (p: { percent: number }) => { try { alProgreso(p.percent) } catch { /* quien escucha no rompe la descarga */ } }
      au.on('download-progress', oyente)
      try { await au.downloadUpdate() } finally { au.removeListener('download-progress', oyente) }
    },

    // En silencio y relanzando: el instalador de Windows (asistido, oneClick: false) no enseña sus páginas en una
    // actualización, la AppImage se cambia sin preguntar y la nueva se abre sola. Un .deb pide la contraseña igual.
    // Si no puede instalar (no deja borrar la AppImage vieja, por ejemplo), electron-updater no lanza: lo emite como
    // «error» y vuelve con la app abierta. Se escucha mientras dura la llamada, para que quien llama lo sepa.
    instalar() {
      const fallos: Error[] = []
      const oyente = (e: Error) => { fallos.push(e) }
      au.on('error', oyente)
      try { au.quitAndInstall(true, true) } finally { au.removeListener('error', oyente) }
      if (fallos.length) throw fallos[0]
    },

    alSalir(si) { au.autoInstallOnAppQuit = si },
  }
}

/** Carga electron-updater solo cuando hace falta (y solo empaquetada: sin empaquetar no hay nada que instalar). */
export async function cargarMotor(o: { carpeta: string; cache: string }): Promise<Motor> {
  const mod = (await import('electron-updater')) as unknown as { autoUpdater?: AutoUpdaterComo; default?: { autoUpdater?: AutoUpdaterComo } }
  const au = mod.autoUpdater ?? mod.default?.autoUpdater
  if (!au) throw new Error('electron-updater no trae autoUpdater')
  return motorDe(au, o)
}

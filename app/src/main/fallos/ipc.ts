// El informe de fallos en la app: conecta el envío (Faro, cuenta e instalación), cuenta lo que pasó mientras Esme no
// estaba (volcados nativos, un arranque que no llegó a sano) y abre la puerta a la ventana. La ventana ve la lista, el
// JSON exacto que saldría y el modo; nunca un token.
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { instalacionDe } from '../actualizar/instalacion'
import { cuentaActiva, faroActual } from '../cuenta/ipc'
import { ARRANQUE, deLaVentana, ritmo } from './fuentes'
import { alCambiarFallos, anotarFallo, carpetaRegistro, conectarEnvio, informeDeFallos, revisarVolcados } from './recogida'

const SANO_TRAS_CARGAR_MS = 60_000
const SANO_SIN_VENTANA_MS = 120_000
const marca = () => join(carpetaRegistro(), 'arranque.json')

/** Esme ya arrancó bien: la marca del arranque se quita. Si la siguiente vez sigue ahí, esta no llegó a sana. */
export function marcarSano() { try { rmSync(marca(), { force: true }) } catch {} }

function revisarArranque() {
  try {
    if (existsSync(marca())) {
      let version = ''
      try { version = String((JSON.parse(readFileSync(marca(), 'utf8')) as { version?: unknown }).version ?? '') } catch {}
      // Solo si fue esta misma versión: la de antes de actualizar ya no es la que corre.
      if (!version || version === app.getVersion()) anotarFallo(ARRANQUE)
    }
    mkdirSync(carpetaRegistro(), { recursive: true })
    writeFileSync(marca(), JSON.stringify({ version: app.getVersion(), desde: new Date().toISOString() }), { mode: 0o600 })
  } catch { /* sin disco no hay marca */ }
  let sano = false
  const listo = () => { if (!sano) { sano = true; marcarSano() } }
  // Sana: un minuto vivo después de cargar una ventana; sin ventana (arrancó junto al reloj), a los dos minutos.
  app.on('browser-window-created', (_e, w) => { w.webContents.once('did-finish-load', () => { setTimeout(listo, SANO_TRAS_CARGAR_MS).unref() }) })
  for (const w of BrowserWindow.getAllWindows()) w.webContents.once('did-finish-load', () => { setTimeout(listo, SANO_TRAS_CARGAR_MS).unref() })
  setTimeout(listo, SANO_SIN_VENTANA_MS).unref()
  // Salir a propósito no es caerse.
  app.on('will-quit', listo)
}

export function registerFallos() {
  conectarEnvio({
    faro: () => faroActual().url,
    token: async () => (await cuentaActiva()?.token()) ?? null,
    instalacion: () => instalacionDe(app.getPath('userData')),
  })
  const f = informeDeFallos()
  alCambiarFallos((v) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('fallos:cambio', v) })
  revisarArranque()
  revisarVolcados()

  ipcMain.handle('fallos:vista', () => f.vista())
  ipcMain.handle('fallos:enviar', () => f.enviar())
  ipcMain.handle('fallos:modo', (_e, m: unknown) => f.ponerModo(m))
  ipcMain.handle('fallos:avisoVisto', () => { f.avisoVisto(); return f.vista() })
  ipcMain.handle('fallos:borrar', () => { f.borrar(); return f.vista() })
  ipcMain.handle('fallos:carpeta', async () => {
    try { mkdirSync(carpetaRegistro(), { recursive: true }) } catch {}
    const error = await shell.openPath(carpetaRegistro())
    return error ? { ok: false as const, error } : { ok: true as const }
  })
  // Lo que falla en la ventana: con tope de ritmo por ventana (un error en cada fotograma no puede inundar nada).
  const ritmos = new Map<number, () => boolean>()
  ipcMain.on('fallos:anotar', (e, x: unknown) => {
    const id = e.sender.id
    if (!ritmos.has(id)) { ritmos.set(id, ritmo(30, 60_000)); e.sender.once('destroyed', () => ritmos.delete(id)) }
    if (!ritmos.get(id)!()) return
    const entrada = deLaVentana(x)
    if (entrada) anotarFallo(entrada)
  })
}

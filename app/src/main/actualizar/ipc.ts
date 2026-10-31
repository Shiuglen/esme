// Las actualizaciones en la app: preguntar al Faro al arrancar (un rato después) y cada 6 h, descargar cuando lo pides y
// reiniciar solo cuando lo pides y tu equipo no está trabajando. La ventana ve estados y notas; nunca un token.
import { app, BrowserWindow, ipcMain } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CLAVES_VERSIONES } from '../claves'
import { alCambiarCuenta, cuentaActiva, faroActual } from '../cuenta/ipc'
import type { Edicion } from '../edicion'
import { tareasVivas } from '../ipc-taller'
import { crearActualizar, type DatosGuardados, type Motor } from './actualizar'
import { cargarMotor } from './actualizador'
import { motivoWebMac } from './firma-mac'
import { instalacionDe, sistemaDe } from './instalacion'

const PRIMERA_MS = 30_000
const CADA_MS = 6 * 60 * 60 * 1000

function guardadoEn(fichero: string) {
  return {
    leer(): DatosGuardados {
      try { return existsSync(fichero) ? JSON.parse(readFileSync(fichero, 'utf8')) as DatosGuardados : {} } catch { return {} }
    },
    guardar(d: DatosGuardados) { writeFileSync(fichero, JSON.stringify(d, null, 2), { mode: 0o600 }) },
  }
}

export function registerActualizar(o: { edicion: Edicion }) {
  const datos = app.getPath('userData')
  // electron-updater se carga la primera vez que hace falta, y solo empaquetada. Si la carga falla, se reintenta la próxima.
  let motor: Promise<Motor> | null = null
  const cargar = (): Promise<Motor | null> => {
    if (!app.isPackaged) return Promise.resolve(null)
    motor ??= cargarMotor({ carpeta: join(datos, 'actualizar'), cache: `${o.edicion}-actualizaciones` }).catch((e) => { motor = null; throw e })
    return motor
  }
  // En macOS, una vez al arrancar: si la app no va firmada para que Squirrel la instale, la nueva se baja desde la web.
  let web: string | null = null
  const comprobada = process.platform === 'darwin' && app.isPackaged
    ? motivoWebMac(process.execPath).then((m) => { web = m })
    : Promise.resolve()
  const act = crearActualizar({
    edicion: o.edicion, version: app.getVersion(), sistema: sistemaDe(process.platform, process.arch), instalable: app.isPackaged,
    llaves: () => CLAVES_VERSIONES, faro: () => faroActual().url, http: fetch,
    token: async () => (await cuentaActiva()?.token()) ?? null,
    yo: () => cuentaActiva()?.yo() ?? null,
    instalacion: () => instalacionDe(datos),
    guardado: guardadoEn(join(datos, 'actualizar.json')),
    motor: cargar,
    taller: tareasVivas,
    alCambiar: (e) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('actualizar:cambio', e) },
    porLaWeb: () => web,
  })
  alCambiarCuenta(() => { act.cuentaCambio() })

  ipcMain.handle('actualizar:estado', () => act.estado())
  ipcMain.handle('actualizar:buscar', async () => { await comprobada; return act.buscar() })
  ipcMain.handle('actualizar:descargar', async () => { await comprobada; return act.descargar() })
  ipcMain.handle('actualizar:instalar', () => act.instalar())
  ipcMain.handle('actualizar:canal', () => act.canal())
  ipcMain.handle('actualizar:ponerCanal', (_e, c: unknown) => act.ponerCanal(c))

  // Sin llave de versiones (una compilación sin publicar) no se pregunta a nadie: no hay nada que se pueda comprobar.
  if (!CLAVES_VERSIONES.length) return
  const mirar = () => { void act.buscar() }
  setTimeout(mirar, PRIMERA_MS).unref()
  setInterval(mirar, CADA_MS).unref()
}

// Las actualizaciones en la app: preguntar al Faro al arrancar (un rato después), cada 6 h y al despertar el ordenador;
// lo firmado se baja solo y se instala solo en un rato en que nadie usa Esme, o al salir (sola.ts). En «preguntar»,
// nada se baja ni se reinicia sin que lo pidas, y nunca con tu equipo trabajando. La ventana ve estados y notas; nunca
// un token.
import { app, BrowserWindow, ipcMain, powerMonitor } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CLAVES_VERSIONES } from '../claves'
import { alCambiarCuenta, cuentaActiva, faroActual } from '../cuenta/ipc'
import type { Edicion } from '../edicion'
import { pendienteTaller, tareasVivas } from '../ipc-taller'
import { crearActualizar, type DatosGuardados, type Motor } from './actualizar'
import { cargarMotor } from './actualizador'
import { motivoWebMac } from './firma-mac'
import { instalacionDe, sistemaDe } from './instalacion'
import { anotarHecha, formaDeInstalar, leerAlArrancar, pedirRelanzar, QUIETO_S, tomarRelanzar, type AlArrancar } from './sola'

const PRIMERA_MS = 30_000
const CADA_MS = 6 * 60 * 60 * 1000
/** Cada cuánto se mira si es buen momento para instalar lo descargado (solo hace algo con una versión lista). */
const MOMENTO_MS = 5 * 60 * 1000
/** Al despertar el ordenador se vuelve a preguntar, si la última vez fue hace más de esto. */
const DESPERTAR_MS = 60 * 60 * 1000

/** Lo que electron-builder deja en resources/package-type en Linux (deb, rpm, pacman), o null. */
/** Si Esme puede escribir donde está instalada (sola.ts: formaDeInstalar). Se prueba escribiendo: los permisos de
 *  Windows no se dejan leer de otra forma. Solo donde importa: el instalador de Windows y una AppImage. */
function carpetaEscribible(): boolean | null {
  if (!app.isPackaged) return null
  const dir = process.platform === 'win32' ? dirname(process.execPath) : process.platform === 'linux' && process.env.APPIMAGE ? dirname(process.env.APPIMAGE) : null
  if (!dir) return null
  const prueba = join(dir, `.esme-escribe-${process.pid}`)
  try { writeFileSync(prueba, ''); rmSync(prueba, { force: true }); return true } catch { return false }
}

function paqueteLinux(): string | null {
  if (process.platform !== 'linux' || !app.isPackaged) return null
  try { return readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim() || null } catch { return null }
}
/** ¿Alguien puede estar viendo Esme? Una ventana a la vista y sin minimizar. */
const ventanaVisible = () => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())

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
  const carpeta = join(datos, 'actualizar')
  const paquete = paqueteLinux()
  const escribible = carpetaEscribible()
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
    forma: () => formaDeInstalar({ plataforma: process.platform, empaquetada: app.isPackaged, appimage: process.env.APPIMAGE ?? null, paqueteLinux: paquete, porLaWeb: web, carpetaEscribible: escribible }),
    proximaProgramada: () => pendienteTaller().proxima,
    anotar: { hecha: (h) => anotarHecha(carpeta, h), relanzar: (oculta) => pedirRelanzar(carpeta, { oculta, ahora: Date.now() }), sinRelanzar: () => { tomarRelanzar(carpeta, Date.now()) } },
  })
  alCambiarCuenta(() => { act.cuentaCambio() })
  // Lo que pasó en el último reinicio: si esta es la versión nueva, la ventana lo cuenta una vez (actualizar:hecha).
  let llegada: AlArrancar = { que: 'nada' }
  try { llegada = leerAlArrancar(carpeta, app.getVersion(), Date.now()) } catch { /* sin aviso: no rompe el arranque */ }
  act.alArrancar(llegada)
  // Al salir del todo: si lo descargado se instala al salir, que la nueva sepa qué se instaló.
  app.on('before-quit', () => { try { act.alSalir() } catch { /* salir no se frena por esto */ } })

  ipcMain.handle('actualizar:estado', () => act.estado())
  ipcMain.handle('actualizar:buscar', async () => { await comprobada; return act.buscar() })
  ipcMain.handle('actualizar:descargar', async () => { await comprobada; return act.descargar() })
  ipcMain.handle('actualizar:instalar', () => act.instalar())
  ipcMain.handle('actualizar:canal', () => act.canal())
  ipcMain.handle('actualizar:ponerCanal', (_e, c: unknown) => act.ponerCanal(c))
  ipcMain.handle('actualizar:ponerModo', (_e, m: unknown) => act.ponerModo(m))
  // Una sola vez por arranque: la ventana que lo pide primero cuenta que Esme se actualizó.
  ipcMain.handle('actualizar:hecha', () => {
    if (llegada.que !== 'actualizada') return null
    const { de, a, notas } = llegada
    llegada = { que: 'nada' }
    return { de, a, notas }
  })

  // Sin llave de versiones (una compilación sin publicar) no se pregunta a nadie: no hay nada que se pueda comprobar.
  if (!CLAVES_VERSIONES.length) return
  const mirar = () => { void act.buscar() }
  setTimeout(mirar, PRIMERA_MS).unref()
  setInterval(mirar, CADA_MS).unref()
  powerMonitor.on('resume', () => {
    const c = act.estado().comprobado
    if (c === null || Date.now() - c > DESPERTAR_MS) setTimeout(mirar, PRIMERA_MS).unref()
  })
  // ¿Buen momento para instalar? Solo hace algo con una versión lista. Bloquear la pantalla cuenta como no estar usándola
  // (la ventana se vuelve a abrir como estaba).
  const momento = (bloqueada = false) => {
    if (act.estado().estado !== 'lista') return
    let quieto = 0
    try { quieto = powerMonitor.getSystemIdleTime() } catch { /* sin dato, como si la usaras */ }
    act.quizaInstalar({ ventanaVisible: ventanaVisible(), quietoS: bloqueada ? Math.max(quieto, QUIETO_S) : quieto })
  }
  setInterval(() => momento(), MOMENTO_MS).unref()
  powerMonitor.on('lock-screen', () => momento(true))
}

// La recogida de fallos en la app: lo ligero, para que red-instalada.ts lo cargue la PRIMERA (antes que cualquier otro
// módulo) sin arrastrar nada pesado. Pone el informe de volcados nativos (solo en este ordenador: uploadToServer false) y
// escucha las caídas de las ventanas y de los procesos de Electron. El envío al Faro lo conecta después fallos/ipc.ts
// (la cuenta y la dirección del Faro se cargan más tarde); hasta entonces todo se apunta y espera.
import { app, BrowserWindow, crashReporter } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { sistemaDe } from '../actualizar/instalacion'
import { carpetaDatosDe, EDICIONES, edicionDe } from '../edicion'
import { crearAlmacen, type Almacen } from './almacen'
import { deCuelgue, deProcesoHijo, deVentanaCaida, trasActualizarDe, VOLCADO, volcadosNuevos } from './fuentes'
import type { Entrada } from './nucleo'
import { crearFallos, type Fallos, type VistaFallos } from './servicio'

// Las rutas se piden al escribir, no al cargar: Esme Dev cambia su carpeta de datos (index.ts) después de este módulo.
const datos = () => app.getPath('userData')
export const carpetaRegistro = () => join(datos(), 'registro')

type Envio = { faro: () => string | null; token: () => Promise<string | null>; instalacion: () => string }
let envio: Envio | null = null
const oyentes = new Set<(v: VistaFallos) => void>()

let almacen: Almacen | null = null
const almacenDeLaApp = () => (almacen ??= crearAlmacen(() => join(carpetaRegistro(), 'fallos.json')))
let fallos: Fallos | null = null
/** El informe de fallos de esta app (uno solo). */
export function informeDeFallos(): Fallos {
  fallos ??= crearFallos({
    almacen: almacenDeLaApp(),
    contexto: () => ({ casa: homedir(), raices: [app.getAppPath(), process.resourcesPath].filter(Boolean) }),
    version: () => app.getVersion(),
    producto: () => EDICIONES[edicionDe({ nombreApp: app.getName(), empaquetada: app.isPackaged, env: process.env })].producto,
    sistema: () => sistemaDe(process.platform, process.arch) ?? 'otro',
    trasActualizar: () => trasActualizarDe(join(datos(), 'actualizar', 'hecha.json'), app.getVersion(), Date.now()),
    faro: () => envio?.faro() ?? null,
    http: (...a) => fetch(...a),
    token: () => envio?.token() ?? Promise.resolve(null),
    instalacion: () => envio?.instalacion() ?? '',
    alCambiar: (v) => { for (const f of oyentes) { try { f(v) } catch {} } },
  })
  return fallos
}

/** Apunta un fallo de cualquier parte de la app. Nunca lanza. */
export function anotarFallo(e: Entrada): void {
  try { informeDeFallos().anotar(e) } catch { /* el informe no puede ser otro fallo */ }
}

/** Los volcados nativos que aparecieron desde la última vez (cada uno, un fallo «nativo»; el volcado no se lee ni sale).
 *  La primera vez solo pone la marca: los volcados de antes de esta versión no cuentan. */
export function revisarVolcados() {
  try {
    const a = almacenDeLaApp()
    const r = volcadosNuevos(app.getPath('crashDumps'), a.volcados(), Date.now())
    for (let i = 0; i < Math.min(r.nuevos, 20); i++) anotarFallo(VOLCADO)
    a.ponerVolcados(r.hasta)
  } catch { /* sin carpeta de volcados no hay nada que contar */ }
}

/** fallos/ipc.ts conecta el envío cuando ya hay cuenta y Faro. */
export function conectarEnvio(e: Envio) { envio = e }
export function alCambiarFallos(f: (v: VistaFallos) => void) { oyentes.add(f); return () => { oyentes.delete(f) } }

let puesta = false
/** Pone la recogida (una vez). Lo antes posible en el arranque: el volcador nativo tiene que estar antes de que algo caiga. */
export function ponerRecogida() {
  if (puesta) return
  puesta = true
  // Esme Dev desde el código tiene su propia carpeta de datos (edicion.ts) y index.ts la pone después de cargar este
  // módulo. Se pone ya aquí (index.ts lo repite, y da lo mismo): si no, el volcador nativo guardaría sus volcados en la
  // carpeta de la Esme de verdad.
  try {
    const carpeta = carpetaDatosDe(edicionDe({ nombreApp: app.getName(), empaquetada: app.isPackaged, env: process.env }), { empaquetada: app.isPackaged, appData: app.getPath('appData') })
    if (carpeta) app.setPath('userData', carpeta)
  } catch { /* sin carpeta propia, la de siempre */ }
  // Los volcados nativos se quedan aquí: un volcado es memoria del proceso y puede llevar cualquier cosa tuya. Solo se
  // cuentan (fallos/ipc.ts, al arrancar).
  try { crashReporter.start({ uploadToServer: false, compress: true }) } catch { /* sin volcador, el resto sigue */ }
  app.on('render-process-gone', (_e, _wc, d) => { const x = deVentanaCaida(d); if (x) anotarFallo(x) })
  app.on('child-process-gone', (_e, d) => { const x = deProcesoHijo(d); if (x) anotarFallo(x) })
  app.on('browser-window-created', (_e, w: BrowserWindow) => { w.on('unresponsive', () => anotarFallo(deCuelgue())) })
  // Al salir, lo que quedara por escribir llega al disco.
  app.on('will-quit', () => { try { informeDeFallos().volcar() } catch {} })
}

// Proceso principal: lanza el cerebro, abre la ventana y conecta chat, claves y terminales con la interfaz.
import './red-instalada'   // la primera: lo que falle a partir de aquí se cuenta en vez de congelar la app
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, powerMonitor, powerSaveBlocker, shell, Tray, utilityProcess, type UtilityProcess } from 'electron'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { agentCommand, listAgents } from './agents'
import { whichDelEquipo } from './motores/detectar-equipo'
import { BrainProcess, type BrainInfo } from './brain-process'
import { configMcp } from './mente/cliente'
import { registerChat } from './chat'
import { registerMente } from './mente/ipc'
import { navegador } from './navegador/ventana'
import { servirNavegador } from './navegador/servidor'
import { registerPrueba, registroDeLaPrueba } from './ipc-prueba'
import { registerInvestigar } from './investigar/ipc'
import { registerDonde } from './donde/ipc'
import { pararNoche, registerNoche } from './taller-nocturno/ipc'
import { registerRevision } from './revision/ipc'
import { registerMedios } from './medios/ipc'
import { registerVoz } from './voz/ipc'
import { registerDocumentos } from './documentos/ipc'
import { registerNavegadorVerdad } from './navegador/ipc'
import { registerEscritorio } from './escritorio/ipc'
import { registerEmpresa } from './empresa/ipc'
import { alCambiarAgenda, alLanzar, alNoEmpezar, aprenderEquipo, cerrar as cerrarTaller, oirTaller, pendienteTaller, registerTaller, revisarAgendaAhora, agentesParaConversar, motoresParaConexiones, sesionDeClaude, tallerParaProyectos, tareasVivas } from './ipc-taller'
import { alCerrarVentana } from './segundo-plano'
import { Fondo, type EstadoFondo } from './fondo/servicio'
import { guardarPreferenciasFondo, leerPreferenciasFondo, type PreferenciasFondo } from './fondo/preferencias'
import { ARG_SEGUNDO_PLANO, crearArranque } from './fondo/arranque'
import type { AvisoFondo, TareaAviso } from './fondo/avisos'
import { registerProveedores } from './ipc-proveedores'
import { registerConexiones } from './ipc-conexiones'
import { keys } from './keys'
import { anotarEstado, guardarClave, idDeProveedorConClave, leerEstados, probarClave } from './claves-proveedor'
import { crearTokenMente } from './token-mente'
import { registerLicencia } from './licencia/ipc'
import { registerEquipo } from './equipo/ipc'
import { registerProyectos } from './ipc-proyectos'
import { registerLienzos } from './lienzos'
import { registerUso } from './uso/ipc'
import { registerHilos } from './hilos/ipc'
import { registerTienda } from './tienda/ipc'
import { registerPieles } from './pieles/propias'
import { cerrarHerramientas, registerHerramientas } from './herramientas/ipc'
import { registerForja } from './forja-ipc'
import { registrarLanzador } from './lanzador/ventana'
import { encargarDesdeChat } from './ipc-taller'
import { AGENTES, conectar as conectarMente, desconectar as desconectarMente, estados as estadosMente } from './mente/compartir'
import { listModels, PROVIDERS, type ProviderId } from './providers'
import { enchufe } from './enchufe/instancia'
import { registerEnchufe } from './ipc-enchufe'
import { cerrarPuerta, registerPuerta } from './puerta/ipc'
import { avisoAMensajeria, cerrarMensajeria, mensajeriaEscucha, registerMensajeria } from './mensajeria/ipc'
import { cerebrosDeAgentes, esAgente } from './router/cerebro'
import { rutasDe } from './rutas'
import { carpetaDatosDe, EDICIONES, edicionDe } from './edicion'
import { registerCuenta } from './cuenta/ipc'
import { registerActualizar } from './actualizar/ipc'
import { esperarTurno, tomarRelanzar } from './actualizar/sola'
import { registerOpiniones } from './opiniones/ipc'
import { registerFallos } from './fallos/ipc'
import { anotarFallo } from './fallos/recogida'
import { deCerebro } from './fallos/fuentes'
import { prepararPath } from './motores/path-login'
import { registerSkills } from './skills/ipc'
import { registerCapacidades } from './capacidades/ipc'
import { registerInstinto } from './instinto/ipc'
import { registerModulos } from './modulos/ipc'
import { cierraModulos } from './modulos/runtime'

// Esme o Esme Dev: cada edición con su carpeta de datos, su mente y su puerto. Se fija antes de leer ninguna ruta.
const EDICION = EDICIONES[edicionDe({ nombreApp: app.getName(), empaquetada: app.isPackaged, env: process.env })]
const carpetaDev = carpetaDatosDe(EDICION.id, { empaquetada: app.isPackaged, appData: app.getPath('appData') })
if (carpetaDev) app.setPath('userData', carpetaDev)
const RUTAS = rutasDe({ empaquetada: app.isPackaged, plataforma: process.platform, home: homedir(), userData: app.getPath('userData'), resources: process.resourcesPath, env: process.env, edicion: EDICION.id })
let win: BrowserWindow | null = null
let ptyHost: UtilityProcess | null = null
let bandeja: Tray | null = null
let lanzador: ReturnType<typeof registrarLanzador> | null = null
let saliendo = false
let avisadoSegundoPlano = false
// por qué se cierra Esme: queda dicho en lo que estaba en marcha (taller.ts), para retomarlo al volver
let porCierre: 'cierre' | 'apagado' = 'cierre'
// al cerrar la ventana: Esme se queda junto al reloj (lo decide alCerrarVentana) o se va del todo
let quedarseAlCerrar = false
let fondo: Fondo | null = null
let bloqueoSueno: number | null = null
// adónde ir en cuanto la ventana pueda (pulsar un aviso con la ventana cerrada la abre de cero: aún no escucha)
let irPendiente: Record<string, string> | null = null
let ventanaLista = false
const ficheroAjustes = () => join(app.getPath('userData'), 'ajustes.json')
let prefsFondo: PreferenciasFondo | null = null
const preferenciasFondo = () => (prefsFondo ??= leerPreferenciasFondo(ficheroAjustes()))
// si cada clave se comprobó con su proveedor y cuándo (nunca la clave: esa vive cifrada en keys.json)
const ficheroEstadoClaves = () => join(app.getPath('userData'), 'claves-estado.json')
const ICONO = join(__dirname, '../../resources', EDICION.icono)

// tu mente siempre en el mismo sitio (127.0.0.1:47321; la de Esme Dev en el 47322) y con su token fijo en el llavero:
// así tus otras IAs la encuentran
const MENTE_PUERTO = EDICION.puertoMente
const tokenMente = crearTokenMente(keys)
const extraCerebro: Record<string, string> = {}
let menteViva = false
const brain = new BrainProcess({ python: RUTAS.python, extraPython: RUTAS.extraPython, puerto: MENTE_PUERTO, token: tokenMente }, RUTAS.mente, (info: BrainInfo | null) => {
  win?.webContents.send('brain:changed', estadoDelCerebro())
  // La mente despierta: es cuando puede aprender del equipo (qué motor acierta contigo y qué se rompe). Solo al despertar:
  // el cerebro también avisa de cambios menores (lo que cuenta mientras arranca).
  if (info && !menteViva) void aprenderEquipo().catch(() => {})
  menteViva = info !== null
}, extraCerebro)
// Una caída de verdad de la memoria va al informe de fallos, con lo último que dijo (fallos/).
brain.alCaer = (c) => anotarFallo(deCerebro(c))
// Lo que la ventana sabe del cerebro: sin el token. `aviso` es lo que cuenta mientras despierta (la descarga de la Lente);
// `motivo`, por qué no está viva cuando se sabe.
const estadoDelCerebro = () => ({ url: brain.info?.url ?? null, estado: brain.estado, aviso: brain.aviso, motivo: brain.motivo })

const MAC = process.platform === 'darwin'
// Abierta sola al encender el ordenador (fondo/arranque.ts): sin ventana, junto al reloj. En macOS no llegan argumentos.
// O relanzada por una actualización que se instaló sola mientras no había ventana (actualizar/sola.ts): sigue sin ella.
const RELANZADA = tomarRelanzar(join(app.getPath('userData'), 'actualizar'), Date.now())
const OCULTA = process.argv.includes(ARG_SEGUNDO_PLANO) || (MAC && (() => { try { return app.getLoginItemSettings().wasOpenedAtLogin } catch { return false } })())
  || RELANZADA?.oculta === true
// Una sola Esme: si ya está abierta (por ejemplo, al pulsar otra vez el icono del escritorio), la abierta se trae al frente
// y la nueva se va. Dos Esmes pelearían por la misma mente (el cerebro rechaza a la segunda).
// Recién actualizada, la vieja puede estar aún cerrándose: se espera su turno antes de rendirse (si no, te quedas sin Esme).
const UNICA = app.requestSingleInstanceLock() || (!!RELANZADA && esperarTurno(() => app.requestSingleInstanceLock(), { maxMs: 15_000 }))
if (!UNICA) app.quit()
// (si ya se está cerrando, no: quien llama es la versión nueva esperando su turno tras una actualización)
app.on('second-instance', () => { if (!saliendo) mostrar() })
app.on('before-quit', () => { saliendo = true })
// Los avisos del sistema se guardan hasta que se cierran: si el recolector se lleva el objeto, en algunos escritorios el clic
// ya no llega.
const avisosVivos = new Set<Notification>()
function notificar(a: Pick<AvisoFondo, 'titulo' | 'cuerpo' | 'tarea' | 'urgente'> & { tipo?: AvisoFondo['tipo'] }) {
  if (!Notification.isSupported()) return
  const n = new Notification({ title: a.titulo, body: a.cuerpo ?? '', icon: ICONO, silent: !a.urgente, urgency: a.tipo === 'permiso' ? 'critical' : 'normal' })
  avisosVivos.add(n)
  const soltar = () => { avisosVivos.delete(n) }
  n.on('click', () => { soltar(); mostrar(); if (a.tarea) irA({ tarea: a.tarea }) })
  n.on('close', soltar)
  n.show()
}
const avisar = (titulo: string, cuerpo: string) => notificar({ titulo, cuerpo, urgente: false })
// ¿Lo que pasa ya lo ves? Con la ventana a la vista y con el foco, el aviso va dentro (con su sonido), no fuera.
const ventanaAtendida = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()

/** Ir a un sitio de la ventana (una tarea, una sección): ya, si la ventana escucha; si no, en cuanto escuche. */
function irA(x: Record<string, string>) {
  if (win && !win.isDestroyed() && ventanaLista) win.webContents.send('lanzador:ir', x)
  else irPendiente = x
}

function mostrar() {
  if (!win || win.isDestroyed()) { createWindow(); return }
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
}

// El icono junto al reloj: lo que te necesita primero (cada cosa se abre con un clic), lo que trabaja y lo programado.
let pintadoBandeja = ''
function pintarBandeja(e: EstadoFondo | null = fondo?.estado() ?? null) {
  if (!bandeja || bandeja.isDestroyed() || !e) return
  const vivas = e.pendiente.trabajando
  const clave = JSON.stringify([e.resumen, e.teNecesitan.slice(0, 5), vivas])
  if (clave === pintadoBandeja) return   // rehacer el menú sin cambios hace parpadear el icono en algunos escritorios
  pintadoBandeja = clave
  bandeja.setToolTip(e.resumen)
  // macOS y los escritorios con AppIndicator ponen el número junto al icono
  try { bandeja.setTitle(e.pendiente.teNecesitan ? String(e.pendiente.teNecesitan) : '') } catch { /* no en Windows */ }
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: e.resumen, enabled: false },
    ...e.teNecesitan.slice(0, 5).map((t) => ({ label: `${t.frase}: «${t.titulo.length > 48 ? `${t.titulo.slice(0, 47)}…` : t.titulo}»`, click: () => { mostrar(); irA({ tarea: t.id }) } })),
    { type: 'separator' as const },
    { label: 'Abrir Esme', click: mostrar },
    { label: vivas ? `Salir del todo (${vivas === 1 ? 'la tarea en marcha sigue' : `las ${vivas} en marcha siguen`} al volver)` : 'Salir del todo', click: () => { saliendo = true; app.quit() } },
  ]))
}
function crearBandeja() {
  if (bandeja) return
  bandeja = new Tray(nativeImage.createFromPath(ICONO).resize({ width: 22, height: 22 }))
  pintadoBandeja = ''
  pintarBandeja()
  // la hora de «la próxima» cambia sin que cambie ninguna tarea
  setInterval(() => pintarBandeja(), 60_000).unref()
  bandeja.on('click', mostrar)
}

// Que el ordenador no se duerma mientras una tarea trabaja; en reposo, nada retenido (fondo/servicio.ts lo decide).
function mantenerDespierto(si: boolean) {
  if (si && bloqueoSueno === null) bloqueoSueno = powerSaveBlocker.start('prevent-app-suspension')
  else if (!si && bloqueoSueno !== null) { powerSaveBlocker.stop(bloqueoSueno); bloqueoSueno = null }
}
const ALTO_BARRA = 48

// Sin barra del sistema: la barra superior de esme hace de barra de la ventana. En macOS quedan los semáforos;
// en Windows y Linux, los botones del sistema se superponen a la derecha y la interfaz les pone el color del tema.
function createWindow() {
  ventanaLista = false
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 980, minHeight: 640, backgroundColor: '#07080b', title: EDICION.titulo, show: false,
    autoHideMenuBar: true, titleBarStyle: 'hidden', icon: ICONO,
    ...(MAC ? { trafficLightPosition: { x: 18, y: 16 } } : { titleBarOverlay: { color: '#0e1015', symbolColor: '#a3a9b4', height: ALTO_BARRA } }),
    webPreferences: { preload: join(__dirname, '../preload/index.mjs'), contextIsolation: true, sandbox: false, nodeIntegration: false, additionalArguments: [`--esme-edicion=${EDICION.id}`] },
  })
  win.once('ready-to-show', () => win?.show())
  const esta = win
  // recargar la página (Ctrl+R) la deja sin escuchar hasta que vuelva a suscribirse
  win.webContents.on('did-start-loading', () => { if (win === esta) ventanaLista = false })
  // Cerrar la ventana no apaga lo que hace Esme: si hay tareas programadas o en marcha, Esme se queda junto al reloj. La
  // ventana sí se cierra de verdad (no se esconde): sin ella, Esme en segundo plano gasta lo justo.
  win.on('close', () => {
    if (saliendo) return
    quedarseAlCerrar = alCerrarVentana({ preferencia: preferenciasFondo().alCerrar, programados: pendienteTaller().programados, trabajando: tareasVivas() + (mensajeriaEscucha() ? 1 : 0) }) === 'ocultar'
  })
  win.on('closed', () => {
    if (win === esta) { win = null; ventanaLista = false }
    // los terminales de la ventana se van con ella: sin ventana, nadie los lee
    ptyHost?.kill(); ptyHost = null
    if (saliendo) return
    if (!quedarseAlCerrar) { saliendo = true; app.quit(); return }
    crearBandeja(); pintarBandeja()
    if (!avisadoSegundoPlano) {
      avisadoSegundoPlano = true
      const sigue = preferenciasFondo().retomar === 'si' ? ' Lo que dejes en marcha sigue aunque apagues el ordenador.' : ''
      avisar('Esme sigue aquí, junto al reloj', `${fondo?.estado().resumen ?? 'Esme'}.${sigue} Para cerrarla del todo: icono → Salir del todo.`)
    }
  })
  // Ni ventanas nuevas ni navegar fuera de la app: los enlaces web (por ejemplo, los que escribe una IA) se abren en tu navegador.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const propia = process.env.ELECTRON_RENDERER_URL ? url.startsWith(process.env.ELECTRON_RENDERER_URL) : url.startsWith('file://')
    if (propia) return
    e.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function startPtyHost() {
  ptyHost = utilityProcess.fork(join(__dirname, 'pty-host.js'))
  ptyHost.on('message', (m: { type: string; id: string; data?: string; code?: number }) => {
    if (m.type === 'data') win?.webContents.send(`pty:data:${m.id}`, m.data)
    else if (m.type === 'exit') win?.webContents.send(`pty:exit:${m.id}`, m.code)
  })
}

function registerIpc() {
  registerLicencia()
  registerEquipo()
  registerCuenta({ edicion: EDICION.id })
  registerEmpresa()   // las reglas de tu organización, antes de que nada pueda lanzar una tarea (empresa/)
  registerActualizar({ edicion: EDICION.id })
  registerOpiniones({ edicion: EDICION.id })
  registerFallos()
  ipcMain.handle('app:edicion', () => ({ edicion: EDICION.id, nombre: EDICION.nombre, version: app.getVersion(), empaquetada: app.isPackaged }))
  registerUso()
  registerHilos()
  registerTienda({ brainInfo: () => brain.info })
  registerModulos({ brainInfo: () => brain.info })
  registerPieles()
  registerHerramientas({ python: { python: RUTAS.python, extraPython: RUTAS.extraPython } })
  registerSkills()
  registerCapacidades()
  registerInstinto()
  registerForja({ brainInfo: () => brain.info })
  // tu mente para todas tus IAs: se registra en la configuración de cada agente que uses fuera de Esme
  ipcMain.handle('mente:agentes', () => estadosMente(homedir()))
  ipcMain.handle('mente:conectar', (_e, id: unknown, conectada: unknown) => {
    const a = AGENTES.find((x) => x.id === id)
    if (!a || typeof conectada !== 'boolean') return { ok: false, error: 'Datos no válidos.' }
    // la entrada «esme» de tus otras IAs es la de tu mente de verdad: la de pruebas de Esme Dev no la pisa
    if (EDICION.id === 'esme-dev') return { ok: false, error: 'Esme Dev tiene una memoria de pruebas: tus otras IAs siguen con la de tu Esme.' }
    if (conectada && !brain.info) return { ok: false, error: 'Tu memoria aún se está cargando: espera unos segundos.' }
    try { if (conectada) conectarMente(a, homedir(), configMcp(brain.info!).url, tokenMente()); else desconectarMente(a, homedir()); return { ok: true } }
    catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
  })
  // el renderer recibe en qué está la mente, no su llave: la llave se queda en este proceso
  ipcMain.handle('brain:info', () => estadoDelCerebro())
  ipcMain.handle('ajustes:alCerrar', () => preferenciasFondo().alCerrar)
  ipcMain.handle('ajustes:ponerAlCerrar', (_e, v: unknown) => {
    if (v !== 'auto' && v !== 'siempre' && v !== 'nunca') return { ok: false, error: 'Valor no válido.' }
    const r = fondo?.ajustar({ alCerrar: v })
    return r && !r.ok ? r : { ok: true }
  })
  // la ventana que escucha ya puede ir adonde se pidió mientras cargaba (solo la principal: el lanzador comparte el puente)
  ipcMain.on('ventana:lista', (e) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return
    ventanaLista = true
    if (irPendiente) { win.webContents.send('lanzador:ir', irPendiente); irPendiente = null }
  })
  ipcMain.on('ventana:colores', (_e, c: { fondo: string; simbolos: string }) => {
    // un color impuro (mezcla cruda, variable, vacío) no puede tumbar el proceso: se suelta y se cuenta
    try {
      if (!MAC && win && !win.isDestroyed()) win.setTitleBarOverlay({ color: c.fondo, symbolColor: c.simbolos, height: ALTO_BARRA })
    } catch (e) {
      console.error('[ventana] la barra no aceptó colores:', JSON.stringify(c))
    }
  })
  // las IAs con clave y, detrás, tus agentes instalados (hablan por tu suscripción o tu sesión)
  // hasKey solo si la clave se puede leer: una cifrada con otro llavero (otro escritorio, otro equipo) no sirve para nada
  const estadoDeClaves = () => {
    const estados = leerEstados(ficheroEstadoClaves())
    return PROVIDERS.map((p) => {
      const guardada = p.needsKey && keys.has(p.id)
      const legible = guardada && !!keys.get(p.id)
      const estado = estados[p.id]
      const clave = !guardada ? null : !legible ? 'ilegible' as const : estado?.estado === 'valida' ? 'comprobada' as const : estado?.estado === 'rechazada' ? 'rechazada' as const : 'sin-comprobar' as const
      return { ...p, hasKey: !p.needsKey || legible, clave, claveCuando: legible ? estado?.cuando : undefined }
    })
  }
  // el enchufe universal: lo del catálogo, tus direcciones y lo local, cuando ya se puede usar o tiene su clave guardada
  const delEnchufe = () => enchufe().vista().filter((v) => v.origen !== 'fija' && (v.conectada || v.claveGuardada)).map((v) => ({
    id: v.id, label: v.nombre, local: v.local, needsKey: v.clave === 'necesaria', retainsData: v.retiene, ...(v.donde ? { claveEn: v.donde } : {}),
    hasKey: v.conectada, clave: v.estadoClave, ...(v.claveCuando ? { claveCuando: v.claveCuando } : {}), origen: v.origen, dialecto: v.dialecto,
  }))
  ipcMain.handle('providers:list', async () => [...estadoDeClaves(), ...delEnchufe(), ...cerebrosDeAgentes(await agentesParaConversar().catch(() => []))])
  // el panel de conexiones: una tarjeta por proveedor con lo que tienes conectado, cómo está y lo que queda de tu plan
  registerConexiones({
    motores: motoresParaConexiones,
    claves: () => [
      ...estadoDeClaves().filter((p) => !p.local && p.needsKey).map((p) => ({ id: p.id, nombre: p.label.replace(/\s*\(.*\)$/, ''), guardada: p.clave !== null, estado: p.clave })),
      ...enchufe().vista().filter((v) => v.origen !== 'fija' && !v.local && v.claveGuardada).map((v) => ({ id: v.id, nombre: v.nombre, guardada: true, estado: v.estadoClave })),
    ],
    tareas: () => tallerParaProyectos.taller()?.lista() ?? [],
    sesionClaude: sesionDeClaude,
    clave: (id) => keys.get(id),
  })
  ipcMain.handle('models:list', async (_e, id: ProviderId | `acp:${string}`) => {
    if (esAgente(id)) return { ok: true, models: ['el de tu sesión'] }
    try { return { ok: true, models: PROVIDERS.some((p) => p.id === id) ? await listModels(id, (k) => keys.get(k)) : await enchufe().listarModelos(id) } }
    catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
  })
  ipcMain.handle('keys:status', () => ({ secure: keys.secure(), backend: keys.backend() }))
  // solo las claves de los proveedores: la ventana no puede tocar el token de la mente, el del equipo ni los de las herramientas
  // las de cualquier otro proveedor del catálogo o dirección tuya van por el enchufe (con su llave y su forma de comprobarla)
  ipcMain.handle('keys:set', (_e, id: unknown, value: unknown) =>
    !idDeProveedorConClave(id) && enchufe().aceptaClave(id) ? enchufe().conectar({ id, clave: value })
      : guardarClave(id, value, { guardar: (i, c) => keys.set(i, c), anotar: (i, e) => anotarEstado(ficheroEstadoClaves(), i, e) }))
  ipcMain.handle('keys:remove', (_e, id: unknown) => {
    if (!idDeProveedorConClave(id) && enchufe().aceptaClave(id)) return enchufe().desconectar(id)
    if (!idDeProveedorConClave(id)) return { ok: false, error: 'Ese proveedor no lleva clave.' }
    keys.remove(id); anotarEstado(ficheroEstadoClaves(), id, null); return { ok: true }
  })
  ipcMain.handle('keys:probar', async (_e, id: unknown) => {
    if (!idDeProveedorConClave(id) && enchufe().aceptaClave(id)) return enchufe().probar(id)
    if (!idDeProveedorConClave(id)) return { ok: false, error: 'Ese proveedor no lleva clave.' }
    const clave = keys.get(id)
    if (!clave) return { ok: false, error: 'La clave guardada no se puede leer (se cifró en otro equipo o escritorio): pégala otra vez.' }
    const r = await probarClave(id, clave)
    anotarEstado(ficheroEstadoClaves(), id, r.estado)
    return { ok: true, ...r }
  })
  ipcMain.handle('agents:list', async () => listAgents(await whichDelEquipo(app.getPath('userData'))))
  ipcMain.handle('pty:spawn', async (_e, p: { id: string; agent: string; cwd?: string; cols: number; rows: number }) => {
    const { cmd, args, env } = await agentCommand(p.agent, brain.info, await whichDelEquipo(app.getPath('userData')))
    // el proceso de los terminales nace con el primer terminal: abierto con cada ventana gastaba 64 MB y 0,1 s de CPU al
    // arrancar aunque nadie abriera uno (scripts/reposo.mjs, 13-nov). Lo que se le envía antes de estar listo, espera en cola.
    if (!ptyHost) startPtyHost()
    ptyHost?.postMessage({ type: 'spawn', id: p.id, cmd, args, env, cwd: p.cwd ?? RUTAS.cwdTerminal, cols: p.cols, rows: p.rows })
    return { ok: true }
  })
  ipcMain.on('pty:write', (_e, id: string, data: string) => ptyHost?.postMessage({ type: 'write', id, data }))
  ipcMain.on('pty:resize', (_e, id: string, cols: number, rows: number) => ptyHost?.postMessage({ type: 'resize', id, cols, rows }))
  ipcMain.on('pty:kill', (_e, id: string) => ptyHost?.postMessage({ type: 'kill', id }))
  registerProveedores()
  registerEnchufe()
  registerChat({ brainInfo: () => brain.info })
  // la puerta de la mente: el renderer pide por IPC y el proceso principal habla con el cerebro (Python)
  registerMente({ brainInfo: () => brain.info, emitir: (evento) => win?.webContents.send('mente:evento', evento) })
  registerTaller({ brainInfo: () => brain.info })
  // la puerta de fuera: otras IAs piden «hazlo comprobado» por MCP o A2A (solo escucha si la persona la enciende)
  registerPuerta({ puertoDeSerie: EDICION.puertoMente + 10 })
  registerMensajeria()   // Telegram y ntfy: tareas, permisos con botón y avisos en el móvil (apagado de serie)
  registerFondo()
  registerProyectos()
  registerLienzos()
  registerPrueba()
  registerInvestigar()
  registerDonde()   // dónde trabaja cada tarea: tu ordenador, un contenedor, tu servidor o una nube con tu clave
  // de noche, con el ordenador quieto, prueba un cambio en sí misma y se lo queda solo si no es suerte (taller-nocturno/)
  registerNoche({ avisar: (a) => fondo?.avisar({ tipo: 'noche', urgente: a.urgente, titulo: a.titulo, ...(a.cuerpo ? { cuerpo: a.cuerpo } : {}) }) })
  registerRevision()
  registerMedios({ brainInfo: () => brain.info })   // imagen, voz y vídeo con su recibo; nada se genera sin tu sí
  registerVoz({ brainInfo: () => brain.info })   // hablar con Esme: con el proveedor que tengas o en local, medido turno a turno
  registerDocumentos()
  registerNavegadorVerdad()
  registerEscritorio()   // el escritorio aislado (Xvfb propio) que maneja una IA con visión, con permiso y rastro
  // lo que se lanza solo a su hora se avisa fuera de la ventana si no la estás mirando; al pulsarlo, se abre
  alLanzar((p, tarea) => fondo?.avisar({ tipo: 'programada', tarea, urgente: false, titulo: 'Empezó una tarea programada', cuerpo: p.texto.replace(/\s+/g, ' ').slice(0, 140) }))
  alNoEmpezar((p, motivo) => fondo?.avisar({ tipo: 'programada-fallo', urgente: true, titulo: 'Una tarea programada no pudo empezar', cuerpo: `${motivo} (${p.texto.replace(/\s+/g, ' ').slice(0, 80)})` }))
}

// Esme sin ti (main/fondo): avisos con la ventana cerrada, despierto mientras trabaja, arrancar con el ordenador y retomar
// lo que se cortó. Aquí solo se le dan las manos de Electron.
function registerFondo() {
  const arranque = crearArranque({
    plataforma: process.platform, empaquetada: app.isPackaged, id: EDICION.id, nombre: EDICION.nombre, home: homedir(), env: process.env,
    // el icono que lee el escritorio tiene que estar fuera del .asar (resources va desempaquetado); el de una AppImage vive en
    // un montaje que desaparece al cerrarla: sin icono
    execPath: process.execPath, ...(process.env.APPIMAGE ? {} : { icono: ICONO.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1') }),
    fs: { existe: existsSync, escribir: (f, t) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, t, { mode: 0o644 }) }, borrar: (f) => rmSync(f, { force: true }) },
    app,
  })
  const taller = () => tallerParaProyectos.taller()
  fondo = new Fondo({
    preferencias: preferenciasFondo,
    guardar: (c) => (prefsFondo = guardarPreferenciasFondo(ficheroAjustes(), c)),
    tareas: () => (taller()?.lista() ?? []) as TareaAviso[],
    programadas: () => { const p = pendienteTaller(); return { programados: p.programados, proxima: p.proxima } },
    ventanaAtendida, notificar, despierto: mantenerDespierto, arranque,
    retomar: async (id) => { const t = taller(); if (!t) throw new Error('Las tareas aún se están cargando.'); await t.retomar(id) },
    emitir: (e) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('fondo:estado', e); pintarBandeja(e) },
    esperaEntreRetomes: 1500,
    fuera: avisoAMensajeria,
  })
  oirTaller((canal, dato) => { if (canal === 'cambio') fondo?.alCambiar(dato as TareaAviso) })
  alCambiarAgenda(() => fondo?.actualizar())
  ipcMain.handle('fondo:estado', () => fondo!.estado())
  ipcMain.handle('fondo:ajustar', (_e, c: unknown) => fondo!.ajustar(c))
  // con las tareas cargadas y el PATH de tu terminal listo, lo que se cortó sigue (o te espera, con su motivo)
  void tallerParaProyectos.listo().then((ok) => { if (ok) setTimeout(() => { void fondo?.arrancar().catch((e) => console.error('[fondo] no pude retomar:', e)) }, 8_000) })
  // el ordenador vuelve de dormir: el vigilante no cuenta lo dormido y lo programado que venció se lanza ya
  powerMonitor.on('resume', () => { taller()?.despertar(); void revisarAgendaAhora() })
  // se apaga o se reinicia: Esme se cierra a tiempo y lo que estaba en marcha queda «cortado por apagado», para seguir al volver
  // (los tipos de Electron no declaran el evento, pero llega: con preventDefault el sistema espera a que Esme se cierre bien)
  powerMonitor.on('shutdown', (...a: unknown[]) => {
    (a[0] as { preventDefault?: () => void } | undefined)?.preventDefault?.()
    porCierre = 'apagado'; saliendo = true; app.quit()
  })
}

// el PATH de tu shell de login, cuanto antes (los agentes y el terminal lo necesitan)
void prepararPath()
app.whenReady().then(async () => {
  if (!UNICA) return
  registerIpc()
  registroDeLaPrueba().anotar({ tipo: 'abrir' })   // la prueba de la v1: cuándo abre Esme (si el probador lo encendió)
  // abierta sola al encender el ordenador: sin ventana, junto al reloj
  if (OCULTA) crearBandeja()
  else createWindow()
  // el lanzador: Esme desde cualquier app con Ctrl+Mayús+Espacio
  lanzador = registrarLanzador({ preload: join(__dirname, '../preload/index.mjs'), encargar: (t, e, c) => encargarDesdeChat(t, undefined, e, c ?? null),
    abrirEsme: (x) => { mostrar(); irA(x as Record<string, string>) } })
  // La puerta del navegador: el cerebro la usa para sus herramientas MCP (navegar, clic, escribir).
  // Mismo token que la mente: quien puede leer tu memoria puede abrir tu navegador.
  const puerta = await servirNavegador(navegador, tokenMente()).catch((e) => {
    console.error('[navegador] no arrancó su puerta:', e instanceof Error ? e.message : e)
    return null
  })
  if (puerta) {
    extraCerebro.ESME_NAVEGADOR_URL = puerta.url
    extraCerebro.ESME_NAVEGADOR_TOKEN = puerta.token
  }
  brain.start().catch((err) => console.error('[cerebro] no arrancó:', err))
})

// Cerrar la última ventana no cierra Esme: lo decide el cierre de la ventana principal (alCerrarVentana) o «Salir del todo».
app.on('window-all-closed', () => {})
// macOS: pulsar el icono del Dock con Esme junto al reloj abre la ventana
app.on('activate', () => mostrar())
app.on('will-quit', () => {
  void cerrarPuerta(); void cerrarMensajeria()
  lanzador?.cerrar(); void pararNoche(); void cerrarHerramientas(); void cierraModulos(); cerrarTaller(porCierre); brain.stop(); ptyHost?.kill()
  mantenerDespierto(false)
})

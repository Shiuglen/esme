// Proceso principal: lanza el cerebro, abre la ventana y conecta chat, claves y terminales con la interfaz.
import './red-instalada'   // la primera: lo que falle a partir de aquí se cuenta en vez de congelar la app
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, shell, Tray, utilityProcess, type UtilityProcess } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentCommand, listAgents } from './agents'
import { whichDelEquipo } from './motores/detectar-equipo'
import { BrainProcess, type BrainInfo } from './brain-process'
import { configMcp } from './mente/cliente'
import { registerChat } from './chat'
import { registerMente } from './mente/ipc'
import { navegador } from './navegador/ventana'
import { servirNavegador } from './navegador/servidor'
import { registerPrueba, registroDeLaPrueba } from './ipc-prueba'
import { alLanzar, aprenderEquipo, cerrar as cerrarTaller, pendienteTaller, registerTaller, agentesParaConversar, motoresParaConexiones, sesionDeClaude, tallerParaProyectos } from './ipc-taller'
import { alCerrarVentana, guardarPreferencia, leerPreferencia, resumenBandeja, type PreferenciaCierre } from './segundo-plano'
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
import { cerebrosDeAgentes, esAgente } from './router/cerebro'
import { rutasDe } from './rutas'
import { carpetaDatosDe, EDICIONES, edicionDe } from './edicion'
import { registerCuenta } from './cuenta/ipc'
import { registerActualizar } from './actualizar/ipc'
import { registerOpiniones } from './opiniones/ipc'
import { prepararPath } from './motores/path-login'
import { registerSkills } from './skills/ipc'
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
const ficheroAjustes = () => join(app.getPath('userData'), 'ajustes.json')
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
// Lo que la ventana sabe del cerebro: sin el token. `aviso` es lo que cuenta mientras despierta (la descarga de la Lente);
// `motivo`, por qué no está viva cuando se sabe.
const estadoDelCerebro = () => ({ url: brain.info?.url ?? null, estado: brain.estado, aviso: brain.aviso, motivo: brain.motivo })

const MAC = process.platform === 'darwin'
// Una sola Esme: si ya está abierta (por ejemplo, al pulsar otra vez el icono del escritorio), la abierta se trae al frente
// y la nueva se va. Dos Esmes pelearían por la misma mente (el cerebro rechaza a la segunda).
const UNICA = app.requestSingleInstanceLock()
if (!UNICA) app.quit()
app.on('second-instance', () => mostrar())
app.on('before-quit', () => { saliendo = true })
const avisar = (title: string, body: string) => { if (Notification.isSupported()) new Notification({ title, body, icon: ICONO }).show() }

function mostrar() {
  if (!win || win.isDestroyed()) { createWindow(); return }
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
}

// El icono junto al reloj: dice qué hace tu equipo y deja volver a la ventana o salir del todo.
function crearBandeja() {
  if (bandeja) return
  bandeja = new Tray(nativeImage.createFromPath(ICONO).resize({ width: 22, height: 22 }))
  const pintar = () => {
    if (!bandeja || bandeja.isDestroyed()) return
    const r = resumenBandeja(pendienteTaller())
    bandeja.setToolTip(r)
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: r, enabled: false }, { type: 'separator' },
      { label: 'Abrir Esme', click: mostrar },
      { label: 'Salir del todo', click: () => { saliendo = true; app.quit() } },
    ]))
  }
  pintar()
  setInterval(pintar, 30_000).unref()
  bandeja.on('click', mostrar)
}
const ALTO_BARRA = 48

// Sin barra del sistema: la barra superior de esme hace de barra de la ventana. En macOS quedan los semáforos;
// en Windows y Linux, los botones del sistema se superponen a la derecha y la interfaz les pone el color del tema.
function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 980, minHeight: 640, backgroundColor: '#07080b', title: EDICION.titulo, show: false,
    autoHideMenuBar: true, titleBarStyle: 'hidden', icon: ICONO,
    ...(MAC ? { trafficLightPosition: { x: 18, y: 16 } } : { titleBarOverlay: { color: '#0e1015', symbolColor: '#a3a9b4', height: ALTO_BARRA } }),
    webPreferences: { preload: join(__dirname, '../preload/index.mjs'), contextIsolation: true, sandbox: false, nodeIntegration: false, additionalArguments: [`--esme-edicion=${EDICION.id}`] },
  })
  win.once('ready-to-show', () => win?.show())
  // Cerrar la ventana no apaga a tu equipo: si hay encargos programados o agentes trabajando, Esme se queda junto al reloj.
  win.on('close', (e) => {
    if (saliendo) return
    const pendiente = pendienteTaller()
    if (alCerrarVentana({ preferencia: leerPreferencia(ficheroAjustes()), ...pendiente }) === 'salir') return
    e.preventDefault()
    win?.hide()
    crearBandeja()
    if (!avisadoSegundoPlano) { avisadoSegundoPlano = true; avisar('Esme sigue aquí, junto al reloj', `${resumenBandeja(pendiente)}. Para cerrarla del todo: icono → Salir del todo.`) }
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
  registerActualizar({ edicion: EDICION.id })
  registerOpiniones({ edicion: EDICION.id })
  ipcMain.handle('app:edicion', () => ({ edicion: EDICION.id, nombre: EDICION.nombre, version: app.getVersion(), empaquetada: app.isPackaged }))
  registerUso()
  registerHilos()
  registerTienda({ brainInfo: () => brain.info })
  registerModulos({ brainInfo: () => brain.info })
  registerPieles()
  registerHerramientas({ python: { python: RUTAS.python, extraPython: RUTAS.extraPython } })
  registerSkills()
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
  ipcMain.handle('ajustes:alCerrar', () => leerPreferencia(ficheroAjustes()))
  ipcMain.handle('ajustes:ponerAlCerrar', (_e, v: unknown) => {
    if (v !== 'auto' && v !== 'siempre' && v !== 'nunca') return { ok: false, error: 'Valor no válido.' }
    guardarPreferencia(ficheroAjustes(), v as PreferenciaCierre); return { ok: true }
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
  registerProyectos()
  registerLienzos()
  registerPrueba()
  // lo que la agenda lanza sola se avisa fuera de la ventana si no la estás mirando
  alLanzar((p) => { if (!win?.isFocused()) avisar('Empezó una tarea programada', p.texto.replace(/\s+/g, ' ').slice(0, 140)) })
}

// el PATH de tu shell de login, cuanto antes (los agentes y el terminal lo necesitan)
void prepararPath()
app.whenReady().then(async () => {
  if (!UNICA) return
  registerIpc()
  registroDeLaPrueba().anotar({ tipo: 'abrir' })   // la prueba de la v1: cuándo abre Esme (si el probador lo encendió)
  startPtyHost()
  createWindow()
  // el lanzador: Esme desde cualquier app con Ctrl+Mayús+Espacio
  lanzador = registrarLanzador({ preload: join(__dirname, '../preload/index.mjs'), encargar: (t, e, c) => encargarDesdeChat(t, undefined, e, c ?? null),
    abrirEsme: (x) => { mostrar(); win?.webContents.send('lanzador:ir', x) } })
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

app.on('will-quit', () => lanzador?.cerrar())
app.on('window-all-closed', () => { void cerrarHerramientas(); void cierraModulos(); cerrarTaller(); brain.stop(); ptyHost?.kill(); app.quit() })

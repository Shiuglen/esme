// La pestaña de verdad: una ventana oculta de Chromium en la partición de su sesión. Fina a propósito: todo lo que se
// decide está en sesion.ts (y se prueba sin Electron); aquí solo se traduce a Electron. Los clics y las teclas son
// eventos de confianza (`sendInputEvent`), el texto entra con `insertText` (lo que haría un teclado) y los guiones corren
// en un mundo aislado. Lo prueba de verdad electron-prueba.ts bajo xvfb (real.test.ts).
import { BrowserWindow, session as sesiones, type DownloadItem, type Session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { nombreDescarga, type TeclaElectron } from './acciones'
import { GUION_APUNTAR, GUION_CLICADO, GUION_CLIC_SINTETICO, GUION_DESPLAZAR, GUION_ELEGIR, GUION_ENFOCAR, GUION_FOTO, GUION_FOTOGRAMAS, GUION_VALOR, MUNDO_AISLADO } from './guiones'
import type { Apunte, Identidad, Navegacion, Pestana } from './sesion'
import type { CrudoPagina } from './tipos'

/** La partición de siempre del navegador de Esme: donde tú entraste a propósito. Solo se usa si lo permites. */
export const PARTICION_TUYA = 'persist:esme-navegador'
/** Cada tarea en su partición, en memoria (sin `persist:`): no ve tus cookies ni deja nada al cerrarse. */
export const particionDe = (id: string, aislada: boolean): string => (aislada ? `esme-nav-${id.replace(/[^\w-]/g, '_').slice(0, 60)}` : PARTICION_TUYA)

const PLAZO_GUION = 10_000
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

class PestanaElectron implements Pestana {
  private readonly w: BrowserWindow
  constructor(readonly id: string, particion: string, alAbrir: (url: string) => void) {
    this.w = new BrowserWindow({
      show: false, width: 1280, height: 900,
      webPreferences: { partition: particion, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false },
    })
    const wc = this.w.webContents
    wc.setAudioMuted(true)
    // Lo que la página quiere abrir en otra ventana se abre como pestaña de la sesión (que lo valida).
    wc.setWindowOpenHandler(({ url }) => { alAbrir(url); return { action: 'deny' } })
    const soloWeb = (e: { preventDefault(): void }, url: string) => { if (!/^https?:/i.test(url)) e.preventDefault() }
    wc.on('will-navigate', soloWeb)
    wc.on('will-redirect', soloWeb)
  }
  private get wc() { return this.w.webContents }
  private run<T>(code: string): Promise<T> {
    if (this.w.isDestroyed()) return Promise.reject(new Error('La pestaña está cerrada.'))
    return Promise.race([
      this.wc.executeJavaScriptInIsolatedWorld(MUNDO_AISLADO, [{ code }]) as Promise<T>,
      dormir(PLAZO_GUION).then(() => { throw new Error('la página no contesta') }),
    ])
  }
  async cargar(url: string) {
    // ERR_ABORTED: la página redirigió por su cuenta mientras cargaba; no es un fallo
    await this.wc.loadURL(url).catch((e: { errno?: number; code?: string }) => { if (e?.errno !== -3 && e?.code !== 'ERR_ABORTED') throw e })
  }
  url() { return this.w.isDestroyed() ? '' : this.wc.getURL() }
  titulo() { return this.w.isDestroyed() ? '' : this.wc.getTitle() }
  cerrada() { return this.w.isDestroyed() }
  async esperarCarga(ms: number) {
    await dormir(60)   // la navegación que dispara un clic tarda un poco en empezar
    if (this.w.isDestroyed() || !this.wc.isLoading()) return
    await new Promise<void>((r) => { const t = setTimeout(r, ms); this.wc.once('did-stop-loading', () => { clearTimeout(t); r() }) })
  }
  foto() { return this.run<CrudoPagina>(GUION_FOTO) }
  apuntar(pid: number) { return this.run<Apunte>(GUION_APUNTAR(pid)) }
  async clicEn(x: number, y: number) {
    this.wc.sendInputEvent({ type: 'mouseMove', x, y })
    this.wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    this.wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    await dormir(40)
  }
  clicado() { return this.run<boolean>(GUION_CLICADO).catch(() => false) }
  clicSintetico(pid: number) { return this.run<boolean>(GUION_CLIC_SINTETICO(pid)) }
  async moverA(x: number, y: number) { this.wc.sendInputEvent({ type: 'mouseMove', x, y }); await dormir(40) }
  enfocar(pid: number, borrar: boolean) { return this.run<Identidad>(GUION_ENFOCAR(pid, borrar)) }
  async insertar(texto: string) { await this.wc.insertText(texto) }
  valor(pid: number) { return this.run<{ valor?: string; longitud?: number; marcado?: boolean } | null>(GUION_VALOR(pid)) }
  elegir(pid: number, opcion: string) { return this.run<{ ok: boolean; elegido?: string; motivo?: string; opciones?: string[] }>(GUION_ELEGIR(pid, opcion)) }
  async tecla(t: TeclaElectron) {
    const modifiers = t.modifiers
    this.wc.sendInputEvent({ type: 'keyDown', keyCode: t.keyCode, modifiers })
    // el «char» es lo que hace que Intro envíe un formulario y que una letra se escriba
    const conCaracter = t.keyCode === 'Enter' || t.keyCode === 'Space' || ([...t.keyCode].length === 1 && !modifiers.includes('control') && !modifiers.includes('meta'))
    if (conCaracter) this.wc.sendInputEvent({ type: 'char', keyCode: t.keyCode === 'Enter' ? '\r' : t.keyCode === 'Space' ? ' ' : t.keyCode, modifiers })
    this.wc.sendInputEvent({ type: 'keyUp', keyCode: t.keyCode, modifiers })
    await dormir(40)
  }
  desplazar(abajo: boolean, pid?: number) { return this.run<{ movio: boolean }>(GUION_DESPLAZAR(abajo, pid)) }
  async atras() { const h = this.wc.navigationHistory; if (!h.canGoBack()) return false; h.goBack(); return true }
  async adelante() { const h = this.wc.navigationHistory; if (!h.canGoForward()) return false; h.goForward(); return true }
  async capturar() {
    if (this.w.isDestroyed()) return null
    // dos fotogramas: que lo último que se hizo esté ya pintado (si no, la huella de después sería la de antes)
    await this.run(GUION_FOTOGRAMAS).catch(() => {})
    const img = await this.w.capturePage()
    return img.isEmpty() ? null : new Uint8Array(img.toPNG())
  }
  cerrar() { if (!this.w.isDestroyed()) this.w.destroy() }
}

// Una sola escucha de descargas por partición (varias sesiones pueden compartir la tuya): la descarga va a la sesión
// que la armó; si nadie la armó, se cancela.
const porParticion = new Map<string, Set<NavegacionElectron>>()
function escucharDescargas(particion: string, ses: Session) {
  if (porParticion.has(particion)) return
  porParticion.set(particion, new Set())
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (_e, item) => {
    const n = [...(porParticion.get(particion) ?? [])].find((x) => x.armada)
    if (!n) { item.cancel(); return }
    n.recibir(item)
  })
}

/** La partición de una sesión: sus pestañas, sin permisos de la web (cámara, micro, ubicación…) y con las descargas
 *  canceladas salvo la que se arma, que va a la carpeta de la tarea con un nombre que no pisa nada. */
class NavegacionElectron implements Navegacion {
  armada: string | null = null
  private ultima: { ruta: string; bytes: number } | null = null
  private esperas: ((r: { ruta: string; bytes: number } | null) => void)[] = []
  private readonly ses: Session
  constructor(private readonly particion: string, private readonly aislada: boolean) {
    this.ses = sesiones.fromPartition(particion)
    escucharDescargas(particion, this.ses)
    porParticion.get(particion)!.add(this)
  }
  recibir(item: DownloadItem) {
    const carpeta = this.armada!
    this.armada = null
    const ruta = join(carpeta, nombreDescarga(item.getFilename(), (n) => existsSync(join(carpeta, n))))
    item.setSavePath(ruta)
    item.once('done', (_ev, estado) => {
      const r = estado === 'completed' ? { ruta, bytes: item.getReceivedBytes() } : null
      this.ultima = r
      for (const f of this.esperas.splice(0)) f(r)
    })
  }
  nuevaPestana(id: string, alAbrir: (url: string) => void): Pestana { return new PestanaElectron(id, this.particion, alAbrir) }
  armarDescarga(carpeta: string) { this.armada = carpeta; this.ultima = null }
  esperarDescarga(ms: number) {
    if (this.ultima) return Promise.resolve(this.ultima)
    return new Promise<{ ruta: string; bytes: number } | null>((ok) => {
      const t = setTimeout(() => ok(null), ms)
      this.esperas.push((r) => { clearTimeout(t); ok(r) })
    })
  }
  async cerrar() {
    porParticion.get(this.particion)?.delete(this)
    this.armada = null
    if (this.aislada) await this.ses.clearStorageData().catch(() => {})
  }
}

/** Lo que la sesión necesita de Electron. */
export const navegacionElectron = (o: { id: string; aislada: boolean }): Navegacion => new NavegacionElectron(particionDe(o.id, o.aislada), o.aislada)

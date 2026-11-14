// El escritorio aislado en Linux: un Xvfb propio (otra pantalla, en un número libre que elige el propio Xvfb), con su
// galleta MIT-MAGIC-COOKIE-1 (ningún otro programa de tu sesión puede asomarse), una carpeta de usuario temporal y el
// entorno limpio de credenciales (motores/jaula.ts) y de todo lo que apunta a tu sesión: ni tu Wayland, ni tu bus de
// D-Bus, ni tu agente de SSH, ni tu XDG_RUNTIME_DIR. Lo que se abre ahí no puede tocar tus ventanas ni tu portapapeles.
// Ojo: no es una máquina virtual. Los programas corren con tu usuario y ven tu disco; por eso abrir uno y lo que no se
// deshace pasan por permiso.ts.
//
// La entrada y la captura hablan el protocolo X11 desde Node (x11, MIT, JS puro): XTEST para el ratón y el teclado y
// GetImage para la captura. Sin xdotool ni nada instalado aparte de Xvfb. En macOS y Windows no hay escritorio aislado
// todavía, y `disponible()` lo dice con su porqué en vez de fingir con tu pantalla.
import { execFile, spawn as spawnReal, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { XClient, XDisplay, XTest } from 'x11'
import { enjaular } from '../motores/jaula'
import { keysymDe, leerModificadores, leerTeclas, tamanoParaModelo, type Mod } from './acciones'
import { fotoDesdeAgentDesktop } from './arbol'
import { bgrxARgb, codificarPNG, reducirRgb } from './png'
import { sha256 } from './rastro'
import { keycodeLibre, mapaDeTeclado, planEscribir, type Tecla } from './teclado'
import type { AccionEscritorio, CapturaPantalla, Disponible, FotoArbol, Pantalla, Tamano } from './tipos'

export const TAMANO_DE_SERIE: Tamano = { ancho: 1280, alto: 800 }
const MS_ARRANQUE = 10_000
const MS_VENTANA = 5_000
const AT_SPI = ['/usr/libexec/at-spi-bus-launcher', '/usr/lib/at-spi2-core/at-spi-bus-launcher', '/usr/lib/at-spi2/at-spi-bus-launcher']

/** Un programa en el PATH (o null). */
export function buscarPrograma(nombre: string, env: NodeJS.ProcessEnv = process.env, existe: (r: string) => boolean = esEjecutable): string | null {
  if (nombre.includes('/')) return existe(nombre) ? nombre : null
  for (const d of (env.PATH ?? '').split(delimiter).filter(Boolean)) { const r = join(d, nombre); if (existe(r)) return r }
  return null
}
function esEjecutable(r: string): boolean { try { const s = statSync(r); return s.isFile() && (s.mode & 0o111) !== 0 } catch { return false } }

/** ¿Se puede abrir un escritorio aislado aquí? Si no, por qué (sin fingir con tu pantalla). */
export function disponible(o: { plataforma?: NodeJS.Platform; buscar?: (n: string) => string | null; existe?: (r: string) => boolean } = {}): Disponible {
  const plataforma = o.plataforma ?? process.platform
  const buscar = o.buscar ?? ((n: string) => buscarPrograma(n))
  const existe = o.existe ?? existsSync
  if (plataforma === 'darwin') return { ok: false, porque: 'En macOS todavía no hay escritorio aislado: haría falta otra sesión de usuario o una máquina virtual, y no se usa tu pantalla en su lugar.' }
  if (plataforma === 'win32') return { ok: false, porque: 'En Windows todavía no hay escritorio aislado: haría falta otro escritorio de Windows o una máquina virtual, y no se usa el tuyo en su lugar.' }
  if (plataforma !== 'linux') return { ok: false, porque: `En ${plataforma} no hay escritorio aislado.` }
  if (!buscar('Xvfb')) return { ok: false, porque: 'Falta Xvfb, la pantalla sin monitor donde trabaja la IA. En Debian o Ubuntu: sudo apt install xvfb.' }
  return { ok: true, como: 'xvfb', arbol: !!buscar('agent-desktop') && !!buscar('dbus-daemon') && AT_SPI.some((r) => existe(r)) }
}

/** El fichero de autorización de X (formato de libXau) con una sola entrada: familia «cualquiera» y número vacío,
 *  que valen para cualquier pantalla. Así sirve aunque el número lo elija Xvfb después. */
export function ficheroXauth(galleta: Uint8Array): Buffer {
  const campo = (b: Uint8Array) => { const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]) }
  const familia = Buffer.alloc(2); familia.writeUInt16BE(0xffff)
  return Buffer.concat([familia, campo(new Uint8Array(0)), campo(new Uint8Array(0)), campo(Buffer.from('MIT-MAGIC-COOKIE-1', 'latin1')), campo(galleta)])
}

// Lo que apunta a tu sesión y no debe llegar a un programa del escritorio aislado (además de las credenciales).
const DE_TU_SESION = [/^WAYLAND_/, /^DBUS_/, /^SSH_AUTH_SOCK$/, /^SSH_AGENT_PID$/, /^GPG_AGENT_INFO$/, /^XDG_SESSION_/, /^XDG_SEAT/, /^XDG_VTNR$/,
  /^SESSION_MANAGER$/, /^GNOME_KEYRING/, /^KRB5CCNAME$/, /^XDG_RUNTIME_DIR$/, /^XAUTHORITY$/, /^DISPLAY$/, /^XDG_(CONFIG|DATA|CACHE|STATE)_HOME$/,
  /^PULSE_/, /^PIPEWIRE_/, /^XDG_ACTIVATION_TOKEN$/, /^DESKTOP_STARTUP_ID$/, /^ELECTRON_RUN_AS_NODE$/, /^CLAUDECODE$/, /^CLAUDE_CODE_/]

/** El entorno de un programa del escritorio aislado: sin credenciales (la jaula), sin nada de tu sesión, con su
 *  pantalla, su autorización y su carpeta de usuario. Los kits gráficos, a X11 (si no, irían a tu Wayland). */
export function entornoAislado(env: Record<string, string | undefined>, o: { display: string; xauth: string; home: string; runtime: string; bus?: string }): Record<string, string> {
  const limpio = enjaular(env).env
  for (const k of Object.keys(limpio)) if (DE_TU_SESION.some((r) => r.test(k))) delete limpio[k]
  return {
    ...limpio,
    DISPLAY: o.display, XAUTHORITY: o.xauth, HOME: o.home, XDG_RUNTIME_DIR: o.runtime,
    XDG_CONFIG_HOME: join(o.home, '.config'), XDG_DATA_HOME: join(o.home, '.local', 'share'), XDG_CACHE_HOME: join(o.home, '.cache'), XDG_STATE_HOME: join(o.home, '.local', 'state'),
    GDK_BACKEND: 'x11', QT_QPA_PLATFORM: 'xcb', SDL_VIDEODRIVER: 'x11', ELECTRON_OZONE_PLATFORM_HINT: 'x11', MOZ_ENABLE_WAYLAND: '0',
    ...(o.bus ? { DBUS_SESSION_BUS_ADDRESS: o.bus } : {}),
  }
}

const promesa = <T>(f: (cb: (e: Error | null, r: T) => void) => void) => new Promise<T>((ok, mal) => f((e, r) => (e ? mal(e) : ok(r))))
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const BOTON = { izquierdo: 1, central: 2, derecho: 3 } as const
const RUEDA = { arriba: 4, abajo: 5, izquierda: 6, derecha: 7 } as const
const KEYSYM_MOD: Record<Mod, number> = { shift: 0xffe1, ctrl: 0xffe3, alt: 0xffe9, super: 0xffeb }

export type OpcionesPantalla = {
  ancho?: number
  alto?: number
  env?: Record<string, string | undefined>
  raiz?: string                                   // dónde se crea la carpeta temporal (de serie, la del sistema)
  arbol?: boolean                                 // intentar leer el árbol de accesibilidad (bus de D-Bus propio + agent-desktop)
  spawn?: typeof spawnReal
}

export class PantallaXvfb implements Pantalla {
  private hijos = new Set<ChildProcess>()
  private ultimoPrograma = ''
  private cerrada = false
  private constructor(
    private readonly t: Tamano,
    readonly display: string,
    readonly dir: string,
    readonly env: Record<string, string>,
    private readonly xvfb: ChildProcess,
    private readonly bus: ChildProcess | null,
    private readonly X: XClient,
    private readonly raizX: number,
    private readonly test: XTest,
    private readonly lsb: boolean,
    private readonly mapa: Map<number, Tecla>,
    private readonly libre: { keycode: number; porKeycode: number } | null,
    private readonly lanzar: typeof spawnReal,
  ) {}

  /** Abre un escritorio aislado: Xvfb en una pantalla libre, su galleta, su carpeta y su conexión X11. */
  static async abrir(o: OpcionesPantalla = {}): Promise<PantallaXvfb> {
    const t = { ancho: o.ancho ?? TAMANO_DE_SERIE.ancho, alto: o.alto ?? TAMANO_DE_SERIE.alto }
    const lanzar = o.spawn ?? spawnReal
    const dir = await mkdtemp(join(o.raiz ?? tmpdir(), 'esme-escritorio-'))
    const home = join(dir, 'home'), runtime = join(dir, 'run'), xauth = join(dir, 'xauth')
    await mkdir(home, { recursive: true, mode: 0o700 })
    await mkdir(runtime, { recursive: true, mode: 0o700 })
    const galleta = randomBytes(16)
    await writeFile(xauth, ficheroXauth(galleta), { mode: 0o600 })
    let xvfb: ChildProcess | null = null, bus: ChildProcess | null = null
    try {
      // -displayfd: Xvfb elige una pantalla libre y nos dice cuál; sin TCP; con nuestra galleta; sin reiniciarse al
      // quedarse sin clientes (si no, borraría lo abierto)
      xvfb = lanzar('Xvfb', ['-displayfd', '3', '-screen', '0', `${t.ancho}x${t.alto}x24`, '-nolisten', 'tcp', '-auth', xauth, '-noreset'],
        { stdio: ['ignore', 'ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } })
      const n = await numeroDePantalla(xvfb)
      const display = `:${n}`
      if (o.arbol) bus = await busPropio(lanzar, runtime).catch(() => null)
      const env = entornoAislado(o.env ?? process.env, { display, xauth, home, runtime, ...(bus ? { bus: `unix:path=${join(runtime, 'bus')}` } : {}) })
      const x11 = await import('x11')
      const d = await promesa<XDisplay>((cb) => x11.createClient({ display, auth: { name: 'MIT-MAGIC-COOKIE-1', data: galleta.toString('latin1') } }, cb))
      const X = d.client
      X.on('error', () => {})   // un error de una petición suelta no tumba el proceso: la acción ya falla por su lado
      const test = await promesa<XTest>((cb) => X.require('xtest', cb))
      const filas = await promesa<number[][]>((cb) => X.GetKeyboardMapping(d.min_keycode, d.max_keycode - d.min_keycode + 1, cb))
      const libre = keycodeLibre(d.min_keycode, filas)
      const raizX = d.screen[0].root
      X.ChangeWindowAttributes(raizX, { eventMask: x11.eventMask.SubstructureNotify })   // para saber cuándo aparece una ventana
      return new PantallaXvfb(t, display, dir, env, xvfb, bus, X, raizX, test, d.image_byte_order === 0, mapaDeTeclado(d.min_keycode, filas),
        libre ? { keycode: libre, porKeycode: filas[0]?.length || 2 } : null, lanzar)
    } catch (e) {
      xvfb?.kill('SIGKILL'); bus?.kill('SIGKILL')
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      throw e
    }
  }

  tamano(): Tamano { return this.t }

  async captura(o: { max?: Tamano; zona?: [number, number, number, number] } = {}): Promise<CapturaPantalla> {
    this.vivo()
    const [x1, y1, x2, y2] = o.zona ?? [0, 0, this.t.ancho, this.t.alto]
    const x = Math.max(0, Math.min(this.t.ancho - 1, Math.round(x1))), y = Math.max(0, Math.min(this.t.alto - 1, Math.round(y1)))
    const ancho = Math.max(1, Math.min(this.t.ancho - x, Math.round(x2 - x1))), alto = Math.max(1, Math.min(this.t.alto - y, Math.round(y2 - y1)))
    const img = await promesa<{ data: Buffer }>((cb) => this.X.GetImage(2, this.raizX, x, y, ancho, alto, 0xffffffff, cb))
    let px = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.length)
    if (!this.lsb) { const c = new Uint8Array(px.length); for (let i = 0; i < px.length; i += 4) { c[i] = px[i + 3]; c[i + 1] = px[i + 2]; c[i + 2] = px[i + 1]; c[i + 3] = px[i] } px = c }
    const rgb = bgrxARgb(px, ancho, alto, px.length / alto)
    const m = o.max ? tamanoParaModelo({ ancho, alto }, o.max) : { ancho, alto }
    const png = codificarPNG(reducirRgb(rgb, ancho, alto, m.ancho, m.alto), m.ancho, m.alto)
    return { png, sha256: sha256(png), ancho: m.ancho, alto: m.alto }
  }

  async accion(a: AccionEscritorio): Promise<void> {
    this.vivo()
    const T = this.test
    const mover = (x: number, y: number) => T.FakeInput(T.MotionNotify, 0, 0, this.raizX, Math.round(x), Math.round(y))
    const mods = (con?: string) => { const m = con ? leerModificadores(con) : null; return m?.ok ? m.valor : [] }
    switch (a.op) {
      case 'captura': return
      case 'esperar': await dormir(Math.min(a.ms ?? 1000, 30_000)); return
      case 'mover': mover(a.x!, a.y!); break
      case 'clic': {
        const ms = mods(a.con)
        mover(a.x!, a.y!)
        await this.pulsarMods(ms, true)
        const b = BOTON[a.boton ?? 'izquierdo']
        for (let i = 0; i < Math.min(3, a.veces ?? 1); i++) { T.FakeInput(T.ButtonPress, b, 0, this.raizX, 0, 0); T.FakeInput(T.ButtonRelease, b, 0, this.raizX, 0, 0) }
        await this.pulsarMods(ms, false)
        break
      }
      case 'arrastrar': {
        if (a.desde) mover(a.desde.x, a.desde.y)
        let ini = a.desde
        if (!ini) { const p = await promesa<{ rootX: number; rootY: number }>((cb) => this.X.QueryPointer(this.raizX, cb)); ini = { x: p.rootX, y: p.rootY } }
        T.FakeInput(T.ButtonPress, 1, 0, this.raizX, 0, 0)
        await this.sincronizar()
        // en pasos, como una mano: muchos programas no ven un arrastre que salta de golpe
        for (let i = 1; i <= 12; i++) { mover(ini.x + (a.x! - ini.x) * i / 12, ini.y + (a.y! - ini.y) * i / 12); await dormir(8) }
        T.FakeInput(T.ButtonRelease, 1, 0, this.raizX, 0, 0)
        break
      }
      case 'escribir': await this.escribir(a.texto ?? ''); break
      case 'tecla': {
        const t = leerTeclas(a.teclas ?? '')
        if (!t.ok) throw new Error(t.error)
        for (let v = 0; v < Math.min(20, a.veces ?? 1); v++) {
          for (const c of t.valor) {
            await this.pulsarMods(c.mods, true)
            await this.teclear(keysymDe(c.tecla))
            await this.pulsarMods(c.mods, false)
          }
        }
        break
      }
      case 'desplazar': {
        if (typeof a.x === 'number' && typeof a.y === 'number') mover(a.x, a.y)
        const ms = mods(a.con)
        await this.pulsarMods(ms, true)
        const b = RUEDA[a.hacia ?? 'abajo']
        for (let i = 0; i < Math.min(30, a.cantidad ?? 3); i++) { T.FakeInput(T.ButtonPress, b, 0, this.raizX, 0, 0); T.FakeInput(T.ButtonRelease, b, 0, this.raizX, 0, 0) }
        await this.pulsarMods(ms, false)
        break
      }
      case 'abrir': await this.abrirPrograma(a.programa ?? '', a.args ?? []); return
    }
    await this.sincronizar()
  }

  /** Lanza un programa en este escritorio (con su entorno aislado) y espera a que saque una ventana (hasta 5 s). */
  private async abrirPrograma(programa: string, args: string[]): Promise<void> {
    const ventana = this.esperarVentana(MS_VENTANA)
    const hijo = this.lanzar(programa, args, { env: this.env, cwd: this.env.HOME, detached: true, stdio: 'ignore' })
    await new Promise<void>((ok, mal) => {
      hijo.once('spawn', () => ok())
      hijo.once('error', (e: NodeJS.ErrnoException) => mal(e.code === 'ENOENT' ? new Error(`«${programa}» no está instalado en este ordenador`) : e))
    }).catch((e) => { ventana.cancelar(); throw e })
    this.hijos.add(hijo)
    hijo.once('exit', () => { this.hijos.delete(hijo); ventana.cancelar() })   // si sale sin ventana, no se espera en balde
    this.ultimoPrograma = programa.split('/').pop() ?? programa
    await ventana.promesa
    await dormir(150)   // que pinte
  }

  private esperarVentana(ms: number): { promesa: Promise<boolean>; cancelar(): void } {
    let fin: (v: boolean) => void = () => {}
    const promesa = new Promise<boolean>((r) => { fin = r })
    const oir = (e: { name?: string }) => { if (e.name === 'MapNotify') acabar(true) }
    const reloj = setTimeout(() => acabar(false), ms)
    const acabar = (v: boolean) => { clearTimeout(reloj); this.X.removeListener('event', oir as never); fin(v) }
    this.X.on('event', oir)
    return { promesa, cancelar: () => acabar(false) }
  }

  private async pulsarMods(ms: Mod[], abajo: boolean): Promise<void> {
    for (const m of abajo ? ms : [...ms].reverse()) {
      const t = this.mapa.get(KEYSYM_MOD[m])
      if (t) this.test.FakeInput(abajo ? this.test.KeyPress : this.test.KeyRelease, t.keycode, 0, this.raizX, 0, 0)
    }
  }

  /** Pulsa y suelta la tecla de un keysym (con shift si lo pide); si no está en el teclado, reasigna un keycode libre. */
  private async teclear(keysym: number): Promise<void> {
    const T = this.test
    let t = this.mapa.get(keysym) ?? null
    let reasignado = false
    if (!t) {
      if (!this.libre) throw new Error('no hay un keycode libre para teclear ese carácter')
      this.X.ChangeKeyboardMapping(this.libre.keycode, this.libre.porKeycode, [keysym, keysym, ...Array(Math.max(0, this.libre.porKeycode - 2)).fill(0)])
      await this.sincronizar()
      await dormir(20)   // que los programas lean el mapa nuevo (MappingNotify) antes de la tecla
      t = { keycode: this.libre.keycode, shift: false }
      reasignado = true
    }
    const shift = t.shift ? this.mapa.get(KEYSYM_MOD.shift) : undefined
    if (shift) T.FakeInput(T.KeyPress, shift.keycode, 0, this.raizX, 0, 0)
    T.FakeInput(T.KeyPress, t.keycode, 0, this.raizX, 0, 0)
    T.FakeInput(T.KeyRelease, t.keycode, 0, this.raizX, 0, 0)
    if (shift) T.FakeInput(T.KeyRelease, shift.keycode, 0, this.raizX, 0, 0)
    if (reasignado) {
      await this.sincronizar()
      await dormir(20)
      this.X.ChangeKeyboardMapping(this.libre!.keycode, this.libre!.porKeycode, Array(this.libre!.porKeycode).fill(0))
    }
  }

  private async escribir(texto: string): Promise<void> {
    for (const [i, p] of planEscribir(texto, this.mapa).entries()) {
      await this.teclear(p.keysym)
      if (i % 32 === 31) await this.sincronizar()   // que no se llene la cola del servidor
    }
  }

  /** Una ida y vuelta al servidor: cuando vuelve, todo lo pedido antes está hecho. */
  private sincronizar(): Promise<void> { return promesa<unknown>((cb) => this.X.GetInputFocus(cb)).then(() => undefined) }

  /** El árbol de accesibilidad del último programa abierto, con agent-desktop por el bus propio (si lo hay). */
  async arbol(): Promise<FotoArbol | null> {
    if (!this.bus || !this.ultimoPrograma) return null
    const bin = buscarPrograma('agent-desktop')
    if (!bin) return null
    const salida = await new Promise<string>((ok) => execFile(bin, ['snapshot', '--app', this.ultimoPrograma, '-i', '--compact', '--include-bounds'],
      { env: this.env, timeout: 5_000, maxBuffer: 4 << 20 }, (_e, so) => ok(String(so ?? ''))))
    try { const r = fotoDesdeAgentDesktop(JSON.parse(salida)); return r.ok ? r.foto : null } catch { return null }
  }

  private vivo() { if (this.cerrada) throw new Error('el escritorio aislado ya está cerrado') }

  /** Cierra todo: los programas (con su grupo), la conexión, Xvfb, el bus y la carpeta temporal. */
  async cerrar(): Promise<void> {
    if (this.cerrada) return
    this.cerrada = true
    for (const h of this.hijos) { try { if (h.pid) process.kill(-h.pid, 'SIGTERM') } catch { h.kill('SIGTERM') } }
    try { this.X.terminate() } catch { /* ya cerrada */ }
    const fin = new Promise<void>((r) => { if (this.xvfb.exitCode !== null) r(); else this.xvfb.once('exit', () => r()) })
    this.xvfb.kill('SIGTERM')
    this.bus?.kill('SIGTERM')
    await Promise.race([fin, dormir(2_000).then(() => { this.xvfb.kill('SIGKILL') })])
    for (const h of this.hijos) { try { if (h.pid) process.kill(-h.pid, 'SIGKILL') } catch { /* ya salió */ } }
    await rm(this.dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Lee el número de pantalla que Xvfb escribe por el descriptor 3 (con -displayfd). */
function numeroDePantalla(xvfb: ChildProcess): Promise<number> {
  return new Promise((ok, mal) => {
    let txt = '', err = ''
    const reloj = setTimeout(() => mal(new Error('Xvfb no arrancó a tiempo')), MS_ARRANQUE)
    const fd3 = xvfb.stdio[3] as NodeJS.ReadableStream | null
    fd3?.on('data', (d: Buffer) => {
      txt += d.toString()
      const m = /^(\d+)\s*$/m.exec(txt)
      if (m) { clearTimeout(reloj); ok(Number(m[1])) }
    })
    xvfb.stderr?.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-2000) })
    xvfb.once('error', (e: NodeJS.ErrnoException) => { clearTimeout(reloj); mal(e.code === 'ENOENT' ? new Error('Falta Xvfb (sudo apt install xvfb).') : e) })
    xvfb.once('exit', (c) => { clearTimeout(reloj); mal(new Error(`Xvfb se cerró al arrancar (código ${c}): ${err.split('\n').filter((l) => /error|fatal/i.test(l)).slice(-2).join(' ')}`)) })
  })
}

/** Un bus de D-Bus solo para este escritorio (lo necesita AT-SPI para el árbol de accesibilidad). */
async function busPropio(lanzar: typeof spawnReal, runtime: string): Promise<ChildProcess | null> {
  if (!buscarPrograma('dbus-daemon')) return null
  const p = lanzar('dbus-daemon', ['--session', '--nofork', '--nopidfile', `--address=unix:path=${join(runtime, 'bus')}`, '--print-address=1'],
    { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', XDG_RUNTIME_DIR: runtime } })
  await new Promise<void>((ok, mal) => {
    const reloj = setTimeout(() => mal(new Error('el bus no arrancó')), 3_000)
    p.stdout?.once('data', () => { clearTimeout(reloj); ok() })
    p.once('error', (e) => { clearTimeout(reloj); mal(e) })
  })
  return p
}

// Lanza el cerebro (daimon serve) como proceso hijo y lee su anuncio {port, token}. Si muere, se relanza con espera creciente.
// Viaja por un envoltorio que cierra los descriptores heredados antes de ejecutar: sin esa higiene, el cerebro
// arrastraba consigo el socket del depurador de electron y las conexiones REMOTO caían en su máquina vacía.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { createInterface } from 'node:readline'
import { colaDe } from './fallos/fuentes'

// La higiene de descriptores: ese fd de escucha no es suyo y siempre lo suelta antes de buscar/oír el anuncio. Después llama
// al cerebro en el mismo proceso: así vale igual con el .venv de desarrollo que con el Python autónomo de la versión instalada.
// Con puerto y token fijos, tus otras IAs (Claude Code, Cursor…) encuentran tu mente siempre en el mismo sitio.
const envoltorio = 'import os, sys; os.closerange(3, 65536); from daimon.cli import main; a = sys.argv[1:]; main(["serve", "--home", a[0]] + (["--port", a[1]] if len(a) > 1 else []) + (["--token", a[2]] if len(a) > 2 else []))'
export type Cerebro = { python: string; extraPython: string | null; puerto?: number; token?: string | (() => string) }   // el token puede pedirse al arrancar (el llavero no existe antes)

export type BrainInfo = { url: string; token: string }
/** Cómo se cayó el cerebro, para el informe de fallos: con qué código o señal y lo último que dijo por su stderr. */
export type CaidaCerebro = { codigo: number | null; senal: string | null; cola: string[]; motivo: string }

/** Códigos con los que sale `daimon serve` y que significan algo distinto de «se cayó». */
export const OTRA_INSTANCIA = 3   // otro cerebro ya usa esta mente
export const SIN_LENTE = 4        // la mente necesita su Lente y no se pudo bajar (sin red, un proxy que la corta)

const ESPERA_INICIAL_MS = 2000
const ESPERA_MAXIMA_MS = 5 * 60_000
const VIDA_SANA_MS = 60_000        // un cerebro que vivió esto ya no cuenta como «falla al arrancar»
const SILENCIO_MS = 120_000        // sin anunciarse y sin una sola señal de vida en este tiempo, start() se rinde

/** El anuncio {port, token} que el cerebro escribe por la salida estándar cuando ya escucha, o null si la línea no lo es. */
export function leerAnuncio(linea: string): { port: number; token: string } | null {
  try {
    const a = JSON.parse(linea) as unknown
    if (!a || typeof a !== 'object') return null
    const { port, token } = a as { port?: unknown; token?: unknown }
    if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) return null
    if (typeof token !== 'string' || !token) return null
    return { port: port as number, token }
  } catch {
    return null
  }
}

/** Cuánto esperar antes del reintento número `fallos` (1, 2, 3…): 2 s, 4 s, 8 s… y nunca más de 5 minutos. */
export const esperaTras = (fallos: number) => Math.min(ESPERA_INICIAL_MS * 2 ** Math.max(0, fallos - 1), ESPERA_MAXIMA_MS)

export class BrainProcess {
  private child: ChildProcess | null = null
  private stopping = false
  private puertoLibre = false
  private fallosSeguidos = 0
  private reintento: ReturnType<typeof setTimeout> | null = null
  info: BrainInfo | null = null
  /** Lo último que el cerebro contó de sí mismo mientras despierta («Bajando la Lente: 120 MB de unos 316»). */
  aviso: string | null = null
  /** Por qué no está viva, cuando lo sabemos (lo que contó al caerse, o con qué código salió). */
  motivo: string | null = null
  /** Quien quiera saber que se cayó de verdad (el informe de fallos). No se llama al pararla nosotros, ni con otra Esme
   *  abierta, ni cuando no pudo bajar su Lente (eso no es un fallo: tiene su propio aviso). */
  alCaer: ((c: CaidaCerebro) => void) | null = null
  /** Las últimas líneas de su stderr: lo que dijo justo antes de caerse. */
  private readonly cola = colaDe(40)

  constructor(private readonly cerebro: Cerebro, private readonly home: string, private readonly onChange: (i: BrainInfo | null) => void,
    private readonly extraEnv: Record<string, string> = {}) {}

  /** En qué está la mente: despertando (el proceso de Python aún no ha anunciado), viva o apagada (no hay proceso). */
  get estado(): 'conectando' | 'viva' | 'apagado' {
    if (this.info) return 'viva'
    return this.child ? 'conectando' : 'apagado'
  }

  start(): Promise<BrainInfo> {
    this.reintento = null
    return new Promise((resolve, reject) => {
      const { python, extraPython } = this.cerebro
      // instalada, sus paquetes van aparte (PYTHONPATH) y nunca se mezclan con los del usuario
      // PYTHONUTF8: en Windows, Python 3.13 escribe en cp1252 por una tubería; aquí se lee en UTF-8 (los «» del
      // estado llegaban rotos, y un carácter que no cabe en cp1252 tumbaba un print).
      const env = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', DAIMON_PARENT_PID: String(process.pid), ...(this.extraEnv ?? {}),
        ...(extraPython ? { PYTHONPATH: extraPython, PYTHONNOUSERSITE: '1' } : {}) }
      const arranque: SpawnOptions = { stdio: ['ignore', 'pipe', 'pipe'], env }
      const token = typeof this.cerebro.token === 'function' ? this.cerebro.token() : this.cerebro.token
      const fijo = this.cerebro.puerto !== undefined ? [String(this.puertoLibre ? 0 : this.cerebro.puerto), ...(token ? [token] : [])] : []
      const nacio = Date.now()
      const child = spawn(python, ['-c', envoltorio, this.home, ...fijo], arranque)
      // si muere enseguida con el puerto fijo, casi siempre es que está ocupado: el siguiente intento usa uno libre
      child.once('exit', (code) => { if (code && this.cerebro.puerto && !this.puertoLibre && Date.now() - nacio < 10_000) { this.puertoLibre = true; console.error(`[cerebro] el puerto ${this.cerebro.puerto} no está libre: uso otro`) } })
      this.child = child
      let anunciado = false
      let vivaDesde = 0
      // Un vigía del silencio y no un plazo fijo: la primera vez el cerebro baja su Lente (316 MB) antes de anunciarse,
      // y con una conexión lenta eso pasa de dos minutos. Mientras dé señales de vida, se le espera.
      let silencio: ReturnType<typeof setTimeout> | undefined
      const vigilar = () => {
        if (silencio) clearTimeout(silencio)
        if (!anunciado) silencio = setTimeout(() => reject(new Error(`la memoria lleva ${SILENCIO_MS / 1000} s sin decir nada`)), SILENCIO_MS)
      }
      vigilar()
      // Sin oyente, el 'error' de un spawn fallido (el Python no está, o no se puede ejecutar) era una excepción sin
      // atender: Electron la convertía en un diálogo modal y la app entera se quedaba congelada detrás. Si el proceso
      // ni siquiera nació (sin pid), no se reintenta: un Python que no existe no va a aparecer a los 2 s.
      let noNacio = false
      child.on('error', (e: NodeJS.ErrnoException) => {
        if (child.pid !== undefined) { console.error('[cerebro]', e.message); return }
        noNacio = true
        if (silencio) clearTimeout(silencio)
        if (this.child === child) this.child = null
        this.info = null
        const motivo = `no se pudo arrancar la memoria (${e.code ?? e.message}): ${python}`
        this.motivo = motivo
        console.error(`[cerebro] ${motivo}`)
        this.caida({ codigo: null, senal: null, cola: [], motivo })
        reject(new Error(motivo))
      })
      // El anuncio es la primera línea de la salida estándar que ES un anuncio, no la primera línea: si algo se cuela
      // antes (un aviso, un print de una dependencia), se cuenta y se sigue escuchando.
      createInterface({ input: child.stdout! }).on('line', (line) => {
        vigilar()
        const a = anunciado ? null : leerAnuncio(line)
        if (!a) { if (line.trim()) console.error(`[cerebro] ${line}`); return }
        anunciado = true
        vivaDesde = Date.now()
        if (silencio) clearTimeout(silencio)
        this.info = { url: `http://127.0.0.1:${a.port}`, token: a.token }
        this.aviso = null
        this.motivo = null
        this.onChange(this.info)
        resolve(this.info)
      })
      child.stderr!.on('data', vigilar)       // cualquier señal de vida cuenta, aunque no acabe en salto de línea
      this.cola.vaciar()
      createInterface({ input: child.stderr! }).on('line', (line) => {
        process.stderr.write(`[cerebro] ${line}\n`)
        this.cola.meter(line)
        const i = line.lastIndexOf('[estado] ')
        if (i === -1) return
        this.aviso = line.slice(i + '[estado] '.length).trim() || null
        this.onChange(this.info)
      })
      child.on('exit', (code: number | null, senal: NodeJS.Signals | null) => {
        if (silencio) clearTimeout(silencio)
        if (this.child === child) this.child = null
        this.info = null
        this.motivo = code === OTRA_INSTANCIA ? 'otra Esme abierta ya usa esta memoria'
          : code === SIN_LENTE ? (this.aviso ?? 'la memoria necesita bajar su modelo de búsqueda y no se pudo')
          : senal ? `la memoria se cerró por la señal ${senal}`
          : anunciado ? `la memoria se cerró (código ${code})` : `la memoria se cerró al arrancar (código ${code})`
        this.aviso = null
        if (!this.stopping && !noNacio && code !== OTRA_INSTANCIA && code !== SIN_LENTE && (senal || code !== 0)) {
          this.caida({ codigo: code, senal, cola: this.cola.leer(), motivo: this.motivo })
        }
        if (!anunciado) reject(new Error(this.motivo))
        this.onChange(null)
        if (code === OTRA_INSTANCIA) { console.error('[cerebro] otra instancia usa esta mente'); return }   // no reintentar en bucle
        if (this.stopping || noNacio) return
        // Espera creciente: un cerebro que se cae al arrancar (sin red para su Lente, un fallo de verdad) no puede
        // relanzarse cada 2 s para siempre. Tras una vida sana, la cuenta vuelve a empezar.
        this.fallosSeguidos = anunciado && Date.now() - vivaDesde >= VIDA_SANA_MS ? 1 : this.fallosSeguidos + 1
        const espera = esperaTras(this.fallosSeguidos)
        if (this.fallosSeguidos > 1) console.error(`[cerebro] ${this.motivo}: lo intento de nuevo en ${Math.round(espera / 1000)} s`)
        this.reintento = setTimeout(() => { this.start().catch(() => {}) }, espera)
      })
    })
  }

  private caida(c: CaidaCerebro) { try { this.alCaer?.(c) } catch { /* quien escucha no rompe el relanzar */ } }

  stop() {
    this.stopping = true
    if (this.reintento) { clearTimeout(this.reintento); this.reintento = null }
    const child = this.child
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    child.kill('SIGTERM')
    const t = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }, 5000)
    child.once('exit', () => clearTimeout(t))
  }
}

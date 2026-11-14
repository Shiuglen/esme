// Los sitios de la persona y las sesiones de las tareas: qué sitios hay (y por qué falta cada uno), cuál es el de serie,
// probar uno de punta a punta, y darle al motor propio sus órdenes en el sitio de su tarea (con la comprobación del recibo
// en el mismo sitio). Sin Electron: ipc.ts le pone el llavero, el fichero y el «no» de tu organización.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { enjaular } from '../motores/jaula'
import { leerFinal, PLAZO_MS, type Resultado } from '../taller/recomprobar'
import { lugarContenedor, detectarPrograma, validarContenedor, type Usuario } from './contenedor'
import { Git, lugarLocal, raizDe } from './disco'
import { detalleDe, entornoParaFuera, fraseDonde, huellaDe, medirParche, notaSinRed, sale, salidaDe, type Lugar, type Sesion } from './lugar'
import { lugarNube, validarUrl } from './nube'
import { correrReal, type Correr } from './proceso'
import { lugarSsh, validarSsh } from './ssh'
import type { ConfigLugar, DondeTarea, Hecho, NuevoLugar, PasoPrueba, ReciboLugar, VistaLugar } from './tipos'

export const LOCAL: ConfigLugar = { clase: 'local', id: 'local', nombre: 'Tu ordenador' }
const OCIOSO_MS = 15 * 60_000   // una sesión fuera sin usar se cierra (y se vuelve a preparar si hace falta): no se queda pagando
const MAX_TRABAJOS = 200

export type Salida = { proveedor: string; nombre?: string; local: boolean }
export type DepsDonde = {
  fichero: string
  clave(id: string): string | undefined
  guardarClave(id: string, valor: string): void
  quitarClave(id: string): void
  /** El «no» de tu organización (empresa/gancho.ts → salidaVetada). */
  salidaVetada(s: Salida, o?: { silencio?: boolean }): string | null
  correr?: Correr
  fetch?: typeof fetch
  usuario?: Usuario
  ociosoMs?: number
  entorno?: () => Record<string, string | undefined>
  /** Las pruebas cambian el sitio por uno falso. */
  lugar?: (c: ConfigLugar) => Lugar
}
type Estado = { lugares: ConfigLugar[]; porDefecto: string }
/** Lo que corre en el sitio de una tarea, por la carpeta donde trabaja. */
type Trabajo = { cfg: ConfigLugar; cwd: string; env: Record<string, string | undefined>; permitidas: string[]; raiz?: string
  sesion?: Promise<Sesion>; corrio: boolean; veto?: string; activos: number; reloj?: NodeJS.Timeout }
/** Lo que las manos del motor propio reciben para correr una orden (motor-propio/herramientas.ts → Manos.ejecutar). */
export type EjecutarManos = (orden: string, o: { cwd: string; plazoMs: number }) => Promise<{ codigo: number | null; salida: string; motivo?: string }>

const NOMBRES: Record<string, string> = { contenedor: 'Un contenedor', ssh: 'Mi servidor', nube: 'Mi nube' }
const texto = (x: unknown, max: number): string | undefined => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : undefined)
const numero = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined)

/** Lo que llega de la ventana, campo a campo: solo lo que cada clase conoce. */
export function normalizar(n: unknown, id: string): ConfigLugar | string {
  if (!n || typeof n !== 'object') return 'Datos no válidos.'
  const x = n as Record<string, unknown>
  const nombre = texto(x.nombre, 60) ?? NOMBRES[String(x.clase)] ?? 'Un sitio'
  const sin = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
  if (x.clase === 'contenedor') {
    const c = sin({ clase: 'contenedor' as const, id, nombre, programa: x.programa === 'docker' || x.programa === 'podman' ? (x.programa as 'docker' | 'podman') : undefined,
      imagen: texto(x.imagen, 255), red: x.red === true ? true : undefined, cpus: numero(x.cpus), memoriaMb: numero(x.memoriaMb), procesos: numero(x.procesos) })
    return validarContenedor(c) ?? c
  }
  if (x.clase === 'ssh') {
    const c = sin({ clase: 'ssh' as const, id, nombre, host: texto(x.host, 253) ?? '', usuario: texto(x.usuario, 64), puerto: numero(x.puerto),
      identidad: texto(x.identidad, 1024), carpeta: texto(x.carpeta, 1024) })
    return validarSsh(c) ?? c
  }
  if (x.clase === 'nube') {
    if (x.servicio !== undefined && x.servicio !== 'daytona') return 'De momento, la nube es Daytona.'
    const c = sin({ clase: 'nube' as const, id, nombre, servicio: 'daytona' as const, url: texto(x.url, 500), imagen: texto(x.imagen, 255), red: x.red === true ? true : undefined })
    return (c.url ? validarUrl(c.url) : null) ?? c
  }
  return 'Un sitio es un contenedor, un servidor por ssh o una nube.'
}

export class ServicioDonde {
  private estado: Estado
  private readonly trabajos = new Map<string, Trabajo>()
  private readonly correr: Correr
  private readonly ocioso: number
  private disponibles = new Map<string, { hasta: number; motivo: string | null }>()

  constructor(private readonly d: DepsDonde) {
    this.correr = d.correr ?? correrReal
    this.ocioso = d.ociosoMs ?? OCIOSO_MS
    this.estado = this.cargar()
  }

  private cargar(): Estado {
    try {
      if (!existsSync(this.d.fichero)) return { lugares: [], porDefecto: 'local' }
      const e = JSON.parse(readFileSync(this.d.fichero, 'utf8')) as Partial<Estado>
      const lugares = (Array.isArray(e.lugares) ? e.lugares : []).map((l) => normalizar(l, String((l as { id?: unknown })?.id ?? '')))
        .filter((l): l is ConfigLugar => typeof l !== 'string' && /^[a-z]+-[0-9a-f]{8}$/.test(l.id))
      const porDefecto = typeof e.porDefecto === 'string' && lugares.some((l) => l.id === e.porDefecto) ? e.porDefecto : 'local'
      return { lugares, porDefecto }
    } catch { return { lugares: [], porDefecto: 'local' } }
  }
  private guardar(): void {
    const tmp = `${this.d.fichero}.tmp`
    writeFileSync(tmp, JSON.stringify(this.estado, null, 2), { mode: 0o600 })
    renameSync(tmp, this.d.fichero)
  }

  config(id: string): ConfigLugar | undefined { return id === 'local' ? LOCAL : this.estado.lugares.find((l) => l.id === id) }
  get porDefecto(): string { return this.estado.porDefecto }

  private lugar(c: ConfigLugar): Lugar {
    if (this.d.lugar) return this.d.lugar(c)
    switch (c.clase) {
      case 'local': return lugarLocal(this.correr)
      case 'contenedor': return lugarContenedor(c, { correr: this.correr, ...(this.d.usuario !== undefined ? { usuario: this.d.usuario } : {}) })
      case 'ssh': return lugarSsh(c, { correr: this.correr })
      case 'nube': return lugarNube(c, { clave: () => this.d.clave(c.id), correr: this.correr, ...(this.d.fetch ? { fetch: this.d.fetch } : {}) })
    }
  }

  /** null si el sitio se puede usar ahora; si no, por qué. Lo de tu organización primero. */
  private async motivo(c: ConfigLugar, silencio = true): Promise<string | null> {
    if (sale(c.clase)) { const veto = this.d.salidaVetada(salidaDe(c), { silencio }); if (veto) return veto }
    if (c.clase === 'nube' && !this.d.clave(c.id)) return `Falta tu clave de ${c.servicio}.`
    if (c.clase !== 'contenedor' && c.clase !== 'ssh') return null
    const clave = c.clase === 'contenedor' ? `c:${c.programa ?? ''}` : 'ssh'
    const ya = this.disponibles.get(clave)
    if (ya && ya.hasta > Date.now()) return ya.motivo
    const motivo = c.clase === 'contenedor'
      ? ((r) => ('error' in r ? r.error : null))(await detectarPrograma(this.correr, c.programa))
      : ((await this.correr('ssh', ['-V'], { plazoMs: 5000, env: process.env })).codigo === 0 ? null : 'No encuentro ssh en tu sistema.')
    this.disponibles.set(clave, { hasta: Date.now() + 30_000, motivo })
    return motivo
  }

  async lista(): Promise<{ lugares: VistaLugar[]; porDefecto: string }> {
    const todos = [LOCAL, ...this.estado.lugares]
    const lugares = await Promise.all(todos.map(async (c): Promise<VistaLugar> => {
      const motivo = await this.motivo(c)
      return { id: c.id, clase: c.clase, nombre: c.nombre, detalle: detalleDe(c), disponible: !motivo, ...(motivo ? { motivo } : {}),
        porDefecto: c.id === this.estado.porDefecto, ...(c.clase === 'contenedor' || c.clase === 'nube' ? { red: !!c.red } : {}), sale: sale(c.clase) }
    }))
    return { lugares, porDefecto: this.estado.porDefecto }
  }

  anadir(n: NuevoLugar | unknown): Hecho<{ id: string }> {
    const clase = (n as { clase?: unknown })?.clase
    const id = `${typeof clase === 'string' && /^[a-z]+$/.test(clase) ? clase : 'sitio'}-${randomBytes(4).toString('hex')}`
    const c = normalizar(n, id)
    if (typeof c === 'string') return { ok: false, error: c }
    const clave = (n as { clave?: unknown }).clave
    if (c.clase === 'nube' && typeof clave === 'string' && clave.trim()) this.d.guardarClave(id, clave.trim())
    this.estado.lugares.push(c)
    this.guardar()
    return { ok: true, id }
  }

  quitar(id: string): Hecho {
    if (id === 'local') return { ok: false, error: 'Tu ordenador no se puede quitar.' }
    const antes = this.estado.lugares.length
    this.estado.lugares = this.estado.lugares.filter((l) => l.id !== id)
    if (this.estado.lugares.length === antes) return { ok: false, error: 'Ese sitio no existe.' }
    if (this.estado.porDefecto === id) this.estado.porDefecto = 'local'
    try { this.d.quitarClave(id) } catch { /* no había */ }
    this.guardar()
    return { ok: true }
  }

  elegir(id: string | null): Hecho<{ porDefecto: string }> {
    const x = id ?? 'local'
    if (!this.config(x)) return { ok: false, error: 'Ese sitio no existe.' }
    this.estado.porDefecto = x
    this.guardar()
    return { ok: true, porDefecto: x }
  }

  /** El entorno que se lleva al sitio: en tu ordenador, el de la jaula; fuera de él, solo lo declarado. */
  private entornoPara(c: ConfigLugar, env: Record<string, string | undefined>, permitidas: readonly string[]): Record<string, string> {
    return c.clase === 'local' ? enjaular(env, [...permitidas]).env : entornoParaFuera(env, permitidas)
  }

  /** Prueba un sitio de punta a punta con una copia de juguete: preparar, `echo`, escribir, traer el parche, verlo en tu
   *  copia y cerrar. Su recibo dice cada paso, cuánto tardó y dónde falló. */
  async probar(id: string): Promise<ReciboLugar> {
    const c = this.config(id)
    const cuando = Date.now()
    if (!c) return { id, clase: 'local', ok: false, frase: 'Ese sitio no existe.', pasos: [], cuando }
    const pasos: PasoPrueba[] = []
    const veto = sale(c.clase) ? this.d.salidaVetada(salidaDe(c)) : null
    if (veto) return { id, clase: c.clase, ok: false, frase: veto, pasos, cuando }
    const dir = await mkdtemp(join(tmpdir(), 'esme-probar-'))
    let s: Sesion | null = null
    let parche = ''
    const paso = async <T>(p: PasoPrueba['paso'], f: () => Promise<T>, bien: (x: T) => string | null = () => null): Promise<T> => {
      const t0 = Date.now()
      try {
        const x = await f()
        const mal = bien(x)
        pasos.push({ paso: p, ok: !mal, ms: Date.now() - t0, ...(mal ? { nota: mal } : {}) })
        if (mal) throw new Error(mal)
        return x
      } catch (e) {
        if (!pasos.some((q) => q.paso === p)) pasos.push({ paso: p, ok: false, ms: Date.now() - t0, nota: (e instanceof Error ? e.message : String(e)).slice(0, 400) })
        throw e
      }
    }
    try {
      const git = new Git(dir, this.correr)
      await git.bin(['init', '-q'])
      await writeFile(join(dir, 'LEEME.txt'), 'La copia de prueba de Esme.\n')
      await git.bin(['add', '-A']); await git.bin(['commit', '-q', '-m', 'prueba'])
      s = await paso('preparar', () => this.lugar(c).preparar({ ruta: dir, entorno: this.entornoPara(c, this.d.entorno?.() ?? process.env, []) }))
      await paso('ejecutar', () => s!.ejecutar('echo esme-prueba && cat LEEME.txt', { plazoMs: 60_000 }),
        (r) => (r.codigo === 0 && r.salida.includes('esme-prueba') && r.salida.includes('copia de prueba') ? null : `La orden acabó con ${r.motivo ?? `código ${r.codigo}`}: ${r.salida.slice(-300)}`))
      await paso('escribir', () => s!.escribir('esme-prueba.txt', `Escrito en ${c.nombre}.\n`))
      parche = await paso('traer', () => s!.traerCambios(), (p) => (p.includes('esme-prueba.txt') ? null : 'El parche no trajo el fichero escrito.'))
      await paso('aplicar', () => readFile(join(dir, 'esme-prueba.txt'), 'utf8'), (t) => (t === `Escrito en ${c.nombre}.\n` ? null : 'El fichero no llegó a tu copia.'))
      const abierta = s
      s = null
      await paso('cerrar', () => abierta.cerrar())
      const ms = pasos.reduce((t, p) => t + p.ms, 0)
      return { id, clase: c.clase, ok: true, pasos, parche: medirParche(parche), cuando,
        frase: `«${c.nombre}» funciona: preparó la copia, corrió una orden, escribió un fichero y el parche volvió a tu copia (${(ms / 1000).toFixed(1)} s).` }
    } catch (e) {
      const fallo = pasos.find((p) => !p.ok)
      return { id, clase: c.clase, ok: false, pasos, cuando,
        frase: `«${c.nombre}» falló al ${fallo?.paso ?? 'empezar'}: ${fallo?.nota ?? (e instanceof Error ? e.message : String(e))}` }
    } finally {
      if (s) await s.cerrar().catch(() => undefined)
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  // ── Las tareas ──────────────────────────────────────────────────────────────────────────────────────────────────

  /** Para la sesión del motor propio (ipc-taller → abrirSesionPropia): en tu ordenador, nada (todo como siempre); en otro
   *  sitio, las órdenes van allí y al cerrar se borra lo suyo. El sitio, el que pida la tarea (`config.donde`) o el de serie. */
  paraMotor(x: { cwd: string; env?: Record<string, string>; permitidas?: string[]; config?: Record<string, string> }): { ejecutar?: EjecutarManos; alCerrar?(): void } {
    const c = this.config(x.config?.donde ?? this.estado.porDefecto) ?? LOCAL
    if (c.clase === 'local') return {}
    this.recortar()
    const t: Trabajo = { cfg: c, cwd: x.cwd, env: { ...(this.d.entorno?.() ?? process.env), ...x.env }, permitidas: [...(x.permitidas ?? [])], corrio: false, activos: 0 }
    this.trabajos.set(x.cwd, t)
    return {
      ejecutar: async (orden, o) => {
        const r = await this.usar(t, async (s) => s.ejecutar(orden, { cwd: relative(t.raiz!, o.cwd) || '.', plazoMs: o.plazoMs }))
        const nota = c.clase === 'contenedor' ? notaSinRed(c, r.salida) : null
        return { ...r, ...(nota ? { salida: `${r.salida.trimEnd()}\n${nota}` } : {}) }
      },
      alCerrar: () => { void this.soltar(t) },
    }
  }

  /** La comprobación del recibo, en el sitio donde trabajó la tarea. null: la tarea trabaja en tu ordenador. */
  comprobar(dir: string, orden: string, o: { plazoMs?: number; senal?: AbortSignal } = {}): Promise<Resultado> | null {
    const t = this.trabajos.get(dir)
    if (!t) return null
    const t0 = Date.now()
    return this.usar(t, (s) => s.ejecutar(orden, { cwd: relative(t.raiz!, dir) || '.', plazoMs: o.plazoMs ?? PLAZO_MS, ...(o.senal ? { senal: o.senal } : {}),
      entorno: { CI: '1', FORCE_COLOR: '0', NO_COLOR: '1' } }))
      .then((r): Resultado => (r.motivo === 'tiempo' || r.motivo === 'parada' ? { ok: null, motivo: r.motivo } : leerFinal(r.codigo, r.salida, false)))
      .catch((): Resultado => ({ ok: null, motivo: 'no-corre' }))
      .then((r) => ({ ...r, ms: Date.now() - t0 }))
  }

  /** Dónde trabajó la tarea de esta carpeta, para su recibo. null: en tu ordenador (o aún no corrió nada fuera). */
  dondeDe(dir: string): DondeTarea | null {
    const t = this.trabajos.get(dir)
    if (!t || (!t.corrio && !t.veto)) return null
    const huella = huellaDe(t.cfg)
    return { id: t.cfg.id, clase: t.cfg.clase, nombre: t.cfg.nombre, frase: t.veto ?? fraseDonde(t.cfg), ...(huella ? { huella } : {}), ...(t.veto ? { vetado: true as const } : {}) }
  }

  /** La sesión de la tarea, preparada la primera vez que hace falta (y otra vez si se cerró por estar ociosa). */
  private sesion(t: Trabajo): Promise<Sesion> {
    if (t.veto) return Promise.reject(new Error(t.veto))
    if (t.sesion) return t.sesion
    if (sale(t.cfg.clase)) {
      const veto = this.d.salidaVetada(salidaDe(t.cfg))   // el de verdad: se anota en el registro de tu organización
      if (veto) { t.veto = veto; return Promise.reject(new Error(veto)) }
    }
    const p = (async () => {
      t.raiz ??= await raizDe(t.cwd, this.correr)
      return this.lugar(t.cfg).preparar({ ruta: t.raiz, entorno: this.entornoPara(t.cfg, t.env, t.permitidas) })
    })()
    t.sesion = p
    p.catch(() => { if (t.sesion === p) t.sesion = undefined })   // la próxima orden lo vuelve a intentar
    return p
  }

  private async usar<T>(t: Trabajo, f: (s: Sesion) => Promise<T>): Promise<T> {
    t.activos++
    clearTimeout(t.reloj)
    try {
      const s = await this.sesion(t)
      t.corrio = true
      return await f(s)
    } finally {
      t.activos--
      if (!t.activos && t.sesion) {
        t.reloj = setTimeout(() => { if (!t.activos) void this.soltar(t) }, this.ocioso)
        t.reloj.unref?.()
      }
    }
  }

  private async soltar(t: Trabajo): Promise<void> {
    clearTimeout(t.reloj)
    const p = t.sesion
    t.sesion = undefined
    if (p) await p.then((s) => s.cerrar(), () => undefined).catch(() => undefined)
  }

  /** Las tareas que ya acabaron no se guardan para siempre: solo su huella en el recibo, que ya tienen. */
  private recortar(): void {
    for (const [k, t] of this.trabajos) {
      if (this.trabajos.size < MAX_TRABAJOS) return
      if (!t.sesion && !t.activos) this.trabajos.delete(k)
    }
  }

  /** Al salir de la app: cierra (y borra) todo lo que esté abierto fuera. */
  async cerrarTodo(): Promise<void> {
    await Promise.all([...this.trabajos.values()].map((t) => this.soltar(t)))
  }
}

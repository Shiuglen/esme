// La organización en este ordenador (spec 2026-11-13-empresa): la política en vigor (firmada y anclada), el registro
// de auditoría y el gasto frente a los topes. Sin Electron: el disco, el registro de uso y el reloj se le pasan, para
// probarlo de verdad en una carpeta temporal. El proceso principal lo crea en empresa/ipc.ts.
//
// De dónde sale la política: primero la que el administrador pone en el sistema (como las políticas de un navegador:
// /etc/esme/politica.json en Linux, %ProgramData%\Esme en Windows, /Library/Application Support/Esme en macOS), que
// una persona sin permisos de administrador no puede tocar; si no hay, la que la persona carga en Esme. Si la guardada
// no cuadra, no se lanza nada hasta que llegue una buena: mejor parar que saltarse las reglas sin saberlo.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { extname, isAbsolute, join } from 'node:path'
import type { ModeloCatalogo } from '../catalogo/modelsdev'
import type { HechoTaller } from '../registro-prueba'
import type { Tarea } from '../taller/taller'
import type { Consumo } from '../uso/registro'
import type { HechoFuera } from '../mensajeria/rastro'
import { Auditoria, huellaCarpeta, type HechoAuditoria } from './auditoria'
import { comprobarAntesDeLanzar, comprobarSalida, permisoDeHerramienta, proveedorDeMotor, type Contexto, type Lanzamiento } from './control'
import { verificarPolitica, type Anclaje } from './firma'
import { dolares, evaluarTopes, inicios, sumarGasto, type Gasto } from './gasto'
import type { Control, Salida } from './gancho'
import { resumen, type Politica } from './politica'
import type { EstadoEmpresa, GastoEmpresa, ResultadoEmpresa } from './tipos'

type Precio = Pick<ModeloCatalogo, 'coste'>
export type TareaVista = Pick<Tarea, 'id' | 'motor' | 'motorNombre' | 'modelo' | 'carpeta' | 'estado'> & Partial<Pick<Tarea, 'origen' | 'relevoDe' | 'plan' | 'recibo' | 'uso' | 'esfuerzo' | 'cambios'>>
export type DepsEmpresa = {
  dir: string
  /** Dónde mira la política que pone el administrador en el sistema (la primera que exista). */
  sistema?: readonly string[]
  consumos(desde: number): Consumo[]
  precio(proveedor: string, modelo: string): Precio | undefined
  /** Quién usa este ordenador, como lo conoce la organización (su cuenta de Esme o su miembro del equipo). */
  quien(): string
  casa: string
  sinMayusculas: boolean
  local?(proveedor: string): boolean
  tarea?(id: string): TareaVista | undefined
  ahora?: () => number
}

/** Las rutas de sistema de cada plataforma, donde un administrador deja la política con sus herramientas de siempre. */
export function rutasDeSistema(plataforma: string, env: Record<string, string | undefined>): string[] {
  if (plataforma === 'win32') return [join(env.ProgramData || 'C:\\ProgramData', 'Esme', 'politica.json')]
  if (plataforma === 'darwin') return ['/Library/Application Support/Esme/politica.json']
  return ['/etc/esme/politica.json']
}

const FINALES = new Set(['lista', 'error', 'parada'])
const VIGENCIA_GASTO_MS = 5000   // el gasto se relee como mucho cada 5 s (cada llamada a un modelo pregunta)

export class ServicioEmpresa implements Control {
  readonly auditoria: Auditoria
  private politica: Politica | null = null
  private anclaje: Anclaje | null = null
  private danada: string | null = null
  private gestionada = false
  private gastoLeido: { cuando: number; g: Gasto } | null = null
  private porTarea = new Map<string, { usd: number; parada: boolean }>()
  private estadoGasto: 'ok' | 'aviso' | 'tope' = 'ok'
  private estados = new Map<string, string>()
  private negados = new Set<string>()
  private readonly ahora: () => number
  private readonly fichero: string

  constructor(private readonly d: DepsEmpresa) {
    this.ahora = d.ahora ?? Date.now
    this.fichero = join(d.dir, 'politica.json')
    this.auditoria = new Auditoria(join(d.dir, 'auditoria'), { ahora: this.ahora })
    this.cargar()
  }

  // ── La política ──

  private leerGuardado(): { sobre?: string; anclaje?: Anclaje } | null | 'rota' {
    if (!existsSync(this.fichero)) return null
    try { return JSON.parse(readFileSync(this.fichero, 'utf8')) } catch { return 'rota' }
  }
  private guardar(sobre: string | null, anclaje: Anclaje) {
    mkdirSync(this.d.dir, { recursive: true })
    const tmp = `${this.fichero}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ ...(sobre ? { sobre } : {}), anclaje }, null, 2))
    renameSync(tmp, this.fichero)
  }
  private aceptar(politica: Politica, anclaje: Anclaje, nueva: boolean) {
    this.politica = politica; this.anclaje = anclaje; this.danada = null
    if (nueva) this.anotar({ tipo: 'politica', organizacion: anclaje.organizacion, version: anclaje.version, huella: anclaje.huella })
    this.auditoria.podar(politica.auditoria?.retencionDias ?? 365)
  }

  /** Lee lo que hay: la del sistema primero; si no, la guardada. */
  cargar(): void {
    this.politica = null; this.anclaje = null; this.danada = null; this.gestionada = false
    const g = this.leerGuardado()
    const anclado = g && g !== 'rota' && g.anclaje && typeof g.anclaje.huella === 'string' ? g.anclaje : null
    const sistema = (this.d.sistema ?? []).find((r) => existsSync(r))
    if (sistema) {
      this.gestionada = true
      let texto = ''
      try { texto = readFileSync(sistema, 'utf8') } catch { /* sin permiso de lectura: se trata como dañada */ }
      const v = verificarPolitica(texto, anclado)
      if (!v.ok) { this.danada = `La política que tu organización puso en este ordenador no vale: ${v.motivo} Hasta que la arregle, no empieza nada nuevo.`; return }
      if (!v.igual) this.guardar(null, v.anclaje)
      this.aceptar(v.politica, v.anclaje, !v.igual)
      return
    }
    if (g === null) return
    if (g === 'rota' || typeof g.sobre !== 'string') { this.danada = 'La política guardada está dañada: carga otra vez la de tu organización. Hasta entonces, no empieza nada nuevo.'; this.anclaje = anclado; return }
    const v = verificarPolitica(g.sobre, anclado)
    if (!v.ok) { this.danada = `La política guardada no cuadra: ${v.motivo} Carga otra vez la de tu organización; hasta entonces, no empieza nada nuevo.`; this.anclaje = anclado; return }
    this.aceptar(v.politica, v.anclaje, false)
  }

  cargarPolitica(texto: unknown, huella?: unknown): ResultadoEmpresa<{ estado: EstadoEmpresa }> {
    if (this.gestionada) return { ok: false, error: 'La política de este ordenador la pone tu organización desde el sistema: no se cambia desde Esme.' }
    if (typeof texto !== 'string' || !texto.trim() || texto.length > 256 * 1024) return { ok: false, error: 'Pega o abre la política de tu organización (un fichero JSON firmado).' }
    const v = verificarPolitica(texto, this.anclaje, typeof huella === 'string' && huella.trim() ? { huellaEsperada: huella } : {})
    if (!v.ok) return { ok: false, error: v.motivo }
    try { this.guardar(texto, v.anclaje) } catch (e) { return { ok: false, error: `No se pudo guardar la política: ${e instanceof Error ? e.message : String(e)}` } }
    this.aceptar(v.politica, v.anclaje, !v.igual || !!this.danada)
    return { ok: true, estado: this.estado() }
  }

  quitar(): ResultadoEmpresa<{ estado: EstadoEmpresa }> {
    if (this.gestionada) return { ok: false, error: 'Esta política la puso tu organización en el sistema: solo ella la quita.' }
    if (!this.politica && !this.danada) return { ok: true, estado: this.estado() }
    if (!this.politica) return { ok: false, error: 'La política guardada no cuadra, así que no se sabe si deja quitarla: carga la de tu organización.' }
    if (!this.politica.permitirQuitar) return { ok: false, error: `Tu organización (${this.politica.organizacion.nombre}) no deja quitar su política desde Esme.` }
    this.anotar({ tipo: 'quitar', organizacion: this.politica.organizacion.id, version: this.politica.version })
    try { unlinkSync(this.fichero) } catch { /* ya no estaba */ }
    this.politica = null; this.anclaje = null; this.danada = null
    return { ok: true, estado: this.estado() }
  }

  estado(): EstadoEmpresa {
    const p = this.politica, c = this.auditoria.cabeza()
    return {
      organizacion: p ? { id: p.organizacion.id, nombre: p.organizacion.nombre } : this.anclaje ? { id: this.anclaje.organizacion, nombre: this.anclaje.nombre } : null,
      version: p?.version ?? null, huella: this.anclaje?.huella ?? null, gestionada: this.gestionada,
      sePuedeQuitar: !this.gestionada && (!p ? !this.danada : p.permitirQuitar),
      reglas: resumen(p), aviso: this.danada, registro: { entradas: c?.n ?? 0, cabeza: c },
    }
  }

  // ── El gasto ──

  private gastoActual(): Gasto {
    const ahora = this.ahora()
    if (this.gastoLeido && ahora - this.gastoLeido.cuando < VIGENCIA_GASTO_MS) return this.gastoLeido.g
    let g: Gasto = { dia: 0, mes: 0 }
    try { g = sumarGasto(this.d.consumos(inicios(ahora).mes), this.d.precio, ahora) } catch { /* sin registro de uso, sin gasto */ }
    this.gastoLeido = { cuando: ahora, g }
    return g
  }

  gasto(): GastoEmpresa {
    const g = this.gastoActual(), t = this.politica?.gasto
    if (!t) return { ...g, topes: null, estado: 'ok', frase: null }
    const e = evaluarTopes(g, t)
    const topes = { ...(t.personaDia !== undefined ? { dia: t.personaDia } : {}), ...(t.personaMes !== undefined ? { mes: t.personaMes } : {}),
      ...(t.tarea !== undefined ? { tarea: t.tarea } : {}), aviso: t.aviso, alLlegar: t.alLlegar }
    if (e.estado === 'ok') return { ...g, topes, estado: 'ok', frase: null }
    const por = e.periodo === 'dia' ? 'al día' : 'al mes'
    const frase = e.estado === 'tope'
      ? `Llegaste al tope de ${dolares(e.tope)} ${por} de tu organización${e.bloquea ? ': no empieza nada nuevo hasta que se renueve.' : ' (solo avisa).'}`
      : `Llevas ${dolares(e.gastado)} de ${dolares(e.tope)} ${por} (${Math.round(e.fraccion * 100)} %).`
    return { ...g, topes, estado: e.estado, frase }
  }

  // ── El control (gancho.ts) ──

  private contexto(): Contexto {
    return { politica: () => this.politica, danada: () => this.danada, gasto: () => this.gastoActual(), auditar: (h) => this.anotar(h),
      rutas: { casa: this.d.casa, sinMayusculas: this.d.sinMayusculas }, ...(this.d.local ? { local: this.d.local } : {}) }
  }
  antesDeLanzar(l: Lanzamiento, o?: { silencio?: boolean; sinGasto?: boolean }) { return comprobarAntesDeLanzar(this.contexto(), l, o) }
  salida(s: Salida, o?: { silencio?: boolean }) { return comprobarSalida(this.contexto(), s, o) }
  permiso(clase: string | undefined, tarea: string) {
    const r = permisoDeHerramienta(this.contexto(), clase)
    if (r === 'negar') this.negados.add(tarea)
    return r
  }
  trasGastar(tarea: string, usd: number): boolean {
    this.gastoLeido = null
    const p = this.politica, t = p?.gasto
    if (!p || !t) return false
    const e = evaluarTopes(this.gastoActual(), t)
    const rango = { ok: 0, aviso: 1, tope: 2 }
    if (e.estado !== 'ok' && rango[e.estado] > rango[this.estadoGasto]) this.anotar({ tipo: 'aviso-gasto', periodo: e.periodo, fraccion: e.fraccion })
    this.estadoGasto = e.estado
    const x = this.porTarea.get(tarea) ?? { usd: 0, parada: false }
    x.usd += Number.isFinite(usd) && usd > 0 ? usd : 0
    this.porTarea.set(tarea, x)
    if (t.tarea === undefined || x.parada || x.usd <= t.tarea) return false
    x.parada = true
    this.anotar({ tipo: 'bloqueo', donde: 'gasto', regla: 'gasto-tarea', tarea, coste: x.usd })
    return true
  }

  // ── Lo que pasa en las tareas, al registro ──

  private anotar(h: HechoAuditoria) {
    // sin organización no hay registro: Esme sola no cambia (lo de antes de quitarla sí se anota)
    if (!this.politica && !this.danada) return
    this.auditoria.anotar(h, this.d.quien())
  }

  /** Los hechos del Taller (los mismos que el registro de la prueba): lanzar, aplicar, deshacer y el paso a otra IA. */
  alHecho(h: HechoTaller): void {
    if (!this.politica) return
    if (h.tipo === 'lanzar') {
      const t = this.d.tarea?.(h.tarea)
      const p = proveedorDeMotor(h.motor, null, t?.motorNombre, this.d.local)
      const coste = t?.plan?.coste?.p50
      this.anotar({ tipo: 'lanzar', tarea: h.tarea, proveedor: p?.id ?? h.motor, ...(t?.modelo ? { modelo: t.modelo } : {}), ...(t?.esfuerzo ? { esfuerzo: t.esfuerzo } : {}),
        ...(t?.carpeta ? { carpeta: huellaCarpeta(t.carpeta, this.politica.organizacion.id) } : {}), ...(typeof coste === 'number' ? { coste } : {}),
        ...(t?.origen ? { origen: t.origen } : {}) })
      this.estados.set(h.tarea, t?.estado ?? 'preparando')
    } else if (h.tipo === 'relevo') {
      this.anotar({ tipo: 'relevo', tarea: h.tarea, de: h.de, proveedor: proveedorDeMotor(h.motor, null, undefined, this.d.local)?.id ?? h.motor })
      this.estados.set(h.tarea, 'preparando')
    } else if (h.tipo === 'aplicar') this.anotar({ tipo: 'aplicar', tarea: h.tarea, ficheros: h.ficheros })
    else if (h.tipo === 'deshacer') this.anotar({ tipo: 'deshacer', tarea: h.tarea })
    // trabajó fuera de tu ordenador (donde/): la clase del sitio y la huella del destino, mezclada con la organización
    else if (h.tipo === 'fuera') this.anotar({ tipo: 'fuera', tarea: h.tarea, donde: h.clase, ...(h.huella ? { huella: huellaCarpeta(h.huella, this.politica.organizacion.id) } : {}) })
  }

  /** Lo hecho desde un chat (Telegram…): un permiso, una tarea, aplicar, deshacer o parar, con las huellas de quién y dónde. */
  alFuera(h: HechoFuera): void {
    if (!this.politica) return
    this.anotar({ tipo: 'fuera', donde: h.canal, de: h.chat, estado: h.accion, ...(h.autor ? { por: h.autor } : {}), ...(h.tarea ? { tarea: h.tarea } : {}),
      ...(h.clase ? { clase: h.clase } : {}), ...(typeof h.concedido === 'boolean' ? { concedido: h.concedido } : {}) })
  }

  /** Lo que el Taller emite a la ventana: cómo acaba cada tarea (con su recibo) y los permisos. */
  alTaller(canal: string, dato: unknown): void {
    if (!this.politica) return
    if (canal === 'cambio') {
      const t = dato as TareaVista
      if (!t?.id) return
      const antes = this.estados.get(t.id)
      this.estados.set(t.id, t.estado)
      // solo lo que se vio trabajar en esta sesión: al abrir Esme, las ya acabadas no se anotan otra vez
      if (antes === undefined || antes === t.estado || !FINALES.has(t.estado) || FINALES.has(antes)) return
      const c = t.uso?.coste
      this.anotar({ tipo: 'resultado', tarea: t.id, estado: t.estado, ...(t.recibo ? { recibo: t.recibo.estado } : {}),
        ...(c && c.moneda === 'USD' ? { coste: c.cantidad } : {}), ...(t.cambios ? { ficheros: t.cambios.ficheros } : {}) })
    } else if (canal === 'evento') {
      const { id, evento: e } = (dato ?? {}) as { id?: string; evento?: { tipo?: string; clase?: string; concedido?: boolean } }
      if (!id || !e) return
      if (e.tipo === 'permiso') {
        const porPolitica = e.concedido === false && this.negados.delete(id)
        this.anotar({ tipo: 'permiso', tarea: id, ...(e.clase ? { clase: e.clase } : {}), concedido: !!e.concedido, por: porPolitica ? 'politica' : 'persona' })
      } else if (e.tipo === 'aprobado') {
        this.anotar({ tipo: 'permiso', tarea: id, ...(e.clase ? { clase: e.clase } : {}), concedido: true, por: 'acceso' })
      }
    }
  }

  // ── Ver y sacar el registro ──

  /** Lo anotado entre dos fechas (ms), lo último primero en importancia: como mucho las 2.000 más nuevas. */
  verAuditoria(o: { desde?: unknown; hasta?: unknown } = {}) {
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
    const desde = num(o?.desde), hasta = num(o?.hasta)
    return this.auditoria.leer({ ...(desde !== undefined ? { desde } : {}), ...(hasta !== undefined ? { hasta } : {}) }).slice(-2000)
  }
  verificarAuditoria() { return this.auditoria.verificar() }

  exportar(formato: unknown, ruta: unknown): ResultadoEmpresa<{ ruta: string; entradas: number }> {
    if (formato !== 'jsonl' && formato !== 'csv') return { ok: false, error: 'El registro se saca en JSONL o en CSV.' }
    if (typeof ruta !== 'string' || !isAbsolute(ruta)) return { ok: false, error: 'Elige dónde guardarlo.' }
    if (extname(ruta).toLowerCase() !== `.${formato}`) return { ok: false, error: `El fichero tiene que acabar en .${formato}.` }
    const contenido = this.auditoria.exportar(formato)
    try { writeFileSync(ruta, contenido, { flag: 'wx' }) } catch (e) {
      return { ok: false, error: (e as { code?: string }).code === 'EEXIST' ? 'Ya hay un fichero con ese nombre: elige otro.' : 'No se pudo guardar ahí.' }
    }
    const lineas = contenido.split('\n').filter((l) => l.trim()).length
    return { ok: true, ruta, entradas: formato === 'csv' ? lineas - 1 : lineas }
  }
}

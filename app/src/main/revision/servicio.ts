// El servicio de la revisión con prueba: arranca revisiones en segundo plano, cuenta cómo van, las guarda en un índice
// y las publica en GitHub solo cuando la persona lo pide. Sin Electron: ipc.ts lo conecta.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { nivelValido, type NivelEsfuerzo } from '../esfuerzo/niveles'
import type { RefPR } from './github'
import type { HallazgoValido } from './hallazgos'
import { origenDe, revisar, type DepsRevision } from './nucleo'
import type { EntradaRevision, EstadoRevision, OpcionesRevision, OrigenRevision, ProgresoRevision, ResultadoEmpezarRevision, ResultadoPublicar } from './tipos'

export type DepsServicioRevision = Omit<DepsRevision, 'progreso' | 'senal' | 'dir'> & {
  /** `<datos>/revisiones`: el índice y las copias de cada revisión mientras corre */
  raiz: string
  publicar(ref: RefPR, r: { cabeza: string; resumen: string; hallazgos: HallazgoValido[] }): Promise<{ url: string | null }>
  emitir?(p: ProgresoRevision): void
  alAcabar?(e: EstadoRevision): void
  nuevoId?: () => string
  correrRevision?: typeof revisar
}

const INDICE = 'indice.json'
const MAX_INDICE = 200
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

export class ServicioRevision {
  private estados = new Map<string, EstadoRevision>()
  private paradas = new Map<string, AbortController>()
  private esperas = new Map<string, Promise<EstadoRevision>>()
  private publicando = new Set<string>()
  private cargado: Promise<void> | null = null
  private escribiendo: Promise<void> = Promise.resolve()
  private readonly ahora: () => number

  constructor(private readonly d: DepsServicioRevision) { this.ahora = d.ahora ?? Date.now }

  private cargar(): Promise<void> {
    this.cargado ??= (async () => {
      try {
        const xs = JSON.parse(await readFile(join(this.d.raiz, INDICE), 'utf8')) as EstadoRevision[]
        for (const x of Array.isArray(xs) ? xs : []) {
          if (!x || typeof x.id !== 'string') continue
          this.estados.set(x.id, x.estado === 'trabajando' ? { ...x, estado: 'fallo', error: 'Esme se cerró mientras revisaba.' } : x)
        }
      } catch { /* sin índice todavía */ }
    })()
    return this.cargado
  }

  private guardarIndice(): Promise<void> {
    const xs = [...this.estados.values()].sort((a, b) => b.creada - a.creada).slice(0, MAX_INDICE)
    this.escribiendo = this.escribiendo.then(async () => {
      await mkdir(this.d.raiz, { recursive: true })
      const ruta = join(this.d.raiz, INDICE)
      await writeFile(`${ruta}.tmp`, JSON.stringify(xs, null, 2), 'utf8')
      await rename(`${ruta}.tmp`, ruta)
    }).catch(() => { /* se rehace en la próxima escritura */ })
    return this.escribiendo
  }

  async empezar(entrada: unknown, opciones?: unknown): Promise<ResultadoEmpezarRevision> {
    await this.cargar()
    const o = origenDe(entrada)
    if ('error' in o) return { ok: false, error: o.error }
    const op = (opciones && typeof opciones === 'object' ? opciones : {}) as OpcionesRevision
    const esfuerzo: NivelEsfuerzo = nivelValido(op.esfuerzo) ? op.esfuerzo : 'normal'
    // una rama tuya se prueba de serie; una PR de GitHub corre código ajeno: solo si se pide
    const probar = 'url' in o ? op.probar === true : op.probar !== false
    const id = this.d.nuevoId?.() ?? `rev-${randomUUID().slice(0, 8)}`
    const origen: OrigenRevision = 'url' in o ? { tipo: 'github', url: o.url, ...o.ref } : { tipo: 'local', carpeta: o.carpeta, base: o.base, cabeza: o.cabeza }
    const titulo = 'url' in o ? `${o.ref.dueño}/${o.ref.repo}#${o.ref.numero}` : `${o.cabeza} frente a ${o.base}`
    const e: EstadoRevision = { id, titulo, origen, esfuerzo, estado: 'trabajando', creada: this.ahora() }
    this.estados.set(id, e)
    const ac = new AbortController()
    this.paradas.set(id, ac)
    await this.guardarIndice()
    this.esperas.set(id, this.correr(e, entrada as EntradaRevision, probar, ac))
    return { ok: true, id }
  }

  private async correr(e: EstadoRevision, entrada: EntradaRevision, probar: boolean, ac: AbortController): Promise<EstadoRevision> {
    const poner = (x: Partial<EstadoRevision>) => { const n = { ...this.estados.get(e.id)!, ...x }; this.estados.set(e.id, n); return n }
    let fin: EstadoRevision
    try {
      const r = await (this.d.correrRevision ?? revisar)({ id: e.id, entrada, esfuerzo: e.esfuerzo, probar }, {
        ...this.d, dir: this.d.raiz, senal: ac.signal,
        progreso: (fase, texto) => { const p = { id: e.id, fase, texto }; poner({ progreso: p }); this.d.emitir?.(p) },
      })
      fin = poner({ estado: 'lista', acabada: this.ahora(), titulo: r.titulo || e.titulo, origen: r.origen, cabeza: r.cabeza, hallazgos: r.hallazgos, descartados: r.descartados, recibo: r.recibo })
    } catch (err) {
      fin = poner({ estado: 'fallo', acabada: this.ahora(), error: ac.signal.aborted ? 'La paraste.' : mensaje(err) })
    } finally { this.paradas.delete(e.id) }
    await this.guardarIndice()
    this.d.alAcabar?.(fin)
    return fin
  }

  async esperar(id: string): Promise<EstadoRevision | null> { return this.esperas.get(id) ?? this.estado(id) }

  async estado(id: unknown): Promise<EstadoRevision | null> {
    await this.cargar()
    return typeof id === 'string' ? this.estados.get(id) ?? null : null
  }

  async lista(): Promise<EstadoRevision[]> {
    await this.cargar()
    return [...this.estados.values()].sort((a, b) => b.creada - a.creada)
  }

  parar(id: unknown): boolean {
    const ac = typeof id === 'string' ? this.paradas.get(id) : undefined
    if (!ac) return false
    ac.abort(); return true
  }

  /** Publica en GitHub la revisión acabada. Solo con esta llamada expresa; una vez por revisión. */
  async publicar(id: unknown): Promise<ResultadoPublicar> {
    const e = await this.estado(id)
    if (!e) return { ok: false, error: 'No conozco esa revisión.' }
    if (e.origen.tipo !== 'github') return { ok: false, error: 'Solo se publican las revisiones de una PR de GitHub; la de una rama local se queda en Esme.' }
    if (e.estado !== 'lista' || !e.recibo || !e.cabeza) return { ok: false, error: 'Esa revisión no ha terminado.' }
    if (e.publicada) return { ok: false, error: 'Ya está publicada.' }
    if (this.publicando.has(e.id)) return { ok: false, error: 'Se está publicando.' }
    this.publicando.add(e.id)
    try {
      const { dueño, repo, numero } = e.origen
      const resumen = `**Revisión con prueba** (${e.recibo.estado}): ${e.recibo.frase}`
      const r = await this.d.publicar({ dueño, repo, numero }, { cabeza: e.cabeza, resumen, hallazgos: e.hallazgos ?? [] })
      this.estados.set(e.id, { ...e, publicada: { url: r.url, cuando: this.ahora() } })
      await this.guardarIndice()
      return { ok: true, url: r.url }
    } catch (err) { return { ok: false, error: mensaje(err) } } finally { this.publicando.delete(e.id) }
  }

  enMarcha(): number { return this.paradas.size }
  pararTodo(): void { for (const ac of this.paradas.values()) ac.abort() }
}

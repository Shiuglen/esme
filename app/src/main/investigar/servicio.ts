// El servicio de «investigar comprobado»: arranca investigaciones en segundo plano, cuenta cómo van, las guarda donde
// toca y las vuelve a comprobar cuando se le pide. Sin Electron (lo de fuera entra por `DepsServicio`): ipc.ts lo
// conecta con la ventana y con las IAs de la persona.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { nivelValido, type NivelEsfuerzo } from '../esfuerzo/niveles'
import { apuntarRecomprobacion, guardar, leerGuardado, recomprobar } from './guardado'
import { Parada, investigar, type IA, type ResultadoInvestigacion, type Web } from './nucleo'
import type { EstadoInvestigacion, Progreso, ResultadoEmpezar, ResultadoRecomprobar } from './tipos'

export type PeticionInvestigar = { pregunta: unknown; esfuerzo?: unknown; carpeta?: unknown }
export type DepsServicio = {
  /** `<datos>/investigaciones`: el índice y, si no se pide otra carpeta, cada investigación */
  raiz: string
  /** las IAs con sitio y la web, en el momento de empezar (o por qué no se puede) */
  preparar(): Promise<{ web: Web; ia: IA; otra: IA | null } | { error: string }>
  /** para recomprobar basta con leer la web */
  leer: Web['leer']
  ahora?: () => number
  nuevoId?: () => string
  emitir?(p: Progreso): void
  /** cada investigación acabada, para el Uso (fichas por proveedor) */
  alAcabar?(e: EstadoInvestigacion): void
  correr?: typeof investigar
}

const INDICE = 'indice.json'
const MAX_INDICE = 200
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

export class ServicioInvestigar {
  private estados = new Map<string, EstadoInvestigacion>()
  private paradas = new Map<string, AbortController>()
  private esperas = new Map<string, Promise<EstadoInvestigacion>>()
  private cargado: Promise<void> | null = null
  private escribiendo: Promise<void> = Promise.resolve()
  private readonly ahora: () => number

  constructor(private readonly d: DepsServicio) { this.ahora = d.ahora ?? Date.now }

  /** El índice del disco. Lo que quedó «trabajando» cuando se cerró Esme pasa a «parada». */
  private cargar(): Promise<void> {
    this.cargado ??= (async () => {
      try {
        const xs = JSON.parse(await readFile(join(this.d.raiz, INDICE), 'utf8')) as EstadoInvestigacion[]
        for (const x of Array.isArray(xs) ? xs : []) {
          if (!x || typeof x.id !== 'string') continue
          this.estados.set(x.id, x.estado === 'trabajando' ? { ...x, estado: 'parada', error: 'Esme se cerró mientras investigaba.' } : x)
        }
      } catch { /* sin índice todavía */ }
    })()
    return this.cargado
  }

  private guardarIndice(): Promise<void> {
    const xs = [...this.estados.values()].sort((a, b) => b.creada - a.creada).slice(0, MAX_INDICE).map(({ informe: _i, ...x }) => x)
    this.escribiendo = this.escribiendo.then(async () => {
      await mkdir(this.d.raiz, { recursive: true })
      const ruta = join(this.d.raiz, INDICE)
      await writeFile(`${ruta}.tmp`, JSON.stringify(xs, null, 2), 'utf8')
      await rename(`${ruta}.tmp`, ruta)
    }).catch(() => { /* el índice se rehace en la próxima escritura */ })
    return this.escribiendo
  }

  async empezar(p: PeticionInvestigar): Promise<ResultadoEmpezar> {
    await this.cargar()
    const pregunta = typeof p.pregunta === 'string' ? p.pregunta.trim() : ''
    if (pregunta.length < 3) return { ok: false, error: 'Escribe qué quieres investigar.' }
    if (pregunta.length > 2_000) return { ok: false, error: 'La pregunta es demasiado larga (como mucho 2.000 caracteres).' }
    const esfuerzo: NivelEsfuerzo = nivelValido(p.esfuerzo) ? p.esfuerzo : 'normal'
    if (p.carpeta !== undefined && p.carpeta !== null && (typeof p.carpeta !== 'string' || !isAbsolute(p.carpeta))) return { ok: false, error: 'La carpeta tiene que ser una ruta completa.' }
    const preparado = await this.d.preparar()
    if ('error' in preparado) return { ok: false, error: preparado.error }
    const id = this.d.nuevoId?.() ?? `inv-${randomUUID().slice(0, 8)}`
    // en una carpeta tuya, una subcarpeta propia: nunca se pisa un informe.md que ya estuviera ahí
    const carpeta = typeof p.carpeta === 'string' ? join(p.carpeta, `investigacion-${id}`) : join(this.d.raiz, id)
    const e: EstadoInvestigacion = { id, pregunta, esfuerzo, estado: 'trabajando', creada: this.ahora(), carpeta }
    this.estados.set(id, e)
    const ac = new AbortController()
    this.paradas.set(id, ac)
    await this.guardarIndice()
    this.esperas.set(id, this.correr(e, preparado, ac))
    return { ok: true, id }
  }

  private async correr(e: EstadoInvestigacion, p: { web: Web; ia: IA; otra: IA | null }, ac: AbortController): Promise<EstadoInvestigacion> {
    const poner = (x: Partial<EstadoInvestigacion>) => { const n = { ...this.estados.get(e.id)!, ...x }; this.estados.set(e.id, n); return n }
    let fin: EstadoInvestigacion
    try {
      const r: ResultadoInvestigacion = await (this.d.correr ?? investigar)({ pregunta: e.pregunta, esfuerzo: e.esfuerzo }, {
        web: p.web, ia: p.ia, otra: p.otra, signal: ac.signal, ahora: this.ahora,
        progreso: (x) => { const pr = { ...x, id: e.id }; poner({ progreso: pr }); this.d.emitir?.(pr) },
      })
      this.d.emitir?.({ id: e.id, fase: 'guardar', vuelta: r.recibo.cifras.vueltas, texto: 'Guardando el informe y sus fuentes', fuentes: r.recibo.cifras.fuentes, afirmaciones: r.recibo.cifras.afirmaciones, comprobadas: r.recibo.cifras.comprobadas, descartadas: r.recibo.cifras.descartadas })
      await guardar(e.carpeta!, { id: e.id, pregunta: e.pregunta, esfuerzo: e.esfuerzo, creada: e.creada }, r)
      fin = poner({ estado: 'lista', acabada: this.ahora(), informe: r.informe, recibo: r.recibo })
    } catch (err) {
      fin = err instanceof Parada || ac.signal.aborted
        ? poner({ estado: 'parada', acabada: this.ahora(), error: 'La paraste.' })
        : poner({ estado: 'fallo', acabada: this.ahora(), error: mensaje(err) })
    } finally { this.paradas.delete(e.id) }
    await this.guardarIndice()
    this.d.alAcabar?.(fin)
    return fin
  }

  /** Para la herramienta de la conversación: espera a que acabe. */
  async esperar(id: string): Promise<EstadoInvestigacion | null> {
    const w = this.esperas.get(id)
    return w ? w : this.estado(id)
  }

  async estado(id: unknown): Promise<EstadoInvestigacion | null> {
    await this.cargar()
    if (typeof id !== 'string') return null
    const e = this.estados.get(id)
    if (!e) return null
    if (e.informe || e.estado !== 'lista' || !e.carpeta) return e
    try { return { ...e, informe: await readFile(join(e.carpeta, 'informe.md'), 'utf8') } } catch { return e }
  }

  /** Las investigaciones, la más reciente primero, sin el texto del informe (para listar es mucho). */
  async lista(): Promise<EstadoInvestigacion[]> {
    await this.cargar()
    return [...this.estados.values()].sort((a, b) => b.creada - a.creada).map(({ informe: _i, ...x }) => x)
  }

  parar(id: unknown): boolean {
    const ac = typeof id === 'string' ? this.paradas.get(id) : undefined
    if (!ac) return false
    ac.abort(); return true
  }

  /** Vuelve a descargar cada fuente y busca otra vez cada cita. Lo apunta en su `fuentes.json` y en el índice. */
  async recomprobar(id: unknown): Promise<ResultadoRecomprobar> {
    const e = await this.estado(id)
    if (!e?.carpeta) return { ok: false, error: 'No conozco esa investigación.' }
    if (e.estado !== 'lista') return { ok: false, error: 'Esa investigación no terminó: no hay citas que volver a mirar.' }
    try {
      const { guardado, informe } = await leerGuardado(e.carpeta)
      const r = await recomprobar(guardado, informe, this.d.leer, this.ahora)
      await apuntarRecomprobacion(e.carpeta, r)
      const { informe: _i, ...sinInforme } = e
      this.estados.set(e.id, { ...sinInforme, recomprobacion: r })
      await this.guardarIndice()
      return { ok: true, recomprobacion: r }
    } catch (err) { return { ok: false, error: `No se pudo volver a comprobar: ${mensaje(err)}` } }
  }

  /** Lo que queda en marcha (para no cerrar Esme a mitad sin avisar). */
  enMarcha(): number { return this.paradas.size }
  pararTodo(): void { for (const ac of this.paradas.values()) ac.abort() }
}

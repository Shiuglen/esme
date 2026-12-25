// Los escritorios aislados abiertos, con su rastro: uno por tarea (o los que abra la ventana). Sin Electron: la pantalla,
// los modelos y el juez llegan inyectados (ipc.ts los da). En reposo no hay nada: un escritorio se abre al usarlo y se
// cierra solo a los 10 minutos sin uso, guardando su rastro.
import { randomBytes } from 'node:crypto'
import { lineaDe, validarAccion } from './acciones'
import { conFoco, resolverRef } from './arbol'
import { usarEscritorio, type JuezEscritorio } from './bucle'
import { permisoDe } from './permiso'
import type { Proponedor } from './propuesta'
import { RastroEscritorio } from './rastro'
import type { AccionEscritorio, AvisoPaso, ClasePermiso, Disponible, Pantalla, PasoEscritorio, ReciboEscritorio, RespuestaAccion, RespuestaCaptura, ResultadoUso } from './tipos'

export type ModeloEscritorio = { proponer: Proponedor; nombre: string; empresa: string; precio?: { entrada: number; salida: number } }
export type DepsServicio = {
  disponible(): Disponible
  abrirPantalla(): Promise<Pantalla>
  secretos(): string[]
  programas(): string[]
  /** Una IA con visión de las de la persona (la pedida, o la primera que vea imágenes). */
  modelo(id?: string): Promise<ModeloEscritorio | null>
  /** Una IA con visión de OTRA empresa para juzgar. */
  juez(empresaQueActua: string): Promise<JuezEscritorio | null>
  /** Leer el texto de una captura (tesseract), si está. */
  leerTexto?: ((png: Uint8Array) => Promise<string>) | null
  guardarCaptura?(sha: string, png: Uint8Array): void
  guardarRastro?(id: string, datos: { pasos: PasoEscritorio[]; recibo: ReciboEscritorio }): void
  alPaso?(a: AvisoPaso): void
  reloj?(): number
}
export type PedirPermiso = (c: { clase: ClasePermiso; motivo: string }) => Promise<boolean>
type Sesion = { pantalla: Pantalla; rastro: RastroEscritorio; declarada: boolean; uso: number; ocupada: boolean }

const MS_SIN_USO = 10 * 60_000
const mal = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })

export class ServicioEscritorio {
  private sesiones = new Map<string, Sesion>()
  private abriendo = new Map<string, Promise<Sesion>>()
  private reloj: NodeJS.Timeout | null = null
  constructor(private readonly d: DepsServicio) {}

  private ahora() { return this.d.reloj?.() ?? Date.now() }
  ids(): string[] { return [...this.sesiones.keys()] }

  /** La sesión con ese id; se abre al usarla. Si no hay escritorio aislado aquí, error con su porqué. */
  private async sesion(id: string, declarada = false): Promise<Sesion> {
    const ya = this.sesiones.get(id)
    if (ya) { ya.uso = this.ahora(); if (declarada) ya.declarada = true; return ya }
    const enCurso = this.abriendo.get(id)
    if (enCurso) return enCurso
    const disp = this.d.disponible()
    if (!disp.ok) throw new Error(disp.porque)
    const p = this.d.abrirPantalla().then((pantalla) => {
      const s: Sesion = { pantalla, rastro: new RastroEscritorio(this.d.reloj ? () => this.ahora() : undefined), declarada, uso: this.ahora(), ocupada: false }
      this.sesiones.set(id, s)
      this.abriendo.delete(id)
      this.vigilar()
      return s
    }, (e) => { this.abriendo.delete(id); throw e })
    this.abriendo.set(id, p)
    return p
  }

  private vigilar() {
    if (this.reloj) return
    this.reloj = setInterval(() => { void this.podar() }, 60_000)
    this.reloj.unref?.()
  }
  /** Cierra los que llevan 10 minutos sin uso (y no están trabajando). */
  async podar(): Promise<void> {
    for (const [id, s] of this.sesiones) if (!s.ocupada && this.ahora() - s.uso > MS_SIN_USO) await this.cerrar(id)
  }

  private avisar(id: string, paso: PasoEscritorio, png?: Uint8Array) {
    if (png) this.d.guardarCaptura?.(paso.despues ?? '', png)
    this.d.alPaso?.({ id, paso, ...(png ? { captura: Buffer.from(png).toString('base64') } : {}) })
  }

  /** Abre un escritorio para la ventana (la persona lo abre: cuenta como declarado) y, si se pide, un programa. */
  async abrir(o: { programa?: string; args?: string[] } = {}, pedirPermiso: PedirPermiso = async () => false): Promise<{ ok: true; id: string; ancho: number; alto: number } | { ok: false; error: string }> {
    const id = `ventana-${randomBytes(4).toString('hex')}`
    try {
      const s = await this.sesion(id, true)
      if (o.programa) {
        const r = await this.accion(id, { op: 'abrir', programa: o.programa, ...(o.args ? { args: o.args } : {}) }, pedirPermiso)
        if (!r.ok) { await this.cerrar(id); return { ok: false, error: r.error } }
      }
      return { ok: true, id, ...s.pantalla.tamano() }
    } catch (e) { return mal(e) }
  }

  async captura(id: string): Promise<RespuestaCaptura> {
    const s = this.sesiones.get(id)
    if (!s) return { ok: false, error: 'ese escritorio no está abierto' }
    s.uso = this.ahora()
    try { const c = await s.pantalla.captura(); return { ok: true, base64: Buffer.from(c.png).toString('base64'), sha256: c.sha256, ancho: c.ancho, alto: c.alto } } catch (e) { return mal(e) }
  }

  /** Una acción suelta, en coordenadas de la pantalla (la ventana ve la captura entera). Lo que tiene consecuencias
   *  pasa por `pedirPermiso`; lo que no se hace nunca, no se hace. Queda en el rastro con sus huellas. */
  async accion(id: string, crudo: unknown, pedirPermiso: PedirPermiso): Promise<RespuestaAccion> {
    const s = this.sesiones.get(id)
    if (!s) return { ok: false, error: 'ese escritorio no está abierto' }
    s.uso = this.ahora()
    const v = validarAccion(crudo)
    if (!v.ok) return { ok: false, error: v.error }
    let a: AccionEscritorio = v.valor
    const arbol = await s.pantalla.arbol?.().catch(() => null) ?? null
    let elemento = null
    if (a.ref) {
      const r = resolverRef(a.ref, arbol)
      if (!r.ok) return { ok: false, error: r.error }
      elemento = r.elemento
      a = { ...a, x: r.punto.x, y: r.punto.y }
    }
    const dec = permisoDe(a, { declarada: s.declarada, programas: this.d.programas(), secretos: this.d.secretos(), foco: conFoco(arbol), elemento })
    if (dec.tipo === 'nunca') return { ok: false, error: dec.motivo }
    if (dec.tipo === 'pregunta') {
      if (!(await pedirPermiso({ clase: dec.clase, motivo: dec.motivo }))) return { ok: false, error: `Te necesita: ${dec.motivo}`, teNecesita: { clase: dec.clase, motivo: dec.motivo } }
      if (dec.clase === 'escritorio') s.declarada = true
    }
    const sensible = dec.tipo === 'pregunta' && dec.clase === 'campo-sensible'
    const antes = await s.pantalla.captura()
    const t0 = this.ahora()
    let ok = true, nota: string | undefined
    try { await s.pantalla.accion(a) } catch (e) { ok = false; nota = e instanceof Error ? e.message : String(e) }
    const despues = await s.pantalla.captura()
    const paso = s.rastro.anotar({ op: a.op, linea: lineaDe(a, { ocultarTexto: sensible }), accion: sensible && a.texto ? { ...a, texto: '•'.repeat([...a.texto].length) } : a,
      antes: antes.sha256, despues: despues.sha256, ok, ms: this.ahora() - t0, ...(nota ? { nota } : {}) })
    this.avisar(id, paso, despues.png)
    return ok ? { ok: true, paso } : { ok: false, error: nota ?? 'no se pudo' }
  }

  /** El bucle entero en el escritorio `id` (se abre si no lo está). `declarada`: la tarea dijo que usa el escritorio. */
  async usar(o: { objetivo: string; texto?: string; id?: string; maxPasos?: number; modelo?: string; programa?: string; args?: string[]; declarada?: boolean },
    pedirPermiso: PedirPermiso, señal?: AbortSignal): Promise<({ ok: true; id: string } & ResultadoUso) | { ok: false; error: string }> {
    if (!o.objetivo?.trim()) return { ok: false, error: 'Falta el objetivo.' }
    const id = o.id ?? `ventana-${randomBytes(4).toString('hex')}`
    try {
      const m = await this.d.modelo(o.modelo)
      if (!m) return { ok: false, error: 'No hay una IA con visión entre las tuyas: conecta una que vea imágenes.' }
      const s = await this.sesion(id, o.declarada === true)
      if (s.ocupada) return { ok: false, error: 'Ese escritorio ya está trabajando.' }
      s.ocupada = true
      try {
        if (o.programa) {
          const r = await this.accion(id, { op: 'abrir', programa: o.programa, ...(o.args ? { args: o.args } : {}) }, pedirPermiso)
          if (!r.ok) return { ok: false, error: r.error }
        }
        const contexto = { declarada: s.declarada, programas: this.d.programas(), secretos: this.d.secretos() }
        const r = await usarEscritorio({ objetivo: o.objetivo, ...(o.texto ? { texto: o.texto } : {}), ...(o.maxPasos ? { maxPasos: o.maxPasos } : {}), ...(señal ? { señal } : {}) }, {
          pantalla: s.pantalla, proponer: m.proponer, nombreModelo: m.nombre, rastro: s.rastro, contexto, pedirPermiso,
          juez: await this.d.juez(m.empresa), leerTexto: this.d.leerTexto ?? null, ...(m.precio ? { precio: m.precio } : {}),
          alPaso: (p, png) => { s.uso = this.ahora(); this.avisar(id, p, png) },
          ...(this.d.reloj ? { reloj: () => this.ahora() } : {}),
        })
        s.declarada = contexto.declarada
        return { ok: true, id, ...r }
      } finally { s.ocupada = false; s.uso = this.ahora() }
    } catch (e) { return mal(e) }
  }

  rastro(id: string): { pasos: PasoEscritorio[]; recibo: ReciboEscritorio } | null {
    const s = this.sesiones.get(id)
    return s ? { pasos: s.rastro.pasos, recibo: s.rastro.recibo() } : null
  }

  async cerrar(id: string): Promise<{ ok: true }> {
    const s = this.sesiones.get(id)
    if (!s) return { ok: true }
    this.sesiones.delete(id)
    if (!this.sesiones.size && this.reloj) { clearInterval(this.reloj); this.reloj = null }
    if (s.rastro.pasos.length) this.d.guardarRastro?.(id, { pasos: s.rastro.pasos, recibo: s.rastro.recibo() })
    await s.pantalla.cerrar().catch(() => {})
    return { ok: true }
  }

  async cerrarTodo(): Promise<void> { for (const id of [...this.sesiones.keys()]) await this.cerrar(id) }
}

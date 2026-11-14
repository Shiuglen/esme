// Esme sin ti: el servicio que sigue cuando cierras la ventana. Mira las tareas (cada cambio del Taller pasa por aquí), avisa
// fuera de la ventana de lo que te necesita, mantiene despierto el ordenador solo mientras algo trabaja, se apunta a
// arrancar con el ordenador cuando tiene algo que hacer y, al volver, retoma lo que se cortó. Electron queda fuera (index.ts
// le da las manos): aquí todo se puede probar con dobles.
import { avisosAlVolver, avisosDeCambio, pasaElFiltro, resumenFondo, teNecesitan, type AvisoFondo, type TareaAviso, type TeNecesita } from './avisos'
import { quiereArrancar, type Arranque } from './arranque'
import { validarCambio, type PreferenciasFondo } from './preferencias'
import { queRetomar, type Decision } from './retomar'

export type EstadoFondo = {
  preferencias: PreferenciasFondo
  arranque: { disponible: boolean; activo: boolean; motivo?: string }
  /** el ordenador se mantiene despierto ahora mismo porque algo trabaja */
  despierto: boolean
  resumen: string
  pendiente: { trabajando: number; teNecesitan: number; programados: number; proxima: number | null }
  teNecesitan: TeNecesita[]
  /** lo que pasó al arrancar esta vez (y cuándo): lo que siguió solo y lo que te espera (null hasta que se decide) */
  alVolver: { cuando: number; retomadas: { id: string; titulo: string }[]; esperan: { id: string; titulo: string; motivo: string }[] } | null
}

export type DepsFondo = {
  preferencias(): PreferenciasFondo
  guardar(c: Partial<PreferenciasFondo>): PreferenciasFondo
  tareas(): TareaAviso[]
  programadas(): { programados: number; proxima: number | null }
  /** la ventana está a la vista y con el foco: lo que pase ya lo ves en ella */
  ventanaAtendida(): boolean
  notificar(a: AvisoFondo): void
  despierto(si: boolean): void
  arranque: Arranque
  retomar(id: string): Promise<void>
  emitir(e: EstadoFondo): void
  ahora?(): number
  /** entre una tarea retomada y la siguiente: que no arranquen todas en el mismo segundo */
  esperaEntreRetomes?: number
  /** Cada aviso, también a otro sitio (mensajeria/: Telegram, ntfy), que decide con sus propias preferencias. */
  fuera?(a: AvisoFondo): void
}

const TRABAJANDO = new Set(['trabajando', 'preparando'])

export class Fondo {
  private vistas = new Map<string, TareaAviso>()
  private alVolver: EstadoFondo['alVolver'] = null
  private despiertoAhora = false
  private arranqueAplicado: boolean | null = null

  constructor(private readonly d: DepsFondo) {}

  private ahora() { return this.d.ahora?.() ?? Date.now() }

  /** Con el Taller ya cargado: lo que hay se da por visto (no se avisa de lo de antes) y lo que se cortó, sigue o te espera. */
  async arrancar(): Promise<Decision> {
    for (const t of this.d.tareas()) this.vistas.set(t.id, t)
    try { this.arranqueAplicado = this.d.arranque.disponible ? this.d.arranque.activo() : null } catch { this.arranqueAplicado = null }
    const decision = queRetomar(this.d.tareas(), { ahora: this.ahora(), politica: this.d.preferencias().retomar })
    const hechas: Decision = { retomar: [], dejar: [...decision.dejar] }
    for (const [i, x] of decision.retomar.entries()) {
      if (i > 0 && this.d.esperaEntreRetomes) await new Promise((ok) => setTimeout(ok, this.d.esperaEntreRetomes))
      try { await this.d.retomar(x.id); hechas.retomar.push(x) }
      catch (e) { hechas.dejar.push({ ...x, motivo: e instanceof Error ? e.message : String(e) }) }
    }
    this.alVolver = { cuando: this.ahora(), retomadas: hechas.retomar, esperan: hechas.dejar }
    for (const a of avisosAlVolver(hechas)) this.avisar(a)
    this.actualizar()
    return hechas
  }

  /** Cada cambio de una tarea: lo que hay que avisar, y el resto (despierto, arranque, la línea del reloj) al día. */
  alCambiar(t: TareaAviso): void {
    const avisos = avisosDeCambio(this.vistas.get(t.id), t)
    this.vistas.set(t.id, t)
    for (const a of avisos) this.avisar(a)
    this.actualizar()
  }

  /** Un aviso pasa si lo quieres y no estás mirando la ventana (en ella ya lo ves, con su sonido). */
  avisar(a: AvisoFondo): void {
    // fuera de este ordenador (el móvil) no importa si miras la ventana: allí decide su propio filtro
    try { this.d.fuera?.(a) } catch { /* la mensajería no tumba los avisos de aquí */ }
    if (!pasaElFiltro(a, this.d.preferencias().avisos) || this.d.ventanaAtendida()) return
    try { this.d.notificar(a) } catch { /* sin avisos del sistema: la ventana sigue contándolo */ }
  }

  estado(): EstadoFondo {
    const tareas = this.d.tareas()
    const prefs = this.d.preferencias()
    const lista = teNecesitan(tareas)
    const { programados, proxima } = this.d.programadas()
    const trabajando = tareas.filter((t) => TRABAJANDO.has(t.estado)).length
    const pendiente = { trabajando, teNecesitan: lista.length, programados, proxima }
    let activo = false
    try { activo = this.d.arranque.disponible && (this.arranqueAplicado ?? this.d.arranque.activo()) } catch { /* no se sabe: apagado */ }
    return {
      preferencias: prefs,
      arranque: { disponible: this.d.arranque.disponible, activo, ...(this.d.arranque.motivo ? { motivo: this.d.arranque.motivo } : {}) },
      despierto: this.despiertoAhora, resumen: resumenFondo(pendiente), pendiente, teNecesitan: lista, alVolver: this.alVolver,
    }
  }

  /** Recalcula y aplica: despierto solo mientras algo trabaja; arrancar con el ordenador según tu ajuste. */
  actualizar(): EstadoFondo {
    const prefs = this.d.preferencias()
    const tareas = this.d.tareas()
    const trabajando = tareas.filter((t) => TRABAJANDO.has(t.estado)).length
    const despierto = prefs.despierto === 'trabajando' && trabajando > 0
    if (despierto !== this.despiertoAhora) { this.despiertoAhora = despierto; try { this.d.despierto(despierto) } catch { /* el sistema no deja: se sigue igual */ } }
    if (this.d.arranque.disponible) {
      const quiere = quiereArrancar(prefs.conElOrdenador, { programados: this.d.programadas().programados, trabajando })
      // solo se toca el sistema cuando cambia lo que se quiere: no en cada cambio de cada tarea
      if (quiere !== this.arranqueAplicado) {
        try { this.d.arranque.poner(quiere); this.arranqueAplicado = quiere } catch (e) { console.error('[fondo] no pude cambiar el arranque:', e instanceof Error ? e.message : e) }
      }
    }
    const e = this.estado()
    this.d.emitir(e)
    return e
  }

  ajustar(v: unknown): { ok: true; estado: EstadoFondo } | { ok: false; error: string } {
    const r = validarCambio(v)
    if (!r.ok) return r
    if (r.valor.conElOrdenador && r.valor.conElOrdenador !== 'nunca' && !this.d.arranque.disponible)
      return { ok: false, error: this.d.arranque.motivo ?? 'Aquí no se puede arrancar con el ordenador.' }
    this.d.guardar(r.valor)
    return { ok: true, estado: this.actualizar() }
  }
}

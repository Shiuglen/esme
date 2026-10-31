// El director de los proyectos: el que hace que el plan pase. Escucha al Taller (cada cambio y cada evento de sus
// tareas), apunta en el registro de cada proyecto solo lo que cambió (hilo-de-tareas.ts) y arranca los hilos que el plan
// diga (plan.ts), cada uno con su contexto (contexto.ts) y, si sus dependencias acabaron sin traerse a casa, con ese
// trabajo dentro de su copia (el testigo). No decide nada que no sea una regla: el juicio es de la coordinadora.
// Tampoco trae nada a casa solo: traer los cambios a tu carpeta es tuyo (o de la coordinadora, si se lo permites).
// Habla con el Taller por un puerto (PuertoTaller): en la app es el Taller de verdad; en las pruebas, uno falso.
import { Almacen } from './almacen'
import { encargoDeHilo, notasDelMensaje } from './contexto'
import { eventosDeTarea, pasosDePlan, type TareaVista } from './hilo-de-tareas'
import { QUIETOS, VIVOS, type Autor, type EstadoProyecto, type EventoProyecto, type Hilo } from './modelo'
import { llevadoPor, llevaTodo, planificar, testigosPara } from './plan'
import { aplicar } from './reductor'

export type PuertoTaller = {
  /** Lanza una tarea. Sin motor, el que elija Esme (el que más acierta, lo gratis primero). */
  lanzar(p: { motor?: string; carpeta: string | null; texto: string; titulo: string; parche?: string }): Promise<{ id: string } | { error: string }>
  tarea(id: string): TareaVista | undefined
  /** El trabajo de la copia de una tarea, como parche (vacío si no tocó nada). */
  parche(id: string): Promise<string>
  /** Lo último que dijo el motor de una tarea (para sus notas). */
  ultimoTexto(id: string): Promise<string>
  parar(id: string): Promise<void>
  aplicar(id: string): Promise<{ ok: true } | { ok: false; error: string }>
  /** Le dice algo al motor de una tarea: si trabaja, sin cortarle lo hecho (la corrección en caliente); si está quieta,
   *  como un turno más. */
  decir(id: string, texto: string): Promise<{ ok: true } | { ok: false; error: string }>
}

const PERSONA: Autor = { tipo: 'persona' }
/** Donde el agente de un hilo todavía escucha: trabajando, esperándote o con su trabajo sin traer. */
const ESCUCHA: readonly Hilo['estado'][] = ['trabajando', 'te-espera', 'para-revisar']

/** Por qué se despierta la coordinadora. */
export type Despertar =
  | { tipo: 'creado' }
  | { tipo: 'hilo'; hilo: string; estado: Hilo['estado'] }
  | { tipo: 'mensaje'; id: string }
  | { tipo: 'decidido'; decision: string }

export class ErrorProyecto extends Error {}

/** Si un efecto tiene sentido ahora: parar lo que no ha acabado; volver a poner en cola lo que falló o paraste. */
function efectoCabe(e: EstadoProyecto, x: EventoProyecto): boolean {
  if (x.tipo !== 'hilo-estado') return true
  const h = e.hilos[x.hilo]
  return !!h && (x.estado === 'parado' ? !QUIETOS.includes(h.estado) : h.estado === 'fallido' || h.estado === 'parado')
}

/** Los eventos que hace la opción elegida de una decisión abierta (nada, para cualquier otro evento). */
function efectosDe(e: EstadoProyecto, ev: EventoProyecto): EventoProyecto[] {
  if (ev.tipo !== 'decidido' || ev.elegida === undefined) return []
  const d = e.decisiones[ev.decision]
  if (d?.estado !== 'abierta') return []
  return (d.opciones[ev.elegida]?.efectos ?? []).map((x): EventoProyecto =>
    x.tipo === 'ajuste' ? { ...x, por: ev.quien } : x.tipo === 'nota' ? { ...x, autor: ev.quien } : x)
}

export class Director {
  private readonly almacen: Almacen
  private readonly taller: PuertoTaller
  private readonly alCambio: (id: string, e: EstadoProyecto) => void
  private readonly despertar: (id: string, d: Despertar) => void
  private readonly nuevoId: () => string
  /** De qué proyecto y de qué hilo es cada tarea. */
  private deTarea = new Map<string, { proyecto: string; hilo: string }>()
  private avanzando = new Map<string, Promise<void>>()

  constructor(o: { almacen: Almacen; taller: PuertoTaller; alCambio?: (id: string, e: EstadoProyecto) => void; despertar?: (id: string, d: Despertar) => void; nuevoId?: () => string }) {
    this.almacen = o.almacen; this.taller = o.taller
    this.alCambio = o.alCambio ?? (() => {}); this.despertar = o.despertar ?? (() => {})
    this.nuevoId = o.nuevoId ?? (() => globalThis.crypto.randomUUID().slice(0, 12))
  }

  /** Lee los proyectos del disco, se pone al día con lo que hicieron sus tareas mientras Esme estaba cerrada y sigue. */
  async arrancar(): Promise<void> {
    for (const id of this.almacen.ids()) {
      let e: EstadoProyecto | null
      try { e = this.almacen.estado(id) } catch { continue }   // de otro aparato: no es nuestro
      if (!e) continue
      for (const h of Object.values(e.hilos)) for (const t of h.tareas) this.deTarea.set(t, { proyecto: id, hilo: h.id })
      for (const h of Object.values(e.hilos)) { const viva = h.tareas.at(-1); const t = viva ? this.taller.tarea(viva) : undefined; if (t) await this.alCambiarTarea(t, { avanzar: false }) }
      // un hilo que «trabajaba» con una tarea que ya no existe se quedó sin agente: vuelve a la cola
      const sinTarea = Object.values(this.almacen.estado(id)!.hilos).filter((h) => (h.estado === 'trabajando' || h.estado === 'te-espera') && !(h.tareas.at(-1) && this.taller.tarea(h.tareas.at(-1)!)))
      if (sinTarea.length) this.anotar(id, sinTarea.map((h) => ({ tipo: 'hilo-estado', hilo: h.id, estado: 'en-cola', motivo: 'su tarea ya no está en el Taller: vuelve a la cola' })))
      await this.avanzar(id)
    }
  }

  ids(): string[] { return this.almacen.ids() }
  estado(id: string): EstadoProyecto | null { return this.almacen.estado(id) }

  /** Crea un proyecto (sus eventos de partida, p. ej. de una plantilla) y arranca lo que se pueda. */
  async crear(eventos: EventoProyecto[]): Promise<EstadoProyecto> {
    const e = this.almacen.crear(eventos)
    this.alCambio(e.proyecto.id, e)
    this.despertar(e.proyecto.id, { tipo: 'creado' })
    await this.avanzar(e.proyecto.id)
    return this.almacen.estado(e.proyecto.id)!
  }

  /** Apunta lo que pide una persona o la coordinadora. Si algún evento no se puede aplicar (un id repetido, una
   *  dependencia que no existe, una decisión ya cerrada…), no se apunta ninguno y se dice cuál. */
  hacer(id: string, eventos: EventoProyecto[]): EstadoProyecto {
    let e = this.almacen.estado(id)
    if (!e) throw new ErrorProyecto(`No hay un proyecto «${id}».`)
    const prueba = (ev: EventoProyecto) => { const tras = aplicar(e!, { ...ev, n: 0, ts: e!.ultimo }); const vale = tras.ignorados === e!.ignorados; if (vale) e = tras; return vale }
    const todos: EventoProyecto[] = []
    for (const ev of eventos) {
      const efectos = efectosDe(e, ev)
      if (!prueba(ev)) throw new ErrorProyecto(`No se puede apuntar «${ev.tipo}»${'id' in ev && ev.id ? ` («${ev.id}»)` : ''}: no casa con el proyecto (un id repetido, algo que no existe o un valor fuera de rango).`)
      todos.push(ev)
      // lo que hace la opción elegida va detrás, en el mismo lote; lo que ya no se puede cumplir (parar un hilo que acabó,
      // volver a poner en cola uno que trabaja) se deja
      for (const x of efectos) if (efectoCabe(e, x) && prueba(x)) todos.push(x)
    }
    const antes = this.almacen.estado(id)!
    const tras = this.anotar(id, todos)
    // parar un hilo vivo es parar también a su agente
    for (const x of todos) {
      const viva = x.tipo === 'hilo-estado' && x.estado === 'parado' && VIVOS.includes(antes.hilos[x.hilo]?.estado) ? antes.hilos[x.hilo].tareas.at(-1) : undefined
      if (viva && this.taller.tarea(viva)) void this.taller.parar(viva).catch(() => {})
    }
    for (const ev of eventos) {
      if (ev.tipo === 'mensaje' && ev.por.tipo === 'persona' && 'proyecto' in ev.a) this.despertar(id, { tipo: 'mensaje', id: ev.id })
      if (ev.tipo === 'decidido') this.despertar(id, { tipo: 'decidido', decision: ev.decision })
    }
    void this.avanzar(id)
    return tras
  }

  /** Lo que le pasa a una tarea del Taller (su «cambio»). Si es de un hilo, el hilo lo cuenta. */
  async alCambiarTarea(t: TareaVista, o: { avanzar?: boolean } = {}): Promise<void> {
    const de = this.deTarea.get(t.id)
    if (!de) return
    const e = this.almacen.estado(de.proyecto)
    const h = e?.hilos[de.hilo]
    if (!e || !h) return
    const evs = eventosDeTarea(h, t)
    if (t.relevoA) this.deTarea.set(t.relevoA, de)
    const antes = h.estado
    let tras = evs.length ? this.anotar(de.proyecto, evs) : e
    const ahora = tras.hilos[de.hilo]
    if (ahora.estado !== antes) {
      // lo que aprendió: las notas de su último mensaje van a la memoria del proyecto
      if (ahora.estado === 'para-revisar' || ahora.estado === 'hecho') {
        const notas = notasDelMensaje(await this.taller.ultimoTexto(t.id).catch(() => ''))
        if (notas.length) tras = this.anotar(de.proyecto, notas.map((n) => ({ tipo: 'nota', tema: n.tema ?? `hilo:${de.hilo}`, texto: n.texto, autor: { tipo: 'hilo', id: de.hilo } })))
      }
      // traer a casa un hilo trae lo que llevaba dentro: esos también quedan hechos
      if (ahora.estado === 'hecho') {
        const dentro = llevaTodo(tras, de.hilo).filter((x) => tras.hilos[x].estado === 'para-revisar')
        if (dentro.length) tras = this.anotar(de.proyecto, dentro.map((x) => ({ tipo: 'hilo-estado', hilo: x, estado: 'hecho', motivo: `se trajo a casa dentro de «${ahora.titulo}»` })))
      }
      this.despertar(de.proyecto, { tipo: 'hilo', hilo: de.hilo, estado: ahora.estado })
    }
    if (o.avanzar !== false) await this.avanzar(de.proyecto)
  }

  /** Un evento de una tarea: el plan que cuenta el motor es la lista de pasos del hilo. */
  alEventoTarea(id: string, ev: { tipo: string; pasos?: Array<{ texto: string; estado: string }> }): void {
    if (ev.tipo !== 'plan' || !Array.isArray(ev.pasos)) return
    const de = this.deTarea.get(id)
    const h = de ? this.almacen.estado(de.proyecto)?.hilos[de.hilo] : undefined
    if (!de || !h || h.tareas.at(-1) !== id) return
    const pasos = pasosDePlan(ev.pasos)
    if (JSON.stringify(pasos) !== JSON.stringify(h.checklist)) this.anotar(de.proyecto, [{ tipo: 'checklist', hilo: de.hilo, pasos }])
  }

  /** Arranca lo que el plan diga. Una vuelta a la vez por proyecto: si llega otra mientras, se encadena (así un hilo
   *  no se lanza dos veces mientras el Taller contesta). */
  avanzar(id: string): Promise<void> {
    const previa = this.avanzando.get(id) ?? Promise.resolve()
    const esta = previa.then(() => this.unaVuelta(id)).catch(() => {})
    this.avanzando.set(id, esta)
    return esta
  }

  private async unaVuelta(id: string): Promise<void> {
    // un hilo puede acabar en cuanto arranca (no había nada que hacer) y dejar sitio a otro: se mira otra vez, hasta que
    // el plan no tenga nada más (cada hilo que entra sale de la cola, así que esto acaba)
    for (;;) {
      const e = this.almacen.estado(id)
      const lista = e ? planificar(e).arrancar : []
      if (!lista.length) return
      for (const hid of lista) await this.lanzarHilo(id, hid)
    }
  }

  private async lanzarHilo(id: string, hid: string): Promise<void> {
    const e = this.almacen.estado(id)!
    const h = e.hilos[hid]
    const testigos = testigosPara(e, hid)
    const parches = await Promise.all(testigos.map((d) => { const t = e.hilos[d].tareas.at(-1); return t ? this.taller.parche(t).catch(() => '') : Promise.resolve('') }))
    const parche = parches.filter((p) => p.trim()).join('\n')
    const r = await this.taller.lanzar({ ...(h.motor ? { motor: h.motor } : {}), carpeta: e.proyecto.carpetas[0] ?? null, texto: encargoDeHilo(e, hid), titulo: h.titulo, ...(parche ? { parche } : {}) })
    if ('error' in r) { this.anotar(id, [{ tipo: 'hilo-estado', hilo: hid, estado: 'fallido', motivo: `no pudo arrancar: ${r.error}` }]); this.despertar(id, { tipo: 'hilo', hilo: hid, estado: 'fallido' }); return }
    this.deTarea.set(r.id, { proyecto: id, hilo: hid })
    this.anotar(id, [{ tipo: 'hilo-tarea', hilo: hid, tarea: r.id }, ...(testigos.length ? [{ tipo: 'testigo' as const, hilo: hid, desde: testigos }] : []),
      { tipo: 'hilo-estado', hilo: hid, estado: 'trabajando' }])
    // el Taller ya contó su primer cambio antes de que supiéramos de quién era: se mira ahora
    const t = this.taller.tarea(r.id)
    if (t) await this.alCambiarTarea(t, { avanzar: false })
  }

  /** Para un hilo (y a su agente, si trabaja: lo hace `hacer`). */
  async pararHilo(id: string, hid: string, motivo = 'lo paraste'): Promise<EstadoProyecto> {
    this.hilo(id, hid)
    return this.hacer(id, [{ tipo: 'hilo-estado', hilo: hid, estado: 'parado', motivo }])
  }

  /** Vuelve a poner en la cola un hilo que falló o paraste: el plan lo arrancará con una tarea nueva. */
  reintentarHilo(id: string, hid: string): EstadoProyecto {
    const h = this.hilo(id, hid)
    if (h.estado !== 'fallido' && h.estado !== 'parado') throw new ErrorProyecto(`«${h.titulo}» no está fallido ni parado: no hay nada que reintentar.`)
    return this.hacer(id, [{ tipo: 'hilo-estado', hilo: hid, estado: 'en-cola', motivo: 'otra vez' }])
  }

  /** Le dices algo a un hilo. Queda en el proyecto y, si su agente aún escucha, le llega ya sin perder lo hecho; si no
   *  ha arrancado (o falló y lo reintentas), se lo encontrará en su encargo. */
  async decirAHilo(id: string, hid: string, texto: string, por: Autor = PERSONA): Promise<{ estado: EstadoProyecto; entregado: boolean; error?: string }> {
    const e = this.almacen.estado(id)
    const h = this.hilo(id, hid)
    if (h.estado === 'hecho') throw new ErrorProyecto(`«${h.titulo}» ya está hecho: para otra cosa, abre otro hilo.`)
    const con = llevadoPor(e!, hid)
    if (con) throw new ErrorProyecto(`El trabajo de «${h.titulo}» ya va dentro de «${e!.hilos[con].titulo}»: díselo a ese hilo.`)
    const estado = this.hacer(id, [{ tipo: 'mensaje', id: this.nuevoId(), por, a: { hilo: hid }, texto }])
    const viva = h.tareas.at(-1)
    if (!viva || !ESCUCHA.includes(h.estado) || !this.taller.tarea(viva)) return { estado, entregado: false }
    const r = await this.taller.decir(viva, texto)
    return r.ok ? { estado, entregado: true } : { estado, entregado: false, error: r.error }
  }

  /** Trae a casa lo que hizo un hilo (lo aplica el Taller, con su deshacer). */
  async traer(id: string, hid: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const h = this.hilo(id, hid)
    const viva = h.tareas.at(-1)
    if (!viva || h.estado !== 'para-revisar') return { ok: false, error: `«${h.titulo}» no tiene nada que traer.` }
    // si otro hilo ya lo lleva dentro, traerlo solo sería traerlo dos veces: viene con el que lo lleva
    const con = llevadoPor(this.almacen.estado(id)!, hid)
    if (con) return { ok: false, error: `«${h.titulo}» va dentro de «${this.almacen.estado(id)!.hilos[con].titulo}»: tráelo con él.` }
    const r = await this.taller.aplicar(viva)
    if (r.ok) { const t = this.taller.tarea(viva); if (t) await this.alCambiarTarea(t) }
    return r
  }

  private hilo(id: string, hid: string): Hilo {
    const h = this.almacen.estado(id)?.hilos[hid]
    if (!h) throw new ErrorProyecto(`No hay un hilo «${hid}» en el proyecto «${id}».`)
    return h
  }

  private anotar(id: string, evs: EventoProyecto[]): EstadoProyecto {
    const e = this.almacen.anotar(id, evs)
    this.alCambio(id, e)
    return e
  }
}

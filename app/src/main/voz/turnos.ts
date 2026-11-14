// El bucle de una conversación hablada, sin interfaz: llega audio (trozos del micro o un fichero) → se oye → se decide
// (contestar en dos frases, o «¿lo hago como tarea?») → se contesta en texto y en voz, frase a frase. Si le hablas encima,
// calla. Lo que actúa (aplicar, deshacer, parar, empezar una tarea) espera tu «sí» en otro turno o el botón: nunca a la
// primera. Cada turno deja su medida (números, nunca lo dicho). Puro: oír, pensar, hablar y actuar entran inyectados.
//
// La voz en tiempo real de un solo modelo (audio a audio, como la API Realtime de OpenAI) cabe aquí como otro par
// oír+decir: su «oír» devolvería el texto y su «decir» el audio de la misma sesión. No está hecha.
import { leerWav } from '../medios/cabeceras'
import { LETRAS_POR_MINUTO } from '../medios/matriz'
import type { Generador, OpcionesVoz } from '../medios/voz'
import { MUESTREO, pcmAWav } from './audio'
import { hablarPorFrases, type ResultadoHablar } from './frases'
import type { MedidaTurno } from './medida'
import { esNo, esSi, ordenHablada, pareceTarea, type Orden } from './ordenes'
import { DETECTOR_BASE, crearDetector, type Detector, type OpcionesDetector } from './silencio'

/** Cuánto vale un «¿lo hago?» sin contestar: pasado, el «sí» ya no actúa. */
export const CONFIRMAR_MS = 60_000
/** Lo que se recuerda de la conversación para pensar (en memoria; nunca a disco). */
export const MAX_HISTORIA = 12

export type EstadoVoz = 'escuchando' | 'oyendo' | 'pensando' | 'hablando' | 'parada'
export type MensajeVoz = { rol: 'usuario' | 'esme'; texto: string }
export type Accion = { orden: 'empezar'; texto: string } | { orden: Exclude<Orden, 'empezar'>; tarea: string; titulo: string }
export type AccionVista = { orden: Orden; titulo?: string; texto?: string }

export type EventoVoz =
  | { tipo: 'estado'; id: string; estado: EstadoVoz }
  | { tipo: 'oido'; id: string; turno: number; texto: string }
  | { tipo: 'respuesta'; id: string; turno: number; delta: string }
  | { tipo: 'audio'; id: string; turno: number; n: number; frase: string; audio: Uint8Array; formato: string | null }
  /** La ventana para el audio que esté sonando: le hablaste encima. */
  | { tipo: 'callar'; id: string; turno: number }
  /** Algo que actúa espera tu «sí» (de palabra o con el botón, con este token). */
  | { tipo: 'te-necesita'; id: string; turno: number; token: string; pregunta: string; accion: AccionVista; caduca: number }
  | { tipo: 'resuelto'; id: string; token: string; como: 'si' | 'no' | 'caducado' | 'otro' }
  | { tipo: 'hecho'; id: string; turno: number; frase: string }
  | { tipo: 'medida'; id: string; turno: number; medida: MedidaTurno }
  | { tipo: 'error'; id: string; turno?: number; error: string }

export type Pensado = { texto: AsyncIterable<string>; coste?: () => Promise<number | null> }

export type DepsConversacion = {
  /** Oír: un audio (WAV de la frase, o el fichero que llegó) → texto. */
  oir(audio: Uint8Array, o: { abortSignal: AbortSignal }): Promise<{ texto: string }>
  /** Pensar la respuesta: el texto llega a trozos. */
  pensar(texto: string, historia: readonly MensajeVoz[], o: { abortSignal: AbortSignal }): Pensado
  decir: Generador
  /** A qué tarea se refiere una orden («aplícalo» → la última con cambios). null: no hay ninguna. */
  objetivo(orden: Exclude<Orden, 'empezar'>): Promise<{ id: string; titulo: string } | null>
  /** Hace la acción ya confirmada y devuelve la frase de lo que pasó. */
  actuar(a: Accion): Promise<string>
  emitir(e: EventoVoz): void
  medir?(m: MedidaTurno): void
  /** Quién oye, quién habla y quién piensa («proveedor/modelo»), para las medidas. */
  quien: { oido: string; voz: string; pensar: string | null }
  /** Dólares estimados por segundos oídos y por letras dichas; null si no se sabe. */
  precio?: { oir(segundos: number): number | null; decir(letras: number): number | null }
  opcionesVoz?: OpcionesVoz
  detector?: Partial<OpcionesDetector>
  ahora?(): number
  token?(): string
}

type Pendiente = { token: string; accion: Accion; pregunta: string; caduca: number; propuesta?: string }
type EnCurso = { n: number; ac: AbortController; respondiendo: boolean; cortado: boolean }

const PREGUNTA: Record<Exclude<Orden, 'empezar'>, (t: string) => string> = {
  aplicar: (t) => `¿Aplico los cambios de «${t}» en tu carpeta? Di «sí» o pulsa el botón.`,
  deshacer: (t) => `¿Deshago los cambios de «${t}»? Di «sí» o pulsa el botón.`,
  parar: (t) => `¿Paro la tarea «${t}»? Di «sí» o pulsa el botón.`,
}
const SIN_OBJETIVO: Record<Exclude<Orden, 'empezar'>, string> = {
  aplicar: 'No hay ninguna tarea con cambios para aplicar.',
  deshacer: 'No hay cambios aplicados que deshacer.',
  parar: 'No hay ninguna tarea trabajando ahora.',
}
const corto = (t: string, n = 80) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

export class Conversacion {
  private detector: Detector
  private turno = 0
  private enCurso: EnCurso | null = null
  private pendiente: Pendiente | null = null
  private historia: MensajeVoz[] = []
  private ultimoPedido: string | null = null
  private sonandoHasta = 0
  private cola: Promise<void> = Promise.resolve()
  private parada = false
  private silencioMs: number
  estado: EstadoVoz = 'escuchando'

  constructor(readonly id: string, private d: DepsConversacion) {
    this.detector = crearDetector({ ...d.detector, muestreo: MUESTREO })
    this.silencioMs = d.detector?.silencioMs ?? DETECTOR_BASE.silencioMs
  }

  private ahora = () => (this.d.ahora ? this.d.ahora() : Date.now())
  private emitir(e: EventoVoz) { try { this.d.emitir(e) } catch { /* quien escucha no tumba la conversación */ } }
  private cambiar(estado: EstadoVoz) { if (this.estado !== estado && !this.parada) { this.estado = estado; this.emitir({ tipo: 'estado', id: this.id, estado }) } }
  private encolar(f: () => Promise<void>) { this.cola = this.cola.then(f).catch((e) => this.emitir({ tipo: 'error', id: this.id, error: e instanceof Error ? e.message : String(e) })) }
  /** Espera a que se acabe lo que hay en marcha (para las pruebas y para cerrar). */
  esperar(): Promise<void> { return this.cola }
  /** ¿Está sonando su audio? Entonces su propia voz vuelve por el micro y cortarla exige más voz. */
  private suena() { return this.ahora() < this.sonandoHasta }
  /** ¿Está pensando o hablando? Si empiezas a hablar, se calla. */
  private ocupada() { return !!this.enCurso?.respondiendo || this.suena() }

  /** Un trozo del micro (16 kHz, flotantes). Aquí no se toca el micro: lo captura la ventana. */
  audio(trozo: Float32Array): void {
    if (this.parada) return
    for (const e of this.detector.empujar(trozo, { hablando: this.suena() })) {
      if (e.tipo === 'empieza' && this.ocupada()) this.cortar()
      if (e.tipo === 'termina' && e.muestras.length) {
        // tú dejaste de hablar hace el silencio que tardó en saberse (salvo si se cortó por largo o por cierre)
        const t0 = this.ahora() - (e.motivo === 'silencio' ? this.silencioMs : 0)
        const muestras = e.muestras
        this.encolar(() => this.oirYResponder(pcmAWav(muestras), muestras.length / MUESTREO, t0))
      }
    }
  }

  /** Un audio entero (una nota de voz, un fichero): una frase. */
  fichero(audio: Uint8Array): Promise<void> {
    const t0 = this.ahora()
    const w = leerWav(audio)
    this.encolar(() => this.oirYResponder(audio, w?.segundos ?? 0, t0))
    return this.esperar()
  }

  /** Lo que se escribe en vez de decirse: el mismo turno sin oír. */
  texto(t: string): Promise<void> {
    const t0 = this.ahora()
    this.encolar(async () => { const n = ++this.turno; await this.responder(n, t.trim(), { t0, oirMs: 0, segOidos: 0 }, this.nuevo(n)) })
    return this.esperar()
  }

  /** El botón del «¿lo hago?». Solo vale el token de la pregunta que sigue en pie y sin caducar. */
  async confirmar(token: string, si: boolean): Promise<boolean> {
    const p = this.pendiente
    if (!p || p.token !== token || this.parada) return false
    if (this.ahora() > p.caduca) { this.resolver('caducado'); return false }
    this.resolver(si ? 'si' : 'no')
    this.encolar(async () => {
      const n = ++this.turno
      const ac = this.nuevo(n)
      const t0 = this.ahora()
      await this.decirFijo(n, si ? await this.hacer(n, p.accion) : 'Vale, no lo hago.', ac, { t0, oirMs: 0, segOidos: 0 })
    })
    await this.esperar()
    return true
  }

  /** Se acabó: calla, corta lo que hubiera en marcha y no oye más. */
  parar(): void {
    if (this.parada) return
    this.cortar(true)
    this.detector.cerrar()
    this.cambiar('parada')
    this.parada = true
  }

  /** Calla. Le hablaste encima: se corta lo que contesta (lo que aún se está oyendo, tuyo, sigue). `todo`: también eso. */
  private cortar(todo = false) {
    const c = this.enCurso && (todo || this.enCurso.respondiendo) ? this.enCurso : null
    if (c) { c.cortado = true; c.ac.abort() }
    if (c || this.ahora() < this.sonandoHasta) this.emitir({ tipo: 'callar', id: this.id, turno: c?.n ?? this.turno })
    this.sonandoHasta = 0
  }

  private nuevo(n: number): AbortController {
    const ac = new AbortController()
    this.enCurso = { n, ac, respondiendo: false, cortado: false }
    return ac
  }

  private resolver(como: 'si' | 'no' | 'caducado' | 'otro') {
    if (!this.pendiente) return
    this.emitir({ tipo: 'resuelto', id: this.id, token: this.pendiente.token, como })
    this.pendiente = null
  }

  private async oirYResponder(audio: Uint8Array, segOidos: number, t0: number) {
    if (this.parada) return
    const n = ++this.turno
    const ac = this.nuevo(n)
    this.cambiar('oyendo')
    let texto: string
    try {
      texto = (await this.d.oir(audio, { abortSignal: ac.signal })).texto.trim()
    } catch (e) {
      if (!ac.signal.aborted) this.emitir({ tipo: 'error', id: this.id, turno: n, error: `No se pudo oír: ${e instanceof Error ? e.message : String(e)}` })
      this.fin(n)
      return
    }
    if (!texto) { this.fin(n); return }   // era ruido: nada que contestar
    this.emitir({ tipo: 'oido', id: this.id, turno: n, texto })
    await this.responder(n, texto, { t0, oirMs: this.ahora() - t0, segOidos }, ac)
  }

  private fin(n: number) {
    if (this.enCurso?.n === n) this.enCurso = null
    this.cambiar('escuchando')
  }

  private recordar(m: MensajeVoz) { this.historia = [...this.historia, m].slice(-MAX_HISTORIA) }

  /** Decide qué hacer con lo oído y lo hace. */
  private async responder(n: number, texto: string, m: Medicion, ac: AbortController) {
    if (!texto) { this.fin(n); return }
    const p = this.pendiente
    if (p && this.ahora() > p.caduca) {
      this.resolver('caducado')
      if (esSi(texto)) return this.decirFijo(n, 'Ha pasado más de un minuto: vuelve a pedírmelo y te lo confirmo.', ac, m)
    } else if (p) {
      // el «sí» tiene que ser la frase entera, y en un turno distinto del que pidió la orden
      if (esSi(texto)) { this.resolver('si'); return this.decirFijo(n, await this.hacer(n, p.accion), ac, m) }
      if (esNo(texto)) {
        this.resolver('no')
        if (p.propuesta) return this.pensarYDecir(n, p.propuesta, ac, m)   // «no» a hacerlo tarea: te lo contesto aquí
        return this.decirFijo(n, 'Vale, no lo hago.', ac, m)
      }
      this.resolver('otro')
    }
    const orden = ordenHablada(texto)
    if (orden) {
      this.recordar({ rol: 'usuario', texto })
      let accion: Accion
      if (orden.orden === 'empezar') {
        const que = orden.texto ?? this.ultimoPedido
        if (!que) return this.decirFijo(n, '¿Qué quieres que haga? Dímelo entero y te pregunto si lo empiezo.', ac, m)
        accion = { orden: 'empezar', texto: que }
      } else {
        const t = await this.d.objetivo(orden.orden)
        if (!t) return this.decirFijo(n, SIN_OBJETIVO[orden.orden], ac, m)
        accion = { orden: orden.orden, tarea: t.id, titulo: t.titulo }
      }
      const pregunta = accion.orden === 'empezar' ? `¿Empiezo una tarea con esto: «${corto(accion.texto)}»? Di «sí» o pulsa el botón.` : PREGUNTA[accion.orden](accion.titulo)
      this.preguntar(n, accion, pregunta)
      return this.decirFijo(n, pregunta, ac, m)
    }
    this.ultimoPedido = texto
    if (pareceTarea(texto)) {
      const pregunta = 'Esto parece trabajo para una tarea. ¿La empiezo? Di «sí», o «no» y te contesto aquí.'
      this.recordar({ rol: 'usuario', texto })
      this.preguntar(n, { orden: 'empezar', texto }, pregunta, texto)
      return this.decirFijo(n, pregunta, ac, m)
    }
    return this.pensarYDecir(n, texto, ac, m)
  }

  private preguntar(n: number, accion: Accion, pregunta: string, propuesta?: string) {
    const token = this.d.token ? this.d.token() : globalThis.crypto.randomUUID()
    const caduca = this.ahora() + CONFIRMAR_MS
    this.pendiente = { token, accion, pregunta, caduca, ...(propuesta ? { propuesta } : {}) }
    const vista: AccionVista = accion.orden === 'empezar' ? { orden: 'empezar', texto: accion.texto } : { orden: accion.orden, titulo: accion.titulo }
    this.emitir({ tipo: 'te-necesita', id: this.id, turno: n, token, pregunta, accion: vista, caduca })
  }

  private async hacer(n: number, a: Accion): Promise<string> {
    let frase: string
    try { frase = await this.d.actuar(a) } catch (e) { frase = `No se pudo: ${e instanceof Error ? e.message : String(e)}` }
    this.emitir({ tipo: 'hecho', id: this.id, turno: n, frase })
    return frase
  }

  private async pensarYDecir(n: number, texto: string, ac: AbortController, m: Medicion) {
    this.cambiar('pensando')
    const historia = [...this.historia]
    this.recordar({ rol: 'usuario', texto })
    let pensado: Pensado
    try { pensado = this.d.pensar(texto, historia, { abortSignal: ac.signal }) } catch (e) {
      return this.decirFijo(n, e instanceof Error ? e.message : String(e), ac, m)
    }
    const r = await this.hablar(n, pensado.texto, ac)
    if (r === null) return
    if (r.texto.trim()) this.recordar({ rol: 'esme', texto: r.texto.trim() })
    const costePensar = r.error ? null : await (pensado.coste?.() ?? Promise.resolve(null)).catch(() => null)
    // pensar: desde que se acabó de oír hasta la primera frase entera
    const pensarMs = r.primeraFraseMs === null ? null : r.tInicio + r.primeraFraseMs - (m.t0 + m.oirMs)
    this.medirTurno(n, m, r, { pensar: this.d.quien.pensar, pensarMs, costePensar })
  }

  private async decirFijo(n: number, frase: string, ac: AbortController, m: Medicion) {
    this.recordar({ rol: 'esme', texto: frase })
    const r = await this.hablar(n, (async function* () { yield frase })(), ac)
    if (r) this.medirTurno(n, m, r, { pensar: null, pensarMs: null, costePensar: 0 })
  }

  /** Habla por frases, con el texto a la ventana y el audio en orden. null si lo cortaste antes de que sonara nada. */
  private async hablar(n: number, texto: AsyncIterable<string>, ac: AbortController): Promise<Hablado | null> {
    const c = this.enCurso?.n === n ? this.enCurso : null
    const tInicio = this.ahora()
    if (c) c.respondiendo = true
    let r: ResultadoHablar | null = null
    let error: string | undefined
    try {
      r = await hablarPorFrases({
        texto, decir: this.d.decir, opciones: this.d.opcionesVoz, abortSignal: ac.signal, ahora: this.ahora,
        alTexto: (delta) => this.emitir({ tipo: 'respuesta', id: this.id, turno: n, delta }),
        alAudio: (a) => {
          if (this.estado !== 'hablando') this.cambiar('hablando')
          const seg = leerWav(a.audio)?.segundos ?? (a.frase.length / LETRAS_POR_MINUTO) * 60
          this.sonandoHasta = Math.max(this.sonandoHasta, this.ahora()) + seg * 1000
          this.emitir({ tipo: 'audio', id: this.id, turno: n, n: a.n, frase: a.frase, audio: a.audio, formato: a.formato })
        },
      })
    } catch (e) {
      if (!ac.signal.aborted) { error = e instanceof Error ? e.message : String(e); this.emitir({ tipo: 'error', id: this.id, turno: n, error }) }
    } finally {
      if (c) c.respondiendo = false
      this.fin(n)
    }
    if (!r) return null
    if (r.cortado && r.primerSonidoMs === null) return null
    return { ...r, tInicio, ...(error ? { error } : {}) }
  }

  private medirTurno(n: number, m: Medicion, r: Hablado, p: { pensar: string | null; pensarMs: number | null; costePensar: number | null }) {
    const redondo = (x: number | null) => (x === null ? null : Math.max(0, Math.round(x)))
    const medida: MedidaTurno = {
      ts: m.t0, oido: this.d.quien.oido, voz: this.d.quien.voz, pensar: p.pensar,
      oirMs: Math.round(m.oirMs), pensarMs: redondo(p.pensarMs),
      vozMs: r.primerSonidoMs === null || r.primeraFraseMs === null ? null : redondo(r.primerSonidoMs - r.primeraFraseMs),
      // desde que tú dejaste de hablar hasta que su primer audio estuvo listo para sonar
      primerSonidoMs: r.primerSonidoMs === null ? null : redondo(r.tInicio + r.primerSonidoMs - m.t0),
      segOidos: Math.round(m.segOidos * 100) / 100, segDichos: Math.round(r.segundos * 100) / 100,
      costeOir: m.segOidos ? (this.d.precio?.oir(m.segOidos) ?? null) : 0, costeVoz: this.d.precio?.decir(r.letras) ?? null, costePensar: p.costePensar,
      cortado: r.cortado,
    }
    this.d.medir?.(medida)
    this.emitir({ tipo: 'medida', id: this.id, turno: n, medida })
  }
}

type Medicion = { t0: number; oirMs: number; segOidos: number }
type Hablado = ResultadoHablar & { tInicio: number; error?: string }

// El servicio de voz: elige oído, voz e IA para pensar según tus preferencias y lo medido, abre la conversación hablada,
// transcribe notas de voz para quien las pida (la ventana, la mensajería) y guarda las medidas de cada turno (solo
// números). Sin Electron: proveedores, memoria y tareas entran en `DepsVoz` (en las pruebas, falsos).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { formatoAudio, leerWav } from '../medios/cabeceras'
import { PRECIOS, estimar, matriz, type ModeloMedio } from '../medios/matriz'
import type { Generador, Oido } from '../medios/voz'
import { trozoValido } from './audio'
import { MODOS, candidatoDeMedio, elegirUno, elegirVoz, type Candidato, type Eleccion, type EleccionVoz, type ModoVoz } from './elegir'
import { anadir, latencias, medidaValida, resumir, type MedidaTurno, type ResumenVoz } from './medida'
import type { DisponibleVoz, EleccionVista, FijadoVoz, OpcionVoz, PreferenciasVoz, ResultadoTranscribir } from './tipos'
import { Conversacion, type DepsConversacion, type EventoVoz, type MensajeVoz, type Pensado } from './turnos'

export type Pensador = { id: string; nombre: string; local: boolean; gratis: boolean }

export type DepsVoz = {
  /** <datos>/voz: preferencias y medidas. */
  raiz: string
  /** Los proveedores conectados que oyen o hablan (y «local» si la memoria está en marcha). */
  conectados(): Promise<string[]>
  oido(m: ModeloMedio): Oido['oir']
  voz(m: ModeloMedio): Generador
  /** Las IAs con las que se puede pensar la respuesta, en el orden de la casa (lo gratis primero). */
  pensadores(): Promise<Pensador[]>
  pensar(id: string, d: { texto: string; historia: readonly MensajeVoz[]; idioma: string; abortSignal: AbortSignal }): Pensado
  objetivo: DepsConversacion['objetivo']
  actuar: DepsConversacion['actuar']
  /** Un audio que no es WAV, a WAV (para el oído local). null si no hay con qué (ffmpeg). */
  aWav?(audio: Uint8Array): Promise<Uint8Array | null>
  emitir(e: EventoVoz): void
  ahora?(): number
  id?(): string
}

export const PREFERENCIAS_VOZ: PreferenciasVoz = { modo: 'barato', idioma: 'es' }
/** Una nota de voz no pasa de 25 MB (el tope de los oídos de la nube). */
export const MAX_NOTA = 25 * 1024 * 1024

const texto = (x: unknown, max: number) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : undefined)
function fijadoValido(x: unknown): FijadoVoz | undefined {
  const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : null
  const proveedor = texto(o?.proveedor, 60)
  if (!proveedor) return undefined
  const modelo = texto(o?.modelo, 120), nombre = texto(o?.nombre, 60)
  return { proveedor, ...(modelo ? { modelo } : {}), ...(nombre ? { nombre } : {}) }
}

/** Lo que llega de la ventana, sobre lo que había. `voz: null` u `oido: null` quitan lo fijado. */
export function preferenciasValidas(x: unknown, base: PreferenciasVoz = PREFERENCIAS_VOZ): PreferenciasVoz {
  const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {}
  const modo = MODOS.includes(o.modo as ModoVoz) ? (o.modo as ModoVoz) : base.modo
  const idioma = typeof o.idioma === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(o.idioma) ? o.idioma : base.idioma
  const fijo = (k: 'voz' | 'oido') => (o[k] === null ? undefined : o[k] === undefined ? base[k] : fijadoValido(o[k]) ?? base[k])
  const voz = fijo('voz'), oido = fijo('oido')
  return { modo, idioma, ...(voz ? { voz } : {}), ...(oido ? { oido } : {}) }
}

const vista = (e: Eleccion): EleccionVista => (e.ok ? { ok: true, clave: e.candidato.clave, nombre: e.candidato.nombre, local: e.candidato.local, porque: e.porque } : { ok: false, error: e.error })
const proveedorDe = (id: string) => id.slice(0, Math.max(0, id.indexOf('/')))

export class ServicioVoz {
  private prefs: PreferenciasVoz | null = null
  private lista: MedidaTurno[] | null = null
  private guardando: Promise<void> = Promise.resolve()
  private conversaciones = new Map<string, Conversacion>()
  constructor(private d: DepsVoz) {}
  private ahora = () => (this.d.ahora ? this.d.ahora() : Date.now())

  private async leer<T>(f: string): Promise<T | null> {
    try { return JSON.parse(await readFile(join(this.d.raiz, f), 'utf8')) as T } catch { return null }
  }
  private escribir(f: string, x: unknown): Promise<void> {
    this.guardando = this.guardando.then(async () => {
      await mkdir(this.d.raiz, { recursive: true })
      await writeFile(join(this.d.raiz, f), JSON.stringify(x), 'utf8')
    }).catch(() => { /* sin disco, la voz sigue: solo se pierde la medida */ })
    return this.guardando
  }

  async preferencias(): Promise<PreferenciasVoz> {
    this.prefs ??= preferenciasValidas(await this.leer('preferencias.json'))
    return { ...this.prefs }
  }
  async ajustar(c: unknown): Promise<PreferenciasVoz> {
    this.prefs = preferenciasValidas(c, await this.preferencias())
    await this.escribir('preferencias.json', this.prefs)
    return { ...this.prefs }
  }

  private async medidasGuardadas(): Promise<MedidaTurno[]> {
    if (!this.lista) {
      const crudo = await this.leer<unknown[]>('medidas.json')
      this.lista = Array.isArray(crudo) ? crudo.map(medidaValida).filter((m): m is MedidaTurno => m !== null) : []
    }
    return this.lista
  }
  private async apuntar(m: MedidaTurno) {
    const v = medidaValida(m)
    if (!v) return
    this.lista = anadir(await this.medidasGuardadas(), v)
    await this.escribir('medidas.json', this.lista)
  }
  async medidas(): Promise<ResumenVoz> { return resumir(await this.medidasGuardadas()) }

  private async candidatos() {
    const [conectados, pensadores] = await Promise.all([this.d.conectados(), this.d.pensadores().catch(() => [] as Pensador[])])
    const m = matriz(conectados)
    const pensar: Candidato[] = pensadores.map((p) => ({ clave: p.id, proveedor: proveedorDe(p.id), nombre: p.nombre, local: p.local, precio: p.local || p.gratis ? 0 : null }))
    return { modelos: [...m.transcripcion, ...m.voz], oidos: m.transcripcion.map(candidatoDeMedio), voces: m.voz.map(candidatoDeMedio), pensar }
  }

  private async elegir(): Promise<{ e: EleccionVoz; prefs: PreferenciasVoz; c: Awaited<ReturnType<ServicioVoz['candidatos']>>; medidas: MedidaTurno[] }> {
    const [prefs, c, medidas] = await Promise.all([this.preferencias(), this.candidatos(), this.medidasGuardadas()])
    const e = elegirVoz({ oidos: c.oidos, voces: c.voces, pensar: c.pensar, modo: prefs.modo, medidas, fijado: { ...(prefs.oido ? { oido: prefs.oido } : {}), ...(prefs.voz ? { voz: prefs.voz } : {}) } })
    return { e, prefs, c, medidas }
  }

  async disponible(): Promise<DisponibleVoz> {
    const { e, c, medidas } = await this.elegir()
    const opcion = (etapa: 'oir' | 'voz' | 'pensar') => { const l = latencias(medidas, etapa); return (x: Candidato): OpcionVoz => ({ ...x, medido: l.get(x.clave) ?? null }) }
    const eleccion = { oido: vista(e.oido), voz: vista(e.voz), pensar: vista(e.pensar) }
    return {
      oidos: c.oidos.map(opcion('oir')), voces: c.voces.map(opcion('voz')), pensar: c.pensar.map(opcion('pensar')),
      eleccion, todoLocal: [eleccion.oido, eleccion.voz, eleccion.pensar].every((x) => x.ok && x.local), precios: PRECIOS,
    }
  }

  /** Empieza una conversación hablada con lo elegido. Hay un solo micro: la que hubiera, se para. */
  async empezar(): Promise<{ ok: true; id: string; eleccion: DisponibleVoz['eleccion']; todoLocal: boolean } | { ok: false; error: string }> {
    const { e, prefs, c } = await this.elegir()
    for (const parte of [e.oido, e.voz, e.pensar]) if (!parte.ok) return { ok: false, error: parte.error }
    if (!e.oido.ok || !e.voz.ok || !e.pensar.ok) return { ok: false, error: 'No se pudo elegir.' }
    const modelo = (cand: Candidato) => c.modelos.find((m) => `${m.proveedor}/${m.modelo}` === cand.clave)!
    const mOido = modelo(e.oido.candidato), mVoz = modelo(e.voz.candidato), pensar = e.pensar.candidato
    for (const v of this.conversaciones.values()) v.parar()
    this.conversaciones.clear()
    const id = this.d.id ? this.d.id() : `voz-${globalThis.crypto.randomUUID().slice(0, 8)}`
    const oir = this.d.oido(mOido), decir = this.d.voz(mVoz)
    const nombreVoz = prefs.voz?.nombre && prefs.voz.proveedor === mVoz.proveedor ? prefs.voz.nombre : undefined
    const conv = new Conversacion(id, {
      oir: (audio, o) => oir(audio, { idioma: prefs.idioma, abortSignal: o.abortSignal }),
      pensar: (texto, historia, o) => this.d.pensar(pensar.clave, { texto, historia, idioma: prefs.idioma, abortSignal: o.abortSignal }),
      decir,
      objetivo: this.d.objetivo,
      actuar: this.d.actuar,
      emitir: (ev) => this.d.emitir(ev),
      medir: (m) => { void this.apuntar(m) },
      quien: { oido: e.oido.candidato.clave, voz: e.voz.candidato.clave, pensar: pensar.clave },
      precio: { oir: (segundos) => estimar(mOido, { segundos }), decir: (letras) => estimar(mVoz, { letras }) },
      opcionesVoz: { idioma: prefs.idioma, ...(nombreVoz ? { voz: nombreVoz } : {}) },
      ...(this.d.ahora ? { ahora: this.d.ahora } : {}),
    })
    this.conversaciones.set(id, conv)
    const eleccion = { oido: vista(e.oido), voz: vista(e.voz), pensar: vista(e.pensar) }
    return { ok: true, id, eleccion, todoLocal: [e.oido, e.voz, e.pensar].every((x) => x.ok && x.candidato.local) }
  }

  /** Un trozo del micro. false si la conversación no existe o el trozo no vale. */
  audio(id: unknown, trozo: unknown, muestreo?: unknown): boolean {
    const c = typeof id === 'string' ? this.conversaciones.get(id) : undefined
    const f = c ? trozoValido(trozo, muestreo ?? 16_000) : null
    if (!c || !f) return false
    c.audio(f)
    return true
  }

  /** Para todo y espera a que se guarde lo medido (al cerrar Esme). */
  async cerrar(): Promise<void> {
    for (const c of this.conversaciones.values()) { c.parar(); await c.esperar() }
    this.conversaciones.clear()
    await this.guardando
  }

  /** Para las pruebas de punta a punta: la conversación viva. */
  conversacion(id: string): Conversacion | undefined { return this.conversaciones.get(id) }

  async confirmar(id: unknown, token: unknown, si: unknown): Promise<{ ok: boolean }> {
    const c = typeof id === 'string' ? this.conversaciones.get(id) : undefined
    if (!c || typeof token !== 'string' || typeof si !== 'boolean') return { ok: false }
    return { ok: await c.confirmar(token, si) }
  }

  async parar(id: unknown): Promise<{ ok: boolean }> {
    const c = typeof id === 'string' ? this.conversaciones.get(id) : undefined
    if (!c) return { ok: false }
    c.parar()
    this.conversaciones.delete(id as string)
    return { ok: true }
  }

  /** Una nota de voz a texto con el oído que toca según tus preferencias. Lo que no es WAV, al oído local solo le llega
   *  convertido (ffmpeg); si no hay con qué, lo oye otro (salvo en modo local, que lo dice y no saca nada fuera). */
  async transcribir(audio: unknown, o: unknown = {}): Promise<ResultadoTranscribir> {
    const bytes = audio instanceof Uint8Array ? audio : audio instanceof ArrayBuffer ? new Uint8Array(audio) : null
    if (!bytes || !bytes.length) return { ok: false, error: 'Falta el audio.' }
    if (bytes.length > MAX_NOTA) return { ok: false, error: 'La nota pasa de 25 MB.' }
    const formato = formatoAudio(bytes)
    if (!formato) return { ok: false, error: 'No es un audio que se entienda (WAV, MP3, OGG, FLAC o AAC).' }
    const op = o && typeof o === 'object' ? (o as { idioma?: unknown }) : {}
    const [prefs, c, medidas] = await Promise.all([this.preferencias(), this.candidatos(), this.medidasGuardadas()])
    const idioma = typeof op.idioma === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(op.idioma) ? op.idioma : prefs.idioma
    let wav: Uint8Array | null = formato === 'wav' ? bytes : null
    if (!wav && c.oidos.some((x) => x.local)) wav = this.d.aWav ? await this.d.aWav(bytes).catch(() => null) : null
    // el oído local solo lee WAV: sin convertir, no es candidato
    const oidos = wav ? c.oidos : c.oidos.filter((x) => !x.local)
    const e = elegirUno('oido', oidos, prefs.modo, latencias(medidas, 'oir'), prefs.oido)
    if (!e.ok) {
      const sinConvertir = !wav && c.oidos.some((x) => x.local)
      return { ok: false, error: sinConvertir && prefs.modo === 'local' ? `El oído de tu ordenador solo lee WAV y esta nota es ${formato.toUpperCase()}; para convertirla hace falta ffmpeg. En modo local no se manda fuera.` : e.error }
    }
    const m = c.modelos.find((x) => `${x.proveedor}/${x.modelo}` === e.candidato.clave)!
    const t0 = this.ahora()
    try {
      const r = await this.d.oido(m)(e.candidato.local ? wav! : bytes, { idioma, abortSignal: AbortSignal.timeout(120_000) })
      const segundos = r.segundos ?? (wav ? leerWav(wav)?.segundos : undefined) ?? null
      return { ok: true, texto: r.texto.trim(), oido: e.candidato.clave, nombre: e.candidato.nombre, local: e.candidato.local, segundos, ms: this.ahora() - t0, coste: segundos === null ? null : estimar(m, { segundos }) }
    } catch (err) {
      return { ok: false, error: `No se pudo transcribir: ${err instanceof Error ? err.message : String(err)}` }
    }
  }
}

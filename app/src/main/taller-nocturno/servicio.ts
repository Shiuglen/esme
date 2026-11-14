// Esme se mejora sola de noche: CUÁNDO. noche.ts decide qué se queda y correr.ts toca el mundo; aquí se elige el momento
// (de noche, con el ordenador quieto y nada tuyo en marcha), se lleva la cuenta de cada noche, se te dice lo que cambió
// cuando vuelves y se deshace con un gesto. Electron queda fuera (ipc.ts le da las manos): aquí todo se prueba con dobles.
//
// Tres candados para no gastar tu dinero: solo se puede elegir una IA gratis o de tu ordenador; antes de cada noche se
// mira que lo siga siendo (si ya no lo es, no se cambia por otra: se te pide que elijas); y si una corrida dice que costó
// algo, la noche para, esto se apaga solo y te lo dice.
//
// Lo que manda de verdad es el genoma activo (genoma/activo.ts). Antes de cada noche el archivo se pone de acuerdo con
// él (archivo.ts → conciliar): lo que deshiciste queda retirado y no se vuelve a proponer.
import type { TareaBanco } from '../banco/banco'
import type { Entorno } from '../banco/banco-io'
import type { GenomaVivo } from '../genoma/activo'
import type { Genoma } from '../genoma/genoma'
import { actual, azarCon, BASE, conciliar, deEstaBase, ELEGIDA_POR_TI, vetados, type Variante } from './archivo'
import type { Corrida } from './juzgar'
import { unaNoche, type Informe } from './noche'
import { proponerVecina } from './proponer'
import { claveDeNoche, enVentana, MAX_HISTORIA, validarCambioNoche, type AvisoNoche, type Guardado, type NocheHecha, type PreferenciasNoche } from './preferencias'

export type IaDeNoche = { id: string; nombre: string }
export type BancoDeNoche = { ok: true; entorno: Entorno; tareas: TareaBanco[] } | { ok: false; falta: string }
export type { AvisoNoche }

export type EstadoNoche = {
  preferencias: PreferenciasNoche
  /** Las IAs con que puede trabajar de noche: solo gratis o de tu ordenador. */
  ias: IaDeNoche[]
  /** Lo que falta para poder trabajar de noche, en una frase; null si no falta nada. */
  falta: string | null
  /** Cuántas tareas tuyas de examen tiene. */
  tareas: number
  trabajando: boolean
  /** La mejora de noche que manda ahora, si la hay: lo que «Deshacer» retira. */
  mejora: { frase: string; motivo: string; cuando: number } | null
  /** El cambio que está a medio probar. */
  probando: { frase: string; tareas: number } | null
  /** Lo que pasó las últimas noches, lo más nuevo primero. */
  historia: NocheHecha[]
}

export type DepsNoche = {
  leer(): Guardado
  escribir(g: Guardado): void
  /** El archivo de variantes entero (se lee una vez, al arrancar) y cada variante que cambia (se añade al final). */
  archivo(): Variante[]
  guardarVariante(v: Variante): void
  /** Las IAs con que se puede trabajar de noche: SOLO gratis o de este ordenador. */
  ias(): Promise<IaDeNoche[]>
  /** Tus tareas de examen y con qué se corren, o qué falta para tenerlas. */
  banco(p: PreferenciasNoche): Promise<BancoDeNoche>
  /** El genoma que manda en tus tareas (null mientras se cargan) y su configuración de serie. */
  genoma(): GenomaVivo | null
  base: Genoma
  correr(o: { ia: string; entorno: Entorno; señal: AbortSignal }): (v: { id: string; cambios: Record<string, unknown> }, t: TareaBanco) => Promise<Corrida>
  /** ¿Puede trabajar ahora sin molestar? `siguiendo`: ya está en ello, y basta con que no hayas vuelto. */
  libre(siguiendo: boolean): boolean
  /** ¿Estás delante? Lo que hay que decirte se dice entonces, no a las tres de la madrugada. */
  presente(): boolean
  avisar(a: AvisoNoche): void
  emitir(e: EstadoNoche): void
  ahora(): number
}

const mensaje = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const CARGANDO = 'Tus tareas aún se están cargando.'

export class ServicioNoche {
  private archivo: Variante[]
  private g: Guardado
  private ias: IaDeNoche[] = []
  private banco: BancoDeNoche = { ok: false, falta: 'Aún no he mirado si tengo tareas tuyas con que medirme.' }
  private enMarcha: { fin: Promise<void>; corte: AbortController; manual: boolean } | null = null

  constructor(private readonly d: DepsNoche) { this.archivo = d.archivo(); this.g = d.leer() }

  private escribir(g: Guardado): void {
    this.g = g
    try { this.d.escribir(g) } catch (e) { console.error('[noche] no pude guardar las noches:', mensaje(e)) }
  }

  private guardarVariante(v: Variante): void {
    this.archivo = [...this.archivo.filter((x) => x.id !== v.id), v]
    this.d.guardarVariante(v)
  }

  private emitir(): void { try { this.d.emitir(this.foto()) } catch { /* sin ventana */ } }

  /** Mira con qué cuenta ahora: las IAs gratis o locales y tus tareas de examen. */
  private async mirar(): Promise<void> {
    this.ias = await this.d.ias().catch(() => [])
    this.banco = await this.d.banco(this.g.preferencias).catch((e): BancoDeNoche => ({ ok: false, falta: `No pude preparar tus tareas de examen: ${mensaje(e)}` }))
  }

  private falta(): string | null {
    if (!this.d.genoma()) return CARGANDO
    if (!this.banco.ok) return this.banco.falta
    if (!this.ias.length) return 'Para mejorarme de noche necesito una IA gratis o una de tu ordenador: conéctala en Ajustes.'
    const { ia } = this.g.preferencias
    if (!ia) return 'Elige con qué IA me pruebo de noche.'
    if (!this.ias.some((i) => i.id === ia)) return 'La IA que elegiste para la noche ya no está entre las gratis o las de tu ordenador: elige otra.'
    return null
  }

  /** Pone el archivo de acuerdo con lo que manda de verdad: lo que deshiciste queda retirado. */
  private conciliar(): void {
    const e = this.d.genoma()?.estado()
    if (!e) return
    const activa = e.activa ? { huella: e.huella, cambios: e.activa.cambios, frase: e.frase.replace(/\.$/, '') } : null
    for (const v of conciliar(this.archivo, { huellaBase: e.base, activa, ahora: this.d.ahora() })) this.guardarVariante(v)
  }

  private foto(): EstadoNoche {
    const e = this.d.genoma()?.estado() ?? null
    const mias = e ? deEstaBase(this.archivo, e.base) : []
    const manda = actual(mias)
    const mejora = e?.activa && manda?.estado === 'promovida' && manda.huella === e.huella && manda.motivo !== ELEGIDA_POR_TI
      ? { frase: manda.frase, motivo: manda.motivo ?? '', cuando: e.activa.cuando } : null
    const nueva = mias.find((v) => v.estado === 'nueva')
    return {
      preferencias: this.g.preferencias, ias: this.ias, falta: this.falta(), tareas: this.banco.ok ? this.banco.tareas.length : 0,
      trabajando: !!this.enMarcha, mejora,
      probando: nueva ? { frase: nueva.frase, tareas: new Set(nueva.corridas.filter((c) => !c.error).map((c) => c.tarea)).size } : null,
      historia: [...this.g.historia].reverse(),
    }
  }

  async estado(): Promise<EstadoNoche> {
    await this.mirar()
    return this.foto()
  }

  async ajustar(v: unknown): Promise<{ ok: true; estado: EstadoNoche } | { ok: false; error: string }> {
    const r = validarCambioNoche(v)
    if (!r.ok) return r
    await this.mirar()
    const p = { ...this.g.preferencias, ...r.valor }
    if (r.valor.ia && !this.ias.some((i) => i.id === r.valor.ia)) return { ok: false, error: 'De noche solo trabajo con una IA gratis o de tu ordenador, y esa no lo es.' }
    if (p.encendido && !p.ia) return { ok: false, error: 'Elige antes con qué IA me pruebo de noche.' }
    this.escribir({ ...this.g, preferencias: p })
    if ('repo' in r.valor) await this.mirar()
    if (!p.encendido && this.enMarcha && !this.enMarcha.manual) await this.parar()
    this.emitir()
    return { ok: true, estado: this.foto() }
  }

  /** El latido (cada minuto): empieza si toca, para si vuelves o se acaba la noche, y te dice lo pendiente si estás. */
  async revisar(): Promise<void> {
    this.decir()
    const ahora = this.d.ahora(), p = this.g.preferencias
    if (this.enMarcha) {
      if (!this.enMarcha.manual && (!p.encendido || !enVentana(ahora, p) || !this.d.libre(true))) await this.parar()
      return
    }
    if (!p.encendido || !enVentana(ahora, p)) return
    const clave = claveDeNoche(ahora, p)
    if (this.g.noche?.clave !== clave) this.escribir({ ...this.g, noche: { clave, corridas: 0, cerrada: false } })
    if (this.g.noche!.cerrada || this.g.noche!.corridas >= p.corridas) return
    if (!this.d.libre(false)) return
    this.empezar(false)
  }

  /** Una prueba ahora mismo, porque la pides tú: no espera a la noche ni a que te vayas, y no gasta el tope de esta noche. */
  async ahoraMismo(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.enMarcha) return { ok: false, error: 'Ya estoy en ello.' }
    await this.mirar()
    const falta = this.falta()
    if (falta) return { ok: false, error: falta }
    if (this.enMarcha) return { ok: false, error: 'Ya estoy en ello.' }
    this.empezar(true)
    return { ok: true }
  }

  /** Lo que esté corriendo, hasta que termine por sí solo (sin cortarlo). */
  async terminado(): Promise<void> { await this.enMarcha?.fin }

  /** Para lo que esté corriendo (la corrida en curso se corta y no cuenta) y espera a que quede todo guardado. */
  async parar(): Promise<void> {
    const m = this.enMarcha
    if (!m) return
    m.corte.abort()
    await m.fin
  }

  /** Retira la última mejora de noche: vuelve a mandar la anterior (o la configuración de serie) y eso no se vuelve a proponer. */
  async deshacer(): Promise<{ ok: true; estado: EstadoNoche } | { ok: false; error: string }> {
    const g = this.d.genoma()
    if (!g) return { ok: false, error: CARGANDO }
    await this.parar()
    this.conciliar()
    if (!this.foto().mejora) return { ok: false, error: 'No hay ninguna mejora de noche que deshacer.' }
    const r = g.deshacer()
    if (!r.ok) return r
    this.conciliar()
    if (this.g.porDecir?.deshacer) this.escribir({ ...this.g, porDecir: null })
    this.emitir()
    return { ok: true, estado: this.foto() }
  }

  private empezar(manual: boolean): void {
    if (this.enMarcha) return
    const corte = new AbortController()
    const fin = this.trabajar(manual, corte.signal)
      .catch((e) => { console.error('[noche] la noche se cayó:', mensaje(e)) })
      .finally(() => { this.enMarcha = null; this.decir(); this.emitir() })
    this.enMarcha = { fin, corte, manual }
    this.emitir()
  }

  private async trabajar(manual: boolean, señal: AbortSignal): Promise<void> {
    await this.mirar()
    const g = this.d.genoma(), p = this.g.preferencias
    const ia = this.ias.find((i) => i.id === p.ia)
    if (!g || !this.banco.ok || !ia) return   // falta algo: lo dice estado().falta, y la noche no se da por hecha
    const { entorno, tareas } = this.banco
    this.conciliar()
    const e = g.estado()
    const correr = this.d.correr({ ia: ia.id, entorno, señal })
    const clave = claveDeNoche(this.d.ahora(), p)
    let quedan = manual ? p.corridas : p.corridas - (this.g.noche?.corridas ?? 0)
    // cada cambio juzgado gasta al menos una tarea del tope: el bucle acaba
    for (let i = 0; quedan > 0 && !señal.aborted; i++) {
      const semilla = (this.d.ahora() + i) >>> 0
      let informe: Informe
      try {
        informe = await unaNoche({
          archivo: this.archivo, tareas, ia: ia.id, huellaBase: e.base, semilla, tope: { corridas: quedan }, parar: () => señal.aborted, ahora: () => this.d.ahora(),
          proponer: async (padre, archivo) => proponerVecina({ base: this.d.base, padre, archivo, azar: azarCon(semilla ^ 0x9e3779b9), vetados: vetados(this.archivo),
            // lo que ganó con otra versión de Esme es lo primero que se vuelve a probar con esta
            antes: this.archivo.filter((v) => v.id !== BASE && v.estado === 'promovida' && v.base !== undefined && v.base !== e.base).map((v) => v.cambios) }),
          correr,
          guardar: (v) => this.guardarVariante(v),
          activar: async (v) => {
            const r = g.activar(v.cambios, `Me mejoré de noche: ${minuscula(v.frase)}. ${mayuscula(v.motivo ?? '')}`.trim().slice(0, 480))
            if (!r.ok) throw new Error(r.errores[0])
          },
        })
      } catch (err) {
        this.apuntar({ resultado: 'fallo', frase: `Esta noche no pude terminar la prueba: ${mensaje(err)}`, corridas: 0 }, { clave, ia: ia.id, manual, cierra: true })
        return
      }
      quedan -= informe.corridas
      // sigue esa misma noche con otro cambio solo si este se midió y perdió; si volviste, la noche queda abierta
      const sigue = informe.resultado === 'descartada' && informe.corridas > 0
      this.apuntar(informe, { clave, ia: ia.id, manual, cierra: !sigue && informe.pausa !== 'parada' })
      if (informe.resultado === 'promovida') {
        this.porDecir({ titulo: 'Esta noche me he mejorado', cuerpo: mayuscula(informe.frase.replace(/^Esta noche me he mejorado: /, '')), urgente: false, deshacer: true })
      } else if (informe.resultado === 'gasto') {
        // el tercer candado: algo costó dinero, así que esto se apaga hasta que lo vuelvas a encender tú
        this.escribir({ ...this.g, preferencias: { ...this.g.preferencias, encendido: false } })
        this.porDecir({ titulo: 'He dejado de mejorarme de noche', cuerpo: `${informe.frase} Lo he apagado: mira con qué IA me pruebo antes de volver a encenderlo.`, urgente: true })
      } else if (informe.resultado === 'sin-vara' && !this.g.sinVara.includes(ia.id)) {
        this.escribir({ ...this.g, sinVara: [...this.g.sinVara, ia.id].slice(-50) })
        this.porDecir({ titulo: `Con ${ia.nombre} no puedo mejorarme de noche`, cuerpo: informe.frase, urgente: false })
      }
      this.emitir()
      if (!sigue) return
    }
  }

  /** Apunta lo que dijo una noche. Lo mismo dos noches seguidas sin correr nada (no hay IA con vara, no quedan cambios
   *  que probar) no llena la historia: se queda la última vez. */
  private apuntar(i: Pick<Informe, 'frase' | 'corridas' | 'variante'> & { resultado: NocheHecha['resultado'] }, o: { clave: string; ia: string; manual: boolean; cierra: boolean }): void {
    const hecha: NocheHecha = { noche: o.clave, cuando: this.d.ahora(), ia: o.ia, resultado: i.resultado, frase: i.frase, corridas: i.corridas, ...(i.variante ? { variante: i.variante } : {}) }
    const ultima = this.g.historia[this.g.historia.length - 1]
    const repite = !!ultima && !hecha.corridas && !ultima.corridas && ultima.resultado === hecha.resultado && ultima.frase === hecha.frase
    const historia = [...(repite ? this.g.historia.slice(0, -1) : this.g.historia), hecha].slice(-MAX_HISTORIA)
    const n = this.g.noche?.clave === o.clave ? this.g.noche : { clave: o.clave, corridas: 0, cerrada: false }
    // una prueba que pides tú no gasta el tope de esa noche ni la da por hecha
    this.escribir({ ...this.g, historia, noche: o.manual ? this.g.noche : { clave: o.clave, corridas: n.corridas + i.corridas, cerrada: n.cerrada || o.cierra } })
  }

  private porDecir(a: AvisoNoche): void { this.escribir({ ...this.g, porDecir: a }) }

  /** Lo que hay que decirte se dice cuando estás delante (y queda guardado hasta entonces, aunque Esme se cierre). */
  private decir(): void {
    const a = this.g.porDecir
    if (!a || !this.d.presente()) return
    this.escribir({ ...this.g, porDecir: null })
    try { this.d.avisar(a) } catch { /* sin avisos del sistema: la ventana lo cuenta igual */ }
  }
}

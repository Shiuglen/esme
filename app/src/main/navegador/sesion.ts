// Una sesión del navegador de verdad: las pestañas de una tarea (o de la conversación) en su propia partición, la foto
// con referencias estables, las acciones por referencia (una o varias por llamada), el permiso antes de lo que tiene
// consecuencias y el rastro comprobable. Sin Electron: la página se maneja por la interfaz `Pestana` (la real está en
// pestana-electron.ts; la de las pruebas, en falsa-prueba.ts).
//
// Cada acción se comprueba después leyendo la página: lo escrito se lee de vuelta, lo marcado se mira, el clic tiene
// que llegar al elemento. Antes de tocar un elemento se mira que siga siendo el de la foto (mismo rol y nombre) y que
// nada lo tape; si la página cambió, la tanda se para y se pide otra foto. Nada de lo que escribe el modelo se ejecuta
// como código: solo referencias y textos.
import { debeParar, lineaAccion, PLAZO_ESPERA, teclaElectron, validarAccion, type TeclaElectron } from './acciones'
import { urlValida } from './estado'
import { hacerFoto, memoriaRefs, textoPlano, type MemoriaRefs, type OpcionesFoto } from './foto'
import { consecuenciaDe, llevaSecreto } from './permisos'
import { comprobarObjetivo, Rastro, sha256 } from './rastro'
import type { AccionNavegador, Consecuencia, CrudoPagina, ElementoFoto, Foto, ObjetivoPagina, PestanaVista, ResultadoAccion, ResultadoObjetivo, SesionVista } from './tipos'

export type Apunte = { ok: true; x: number; y: number; cubierto: boolean; rol: string; nombre: string } | { ok: false; motivo: string }
export type Identidad = { ok: boolean; rol?: string; nombre?: string; motivo?: string }
/** Lo mínimo de una pestaña. Cada llamada cuenta como una llamada al navegador (salvo url, titulo y cerrada). */
export interface Pestana {
  readonly id: string
  cargar(url: string): Promise<void>
  url(): string
  titulo(): string
  cerrada(): boolean
  esperarCarga(ms: number): Promise<void>
  foto(): Promise<CrudoPagina>
  apuntar(pid: number): Promise<Apunte>
  clicEn(x: number, y: number): Promise<void>
  clicado(): Promise<boolean>
  clicSintetico(pid: number): Promise<boolean>
  moverA(x: number, y: number): Promise<void>
  enfocar(pid: number, borrar: boolean): Promise<Identidad>
  insertar(texto: string): Promise<void>
  valor(pid: number): Promise<{ valor?: string; longitud?: number; marcado?: boolean } | null>
  elegir(pid: number, opcion: string): Promise<{ ok: boolean; elegido?: string; motivo?: string; opciones?: string[] }>
  tecla(t: TeclaElectron): Promise<void>
  desplazar(abajo: boolean, pid?: number): Promise<{ movio: boolean }>
  atras(): Promise<boolean>
  adelante(): Promise<boolean>
  capturar(): Promise<Uint8Array | null>
  cerrar(): void
}
/** La partición: lo que comparten las pestañas de una sesión (cookies, descargas). */
export interface Navegacion {
  nuevaPestana(id: string, alAbrir: (url: string) => void): Pestana
  /** La próxima descarga se guarda en esta carpeta; las que lleguen sin armar se cancelan. */
  armarDescarga(carpeta: string): void
  esperarDescarga(ms: number): Promise<{ ruta: string; bytes: number } | null>
  cerrar(): Promise<void>
}
export type DepsSesion = {
  navegacion: Navegacion
  carpeta?: string                              // adónde van las descargas (la copia de la tarea)
  secretos?: () => readonly string[]            // las claves del llavero: nunca se teclean
  reloj?: () => number
  dormir?: (ms: number) => Promise<void>
  guardarCaptura?: (sha: string, png: Uint8Array) => void
}
export type PedirPermiso = (c: Consecuencia) => Promise<boolean>
export type RespuestaSesionActuar = { hechas: ResultadoAccion[]; parada?: string; teNecesita?: Consecuencia; foto: Foto }

type Hoja = { p: Pestana; mem: MemoriaRefs; foto: Foto | null; crudo: CrudoPagina | null }
const NO_CUENTAN = new Set<PropertyKey>(['id', 'url', 'titulo', 'cerrada'])
const PLAZO_CARGA = 8000
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

export class SesionNavegador {
  readonly rastro: Rastro
  private hojas = new Map<string, Hoja>()
  private activa: string | null = null
  private cuentaPestanas = 0
  private abiertas: string[] = []
  private readonly dormir: (ms: number) => Promise<void>
  private readonly reloj: () => number
  private readonly nav: Navegacion

  constructor(readonly id: string, readonly aislada: boolean, private readonly d: DepsSesion) {
    this.reloj = d.reloj ?? Date.now
    this.dormir = d.dormir ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.rastro = new Rastro(this.reloj)
    this.nav = this.contada(d.navegacion)
  }

  /** Cuenta cada llamada al navegador (para el recibo y para medir el ahorro). */
  private contada<T extends object>(o: T): T {
    return new Proxy(o, { get: (t, k) => {
      const v = Reflect.get(t, k)
      return typeof v === 'function' ? (...a: unknown[]) => { if (!NO_CUENTAN.has(k)) this.rastro.llamadas.navegador++; return v.apply(t, a) } : v
    } })
  }

  private hoja(): Hoja {
    const h = this.activa ? this.hojas.get(this.activa) : undefined
    if (!h || h.p.cerrada()) throw new Error('No hay ninguna página abierta: abre una dirección primero.')
    return h
  }
  private nueva(): Hoja {
    const id = `p${++this.cuentaPestanas}`
    const h: Hoja = { p: this.contada(this.nav.nuevaPestana(id, (u) => { if (urlValida(u)) this.abiertas.push(u) })), mem: memoriaRefs(), foto: null, crudo: null }
    this.hojas.set(id, h)
    this.activa = id
    return h
  }

  private async huella(h: Hoja): Promise<string | null> {
    const png = await h.p.capturar().catch(() => null)
    if (!png || !png.length) return null
    const s = sha256(png)
    this.d.guardarCaptura?.(s, png)
    return s
  }

  private async refrescar(h: Hoja, o: OpcionesFoto = {}): Promise<Foto> {
    h.crudo = await h.p.foto()
    h.foto = hacerFoto(h.crudo, h.mem, o)
    return h.foto
  }

  /** Abre una dirección (en la pestaña activa, o en una nueva). */
  async abrir(url: string, o: { nueva?: boolean } = {}): Promise<Foto> {
    const buena = urlValida(url)
    if (!buena) throw new Error('Esa dirección no es de la web (solo http y https).')
    const vieja = this.activa ? this.hojas.get(this.activa) : undefined
    const h = o.nueva || !vieja || vieja.p.cerrada() ? this.nueva() : vieja
    const antes = h === vieja ? await this.huella(h) : null
    let ok = true, nota: string | undefined
    try { await h.p.cargar(buena) } catch (e) { ok = false; nota = e instanceof Error ? e.message : String(e) }
    const despues = await this.huella(h)
    this.rastro.anotar({ op: 'abrir', linea: `abrir ${buena}${h !== vieja ? ` (pestaña ${this.activa})` : ''}`, url: h.p.url(), antes, despues, ok, comprobada: ok && h.p.url() !== '' && h.p.url() !== 'about:blank', ...(nota ? { nota } : {}) })
    if (!ok) throw new Error(`No se pudo abrir ${buena}: ${nota}`)
    return this.refrescar(h)
  }

  /** La foto de la pestaña activa (y, si se pide, la captura con su huella). */
  async foto(o: OpcionesFoto & { captura?: boolean } = {}): Promise<{ foto: Foto; pestana: string; captura?: { png: Uint8Array; sha256: string } }> {
    const h = this.hoja()
    const foto = await this.refrescar(h, o)
    if (!o.captura) return { foto, pestana: this.activa! }
    const png = await h.p.capturar()
    if (!png?.length) return { foto, pestana: this.activa! }
    const s = sha256(png)
    this.d.guardarCaptura?.(s, png)
    return { foto, pestana: this.activa!, captura: { png, sha256: s } }
  }

  /** Comprueba un objetivo contra la página de ahora (foto nueva) y lo apunta en el rastro. */
  async comprobar(objetivo: ObjetivoPagina): Promise<ResultadoObjetivo> {
    const h = this.hoja()
    const foto = await this.refrescar(h, { todo: true })
    const r = comprobarObjetivo(objetivo, { url: foto.url, elementos: foto.elementos, texto: `${foto.titulo}\n${textoPlano(h.crudo!)}` })
    return this.rastro.comprobado(objetivo, r, foto.url, this.rastro.pasos.at(-1)?.despues ?? null)
  }

  /** Hace una o varias acciones. Se para en la primera que falla, que necesita a la persona o tras la que la página
   *  cambió de forma que las siguientes ya no son de fiar. */
  async actuar(acciones: readonly AccionNavegador[], permiso: PedirPermiso): Promise<RespuestaSesionActuar> {
    let h = this.hoja()
    if (!h.foto) await this.refrescar(h)
    const base = { url: h.p.url(), pestana: this.activa! }
    const hechas: ResultadoAccion[] = []
    let parada: string | undefined, teNecesita: Consecuencia | undefined
    let antes = await this.huella(h)
    for (const [i, a] of acciones.entries()) {
      const fallo = validarAccion(a)
      const el = a.ref ? h.foto!.elementos.find((e) => e.ref === a.ref) : undefined
      const linea = lineaAccion(a, el)
      const corta = (motivo: string) => { hechas.push({ accion: a, ok: false, comprobada: false, linea, nota: motivo }); parada = motivo }
      if (fallo) { corta(fallo); break }
      if (a.ref && !el && a.op !== 'desplazar') { corta(`${a.ref} no está en la última foto: pide otra`); break }
      if (a.op === 'escribir') {
        const s = llevaSecreto(a.texto ?? '', this.d.secretos?.() ?? [])
        if (s) { corta(`no se escribe ${s} en una página, nunca: si hace falta, que lo teclee la persona`); break }
      }
      const c = consecuenciaDe(a, h.foto!, el)
      if (c && !(await permiso(c))) { teNecesita = c; corta(`te necesita: ${c.motivo}`); break }
      let r: { ok: boolean; comprobada: boolean; nota?: string }
      try { r = await this.ejecutar(h, a, el) } catch (e) { r = { ok: false, comprobada: false, nota: e instanceof Error ? e.message : String(e) } }
      const notaPestana = await this.atenderAbiertas()
      h = this.hoja()
      const despues = await this.huella(h)
      const nota = [r.nota, notaPestana].filter(Boolean).join('; ') || undefined
      this.rastro.anotar({ op: a.op, ...(a.ref ? { ref: a.ref } : {}), linea, url: h.p.url(), antes, despues, ok: r.ok, comprobada: r.comprobada, ...(nota ? { nota } : {}) })
      hechas.push({ accion: a, ok: r.ok, comprobada: r.comprobada, linea, ...(nota ? { nota } : {}) })
      antes = despues
      if (!r.ok) { parada = nota ?? 'la acción no salió'; break }
      const motivo = debeParar(acciones[i + 1], base, { url: h.p.url(), pestana: this.activa! })
      if (motivo) { parada = motivo; break }
    }
    const foto = await this.refrescar(this.hoja())
    return { hechas, ...(parada ? { parada } : {}), ...(teNecesita ? { teNecesita } : {}), foto }
  }

  /** Las ventanas que la página quiso abrir (target=_blank, window.open) se abren como pestañas nuestras. */
  private async atenderAbiertas(): Promise<string | undefined> {
    if (!this.abiertas.length) return undefined
    const urls = this.abiertas.splice(0)
    const ids: string[] = []
    for (const u of urls.slice(0, 3)) { const h = this.nueva(); await h.p.cargar(u).catch(() => {}); ids.push(this.activa!) }
    return `se abrió ${ids.length === 1 ? 'una pestaña nueva' : 'pestañas nuevas'}: ${ids.join(', ')}`
  }

  /** ¿Sigue siendo el elemento de la foto? */
  private mismo(el: ElementoFoto, id: { rol?: string; nombre?: string }): string | null {
    if (id.rol !== undefined && id.rol !== el.rol) return `la página cambió: ${el.ref} ya no es ${el.rol} sino ${id.rol}; pide otra foto`
    if (id.nombre !== undefined && norm(id.nombre) !== norm(el.nombre)) return `la página cambió: ${el.ref} ahora se llama «${id.nombre}»; pide otra foto`
    return null
  }

  /** El clic de verdad (eventos de confianza en el centro del elemento), comprobado: tiene que llegar al elemento. */
  private async clic(h: Hoja, el: ElementoFoto): Promise<{ ok: boolean; comprobada: boolean; nota?: string }> {
    const ap = await h.p.apuntar(el.pid)
    if (!ap.ok) return { ok: false, comprobada: false, nota: `${el.ref}: ${ap.motivo}` }
    const otro = this.mismo(el, ap)
    if (otro) return { ok: false, comprobada: false, nota: otro }
    if (ap.cubierto) return { ok: false, comprobada: false, nota: `${el.ref} está tapado (un aviso o un diálogo encima): ciérralo primero` }
    const url = h.p.url()
    await h.p.clicEn(ap.x, ap.y)
    if (h.p.url() !== url) { await h.p.esperarCarga(PLAZO_CARGA); return { ok: true, comprobada: true, nota: `ahora en ${h.p.url()}` } }
    if (await h.p.clicado().catch(() => false)) { await h.p.esperarCarga(PLAZO_CARGA); return { ok: true, comprobada: true } }
    if (h.p.url() !== url) { await h.p.esperarCarga(PLAZO_CARGA); return { ok: true, comprobada: true, nota: `ahora en ${h.p.url()}` } }
    const ok = await h.p.clicSintetico(el.pid)
    await h.p.esperarCarga(PLAZO_CARGA)
    return { ok, comprobada: false, nota: ok ? 'el clic de verdad no llegó; se hizo desde la página' : 'no se pudo pulsar' }
  }

  private async ejecutar(h: Hoja, a: AccionNavegador, el?: ElementoFoto): Promise<{ ok: boolean; comprobada: boolean; nota?: string }> {
    switch (a.op) {
      case 'clic': return this.clic(h, el!)
      case 'encima': {
        const ap = await h.p.apuntar(el!.pid)
        if (!ap.ok) return { ok: false, comprobada: false, nota: ap.motivo }
        const otro = this.mismo(el!, ap)
        if (otro) return { ok: false, comprobada: false, nota: otro }
        await h.p.moverA(ap.x, ap.y)
        return { ok: true, comprobada: !ap.cubierto, ...(ap.cubierto ? { nota: 'algo lo tapa' } : {}) }
      }
      case 'escribir': {
        const texto = a.texto ?? ''
        const borrar = a.borrar !== false
        const previo = borrar ? null : await h.p.valor(el!.pid)
        const id = await h.p.enfocar(el!.pid, borrar)
        if (!id.ok) return { ok: false, comprobada: false, nota: `${el!.ref}: ${id.motivo ?? 'no admite texto'}` }
        const otro = this.mismo(el!, id)
        if (otro) return { ok: false, comprobada: false, nota: otro }
        if (texto) await h.p.insertar(texto)
        else if (borrar) await h.p.tecla({ keyCode: 'Backspace', modifiers: [] })
        const v = await h.p.valor(el!.pid)
        const esperado = borrar ? texto : `${previo?.valor ?? ''}${texto}`
        const comprobada = !!v && (v.longitud !== undefined ? v.longitud === (borrar ? texto.length : (previo?.longitud ?? 0) + texto.length) : v.valor === esperado)
        if (a.enviar) { await h.p.tecla({ keyCode: 'Enter', modifiers: [] }); await h.p.esperarCarga(PLAZO_CARGA) }
        return { ok: true, comprobada, ...(!comprobada && v?.valor !== undefined ? { nota: `la página dejó «${v.valor.slice(0, 60)}»` } : {}) }
      }
      case 'elegir': {
        const r = await h.p.elegir(el!.pid, a.opcion ?? '')
        if (!r.ok) return { ok: false, comprobada: false, nota: `${r.motivo ?? 'no se pudo elegir'}${r.opciones?.length ? ` (tiene: ${r.opciones.join(' / ')})` : ''}` }
        const v = await h.p.valor(el!.pid)
        return { ok: true, comprobada: !!v && v.valor === r.elegido, nota: `elegida «${r.elegido}»` }
      }
      case 'marcar': {
        const quiero = a.marcado !== false
        const v0 = await h.p.valor(el!.pid)
        if (v0?.marcado === quiero) return { ok: true, comprobada: true, nota: 'ya estaba así' }
        const c = await this.clic(h, el!)
        if (!c.ok) return c
        let v = await h.p.valor(el!.pid)
        if (v?.marcado !== quiero && c.comprobada) { await h.p.clicSintetico(el!.pid); v = await h.p.valor(el!.pid) }
        return { ok: v?.marcado === quiero, comprobada: v?.marcado === quiero, ...(v?.marcado !== quiero ? { nota: 'no cambió de estado' } : {}) }
      }
      case 'tecla': {
        const url = h.p.url()
        await h.p.tecla(teclaElectron(a.tecla!)!)
        await h.p.esperarCarga(PLAZO_CARGA)
        return { ok: true, comprobada: false, ...(h.p.url() !== url ? { nota: `ahora en ${h.p.url()}` } : {}) }
      }
      case 'desplazar': {
        const r = await h.p.desplazar(a.hacia !== 'arriba', el?.pid)
        return { ok: true, comprobada: r.movio, ...(r.movio ? {} : { nota: 'no se movió (ya estaba al final)' }) }
      }
      case 'esperar': return this.esperar(h, a)
      case 'atras': case 'adelante': {
        const url = h.p.url()
        const pudo = a.op === 'atras' ? await h.p.atras() : await h.p.adelante()
        if (!pudo) return { ok: false, comprobada: false, nota: a.op === 'atras' ? 'no hay página anterior' : 'no hay página siguiente' }
        await h.p.esperarCarga(PLAZO_CARGA)
        h.foto = null
        return { ok: true, comprobada: h.p.url() !== url, nota: `ahora en ${h.p.url()}` }
      }
      case 'pestana': {
        if (a.url) {
          const buena = urlValida(a.url)
          if (!buena) return { ok: false, comprobada: false, nota: 'esa dirección no es de la web (solo http y https)' }
          const nh = this.nueva()
          await nh.p.cargar(buena)
          return { ok: true, comprobada: nh.p.url() !== '', nota: `pestaña ${this.activa}` }
        }
        if (a.pestana) {
          const x = this.hojas.get(a.pestana)
          if (!x || x.p.cerrada()) return { ok: false, comprobada: false, nota: `no hay pestaña ${a.pestana}` }
          this.activa = a.pestana
          return { ok: true, comprobada: true }
        }
        const x = this.hojas.get(a.cerrar!)
        if (!x) return { ok: false, comprobada: false, nota: `no hay pestaña ${a.cerrar}` }
        x.p.cerrar()
        this.hojas.delete(a.cerrar!)
        if (this.activa === a.cerrar) this.activa = [...this.hojas.keys()].at(-1) ?? null
        if (!this.activa) { this.nueva() }
        return { ok: true, comprobada: true, nota: `ahora en la pestaña ${this.activa}` }
      }
      case 'descargar': {
        if (!this.d.carpeta) return { ok: false, comprobada: false, nota: 'esta sesión no tiene carpeta para descargas' }
        this.nav.armarDescarga(this.d.carpeta)
        const c = await this.clic(h, el!)
        if (!c.ok) return c
        const r = await this.nav.esperarDescarga(60_000)
        if (!r) return { ok: false, comprobada: false, nota: 'no llegó ninguna descarga' }
        return { ok: true, comprobada: r.bytes > 0, nota: `guardado en ${r.ruta} (${r.bytes} bytes)` }
      }
    }
  }

  /** Espera a un texto (o un nombre de elemento), a una dirección, a que una referencia esté y se pueda usar, o a que
   *  acabe de cargar. Con plazo. */
  private async esperar(h: Hoja, a: AccionNavegador): Promise<{ ok: boolean; comprobada: boolean; nota?: string }> {
    const plazo = Math.min(PLAZO_ESPERA.max, Math.max(PLAZO_ESPERA.min, a.ms ?? PLAZO_ESPERA.de))
    if (!a.texto && !a.url && !a.ref) { await h.p.esperarCarga(plazo); return { ok: true, comprobada: false } }
    const fin = this.reloj() + plazo
    for (;;) {
      if (a.url && h.p.url().includes(a.url)) return { ok: true, comprobada: true }
      if (a.texto || a.ref) {
        const f = await this.refrescar(h)
        if (a.texto && norm(`${f.titulo}\n${textoPlano(h.crudo!)}`).includes(norm(a.texto))) return { ok: true, comprobada: true }
        const e = a.ref ? f.elementos.find((x) => x.ref === a.ref) : undefined
        if (e && !e.estados.includes('desactivado')) return { ok: true, comprobada: true }
      }
      if (this.reloj() >= fin) return { ok: false, comprobada: false, nota: `pasaron ${plazo} ms y no apareció` }
      await this.dormir(250)
    }
  }

  recibo() { return this.rastro.recibo() }

  vista(): SesionVista {
    const pestanas: PestanaVista[] = [...this.hojas.entries()].filter(([, h]) => !h.p.cerrada())
      .map(([id, h]) => ({ id, url: h.p.url(), titulo: h.p.titulo(), activa: id === this.activa }))
    return { id: this.id, aislada: this.aislada, pestanas, acciones: this.rastro.pasos.filter((p) => p.op !== 'comprobar').length }
  }

  async cerrar(): Promise<void> {
    for (const h of this.hojas.values()) { try { h.p.cerrar() } catch { /* ya estaba */ } }
    this.hojas.clear()
    this.activa = null
    await this.d.navegacion.cerrar().catch(() => {})
  }
}

// Una web falsa para las pruebas: páginas por dirección, con elementos que se pulsan, se escriben y se marcan, y una
// pestaña que cumple la interfaz `Pestana` sin Electron. La captura es el estado de la página: cambia si la página cambia.
import type { TeclaElectron } from './acciones'
import type { Apunte, Identidad, Navegacion, Pestana } from './sesion'
import type { CrudoPagina, NodoPagina } from './tipos'

export type ElFalso = NodoPagina & { pid: number; tapado?: boolean; sordo?: boolean; mascara?: (v: string) => string; alClic?: (p: PestanaFalsa) => void }
export type PaginaFalsa = { titulo: string; textos?: string[]; els: ElFalso[] }
export type Web = Record<string, (p: PestanaFalsa) => PaginaFalsa>

export class PestanaFalsa implements Pestana {
  historia: string[] = []
  i = -1
  doc = ''
  pagina: PaginaFalsa = { titulo: '', els: [] }
  foco: number | null = null
  seleccion = false
  clicadoEl = false
  apuntado: number | null = null
  cerradaYa = false
  static docs = 0
  constructor(readonly id: string, readonly web: Web, readonly alAbrir: (u: string) => void = () => {}, readonly alDescargar: (nombre: string, bytes: number) => void = () => {}) {}
  private montar(url: string) {
    const f = this.web[url]
    if (!f) throw new Error(`404 ${url}`)
    this.pagina = f(this)
    this.doc = `d${++PestanaFalsa.docs}`
    this.foco = null
  }
  ir(url: string) { this.historia = this.historia.slice(0, this.i + 1); this.historia.push(url); this.i++; this.montar(url) }
  async cargar(url: string) { this.ir(url) }
  url() { return this.historia[this.i] ?? '' }
  titulo() { return this.pagina.titulo }
  cerrada() { return this.cerradaYa }
  async esperarCarga() {}
  el(pid: number) { return this.pagina.els.find((e) => e.pid === pid) }
  async foto(): Promise<CrudoPagina> {
    const hijos: NodoPagina[] = [...(this.pagina.textos ?? []).map((t) => ({ rol: 'texto', nombre: t, vista: true })),
      ...this.pagina.els.map(({ tapado: _t, sordo: _s, mascara: _m, alClic: _a, ...n }) => ({ ...n, estados: [...(n.estados ?? []).filter((s) => s !== 'con foco'), ...(this.foco === n.pid ? ['con foco'] : [])] }))]
    return { doc: this.doc, url: this.url(), titulo: this.pagina.titulo, vista: { y: 0, alto: 800, v: 800 }, arbol: { rol: '', hijos } }
  }
  async apuntar(pid: number): Promise<Apunte> {
    const e = this.el(pid)
    if (!e) return { ok: false, motivo: 'ya no está en la página' }
    this.clicadoEl = false; this.apuntado = pid
    return { ok: true, x: pid * 10, y: 5, cubierto: !!e.tapado, rol: e.rol, nombre: e.nombre ?? '' }
  }
  pulsar(e: ElFalso) {
    if (e.rol === 'checkbox') {
      const m = (e.estados ?? []).includes('marcado')
      e.estados = [...(e.estados ?? []).filter((s) => s !== 'marcado' && s !== 'sin marcar'), m ? 'sin marcar' : 'marcado']
    }
    e.alClic?.(this)
  }
  async clicEn(x: number) { const e = this.el(x / 10); if (!e || e.sordo) return; if (this.apuntado === e.pid) this.clicadoEl = true; this.pulsar(e) }
  async clicado() { return this.clicadoEl }
  async clicSintetico(pid: number) { const e = this.el(pid); if (!e) return false; this.pulsar(e); return true }
  async moverA() {}
  async enfocar(pid: number, borrar: boolean): Promise<Identidad> {
    const e = this.el(pid)
    if (!e) return { ok: false, motivo: 'ya no está en la página' }
    this.foco = pid; this.seleccion = borrar
    return { ok: e.rol === 'textbox' || e.rol === 'searchbox', rol: e.rol, nombre: e.nombre ?? '' }
  }
  async insertar(texto: string) {
    const e = this.foco === null ? undefined : this.el(this.foco)
    if (!e) return
    const v = (this.seleccion ? '' : e.valor ?? '') + texto
    e.valor = e.mascara ? e.mascara(v) : v
    this.seleccion = false
  }
  async valor(pid: number) {
    const e = this.el(pid)
    if (!e) return null
    if (e.tipo === 'password') return { longitud: (e.valor ?? '').length }
    const est = e.estados ?? []
    return { valor: e.valor ?? '', ...(est.includes('marcado') ? { marcado: true } : est.includes('sin marcar') ? { marcado: false } : {}) }
  }
  async elegir(pid: number, opcion: string) {
    const e = this.el(pid)
    const o = e?.opciones?.find((x) => x.toLowerCase() === opcion.toLowerCase())
    if (!e || !o) return { ok: false, motivo: 'no tiene esa opción', opciones: e?.opciones ?? [] }
    e.valor = o
    return { ok: true, elegido: o }
  }
  async tecla(t: TeclaElectron) {
    const e = this.foco === null ? undefined : this.el(this.foco)
    if (t.keyCode === 'Backspace' && e && this.seleccion) { e.valor = ''; this.seleccion = false }
    if (t.keyCode === 'Enter' && e?.form !== undefined) { const b = this.pagina.els.find((x) => x.form === e.form && x.rol === 'button'); if (b) this.pulsar(b) }
  }
  async desplazar() { return { movio: true } }
  async atras() { if (this.i <= 0) return false; this.i--; this.montar(this.url()); return true }
  async adelante() { if (this.i >= this.historia.length - 1) return false; this.i++; this.montar(this.url()); return true }
  async capturar() { return new TextEncoder().encode(JSON.stringify([this.url(), this.pagina.titulo, this.pagina.textos, this.pagina.els.map((e) => [e.pid, e.valor, e.estados])])) }
  cerrar() { this.cerradaYa = true }
  descargar(nombre: string, bytes: number) { this.alDescargar(nombre, bytes) }
}

/** La partición falsa: pestañas sobre la misma web y descargas que solo se guardan si estaban armadas. */
export class NavegacionFalsa implements Navegacion {
  pestanas: PestanaFalsa[] = []
  armada: string | null = null
  guardadas: { ruta: string; bytes: number }[] = []
  canceladas = 0
  cerrada = false
  private espera: ((r: { ruta: string; bytes: number } | null) => void) | null = null
  constructor(readonly web: Web) {}
  nuevaPestana(id: string, alAbrir: (u: string) => void) {
    const p = new PestanaFalsa(id, this.web, alAbrir, (nombre, bytes) => {
      if (!this.armada) { this.canceladas++; return }
      const r = { ruta: `${this.armada}/${nombre}`, bytes }
      this.armada = null
      this.guardadas.push(r)
      this.espera?.(r)
    })
    this.pestanas.push(p)
    return p
  }
  armarDescarga(carpeta: string) { this.armada = carpeta }
  esperarDescarga() { const r = this.guardadas.at(-1); return r ? Promise.resolve(r) : new Promise<{ ruta: string; bytes: number } | null>((ok) => { this.espera = ok; setTimeout(() => ok(null), 50) }) }
  async cerrar() { this.cerrada = true }
}

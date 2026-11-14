// Una pantalla falsa para las pruebas: 200×100, con un botón en (50..90, 40..60) que cambia un contador al pulsarlo y
// un texto que crece al escribir. Pinta su estado en los píxeles, así la huella de la captura cambia de verdad (o no).
import { codificarPNG, reducirRgb } from './png'
import { sha256 } from './rastro'
import type { AccionEscritorio, CapturaPantalla, FotoArbol, Pantalla, Tamano } from './tipos'

export class PantallaFalsa implements Pantalla {
  pulsado = 0
  texto = ''
  teclas: string[] = []
  abiertos: string[] = []
  hechas: AccionEscritorio[] = []
  cerrada = false
  constructor(private readonly t: Tamano = { ancho: 200, alto: 100 }, private readonly arbolFijo: FotoArbol | null = null) {}
  tamano(): Tamano { return this.t }
  async captura(o: { max?: Tamano } = {}): Promise<CapturaPantalla> {
    const { ancho, alto } = this.t
    const rgb = new Uint8Array(ancho * alto * 3).fill(255)
    // el estado, pintado en la primera fila: una caja gris por cada pulsación y un píxel por letra
    for (let i = 0; i < this.pulsado && i < ancho; i++) rgb.set([90, 90, 90], i * 3)
    for (const [i, c] of [...this.texto].entries()) if (i < ancho) rgb[(ancho + i) * 3] = c.charCodeAt(0) % 256
    for (let i = 0; i < this.abiertos.length; i++) rgb.set([0, 120, 0], (2 * ancho + i) * 3)
    const m = o.max ? { ancho: Math.min(ancho, o.max.ancho), alto: Math.min(alto, o.max.alto) } : this.t
    const png = codificarPNG(reducirRgb(rgb, ancho, alto, m.ancho, m.alto), m.ancho, m.alto)
    return { png, sha256: sha256(png), ancho: m.ancho, alto: m.alto }
  }
  async accion(a: AccionEscritorio): Promise<void> {
    if (this.cerrada) throw new Error('la pantalla está cerrada')
    this.hechas.push(a)
    if (a.op === 'clic' && a.x! >= 50 && a.x! <= 90 && a.y! >= 40 && a.y! <= 60) this.pulsado += a.veces ?? 1
    if (a.op === 'escribir') this.texto += a.texto ?? ''
    if (a.op === 'tecla') this.teclas.push(a.teclas ?? '')
    if (a.op === 'abrir') this.abiertos.push(a.programa ?? '')
  }
  async arbol(): Promise<FotoArbol | null> { return this.arbolFijo }
  async cerrar(): Promise<void> { this.cerrada = true }
}

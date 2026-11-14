// El instinto con examen. Esme toma muchas decisiones pequeñas (¿dejo correr esta orden?, ¿a quién se lo paso?, ¿corre
// prisa?) y hoy o te las pregunta todas o gasta una llamada a un modelo de chat en cada una, sin medir si acierta. Los
// modelos de decisión las contestan en milisegundos, pero el más rápido falla dos de cada tres (examen.ts). El instinto
// junta las dos cosas: cualquier decisor contesta, y solo cuenta lo que luego resultó ser verdad.
//
// Esta pieza trabaja EN SOMBRA: `preguntar` apunta la pregunta, pide su respuesta a cada decisor sin esperar a ninguno
// y devuelve un id; quien preguntó sigue como si el instinto no existiera, y cuando sabe la verdad (tu sí, tu no) la
// dice con `verdad`. Nadie actúa por lo que diga un decisor. Decidir con lo demostrado es el paso siguiente, encima.
//
// 1. **Un decisor contesta una vez y a ciegas:** se le llama antes de que nadie sepa la verdad (los que no esperan a
//    nadie, como la costumbre, contestan dentro de la misma llamada a `preguntar`).
// 2. **Un decisor que tarda, falla o contesta lo que no cuadra no ha contestado:** no cuenta, ni a favor ni en contra.
// 3. **Nunca rompe a quien pregunta:** `preguntar` y `verdad` no lanzan.
import { type Cuenta, type Examen } from './examen'
import { normalizar, opcionesDe, preguntaValida, type Pregunta, type Reparto } from './preguntas'

/** Lo que se le pregunta a un decisor: la clase de decisión, el estado, la pregunta y la huella sellada de la acción. */
export type Consulta = { clase: string; estado: unknown; pregunta: Pregunta; huella?: string }
export interface Decisor { readonly id: string; responder(c: Consulta): Promise<Reparto | null> | Reparto | null }

export const PLAZO_MS = 5000

export class Instinto {
  private readonly enVuelo = new Set<Promise<void>>()
  private readonly plazoMs: number
  private readonly ahora: () => number
  constructor(private readonly o: { examen: Pick<Examen, 'pregunta' | 'prediccion' | 'verdad' | 'cuentas'>; decisores: () => readonly Decisor[]; plazoMs?: number; ahora?: () => number }) {
    this.plazoMs = o.plazoMs ?? PLAZO_MS
    this.ahora = o.ahora ?? Date.now
  }

  /** Apunta la pregunta y la pasa a cada decisor. Devuelve el id con el que luego se dice la verdad, o null si no se apuntó. */
  preguntar(c: Consulta): string | null {
    try {
      if (!preguntaValida(c.pregunta)) return null
      const n = opcionesDe(c.pregunta).length
      const id = this.o.examen.pregunta({ clase: c.clase, opciones: n, ...(c.huella ? { huella: c.huella } : {}) })
      if (!id) return null
      for (const d of this.o.decisores()) {
        const t0 = this.ahora()
        let dicho: Promise<Reparto | null> | Reparto | null
        try { dicho = d.responder(c) } catch { continue }   // aquí mismo, antes de que nadie sepa la verdad
        const apuntar = (r: Reparto | null) => {
          const limpio = Array.isArray(r) && r.length === n ? normalizar(r) : null
          if (limpio) this.o.examen.prediccion(id, d.id, limpio, Math.max(0, this.ahora() - t0))
        }
        if (typeof (dicho as { then?: unknown } | null)?.then !== 'function') { try { apuntar(dicho as Reparto | null) } catch { /* no cuenta */ } continue }
        const vuelo = this.conPlazo(Promise.resolve(dicho)).then(apuntar).catch(() => {}).finally(() => { this.enVuelo.delete(vuelo) })
        this.enVuelo.add(vuelo)
      }
      return id
    } catch { return null }
  }

  private conPlazo(p: Promise<Reparto | null>): Promise<Reparto | null> {
    return new Promise((resolver) => {
      const reloj = setTimeout(() => resolver(null), this.plazoMs)
      p.then((r) => { clearTimeout(reloj); resolver(r) }, () => { clearTimeout(reloj); resolver(null) })
    })
  }

  /** Lo que luego fue verdad: la opción (su posición en `opcionesDe`). */
  verdad(id: string, opcion: number): void { try { this.o.examen.verdad(id, opcion) } catch { /* no rompe a quien pregunta */ } }

  cuentas(): Cuenta[] { try { return this.o.examen.cuentas() } catch { return [] } }

  /** Espera a los decisores que aún no han contestado (las pruebas, y al cerrar). */
  async alDia(): Promise<void> { await Promise.all([...this.enVuelo]) }
}

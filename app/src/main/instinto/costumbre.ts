// La costumbre: el decisor que no es un modelo. Mira lo que tú contestaste las otras veces a esta misma huella
// (huella.ts) y dice lo mismo, con la seguridad que dan las veces que llevas. No cuesta nada, no sale de tu ordenador y
// se examina como cualquier otro (examen.ts): que te hayas repetido no prueba que vayas a repetirte.
//
// 1. **Sin historia, calla.** No hay opinión por defecto: una huella nueva se te pregunta.
// 2. **La seguridad es la de Laplace** sobre tus últimas VENTANA respuestas: (veces + 1) / (total + opciones). Una vez
//    no es una costumbre (0,67); ocho seguidas, sí (0,9). El examen aprende desde qué seguridad acierta.
// 3. **Si tu última respuesta la contradice, o hay empate, calla.** Dijiste que sí diez veces y ayer que no: algo cambió, y hasta que
//    tu última respuesta y tu costumbre vuelvan a coincidir, se te pregunta.
import { mejor, opcionesDe, type Pregunta, type Reparto } from './preguntas'

export const VENTANA = 20

/** Lo que la costumbre dice de una huella, por lo que contestaste antes (en orden de tiempo). null si no opina. */
export function repartoDeCostumbre(historia: readonly number[], opciones: number): Reparto | null {
  const h = historia.slice(-VENTANA).filter((o) => Number.isInteger(o) && o >= 0 && o < opciones)
  if (!h.length || opciones < 2) return null
  const veces = Array.from({ length: opciones }, () => 0)
  for (const o of h) veces[o]++
  const tope = Math.max(...veces)
  if (veces.filter((v) => v === tope).length > 1) return null   // un empate no es una costumbre
  const reparto = veces.map((v) => (v + 1) / (h.length + opciones))
  return mejor(reparto).opcion === h[h.length - 1] ? reparto : null
}

/** La costumbre como decisor: `historia(clase, huella)` es lo que contestaste a esa huella (Examen.historia). */
export function decisorCostumbre(historia: (clase: string, huella: string) => readonly number[]) {
  return {
    id: 'costumbre',
    responder: (c: { clase: string; pregunta: Pregunta; huella?: string }): Reparto | null =>
      c.huella ? repartoDeCostumbre(historia(c.clase, c.huella), opcionesDe(c.pregunta).length) : null,
  }
}

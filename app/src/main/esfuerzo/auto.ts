// Auto: el nivel más bajo que, en tus tareas del mismo tipo, sale comprobado (13-nov-2026). Ningún producto decide el
// esfuerzo con lo que le pasó a quien paga: Claude y GPT lo dejan en manos del modelo, turno a turno, y no saben si la
// tarea acabó pasando sus pruebas. Esme sí lo sabe (el libro de resultados), y con eso elige lo más barato que basta.
//
// - Con al menos MIN tareas de un nivel y un MINIMO de ellas comprobadas, ese nivel basta. Se elige el más bajo que basta.
// - Si ningún nivel medido basta, el de encima del más alto medido.
// - Sin medidas, Normal: empieza por el modelo barato y sube solo si la prueba falla.
// - De vez en cuando prueba el de debajo (cuantas más tareas pasan bien, más a menudo): si nunca lo prueba, nunca sabrá
//   si bastaba con menos.
import { comprobado, NOMBRE_TIPO, tipoDeTarea, type Resultado, type TipoTarea } from '../taller/resultados'
import { bajarNivel, NIVELES, NOMBRE_NIVEL, subirNivel, type NivelEsfuerzo } from './niveles'

export const MIN = 3
export const MINIMO = 0.8
/** Cada tantas tareas comprobadas de un nivel sin medir el de debajo, se prueba el de debajo una vez. */
export const EXPLORAR = 10

export type Medida = { n: number; ok: number }
export type DecisionAuto = {
  nivel: NivelEsfuerzo
  tipo: TipoTarea
  /** Por qué, en una frase para la persona. */
  porque: string
  /** Lo medido de cada nivel en este tipo de tarea. */
  medidas: Record<NivelEsfuerzo, Medida>
  /** Prueba un nivel más bajo que el que ya basta, para saber si basta con menos. */
  explora: boolean
}

const pct = (m: Medida) => `${Math.round((m.ok / m.n) * 100)} %`
const basta = (m: Medida) => m.n >= MIN && m.ok / m.n >= MINIMO

export function medirNiveles(rs: readonly Resultado[], tipo: TipoTarea): Record<NivelEsfuerzo, Medida> {
  const out = Object.fromEntries(NIVELES.map((n) => [n, { n: 0, ok: 0 }])) as Record<NivelEsfuerzo, Medida>
  for (const r of rs) {
    if (r.tipo !== tipo || !r.esfuerzo || r.estado === 'parada') continue
    out[r.esfuerzo].n++
    if (comprobado(r)) out[r.esfuerzo].ok++
  }
  return out
}

export function nivelAuto(o: { texto: string; resultados: readonly Resultado[] }): DecisionAuto {
  const tipo = tipoDeTarea(o.texto)
  const medidas = medirNiveles(o.resultados, tipo)
  const tipoN = NOMBRE_TIPO[tipo].toLowerCase()
  const nombre = (n: NivelEsfuerzo) => NOMBRE_NIVEL[n]
  const bueno = NIVELES.find((n) => basta(medidas[n]))
  if (bueno) {
    const abajo = bajarNivel(bueno)
    const m = medidas[bueno]
    if (abajo && medidas[abajo].n < MIN && m.ok >= EXPLORAR * (medidas[abajo].n + 1)) {
      return { nivel: abajo, tipo, medidas, explora: true,
        porque: `En ${tipoN}, ${nombre(bueno)} sale comprobado el ${pct(m)} de las veces: esta vez prueba ${nombre(abajo)}, por si basta con menos.` }
    }
    return { nivel: bueno, tipo, medidas, explora: false,
      porque: `En tus tareas de ${tipoN}, ${nombre(bueno)} sale comprobado el ${pct(m)} de las veces (${m.ok} de ${m.n}): es lo más barato que basta.` }
  }
  const medidos = NIVELES.filter((n) => medidas[n].n >= MIN)
  const alto = medidos[medidos.length - 1]
  if (alto) {
    const arriba = subirNivel(alto) ?? alto
    return { nivel: arriba, tipo, medidas, explora: false,
      porque: arriba === alto
        ? `En ${tipoN}, ni ${nombre(alto)} sale comprobado lo bastante (${pct(medidas[alto])}): se queda en lo más alto.`
        : `En ${tipoN}, ${nombre(alto)} sale comprobado solo el ${pct(medidas[alto])} de las veces: sube a ${nombre(arriba)}.` }
  }
  return { nivel: 'normal', tipo, medidas, explora: false,
    porque: `Aún no hay bastantes tareas de ${tipoN} para saber qué nivel basta: empieza en Normal, que sube solo si la prueba falla.` }
}

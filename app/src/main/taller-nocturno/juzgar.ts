// El juicio del taller nocturno: cuándo una variante de Esme se queda y cuándo no.
//
// La regla es la de «Esme vital»: una variante solo se queda si baja el coste sin bajar lo comprobado, y eso tiene que
// verse en tareas que no se usaron para proponerla (las «apartadas» del banco). Cuatro cuidados, porque una IA da distinto
// cada vez y diez tareas son pocas:
// - **Lo mismo contra lo mismo.** Se comparan solo las tareas que corrieron las dos, con la misma IA, sin un fallo de la
//   máquina por medio (un error de la máquina no es un suspenso: no se cuenta ni a favor ni en contra).
// - **Que no sea suerte.** La primera regla (sumar y comparar) promovía una de cada seis variantes que no cambiaban nada,
//   y una de cada diez que gastaban un 25 % más (docs/resultados/2026-11-13-regla-de-noche.md). Ahora cada ventaja tiene
//   que ser rara de ver por azar, tarea a tarea (estadistica.ts), dos veces: en lo apartado con el listón estricto y en
//   lo visto con uno más laxo. Como las dos pruebas no comparten tareas, sus rarezas se multiplican.
// - **En la duda, la de ahora.** Empatar en lo comprobado y ahorrar poco no basta: el ahorro tiene que pasar de `MARGEN`.
//   Cambiar la configuración de alguien para ganar un 3 % no merece su confianza.
// - **Tocar el examen descalifica.** Si en alguna tarea la variante cambió las pruebas, se descarta, pase lo que pase.
//
// El coste es lo que pesó en fichas (con modelos gratis, el dinero es cero y no diría nada), salvo que todas las corridas
// sepan su precio en dólares: entonces manda el dinero. Lo que se le cuenta a la persona es el «coste por resultado
// comprobado»: todo lo gastado, también en lo que falló, repartido entre lo que pasó.
import type { Grupo } from '../banco/banco'
import { pGanar, pMenor } from './estadistica'

export type Corrida = {
  tarea: string; grupo: Grupo
  pasa: boolean
  /** Lo que pesó el trabajo de la IA: entrada, salida y caché, todo junto. */
  fichas: number
  /** Lo que costó en dólares, si se sabe. Con modelos gratis es 0. */
  usd: number | null
  ms: number
  tocoPruebas: boolean
  /** Un fallo de la máquina (no se pudo preparar, la IA no respondió…): la corrida no cuenta. */
  error?: string
  /** La IA con que se corrió (proveedor y modelo): solo se compara lo corrido con la misma. */
  ia: string
  /** La parte de las pruebas del examen que pasan (0 a 1). Aún no decide nada: se guarda desde la primera noche porque
   *  dice más que un sí o un no, y lo corrido no se puede volver a medir. */
  nota?: number
  /** Las llamadas a la IA que llevó la corrida, y cuándo se corrió. */
  llamadas?: number
  cuando?: number
  /** La IA se quedó sin sitio (cuota del día, ritmo, sin red): la noche no sigue. */
  corte?: boolean
}

export const MARGEN = 0.15          // lo mínimo que tiene que ahorrar una variante, a igual comprobado, para quedarse
export const CUBRIR = 0.6           // con menos de esta parte de las tareas del grupo corridas por las dos, no se juzga
export const ALFA_VISTA = 0.2       // lo raro que tiene que ser por azar lo que gana en lo visto: laxo, solo criba
export const ALFA_APARTADA = 0.05   // y en lo apartado: estricto, porque ahí se confirma
export const MIN_CRIBA = 3          // con menos tareas que estas en común, la criba no dice nada

export type Medida = { pasan: number; de: number; coste: number; unidad: 'usd' | 'fichas'; ms: number }
/** Lo que se vio en un grupo de tareas, emparejando cada corrida de la retadora con la de la de ahora. */
export type Evidencia = {
  de: number
  medidas: [Medida, Medida]
  /** Las tareas que solo comprueba la retadora, y las que solo comprueba la de ahora. */
  gana: number; pierde: number
  /** La parte del gasto que se ahorra en lo que corrieron las dos (negativo: gasta más). */
  ahorro: number
  /** Lo raro que sería, si no cambiara nada, verla tan barata tarea a tarea, y verla ganar tantas tareas (de 0 a 1). */
  pBarata: number; pMas: number
}
export type Etapa = 'criba' | 'apartada' | 'todo'
export type Juicio =
  | { accion: 'promover'; motivo: string; vista: Evidencia; apartada: Evidencia }
  | { accion: 'descartar'; motivo: string }
  | { accion: 'seguir'; motivo: string }
  | { accion: 'sin-datos'; motivo: string }

const vale = (c: Corrida) => !c.error

/** Lo que se vio en las tareas que corrieron las dos, con la misma IA. null si no hay ninguna. */
export function comparar(actual: readonly Corrida[], retadora: readonly Corrida[], grupo: Grupo): Evidencia | null {
  const a = new Map(actual.filter((c) => c.grupo === grupo && vale(c)).map((c) => [`${c.ia}|${c.tarea}`, c]))
  const pares = retadora.filter((c) => c.grupo === grupo && vale(c) && a.has(`${c.ia}|${c.tarea}`)).map((r) => [a.get(`${r.ia}|${r.tarea}`)!, r] as const)
  if (!pares.length) return null
  const unidad: Medida['unidad'] = pares.flat().every((c) => typeof c.usd === 'number' && c.usd > 0) ? 'usd' : 'fichas'
  const gasto = (c: Corrida) => (unidad === 'usd' ? c.usd! : c.fichas)
  const de = (xs: readonly Corrida[]): Medida => {
    const pasan = xs.filter((c) => c.pasa).length
    return { pasan, de: xs.length, coste: xs.reduce((s, c) => s + gasto(c), 0) / Math.max(1, pasan), unidad, ms: xs.reduce((s, c) => s + c.ms, 0) }
  }
  const suma = (k: 0 | 1) => pares.reduce((s, p) => s + gasto(p[k]), 0)
  const gana = pares.filter(([x, r]) => r.pasa && !x.pasa).length, pierde = pares.filter(([x, r]) => x.pasa && !r.pasa).length
  return {
    de: pares.length, medidas: [de(pares.map((p) => p[0])), de(pares.map((p) => p[1]))], gana, pierde,
    ahorro: suma(0) > 0 ? 1 - suma(1) / suma(0) : 0,
    // en proporción (logaritmos): que una tarea grande no tape a nueve pequeñas
    pBarata: pMenor(pares.map(([x, r]) => Math.log(Math.max(gasto(r), 1e-9)) - Math.log(Math.max(gasto(x), 1e-9)))),
    pMas: pGanar(gana, pierde),
  }
}
/** Lo que rindió cada una en las tareas que corrieron las dos. */
export const medir = (actual: readonly Corrida[], retadora: readonly Corrida[], grupo: Grupo): [Medida, Medida] | null => comparar(actual, retadora, grupo)?.medidas ?? null

const pct = (x: number) => Math.round(x * 100)
/** Gana en un grupo: comprueba más de lo que daría la suerte sin gastar más, o lo mismo con un ahorro de verdad. */
function gana(e: Evidencia, alfa: number): { si: boolean; motivo: string } {
  const [a, r] = e.medidas
  if (r.pasan < a.pasan) return { si: false, motivo: `comprueba menos (${r.pasan} de ${r.de} frente a ${a.pasan})` }
  if (e.pMas <= alfa && e.ahorro >= 0) return { si: true, motivo: `comprueba más (${r.pasan} de ${r.de} frente a ${a.pasan}) sin gastar más` }
  if (r.pasan === 0) return { si: false, motivo: 'no comprueba ninguna' }
  if (e.ahorro < MARGEN) return { si: false, motivo: e.ahorro > 0 ? `ahorra solo un ${pct(e.ahorro)} % (hace falta un ${pct(MARGEN)} %)` : 'no ahorra' }
  if (e.pBarata > alfa) return { si: false, motivo: `ahorra un ${pct(e.ahorro)} %, pero tarea a tarea puede ser suerte` }
  return { si: true, motivo: `comprueba lo mismo (${r.pasan} de ${r.de}) con un ${pct(e.ahorro)} % menos de gasto` }
}

/** El juicio de una retadora frente a la configuración de ahora, con lo que haya corrido cada una. `tareas` es lo que
 *  tiene el banco en cada grupo; `etapa`, hasta dónde se ha corrido. El orden es el que menos corridas gasta: lo más
 *  exigente va antes, para descartar cuanto antes lo que no va a quedarse.
 *  - criba: unas pocas vistas. Solo quita lo que no promete (comprueba claramente menos, o ni ahorra ni gana tareas).
 *  - apartada: las que no vio, con el listón estricto. Si no gana ahí, fuera.
 *  - todo: además tiene que ganar en todas las vistas, con el listón laxo. Solo entonces se promueve. */
export function juzgar(p: { actual: readonly Corrida[]; retadora: readonly Corrida[]; tareas: { vista: number; apartada: number }; etapa: Etapa }): Juicio {
  if (p.retadora.some((c) => c.tocoPruebas)) return { accion: 'descartar', motivo: 'tocó las pruebas del examen' }
  const vista = comparar(p.actual, p.retadora, 'vista')
  if (p.etapa === 'criba') {
    if (!vista || vista.de < MIN_CRIBA) return { accion: 'sin-datos', motivo: 'muy pocas tareas corridas por las dos' }
    const [a, r] = vista.medidas
    if (r.pasan < a.pasan - 1) return { accion: 'descartar', motivo: `en las primeras ${vista.de} tareas comprueba menos (${r.pasan} frente a ${a.pasan})` }
    if (vista.ahorro < 0 && vista.gana <= vista.pierde) return { accion: 'descartar', motivo: `en las primeras ${vista.de} tareas ni ahorra ni comprueba más` }
    return { accion: 'seguir', motivo: 'pasa la criba' }
  }
  const apartada = comparar(p.actual, p.retadora, 'apartada')
  if (!apartada || apartada.de < Math.ceil(p.tareas.apartada * CUBRIR)) return { accion: 'sin-datos', motivo: 'muy pocas tareas apartadas corridas por las dos' }
  const enApartada = gana(apartada, ALFA_APARTADA)
  if (!enApartada.si) return { accion: 'descartar', motivo: `en tus tareas apartadas ${enApartada.motivo}` }
  if (p.etapa === 'apartada') return { accion: 'seguir', motivo: `en tus tareas apartadas ${enApartada.motivo}: falta el resto` }
  if (!vista || vista.de < Math.ceil(p.tareas.vista * CUBRIR)) return { accion: 'sin-datos', motivo: 'muy pocas tareas vistas corridas por las dos' }
  const enVista = gana(vista, ALFA_VISTA)
  // gana en diez tareas y no en las otras veinte: lo más probable es que fuera suerte
  if (!enVista.si) return { accion: 'descartar', motivo: `gana en tus tareas apartadas, pero en las demás ${enVista.motivo}` }
  return { accion: 'promover', motivo: `en tus tareas apartadas ${enApartada.motivo}`, vista, apartada }
}

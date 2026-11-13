// El juicio del taller nocturno: cuándo una variante de Esme se queda y cuándo no.
//
// La regla es la de «Esme vital»: una variante solo se queda si baja el coste sin bajar lo comprobado, y eso tiene que
// verse en tareas que no se usaron para proponerla (las «apartadas» del banco). Tres cuidados, porque una IA da distinto
// cada vez y diez tareas son pocas:
// - **Lo mismo contra lo mismo.** Se comparan solo las tareas que corrieron las dos, con la misma IA, sin un fallo de la
//   máquina por medio (un error de la máquina no es un suspenso: no se cuenta ni a favor ni en contra).
// - **En la duda, la de ahora.** Empatar en lo comprobado y ahorrar poco no basta: el ahorro tiene que pasar de `MARGEN`.
//   Cambiar la configuración de alguien para ganar un 3 % que puede ser ruido no merece su confianza.
// - **Tocar el examen descalifica.** Si en alguna tarea la variante cambió las pruebas, se descarta, pase lo que pase.
//
// El coste es lo que pesó en fichas (con modelos gratis, el dinero es cero y no diría nada), salvo que todas las corridas
// sepan su precio en dólares: entonces manda el dinero. Es el «coste por resultado comprobado»: todo lo gastado, también
// en lo que falló, repartido entre lo que pasó.
import type { Grupo } from '../banco/banco'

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
}

export const MARGEN = 0.15        // lo mínimo que tiene que ahorrar una variante, a igual comprobado, para quedarse
export const CUBRIR = 0.6         // con menos de esta parte de las tareas del grupo corridas por las dos, no se juzga

export type Medida = { pasan: number; de: number; coste: number; unidad: 'usd' | 'fichas'; ms: number }
export type Juicio =
  | { accion: 'promover'; motivo: string; vista: [Medida, Medida]; apartada: [Medida, Medida] }
  | { accion: 'descartar'; motivo: string }
  | { accion: 'apartadas'; motivo: string; vista: [Medida, Medida] }
  | { accion: 'sin-datos'; motivo: string }

const vale = (c: Corrida) => !c.error

/** Lo que rindió cada una en las tareas que corrieron las dos, con la misma IA. */
export function medir(actual: readonly Corrida[], retadora: readonly Corrida[], grupo: Grupo): [Medida, Medida] | null {
  const a = new Map(actual.filter((c) => c.grupo === grupo && vale(c)).map((c) => [`${c.ia}|${c.tarea}`, c]))
  const pares = retadora.filter((c) => c.grupo === grupo && vale(c) && a.has(`${c.ia}|${c.tarea}`)).map((r) => [a.get(`${r.ia}|${r.tarea}`)!, r] as const)
  if (!pares.length) return null
  const todas = pares.flat()
  const unidad: Medida['unidad'] = todas.every((c) => typeof c.usd === 'number' && c.usd > 0) ? 'usd' : 'fichas'
  const de = (xs: readonly Corrida[]): Medida => {
    const pasan = xs.filter((c) => c.pasa).length
    const gasto = xs.reduce((s, c) => s + (unidad === 'usd' ? c.usd! : c.fichas), 0)
    return { pasan, de: xs.length, coste: gasto / Math.max(1, pasan), unidad, ms: xs.reduce((s, c) => s + c.ms, 0) }
  }
  return [de(pares.map((p) => p[0])), de(pares.map((p) => p[1]))]
}

const pct = (a: number, b: number) => Math.round((1 - b / a) * 100)
/** Gana una a otra en un grupo: comprueba más sin costar más, o lo mismo con un ahorro de verdad. */
function gana([a, r]: [Medida, Medida]): { si: boolean; motivo: string } {
  if (r.pasan < a.pasan) return { si: false, motivo: `comprueba menos (${r.pasan} de ${r.de} frente a ${a.pasan})` }
  if (r.pasan > a.pasan && r.coste <= a.coste) return { si: true, motivo: `comprueba más (${r.pasan} frente a ${a.pasan}) sin costar más` }
  if (r.pasan === 0) return { si: false, motivo: 'no comprueba ninguna' }
  if (r.coste <= a.coste * (1 - MARGEN)) return { si: true, motivo: `comprueba lo mismo con un ${pct(a.coste, r.coste)} % menos de coste por resultado` }
  return { si: false, motivo: r.coste < a.coste ? `ahorra solo un ${pct(a.coste, r.coste)} % (hace falta un ${Math.round(MARGEN * 100)} %)` : 'no ahorra' }
}

/** El juicio de una retadora frente a la configuración de ahora, con lo que haya corrido cada una. */
export function juzgar(p: { actual: readonly Corrida[]; retadora: readonly Corrida[]; tareas: { vista: number; apartada: number } }): Juicio {
  if (p.retadora.some((c) => c.tocoPruebas)) return { accion: 'descartar', motivo: 'tocó las pruebas del examen' }
  const vista = medir(p.actual, p.retadora, 'vista')
  if (!vista || vista[1].de < Math.ceil(p.tareas.vista * CUBRIR)) return { accion: 'sin-datos', motivo: 'muy pocas tareas vistas corridas por las dos' }
  const enVista = gana(vista)
  if (!enVista.si) return { accion: 'descartar', motivo: `en lo visto ${enVista.motivo}` }
  const apartada = medir(p.actual, p.retadora, 'apartada')
  if (!apartada || apartada[1].de < Math.ceil(p.tareas.apartada * CUBRIR)) return { accion: 'apartadas', motivo: `en lo visto ${enVista.motivo}: falta probarla en lo apartado`, vista }
  const enApartada = gana(apartada)
  // gana en lo visto y pierde en lo que no vio: se aprendió el banco, no el trabajo
  if (!enApartada.si) return { accion: 'descartar', motivo: `gana en lo visto, pero en lo apartado ${enApartada.motivo}` }
  return { accion: 'promover', motivo: `en lo apartado ${enApartada.motivo}`, vista, apartada }
}

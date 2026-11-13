// Tu juez: aprende cómo decides tú, y solo juzga por ti cuando coincide con lo que decidiste de verdad en al menos 85 de
// cada 100 resultados que no vio.
//
// Fuera del código casi no hay examen: un correo, un plan o un análisis no traen consola que diga si están bien. Lo que
// sí hay es lo que haces con cada resultado (lo aceptas, lo deshaces, lo corriges, vuelves atrás o lo descartas), y eso
// se apunta en el libro (resultados.ts → Decision). Aquí se convierte en muestras y se mide cuánto se parece un juez a
// ti. El primero es el recibo (juezDelRecibo): desde el primer día dice cuánto coincide la consola con lo que decides;
// los que aprendan de ti se medirán igual, con las muestras que no vieron al aprender.
//
// Puro: no lee disco, no llama a nadie y no gasta un token. El Taller lo pide con el libro entero (taller.ts → tuJuez).
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { Forma } from '../motores/proveedor-persona'
import type { EstadoResultado, QueDecidio, Resultado, TipoTarea } from './resultados'

/** Lo que el juez ve de un resultado: lo que había en ese momento, nunca lo que decidiste ni cómo (el modo de aceptar, lo
 *  que escribiste, la culpa). Un juez que viera eso acertaría sin saber juzgar. */
export type Rasgos = {
  tipo: TipoTarea
  /** El resultado que tenías delante: su recibo, o que acabó en error o parado. */
  ante: EstadoResultado
  motor: string; proveedor: string; forma: Forma; modelo: string | null
  ficheros: number
  /** De qué turno era el resultado (1, el primero). */
  turno: number
  /** Los peldaños que subió la escalera porque la comprobación falló (0: no subió). */
  subidas: number
  esfuerzo: NivelEsfuerzo | null
  /** Era uno de varios futuros: lo comparaste con otros antes de decidir. */
  futuros: boolean
}
/** Una decisión tuya hecha ejemplo: lo que el juez ve y lo que decidiste (sí: lo aceptaste; no: lo rechazaste). */
export type Muestra = { tarea: string; cuando: number; que: QueDecidio; si: boolean; rasgos: Rasgos }
/** Un juez: ante unos rasgos, sí, no o null (no se atreve: se abstiene, y eso no cuenta ni a favor ni en contra). */
export type Juez = (r: Rasgos) => boolean | null
export type Acuerdo = {
  muestras: number
  /** Las que juzgó (no se abstuvo) y en cuántas dijo lo mismo que tú. */
  juzgadas: number; aciertos: number
  /** aciertos / juzgadas; null sin ninguna juzgada: no hay tasa, y no se inventa. */
  tasa: number | null
  abstenciones: number
  /** Puede juzgar por ti: lo bastante probado (MIN_JUZGADAS) y coincide contigo en al menos ACIERTOS_POR_CIEN de cada 100. */
  fiable: boolean
}

/** Por debajo de esto, una tasa alta es suerte: 5 de 5 no dice nada. */
export const MIN_JUZGADAS = 20
/** El listón de operador: que coincida contigo en 85 de cada 100. En enteros, para que 17 de 20 no caiga por un redondeo. */
export const ACIERTOS_POR_CIEN = 85

/** Qué dice de ti una decisión: aceptar es un sí; deshacer, volver atrás, corregir y descartar son un no. Descartar sin
 *  culpa (otro futuro que también pasó, o uno cortado a medias) no dice nada del resultado: no cuenta. */
export function etiquetaDe(d: { que: QueDecidio; sinCulpa?: true }): boolean | null {
  switch (d.que) {
    case 'aceptar': return true
    case 'deshacer': case 'volver': case 'corregir': return false
    case 'descartar': return d.sinCulpa ? null : false
    default: return null
  }
}

/** Las muestras del libro: una por decisión que cuenta, de todas las tareas, en el orden en que decidiste (así, más
 *  adelante, un juez aprende de las primeras y se mide con las que vinieron después). Cada línea trae la historia entera
 *  de su tarea (resultados.ts), así que basta con la última de cada una, que es lo que da leerResultados. */
export function muestrasDelJuez(resultados: readonly Resultado[]): Muestra[] {
  const out: Muestra[] = []
  for (const r of resultados) {
    for (const d of r.decisiones ?? []) {
      const si = etiquetaDe(d)
      if (si === null) continue
      out.push({ tarea: r.tarea, cuando: d.cuando, que: d.que, si, rasgos: {
        tipo: r.tipo, ante: d.ante, motor: r.motor, proveedor: r.proveedor, forma: r.forma,
        // la foto del momento si la hay; si no (una decisión de antes de la foto), lo que dice la línea
        modelo: d.modelo !== undefined ? d.modelo : r.modelo, ficheros: d.ficheros ?? r.ficheros,
        turno: d.turno, subidas: r.subidas ?? 0, esfuerzo: r.esfuerzo ?? null, futuros: (r.arena ?? '').startsWith('futuros:'),
      } })
    }
  }
  return out.sort((a, b) => a.cuando - b.cuando)
}

/** El juez de partida, sin aprender nada: lo que dijo la consola. Sí si la comprobación pasó, no si falló; ante un
 *  escrito, algo sin pruebas, un error o algo parado no tiene con qué, y se abstiene. */
export const juezDelRecibo: Juez = (r) => (r.ante === 'verificado' ? true : r.ante === 'falla' ? false : null)

/** Cuánto se parece un juez a ti en estas muestras. Con un juez que aprende, tienen que ser las que no vio al aprender:
 *  si no, mide su memoria y no su juicio. */
export function acuerdo(juez: Juez, muestras: readonly Muestra[]): Acuerdo {
  let juzgadas = 0, aciertos = 0
  for (const m of muestras) {
    const dice = juez(m.rasgos)
    if (dice === null) continue
    juzgadas++
    if (dice === m.si) aciertos++
  }
  return { muestras: muestras.length, juzgadas, aciertos, tasa: juzgadas ? aciertos / juzgadas : null, abstenciones: muestras.length - juzgadas,
    fiable: juzgadas >= MIN_JUZGADAS && aciertos * 100 >= ACIERTOS_POR_CIEN * juzgadas }
}

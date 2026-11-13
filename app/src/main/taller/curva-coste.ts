// La curva que baja: lo que cuesta cada resultado comprobado, por tipo de tarea y a lo largo del tiempo.
//
// Es la medida que manda en Esme (el coste por resultado comprobado) puesta en una línea que se puede mirar: lo que
// costaba arreglar algo al principio y lo que cuesta hoy, porque la escalera empieza por el modelo ligero, el relevo
// aligera lo que pesa y Esme recuerda cómo se hizo la vez anterior. Si no baja, también se ve: es un número, no una
// promesa.
//
// La cuenta es honrada a propósito: lo que costaron las tareas que fallaron también cuenta, repartido entre las que
// salieron bien. Una tarea barata que no funciona no abarata nada.
//
// Dos unidades. En USD cuando se sabe lo que costó cada tarea de la línea (lo dijo el motor o está en el catálogo); si
// falta una sola, en peso (fichas equivalentes, uso/registro.ts → pesoDe), que se sabe siempre y es la unidad en que
// gasta su ventana quien trabaja con una suscripción. Puro: el libro lo lee quien llama.
import { comprobado, costeUsd, encadenar, juntarFuturos, NOMBRE_TIPO, peso, type Precio, type Resultado, type TipoTarea } from './resultados'

export type Paso = 'dia' | 'semana'
export type Medida = {
  tareas: number; comprobadas: number
  /** De cada tarea, qué parte salió comprobada (0 a 1). */
  tasa: number
  /** USD de todas, o null si de alguna no se sabe. */
  coste: number | null; costePorTarea: number | null
  /** El coste repartido entre las que salieron bien. null: ninguna salió bien, o no se sabe el coste. */
  porComprobado: number | null
  peso: number; pesoPorComprobado: number | null
}
export type PuntoCoste = Medida & { desde: number }
export type TramoCoste = Medida & { desde: number; hasta: number }
export type LineaCoste = {
  tipo: TipoTarea | 'todas'; nombre: string
  unidad: 'usd' | 'peso'
  total: Medida
  /** Un punto por día (o por semana, si lo medido pasa de tres semanas), solo los que tienen tareas. */
  puntos: PuntoCoste[]
  /** Las primeras tareas y las últimas: de aquí sale si la curva baja. */
  antes: TramoCoste | null; ahora: TramoCoste | null
  /** ahora / antes − 1, en la unidad de la línea: −0,6 es que hoy cuesta un 60 % menos. */
  cambio: number | null
  frase: string
}
export type CurvaCoste = { paso: Paso; todas: LineaCoste; tipos: LineaCoste[]; hasta: number }

const MIN_CURVA = 4        // con menos tareas no hay un antes y un ahora que comparar
const MAX_TRAMO = 5        // las primeras y las últimas que se comparan
const TRES_SEMANAS = 21 * 86_400_000

export function medir(rs: readonly Resultado[], precio?: Precio): Medida {
  const tareas = rs.length
  const comprobadas = rs.filter(comprobado).length
  const costes = rs.map((r) => costeUsd(r, precio))
  const coste = tareas && costes.every((c) => c !== null) ? costes.reduce((s: number, c) => s + (c ?? 0), 0) : null
  const pesoTotal = rs.reduce((s, r) => s + peso(r), 0)
  return {
    tareas, comprobadas, tasa: tareas ? comprobadas / tareas : 0,
    coste, costePorTarea: coste !== null && tareas ? coste / tareas : null,
    porComprobado: coste !== null && comprobadas ? coste / comprobadas : null,
    peso: pesoTotal, pesoPorComprobado: comprobadas ? pesoTotal / comprobadas : null,
  }
}

/** El principio del día o de la semana (lunes) de un instante, en la hora local del equipo. */
export function inicioDe(ts: number, paso: Paso): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  if (paso === 'semana') d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

const tramo = (rs: readonly Resultado[], precio?: Precio): TramoCoste =>
  ({ ...medir(rs, precio), desde: rs[0].fin, hasta: rs[rs.length - 1].fin })

const valor = (m: Medida | null, unidad: 'usd' | 'peso'): number | null => (m ? (unidad === 'usd' ? m.porComprobado : m.pesoPorComprobado) : null)

const coma = (x: number, d: number) => x.toFixed(d).replace('.', ',')
/** «0,04 $», «1,20 $», «menos de 1 céntimo». */
export function usd(x: number): string {
  if (x < 0.005) return 'menos de 1 céntimo'
  return `${coma(x, 2)} $`
}
/** «850 fichas», «210 mil fichas», «1,2 M de fichas». */
export function fichas(x: number): string {
  if (x < 1000) return `${Math.round(x)} fichas`
  if (x < 1_000_000) return `${Math.round(x / 1000)} mil fichas`
  return `${coma(x / 1_000_000, 1)} M de fichas`
}
const cantidad = (x: number, unidad: 'usd' | 'peso') => (unidad === 'usd' ? usd(x) : fichas(x))
const porciento = (x: number) => `${x < 0 ? '−' : '+'}${Math.round(Math.abs(x) * 100)} %`
const deCada10 = (t: number) => Math.round(t * 10)

function frase(nombre: string, n: number, unidad: 'usd' | 'peso', antes: TramoCoste | null, ahora: TramoCoste | null, cambio: number | null): string {
  if (!n) return `${nombre}: aún no hay tareas.`
  if (!antes || !ahora) return `${nombre}: ${n} ${n === 1 ? 'tarea' : 'tareas'} por ahora; la curva sale a partir de ${MIN_CURVA}.`
  const a = valor(antes, unidad), b = valor(ahora, unidad)
  if (b === null) return `${nombre}: de las últimas ${ahora.tareas}, ninguna salió comprobada.`
  if (a === null) return `${nombre}: al principio no salía ninguna comprobada; en las últimas ${ahora.tareas}, ${cantidad(b, unidad)} por resultado comprobado.`
  const base = `${nombre}: de ${cantidad(a, unidad)} a ${cantidad(b, unidad)} por resultado comprobado`
  if (cambio === null || Math.abs(cambio) < 0.05) return `${base}, sin cambio que se note.`
  // por qué: lo que cuesta cada tarea y cuántas salen bien, las dos caras del coste por resultado comprobado
  const porTarea = unidad === 'usd' && antes.costePorTarea && ahora.costePorTarea !== null ? ahora.costePorTarea / antes.costePorTarea - 1
    : antes.tareas && ahora.tareas ? (ahora.peso / ahora.tareas) / (antes.peso / antes.tareas) - 1 : null
  const motivos: string[] = []
  if (porTarea !== null && Math.abs(porTarea) >= 0.1) motivos.push(`cada tarea cuesta un ${Math.round(Math.abs(porTarea) * 100)} % ${porTarea < 0 ? 'menos' : 'más'}`)
  if (deCada10(ahora.tasa) !== deCada10(antes.tasa)) motivos.push(`salen bien ${deCada10(ahora.tasa)} de cada 10 (antes ${deCada10(antes.tasa)})`)
  return `${base} (${porciento(cambio)})${motivos.length ? `: ${motivos.join(' y ')}` : ''}.`
}

function linea(tipo: TipoTarea | 'todas', rs: readonly Resultado[], paso: Paso, precio?: Precio): LineaCoste {
  const nombre = tipo === 'todas' ? 'Todas' : NOMBRE_TIPO[tipo]
  const total = medir(rs, precio)
  const unidad: 'usd' | 'peso' = total.coste !== null ? 'usd' : 'peso'
  const cubos = new Map<number, Resultado[]>()
  for (const r of rs) { const k = inicioDe(r.fin, paso); cubos.set(k, [...(cubos.get(k) ?? []), r]) }
  const puntos = [...cubos.entries()].sort(([a], [b]) => a - b).map(([desde, g]) => ({ ...medir(g, precio), desde }))
  const k = Math.min(MAX_TRAMO, Math.floor(rs.length / 2))
  const antes = rs.length >= MIN_CURVA ? tramo(rs.slice(0, k), precio) : null
  const ahora = rs.length >= MIN_CURVA ? tramo(rs.slice(-k), precio) : null
  const a = valor(antes, unidad), b = valor(ahora, unidad)
  const cambio = a && b !== null ? b / a - 1 : null
  return { tipo, nombre, unidad, total, puntos, antes, ahora, cambio, frase: frase(nombre, rs.length, unidad, antes, ahora, cambio) }
}

/** La curva de todo el libro: una línea con todas las tareas y una por tipo (las de más tareas primero). Una tarea que
 *  siguió otro motor por un relevo cuenta una vez, con lo que gastaron los dos (resultados.ts → encadenar), y unos
 *  futuros, también (juntarFuturos): lo que cuesta un resultado comprobado incluye los intentos que no te quedaste. */
export function curvaCosteDe(resultados: readonly Resultado[], o: { ahora: number; precio?: Precio }): CurvaCoste {
  const rs = juntarFuturos(encadenar(resultados))
  const paso: Paso = rs.length && o.ahora - rs[0].fin > TRES_SEMANAS ? 'semana' : 'dia'
  const porTipo = new Map<TipoTarea, Resultado[]>()
  for (const r of rs) porTipo.set(r.tipo, [...(porTipo.get(r.tipo) ?? []), r])
  const tipos = [...porTipo.entries()].map(([t, g]) => linea(t, g, paso, o.precio)).sort((a, b) => b.total.tareas - a.total.tareas || a.nombre.localeCompare(b.nombre))
  return { paso, todas: linea('todas', rs, paso, o.precio), tipos, hasta: o.ahora }
}

/** La de sin tareas vive en curva-coste-vacia.ts, sin Node, para que la ventana la importe sin arrastrar este módulo. */
export { CURVA_COSTE_VACIA } from './curva-coste-vacia'

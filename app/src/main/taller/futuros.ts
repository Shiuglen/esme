// Varios futuros («mejor de N», E05): el mismo encargo a 2 o 3 IAs distintas a la vez, cada una en su copia aislada de
// tu carpeta. Arriba queda la que pasa la comprobación; entre las que pasan, la más barata, y a igual coste la más
// rápida. Si no hay pruebas que correr (un escrito, una respuesta), arriba va la que terminó por menos y la eliges tú.
//
// Por qué IAs distintas y no la misma tres veces: dos modelos del mismo proveedor suelen fallar en lo mismo; otro
// proveedor piensa distinto. Solo si no tienes otro, los futuros salen de los modelos de uno (el más barato y el más
// capaz), que es la escalera hecha a la vez en vez de en fila.
//
// Aquí todo es puro: quién va (elegirFuturos), cómo van (clasificarFuturos) y lo que costará el conjunto (planFuturos).
// Crear las tareas, pararlas y quedarse con una es del Taller (taller.ts → futuros, quedarseCon).
import type { OpcionConfig } from '../motores/sesion-acp'
import { proveedorDe, quienDicho } from '../motores/proveedor-persona'
import { usd } from './formato'
import { peldanosDe, type Peldano } from './escalera'
import type { PlanVuelo } from './plan-vuelo'
import { comprobado, costeUsd, peso, resultadoDe, type Estimacion, type Precio, type Resultado, type TareaParaResultado } from './resultados'

export const MIN_FUTUROS = 2
export const MAX_FUTUROS = 3

/** Un motor instalado y usable, en el orden en que Esme lo elegiría (lo pagado con sitio, luego el que más acierta). */
export type MotorParaFuturos = { id: string; nombre: string; opcionModelo?: OpcionConfig }
/** Quién trabaja en un futuro: el motor y, si hace falta fijarlo, el modelo (null: el que usa ese proveedor por defecto). */
export type CandidatoFuturo = { motor: string; motorNombre: string; proveedor: string; modelo: string | null; modeloId: string | null; porque: string }

/** Reparte los futuros: uno por proveedor distinto, en el orden dado; si no llegan, los que faltan salen de los modelos
 *  del primero que tenga escalera, repartidos de punta a punta (el más barato y el más capaz). Puede devolver menos de
 *  `n` (o solo uno) si no hay con qué: quien llama decide si así merece la pena. */
export function elegirFuturos(motores: readonly MotorParaFuturos[], n: number): CandidatoFuturo[] {
  const cuantos = Math.min(MAX_FUTUROS, Math.max(MIN_FUTUROS, Math.round(n)))
  const vistos = new Set<string>()
  const distintos = motores.filter((m) => { const p = proveedorDe(m.id).id; if (vistos.has(p)) return false; vistos.add(p); return true }).slice(0, cuantos)
  const faltan = cuantos - distintos.length
  const conEscalera = faltan > 0 ? distintos.find((m) => peldanosDe(m.opcionModelo).length >= 2) : undefined
  const peldanos = conEscalera ? repartir(peldanosDe(conEscalera.opcionModelo), 1 + faltan) : []
  return distintos.flatMap((m, i): CandidatoFuturo[] => {
    const proveedor = proveedorDe(m.id).id
    if (m === conEscalera) return peldanos.map((p, j) => ({ motor: m.id, motorNombre: m.nombre, proveedor, modelo: p.nombre, modeloId: p.id,
      porque: j === 0 ? 'Su modelo más barato: si basta, sale mejor que ninguno.' : j === peldanos.length - 1 ? 'Su modelo más capaz, por si hace falta.' : 'Un punto medio.' }))
    return [{ motor: m.id, motorNombre: m.nombre, proveedor, modelo: null, modeloId: null,
      porque: i === 0 ? 'La IA que elegiría Esme para esta tarea.' : 'Otra IA: otro proveedor suele fallar en otras cosas.' }]
  })
}

/** `m` peldaños repartidos de punta a punta (con 3 de 3, todos; con 2 de 3, el primero y el último). */
export function repartir(ps: readonly Peldano[], m: number): Peldano[] {
  if (m >= ps.length) return [...ps]
  if (m <= 1) return ps.slice(0, 1)
  const idx = [...new Set(Array.from({ length: m }, (_, i) => Math.round((i * (ps.length - 1)) / (m - 1))))]
  return idx.map((i) => ps[i])
}

/** Cómo va cada futuro, de mejor a peor: comprobada (pasó la comprobación o la aplicaste), lista (terminó y la miras
 *  tú), trabajando, apartada (Esme la paró porque otra ya pasó), falla (no pasó la comprobación) y no terminó. */
export type Escalon = 'comprobada' | 'lista' | 'trabajando' | 'apartada' | 'falla' | 'no-termino'
const ORDEN: Escalon[] = ['comprobada', 'lista', 'trabajando', 'apartada', 'falla', 'no-termino']
const ACTIVAS = new Set(['preparando', 'trabajando', 'esperando'])

export type Futuro = {
  tarea: string; motor: string; motorNombre: string; modelo: string | null; quien: string
  escalon: Escalon; estado: string; coste: number | null; peso: number; ms: number | null; ficheros: number
  arriba: boolean
}
export type Futuros = {
  arena: string
  /** De mejor a peor. */
  futuros: Futuro[]
  /** La tarea de arriba: la que te quedarías hoy (null: aún ninguna terminó bien). */
  arriba: string | null
  /** Ya no trabaja ninguna: lo de arriba no va a cambiar. */
  decidido: boolean
  /** Lo que llevan entre todas (null si de alguna no se sabe), y su peso en fichas. */
  coste: number | null
  peso: number
  frase: string
}

export type TareaFutura = TareaParaResultado & { arena?: string; apartada?: true }

/** Ordena los futuros de una arena y dice, en una frase, cuál va arriba y por qué. */
export function clasificarFuturos(arena: string, tareas: readonly TareaFutura[], ahora: number, precio?: Precio): Futuros {
  const futuros = tareas.filter((t) => t.arena === arena).map((t): Futuro & { orden: number } => {
    const r = resultadoDe(t, ahora)
    const escalon: Escalon = ACTIVAS.has(t.estado) ? 'trabajando' : comprobado(r) ? 'comprobada' : t.apartada ? 'apartada' : r.estado === 'falla' ? 'falla'
      : r.estado === 'error' || r.estado === 'parada' ? 'no-termino' : 'lista'
    return { tarea: t.id, motor: t.motor, motorNombre: t.motorNombre, modelo: t.modelo, quien: t.modelo ?? t.motorNombre,
      escalon, estado: ACTIVAS.has(t.estado) ? 'trabajando' : r.estado, coste: costeUsd(r, precio), peso: peso(r), ms: r.ms, ficheros: r.ficheros,
      arriba: false, orden: ORDEN.indexOf(escalon) }
  })
  // a igual escalón, lo más barato (en dólares si de las dos se sabe; si no, en peso) y, a igual coste, lo más rápido
  futuros.sort((a, b) => a.orden - b.orden || (a.coste !== null && b.coste !== null ? a.coste - b.coste : a.peso - b.peso) || (a.ms ?? Infinity) - (b.ms ?? Infinity))
  const primero = futuros[0]
  const arriba = primero && (primero.escalon === 'comprobada' || primero.escalon === 'lista') ? primero : null
  if (arriba) arriba.arriba = true
  const costes = futuros.map((f) => f.coste)
  const lista = futuros.map(({ orden: _o, ...f }) => f)
  return {
    arena, futuros: lista, arriba: arriba?.tarea ?? null, decidido: !futuros.some((f) => f.escalon === 'trabajando'),
    coste: costes.length && costes.every((c) => c !== null) ? costes.reduce((s, c) => s + (c ?? 0), 0) : null,
    peso: futuros.reduce((s, f) => s + f.peso, 0),
    frase: fraseDe(lista, arriba),
  }
}

function fraseDe(fs: readonly Futuro[], arriba: Futuro | null): string {
  if (!fs.length) return 'No hay futuros en marcha.'
  const cuenta = (e: Escalon) => fs.filter((f) => f.escalon === e).length
  const pasan = cuenta('comprobada'), trabajan = cuenta('trabajando'), apartadas = cuenta('apartada'), fallan = cuenta('falla') + cuenta('no-termino')
  const partes: string[] = []
  if (arriba?.escalon === 'comprobada') {
    const cifra = arriba.coste !== null ? ` (${usd(arriba.coste)})` : ''
    partes.push(pasan === 1 ? `Arriba, ${arriba.quien}: es la única que pasó la comprobación${cifra}.`
      : `Arriba, ${arriba.quien}: de las ${pasan} que pasaron la comprobación, es la que menos costó${cifra}.`)
  } else if (arriba) {
    partes.push(`Arriba, ${arriba.quien}, la que terminó por menos; aquí no hay pruebas que correr, así que eliges tú.`)
  }
  if (trabajan) partes.push(trabajan === 1 ? 'Una sigue trabajando.' : `${trabajan} siguen trabajando.`)
  if (apartadas) partes.push(apartadas === 1 ? 'Esme paró la otra: ya tenías una que pasa.' : `Esme paró las otras ${apartadas}: ya tenías una que pasa.`)
  if (fallan) partes.push(fallan === 1 ? 'Una no salió bien.' : `${fallan} no salieron bien.`)
  if (!arriba && !trabajan) partes.push('Puedes probar con otras IAs.')
  return partes.join(' ')
}

/** El plan del conjunto: trabajan a la vez, así que tardan lo que la más lenta y cuestan lo de todas juntas. Con pruebas,
 *  la probabilidad de que al menos una pase: 1 − Π(1 − pᵢ), con pᵢ lo que pasó cada una en tareas como esta. */
export type PlanFuturos = {
  tiempo: Estimacion; coste: Estimacion | null; dentroDelPlan: boolean
  alMenosUna: number | null; confianza: 'medida' | 'supuesto'
  frase: string
}
export function planFuturos(planes: readonly PlanVuelo[], resultados: readonly Resultado[]): PlanFuturos {
  const max = (f: (e: Estimacion) => number) => Math.max(0, ...planes.map((p) => f(p.tiempo)))
  const tiempo = { p50: max((e) => e.p50), lo: max((e) => e.lo), hi: max((e) => e.hi) }
  const costes = planes.map((p) => p.coste)
  const coste = costes.length && costes.every((c) => c !== null)
    ? { p50: costes.reduce((s, c) => s + c!.p50, 0), lo: costes.reduce((s, c) => s + c!.lo, 0), hi: costes.reduce((s, c) => s + c!.hi, 0) } : null
  const dentroDelPlan = planes.length > 0 && planes.every((p) => p.coste?.dentroDelPlan)
  const conPruebas = planes.length > 0 && planes.every((p) => p.comprobacion.como === 'pruebas')
  let medidas = 0
  const ps = planes.map((p) => {
    const suyas = resultados.filter((r) => r.motor === p.quien.motor && (p.quien.modelo === null || r.modelo === p.quien.modelo) && r.tipo === p.tipo)
    if (suyas.length) medidas++
    // Laplace: sin nada medido, media y media; cada tarea parecida mueve la cuenta
    return (suyas.filter(comprobado).length + 1) / (suyas.length + 2)
  })
  const alMenosUna = conPruebas ? 1 - ps.reduce((s, p) => s * (1 - p), 1) : null
  const confianza = medidas === planes.length && planes.length > 0 ? 'medida' : 'supuesto'
  const quienes = planes.map((p) => quienDicho(p.quien.motor, p.quien.modelo, p.quien.motorNombre).corto)   // nunca el programa
  const orden = planes[0]?.comprobacion.orden
  const frase = [
    `${planes.length} IAs a la vez (${y(quienes)})`,
    rango(tiempo, (x) => `${Math.max(1, Math.round(x / 60_000))}`, ' min'),
    coste ? `${rango(coste, (x) => usd(x).replace(' $', ''), ' $')}${dentroDelPlan ? ', dentro de tus planes' : ''}` : null,
    alMenosUna !== null ? `${Math.round(alMenosUna * 100)} % de que al menos una pase ${orden ?? 'la comprobación'}${confianza === 'supuesto' ? ' (un supuesto)' : ''}` : 'las comparas tú',
  ].filter(Boolean).join(' · ')
  return { tiempo, coste, dentroDelPlan, alMenosUna, confianza, frase }
}

const y = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
const rango = (e: Estimacion, f: (x: number) => string, unidad: string) => { const a = f(e.lo), b = f(e.hi); return a === b ? `${a}${unidad}` : `${a}–${b}${unidad}` }

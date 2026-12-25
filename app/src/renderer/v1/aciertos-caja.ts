// Con quién aciertas, donde eliges (14-nov). Tus IAs ya dice con cuántas de tus tareas acierta cada conexión
// (paginas/conexiones-aciertos.ts, PR #128); aquí se dice donde se decide: en el menú del proveedor junto a la caja, en
// el plan (con cuántas acierta quien lo hará) y, si elegiste una con la que aciertas claramente menos que con otra que
// tienes, una línea que lo dice con las cuentas y te deja cambiar. Puro: la caja lo pinta.
//
// «Claramente» es una cuenta, no una corazonada: con lo que salió bien y mal de cada una, la probabilidad de que la otra
// acierte más (la misma creencia con que Esme elige quién sigue, main/taller/eleccion.ts: dos a favor y dos en contra de
// partida). Con pocas tareas de cualquiera de las dos, puede ser suerte y se calla.
import { fichas, usd } from '../../main/taller/formato'
import { delProveedor } from '../../main/taller/del-proveedor'
import type { DeUnProveedor } from '../../main/taller/por-proveedor'
import type { OpcionProveedor } from './conversaciones'

/** Con menos tareas, cuántas salen bien es suerte: no se pinta ni se compara (lo mismo que en Tus IAs). */
export const MIN_FIARSE = 5
/** Desde qué probabilidad de que otra acierte más se dice: con menos, la diferencia puede ser suerte. */
const SEGURO = 0.95

type Cuentas = Pick<DeUnProveedor, 'tareas' | 'bien'>
export type AciertoBreve = {
  /** Cuántas de cada 10, para pintar diez puntos; null con pocas tareas. */
  deCada10: number | null
  /** «20 de 23 bien» (con pocas, «y aún pocas para fiarse»). */
  dicho: string
  /** Lo mismo para quien no ve los puntos. */
  etiqueta: string
  /** Lo que cuesta un acierto: en dinero con tu clave, en fichas con tu plan o tu cuenta. */
  coste: string | null
}

export function aciertoBreve(a: (Cuentas & Partial<Pick<DeUnProveedor, 'forma' | 'porBien' | 'pesoPorBien'>>) | null): AciertoBreve | null {
  if (!a?.tareas) return null
  const { tareas: n, bien } = a, pocas = n < MIN_FIARSE
  const coste = a.forma === 'clave' && a.porBien != null ? `${usd(a.porBien)} por acierto` : a.pesoPorBien != null ? `unas ${fichas(a.pesoPorBien)} por acierto` : null
  return {
    deCada10: pocas ? null : Math.round((bien / n) * 10),
    dicho: `${bien} de ${n} bien${pocas ? ', aún pocas para fiarse' : ''}`,
    etiqueta: `${bien} de ${n} de tus tareas ${bien === 1 && n === 1 ? 'salió' : 'salieron'} bien`,
    coste,
  }
}

const N = 400
const REJILLA = Array.from({ length: N }, (_, i) => (i + 0.5) / N)
/** La creencia sobre cuántas acierta, en la rejilla: dos a favor y dos en contra de partida, más lo que pasó. */
function creencia({ tareas, bien }: Cuentas): number[] {
  const a = bien + 1, b = tareas - bien + 1
  const log = REJILLA.map((x) => a * Math.log(x) + b * Math.log(1 - x))
  const max = Math.max(...log), e = log.map((v) => Math.exp(v - max)), z = e.reduce((s, v) => s + v, 0)
  return e.map((v) => v / z)
}

/** La probabilidad de que con `b` aciertes más que con `a`. */
export function pMejor(a: Cuentas, b: Cuentas): number {
  const fa = creencia(a), fb = creencia(b)
  let hastaAqui = 0, p = 0
  for (let i = 0; i < N; i++) {
    p += fa[i] * (1 - hastaAqui - fb[i] / 2)
    hastaAqui += fb[i]
  }
  return p
}

const nombreDe = (o: OpcionProveedor) => (o.proveedor === 'claves' ? 'tus claves' : o.nombre ?? o.etiqueta)
const deLaOpcion = (o: OpcionProveedor, todos: readonly DeUnProveedor[]) => (o.proveedor && o.forma ? delProveedor(todos, o.proveedor, o.forma) : null)
/** Lo de cada opción del menú, por su id. */
export const aciertosDeOpciones = (opciones: readonly OpcionProveedor[], todos: readonly DeUnProveedor[]): Record<string, AciertoBreve | null> =>
  Object.fromEntries(opciones.map((o) => [o.id, aciertoBreve(deLaOpcion(o, todos))]))

/** Si elegiste una con la que aciertas claramente menos que con otra que tienes: cuál, y la frase con las cuentas. Con
 *  «Automático» elige el Taller (lo pagado con sitio primero) y no se le corrige. */
export function mejorConOtra(elegida: OpcionProveedor, opciones: readonly OpcionProveedor[], todos: readonly DeUnProveedor[]): { id: string; nombre: string; frase: string } | null {
  const a = deLaOpcion(elegida, todos)
  if (!a || a.tareas < MIN_FIARSE) return null
  const mejor = opciones.flatMap((o) => {
    // la elegida también entra: contra sí misma da 0,5 y nunca llega a SEGURO
    const b = deLaOpcion(o, todos)
    return b && b.tareas >= MIN_FIARSE ? [{ o, b, p: pMejor(a, b) }] : []
  }).filter((x) => x.p >= SEGURO).sort((x, y) => y.p - x.p || y.b.tareas - x.b.tareas)[0]
  if (!mejor) return null
  const nb = nombreDe(mejor.o)
  return { id: mejor.o.id, nombre: nb, frase: `Con ${nb} salieron bien ${mejor.b.bien} de tus ${mejor.b.tareas} tareas; con ${nombreDe(elegida)}, ${a.bien} de ${a.tareas}.` }
}

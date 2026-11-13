// El relevo antes del corte: si al plan del proveedor no le queda sitio para el turno que viene, ese turno no empieza ahí.
//
// Hasta hoy el relevo a otro proveedor era una reacción: el proveedor cortaba a mitad de un turno, la tarea quedaba en
// error con ficheros a medio tocar y otra tarea heredaba el parche. Pero el corte se ve venir: el programa oficial dice
// en cada turno cuánto llevas de la ventana de 5 horas y de la semana (conexiones/ventanas.ts). Entre un turno y el
// siguiente, con eso, se decide:
//
// - **Cabe:** sigue como iba.
// - **No cabe, pero cabría aligerando:** conversación nueva con una nota en el MISMO proveedor (relevo-contexto.ts). Se
//   pierde menos que cambiando de proveedor: mismo modelo, misma cuenta.
// - **No cabe ni así, o el plan ya está agotado:** el turno lo hace otro proveedor, en la misma tarea y la misma copia.
//   Nunca otra cuenta del mismo proveedor (ni su clave de API: eso es gastar tu dinero sin preguntarte).
//
// Nunca a mitad de un turno ni en una corrección en caliente, igual que el relevo por contexto. Sin dato no se decide.
//
// Lo que gasta un turno se mide en la unidad en que paga quien tiene una suscripción: puntos de su ventana. La tarea
// mide los suyos (lo que llevaba el plan antes y después de cada turno); mientras no tiene medida vale un supuesto.
// Los supuestos (TURNO, MINIMO, HOLGURA) están sin contrastar: hacen falta los recibos de tareas reales, que desde hoy
// quedan en el evento `fin` de cada turno.
//
// Los supuestos salen del genoma (genoma/genoma.ts): la holgura y los turnos que se miran se pueden variar; lo que se
// supone de un turno, no (se sustituye por lo medido en cuanto la tarea hace uno).
import { fichaDeClave, type ClaseVentana } from '../conexiones/fichas'
import { alDia, type Lectura } from '../conexiones/ventanas'
import { GENOMA_BASE, type Genoma } from '../genoma/genoma'
import { SIN_SALIDA_MS } from './fallos'

/** Lo que gasta un turno de cada ventana, en puntos de porcentaje. */
export type Gasto = Partial<Record<ClaseVentana, number>>

/** Lo que se le supone a un turno cuando la tarea aún no midió ninguno. */
// las peticiones gratis (50 al día en OpenRouter sin haber pagado): un turno de agente son varias, cada una un 2 %
export const TURNO: Record<ClaseVentana, number> = GENOMA_BASE.relevoVentana.turno
/** Lo mínimo que se le supone aunque la medida diga menos: hay proveedores que redondean y un turno «de cero» no existe. */
export const MINIMO: Record<ClaseVentana, number> = GENOMA_BASE.relevoVentana.minimo
/** El turno ha de caber con un cuarto de sobra: quedarse corto es un turno cortado a medias. */
export const HOLGURA = GENOMA_BASE.relevoVentana.holgura
/** Los turnos que se miran para saber lo que gasta uno. */
export const ULTIMOS = GENOMA_BASE.relevoVentana.ultimos

const DIA = 24 * 3600_000
/** Lo que dura cada ventana: una lectura más vieja ya no habla de la ventana de ahora. */
const DURA: Record<ClaseVentana, number> = { '5h': 5 * 3600_000, semana: 7 * DIA, dia: DIA, mes: 31 * DIA, limite: SIN_SALIDA_MS, gratis: DIA }

export type Aprieto = {
  clase: ClaseVentana
  /** Los puntos que quedan de la ventana (0 si está agotada). */
  queda: number
  /** Los puntos que se le calculan al turno que viene. */
  turno: number
  renueva: number | null
  agotada: boolean
}

const decima = (x: number) => Math.round(x * 10) / 10

/** ¿Le falta sitio al plan para el turno que viene? null: cabe, o no hay dato con que decidir.
 *  `alivio`: la parte del turno que quedaría si la conversación se aligera (1: tal cual). */
export function aprieto(lectura: Lectura | undefined, gasto: Gasto | undefined, ahora: number, alivio = 1, g: Genoma = GENOMA_BASE): Aprieto | null {
  if (!lectura) return null
  const supuesto = g.relevoVentana
  const edad = ahora - lectura.leido
  const fuera: Aprieto[] = []
  for (const v of alDia(lectura, ahora).ventanas) {
    // sin hora de renovación solo queda la edad: un corte vale lo que el resto del relevo, y un porcentaje, lo que dura su ventana
    if (v.renueva === null && edad > (v.agotada ? Math.min(SIN_SALIDA_MS, DURA[v.clase]) : DURA[v.clase])) continue
    const medido = gasto?.[v.clase]
    const turno = medido === undefined ? supuesto.turno[v.clase] : Math.max(medido, supuesto.minimo[v.clase])
    if (v.agotada) { fuera.push({ clase: v.clase, queda: 0, turno, renueva: v.renueva, agotada: true }); continue }
    if (v.usado === null) continue
    const queda = Math.max(0, 100 - v.usado)
    if (queda < turno * Math.min(1, Math.max(0, alivio)) * supuesto.holgura) fuera.push({ clase: v.clase, queda: decima(queda), turno: decima(turno), renueva: v.renueva, agotada: false })
  }
  // la agotada primero; entre iguales, la que tarda más en renovarse: es la que dice cuándo se puede volver
  fuera.sort((a, b) => Number(b.agotada) - Number(a.agotada) || (b.renueva ?? 0) - (a.renueva ?? 0))
  return fuera[0] ?? null
}

/** Lo que gastó un turno de cada ventana: lo que llevaba el plan después menos lo que llevaba antes. Una ventana que se
 *  renovó entre medias no da medida, y sin una lectura más nueva tampoco: que el programa no dijera nada no es gastar cero. */
export function gastoEntre(antes: Lectura | undefined, despues: Lectura | undefined): Gasto {
  const g: Gasto = {}
  if (!antes || !despues || despues.leido <= antes.leido) return g
  for (const d of despues?.ventanas ?? []) {
    const a = antes?.ventanas.find((x) => x.clase === d.clase)
    if (!a || a.usado === null || d.usado === null) continue
    if (a.renueva !== null && d.renueva !== null && Math.abs(d.renueva - a.renueva) > 60_000) continue
    const delta = d.usado - a.usado
    if (delta >= 0) g[d.clase] = decima(delta)
  }
  return g
}

/** De los últimos turnos medidos, lo que más gastó uno de cada ventana. undefined: aún no hay medida. */
export function gastoEsperado(turnos: readonly Gasto[], genoma: Genoma = GENOMA_BASE): Gasto | undefined {
  const g: Gasto = {}
  for (const t of turnos.slice(-genoma.relevoVentana.ultimos)) {
    for (const [clase, x] of Object.entries(t) as [ClaseVentana, number][]) g[clase] = Math.max(g[clase] ?? 0, x)
  }
  return Object.keys(g).length ? g : undefined
}

/** El proveedor al que pertenece un id de los que ve la persona (motores/proveedor-persona.ts): la clave de la API de
 *  Anthropic es de Claude. */
const casaDe = (id: string): string => (id.startsWith('clave:') ? fichaDeClave(id.slice('clave:'.length))?.id ?? id : id)
/** Nunca a otra cuenta del mismo proveedor: su programa oficial y su clave son la misma casa. */
export const mismoProveedor = (a: string, b: string): boolean => casaDe(a) === casaDe(b)

const NOMBRE: Record<ClaseVentana, string> = { '5h': 'su ventana de 5 horas', semana: 'su semana', dia: 'su día', mes: 'su mes', limite: 'su límite', gratis: 'sus peticiones gratis de hoy' }
const numero = (x: number) => String(decima(x)).replace('.', ',')

/** «a las 17:00» si es en menos de un día; si no, «el domingo a las 13:00». `zona`: solo para las pruebas. */
function cuando(renueva: number, ahora: number, zona?: string): string {
  const hora = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit', hour12: false, ...(zona ? { timeZone: zona } : {}) }).format(renueva)
  if (renueva - ahora < DIA) return `a las ${hora}`
  const dia = new Intl.DateTimeFormat('es-ES', { weekday: 'long', ...(zona ? { timeZone: zona } : {}) }).format(renueva)
  return `el ${dia} a las ${hora}`
}
const vuelta = (p: Aprieto, ahora: number, zona?: string) => (p.renueva !== null && p.renueva > ahora ? ` (se renueva ${cuando(p.renueva, ahora, zona)})` : '')

/** Lo que lee la persona cuando el turno lo hace otro proveedor. `de` y `a`: como los ve («Claude · tu suscripción»). */
export function avisoDeCambio(o: { de: string; a: string; por: Aprieto; ahora: number; primero?: boolean; zona?: string }): string {
  const p = o.por
  const porque = p.agotada
    ? `${o.de} llegó al tope de ${NOMBRE[p.clase]}${vuelta(p, o.ahora, o.zona)}.`
    : `a ${o.de} le quedaba un ${numero(p.queda)} % de ${NOMBRE[p.clase]}${vuelta(p, o.ahora, o.zona)} y este turno no cabía.`
  return o.primero ? `Empieza ${o.a}: ${porque}` : `Sigue ${o.a}: ${porque} Lleva una nota de lo hecho, y lo que cambió sigue en la copia.`
}

/** Lo que lee cuando la tarea se queda en su proveedor pero suelta la conversación para caber en lo que queda. */
export function avisoDeAligerar(o: { de: string; por: Aprieto; ahora: number; zona?: string }): string {
  return `Conversación nueva con una nota: a ${o.de} le queda un ${numero(o.por.queda)} % de ${NOMBRE[o.por.clase]}${vuelta(o.por, o.ahora, o.zona)} y releyendo la anterior este turno no cabía. Lo que cambió sigue en la copia.`
}

/** La opción que la persona ve en la tarea: si Esme puede pasarla a otro proveedor. */
export const OPCION_PROVEEDOR = { id: 'proveedor', nombre: 'Proveedor', valores: [
  { id: 'auto', nombre: 'Cambio automático', descripcion: 'Si a este proveedor no le queda plan para el turno, lo hace otro de los tuyos con una nota' },
  { id: 'fijo', nombre: 'Solo este proveedor', descripcion: 'La tarea se queda con este proveedor aunque se le acabe el plan' }] }

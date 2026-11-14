// El gasto de una persona frente a los topes de su organización (spec 2026-11-13-empresa). Puro: suma lo que Esme ya
// apunta en el registro de uso (uso/registro.ts, una línea por turno con su coste) por día y por mes, en el reloj de
// la persona, y lo compara con los topes. Avisa al pasar la fracción de aviso (80 % de serie) y, al 100 %, bloquea o
// solo avisa, según diga la política. Son dólares estimados: lo que el proveedor dijo que costó o, si no lo dijo, el
// precio del catálogo; con una suscripción, lo que costaría por API (el tope mide el valor, no la factura).
import { costeDe, type Consumo } from '../uso/registro'
import type { ModeloCatalogo } from '../catalogo/modelsdev'

export type Gasto = { dia: number; mes: number }
export type Topes = { personaDia?: number; personaMes?: number; tarea?: number; aviso: number; alLlegar: 'avisar' | 'bloquear' }
export type Periodo = 'dia' | 'mes'
export type EstadoTope =
  | { estado: 'ok' }
  | { estado: 'aviso' | 'tope'; periodo: Periodo; fraccion: number; gastado: number; tope: number; bloquea: boolean }

type Precio = Pick<ModeloCatalogo, 'coste'>
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

/** El comienzo del día y del mes en el reloj de la persona: a las 23:30 de su martes sigue siendo martes. */
export function inicios(ahora: number): { dia: number; mes: number } {
  const d = new Date(ahora)
  return { dia: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), mes: new Date(d.getFullYear(), d.getMonth(), 1).getTime() }
}

/** Lo gastado hoy y este mes, en dólares estimados. Lo del futuro (un reloj que se movió) no cuenta. */
export function sumarGasto(consumos: readonly Consumo[], precio: (proveedor: string, modelo: string) => Precio | undefined, ahora: number): Gasto {
  const { dia, mes } = inicios(ahora)
  const g: Gasto = { dia: 0, mes: 0 }
  for (const c of consumos) {
    if (!c || typeof c.ts !== 'number' || c.ts < mes || c.ts > ahora) continue
    const usd = num(costeDe(c, precio(c.proveedor, c.modelo)))
    g.mes += usd
    if (c.ts >= dia) g.dia += usd
  }
  return g
}

/** Lo que lleva gastado una tarea (sus turnos en el registro de uso). */
export function gastoDeTarea(consumos: readonly Consumo[], tarea: string, precio: (proveedor: string, modelo: string) => Precio | undefined): number {
  let usd = 0
  for (const c of consumos) if (c?.tarea === tarea) usd += num(costeDe(c, precio(c.proveedor, c.modelo)))
  return usd
}

/** Cómo va el gasto frente a los topes de día y de mes: lo peor de los dos. Al 100 %, `bloquea` si la política
 *  manda bloquear; si manda avisar, se sigue y se avisa. Un tope de 0 significa «nada»: cualquier gasto lo pasa. */
export function evaluarTopes(g: Gasto, t: Topes): EstadoTope {
  let peor: EstadoTope = { estado: 'ok' }
  const rango = (e: EstadoTope) => (e.estado === 'ok' ? 0 : e.estado === 'aviso' ? 1 + e.fraccion : 10 + e.fraccion)
  for (const [periodo, gastado, tope] of [['dia', num(g.dia), t.personaDia], ['mes', num(g.mes), t.personaMes]] as const) {
    if (tope === undefined || !Number.isFinite(tope) || tope < 0) continue
    const fraccion = tope === 0 ? (gastado > 0 ? Infinity : 1) : gastado / tope
    let e: EstadoTope = { estado: 'ok' }
    if (fraccion >= 1) e = { estado: 'tope', periodo, fraccion, gastado, tope, bloquea: t.alLlegar === 'bloquear' }
    else if (fraccion >= t.aviso) e = { estado: 'aviso', periodo, fraccion, gastado, tope, bloquea: false }
    if (rango(e) > rango(peor)) peor = e
  }
  return peor
}

/** Una tarea pasa su tope cuando lo que lleva (o lo que se calcula que costará) es MÁS que el tope. */
export const pasaTopeTarea = (usd: number | null | undefined, t: Pick<Topes, 'tarea'>): boolean =>
  t.tarea !== undefined && typeof usd === 'number' && Number.isFinite(usd) && usd > t.tarea

export const dolares = (x: number): string => `${x < 0.01 && x > 0 ? x.toFixed(4) : x.toFixed(2)} $`.replace('.', ',')

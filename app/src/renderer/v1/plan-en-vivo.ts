// El plan en vivo (salto de estructura, 13-nov): mientras escribes, debajo de la caja se dibuja lo que va a pasar antes
// de que pase. Quién lo hará (y a qué modelo sube si su prueba falla), cuánto tardará, cuánto costará y cómo se sabrá que
// está bien. Con «Máximo», lo mismo para varias IAs a la vez. Puro: los números salen de plan-vuelo.ts y futuros.ts.
import type { Esfuerzo, PlanFuturos, PlanVuelo } from '../lib/bridge'
import type { PlanesEsfuerzo } from '../../main/ipc-taller'
import type { NivelEsfuerzo } from '../../main/esfuerzo/niveles'
import { fichas, rangoCoste, rangoTiempo, usd } from '../../main/taller/formato'
import { aciertoBreve } from './aciertos-caja'

/** `aciertos`: en «Quién», con cuántas de tus tareas acierta quien lo hará (solo con tareas de sobra: si no, es suerte). */
export type Celda = { titulo: 'Quién' | 'Tiempo' | 'Coste' | 'Se comprueba'; valor: string; nota?: string; aciertos?: { deCada10: number; dicho: string; etiqueta: string } }
export type PlanMostrado = { ias: { id: string; nombre: string }[]; celdas: Celda[] }

const confianza = (c: string) => (c === 'medida' ? 'medido en tus tareas' : c === 'parecida' ? 'por tareas parecidas' : 'a ojo, aún sin medidas')
const y = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
const conNota = ({ nota, aciertos, ...c }: Celda): Celda => ({ ...c, ...(nota === undefined ? {} : { nota }), ...(aciertos ? { aciertos } : {}) })
// el nombre del proveedor sale de su etiqueta («Claude · tu suscripción»); lo que va con tus claves es Esme (lib/nombre-ia.ts)
const proveedorDelPlan = (p: PlanVuelo) => ({ id: p.quien.proveedor, nombre: p.quien.proveedor === 'claves' ? 'Esme' : p.quien.etiqueta.split(' · ')[0] })

export function celdasDePlan(p: PlanVuelo): PlanMostrado {
  const q = p.quien
  const a = aciertoBreve(q.aciertos ?? null)
  const coste: Celda = p.coste
    ? p.coste.dentroDelPlan ? { titulo: 'Coste', valor: 'Dentro de tu plan', nota: `por API serían ${rangoCoste(p.coste)}` } : { titulo: 'Coste', valor: rangoCoste(p.coste) }
    : { titulo: 'Coste', valor: p.peso ? `unas ${fichas(p.peso.p50)}` : 'Sin precio' }
  return {
    ias: [proveedorDelPlan(p)],
    celdas: ([
      { titulo: 'Quién', valor: q.nombre, nota: q.escalera?.siguiente ? `si su prueba falla, sube a ${q.escalera.siguiente}` : q.porque,
        ...(a?.deCada10 != null ? { aciertos: { deCada10: a.deCada10, dicho: a.dicho, etiqueta: a.etiqueta } } : {}) },
      { titulo: 'Tiempo', valor: rangoTiempo(p.tiempo), nota: confianza(p.tiempo.confianza) },
      coste,
      p.comprobacion.como === 'pruebas'
        ? { titulo: 'Se comprueba', valor: `con ${p.comprobacion.orden}`, nota: 'si no pasa, no se da por bueno' }
        : { titulo: 'Se comprueba', valor: 'Lo compruebas tú', nota: 'al leerlo; aplicarlo es tu sí' },
    ] satisfies Celda[]).map(conNota),
  }
}

const NUMERO = ['', 'una', 'las dos', 'las tres', 'las cuatro', 'las cinco']
export function celdasDeFuturos(p: PlanFuturos, planes: readonly PlanVuelo[]): PlanMostrado {
  const ias = planes.map(proveedorDelPlan)
  const juntas = NUMERO[planes.length] ?? `las ${planes.length}`
  const orden = planes[0]?.comprobacion.orden
  return {
    ias,
    celdas: [
      { titulo: 'Quién', valor: `${planes.length} IAs a la vez`, nota: y(ias.map((x) => x.nombre)) },
      { titulo: 'Tiempo', valor: rangoTiempo(p.tiempo), nota: confianza(p.confianza) },
      { titulo: 'Coste', valor: p.dentroDelPlan ? 'Dentro de tus planes' : p.coste ? rangoCoste(p.coste) : 'Sin precio', nota: `${juntas} juntas` },
      p.alMenosUna !== null
        ? { titulo: 'Se comprueba', valor: `${Math.round(p.alMenosUna * 100)} % de que una pase`, nota: `${orden ? `con ${orden}; ` : ''}te quedas con la que pasa` }
        : { titulo: 'Se comprueba', valor: 'Eliges tú', nota: 'la que mejor te parezca' },
    ] satisfies Celda[],
  }
}

/** Pediste el modelo ligero o el fuerte y esta IA no deja elegirlo (sin peldaños: main/taller/esfuerzo.ts). */
export function avisoDeEsfuerzo(e: Esfuerzo, config: Record<string, string>): string | null {
  return (e === 'rapido' || e === 'a-fondo') && !config.model ? 'Esta IA no deja elegir modelo: va como en Normal.' : null
}

/** Lo que costaría el mismo encargo con cada esfuerzo, para elegir sabiendo el precio. `auto`: el que elige Auto. */
export type NivelConPrecio = { nivel: NivelEsfuerzo; nombre: string; precio: string; tiempo: string; futuros: number }
export type PreciosDeNiveles = { niveles: NivelConPrecio[]; auto: NivelEsfuerzo; porque: string }
const MINUTO = 60_000
export function preciosDeNiveles(p: PlanesEsfuerzo): PreciosDeNiveles {
  return {
    niveles: p.planes.map((n) => ({
      nivel: n.nivel, nombre: n.nombre, futuros: n.futuros,
      precio: n.dentroDelPlan ? 'en tu plan' : !n.coste ? 'sin precio' : n.coste.p50 < 0.005 ? '<0,01 $' : usd(n.coste.p50),
      tiempo: n.tiempo.p50 < MINUTO ? '<1 min' : `${Math.round(n.tiempo.p50 / MINUTO)} min`,
    })),
    auto: p.recomendado.nivel, porque: p.recomendado.porque,
  }
}

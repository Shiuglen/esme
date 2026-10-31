// Lo que la página de un proyecto enseña, sacado del estado: las fases del plan, por qué espera cada hilo, la
// conversación con la coordinadora y lo que puedes hacer con cada hilo. Las reglas viven en main/proyectos (el plan, el
// testigo): aquí solo se cuentan en palabras, para que la página no tenga que saberlas.
// Puro, sin dependencias de Node.
import { URGENCIA, type Asunto } from '../../main/proyectos/bandeja'
import type { Autonomia, Autor, Decision, EstadoHilo, EstadoProyecto, Hilo, Mensaje } from '../../main/proyectos/modelo'
import { QUIETOS } from '../../main/proyectos/modelo'
import { llevadoPor, type Plan } from '../../main/proyectos/plan'

export type Tono = 'luz' | 'atencion' | 'peligro' | 'calma' | 'hecho'
export const ESTADOS: Record<EstadoHilo, { nombre: string; tono: Tono }> = {
  'en-cola': { nombre: 'En cola', tono: 'calma' },
  trabajando: { nombre: 'Trabajando', tono: 'luz' },
  'te-espera': { nombre: 'Te espera', tono: 'atencion' },
  'para-revisar': { nombre: 'Para revisar', tono: 'atencion' },
  hecho: { nombre: 'Hecho', tono: 'hecho' },
  fallido: { nombre: 'Falló', tono: 'peligro' },
  parado: { nombre: 'Parado', tono: 'calma' },
}

const titulo = (e: EstadoProyecto, id: string) => `«${e.hilos[id]?.titulo ?? id}»`
const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`)

/** Las fases del plan: cada hilo va en la columna siguiente a la de su dependencia más tardía. El registro no admite
 *  ciclos (un hilo solo depende de hilos de antes), así que basta un recorrido en el orden de creación. */
export function fases(e: EstadoProyecto): string[][] {
  const nivel = new Map<string, number>()
  const cols: string[][] = []
  for (const id of e.orden) {
    const n = Math.max(-1, ...e.hilos[id].dependeDe.map((d) => nivel.get(d) ?? -1)) + 1
    nivel.set(id, n)
    ;(cols[n] ??= []).push(id)
  }
  return cols
}

/** Por qué espera un hilo, en palabras y con los títulos de los demás. null si no espera (trabaja, acabó…). */
export function esperaDe(e: EstadoProyecto, plan: Plan, id: string): string | null {
  if (plan.arrancar.includes(id)) return 'Arranca ahora'
  const w = plan.esperan.find((x) => x.hilo === id)
  if (!w) return null
  switch (w.por) {
    case 'dependencias': return `Espera a ${lista(w.faltan.map((x) => titulo(e, x)))}`
    case 'bloqueado': return `No puede seguir: ${w.fallaron.length === 1 ? 'falló' : 'fallaron'} ${lista(w.fallaron.map((x) => titulo(e, x)))}`
    case 'decision': return `Espera tu respuesta: ${lista(w.decisiones.map((d) => `«${e.decisiones[d]?.pregunta ?? d}»`))}`
    case 'zona': return `Espera a ${lista(w.con.map((x) => titulo(e, x)))}: tocan lo mismo`
    case 'cupo': return `Espera hueco: ${w.cupo === 1 ? 'trabaja 1' : `trabajan ${w.cupo}`} a la vez`
    case 'proyecto': case 'presupuesto': return `Espera: ${w.detalle}`
  }
}

const ORDEN_RESUMEN: EstadoHilo[] = ['trabajando', 'te-espera', 'para-revisar', 'en-cola', 'fallido', 'parado']

/** Los hilos en una línea, lo que trabaja y lo que te espera primero: «2 trabajando · 1 te espera · 3 hechos de 6». */
export function resumenHilos(e: EstadoProyecto): string {
  const c = Object.fromEntries(Object.keys(ESTADOS).map((s) => [s, 0])) as Record<EstadoHilo, number>
  for (const id of e.orden) c[e.hilos[id].estado]++
  return resumenDeCuentas(c)
}

/** Lo mismo, desde las cuentas de cada estado (lo que trae la lista de proyectos). */
export function resumenDeCuentas(c: Record<EstadoHilo, number>): string {
  const n = Object.values(c).reduce((s, x) => s + x, 0)
  if (!n) return 'Todavía sin hilos'
  const partes = ORDEN_RESUMEN.filter((s) => c[s]).map((s) => `${c[s]} ${ESTADOS[s].nombre.toLowerCase()}`)
  return [...partes, `${c.hecho} ${c.hecho === 1 ? 'hecho' : 'hechos'} de ${n}`].join(' · ')
}

const ORDEN_BARRA: EstadoHilo[] = ['hecho', 'para-revisar', 'trabajando', 'te-espera', 'en-cola', 'fallido', 'parado']

/** La barra de un proyecto en la lista: un tramo por estado con hilos, de lo acabado a lo que falta. */
export function barra(c: Record<EstadoHilo, number>): Array<{ estado: EstadoHilo; n: number; parte: number }> {
  const total = ORDEN_BARRA.reduce((s, x) => s + c[x], 0)
  return ORDEN_BARRA.filter((x) => c[x] > 0).map((x) => ({ estado: x, n: c[x], parte: c[x] / total }))
}

/** Lo gastado, como se lee: sin decimales de más y sin un «0,00 $» que parezca gratis cuando no lo es. */
export function gasto(coste: number): string {
  if (coste <= 0) return 'sin gasto'
  if (coste < 0.01) return 'menos de 0,01 $'
  return `${coste.toLocaleString('es-ES', { maximumFractionDigits: 2 })} $`
}

export const AUTONOMIA: Record<Autonomia, { nombre: string; frase: string }> = {
  pregunta: { nombre: 'Te pregunta', frase: 'Te enseña el plan y espera tu sí antes de lanzar nada.' },
  equilibrio: { nombre: 'Equilibrio', frase: 'Lanza lo que tiene vuelta atrás y te pregunta lo que no.' },
  'manos-libres': { nombre: 'Manos libres', frase: 'Decide sola lo que tiene vuelta atrás y te lo cuenta. Lo que no, te lo pregunta siempre.' },
}

export type Boton = { que: 'taller'; tarea: string } | { que: 'traer' | 'reintentar'; hilo: string } | { que: 'cerrar' }

/** Lo que puedes hacer con un asunto de la bandeja sin salir de ella. Las decisiones llevan sus opciones aparte. */
export function botonesDe(a: Asunto, e: EstadoProyecto): Boton[] {
  const tarea = (id: string): Boton[] => { const t = e.hilos[id]?.tareas.at(-1); return t ? [{ que: 'taller', tarea: t }] : [] }
  switch (a.tipo) {
    case 'te-espera': return tarea(a.hilo)
    case 'para-revisar': return [{ que: 'traer', hilo: a.hilo }, ...tarea(a.hilo)]
    case 'fallido': return [{ que: 'reintentar', hilo: a.hilo }, ...tarea(a.hilo)]
    case 'terminado': return [{ que: 'cerrar' }]
    default: return []
  }
}

/** Quién habló, como se enseña: tu nombre (o «Tú»), la coordinadora, Esme o el hilo por su título. */
export function nombreDe(a: Autor, e: EstadoProyecto): string {
  if (a.tipo === 'coordinadora') return 'Coordinadora'
  if (a.tipo === 'esme') return 'Esme'
  if (a.tipo === 'hilo') return (a.id && e.hilos[a.id]?.titulo) || a.id || 'Un hilo'
  return a.nombre ?? 'Tú'
}

export type Turno = { tipo: 'mensaje'; m: Mensaje; quien: string; mio: boolean } | { tipo: 'decision'; d: Decision }

/** La conversación del proyecto: tus mensajes, los de la coordinadora y Esme, y sus preguntas, en el orden en que
 *  pasaron. Lo que se le dijo a un hilo va en ese hilo, no aquí. */
export function conversacion(e: EstadoProyecto): Turno[] {
  const turnos: Array<Turno & { ts: number }> = [
    ...e.mensajes.filter((m) => 'proyecto' in m.a).map((m) => ({ tipo: 'mensaje' as const, m, quien: nombreDe(m.por, e), mio: m.por.tipo === 'persona', ts: m.ts })),
    ...Object.values(e.decisiones).map((d) => ({ tipo: 'decision' as const, d, ts: d.ts })),
  ]
  return turnos.sort((a, b) => a.ts - b.ts).map(({ ts: _, ...t }) => t as Turno)
}

/** En qué va un hilo: el paso en curso (o el siguiente que falta) y cuántos lleva hechos. */
export function progresoDe(h: Hilo): { hechos: number; total: number; ahora?: string } {
  const hechos = h.checklist.filter((p) => p.estado === 'hecho').length
  const ahora = (h.checklist.find((p) => p.estado === 'en-curso') ?? h.checklist.find((p) => p.estado === 'pendiente'))?.texto
  return { hechos, total: h.checklist.length, ...(ahora ? { ahora } : {}) }
}

export type Accion = 'traer' | 'reintentar' | 'decir' | 'parar' | 'taller'

/** Lo que puedes hacer con un hilo ahora, lo principal primero. Un hilo cuyo trabajo ya va dentro de otro (el testigo)
 *  se trae y se le habla a través de ese otro. */
export function accionesDe(e: EstadoProyecto, id: string): Accion[] {
  const h = e.hilos[id]
  const dentro = !!llevadoPor(e, id)
  const quieto = QUIETOS.includes(h.estado)
  const a: Accion[] = []
  if (h.estado === 'para-revisar' && !dentro) a.push('traer')
  if (h.estado === 'fallido' || h.estado === 'parado') a.push('reintentar')
  if (h.estado !== 'hecho' && !dentro) a.push('decir')
  if (!quieto) a.push('parar')
  if (h.tareas.length && h.estado !== 'hecho' && h.estado !== 'fallido' && h.estado !== 'parado') a.push('taller')
  return a
}

/** Lo que de verdad te necesita de un proyecto (la misma cuenta que la lista): lo que puede esperar no entra. */
export const necesitan = (b: Asunto[]) => b.filter((a) => a.urgencia <= URGENCIA.revisar)

/** Quita lo que «Hoy» ya te pide por su lado: un hilo que te espera es una tarea del Taller con su permiso, y ese permiso
 *  ya sale en Hoy con sus botones de verdad. Manda la última tarea del hilo (las de antes ya no piden nada). */
export const sinRepetir = (b: Asunto[], e: EstadoProyecto, yaEnHoy: ReadonlySet<string>) =>
  b.filter((a) => {
    if (a.tipo !== 'te-espera') return true
    const ultima = e.hilos[a.hilo]?.tareas.at(-1)
    return !(ultima && yaEnHoy.has(ultima))
  })

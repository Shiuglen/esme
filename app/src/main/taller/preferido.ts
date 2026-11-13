// El agente al que va un encargo cuando nadie elige (la conversación, Oficio, el lanzador, la agenda, los proyectos).
import type { Lectura } from '../conexiones/ventanas'
import { cuentaComoFallo, fueraHasta, motorSinSalida } from './fallos'
import { esPlanPagado, sitio, type PlanDe } from './reparto'
import { SUSCRIPCION } from './suscripcion'

/** Tu suscripción si se puede usar; si no, el que más tareas dejó listas DE LOS QUE SIGUEN INSTALADOS: uno que desinstalaste no puede trabajar, por buena que sea
 *  su historia (antes se elegía igual y el encargo fallaba con «no está instalado» aunque hubiera otro listo). Sin
 *  historia, el primero instalado; sin ninguno, null (y quien encarga dice que no hay motor). Nunca uno que pide
 *  aprobación (el adaptador de Claude, que usa tu suscripción por el Agent SDK): eso no se elige por ti. */
type TareaVista = { estado: string; motor: string; error?: string; inicio?: number; fin?: number }

/** La suscripción, si se puede usar ahora: no está fuera por quedarse sin salida (cuota, sesión), como el relevo, y no
 *  falla más de lo que acierta. */
function suscripcionUsable(id: string, tareas: readonly TareaVista[], ahora: number, lectura?: Lectura): boolean {
  const suyas = tareas.filter((x) => x.motor === id)
  const ultima = suyas.reduce<TareaVista | undefined>((u, x) => (!u || (x.inicio ?? 0) > (u.inicio ?? 0) ? x : u), undefined)
  if (ultima?.estado === 'error' && ultima.error && motorSinSalida(ultima.error) && ahora < fueraHasta(ultima, lectura)) return false
  const listas = suyas.filter((x) => x.estado === 'lista').length
  const fallos = suyas.filter((x) => x.estado === 'error' && (!x.error || cuentaComoFallo(x.error))).length
  return fallos <= listas
}

/** `plan`: lo que el programa de cada motor dijo de su plan (taller/reparto.ts). Sin él, solo cuenta lo que pasó en tus tareas. */
export function preferidoDe(tareas: readonly TareaVista[], motores: readonly { id: string; instalado: boolean; cumplimiento?: string }[], ahora = Date.now(), plan: PlanDe = () => undefined): string | null {
  const instalados = motores.filter((m) => m.instalado && m.cumplimiento !== 'requiere-aprobacion').map((m) => m.id)
  const cuenta = new Map<string, number>()
  for (const x of tareas) if (x.estado === 'lista' && instalados.includes(x.motor)) cuenta.set(x.motor, (cuenta.get(x.motor) ?? 0) + 1)
  const masListas = (ids: readonly string[]) => [...cuenta].filter(([id]) => ids.includes(id)).sort((a, b) => b[1] - a[1])[0]?.[0]
  // lo ya pagado va primero (8-nov), si le cabe el trabajo (12-nov): tu suscripción de Claude y, después, tus otros planes
  const planes = instalados.filter((id) => esPlanPagado(id, plan(id)) && suscripcionUsable(id, tareas, ahora, plan(id)))
    .sort((a, b) => Number(SUSCRIPCION.has(b)) - Number(SUSCRIPCION.has(a)) || (cuenta.get(b) ?? 0) - (cuenta.get(a) ?? 0))
  const pagado = planes.find((id) => sitio(plan(id), ahora) !== false)
  if (pagado) return pagado
  // sin plan con sitio, el que más acierta de los que no se sabe que estén sin sitio; si nadie tiene, tu plan de todos modos
  const libres = instalados.filter((id) => sitio(plan(id), ahora) !== false)
  return masListas(libres) ?? libres[0] ?? planes[0] ?? masListas(instalados) ?? instalados[0] ?? null
}

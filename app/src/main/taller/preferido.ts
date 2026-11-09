// El agente al que va un encargo cuando nadie elige (la conversación, Oficio, el lanzador, la agenda, los proyectos).
import { cuentaComoFallo, motorSinSalida, SIN_SALIDA_MS } from './fallos'
import { SUSCRIPCION } from './suscripcion'

/** Tu suscripción si se puede usar; si no, el que más tareas dejó listas DE LOS QUE SIGUEN INSTALADOS: uno que desinstalaste no puede trabajar, por buena que sea
 *  su historia (antes se elegía igual y el encargo fallaba con «no está instalado» aunque hubiera otro listo). Sin
 *  historia, el primero instalado; sin ninguno, null (y quien encarga dice que no hay motor). Nunca uno que pide
 *  aprobación (el adaptador de Claude, que usa tu suscripción por el Agent SDK): eso no se elige por ti. */
type TareaVista = { estado: string; motor: string; error?: string; inicio?: number; fin?: number }

/** La suscripción, si se puede usar ahora: no se quedó sin salida (cuota, sesión) en las últimas horas, como el relevo,
 *  y no falla más de lo que acierta. */
function suscripcionUsable(id: string, tareas: readonly TareaVista[], ahora: number): boolean {
  const suyas = tareas.filter((x) => x.motor === id)
  const ultima = suyas.reduce<TareaVista | undefined>((u, x) => (!u || (x.inicio ?? 0) > (u.inicio ?? 0) ? x : u), undefined)
  if (ultima?.estado === 'error' && ultima.error && motorSinSalida(ultima.error) && ahora - (ultima.fin ?? ultima.inicio ?? 0) < SIN_SALIDA_MS) return false
  const listas = suyas.filter((x) => x.estado === 'lista').length
  const fallos = suyas.filter((x) => x.estado === 'error' && (!x.error || cuentaComoFallo(x.error))).length
  return fallos <= listas
}

export function preferidoDe(tareas: readonly TareaVista[], motores: readonly { id: string; instalado: boolean; cumplimiento?: string }[], ahora = Date.now()): string | null {
  const instalados = motores.filter((m) => m.instalado && m.cumplimiento !== 'requiere-aprobacion').map((m) => m.id)
  // tu suscripción va primero (8-nov): ya está pagada
  const suscripcion = instalados.find((id) => SUSCRIPCION.has(id) && suscripcionUsable(id, tareas, ahora))
  if (suscripcion) return suscripcion
  const cuenta = new Map<string, number>()
  for (const x of tareas) if (x.estado === 'lista' && instalados.includes(x.motor)) cuenta.set(x.motor, (cuenta.get(x.motor) ?? 0) + 1)
  const mejor = [...cuenta].sort((a, b) => b[1] - a[1])[0]?.[0]
  return mejor ?? instalados[0] ?? null
}

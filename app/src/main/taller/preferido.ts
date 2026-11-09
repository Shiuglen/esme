// El agente al que va un encargo cuando nadie elige (la conversación, Oficio, el lanzador, la agenda, los proyectos).

/** El que más tareas dejó listas DE LOS QUE SIGUEN INSTALADOS: uno que desinstalaste no puede trabajar, por buena que sea
 *  su historia (antes se elegía igual y el encargo fallaba con «no está instalado» aunque hubiera otro listo). Sin
 *  historia, el primero instalado; sin ninguno, null (y quien encarga dice que no hay motor). Nunca uno que pide
 *  aprobación (el adaptador de Claude, que usa tu suscripción por el Agent SDK): eso no se elige por ti. */
export function preferidoDe(tareas: readonly { estado: string; motor: string }[], motores: readonly { id: string; instalado: boolean; cumplimiento?: string }[]): string | null {
  const instalados = motores.filter((m) => m.instalado && m.cumplimiento !== 'requiere-aprobacion').map((m) => m.id)
  const cuenta = new Map<string, number>()
  for (const x of tareas) if (x.estado === 'lista' && instalados.includes(x.motor)) cuenta.set(x.motor, (cuenta.get(x.motor) ?? 0) + 1)
  const mejor = [...cuenta].sort((a, b) => b[1] - a[1])[0]?.[0]
  return mejor ?? instalados[0] ?? null
}

// El puente entre un hilo y las tareas del Taller que lo llevan. El Taller ya sabe trabajar (copia aislada, relevo,
// consejo, herencia de la mente, permisos); un hilo no reinventa nada de eso: es una o varias tareas del Taller vistas
// con los ojos del proyecto. Aquí está cómo se traduce lo que le pasa a una tarea en eventos del registro del proyecto,
// y SOLO lo que cambió (lo que ya está en el registro no se repite):
//   - preparando o trabajando → trabajando; esperando → te espera (con el permiso que pide);
//   - lista: si sus cambios ya están en casa, o no tocó nada, el hilo está hecho; si tiene cambios sin traer, está para
//     revisar (Esme no da por hecho lo que no está entregado);
//   - error: si un relevo la continúa (otro motor siguió con lo hecho), el hilo sigue vivo en la tarea nueva; si no,
//     el hilo falló, con su motivo; parada → parado;
//   - lo que decidió el proyecto manda sobre la tarea: un hilo hecho no vuelve atrás, y uno que volvió a la cola espera
//     a su tarea nueva;
//   - el plan que cuenta el motor por ACP es la lista de pasos del hilo, y los ficheros y el uso, los de sus cambios.
// Puro: recibe la tarea, no la toca. Sin dependencias de Node.
import type { Tarea } from '../taller/taller'
import type { EstadoHilo, EventoProyecto, Hilo, Paso } from './modelo'

/** Lo que el puente necesita de una tarea (la tarea entera vale). */
export type TareaVista = Pick<Tarea, 'id' | 'estado' | 'error' | 'relevoA' | 'aplicada' | 'cambios' | 'uso' | 'permiso'>

/** El estado del hilo que corresponde a su tarea viva. */
export function estadoDeTarea(t: TareaVista): { estado: EstadoHilo; motivo?: string } {
  switch (t.estado) {
    case 'preparando': case 'trabajando': return { estado: 'trabajando' }
    case 'esperando': return { estado: 'te-espera', ...(t.permiso?.titulo ? { motivo: `pide permiso para ${minuscula(t.permiso.titulo)}` } : {}) }
    case 'lista':
      if (t.aplicada) return { estado: 'hecho' }
      if (!t.cambios || t.cambios.ficheros === 0) return { estado: 'hecho', motivo: 'no tocó ningún fichero' }
      return { estado: 'para-revisar' }
    case 'parada': return { estado: 'parado' }
    case 'error': return { estado: 'fallido', ...(t.error ? { motivo: t.error } : {}) }
  }
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** La lista de pasos del plan que cuenta el motor (ACP: completed, in_progress, pending). */
export function pasosDePlan(pasos: Array<{ texto: string; estado: string }>): Paso[] {
  return pasos.map((p) => ({ texto: p.texto, estado: p.estado === 'completed' ? 'hecho' : p.estado === 'in_progress' ? 'en-curso' : 'pendiente' }))
}

/** Los eventos que hay que apuntar en el registro del proyecto para que el hilo diga lo que dice su tarea. */
export function eventosDeTarea(h: Hilo, t: TareaVista): EventoProyecto[] {
  const evs: EventoProyecto[] = []
  if (!h.tareas.includes(t.id)) evs.push({ tipo: 'hilo-tarea', hilo: h.id, tarea: t.id })
  // la tarea que falló y tiene relevo ya no manda: manda la que la continúa (el director la sigue cuando aparezca)
  if (t.estado === 'error' && t.relevoA) {
    if (!h.tareas.includes(t.relevoA)) evs.push({ tipo: 'hilo-tarea', hilo: h.id, tarea: t.relevoA })
  } else {
    const viva = h.tareas.length === 0 || h.tareas.at(-1) === t.id || !h.tareas.includes(t.id)
    // lo que decidió el proyecto y la tarea no sabe: un hilo hecho no vuelve atrás (pudo traerse dentro de otro), y uno
    // que volvió a la cola espera una tarea nueva (la vieja ya no habla por él)
    const fijo = h.estado === 'hecho' || (h.estado === 'en-cola' && h.tareas.includes(t.id))
    const { estado, motivo } = estadoDeTarea(t)
    if (viva && !fijo && (estado !== h.estado || (motivo ?? undefined) !== h.motivo)) evs.push({ tipo: 'hilo-estado', hilo: h.id, estado, ...(motivo ? { motivo } : {}) })
  }
  const rutas = (t.cambios?.lista ?? []).map((f) => f.ruta).filter((r) => !h.ficheros.includes(r))
  if (rutas.length) evs.push({ tipo: 'ficheros', hilo: h.id, rutas })
  const u = t.uso, antes = h.usoTareas[t.id]
  const coste = u?.coste?.cantidad ?? 0
  if (u && (!antes || antes.entrada !== u.entrada || antes.salida !== u.salida || antes.coste !== coste) && (u.entrada || u.salida || coste)) {
    evs.push({ tipo: 'uso', hilo: h.id, tarea: t.id, entrada: u.entrada, salida: u.salida, ...(coste ? { coste } : {}) })
  }
  const a = t.aplicada
  if (a) {
    const r = a.commit ? { tipo: 'commit' as const, ref: a.commit, titulo: `${a.ficheros} ficheros en ${a.destino ?? 'tu carpeta'}` }
      : a.modo === 'rama' && a.destino ? { tipo: 'rama' as const, ref: a.destino }
      : a.modo === 'exportada' && a.destino ? { tipo: 'fichero' as const, ref: a.destino, titulo: 'los cambios, exportados' } : null
    if (r && !h.resultados.some((x) => x.tipo === r.tipo && x.ref === r.ref)) evs.push({ tipo: 'resultado', hilo: h.id, resultado: r })
  }
  return evs
}

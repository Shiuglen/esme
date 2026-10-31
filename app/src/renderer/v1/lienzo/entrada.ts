// La capa de entrada del Lienzo: traduce lo que hace la persona a intenciones del modelo (o a acciones de la vista:
// deshacer, rehacer, encuadrar). El teclado hoy; la voz y los gestos mañana, con la misma salida. Puro: sin lógica en
// los manejadores de eventos.
import type { Intencion } from './modelo'

export type Accion = Intencion | { tipo: 'deshacer' } | { tipo: 'rehacer' } | { tipo: 'encuadrar' }
export type Tecla = { tecla: string; ctrl: boolean; shift: boolean }
export type Seleccion = { piezas: string[]; conexion?: string }

const FLECHAS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export function accionDeTecla({ tecla, ctrl, shift }: Tecla, sel: Seleccion): Accion | null {
  const k = tecla.toLowerCase()
  if (ctrl && k === 'z') return { tipo: shift ? 'rehacer' : 'deshacer' }
  if (ctrl && k === 'y') return { tipo: 'rehacer' }
  if (ctrl && k === 'g') return sel.piezas.length ? { tipo: 'agrupar', ids: sel.piezas, titulo: 'Grupo' } : null
  if (shift && (tecla === '!' || tecla === '1')) return { tipo: 'encuadrar' }
  if (ctrl) return null
  if (tecla === 'Delete' || tecla === 'Backspace')
    return sel.piezas.length ? { tipo: 'borrar', ids: sel.piezas } : sel.conexion ? { tipo: 'desconectar', id: sel.conexion } : null
  if (tecla === 'Enter') return sel.piezas.length === 1 ? { tipo: 'abrir', id: sel.piezas[0] } : null
  const f = FLECHAS[tecla]
  if (f && sel.piezas.length) { const paso = shift ? 50 : 10; return { tipo: 'mover', ids: sel.piezas, dx: f[0] * paso, dy: f[1] * paso } }
  return null
}

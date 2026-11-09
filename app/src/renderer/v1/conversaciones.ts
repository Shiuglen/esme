// Esme abre conversando (P0-1, operador 9-nov; esquema https://example.invalid/doc). Lo que pides se
// contesta en la misma conversación, y el trabajo con archivos se lanza y se ve ahí. Una conversación es una tarea del
// Taller: sin carpeta no hay copia que hacer; con carpeta trabaja en una copia aislada que aplicas o deshaces. Cada
// mensaje siguiente sigue o corrige esa tarea, y por eso la memoria entra al empezar y lo aprendido sale al final, con
// el relevo si se acaba la cuota. Aquí, lo puro: qué es una conversación, cómo se listan, el saludo y el proveedor
// que se elige junto a la caja (proveedores y suscripciones, nunca programas: main/motores/proveedor-persona.ts).
import type { TareaTaller } from '../lib/bridge'
import { elegibles, etiqueta } from '../../main/motores/proveedor-persona'
import { porAplicar } from './asuntos'

/** Lo que empezaste tú. Las piezas internas de una arena, un parlamento o el consejo no son conversaciones. */
export const esConversacion = (t: Pick<TareaTaller, 'arena' | 'rol' | 'etiquetas'>): boolean =>
  !t.arena && !t.rol && !(t.etiquetas ?? []).includes('consejo')

export type EstadoConversacion = 'te-necesita' | 'trabajando' | null
export type FilaConversacion = { id: string; titulo: string; estado: EstadoConversacion; ts: number }
export type GrupoConversaciones = { titulo: 'Hoy' | 'Ayer' | 'Esta semana' | 'Antes'; conversaciones: FilaConversacion[] }

const DIA = 86_400_000

const ultimaVez = (t: TareaTaller): number => Math.max(t.inicio, t.fin ?? 0, t.aplicada?.cuando ?? 0)

function estadoDe(t: TareaTaller): EstadoConversacion {
  if (t.estado === 'esperando') return 'te-necesita'
  if (t.estado === 'error') return 'te-necesita'   // un fallo que otro proveedor ya siguió no sale: la fila es la del relevo
  if (porAplicar(t)) return 'te-necesita'   // sin carpeta, lo escrito ya está en la suya: no espera nada
  if (t.estado === 'trabajando' || t.estado === 'preparando') return 'trabajando'
  return null
}

/** Medianoche (hora local) del día de `ts`. */
const medianoche = (ts: number): number => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

function grupoDe(ts: number, ahora: number): GrupoConversaciones['titulo'] {
  const hoy = medianoche(ahora)
  if (ts >= hoy) return 'Hoy'
  if (ts >= medianoche(hoy - 1)) return 'Ayer'   // el día de calendario anterior, aunque fuera hace dos horas
  return ts >= hoy - 6 * DIA ? 'Esta semana' : 'Antes'
}

const ORDEN: GrupoConversaciones['titulo'][] = ['Hoy', 'Ayer', 'Esta semana', 'Antes']

/** Las conversaciones del lateral, por días y lo último primero. Un relevo es la misma conversación: se ve una vez, en
 *  la tarea que siguió. Se corta en las `max` más recientes (las demás están en Tareas). */
export function conversacionesDe(tareas: TareaTaller[], ahora = Date.now(), max = 40): GrupoConversaciones[] {
  const filas = tareas
    .filter((t) => esConversacion(t) && !t.relevoA)
    .map((t) => ({ id: t.id, titulo: t.titulo, estado: estadoDe(t), ts: ultimaVez(t) }))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, max)
  return ORDEN
    .map((titulo) => ({ titulo, conversaciones: filas.filter((f) => grupoDe(f.ts, ahora) === titulo) }))
    .filter((g) => g.conversaciones.length > 0)
}

/** «Buenos días» por la mañana, «Buenas tardes» después de comer y «Buenas noches» desde las nueve. */
export function saludo(d: Date): string {
  const h = d.getHours()
  if (h >= 6 && h < 14) return 'Buenos días'
  if (h >= 14 && h < 21) return 'Buenas tardes'
  return 'Buenas noches'
}

/** «Automático»: el Taller elige (tu suscripción primero; si se acaba la cuota, sigue otro proveedor con el relevo). */
export const AUTOMATICO = 'auto'
export type OpcionProveedor = { id: string; etiqueta: string; detalle?: string }

/** Lo que se puede elegir junto a la caja: «Automático» y cada proveedor que tienes, con el motor que Esme lanza por él. */
export function opcionesProveedor(motores: readonly { id: string; nombre?: string; instalado: boolean }[]): OpcionProveedor[] {
  return [
    { id: AUTOMATICO, etiqueta: 'Automático', detalle: 'Tu suscripción primero; si se acaba, sigue otro proveedor sin perder el trabajo.' },
    ...elegibles(motores).map((e) => ({ id: e.motor, etiqueta: etiqueta(e) })),
  ]
}

/** El motor que se le pide al Taller: ninguno con «Automático», para que decida él. */
export const motorDeEleccion = (id: string): string | undefined => (id === AUTOMATICO ? undefined : id)

/** El proveedor recordado vale si sigue entre los que tienes; si no, «Automático». */
export const proveedorGuardado = (guardado: string | null, opciones: readonly OpcionProveedor[]): string =>
  guardado && opciones.some((o) => o.id === guardado) ? guardado : AUTOMATICO

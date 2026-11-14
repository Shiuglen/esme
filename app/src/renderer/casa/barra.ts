// La barra de la casa (visión «Esme entera», 13-nov: https://example.invalid/doc). Cada fila es una
// tarea en su profundidad más corta, «la línea»; la barra las ordena por lo que piden de ti y no por fecha: primero lo que
// te necesita (un permiso o un fallo), luego lo que trabaja, luego lo que espera tu revisión, y lo demás por días. Cada
// fila sabe con qué IA trabaja (su proveedor, nunca el programa) y cómo acabó su prueba. Puro.
import type { TareaTaller } from '../lib/bridge'
import { proveedorDe } from '../../main/motores/proveedor-persona'
import { nombreIA } from '../lib/nombre-ia'
import { cortadaQueEspera, porAplicar } from '../v1/asuntos'
import { esConversacion } from '../v1/conversaciones'

export type EstadoFila = 'te-necesita' | 'trabajando' | 'para-revisar' | null
/** Cómo acabó la prueba del último turno: comprobado, falla o nada que decir. */
export type PruebaFila = 'comprobado' | 'falla' | null
export type FilaBarra = { id: string; titulo: string; estado: EstadoFila; prueba: PruebaFila; ts: number; ia: { id: string; nombre: string } }
export type IdGrupo = 'te-necesita' | 'trabajando' | 'para-revisar' | 'hoy' | 'ayer' | 'semana' | 'antes'
export type GrupoBarra = { id: IdGrupo; filas: FilaBarra[] }

const DIA = 86_400_000
export const ORDEN_GRUPOS: IdGrupo[] = ['te-necesita', 'trabajando', 'para-revisar', 'hoy', 'ayer', 'semana', 'antes']

const ultimaVez = (t: TareaTaller): number => Math.max(t.inicio, t.fin ?? 0, t.aplicada?.cuando ?? 0)

export function estadoFila(t: TareaTaller): EstadoFila {
  if (t.estado === 'esperando' || t.estado === 'error' || cortadaQueEspera(t)) return 'te-necesita'
  if (t.estado === 'trabajando' || t.estado === 'preparando') return 'trabajando'
  if (porAplicar(t)) return 'para-revisar'
  return null
}

export function pruebaFila(t: Pick<TareaTaller, 'recibo'>): PruebaFila {
  const e = t.recibo?.estado
  return e === 'verificado' ? 'comprobado' : e === 'falla' ? 'falla' : null
}

const medianoche = (ts: number): number => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }
function diaDe(ts: number, ahora: number): IdGrupo {
  const hoy = medianoche(ahora)
  if (ts >= hoy) return 'hoy'
  if (ts >= medianoche(hoy - 1)) return 'ayer'
  return ts >= hoy - 6 * DIA ? 'semana' : 'antes'
}

/** Las filas de la barra, agrupadas. Un relevo es la misma tarea: se ve una vez, en la que siguió. Lo que te necesita va
 *  de lo que más lleva esperando a lo último; lo demás, lo último primero. Se corta en `max` filas (el resto, en Tareas). */
export function gruposDeLaBarra(tareas: TareaTaller[], ahora = Date.now(), max = 60): GrupoBarra[] {
  const filas: FilaBarra[] = tareas
    .filter((t) => esConversacion(t) && !t.relevoA)
    .map((t) => {
      const p = proveedorDe(t.motor, t.modelo, t.motorNombre)
      return { id: t.id, titulo: t.titulo, estado: estadoFila(t), prueba: pruebaFila(t), ts: ultimaVez(t), ia: { id: p.id, nombre: nombreIA(t) } }
    })
    .sort((a, b) => b.ts - a.ts)
    .slice(0, max)
  const grupo = (f: FilaBarra): IdGrupo => f.estado ?? diaDe(f.ts, ahora)
  return ORDEN_GRUPOS
    .map((id) => {
      const del = filas.filter((f) => grupo(f) === id)
      return { id, filas: id === 'te-necesita' ? del.reverse() : del }
    })
    .filter((g) => g.filas.length > 0)
}

/** Cuántas te necesitan y cuántas trabajan: lo que se cuenta arriba sin abrir la barra. */
export function cuentaDeLaBarra(grupos: GrupoBarra[]): { teNecesita: number; trabajando: number; paraRevisar: number } {
  const n = (id: IdGrupo) => grupos.find((g) => g.id === id)?.filas.length ?? 0
  return { teNecesita: n('te-necesita'), trabajando: n('trabajando'), paraRevisar: n('para-revisar') }
}

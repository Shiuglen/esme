// «Hoy» en Oficio (spec 2026-10-31-esme-v1-colaboradores, §2): las tareas reales del Taller convertidas en asuntos y
// ordenadas por lo que piden de ti. Te necesita: un permiso que espera, un error que nadie ha seguido o un resultado
// sin aplicar a tu carpeta (lo que se escribió sin carpeta ya está en la suya, nueva). En marcha, terminado (en las
// últimas 24 h) y quieto (lo parado de la última semana). Puro.
import { denegadoPorTi } from '../../main/taller/fallos'
import type { TareaTaller } from '../lib/bridge'
import { esDelConsejo } from '../../main/taller/veredictos'

export type EstadoAsunto = 'te-necesita' | 'en-marcha' | 'terminado' | 'quieto'
export type Asunto = { id: string; titulo: string; estado: EstadoAsunto; quien: string; ts: number; motivo: string }

const DIA = 86_400_000
const GRUPO: EstadoAsunto[] = ['te-necesita', 'en-marcha', 'terminado', 'quieto']
const ficheros = (n: number) => `${n} ${n === 1 ? 'fichero' : 'ficheros'}`

const MAX_PRINCIPIO = 120

/** El principio de lo que contestó, en una línea que se lee: sin bloques de código ni la sintaxis de Markdown, y cortado
 *  en una palabra. Null si no dijo nada que leer. */
export function principioDe(texto: string | undefined): string | null {
  const lineas = (texto ?? '').replace(/```[\s\S]*?(?:```|$)/g, '\n').split('\n')
    .map((l) => l.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  if (!lineas.length) return null
  const una = lineas.reduce((a, l) => `${a}${/[.:;!?,…]$/.test(a) ? ' ' : ' · '}${l}`)
  if (una.length <= MAX_PRINCIPIO) return una
  const corte = una.slice(0, MAX_PRINCIPIO)
  const espacio = corte.lastIndexOf(' ')
  return `${(espacio > MAX_PRINCIPIO / 2 ? corte.slice(0, espacio) : corte).replace(/[\s·.,;:]+$/, '')}…`
}

/** Adónde se llevan sus cambios: a tu repositorio o a tu carpeta (main/taller/copias.ts, `adondeSeLleva`). Sin ninguno, la
 *  tarea nació en una carpeta nueva: lo que escribió ya está ahí, y se abre o se guarda como proyecto, no se aplica. */
export const llevable = (t: Pick<TareaTaller, 'copia'>): boolean => !!(t.copia?.repo ?? t.copia?.destino)

/** Un resultado que espera que lo lleves a tu carpeta. */
export const porAplicar = (t: Pick<TareaTaller, 'estado' | 'cambios' | 'aplicada' | 'copia'>): boolean =>
  t.estado === 'lista' && !!t.cambios?.ficheros && !t.aplicada && llevable(t)

/** Estaba en marcha cuando Esme se cerró, se cayó o el ordenador se apagó, y no siguió sola: te espera para retomarla o
 *  dejarla parada. Lo mismo que cuenta la campana (main/fondo/avisos.ts → teNecesitan). Lo que ya siguió otra IA y las
 *  revisiones internas no esperan a nadie. */
export const cortadaQueEspera = (t: Pick<TareaTaller, 'estado'> & Partial<Pick<TareaTaller, 'cortada' | 'relevoA' | 'arena'>>): boolean =>
  t.estado === 'parada' && !!t.cortada && !t.relevoA && !esDelConsejo(t.arena)

/** Dónde cae una tarea (o nada, si ya no es de hoy) y cuánto pesa dentro de su grupo (0 primero). */
function clasificar(t: TareaTaller, ahora: number): { estado: EstadoAsunto; peso: number; ts: number; motivo: string } | null {
  const fin = Math.max(t.fin ?? 0, t.aplicada?.cuando ?? 0) || t.inicio
  if (t.estado === 'esperando') return { estado: 'te-necesita', peso: 0, ts: t.inicio, motivo: t.permiso ? `Pide permiso: ${t.permiso.titulo}` : 'Espera tu respuesta' }
  if (t.estado === 'error') return t.relevoA ? null : { estado: 'te-necesita', peso: 1, ts: t.inicio, motivo: t.error && denegadoPorTi(t.error) ? t.error : `No pudo: ${t.error ?? 'sin motivo'}` }
  if (porAplicar(t) && t.cambios)
    return { estado: 'te-necesita', peso: 2, ts: fin, motivo: `${t.cambios.ficheros === 1 ? '1 fichero listo' : `${t.cambios.ficheros} ficheros listos`} para revisar (+${t.cambios.mas} −${t.cambios.menos})` }
  if (t.estado === 'trabajando' || t.estado === 'preparando') return { estado: 'en-marcha', peso: 0, ts: t.inicio, motivo: t.estado === 'preparando' ? 'Preparando su copia' : 'Trabajando' }
  if (t.estado === 'lista') return ahora - fin > DIA ? null : { estado: 'terminado', peso: 0, ts: fin, motivo: t.aplicada ? `Aplicado: ${ficheros(t.aplicada.ficheros)}` : principioDe(t.respuesta) ?? (t.cambios?.ficheros ? `${ficheros(t.cambios.ficheros)} en una carpeta nueva` : 'Terminó sin cambios') }
  if (cortadaQueEspera(t)) return { estado: 'te-necesita', peso: 1, ts: t.cortada!.cuando, motivo: 'Se cortó a medias' }
  if (t.estado === 'parada') return ahora - fin > 7 * DIA ? null : { estado: 'quieto', peso: 0, ts: fin, motivo: 'Parada' }
  return null
}

export function asuntosDe(tareas: TareaTaller[], ahora = Date.now()): Asunto[] {
  return tareas
    .flatMap((t) => { const c = clasificar(t, ahora); return c ? [{ t, ...c }] : [] })
    .sort((a, b) => GRUPO.indexOf(a.estado) - GRUPO.indexOf(b.estado) || a.peso - b.peso || b.ts - a.ts)
    .map(({ t, estado, ts, motivo }) => ({ id: t.id, titulo: t.titulo, estado, quien: t.motorNombre, ts, motivo }))
}

/** Lo que cuenta la muesca. */
export const cuentaDe = (a: Asunto[]) => ({ teNecesita: a.filter((x) => x.estado === 'te-necesita').length, enMarcha: a.filter((x) => x.estado === 'en-marcha').length })

/** Hace cuánto, en palabras: «ahora mismo», «hace 5 min», «hace 2 h», «ayer», «hace 4 días». */
export function haceCuanto(ts: number, ahora = Date.now()): string {
  const m = Math.floor((ahora - ts) / 60_000)
  if (m < 1) return 'ahora mismo'
  if (m < 60) return `hace ${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.floor(h / 24)
  return d === 1 ? 'ayer' : `hace ${d} días`
}

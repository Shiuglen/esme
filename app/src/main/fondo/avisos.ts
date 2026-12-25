// Los avisos de Esme fuera de su ventana: lo que te necesita (un permiso, un fallo, algo cortado que no siguió solo) y, si
// quieres, lo que termina. Se deciden comparando cada instantánea de una tarea con la anterior, como en la ventana
// (renderer/taller/avisos.ts), pero aquí viven aunque la ventana esté cerrada. Puro: mostrarlos es de servicio.ts.
import type { Tarea } from '../taller/taller'
import { esDelConsejo } from '../taller/veredictos'
import type { PreferenciasFondo } from './preferencias'

export type TareaAviso = Pick<Tarea, 'id' | 'titulo' | 'estado' | 'motorNombre' | 'permiso' | 'error' | 'recibo' | 'cambios' | 'arena' | 'relevoA' | 'cortada' | 'inicio'> & { fin?: number }
export type TipoAviso = 'permiso' | 'error' | 'lista' | 'retomadas' | 'cortadas' | 'programada' | 'programada-fallo' | 'noche'
/** `urgente`: te necesita (sale aunque solo quieras lo urgente). `tarea`: la que se abre al pulsarlo. */
export type AvisoFondo = { tipo: TipoAviso; titulo: string; cuerpo?: string; tarea?: string; urgente: boolean }

const MAX_CUERPO = 180
const corto = (s: string) => { const x = s.replace(/\s+/g, ' ').trim(); return x.length <= MAX_CUERPO ? x : `${x.slice(0, MAX_CUERPO - 1)}…` }
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Lo que no se avisa: las revisiones que Esme pide a otras IAs y lo que ya siguió con otra. */
const callada = (t: TareaAviso) => esDelConsejo(t.arena) || !!t.relevoA

export function avisosDeCambio(antes: TareaAviso | undefined, ahora: TareaAviso): AvisoFondo[] {
  if (!antes || callada(ahora)) return []
  if (antes.estado === ahora.estado && (antes.permiso?.titulo ?? null) === (ahora.permiso?.titulo ?? null)) return []
  const quien = ahora.motorNombre, que = `«${ahora.titulo}»`
  if (ahora.estado === 'esperando' && ahora.permiso)
    return [{ tipo: 'permiso', tarea: ahora.id, urgente: true, titulo: `${quien} te necesita en ${que}`, cuerpo: corto(`Pide permiso: ${ahora.permiso.titulo}`) }]
  if (ahora.estado === 'error' && antes.estado !== 'error')
    return [{ tipo: 'error', tarea: ahora.id, urgente: true, titulo: `${quien} no pudo con ${que}`, ...(ahora.error ? { cuerpo: corto(ahora.error) } : {}) }]
  if (ahora.estado === 'lista' && antes.estado !== 'lista') {
    const r = ahora.recibo, c = ahora.cambios
    const cuerpo = r?.estado === 'verificado' ? `Comprobado: ${r.frase}` : r?.estado === 'falla' ? `La comprobación falla: ${r.frase}`
      : c ? (c.ficheros ? `${plural(c.ficheros, 'fichero', 'ficheros')} cambiados: míralo antes de aplicarlo.` : 'Sin cambios en ficheros.') : undefined
    return [{ tipo: 'lista', tarea: ahora.id, urgente: r?.estado === 'falla', titulo: `${quien} terminó ${que}`, ...(cuerpo ? { cuerpo: corto(cuerpo) } : {}) }]
  }
  return []
}

/** Al volver: lo que siguió solo y lo que se cortó y te espera (fondo/retomar.ts). */
export function avisosAlVolver(d: { retomar: { id: string; titulo: string }[]; dejar: { id: string; titulo: string; motivo: string }[] }): AvisoFondo[] {
  const out: AvisoFondo[] = []
  if (d.retomar.length) out.push({ tipo: 'retomadas', urgente: false, ...(d.retomar.length === 1 ? { tarea: d.retomar[0].id } : {}),
    titulo: d.retomar.length === 1 ? `Sigo con «${d.retomar[0].titulo}», que se cortó a medias` : `Sigo con ${d.retomar.length} tareas que se cortaron a medias`,
    cuerpo: corto(d.retomar.map((x) => `«${x.titulo}»`).join(', ')) })
  if (d.dejar.length) out.push({ tipo: 'cortadas', urgente: true, tarea: d.dejar[0].id,
    titulo: d.dejar.length === 1 ? `«${d.dejar[0].titulo}» se cortó y te espera` : `${d.dejar.length} tareas se cortaron y te esperan`,
    cuerpo: corto(d.dejar[0].motivo) })
  return out
}

export function pasaElFiltro(a: AvisoFondo, avisos: PreferenciasFondo['avisos']): boolean {
  return avisos === 'todo' || (avisos === 'te-necesita' && a.urgente)
}

export type TeNecesita = { id: string; titulo: string; frase: string }
/** Lo que te necesita ahora, lo más nuevo primero: un permiso, un fallo, o algo cortado que no siguió solo. */
export function teNecesitan(tareas: readonly TareaAviso[]): TeNecesita[] {
  return tareas
    .filter((t) => !callada(t) && (t.estado === 'esperando' || t.estado === 'error' || (t.estado === 'parada' && !!t.cortada)))
    .sort((a, b) => (b.fin ?? b.inicio) - (a.fin ?? a.inicio))
    .map((t) => ({ id: t.id, titulo: t.titulo,
      frase: t.estado === 'esperando' ? `${t.motorNombre} pide permiso` : t.estado === 'error' ? `${t.motorNombre} no pudo` : 'Se cortó a medias' }))
}

const hora = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
/** La línea del icono junto al reloj: lo que te necesita primero, luego lo que trabaja y lo programado. */
export function resumenFondo(o: { trabajando: number; teNecesitan: number; programados: number; proxima: number | null }): string {
  const partes = ['Esme']
  if (o.teNecesitan) partes.push(`${o.teNecesitan} te ${o.teNecesitan === 1 ? 'necesita' : 'necesitan'}`)
  if (o.trabajando) partes.push(plural(o.trabajando, 'tarea trabajando', 'tareas trabajando'))
  if (o.programados) partes.push(`${plural(o.programados, 'programada', 'programadas')}${o.proxima ? ` (la próxima a las ${hora(o.proxima)})` : ''}`)
  return partes.join(' · ')
}

// Qué interfaz se ve (Oficio, la de la v1, o la clásica) y qué plantilla monta el oficio. Se guarda en este equipo y se
// avisa con un evento, para que cambiar desde cualquier sitio (la muesca, Ajustes) se vea al momento.
import { PLANTILLAS_CASA } from './plantillas-casa'

export type Interfaz = 'oficio' | 'clasica'
export const EVENTO_INTERFAZ = 'esme:interfaz'
const leer = (k: string): unknown => { try { const v = localStorage.getItem(k); return v === null ? null : JSON.parse(v) } catch { return null } }
const guardar = (k: string, v: string) => {
  try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento: vale para esta sesión */ }
  try { dispatchEvent(new Event(EVENTO_INTERFAZ)) } catch { /* fuera de una ventana */ }
}

export const leerInterfaz = (): Interfaz => (leer('esme:interfaz') === 'clasica' ? 'clasica' : 'oficio')
export const guardarInterfaz = (v: Interfaz) => guardar('esme:interfaz', v)
export const leerPlantilla = (): string => { const v = leer('esme:plantilla'); return PLANTILLAS_CASA.some((p) => p.id === v) ? (v as string) : 'esme.casa.esme' }
export const guardarPlantilla = (id: string) => guardar('esme:plantilla', id)

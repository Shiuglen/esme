// Qué interfaz se ve (Oficio, la de la v1, o la clásica) y qué plantilla monta el oficio. Se guarda en este equipo y se
// avisa con un evento, para que cambiar desde cualquier sitio (la muesca, Ajustes) se vea al momento.
import type { CapaCaracter } from './caracter-oficio'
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

/** La bienvenida de la v1 sale una vez, a quien empieza: sin haberla visto y sin ninguna tarea todavía. */
export const debeVerBienvenida = (vista: boolean, tareas: number) => !vista && tareas === 0
export const leerBienvenida = (): boolean => leer('esme:bienvenida-v1') === 'vista'
export const guardarBienvenida = () => guardar('esme:bienvenida-v1', 'vista')

/** La capa del usuario sobre una plantilla (spec v1 §3b): lo que cambió, quitó o añadió del carácter de la plantilla. */
export const leerCapa = (plantilla: string): CapaCaracter => { const v = leer(`esme:capa:${plantilla}`); return v && typeof v === 'object' ? (v as CapaCaracter) : {} }
export const guardarCapa = (plantilla: string, capa: CapaCaracter) => guardar(`esme:capa:${plantilla}`, capa as unknown as string)

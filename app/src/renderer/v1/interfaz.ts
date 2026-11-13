// Qué interfaz se ve (Oficio, la de la v1, o la clásica) y qué plantilla monta el oficio. Se guarda en este equipo y se
// avisa con un evento, para que cambiar desde cualquier sitio (la muesca, Ajustes) se vea al momento.
import type { CapaPlantilla } from './taller-plantilla'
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
/** El id guardado tal cual (sin forzarlo a una de casa): para resolverlo contra casa + el almacén local. */
export const leerPlantillaCruda = (): string => { const v = leer('esme:plantilla'); return typeof v === 'string' && v ? v : 'esme.casa.esme' }
export const guardarPlantilla = (id: string) => guardar('esme:plantilla', id)
// Al elegir una plantilla LOCAL (no de casa), se guarda una copia síncrona: el almacén carga asíncrono, y sin esta copia
// el primer fotograma caería a la de casa. Una de casa no la necesita (ya es síncrona), así que su snap se borra.
export const guardarActiva = <T extends { id: string }>(p: T) => {
  guardarPlantilla(p.id)
  try {
    if (PLANTILLAS_CASA.some((c) => c.id === p.id)) localStorage.removeItem('esme:plantilla-snap')
    else localStorage.setItem('esme:plantilla-snap', JSON.stringify(p))
  } catch { /* sin almacenamiento */ }
}
export const leerSnap = (): unknown => { try { const v = localStorage.getItem('esme:plantilla-snap'); return v ? JSON.parse(v) : null } catch { return null } }

// Probar una plantilla en memoria: vale para esta sesión y NO se guarda. Al volver, todo queda como estaba.
// El id vive en una variable del módulo (no en localStorage), así que recargar la ventana lo olvida: nada escrito.
let ensayo: string | null = null
export const ensayarPlantilla = (id: string | null) => { ensayo = id; try { dispatchEvent(new Event(EVENTO_INTERFAZ)) } catch { /* fuera de una ventana */ } }
export const plantillaEnsayo = (): string | null => ensayo

/** La bienvenida de la v1 sale una vez, a quien empieza: sin haberla visto y sin ninguna tarea todavía. */
export const debeVerBienvenida = (vista: boolean, tareas: number) => !vista && tareas === 0
export const leerBienvenida = (): boolean => leer('esme:bienvenida-v1') === 'vista'
export const guardarBienvenida = () => guardar('esme:bienvenida-v1', 'vista')
// Si la persona ya contestó a la pregunta del registro de la prueba (sí o «ahora no»): no se le vuelve a preguntar.
export const leerRegistroRespondido = (): boolean => leer('esme:registro-prueba') === 'respondido'
export const guardarRegistroRespondido = () => guardar('esme:registro-prueba', 'respondido')

/** La capa del usuario sobre una plantilla (spec v1 §3b): lo que cambió, quitó o añadió del carácter de la plantilla. */
export const leerCapa = (plantilla: string): CapaPlantilla => { const v = leer(`esme:capa:${plantilla}`); return v && typeof v === 'object' && !Array.isArray(v) ? (v as CapaPlantilla) : {} }
export const guardarCapa = (plantilla: string, capa: CapaPlantilla) => guardar(`esme:capa:${plantilla}`, capa as unknown as string)

/** Pedir abrir una vista de Oficio desde fuera (Ajustes › Apariencia). OficioApp la toma y la limpia. */
export const pedirIr = (seccion: string) => { try { localStorage.setItem('esme:ir', seccion) } catch { /* sin almacén */ } try { dispatchEvent(new Event(EVENTO_INTERFAZ)) } catch { /* fuera de una ventana */ } }
export const tomarIr = (): string | null => { try { const v = localStorage.getItem('esme:ir'); if (v) localStorage.removeItem('esme:ir'); return v } catch { return null } }

// «Funciones de laboratorio» (9-nov): lo que aún no sirve a quien llega se aparca detrás de este interruptor, apagado
// por defecto. Nada se borra: quien lo enciende en Ajustes › Sistema lo vuelve a ver todo. Qué se aparca: funciones-lab.ts.
// la primera vez que se abre Esme queda la fecha: el humor de la muesca espera una semana (v1/gestos-esme.ts, 9-nov)
export const primerUso = (ahora = Date.now()): number => {
  const v = leer('esme:primer-uso')
  if (typeof v === 'number' && v > 0 && v <= ahora) return v
  try { localStorage.setItem('esme:primer-uso', JSON.stringify(ahora)) } catch { /* sin almacén: cada sesión empieza de cero */ }
  return ahora
}

export const leerLaboratorio = (): boolean => leer('esme:laboratorio') === 'si'
export const guardarLaboratorio = (encendido: boolean) => guardar('esme:laboratorio', encendido ? 'si' : 'no')

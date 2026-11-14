// El control de la organización para quien lanza o llama a una IA (ipc-taller, el enchufe, la puerta de fuera) sin
// saber nada de ficheros ni de firmas: el proceso principal fija el servicio al arrancar (empresa/ipc.ts) y los demás
// solo preguntan. Sin servicio, o sin política, todo permitido: Esme sola no cambia. Solo tipos de fuera: lo puede
// importar cualquiera sin arrastrar nada.
import type { HechoTaller } from '../registro-prueba'
import type { AntesDeCrear } from '../taller/taller'
import type { Lanzamiento } from './control'
import type { Decision } from './politica'
import type { HechoFuera } from '../mensajeria/rastro'

export type Salida = { proveedor: string; nombre?: string; modelo?: string; local: boolean }
export type Control = {
  antesDeLanzar(l: Lanzamiento, o?: { silencio?: boolean; sinGasto?: boolean }): Decision
  salida(s: Salida, o?: { silencio?: boolean }): string | null
  permiso(clase: string | undefined, tarea: string): 'negar' | 'preguntar' | null
  /** Tras cada turno con su coste: true si la tarea pasó su tope y hay que pararla. */
  trasGastar(tarea: string, usd: number): boolean
  /** Lo que el Taller cuenta al registro de la prueba (lanzar, aplicar, deshacer, el paso a otra IA), al de auditoría. */
  alHecho(h: HechoTaller): void
  /** Lo hecho desde un chat vinculado (mensajeria/rastro.ts): quién, desde qué chat (huellas), qué y en qué tarea. */
  alFuera?(h: HechoFuera): void
}

let actual: Control | null = null
export const fijarControl = (c: Control | null) => { actual = c }

const SI: Decision = { permitido: true, avisos: [] }

/** El «no» de la organización a una tarea: quien lo recibe sabe que es una regla y no un fallo. */
export class VetoDeOrganizacion extends Error {
  constructor(frase: string, readonly regla: string) { super(frase); this.name = 'VetoDeOrganizacion' }
}

/** Antes de crear una tarea. Lo llama el Taller al crear (taller.ts → antesDeCrear), así que vale para todo lo que
 *  lanza: la conversación, la caja de Inicio, lo programado, la puerta de fuera, el paso a otra IA y los proyectos. */
export const comprobarAntesDeLanzar = (l: Lanzamiento, o?: { silencio?: boolean; sinGasto?: boolean }): Decision => actual?.antesDeLanzar(l, o) ?? SI

/** Lo mismo, lanzando el veto como error (para quien crea la tarea de forma síncrona). */
export function exigirAntesDeLanzar(l: Lanzamiento): void {
  const d = comprobarAntesDeLanzar(l)
  if (!d.permitido) throw new VetoDeOrganizacion(d.frase, d.regla)
}

/** Lo que el Taller sabe al crear, como lo pregunta la política. «default» es «el que tenga el proveedor»: sin modelo. */
export const lanzamientoDe = (p: Parameters<AntesDeCrear>[0]): Lanzamiento => {
  const modelo = p.config?.model && p.config.model !== 'default' ? p.config.model : null
  const coste = p.plan?.coste?.p50
  return { motor: p.motor.id, motorNombre: p.motor.nombre, modelo, esfuerzo: p.config?.esfuerzo ?? null, carpeta: p.carpeta,
    ...(typeof coste === 'number' ? { costeEstimado: coste } : {}), ...(p.origen ? { origen: p.origen } : {}), ...(p.relevoDe ? { relevoDe: p.relevoDe } : {}) }
}
/** El gancho del Taller al crear (taller.ts → empresa.antesDeCrear). */
export const antesDeCrearTarea: AntesDeCrear = (p) => exigirAntesDeLanzar(lanzamientoDe(p))

/** ¿Se puede usar este programa (su proveedor)? Sin mirar gasto ni carpeta y sin anotar: para elegir candidatos. */
export const motorPermitido = (motor: string, nombre?: string): boolean =>
  comprobarAntesDeLanzar({ motor, ...(nombre ? { motorNombre: nombre } : {}), carpeta: null }, { silencio: true, sinGasto: true }).permitido
/** La frase si no se deja usar este programa. */
export const vetoDeMotor = (motor: string): string | null => {
  const d = comprobarAntesDeLanzar({ motor, carpeta: null }, { silencio: true, sinGasto: true })
  return d.permitido ? null : d.frase
}

/** Antes de que un modelo reciba tu trabajo (enchufe/servicio.ts → hacerModelo y resolver). */
export const salidaVetada = (s: Salida, o?: { silencio?: boolean }): string | null => actual?.salida(s, o) ?? null

/** Antes de un permiso en una tarea (taller.ts → alPedirPermiso). */
export const permisoDeEmpresa = (clase: string | undefined, tarea: string): 'negar' | 'preguntar' | null => actual?.permiso(clase, tarea) ?? null

export const trasGastar = (tarea: string, usd: number): boolean => actual?.trasGastar(tarea, usd) ?? false
export const hechoDeTaller = (h: HechoTaller): void => { try { actual?.alHecho(h) } catch { /* el registro no manda */ } }
export const hechoDeFuera = (h: HechoFuera): void => { try { actual?.alFuera?.(h) } catch { /* el registro no manda */ } }

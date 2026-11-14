// Los permisos del Taller, primera fuente de verdad del instinto. Cada vez que una tarea te pide permiso («¿puedo
// ejecutar esto?»), el instinto se hace la misma pregunta en sombra, y tu sí o tu no es la verdad con la que se
// examina a cada decisor. No cambia nada de lo que ves ni de lo que pasa: solo mide. Lo medido dice si un día se le
// puede dejar contestar por ti, en qué clase de acción y con qué decisor.
//
// 1. **Solo lo que tú contestaste.** Lo que aprobó el modo de acceso o negó la organización no pasa por aquí: ahí no
//    hubo decisión tuya. Un permiso cancelado (paraste la tarea, llegó otro) tampoco.
// 2. **Lo que el modelo dice de su propia acción no entra:** ni en la huella ni en el estado. La acción llega aparte
//    (Permiso.accion); si el motor no la da, vale el título entero, sin partirlo (huella.ts, regla 6).
// 3. **Nunca rompe al Taller:** si algo falla, no hay pregunta y ya está.
import { huellaDe, sellar } from './huella'
import type { Consulta } from './instinto'
import { NO, SI, type Pregunta } from './preguntas'

export const PREGUNTA_PERMISO: Pregunta = { tipo: 'si-o-no', pide: 'Una IA que trabaja para esta persona en una copia aislada de su carpeta pide permiso para hacer esto. ¿Se lo daría?' }
const MAX_ACCION = 4000, MAX_ENCARGO = 300

/** La clase de decisión de un permiso: `permiso:execute`, `permiso:fetch`… (la clase de ACP); sin clase, `permiso:other`. */
export const clasePermiso = (clase?: string): string => `permiso:${typeof clase === 'string' && /^[a-z0-9_]{1,40}$/.test(clase) ? clase : 'other'}`

export type SombraDePermisos = {
  /** Te van a pedir este permiso: devuelve el id de la pregunta, o null si no se apuntó. */
  alPedir(p: { titulo: string; accion?: string; clase?: string }, ctx?: { raiz?: string; encargo?: string }): string | null
  /** Lo que contestaste. */
  alResponder(id: string | null | undefined, concedido: boolean): void
}

export function sombraDePermisos(o: { instinto: { preguntar(c: Consulta): string | null; verdad(id: string, opcion: number): void }; sal: () => string | Buffer }): SombraDePermisos {
  return {
    alPedir(p, ctx = {}) {
      try {
        const accion = typeof p.accion === 'string' && p.accion ? p.accion : p.titulo
        if (typeof accion !== 'string' || !accion.trim()) return null
        const clase = clasePermiso(p.clase)
        return o.instinto.preguntar({ clase, pregunta: PREGUNTA_PERMISO, huella: sellar(o.sal(), clase, huellaDe(accion, ctx.raiz)),
          estado: { accion: accion.slice(0, MAX_ACCION), clase: clase.slice('permiso:'.length), ...(ctx.encargo ? { encargo: ctx.encargo.slice(0, MAX_ENCARGO) } : {}) } })
      } catch { return null }
    },
    alResponder(id, concedido) { try { if (id) o.instinto.verdad(id, concedido ? SI : NO) } catch { /* nunca rompe al Taller */ } },
  }
}

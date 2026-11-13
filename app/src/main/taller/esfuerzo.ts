// Los niveles de esfuerzo (operador, 13-nov: «ponle niveles de esfuerzo»): cuánto pones en un encargo, dicho en palabras de
// persona y no de modelos. Lo que mueve cada nivel (razonamiento, modelo, intentos, memoria) está en esfuerzo/niveles.ts,
// y esfuerzo/preparar.ts lo convierte en la configuración de la tarea. Puro: la ventana lo importa.
import { FRASE_NIVEL, NIVELES, NOMBRE_NIVEL, nivelValido, PERFILES, type NivelEsfuerzo } from '../esfuerzo/niveles'

export type Esfuerzo = NivelEsfuerzo
export const ESFUERZOS: readonly { id: Esfuerzo; nombre: string; pista: string }[] = NIVELES.map((id) => ({ id, nombre: NOMBRE_NIVEL[id], pista: FRASE_NIVEL[id] }))
export const esEsfuerzo = (x: unknown): x is Esfuerzo => nivelValido(x)
/** Cuántas IAs compiten en «Máximo». */
export const FUTUROS_MAXIMO = PERFILES.maximo.futuros

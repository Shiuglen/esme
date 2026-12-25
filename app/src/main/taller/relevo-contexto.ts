// El relevo por contexto: seguir la tarea en una conversación nueva, con una nota, en vez de releer la vieja entera.
//
// Lo caro de una tarea larga no es que el modelo piense: es arrastrar la conversación. Cada llamada la relee entera
// (en las mediciones locales, el 68,5 % del peso: docs/resultados/2026-11-12-gasto-sesiones.md), y al volver a una tarea cuya
// caché ya caducó, la primera llamada la paga otra vez a precio de escribirla: allí, el 11,5 % del peso se fue en esa
// única llamada de «retomar» (docs/resultados/2026-11-12-relevo-contexto.md).
//
// Aquí se decide, entre un turno y el siguiente, si conviene soltar la conversación. Nunca a mitad de un turno ni en
// una corrección en caliente: ahí el motor tiene trabajo a medias que ninguna nota recoge. La nota no cuesta una
// llamada: la compone Esme con lo que ya guarda de la tarea (reanudar.ts), y lo cambiado sigue en la copia.
//
// La regla tiene dos guardas, y las dos han de cumplirse:
// - **Que haya de dónde soltar** (la calidad): con la caché viva, solo una conversación GRANDE; con la caché caducada,
//   una de al menos FRIA_VECES lo que carga una recién abierta. Por debajo, lo que se pierde vale más que lo que se ahorra.
// - **Que salga a cuenta** (el coste): lo que costaría el turno siguiente siguiendo, contra lo que costaría relevando
//   (abrir de nuevo la mochila y la nota, y volver a leer parte de lo soltado). Con una mochila pesada relevar una
//   conversación mediana no ahorra nada, y entonces no se releva.
//
// Sin dato no se decide: si el motor no dice cuánto relee, quien llama no pregunta.
//
// Las cifras salen del genoma (genoma/genoma.ts): el Taller pasa la variante activa y, sin ella, manda la base. Los
// pesos, la nota, la base y la caché son medidas, no decisiones: están en el genoma pero ninguna variante los mueve.
import { GENOMA_BASE, type Genoma } from '../genoma/genoma'

/** Lo que pesa cada ficha, en fichas de entrada nuevas (los multiplicadores de uso/registro.ts y scripts/gasto_sesiones.py). */
export type Pesos = { escrita: number; escrita1h: number; releida: number }
export const PESOS: Pesos = GENOMA_BASE.relevoContexto.pesos

const k = GENOMA_BASE.relevoContexto
export const NOTA = k.nota               // lo que pesa la nota de relevo, en fichas (el tope de reanudar.ts son 9.000 letras)
export const BASE = k.base               // lo que carga una conversación recién abierta si el motor no lo dice (la mochila justa)
export const LLAMADAS = k.llamadas       // las llamadas que se le suponen al turno siguiente si la tarea aún no tiene media
export const REHACER = k.rehacer         // la parte de lo soltado que la conversación nueva tendrá que volver a leer
export const MARGEN = k.margen           // lo mínimo que hay que ahorrar del turno siguiente para que merezca soltar contexto
export const GRANDE = k.grande           // con la caché viva, solo se releva una conversación de este tamaño
export const FRIA_VECES = k.friaVeces    // con la caché caducada, una de al menos tantas veces lo que carga una nueva
export const CACHE_MIN = k.cacheMin      // lo que vive la caché si el motor no escribe en la de una hora

export type Situacion = {
  contexto: number            // lo que leyó la última llamada de la tarea: la conversación entera
  pausaMin: number            // minutos desde esa llamada
  base?: number               // lo que cargó la primera llamada de la tarea, antes de trabajar
  llamadasPorTurno?: number   // la media de la tarea
  cacheMin?: number           // cuánto vive la caché del motor: 60 si escribe en la de una hora
  fria?: boolean              // la caché ya no sirve, haya pausa o no: el turno lo hace otro modelo (la caché es de cada uno)
  pesos?: Pesos
}
export type Motivo = 'fria' | 'grande'
/** `seguir` y `relevando`: el peso estimado del turno siguiente por cada camino, en fichas de entrada nuevas. */
export type Decision = { relevar: boolean; por: Motivo | null; seguir: number; relevando: number }

const entre = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const positivo = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

export function decidirRelevo(s: Situacion, g: Genoma = GENOMA_BASE): Decision {
  const c = g.relevoContexto
  const p = s.pesos ?? c.pesos
  const contexto = positivo(s.contexto)
  const cacheMin = positivo(s.cacheMin) || c.cacheMin
  const suelo = (positivo(s.base) || c.base) + c.nota
  const n = entre(Math.round(positivo(s.llamadasPorTurno) || c.llamadas), 2, 40)
  const escrita = cacheMin >= 60 ? p.escrita1h : p.escrita
  const fria = s.fria ?? positivo(s.pausaMin) > cacheMin
  // Seguir: la primera llamada relee la conversación (o la vuelve a escribir, si la caché caducó) y las demás la releen.
  const seguir = (fria ? escrita : p.releida) * contexto + p.releida * contexto * (n - 1)
  // Relevar: se escribe el suelo, las demás lo releen, y parte de lo soltado vuelve a entrar a lo largo del turno.
  const soltado = Math.max(0, contexto - suelo)
  const relevando = escrita * suelo + p.releida * suelo * (n - 1) + c.rehacer * soltado * (escrita + p.releida * (n - 1) / 2)
  const cabe = fria ? contexto >= c.friaVeces * suelo : contexto >= c.grande
  const relevar = cabe && seguir - relevando >= c.margen * seguir
  return { relevar, por: relevar ? (fria ? 'fria' : 'grande') : null, seguir: Math.round(seguir), relevando: Math.round(relevando) }
}

const miles = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const pausa = (min: number) => (min >= 120 ? `${Math.round(min / 60)} h` : min >= 60 ? '1 h' : `${Math.max(1, Math.round(min))} min`)

/** Lo que lee la persona en la tarea cuando Esme releva: qué pasó y por qué, con la cifra. */
export function avisoDeRelevo(por: Motivo, contexto: number, pausaMin: number): string {
  const cola = 'Lo que cambió sigue en la copia.'
  return por === 'fria'
    ? `Conversación nueva con una nota: llevabas ${pausa(pausaMin)} sin tocar esta tarea y retomar la anterior era volver a pagar sus ${miles(contexto)} fichas enteras. ${cola}`
    : `Conversación nueva con una nota: la anterior ya pesaba ${miles(contexto)} fichas y cada llamada las releía enteras. ${cola}`
}

/** La opción que la persona ve en la tarea, junto al modelo y la mochila. */
export const OPCION_RELEVO = { id: 'relevo', nombre: 'Conversación', valores: [
  { id: 'auto', nombre: 'Nueva cuando pese', descripcion: 'Si la conversación pesa mucho o la retomas tarde, sigue en una nueva con una nota' },
  { id: 'nunca', nombre: 'Siempre la misma', descripcion: 'Sigue siempre en la misma conversación, pese lo que pese' }] }

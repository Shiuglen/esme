// Las preguntas tipadas del instinto. Un modelo de decisión («System One») no escribe: recibe un estado y preguntas
// con respuestas cerradas, y devuelve la probabilidad de cada una en una sola pasada. El formato de cable es el de
// TypeSafe Jev (`POST /v1/systemone`), que ya sirven Ollama desde la 0.35 (28-sep-2026) y ollaya con 29 modelos
// abiertos (github.com/ollaya-dev/ollaya, docs/api.md §5). Aquí vive la forma de Esme de esas preguntas, el paso al
// cable y la vuelta. De la respuesta no se fía nadie: lo que no cuadra con lo preguntado es «no contestó».
//
// Las tres preguntas se reducen a lo mismo: un REPARTO, una probabilidad por opción, en el orden de `opcionesDe`.
// Así el examen (examen.ts) trata igual a un «sí o no», a un «elige» y a un «qué nivel»: opción dicha, con cuánta
// seguridad, y si luego resultó ser la buena.

export type Opcion = { id: string; que?: string }
export type Pregunta =
  | { tipo: 'si-o-no'; pide: string }                                    // noul: ¿es verdad esto?
  | { tipo: 'elegir'; pide: string; opciones: readonly Opcion[] }        // choice: una de estas
  | { tipo: 'nivel'; pide: string; niveles: readonly string[] }          // score: en qué escalón de una escala ordenada
/** Una probabilidad por opción, en el orden de `opcionesDe`, que suma 1. */
export type Reparto = number[]

export const NO = 0, SI = 1
export const MAX_OPCIONES = 255, MAX_NIVELES = 10   // los topes del formato

/** Las opciones de una pregunta, en el orden que manda: en un «sí o no», primero «no» y luego «sí». */
export function opcionesDe(p: Pregunta): string[] {
  if (p.tipo === 'si-o-no') return ['no', 'si']
  if (p.tipo === 'elegir') return p.opciones.map((o) => o.id)
  return p.niveles.map((_, i) => String(i))
}

/** ¿Está bien hecha? Una pregunta mal hecha no se manda: dos opciones como poco, sin repetir, dentro de los topes. */
export function preguntaValida(p: Pregunta): boolean {
  if (typeof p.pide !== 'string' || !p.pide.trim()) return false
  if (p.tipo === 'si-o-no') return true
  const ops = opcionesDe(p)
  if (p.tipo === 'elegir') return ops.length >= 2 && ops.length <= MAX_OPCIONES && new Set(ops).size === ops.length && ops.every((o) => typeof o === 'string' && o.length > 0)
  return ops.length >= 2 && ops.length <= MAX_NIVELES && p.niveles.every((n) => typeof n === 'string' && n.length > 0)
}

/** La pregunta, como la pide el cable. */
export function aCable(p: Pregunta): Record<string, unknown> {
  if (p.tipo === 'si-o-no') return { type: 'noul', instructions: p.pide }
  if (p.tipo === 'elegir') return { type: 'choice', instructions: p.pide, criteria: Object.fromEntries(p.opciones.map((o) => [o.id, o.que ?? o.id])) }
  return { type: 'score', instructions: p.pide, criteria: [...p.niveles] }
}

const proba = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1
const objeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
/** Lo que se tolera que un reparto se aleje de sumar 1 (redondeos a cuatro decimales, más de doscientas opciones). */
export const HOLGURA = 0.05

/** Un reparto limpio: cada probabilidad entre 0 y 1 y la suma, cerca de 1 (se ajusta a 1). Si no, null. */
export function normalizar(ps: readonly unknown[]): Reparto | null {
  if (ps.length < 2 || !ps.every(proba)) return null
  const suma = (ps as number[]).reduce((s, x) => s + x, 0)
  if (Math.abs(suma - 1) > HOLGURA) return null
  return (ps as number[]).map((x) => x / suma)
}

/** La respuesta del cable, hecha reparto. Falta una opción, sobra otra, o los números no son probabilidades: null. */
export function deCable(p: Pregunta, r: unknown): Reparto | null {
  if (!objeto(r)) return null
  if (p.tipo === 'si-o-no') return proba(r.noul) ? [1 - r.noul, r.noul] : null
  const probs = r.probabilities
  if (!objeto(probs)) return null
  const ops = opcionesDe(p)
  if (Object.keys(probs).length !== ops.length) return null
  return normalizar(ops.map((o) => probs[o]))
}

/** La opción que más pesa y cuánto. A igualdad, la primera. */
export function mejor(r: Reparto): { opcion: number; p: number } {
  let opcion = 0
  for (let i = 1; i < r.length; i++) if (r[i] > r[opcion]) opcion = i
  return { opcion, p: r[opcion] }
}

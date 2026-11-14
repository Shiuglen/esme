// La hoja (visión «Esme entera», 13-nov: «una superficie, tres profundidades»): una conversación abierta se lee como una
// hoja escrita, y lo que entra y sale de tu memoria va al margen, junto a lo que toca, como las notas de un libro. Lo que
// recordó al empezar va junto a lo que contestó con ello; lo que aprendió al acabar, junto a lo último. La cabecera dice
// lo mismo que la barra de la casa (casa/barra.ts): te necesita (y por qué), trabajando o para revisar. Puro.
import type { TareaTaller } from '../lib/bridge'
import { vocablo } from '../lib/vocabulario'
import { estadoFila } from '../casa/barra'
import type { Bloque } from './leer-documento'

export type FilaHoja = { clave: string; principal: Bloque | null; antes: Bloque[]; despues: Bloque[] }
const AL_MARGEN = new Set<Bloque['tipo']>(['recuerdo', 'aprendido'])

/** «Ver cómo lo hizo» solo se ofrece cuando hay algo que ver: un turno hecho, o pasos ya en la línea mientras trabaja el primero. */
export function hayPelicula(t: Pick<TareaTaller, 'turnos'>, pasos: number | undefined): boolean {
  return t.turnos > 0 || (pasos ?? 0) > 0
}

/** Las filas de la hoja: cada bloque principal con las notas de memoria que le tocan. */
export function filasDeLaHoja(bloques: readonly Bloque[]): FilaHoja[] {
  const filas: FilaHoja[] = []
  let pendientes: Bloque[] = []
  for (const b of bloques) {
    if (AL_MARGEN.has(b.tipo)) { pendientes.push(b); continue }
    filas.push({ clave: b.clave, principal: b, antes: pendientes, despues: [] })
    pendientes = []
  }
  if (pendientes.length) {
    const u = filas[filas.length - 1]
    if (u) u.despues.push(...pendientes)
    else filas.push({ clave: pendientes[0].clave, principal: null, antes: pendientes, despues: [] })
  }
  return filas
}

export type Tono = 'atencion' | 'peligro' | 'acento' | 'exito' | 'neutro'
export type Cabecera = { estado: string; motivo?: string; tono: Tono }

/** Lo que la cabecera dice de la tarea, con las mismas palabras que la barra de la casa. */
export function cabeceraDe(t: TareaTaller): Cabecera {
  const e = estadoFila(t)
  if (e === 'te-necesita') return t.estado === 'error'
    ? { estado: vocablo('teNecesita'), motivo: 'no pudo seguir', tono: 'peligro' }
    : { estado: vocablo('teNecesita'), motivo: t.estado === 'parada' ? 'se cortó a medias' : 'pide tu permiso', tono: 'atencion' }
  if (e === 'trabajando') return { estado: vocablo('trabajando'), tono: 'acento' }
  if (e === 'para-revisar') return { estado: vocablo('paraRevisar'), tono: 'atencion' }
  if (t.estado === 'parada') return { estado: 'Parada', tono: 'neutro' }
  return { estado: t.aplicada ? 'Aplicada' : 'Terminada', tono: 'neutro' }
}

export type Recibo = { titulo: 'El plan' | 'El recibo'; frase: string; tono: Tono }

/** Lo que cierra la hoja (plan-vuelo.ts): mientras trabaja, el plan con que empezó (quién, cuánto tarda y cuesta, cómo se
 *  comprueba); al acabar, ese plan frente a lo que pasó. Sin contraste al acabar no se dice nada: un plan no es un recibo. */
export function reciboDe(t: TareaTaller): Recibo | null {
  if (t.contraste) return { titulo: 'El recibo', frase: t.contraste.frase, tono: t.contraste.comprobacion.cumplio ? 'exito' : 'atencion' }
  if (t.plan && (t.estado === 'trabajando' || t.estado === 'preparando')) return { titulo: 'El plan', frase: t.plan.frase, tono: 'neutro' }
  return null
}

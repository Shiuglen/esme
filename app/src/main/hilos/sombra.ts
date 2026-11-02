// La sombra del chat (Fase 1 de las sesiones, estandar/sesion.spec.yaml del kit): cada guardado de una conversación,
// además de su JSON, se apunta en su registro (`<id>.jsonl`, junto al JSON). Se apunta solo lo que cambió respecto a lo
// que el registro ya dice, y antes de escribir nada se comprueba que reproducirlo dará la conversación tal como quedó
// en disco: cada guardado que se apunta es también la prueba de que la sombra cuadra.
//
// El JSON sigue siendo la verdad. Un registro con el que no se puede seguir (no verifica, o es de otra conversación)
// se aparta en `<id>.jsonl.roto` y se empieza otro. Si lo que no cabe es la conversación (un turno sin texto), el
// registro no se toca. Y si algo falla, quien guarda lo dice y sigue: el chat no se entera. Sin bucles ni nada en
// marcha: solo trabaja al guardar.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ErrorRegistro, Escritor, leerFichero } from '../sesiones/fichero'
import { eventosDelGuardado, type Hilo } from '../sesiones/hilo'
import { CADENA_VACIA, type Evento } from '../sesiones/registro'

const APARATO = /^a-[0-9a-f]{16}$/

/** El aparato que escribe los registros: un id opaco, uno por instalación (en la Fase 2 será la huella de su llave). */
export function aparatoDe(carpeta: string): string {
  const f = join(carpeta, 'aparato')
  try { const id = readFileSync(f, 'utf8').trim(); if (APARATO.test(id)) return id } catch { /* aún no hay */ }
  const id = `a-${randomBytes(8).toString('hex')}`
  mkdirSync(carpeta, { recursive: true })
  writeFileSync(`${f}.tmp`, `${id}\n`, { mode: 0o600 })
  renameSync(`${f}.tmp`, f)
  return id
}

/** Lo que pasó al apuntar un guardado. */
export interface Apunte {
  /** Los eventos que se apuntaron (0 si el registro ya decía esto). */
  eventos: number
  /** Si hubo que apartar el registro que había y empezar otro. */
  apartado: boolean
}

/** Un registro con el que no se puede seguir: se aparta y se empieza otro. */
class Inservible extends Error {}

/** Apunta un guardado (el Hilo tal como quedó en su JSON) en el registro `f`, escrito por el aparato `de`. */
export function apuntarSombra(f: string, h: Hilo, de: string): Apunte {
  try {
    return { eventos: apuntar(f, h, de), apartado: false }
  } catch (e) {
    if (!(e instanceof Inservible)) throw e
    console.error(`[sombra] ${e.message.replace(/\.$/, '')}: lo aparto en ${basename(f)}.roto y empiezo otro`)
    renameSync(f, `${f}.roto`)
    return { eventos: apuntar(f, h, de), apartado: true }
  }
}

function apuntar(f: string, h: Hilo, de: string): number {
  let w: Escritor
  try { w = Escritor.abrir(f, { de, sesion: h.id, tomar: true }) } catch (e) { throw e instanceof ErrorRegistro ? new Inservible(e.message) : e }
  const habia = w.apertura.lectura.eventos.length > 0
  let eventos: Evento[]
  try {
    // si al abrir se apuntó un dueño, se compara con el registro que quedó (el número de cada línea cuenta)
    eventos = eventosDelGuardado(w.apertura.dueno ? leerFichero(f) : w.apertura.lectura, h)
  } catch (e) {
    // ¿es cosa del registro o de la conversación? Si en un registro nuevo sí cabe, del registro: se aparta.
    if (habia && cabeEnUnoNuevo(h)) throw new Inservible((e as Error).message)
    if (!habia) rmSync(f, { force: true })   // no se deja un registro que solo dice de quién es
    throw e
  }
  for (const e of eventos) w.anotar(e)
  w.vaciar()   // lo que esperase a su latido (el chat no apunta trozos sueltos, pero si un día los apunta, no se pierden)
  return eventos.length
}

const cabeEnUnoNuevo = (h: Hilo) => { try { eventosDelGuardado({ eventos: [], cadena: CADENA_VACIA }, h); return true } catch { return false } }

/** Quita el registro de una conversación y su copia apartada: lo hablado no se queda en la sombra. */
export function borrarSombra(f: string): void {
  rmSync(f, { force: true })
  rmSync(`${f}.roto`, { force: true })
}

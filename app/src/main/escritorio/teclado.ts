// El teclado de X11 hablado a mano: qué keycode (y si con shift) da cada keysym, y el plan para teclear un texto. Lo
// que no está en el mapa (una «€» o una «ñ» en un teclado sin ella) se teclea reasignando un keycode libre, como hace
// xdotool, pero sin xdotool. Puro.
import { keysymDeCaracter } from './acciones'

export type Tecla = { keycode: number; shift: boolean }

/** El mapa keysym → tecla, de la respuesta de GetKeyboardMapping (una fila de keysyms por keycode, desde el mínimo).
 *  Se prefiere la columna sin shift; la segunda columna es con shift. */
export function mapaDeTeclado(minKeycode: number, filas: readonly (readonly number[])[]): Map<number, Tecla> {
  const m = new Map<number, Tecla>()
  for (const [col, shift] of [[0, false], [1, true]] as const) {
    filas.forEach((fila, i) => {
      const ks = fila[col]
      if (ks && !m.has(ks)) m.set(ks, { keycode: minKeycode + i, shift })
    })
  }
  return m
}

/** Un keycode sin nada asignado (para reasignarlo a un carácter que falte), empezando por el final. */
export function keycodeLibre(minKeycode: number, filas: readonly (readonly number[])[]): number | null {
  for (let i = filas.length - 1; i >= 0; i--) if (filas[i].every((k) => !k)) return minKeycode + i
  return null
}

export type PasoTeclado = { keysym: number; tecla: Tecla | null }   // null: hay que reasignar un keycode libre

/** El plan para teclear un texto: cada carácter con su tecla (o sin ella, si hay que reasignar). */
export function planEscribir(texto: string, mapa: ReadonlyMap<number, Tecla>): PasoTeclado[] {
  return [...texto.replace(/\r\n/g, '\n')].map((c) => {
    const keysym = keysymDeCaracter(c)
    return { keysym, tecla: mapa.get(keysym) ?? null }
  })
}

// Las peticiones que hace una pantalla a otra: la Tienda pide un agente, el Taller lo recibe.
//
// Antes esto se resolvía con props cruzadas (el App pasando estados a dos páginas), que enreda la App y obliga a
// que cada página nueva se propague por toda la cadena. Aquí hay un bus: quien pide, publica; quien puede
// servirlo, se suscribe. La Tienda no sabe que existe un Taller, y el Taller no sabe que existe una Tienda.
//
// Es un bus de UNA sola pasada: cada petición la sirve UNO. Si nadie la sirve todavía (el Taller no está abierto: en
// Oficio se ve una sola pantalla a la vez), la petición se GUARDA un rato y la recoge el primero que se ofrezca. Solo
// se guarda la última de cada tipo, y caduca: pedir algo y no ir nunca a recogerlo no lo deja colgando para siempre.

type Escucha<T> = (peticion: T) => void

const escuchas = new Map<string, Set<Escucha<never>>>()
/** Lo pedido que nadie ha servido aún: la última petición de cada tipo, con su hora. */
const pendientes = new Map<string, { peticion: unknown; cuando: number }>()
/** Cuánto espera una petición sin servir: lo que se tarda en abrir la otra pantalla, con holgura. */
export const ESPERA_MS = 2 * 60_000

/** Se ofrece al que pueda servirlo. Si había algo pedido y sin servir (y no ha caducado), lo sirve ya. Devuelve el
 *  unsubscribe. */
export function ofrece<T>(tipo: string, escucha: Escucha<T>, ahora = Date.now()): () => void {
  const set = (escuchas.get(tipo) ?? new Set()) as Set<Escucha<T>>
  set.add(escucha)
  escuchas.set(tipo, set)
  const p = pendientes.get(tipo)
  if (p) {
    pendientes.delete(tipo)
    if (ahora - p.cuando <= ESPERA_MS) escucha(p.peticion as T)
  }
  return () => { set.delete(escucha) }
}

/** Se pide. Lo sirve el primero que esté escuchando (una petición, un sirve) y devuelve true. Si no hay nadie, se
 *  guarda para el primero que se ofrezca y devuelve false: quien pide tiene que llevar a la pantalla que lo sirve. */
export function pide<T>(tipo: string, peticion: T, ahora = Date.now()): boolean {
  const set = escuchas.get(tipo) as Set<Escucha<T>> | undefined
  if (set) for (const e of [...set]) {
    pendientes.delete(tipo)
    e(peticion)
    return true
  }
  pendientes.set(tipo, { peticion, cuando: ahora })
  return false
}

/** ¿Hay alguien que pueda servir esto ahora mismo? (para saber si la acción tiene sentido) */
export function hayQuienAtiende(tipo: string): boolean {
  const set = escuchas.get(tipo)
  return !!set && set.size > 0
}

// —— las peticiones concretas ——

/** La Tienda pide un agente para el Taller: el motor que se elige y qué se le pide. */
export type PeticionDeAgente = { motor: string; nombre: string; que: string }

/** El Taller acepta la petición: abre la pantalla de encargar con ese motor ya elegido. */
export const TIPO_AGENTE = 'taller:agente'

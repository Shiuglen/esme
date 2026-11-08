// Ir a un lugar de la interfaz clásica estando en Oficio. Los atajos (Ctrl+,  Ctrl+1…7), la paleta («Ir a») y los «ve a
// Ajustes» de dentro de una página hablan en los lugares clásicos; en Oficio la leyenda clásica no se ve, así que se
// traducen a la sección de Oficio que hace lo mismo. Lo que Oficio no tiene (la Conversación, el Uso) no se ofrece: un
// «Ir a» que no lleva a ninguna parte es una promesa falsa.
import type { SeccionId } from '../shell/secciones'
import type { Seccion } from './oficio'

/** La sección de Oficio a la que lleva un lugar clásico, o null si Oficio no tiene nada equivalente. La Memoria y los
 *  Proyectos son secciones de la plantilla (si las trae); el Taller, la Tienda y los Ajustes, de Esme. */
export function destinoEnOficio(id: SeccionId, secciones: readonly Pick<Seccion, 'id' | 'vista'>[]): string | null {
  switch (id) {
    case 'taller': return '__tarea'
    case 'tienda': return '__tienda'
    case 'ajustes': return '__ajustes'
    case 'memoria': return secciones.find((s) => s.vista === 'esme.memoria')?.id ?? null
    case 'proyectos': return secciones.find((s) => s.vista === 'esme.proyectos')?.id ?? null
    // «Tu mente» (la portada clásica), la Conversación y el Uso no tienen sitio en Oficio
    default: return null
  }
}

/** Los lugares clásicos que sí llevan a alguna parte en Oficio (para la paleta). */
export function lugaresEnOficio(secciones: readonly Pick<Seccion, 'id' | 'vista'>[]): SeccionId[] {
  const todos: SeccionId[] = ['inicio', 'conversacion', 'taller', 'memoria', 'uso', 'tienda', 'proyectos', 'ajustes']
  return todos.filter((id) => destinoEnOficio(id, secciones) !== null)
}

/** Una tarea abierta desde fuera de Oficio (un aviso, la paleta, «Revisar y aplicar»): se enseña su documento, o el
 *  Taller si lo que se pide es revisar, aplicar o relevar. Antes las dos acababan en el documento: «Revisar y aplicar» y
 *  «Ver quién puede seguir» rebotaban al mismo sitio y desde Oficio no se podía aplicar ni relevar. */
export type Apertura = { id: string; n: number; taller?: boolean }
export const seccionAlAbrir = (a: Pick<Apertura, 'taller'>): '__tarea' | '__doc' => (a.taller ? '__tarea' : '__doc')

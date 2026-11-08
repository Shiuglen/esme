import type { Veredicto } from './taller'

/** Las tareas del consejo revisan el trabajo de otra (`consejo:<id>` al aplicar, `consejo-p:<id>` al preguntar):
 *  no son trabajo que el creador se quede o descarte, así que su veredicto no dice nada del motor. */
export const esDelConsejo = (arena: string | null | undefined): boolean =>
  typeof arena === 'string' && (arena.startsWith('consejo:') || arena.startsWith('consejo-p:'))

/** Los veredictos que cuentan, en el orden del fichero. Una sola verdad para la curva, el router y la mente:
 *  - cada tarea tiene **un** veredicto, el último (exportar y aplicar la misma tarea no son dos «sí»);
 *  - si lo último fue deshacer (`retirado`), la tarea no tiene veredicto;
 *  - el consejo no cuenta;
 *  - los antiguos, sin `tarea`, se quedan tal cual: no se pueden emparejar. */
export function veredictosEfectivos(lista: readonly Veredicto[]): Veredicto[] {
  const ultimo = new Map<string, number>()
  lista.forEach((v, i) => { if (v.tarea) ultimo.set(v.tarea, i) })
  return lista.filter((v, i) => !v.retirado && !esDelConsejo(v.arena) && (!v.tarea || ultimo.get(v.tarea) === i))
}

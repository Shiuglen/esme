// Las órdenes de una plantilla y sus secciones filtradas (spec 2026-10-31-esme-v1-colaboradores, con las reglas del kit):
// los argumentos de una orden son campos con tipo (texto, número o elección) y el encargo se compone solo si todos valen;
// los filtros son de una lista cerrada (estado de Hoy o etiqueta). Puro.
import type { TareaTaller } from '../lib/bridge'
import { asuntosDe } from './asuntos'
import { filtroValido } from './oficio'
import type { OrdenPlantilla } from './plantillas-casa'

export function componerOrden(o: OrdenPlantilla, valores: Record<string, string>): { ok: true; texto: string } | { ok: false; errores: Record<string, string> } {
  const errores: Record<string, string> = {}, limpios: Record<string, string> = {}
  for (const c of o.campos ?? []) {
    const v = (valores[c.key] ?? '').trim()
    if (!v) errores[c.key] = `Falta ${c.description}`
    else if (c.tipo === 'numero' && !/^-?\d+([.,]\d+)?$/.test(v)) errores[c.key] = 'Tiene que ser un número'
    else if (c.tipo === 'eleccion' && !c.opciones?.includes(v)) errores[c.key] = `Elige una de: ${c.opciones?.join(', ')}`
    else limpios[c.key] = v
  }
  if (Object.keys(errores).length) return { ok: false, errores }
  return { ok: true, texto: o.prompt.replace(/\{([a-z0-9-]+)\}/g, (_, k: string) => limpios[k] ?? `{${k}}`) }
}

/** Las tareas de una sección: por estado de Hoy o por etiqueta (las propias de la tarea; una tarea de antes, sin etiquetas,
 *  se busca como palabra entera en su título o su encargo). Un filtro que no es de la lista no devuelve nada: no se adivina. */
export function filtrarTareas(tareas: TareaTaller[], filtro: string | undefined, ahora = Date.now()): TareaTaller[] {
  if (!filtro) return tareas
  if (!filtroValido(filtro)) return []
  const [clave, valor] = filtro.split(':')
  if (clave === 'estado') { const ids = new Set(asuntosDe(tareas, ahora).filter((a) => a.estado === valor).map((a) => a.id)); return tareas.filter((t) => ids.has(t.id)) }
  const palabra = new RegExp(`(^|[^\\p{L}\\p{N}])${valor.replace(/-/g, '[- ]')}($|[^\\p{L}\\p{N}])`, 'iu')
  // con etiquetas propias manda la etiqueta; las tareas de antes (sin el campo) se buscan por el texto
  return tareas.filter((t) => (t.etiquetas ? t.etiquetas.includes(valor) : palabra.test(t.titulo) || palabra.test(t.texto)))
}

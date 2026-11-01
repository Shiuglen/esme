// Las órdenes de una plantilla y sus secciones filtradas (spec 2026-10-31-esme-v1-colaboradores, con las reglas del kit):
// el encargo se compone solo si todos los campos valen; los filtros son de una lista cerrada (estado de Hoy o etiqueta). Puro.
import type { TareaTaller } from '../lib/bridge'
import { asuntosDe } from './asuntos'
import { filtroValido } from './oficio'

// La forma de una orden es la del kit (core/paquetes/oficio.ts): un comando ({id, title, task}) lanza una tarea, y los
// argumentos son los `inputs` de esa tarea, con su tipo. El prompt los nombra con {{clave}} (o {{ clave }}).
export type CampoTarea = { key: string; description: string; type: 'text' | 'number' | 'choice'; options?: string[]; default?: string; required?: boolean }
export type TareaPlantilla = { id: string; title: string; prompt: string; steps?: string[]; inputs?: CampoTarea[]; tags?: string[] }
export type ComandoPlantilla = { id: string; title: string; task: string }

const HUECO = /\{\{\s*([^{}]*?)\s*\}\}/g
const NUMERO = /^-?\d+(\.\d+)?$/
const KEBAB_CAMPO = /^[a-z0-9]+(-[a-z0-9]+)*$/
const TOPE_CAMPOS = 10, TOPE_OPCIONES = 20, TOPE_LARGO = 32
const oLista = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} o ${xs[xs.length - 1]}` : xs.join(''))

/** Lo que impide lanzar una tarea como orden: las mismas reglas que el kit, en el mismo orden en que se leen. */
export function problemasDeOrden(t: TareaPlantilla): string[] {
  const p: string[] = [], campos = t.inputs ?? []
  if (campos.length > TOPE_CAMPOS) p.push(`tiene ${campos.length} campos (como mucho ${TOPE_CAMPOS})`)
  const huecos = new Set([...[t.prompt, ...(t.steps ?? [])].join('\n').matchAll(HUECO)].map((m) => m[1]))
  for (const c of campos) {
    if (c.type === undefined) p.push(`el campo «${c.key}» no dice su tipo (type: ${oLista(['text', 'number', 'choice'])})`)
    if (!c.description?.trim()) p.push(`el campo «${c.key}» no tiene description (es la etiqueta del campo)`)
    if (c.required === false) p.push(`el campo «${c.key}» es opcional (required: false): en una orden cada campo se rellena (si quieres, con su default)`)
    if (!(c.key.length <= TOPE_LARGO && KEBAB_CAMPO.test(c.key))) p.push(`la clave «${c.key}» no es kebab-case (de hasta ${TOPE_LARGO})`)
    else if (!huecos.has(c.key)) p.push(`el campo «${c.key}» no sale en el prompt ({{${c.key}}})`)
    if (c.options !== undefined && c.type !== 'choice') p.push(`el campo «${c.key}»: options solo va con type: choice`)
    if (c.type === 'choice') {
      const op = c.options ?? []
      if (op.length < 2 || op.length > TOPE_OPCIONES) p.push(`el campo «${c.key}»: de 2 a ${TOPE_OPCIONES} options (tiene ${op.length})`)
      else if (c.default !== undefined && !op.includes(c.default)) p.push(`el campo «${c.key}»: el default de un choice es una de sus options`)
    }
    if (c.type === 'number' && c.default !== undefined && !NUMERO.test(c.default)) p.push(`el campo «${c.key}»: el default de un number es un número (como 7, -2 o 2.5)`)
  }
  const claves = new Set(campos.map((c) => c.key))
  for (const h of huecos) if (!claves.has(h)) p.push(`el prompt usa {{${h}}} y no hay un campo «${h}»`)
  return p
}

/** Con qué empieza el formulario de una orden: el default de cada campo (o vacío). */
export const valoresDePartida = (t: TareaPlantilla): Record<string, string> => Object.fromEntries((t.inputs ?? []).map((c) => [c.key, c.default ?? '']))

export function componerOrden(t: TareaPlantilla, valores: Record<string, string>): { ok: true; texto: string } | { ok: false; errores: Record<string, string> } {
  const errores: Record<string, string> = {}, limpios: Record<string, string> = {}
  for (const c of t.inputs ?? []) {
    const v = (valores[c.key] ?? '').trim()
    if (!v) errores[c.key] = `Falta ${c.description}`
    else if (c.type === 'number' && !NUMERO.test(v)) errores[c.key] = 'Tiene que ser un número (como 7, -2 o 2.5)'
    else if (c.type === 'choice' && !c.options?.includes(v)) errores[c.key] = `Elige una de: ${c.options?.join(', ')}`
    else limpios[c.key] = v
  }
  if (Object.keys(errores).length) return { ok: false, errores }
  return { ok: true, texto: t.prompt.replace(HUECO, (todo, k: string) => limpios[k] ?? todo) }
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

// El oficio de una plantilla (spec 2026-10-31-esme-v1-colaboradores, §3): las secciones que monta en el rail, su piel y
// sus órdenes. Es la clave «oficio» que se propone al kit v2; solo datos. Lo que no vale se quita con su motivo y el
// resto se queda: una plantilla con una sección mal escrita sigue abriendo.
export type Seccion = { id: string; nombre: string; vista?: string; filtro?: string }
export type Oficio = { piel?: string; secciones: Seccion[]; ordenes: string[] }

/** Las vistas que pone la casa; las demás son de un paquete (autor.paquete/vista). */
export const VISTAS_DE_CASA = ['esme.hoy', 'esme.tareas', 'esme.memoria', 'esme.terminal'] as const

/** El oficio de Esme cuando la plantilla no trae el suyo. */
export const OFICIO_ESME: Oficio = {
  secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
    { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }],
  ordenes: [],
}

const ID = /^[a-z][a-z0-9-]{0,31}$/
const VISTA_PAQUETE = /^[a-z0-9-]+\.[a-z0-9.-]+\/[a-z0-9-]+$/
const texto = (x: unknown) => (typeof x === 'string' ? x.trim() : '')

export function leerOficio(x: unknown): { oficio: Oficio; errores: string[] } {
  if (x === undefined) return { oficio: OFICIO_ESME, errores: [] }
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return { oficio: OFICIO_ESME, errores: ['oficio: tiene que ser un objeto'] }
  const o = x as Record<string, unknown>, errores: string[] = [], secciones: Seccion[] = [], vistos = new Set<string>()
  ;(Array.isArray(o.secciones) ? o.secciones : []).forEach((s, i) => {
    const r = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>
    const id = texto(r.id), nombre = texto(r.nombre), vista = texto(r.vista), filtro = texto(r.filtro), donde = `oficio.secciones[${i}]`
    if (!ID.test(id)) return void errores.push(`${donde}: el id «${id}» tiene que ser corto, en minúsculas y sin espacios`)
    if (vistos.has(id)) return void errores.push(`${donde}: el id «${id}» está repetido`)
    if (!nombre) return void errores.push(`${donde}: le falta el nombre`)
    if (vista && vista.startsWith('esme.') && !vista.includes('/') && !(VISTAS_DE_CASA as readonly string[]).includes(vista))
      return void errores.push(`${donde}: «${vista}» no es una vista de casa (son ${VISTAS_DE_CASA.join(', ')})`)
    if (vista && !vista.startsWith('esme.') && !VISTA_PAQUETE.test(vista))
      return void errores.push(`${donde}: «${vista}» no es una vista de paquete (autor.paquete/vista)`)
    vistos.add(id)
    secciones.push({ id, nombre: nombre.slice(0, 32), ...(vista ? { vista } : {}), ...(filtro ? { filtro } : {}) })
  })
  const k = secciones.findIndex((s) => s.id === 'hoy')
  if (k === -1) { errores.push('oficio.secciones: falta «hoy» (se pone la primera)'); secciones.unshift({ id: 'hoy', nombre: 'Hoy' }) }
  else if (k > 0) { errores.push('oficio.secciones: «hoy» va la primera'); secciones.unshift(...secciones.splice(k, 1)) }
  const ordenes = (Array.isArray(o.ordenes) ? o.ordenes : []).map(texto).filter(Boolean)
  const piel = texto(o.piel)
  return { oficio: { ...(piel ? { piel } : {}), secciones, ordenes }, errores }
}

// El oficio de una plantilla (spec 2026-10-31-esme-v1-colaboradores, §3): las secciones que monta en el rail, su piel y
// sus órdenes. Es la clave «oficio» del kit v2 (la abre el hilo de paquetes, con estas reglas estrictas): solo datos, ids
// en kebab-case, como mucho 12 secciones y 40 órdenes, filtros de una lista cerrada (estado y etiqueta) y vistas de una
// lista conocida, con una de reserva. Lo que no vale se quita con su motivo y el resto se queda: una plantilla con una
// sección mal escrita sigue abriendo.
export type Seccion = { id: string; nombre: string; vista?: string; filtro?: string }
export type Oficio = { piel?: string; secciones: Seccion[]; ordenes: string[] }

/** Las vistas que se conocen; una que no se conozca usa la de reserva (y se avisa). */
export const VISTAS_DE_CASA = ['esme.hoy', 'esme.tareas', 'esme.memoria', 'esme.terminal', 'esme.proyectos'] as const
export const VISTA_DE_RESERVA = 'esme.tareas'
export const ESTADOS_FILTRO = ['te-necesita', 'en-marcha', 'terminado', 'quieto'] as const
export const MAX_SECCIONES = 12, MAX_ORDENES = 40

/** El oficio de Esme cuando la plantilla no trae el suyo. */
export const OFICIO_ESME: Oficio = {
  secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'proyectos', nombre: 'Proyectos', vista: 'esme.proyectos' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
    { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }],
  ordenes: [],
}

export const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
const texto = (x: unknown) => (typeof x === 'string' ? x.trim() : '')

/** Un filtro de la lista cerrada: `estado:<estado de Hoy>` o `etiqueta:<kebab-case>`. */
export function filtroValido(f: string): boolean {
  const [clave, valor = '', ...resto] = f.split(':')
  if (resto.length) return false
  return clave === 'estado' ? (ESTADOS_FILTRO as readonly string[]).includes(valor) : clave === 'etiqueta' && KEBAB.test(valor) && valor.length <= 32
}

export function leerOficio(x: unknown): { oficio: Oficio; errores: string[] } {
  if (x === undefined) return { oficio: OFICIO_ESME, errores: [] }
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return { oficio: OFICIO_ESME, errores: ['oficio: tiene que ser un objeto'] }
  const o = x as Record<string, unknown>, errores: string[] = [], secciones: Seccion[] = [], vistos = new Set<string>()
  ;(Array.isArray(o.secciones) ? o.secciones : []).forEach((s, i) => {
    const r = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>
    const id = texto(r.id), nombre = texto(r.nombre), filtro = texto(r.filtro), donde = `oficio.secciones[${i}]`
    let vista = texto(r.vista)
    if (!KEBAB.test(id) || id.length > 32) return void errores.push(`${donde}: el id «${id}» tiene que ser kebab-case (minúsculas, cifras y guiones sueltos)`)
    if (vistos.has(id)) return void errores.push(`${donde}: el id «${id}» está repetido`)
    if (!nombre) return void errores.push(`${donde}: le falta el nombre`)
    if (filtro && !filtroValido(filtro))
      return void errores.push(`${donde}: el filtro «${filtro}» no es de la lista (estado:${ESTADOS_FILTRO.join('|')} o etiqueta:<kebab-case>)`)
    if (vista && !(VISTAS_DE_CASA as readonly string[]).includes(vista)) {
      errores.push(`${donde}: la vista «${vista}» no es una de las conocidas (${VISTAS_DE_CASA.join(', ')}): se usa ${VISTA_DE_RESERVA}`)
      vista = VISTA_DE_RESERVA
    }
    vistos.add(id)
    secciones.push({ id, nombre: nombre.slice(0, 32), ...(vista ? { vista } : {}), ...(filtro ? { filtro } : {}) })
  })
  const k = secciones.findIndex((s) => s.id === 'hoy')
  if (k === -1) { errores.push('oficio.secciones: falta «hoy» (se pone la primera)'); secciones.unshift({ id: 'hoy', nombre: 'Hoy' }) }
  else if (k > 0) { errores.push('oficio.secciones: «hoy» va la primera'); secciones.unshift(...secciones.splice(k, 1)) }
  if (secciones.length > MAX_SECCIONES) { errores.push(`oficio.secciones: como mucho ${MAX_SECCIONES} (sobran ${secciones.length - MAX_SECCIONES})`); secciones.length = MAX_SECCIONES }
  const ordenes = (Array.isArray(o.ordenes) ? o.ordenes : []).map(texto).filter(Boolean)
  if (ordenes.length > MAX_ORDENES) { errores.push(`oficio.ordenes: como mucho ${MAX_ORDENES} (sobran ${ordenes.length - MAX_ORDENES})`); ordenes.length = MAX_ORDENES }
  const piel = texto(o.piel)
  return { oficio: { ...(piel ? { piel } : {}), secciones, ordenes }, errores }
}

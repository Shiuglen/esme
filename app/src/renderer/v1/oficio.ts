// El oficio de una plantilla (spec 2026-10-31-esme-v1-colaboradores, §3): lo que monta al abrirla. Las reglas son las del
// kit (Shiuglen/esme-platform, rama claude/paquetes-oficio, core/paquetes/oficio.ts): la app lee lo mismo que el kit valida.
// Donde el kit rechaza la plantilla entera, aquí se quita la pieza con su motivo y el resto se queda: abrir no rompe nunca
// (la Tienda, al instalar, sí exige la plantilla entera válida).
export type Seccion = { id: string; nombre: string; vista?: string; filtro?: string; lienzo?: string }
export type Oficio = { piel?: string; secciones: Seccion[]; ordenes: string[] }

/** Las vistas que conoce el kit; una que no esté aquí no vale. (`esme.proyectos` va también en la lista del kit:
 *  claude/paquetes-oficio.) */
export const VISTAS_KIT = ['esme.hoy', 'esme.tareas', 'esme.memoria', 'esme.terminal', 'esme.lienzo', 'esme.proyectos'] as const
/** Las que listan tareas: las únicas que admiten un filtro. */
export const VISTAS_CON_FILTRO = ['esme.hoy', 'esme.tareas'] as const
/** La que se enseña cuando esta app aún no tiene una vista de la lista. */
export const VISTA_DE_RESERVA = 'esme.tareas'
/** Las que esta app sabe pintar hoy. (`esme.lienzo` sustituye a la Mesa, 31-oct: spec 2026-10-31-lienzo.) */
export const VISTAS_DE_LA_APP: readonly string[] = ['esme.hoy', 'esme.tareas', 'esme.memoria', 'esme.terminal', 'esme.proyectos', 'esme.lienzo']
export const ESTADOS_FILTRO = ['te-necesita', 'en-marcha', 'terminado', 'quieto'] as const
export const MAX_SECCIONES = 12, MAX_ORDENES = 40, MAX_LARGO = 32

/** El oficio de Esme cuando la plantilla no trae el suyo. */
export const OFICIO_ESME: Oficio = {
  secciones: [{ id: 'hoy', nombre: 'Hoy' }, { id: 'proyectos', nombre: 'Proyectos', vista: 'esme.proyectos' }, { id: 'tareas', nombre: 'Tareas', vista: 'esme.tareas' },
    { id: 'memoria', nombre: 'Memoria', vista: 'esme.memoria' }, { id: 'terminal', nombre: 'Terminal', vista: 'esme.terminal' }],
  ordenes: [],
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
const PAQUETE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/   // esme.<autor>.<slug>, como los ids del kit
const INVISIBLES = new RegExp('[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2064\\ufeff]')
export const esKebab = (s: string) => s.length <= MAX_LARGO && KEBAB.test(s)
const esTextoCorto = (s: string) => s.length >= 1 && s.length <= MAX_LARGO && s.trim() === s && !INVISIBLES.test(s)
/** Un id propio (kebab) o `<paquete de uses>/<id>`: el de la piel y el de las órdenes. */
const esReferencia = (r: string) => { const i = r.indexOf('/'); return i < 0 ? esKebab(r) : PAQUETE.test(r.slice(0, i)) && esKebab(r.slice(i + 1)) }

/** Un filtro de la lista: `estado:<estado de Hoy>` o `etiqueta:<kebab-case>`. Nada de expresiones. */
export function filtroValido(f: string): boolean {
  const i = f.indexOf(':')
  if (i < 0) return false
  const [clave, valor] = [f.slice(0, i), f.slice(i + 1)]
  return clave === 'estado' ? (ESTADOS_FILTRO as readonly string[]).includes(valor) : clave === 'etiqueta' && esKebab(valor)
}

const CLAVES_OFICIO = ['piel', 'secciones', 'ordenes'], CLAVES_SECCION = ['id', 'nombre', 'vista', 'filtro', 'lienzo']
/** El lienzo de partida de una sección del Lienzo: un `.canvas` del paquete, desde su raíz, que no sale con «..». */
export const esRutaLienzo = (r: string) => !r.startsWith('/') && !r.includes('\\') && !r.split('/').some((t) => t === '..' || t === '.' || t === '') && /\.canvas$/.test(r)

export function leerOficio(x: unknown, vistasDeLaApp: readonly string[] = VISTAS_DE_LA_APP): { oficio: Oficio; errores: string[] } {
  if (x === undefined) return { oficio: OFICIO_ESME, errores: [] }
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return { oficio: OFICIO_ESME, errores: ['oficio: tiene que ser un objeto'] }
  const o = x as Record<string, unknown>, errores: string[] = [], secciones: Seccion[] = [], vistos = new Set<string>()
  for (const k of Object.keys(o)) if (!CLAVES_OFICIO.includes(k)) errores.push(`oficio: la clave «${k}» no es del oficio (${CLAVES_OFICIO.join(', ')})`)
  ;(Array.isArray(o.secciones) ? o.secciones : []).forEach((s, i) => {
    const r = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>, donde = `oficio.secciones[${i}]`
    for (const k of Object.keys(r)) if (!CLAVES_SECCION.includes(k)) errores.push(`${donde}: la clave «${k}» no es de una sección (${CLAVES_SECCION.join(', ')})`)
    const id = typeof r.id === 'string' ? r.id : '', nombre = typeof r.nombre === 'string' ? r.nombre : ''
    const filtro = typeof r.filtro === 'string' ? r.filtro : '', vistaPedida = typeof r.vista === 'string' ? r.vista : ''
    const lienzo = typeof r.lienzo === 'string' ? r.lienzo : r.lienzo === undefined ? '' : null
    if (!esKebab(id)) return void errores.push(`${donde}: el id «${id}» tiene que ser kebab-case, de hasta ${MAX_LARGO} (minúsculas, cifras y guiones sueltos)`)
    if (vistos.has(id)) return void errores.push(`${donde}: el id «${id}» está repetido`)
    if (!esTextoCorto(nombre)) return void errores.push(`${donde}: el nombre tiene que tener de 1 a ${MAX_LARGO} caracteres, sin espacios a los lados`)
    if (id === 'hoy') {
      if (vistaPedida || filtro || lienzo) errores.push(`${donde}: «hoy» va sin vista, filtro ni lienzo`)
      vistos.add(id); return void secciones.push({ id, nombre })
    }
    if (filtro && !filtroValido(filtro))
      return void errores.push(`${donde}: el filtro «${filtro}» no es de la lista (estado:${ESTADOS_FILTRO.join('|')} o etiqueta:<kebab-case>)`)
    if (!vistaPedida) return void errores.push(`${donde}: le falta la vista (${VISTAS_KIT.join(', ')})`)
    if (!(VISTAS_KIT as readonly string[]).includes(vistaPedida)) return void errores.push(`${donde}: la vista «${vistaPedida}» no es de la lista (${VISTAS_KIT.join(', ')})`)
    if (filtro && !(VISTAS_CON_FILTRO as readonly string[]).includes(vistaPedida))
      return void errores.push(`${donde}: el filtro solo va con ${VISTAS_CON_FILTRO.join(' o ')} (es la vista que lista tareas)`)
    if (lienzo === null || (lienzo && !esRutaLienzo(lienzo)))
      return void errores.push(`${donde}: el lienzo de partida es un fichero .canvas del paquete (ruta relativa, con «/», que no sale con «..»)`)
    if (lienzo && vistaPedida !== 'esme.lienzo') return void errores.push(`${donde}: un lienzo de partida solo va con la vista esme.lienzo`)
    let vista = vistaPedida
    if (!vistasDeLaApp.includes(vista)) { errores.push(`${donde}: esta app aún no tiene la vista «${vista}»: se enseña ${VISTA_DE_RESERVA}`); vista = VISTA_DE_RESERVA }
    vistos.add(id)
    secciones.push({ id, nombre, vista, ...(filtro ? { filtro } : {}), ...(lienzo ? { lienzo } : {}) })
  })
  const k = secciones.findIndex((s) => s.id === 'hoy')
  if (k === -1) { errores.push('oficio.secciones: falta «hoy» (se pone la primera)'); secciones.unshift({ id: 'hoy', nombre: 'Hoy' }) }
  else if (k > 0) { errores.push('oficio.secciones: «hoy» va la primera'); secciones.unshift(...secciones.splice(k, 1)) }
  if (secciones.length > MAX_SECCIONES) { errores.push(`oficio.secciones: como mucho ${MAX_SECCIONES} (sobran ${secciones.length - MAX_SECCIONES})`); secciones.length = MAX_SECCIONES }
  const ordenes: string[] = []
  ;(Array.isArray(o.ordenes) ? o.ordenes : []).forEach((x, i) => {
    if (typeof x === 'string' && esReferencia(x)) ordenes.push(x)
    else errores.push(`oficio.ordenes[${i}]: «${String(x)}» no es un comando propio («burofax») ni de un paquete que usa («esme.ana.cartas/carta»)`)
  })
  if (ordenes.length > MAX_ORDENES) { errores.push(`oficio.ordenes: como mucho ${MAX_ORDENES} (sobran ${ordenes.length - MAX_ORDENES})`); ordenes.length = MAX_ORDENES }
  let piel: string | undefined
  if (o.piel !== undefined) {
    // un tema propio es un id kebab; uno de un paquete, `<paquete>/<tema>`; un id de paquete a secas no es un tema
    if (typeof o.piel === 'string' && esReferencia(o.piel)) piel = o.piel
    else errores.push(`oficio.piel: «${String(o.piel)}» no es un tema propio («sobria») ni de un paquete que usa («esme.casa.piel-sobria/sobria»)`)
  }
  return { oficio: { ...(piel ? { piel } : {}), secciones, ordenes }, errores }
}

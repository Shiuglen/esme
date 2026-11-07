// El Lienzo se guarda en JSON Canvas 1.0 (jsoncanvas.org, MIT) en la versión estricta del kit (esme-platform,
// core/paquetes/lienzo.ts → problemasDelLienzo): arriba solo `nodes` y `edges`; en cada pieza, las claves de su clase;
// lo propio de Esme en claves planas `esme:<kebab>` de una lista cerrada (en una pieza, `esme:tipo`, `esme:z` y
// `esme:profundidad`; en una conexión, `esme:tipo` y `esme:orden`; y, apuntando al Taller de quien lo hizo, `esme:tarea`
// y `esme:entregada`), cada una con un valor simple; y todo dentro de los topes. Así
// un lienzo que exporta la app vale tal cual como lienzo de partida de una plantilla, y Obsidian lo abre. Las claves del
// estándar que la app no usa (los extremos de una flecha, el fondo de un grupo) se guardan y se vuelven a escribir; las
// que inventa otro programa no caben en el formato estricto y no se escriben. Leer no rompe nunca: lo que no vale se
// quita con su motivo y el resto se queda (y se entiende también lo que la app guardaba antes, en un campo anidado).
import { LIENZO_VACIO, type Conexion, type Lado, type Lienzo, type Pieza, type TipoPieza } from './modelo'

type Obj = Record<string, unknown>
export type NodoCanvas = Obj & { id: string; type: 'text' | 'file' | 'link' | 'group'; x: number; y: number; width: number; height: number }
export type AristaCanvas = Obj & { id: string; fromNode: string; toNode: string }
export type Canvas = { nodes: NodoCanvas[]; edges: AristaCanvas[] }

/** Los topes del kit (TOPES_LIENZO): el plano, el lado de una pieza, los textos y la z y la profundidad de lo espacial. */
export const TOPES = { coordenada: 1_000_000, medida: 100_000, texto: 4000, etiqueta: 120, profundidad: 100_000 } as const

const TIPO_CANVAS: Record<TipoPieza, NodoCanvas['type']> = { nota: 'text', tarea: 'text', documento: 'file', imagen: 'file', enlace: 'link', grupo: 'group' }
// las claves del estándar que la app no pinta, pero respeta: viajan con la pieza o la conexión y vuelven a salir
const DEL_ESTANDAR_NODO: Record<NodoCanvas['type'], string[]> = { text: [], file: [], link: [], group: ['background', 'backgroundStyle'] }
const DEL_ESTANDAR_ARISTA = ['fromEnd', 'toEnd']
const LADOS = ['top', 'right', 'bottom', 'left']
const IMAGEN = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i
const COLOR = /^(?:[1-6]|#[0-9A-Fa-f]{6})$/
const acota = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)))
const corta = (t: string | undefined, n: number) => (t === undefined ? undefined : t.slice(0, n))
const si = <T,>(k: string, v: T | undefined) => (v === undefined || v === '' ? {} : { [k]: v })
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const esEntero = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

// lo del estándar que la app no pinta viaja con la pieza (no se enseña, no se pierde)
type ConOtros = { otros?: Obj }
const otrosDe = (o: Obj, validas: string[]) => {
  const r = Object.fromEntries(Object.entries(o).filter(([k]) => validas.includes(k)))
  return Object.keys(r).length ? { otros: r } : {}
}

export function aCanvas(l: Lienzo, modo: 'completo' | 'plantilla' = 'completo'): Canvas {
  // un lienzo de partida no lleva lo de ejecución (esme:tarea, esme:entregada): el kit solo acepta tipo, orden, z y profundidad
  const dePartida = modo === 'plantilla'
  const nodes = l.piezas.map((p): NodoCanvas => {
    const { otros } = p as Pieza & ConOtros, tipo = TIPO_CANVAS[p.tipo]
    const [file, subpath] = (p.ruta ?? '').split(/(?=#)/)
    const texto = tipo === 'text' ? corta(p.texto ?? '', TOPES.texto) : undefined
    return { id: p.id, type: tipo, x: acota(p.x, -TOPES.coordenada, TOPES.coordenada), y: acota(p.y, -TOPES.coordenada, TOPES.coordenada),
      width: acota(p.ancho, 1, TOPES.medida), height: acota(p.alto, 1, TOPES.medida),
      ...(tipo === 'text' ? { text: texto } : {}), ...(tipo === 'file' ? { file, ...si('subpath', corta(subpath, TOPES.etiqueta)) } : {}),
      ...(tipo === 'link' ? { url: p.url ?? '' } : {}), ...(tipo === 'group' ? si('label', corta(p.titulo, TOPES.etiqueta)) : {}),
      ...(p.color && COLOR.test(p.color) ? { color: p.color } : {}), ...otros,
      'esme:tipo': p.tipo, ...si('esme:z', p.z === undefined ? undefined : acota(p.z, -TOPES.coordenada, TOPES.coordenada)),
      ...si('esme:profundidad', p.profundidad === undefined ? undefined : acota(p.profundidad, 0, TOPES.profundidad)),
      ...(dePartida ? {} : si('esme:tarea', corta(p.tareaId, TOPES.etiqueta))) }
  })
  const edges = l.conexiones.map((c): AristaCanvas => {
    const { otros } = c as Conexion & ConOtros
    return { id: c.id, fromNode: c.desde, toNode: c.hasta, ...si('fromSide', c.ladoDesde), ...si('toSide', c.ladoHasta),
      // un flujo enseña su orden como etiqueta en quien no conoce Esme
      ...si('label', corta(c.etiqueta ?? (c.tipo === 'flujo' ? c.orden : undefined), TOPES.etiqueta)),
      ...(c.color && COLOR.test(c.color) ? { color: c.color } : {}), ...otros,
      ...(c.tipo === 'flujo' ? { 'esme:tipo': 'flujo', ...si('esme:orden', corta(c.orden, TOPES.etiqueta)) } : {}),
      ...(dePartida ? {} : { ...si('esme:tarea', corta(c.tareaId, TOPES.etiqueta)), ...si('esme:entregada', corta(c.entregada, TOPES.etiqueta)) }) }
  })
  return { nodes, edges }
}

/** Lo propio de Esme de un nodo o una arista: las claves planas `esme:` y, si las hay, las del campo anidado de antes. */
function propiosDe(o: Obj): Obj {
  const viejo = esObj(o.esme) ? o.esme : {}
  const plano = Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith('esme:')).map(([k, v]) => [k.slice(5), v]))
  return { ...viejo, ...(viejo.tareaId !== undefined ? { tarea: viejo.tareaId } : {}), ...(viejo.fondo !== undefined ? { profundidad: viejo.fondo } : {}), ...plano }
}

export function leerCanvas(x: unknown): { lienzo: Lienzo; errores: string[] } {
  if (!esObj(x)) return { lienzo: LIENZO_VACIO, errores: ['el lienzo tiene que ser un objeto JSON Canvas'] }
  const errores: string[] = [], piezas: Pieza[] = [], vistos = new Set<string>()
  ;(Array.isArray(x.nodes) ? x.nodes : []).forEach((n, i) => {
    const o = esObj(n) ? n : {}, donde = `nodes[${i}]`, esme = propiosDe(o)
    const id = typeof o.id === 'string' ? o.id : ''
    if (!id) return void errores.push(`${donde}: le falta el id`)
    if (vistos.has(id)) return void errores.push(`${donde}: el id «${id}» está repetido`)
    if (!['text', 'file', 'link', 'group'].includes(o.type as string)) return void errores.push(`${donde}: el tipo «${String(o.type)}» no es de JSON Canvas (text, file, link, group)`)
    const [px, py, an, al] = [o.x, o.y, o.width, o.height]
    if (![px, py, an, al].every((v) => typeof v === 'number' && Number.isFinite(v)) || (an as number) <= 0 || (al as number) <= 0)
      return void errores.push(`${donde}: x, y, width y height tienen que ser números (y el ancho y el alto, mayores que 0)`)
    const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : undefined)
    const ruta = str('file') !== undefined ? `${str('file')}${str('subpath') ?? ''}` : undefined
    const porDefecto: TipoPieza = o.type === 'text' ? 'nota' : o.type === 'link' ? 'enlace' : o.type === 'group' ? 'grupo' : IMAGEN.test(str('file') ?? '') ? 'imagen' : 'documento'
    // el tipo fino de Esme manda solo si cae en el mismo tipo del estándar (si otro programa lo cambió, manda el estándar)
    const tipo = typeof esme.tipo === 'string' && TIPO_CANVAS[esme.tipo as TipoPieza] === o.type ? (esme.tipo as TipoPieza) : porDefecto
    // lo espacial (spec 2026-10-31-lienzo, «camino a lo espacial»): la z, en las unidades de x e y; la profundidad, desde 0
    let z: number | undefined, profundidad: number | undefined
    if (esme.z !== undefined) { if (esEntero(esme.z, -TOPES.coordenada, TOPES.coordenada)) z = esme.z; else errores.push(`${donde}: esme:z es un entero de -${TOPES.coordenada} a ${TOPES.coordenada} (las unidades de x e y)`) }
    if (esme.profundidad !== undefined) { if (esEntero(esme.profundidad, 0, TOPES.profundidad)) profundidad = esme.profundidad; else errores.push(`${donde}: esme:profundidad es un entero de 0 a ${TOPES.profundidad}`) }
    vistos.add(id)
    piezas.push({ id, tipo, x: px as number, y: py as number, ancho: an as number, alto: al as number,
      ...si('z', z), ...si('profundidad', profundidad), ...si('texto', str('text')), ...si('ruta', ruta), ...si('url', str('url')),
      ...si('tareaId', typeof esme.tarea === 'string' ? esme.tarea : undefined), ...si('titulo', str('label')), ...si('color', str('color')),
      ...otrosDe(o, DEL_ESTANDAR_NODO[o.type as NodoCanvas['type']]) } as Pieza)
  })
  const conexiones: Conexion[] = []
  ;(Array.isArray(x.edges) ? x.edges : []).forEach((e, i) => {
    const o = esObj(e) ? e : {}, donde = `edges[${i}]`, esme = propiosDe(o)
    const id = typeof o.id === 'string' ? o.id : '', desde = String(o.fromNode ?? ''), hasta = String(o.toNode ?? '')
    if (!id || conexiones.some((c) => c.id === id)) return void errores.push(`${donde}: le falta el id o está repetido`)
    if (![desde, hasta].every((n) => vistos.has(n))) return void errores.push(`${donde}: une «${desde}» con «${hasta}», que no existe`)
    const orden = typeof esme.orden === 'string' && esme.orden.trim() ? esme.orden : undefined
    if (esme.tipo === 'flujo' && !orden) errores.push(`${donde}: un flujo sin orden se lee como enlace`)
    const tipo = esme.tipo === 'flujo' && orden ? 'flujo' : 'enlace'
    const label = typeof o.label === 'string' ? o.label : undefined
    const lado = (v: unknown) => (LADOS.includes(v as string) ? (v as Lado) : undefined)
    conexiones.push({ id, desde, hasta, tipo, ...si('orden', orden),
      // la etiqueta que se puso solo para enseñar la orden de un flujo no es una etiqueta
      ...si('etiqueta', tipo === 'flujo' && label === orden ? undefined : label),
      ...si('ladoDesde', lado(o.fromSide)), ...si('ladoHasta', lado(o.toSide)), ...si('color', typeof o.color === 'string' ? o.color : undefined),
      ...si('tareaId', typeof esme.tarea === 'string' ? esme.tarea : undefined), ...si('entregada', typeof esme.entregada === 'string' ? esme.entregada : undefined),
      ...otrosDe(o, DEL_ESTANDAR_ARISTA) } as Conexion)
  })
  // las sugerencias rechazadas ya no viajan en el fichero (son tuyas, no del lienzo: almacen.ts las guarda aparte);
  // se leen las que traía el formato de antes
  const raiz = esObj(x.esme) ? x.esme : {}
  const rechazadas = Array.isArray(raiz.rechazadas) ? raiz.rechazadas.filter((r): r is string => typeof r === 'string') : []
  return { lienzo: { piezas, conexiones, rechazadas }, errores }
}

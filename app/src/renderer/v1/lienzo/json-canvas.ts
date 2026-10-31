// El Lienzo se guarda en JSON Canvas 1.0 (jsoncanvas.org, MIT): Obsidian y cualquier otro programa lo abren. Cada pieza
// cae a un nodo del estándar (una nota es «text», un documento o una imagen es «file»…) y lo que es solo de Esme (el
// tipo fino, la tarea del Taller, la orden de un flujo, la z de lo espacial) va aparte, en un campo «esme»: quien no lo
// conozca lo ignora. Las claves que traiga otro programa se guardan y se vuelven a escribir. Leer no rompe nunca: lo que
// no vale se quita con su motivo y el resto se queda.
import { LIENZO_VACIO, type Conexion, type Lado, type Lienzo, type Pieza, type TipoPieza } from './modelo'

type Obj = Record<string, unknown>
export type NodoCanvas = Obj & { id: string; type: 'text' | 'file' | 'link' | 'group'; x: number; y: number; width: number; height: number }
export type AristaCanvas = Obj & { id: string; fromNode: string; toNode: string }
export type Canvas = { nodes: NodoCanvas[]; edges: AristaCanvas[]; esme?: { version: 1; rechazadas?: string[] } }

const TIPO_CANVAS: Record<TipoPieza, NodoCanvas['type']> = { nota: 'text', tarea: 'text', documento: 'file', imagen: 'file', enlace: 'link', grupo: 'group' }
const CLAVES_NODO = ['id', 'type', 'x', 'y', 'width', 'height', 'color', 'text', 'file', 'subpath', 'url', 'label', 'esme']
const CLAVES_ARISTA = ['id', 'fromNode', 'toNode', 'fromSide', 'toSide', 'label', 'color', 'esme']
const LADOS = ['top', 'right', 'bottom', 'left']
const IMAGEN = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i
const otrosDe = (o: Obj, conocidas: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !conocidas.includes(k)))
const si = <T,>(k: string, v: T | undefined) => (v === undefined || v === '' ? {} : { [k]: v })
const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

// lo que viene de fuera y no es de Esme viaja con la pieza (no se enseña, no se pierde)
type ConOtros = { otros?: Obj }

export function aCanvas(l: Lienzo): Canvas {
  const nodes = l.piezas.map((p): NodoCanvas => {
    const { otros } = p as Pieza & ConOtros
    const esme = { tipo: p.tipo, ...si('z', p.z), ...si('fondo', p.fondo), ...si('tareaId', p.tareaId) }
    const [file, subpath] = (p.ruta ?? '').split(/(?=#)/)
    return { ...otros, id: p.id, type: TIPO_CANVAS[p.tipo], x: Math.round(p.x), y: Math.round(p.y), width: Math.round(p.ancho), height: Math.round(p.alto),
      ...si('text', p.texto), ...si('file', file), ...si('subpath', subpath), ...si('url', p.url), ...si('label', p.titulo), ...si('color', p.color), esme }
  })
  const edges = l.conexiones.map((c): AristaCanvas => {
    const { otros } = c as Conexion & ConOtros
    return { ...otros, id: c.id, fromNode: c.desde, toNode: c.hasta, ...si('fromSide', c.ladoDesde), ...si('toSide', c.ladoHasta),
      // un flujo enseña su orden como etiqueta en quien no conoce Esme
      ...si('label', c.etiqueta ?? (c.tipo === 'flujo' ? c.orden : undefined)), ...si('color', c.color),
      esme: { tipo: c.tipo, ...si('orden', c.orden), ...si('tareaId', c.tareaId) } }
  })
  return { nodes, edges, esme: { version: 1, ...(l.rechazadas.length ? { rechazadas: l.rechazadas } : {}) } }
}

export function leerCanvas(x: unknown): { lienzo: Lienzo; errores: string[] } {
  if (!esObj(x)) return { lienzo: LIENZO_VACIO, errores: ['el lienzo tiene que ser un objeto JSON Canvas'] }
  const errores: string[] = [], piezas: Pieza[] = [], vistos = new Set<string>()
  ;(Array.isArray(x.nodes) ? x.nodes : []).forEach((n, i) => {
    const o = esObj(n) ? n : {}, donde = `nodes[${i}]`, esme = esObj(o.esme) ? o.esme : {}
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
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
    const otros = otrosDe(o, CLAVES_NODO)
    vistos.add(id)
    piezas.push({ id, tipo, x: px as number, y: py as number, ancho: an as number, alto: al as number,
      ...si('z', num(esme.z)), ...si('fondo', num(esme.fondo)), ...si('texto', str('text')), ...si('ruta', ruta), ...si('url', str('url')),
      ...si('tareaId', typeof esme.tareaId === 'string' ? esme.tareaId : undefined), ...si('titulo', str('label')), ...si('color', str('color')),
      ...(Object.keys(otros).length ? { otros } : {}) } as Pieza)
  })
  const conexiones: Conexion[] = []
  ;(Array.isArray(x.edges) ? x.edges : []).forEach((e, i) => {
    const o = esObj(e) ? e : {}, donde = `edges[${i}]`, esme = esObj(o.esme) ? o.esme : {}
    const id = typeof o.id === 'string' ? o.id : '', desde = String(o.fromNode ?? ''), hasta = String(o.toNode ?? '')
    if (!id || conexiones.some((c) => c.id === id)) return void errores.push(`${donde}: le falta el id o está repetido`)
    const falta = [desde, hasta].find((n) => !vistos.has(n))
    if (falta !== undefined) return void errores.push(`${donde}: une «${desde}» con «${hasta}», que no existe`)
    const orden = typeof esme.orden === 'string' && esme.orden.trim() ? esme.orden : undefined
    if (esme.tipo === 'flujo' && !orden) errores.push(`${donde}: un flujo sin orden se lee como enlace`)
    const tipo = esme.tipo === 'flujo' && orden ? 'flujo' : 'enlace'
    const label = typeof o.label === 'string' ? o.label : undefined
    const lado = (v: unknown) => (LADOS.includes(v as string) ? (v as Lado) : undefined)
    const otros = otrosDe(o, CLAVES_ARISTA)
    conexiones.push({ id, desde, hasta, tipo, ...si('orden', orden),
      // la etiqueta que se puso solo para enseñar la orden de un flujo no es una etiqueta
      ...si('etiqueta', tipo === 'flujo' && label === orden ? undefined : label),
      ...si('ladoDesde', lado(o.fromSide)), ...si('ladoHasta', lado(o.toSide)), ...si('color', typeof o.color === 'string' ? o.color : undefined),
      ...si('tareaId', typeof esme.tareaId === 'string' ? esme.tareaId : undefined), ...(Object.keys(otros).length ? { otros } : {}) } as Conexion)
  })
  const raiz = esObj(x.esme) ? x.esme : {}
  const rechazadas = Array.isArray(raiz.rechazadas) ? raiz.rechazadas.filter((r): r is string => typeof r === 'string') : []
  return { lienzo: { piezas, conexiones, rechazadas }, errores }
}

// Lo que comparten las revisiones de un .docx y un .pptx al volver a abrirlos: marcadores sin rellenar, imágenes que
// están de verdad dentro del fichero y textos pedidos. Puro.
import { tipoImagen } from './imagen'
import { attr, etiquetas, relaciones, type Zip } from './ooxml'

// Lo que una IA (o una plantilla) deja cuando no rellenó algo
const MARCADORES: RegExp[] = [
  /\{\{[^}]{0,80}\}\}/,
  /\[(?:insert(?:ar)?|añadir|nombre|fecha|texto|aqu[ií]|placeholder|tbd|pendiente|completar|rellenar|cifra|dato|empresa|cliente|t[ií]tulo)\b[^\]]{0,80}\]/i,
  /lorem ipsum/i,
  /\b(TODO|TBD|FIXME)\b/,
  /\bX{3,}\b/,
  /<(?:nombre|fecha|texto|insertar)[^>]{0,40}>/i,
]
/** Los marcadores sin rellenar que haya en un texto. */
export function marcadores(texto: string): string[] {
  const out: string[] = []
  for (const re of MARCADORES) { const m = re.exec(texto); if (m) out.push(m[0]) }
  return out
}

export const normalizar = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()

/** Las imágenes que cita una parte (`r:embed` de un `a:blip`) y si cada una está de verdad dentro y es una imagen. */
export function imagenesDe(zip: Zip, parte: string, xml: string): { buenas: number; rotas: string[] } {
  const rels = relaciones(zip, parte)
  let buenas = 0
  const rotas: string[] = []
  for (const b of etiquetas(xml, 'blip')) {
    const id = attr(b.attrs, 'embed') ?? attr(b.attrs, 'link')
    const r = id ? rels.get(id) : undefined
    if (!r) { rotas.push(`una imagen apunta a ${id ?? 'nada'}, que no está en el fichero`); continue }
    if (r.externo) { rotas.push(`una imagen está enlazada fuera (${r.destino}), no dentro del fichero`); continue }
    const datos = zip[r.destino]
    if (!datos?.length) rotas.push(`la imagen ${r.destino} falta o está vacía`)
    else if (!tipoImagen(datos) && !/\.(svg|emf|wmf|tiff?)$/i.test(r.destino)) rotas.push(`${r.destino} no es una imagen que se pueda abrir`)
    else buenas++
  }
  return { buenas, rotas }
}

/** Los textos pedidos que no están (sin mayúsculas ni espacios de más). */
export const faltan = (todo: string, pedidos: string[] = []) => { const t = normalizar(todo); return pedidos.filter((p) => !t.includes(normalizar(p))) }

/** Las secciones pedidas que no están entre los títulos, y si las que están van en otro orden. */
export function seccionesQueFaltan(titulos: string[], pedidas: string[] = []): { faltan: string[]; desordenadas: boolean } {
  const ts = titulos.map(normalizar)
  // un título casa si es la sección o la contiene («2. Resultados» casa con «Resultados»)
  const pos = pedidas.map((p) => ts.findIndex((t) => t === normalizar(p) || t.includes(normalizar(p))))
  const encontradas = pos.filter((i) => i >= 0)
  return { faltan: pedidas.filter((_, i) => pos[i] < 0), desordenadas: encontradas.some((x, i) => i > 0 && x < encontradas[i - 1]) }
}

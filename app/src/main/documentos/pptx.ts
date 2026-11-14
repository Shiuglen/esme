// .pptx: crearlo con pptxgenjs (MIT) y volver a abrirlo a mano. El título va en el marcador de título de verdad (el que
// leen el esquema de PowerPoint y los lectores de pantalla); el tamaño de las viñetas se elige para que quepan, con la
// MISMA cuenta que luego usa la revisión para decir si un texto se sale de su caja.
import PptxGenJS from 'pptxgenjs'
import { encajar, medidasImagen, tipoImagen } from './imagen'
import { abrirZip, attr, desescaparXml, etiquetas, relaciones, textoDe, type Zip } from './ooxml'
import { cerrarRecibo, cuenta } from './recibo'
import { faltan, imagenesDe, marcadores, seccionesQueFaltan } from './revision'
import type { Esperado, ReciboDocumento, SpecPresentacion } from './tipos'
import type { LeerImagen } from './docx'

const EMU_PT = 12700, EMU_IN = 914400
const MARGEN_LR = 7.2, MARGEN_TB = 3.6, SANGRIA_VINETA = 27   // en puntos: los de PowerPoint por defecto

/** Las líneas que ocupa un párrafo al partirlo por palabras en un ancho (en puntos), con letra de `pt` puntos.
 *  Heurística: un carácter medio de Calibri o Arial mide ~0,5 em; las mayúsculas y las cifras, algo más. */
export function lineas(texto: string, anchoPt: number, pt: number): number {
  const ancho = (s: string) => [...s].reduce((a, c) => a + (/[A-ZÁÉÍÓÚÑ0-9MW@%]/.test(c) ? 0.62 : /[iljtf.,;:'!|ı ]/.test(c) ? 0.3 : 0.5), 0) * pt
  let n = 0
  for (const linea of texto.split('\n')) {
    n++
    let actual = 0
    for (const palabra of linea.split(/(?<= )/)) {
      const w = ancho(palabra)
      if (actual > 0 && actual + w > anchoPt) { n++; actual = 0 }
      // una palabra más larga que la caja se parte a la fuerza
      if (w > anchoPt) { n += Math.floor(w / anchoPt); actual = w % anchoPt } else actual += w
    }
  }
  return n
}
/** El alto (pt) que ocupan unos párrafos en una caja de `anchoPt`. */
export const altoTexto = (parrafos: { texto: string; vineta?: boolean }[], anchoPt: number, pt: number): number =>
  parrafos.reduce((a, p) => a + lineas(p.texto, anchoPt - 2 * MARGEN_LR - (p.vineta ? SANGRIA_VINETA : 0), pt) * pt * 1.2, 0) + 2 * MARGEN_TB

/** El mayor tamaño (de 24 a 12 pt) con el que las viñetas caben en la caja; si ni con 12 caben, 12 (y la revisión lo dirá). */
export function tamanoQueCabe(vinetas: string[], anchoPt: number, altoPt: number): number {
  for (let pt = 24; pt > 12; pt -= 2) if (altoTexto(vinetas.map((texto) => ({ texto, vineta: true })), anchoPt, pt) <= altoPt) return pt
  return 12
}

const DIM = { '16:9': { w: 10, h: 5.625, layout: 'LAYOUT_16x9' }, '4:3': { w: 10, h: 7.5, layout: 'LAYOUT_4x3' } } as const

export async function crearPptx(spec: SpecPresentacion, leer: LeerImagen): Promise<Uint8Array> {
  const p = new PptxGenJS()
  const dim = DIM[spec.formato ?? '16:9']
  p.layout = dim.layout
  if (spec.titulo) p.title = spec.titulo
  p.author = 'Esme'
  p.defineSlideMaster({
    title: 'ESME', background: { color: 'FFFFFF' },
    objects: [{ placeholder: { options: { name: 'titulo', type: 'title', x: 0.5, y: 0.25, w: dim.w - 1, h: 0.9, fontSize: 28, bold: true, valign: 'middle' }, text: '' } }],
  })
  const caja = { x: 0.5, y: 1.3, w: dim.w - 1, h: dim.h - 1.3 - 0.35 }
  for (const d of spec.diapositivas) {
    const s = p.addSlide({ masterName: 'ESME' })
    const portada = !d.vinetas?.length && !d.imagen && !d.tabla
    if (d.titulo) s.addText(d.titulo, { placeholder: 'titulo', ...(portada && d.subtitulo ? {} : {}) })
    let y = caja.y
    if (d.subtitulo) {
      s.addText(d.subtitulo, { x: caja.x, y: portada ? dim.h / 2 - 0.5 : caja.y, w: caja.w, h: 0.7, fontSize: 20, color: '555555', objectName: 'Subtítulo' })
      y += portada ? 0 : 0.8
    }
    const alto = caja.y + caja.h - y
    const lado = (d.vinetas?.length ?? 0) > 0 && (d.imagen || d.tabla)
    const anchoTexto = lado ? caja.w / 2 - 0.15 : caja.w
    if (d.vinetas?.length) {
      const pt = tamanoQueCabe(d.vinetas, anchoTexto * 72, alto * 72)
      s.addText(d.vinetas.map((t) => ({ text: t, options: { bullet: true, breakLine: true } })), { x: caja.x, y, w: anchoTexto, h: alto, fontSize: pt, valign: 'top', objectName: 'Viñetas' })
    }
    const x2 = lado ? caja.x + caja.w / 2 + 0.15 : caja.x, w2 = lado ? caja.w / 2 - 0.15 : caja.w
    if (d.imagen) {
      const datos = await leer(d.imagen.ruta)
      const tipo = tipoImagen(datos)
      if (!tipo) throw new Error(`«${d.imagen.ruta}» no es una imagen png, jpg, gif o bmp`)
      const real = medidasImagen(datos) ?? { ancho: 4, alto: 3 }
      const m = encajar({ ancho: real.ancho * 1000, alto: real.alto * 1000 }, { ancho: w2 * 1000, alto: alto * 1000 })
      s.addImage({ data: `image/${tipo === 'jpg' ? 'jpeg' : tipo};base64,${Buffer.from(datos).toString('base64')}`,
        x: x2 + (w2 - m.ancho / 1000) / 2, y, w: m.ancho / 1000, h: m.alto / 1000, altText: d.imagen.texto ?? '', objectName: 'Imagen' })
    } else if (d.tabla) {
      const filas = [...(d.tabla.cabecera ? [d.tabla.cabecera.map((c) => ({ text: c, options: { bold: true, fill: { color: 'EEEEEE' } } }))] : []),
        ...d.tabla.filas.map((f) => f.map((c) => ({ text: String(c) })))]
      s.addTable(filas, { x: x2, y, w: w2, fontSize: 12, border: { type: 'solid', pt: 0.5, color: 'BBBBBB' }, autoPage: false, objectName: 'Tabla' })
    }
    if (d.notas) s.addNotes(d.notas)
  }
  return await p.write({ outputType: 'uint8array' }) as Uint8Array
}

// ── Volver a abrirlo ──
export type DiapositivaLeida = {
  titulo: string; textos: string[]; notas: string; tablas: string[][][]; imagenes: number; imagenesRotas: string[]
  tituloVacio: boolean; desbordes: string[]; fuera: string[]
}
export type PptxLeido = { diapositivas: DiapositivaLeida[]; ancho: number; alto: number }

const parrafos = (xml: string) => etiquetas(xml, 'a:p').map((p) => ({
  texto: [...p.dentro.matchAll(/<a:t>([^<]*)<\/a:t>|<a:t\s[^>]*>([^<]*)<\/a:t>|<a:br\/>/g)].map((m) => m[0] === '<a:br/>' ? '\n' : desescaparXml(m[1] ?? m[2] ?? '')).join(''),
  vineta: /<a:buChar|<a:buAutoNum/.test(p.dentro),
  pt: Number(/\ssz="(\d+)"/.exec(p.dentro)?.[1] ?? 0) / 100,
}))

function leerDiapositiva(zip: Zip, ruta: string, ancho: number, alto: number, n: number): DiapositivaLeida {
  const xml = textoDe(zip, ruta) ?? ''
  const d: DiapositivaLeida = { titulo: '', textos: [], notas: '', tablas: [], imagenes: 0, imagenesRotas: [], tituloVacio: false, desbordes: [], fuera: [] }
  const agrupada = /<p:grpSp>/.test(xml)   // dentro de un grupo las posiciones son relativas: ahí no se mide
  const posicion = (s: string) => {
    const off = etiquetas(s, 'a:off')[0], ext = etiquetas(s, 'a:ext')[0]
    return off && ext ? { x: Number(off.attrs.x), y: Number(off.attrs.y), cx: Number(ext.attrs.cx), cy: Number(ext.attrs.cy) } : null
  }
  const dentroDe = (nombre: string, pos: ReturnType<typeof posicion>) => {
    if (!pos || agrupada) return
    if (pos.x < -EMU_IN * 0.05 || pos.y < -EMU_IN * 0.05 || pos.x + pos.cx > ancho * 1.01 || pos.y + pos.cy > alto * 1.01) d.fuera.push(`diapositiva ${n}: «${nombre}» se sale de la diapositiva`)
  }
  for (const sp of etiquetas(xml, 'p:sp')) {
    const ph = /<p:ph\b([^>]*)\/?>/.exec(sp.dentro)
    const tipo = ph ? (/type="(\w+)"/.exec(ph[1])?.[1] ?? 'body') : null
    if (tipo && ['sldNum', 'dt', 'ftr', 'hdr'].includes(tipo)) continue
    const ps = parrafos(sp.dentro)
    const texto = ps.map((p) => p.texto).join('\n').trim()
    const nombre = /<p:cNvPr[^>]*\sname="([^"]*)"/.exec(sp.dentro)?.[1] ?? 'forma'
    const esTitulo = tipo === 'title' || tipo === 'ctrTitle' || (!d.titulo && /^(t[íi]tulo|title)\b/i.test(nombre))
    if (esTitulo) { if (texto) d.titulo ||= texto.replace(/\n/g, ' '); else if (tipo) d.tituloVacio = true }
    if (texto) d.textos.push(texto)
    const pos = posicion(sp.dentro)
    dentroDe(texto.slice(0, 40) || nombre, pos)
    if (pos && texto && !agrupada) {
      const pt = ps.find((p) => p.pt)?.pt || 18
      const necesita = altoTexto(ps, pos.cx / EMU_PT, pt)
      const hay = pos.cy / EMU_PT
      if (necesita > hay * 1.1) d.desbordes.push(`diapositiva ${n}: el texto «${texto.slice(0, 40)}${texto.length > 40 ? '…' : ''}» no cabe en su caja (necesita ~${Math.round(necesita)} pt de alto y tiene ${Math.round(hay)})`)
    }
  }
  for (const pic of etiquetas(xml, 'p:pic')) dentroDe('imagen', posicion(pic.dentro))
  for (const t of etiquetas(xml, 'a:tbl')) {
    const filas = etiquetas(t.dentro, 'a:tr').map((tr) => etiquetas(tr.dentro, 'a:tc').map((tc) => parrafos(tc.dentro).map((p) => p.texto).join('\n')))
    d.tablas.push(filas)
    d.textos.push(filas.map((f) => f.join('\t')).join('\n'))
  }
  const img = imagenesDe(zip, ruta, xml)
  d.imagenes = img.buenas
  d.imagenesRotas = img.rotas.map((r) => `diapositiva ${n}: ${r}`)
  const notas = [...relaciones(zip, ruta).values()].find((r) => r.tipo === 'notesSlide')
  if (notas) {
    const nx = textoDe(zip, notas.destino) ?? ''
    d.notas = etiquetas(nx, 'p:sp').filter((s) => /<p:ph\b[^>]*type="body"/.test(s.dentro)).map((s) => parrafos(s.dentro).map((p) => p.texto).join('\n')).join('\n').trim()
  }
  return d
}

export function leerPptx(datos: Uint8Array): PptxLeido {
  const zip = abrirZip(datos)
  const pres = textoDe(zip, 'ppt/presentation.xml')
  if (pres === null) throw new Error('no es una presentación (le falta ppt/presentation.xml)')
  const sz = etiquetas(pres, 'p:sldSz')[0]
  const ancho = Number(sz?.attrs.cx ?? 9144000), alto = Number(sz?.attrs.cy ?? 5143500)
  const rels = relaciones(zip, 'ppt/presentation.xml')
  const rutas = etiquetas(pres, 'p:sldId').map((s) => rels.get(attr(s.attrs, 'id') ?? '')?.destino).filter((r): r is string => !!r && !!zip[r])
  return { ancho, alto, diapositivas: rutas.map((r, i) => leerDiapositiva(zip, r, ancho, alto, i + 1)) }
}

export function comprobarPptx(datos: Uint8Array, esperado: Esperado & { notas?: number } = {}): ReciboDocumento {
  const p = leerPptx(datos)
  const ds = p.diapositivas
  const fallos: string[] = [], comprobado: string[] = []
  comprobado.push(`se abre (${cuenta(ds.length, 'diapositiva', 'diapositivas')})`)
  if (esperado.diapositivas !== undefined && ds.length !== esperado.diapositivas) fallos.push(`tiene ${cuenta(ds.length, 'diapositiva', 'diapositivas')} y se pidieron ${esperado.diapositivas}`)
  if (esperado.secciones?.length) {
    const s = seccionesQueFaltan(ds.map((d) => d.titulo), esperado.secciones)
    for (const f of s.faltan) fallos.push(`falta la diapositiva «${f}»`)
    if (s.desordenadas) fallos.push('las diapositivas no van en el orden pedido')
    if (!s.faltan.length && !s.desordenadas) comprobado.push(esperado.secciones.length === 1 ? 'la diapositiva pedida está' : `las ${esperado.secciones.length} diapositivas pedidas están, en orden`)
  }
  ds.forEach((d, i) => {
    if (d.tituloVacio) fallos.push(`diapositiva ${i + 1}: el título está vacío`)
    if (!d.textos.length && !d.imagenes && !d.tablas.length) fallos.push(`diapositiva ${i + 1}: está vacía`)
  })
  const desbordes = ds.flatMap((d) => [...d.desbordes, ...d.fuera])
  fallos.push(...desbordes)
  if (!desbordes.length) comprobado.push('ningún texto se sale de su caja (estimado por tamaño de letra)')
  const todo = ds.map((d) => [d.titulo, ...d.textos, d.notas].join('\n')).join('\n')
  const ms = marcadores(todo)
  if (ms.length) fallos.push(`quedan marcadores sin rellenar: ${ms.map((m) => `«${m}»`).join(', ')}`)
  else comprobado.push('sin marcadores sin rellenar')
  const noEstan = faltan(todo, esperado.contiene)
  for (const t of noEstan) fallos.push(`no aparece «${t}»`)
  if (esperado.contiene?.length && !noEstan.length) comprobado.push(cuenta(esperado.contiene.length, 'texto pedido está', 'textos pedidos están'))
  fallos.push(...ds.flatMap((d) => d.imagenesRotas))
  const imgs = ds.reduce((a, d) => a + d.imagenes, 0)
  if (esperado.imagenes !== undefined && imgs !== esperado.imagenes) fallos.push(`tiene ${cuenta(imgs, 'imagen', 'imágenes')} dentro y se pidieron ${esperado.imagenes}`)
  else if (imgs) comprobado.push(`${cuenta(imgs, 'imagen incrustada', 'imágenes incrustadas')} de verdad`)
  const conNotas = ds.filter((d) => d.notas).length
  if (esperado.notas !== undefined && conNotas < esperado.notas) fallos.push(`${cuenta(esperado.notas, 'diapositiva pedía', 'diapositivas pedían')} notas y solo ${conNotas} las tienen`)
  else if (conNotas) comprobado.push(`${cuenta(conNotas, 'diapositiva con notas', 'diapositivas con notas')}`)
  return cerrarRecibo({ que: 'Presentación', comprobado, fallos, sinComprobar: [] })
}

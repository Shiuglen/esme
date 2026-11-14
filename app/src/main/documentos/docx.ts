// .docx: crearlo con la librería `docx` (MIT) y volver a abrirlo a mano para ver qué quedó de verdad dentro.
import { AlignmentType, Document, HeadingLevel, ImageRun, LevelFormat, Packer, PageBreak, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import { encajar, medidasImagen, tipoImagen } from './imagen'
import { abrirZip, attr, desescaparXml, etiquetas, textoDe } from './ooxml'
import { cerrarRecibo, cuenta } from './recibo'
import { faltan, imagenesDe, marcadores, seccionesQueFaltan } from './revision'
import type { BloqueDocumento, Esperado, Imagen, ReciboDocumento, SpecDocumento, Tabla } from './tipos'

export type LeerImagen = (ruta: string) => Promise<Uint8Array>
const ANCHO_MAX_PX = 600   // lo que cabe entre márgenes en A4 y carta (6,27" a 96 ppp)
const NIVEL = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 } as const
const ALINEA = { izquierda: AlignmentType.LEFT, centro: AlignmentType.CENTER, derecha: AlignmentType.RIGHT, justificado: AlignmentType.JUSTIFIED } as const

/** Un texto con saltos de línea, en trozos con su salto. */
const conSaltos = (texto: string, o: { bold?: boolean; italics?: boolean; underline?: object } = {}) =>
  texto.split('\n').map((linea, i) => new TextRun({ text: linea, ...o, ...(i ? { break: 1 } : {}) }))

export async function imagenRun(img: Imagen, leer: LeerImagen, maxPx = ANCHO_MAX_PX): Promise<ImageRun> {
  const datos = await leer(img.ruta)
  const tipo = tipoImagen(datos)
  if (!tipo) throw new Error(`«${img.ruta}» no es una imagen png, jpg, gif o bmp`)
  const real = medidasImagen(datos) ?? { ancho: 400, alto: 300 }
  const pedido = img.ancho && img.alto ? { ancho: img.ancho, alto: img.alto } : img.ancho ? { ancho: img.ancho, alto: img.ancho * real.alto / real.ancho } : real
  const m = encajar(pedido, { ancho: maxPx, alto: 900 })
  return new ImageRun({ type: tipo, data: datos, transformation: { width: m.ancho, height: m.alto },
    altText: { name: img.ruta.split(/[\\/]/).pop() ?? 'imagen', title: img.texto ?? '', description: img.texto ?? '' } })
}

const tablaDocx = (t: Tabla) => new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    ...(t.cabecera ? [new TableRow({ tableHeader: true, children: t.cabecera.map((c) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: c, bold: true })] })] })) })] : []),
    ...t.filas.map((f) => new TableRow({ children: f.map((c) => new TableCell({ children: [new Paragraph({ children: conSaltos(String(c)) })] })) })),
  ],
})

export async function crearDocx(spec: SpecDocumento, leer: LeerImagen): Promise<Uint8Array> {
  const hijos: (Paragraph | Table)[] = []
  if (spec.titulo) hijos.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(spec.titulo)] }))
  let listas = 0
  for (const b of spec.bloques as BloqueDocumento[]) {
    switch (b.tipo) {
      case 'titulo': hijos.push(new Paragraph({ heading: NIVEL[b.nivel ?? 1], children: [new TextRun(b.texto)] })); break
      case 'parrafo': hijos.push(new Paragraph({
        ...(b.alineacion ? { alignment: ALINEA[b.alineacion] } : {}),
        children: b.trozos?.length
          ? b.trozos.flatMap((t) => conSaltos(t.texto, { bold: t.negrita, italics: t.cursiva, ...(t.subrayado ? { underline: {} } : {}) }))
          : conSaltos(b.texto ?? ''),
      })); break
      case 'lista': {
        const instancia = ++listas   // cada lista numerada empieza en 1
        for (const e of b.elementos) hijos.push(new Paragraph({ children: conSaltos(e), ...(b.numerada ? { numbering: { reference: 'numerada', level: 0, instance: instancia } } : { bullet: { level: 0 } }) }))
        break
      }
      case 'tabla': hijos.push(tablaDocx(b.tabla)); break
      case 'imagen': hijos.push(new Paragraph({ children: [await imagenRun(b.imagen, leer)] })); break
      case 'salto': hijos.push(new Paragraph({ children: [new PageBreak()] })); break
    }
  }
  const doc = new Document({
    ...(spec.titulo ? { title: spec.titulo } : {}),
    creator: 'Esme',
    numbering: { config: [{ reference: 'numerada', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    sections: [{ children: hijos }],
  })
  return new Uint8Array(await Packer.toBuffer(doc))
}

/** Lo que la revisión saca de un .docx: sus párrafos en orden (con si son título), sus tablas y el XML. */
export type DocxLeido = { parrafos: { texto: string; titulo: boolean }[]; tablas: string[][][]; xml: string; anchoUtilEmu: number | null }

const textoParrafo = (p: string) => [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g)]
  .map((m) => m[1] !== undefined ? desescaparXml(m[1]) : m[0].startsWith('<w:tab') ? '\t' : '\n').join('')
const esTitulo = (p: string) => /<w:pStyle w:val="(Heading\d|Title|Titulo\d*|T[íi]tulo\d*|Subtitle)"/i.test(p) || /<w:outlineLvl /.test(p)

export function leerDocx(datos: Uint8Array): DocxLeido {
  const zip = abrirZip(datos)
  const xml = textoDe(zip, 'word/document.xml')
  if (xml === null) throw new Error('no es un documento de Word (le falta word/document.xml)')
  const cuerpo = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? ''
  const parrafos: DocxLeido['parrafos'] = []
  const tablas: string[][][] = []
  for (const m of cuerpo.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    if (m[0].startsWith('<w:tbl>')) {
      const filas = [...m[0].matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((f) => [...f[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)]
        .map((c) => [...c[0].matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => textoParrafo(p[0])).join('\n')))
      tablas.push(filas)
      for (const f of filas) parrafos.push({ texto: f.join('\t'), titulo: false })
    } else parrafos.push({ texto: textoParrafo(m[0]), titulo: esTitulo(m[0]) })
  }
  // el ancho útil de la página (entre márgenes), para ver si una imagen se sale
  const pg = etiquetas(xml, 'w:pgSz')[0], mar = etiquetas(xml, 'w:pgMar')[0]
  const w = Number(pg?.attrs['w:w']), l = Number(mar?.attrs['w:left'] ?? 0), r = Number(mar?.attrs['w:right'] ?? 0)
  return { parrafos, tablas, xml, anchoUtilEmu: w ? (w - l - r) * 635 : null }
}

/** Vuelve a abrir el .docx y lo contrasta con lo pedido. Las páginas (que necesitan maquetar) las cuenta servicio.ts con LibreOffice si está. */
export function comprobarDocx(datos: Uint8Array, esperado: Esperado = {}): ReciboDocumento {
  const zip = abrirZip(datos)
  const d = leerDocx(datos)
  const fallos: string[] = [], comprobado: string[] = [], sinComprobar: string[] = []
  comprobado.push(`se abre (${cuenta(d.parrafos.length, 'párrafo', 'párrafos')}, ${cuenta(d.tablas.length, 'tabla', 'tablas')})`)
  const titulos = d.parrafos.filter((p) => p.titulo).map((p) => p.texto)
  const vacios = titulos.filter((t) => !t.trim()).length
  if (vacios) fallos.push(`${cuenta(vacios, 'título vacío', 'títulos vacíos')}`)
  if (esperado.secciones?.length) {
    const s = seccionesQueFaltan(titulos, esperado.secciones)
    for (const f of s.faltan) fallos.push(`falta la sección «${f}»`)
    if (s.desordenadas) fallos.push('las secciones no van en el orden pedido')
    if (!s.faltan.length && !s.desordenadas) comprobado.push(esperado.secciones.length === 1 ? 'la sección pedida está' : `las ${esperado.secciones.length} secciones pedidas están, en orden`)
  }
  const todo = d.parrafos.map((p) => p.texto).join('\n')
  const ms = marcadores(todo)
  if (ms.length) fallos.push(`quedan marcadores sin rellenar: ${ms.map((m) => `«${m}»`).join(', ')}`)
  else comprobado.push('sin marcadores sin rellenar')
  const noEstan = faltan(todo, esperado.contiene)
  for (const t of noEstan) fallos.push(`no aparece «${t}»`)
  if (esperado.contiene?.length && !noEstan.length) comprobado.push(cuenta(esperado.contiene.length, 'texto pedido está', 'textos pedidos están'))
  const img = imagenesDe(zip, 'word/document.xml', d.xml)
  fallos.push(...img.rotas)
  if (esperado.imagenes !== undefined && img.buenas !== esperado.imagenes) fallos.push(`tiene ${cuenta(img.buenas, 'imagen', 'imágenes')} dentro y se pidieron ${esperado.imagenes}`)
  else if (img.buenas) comprobado.push(`${cuenta(img.buenas, 'imagen incrustada', 'imágenes incrustadas')} de verdad`)
  if (d.anchoUtilEmu) {
    const anchas = etiquetas(d.xml, 'wp:extent').filter((e) => Number(attr(e.attrs, 'cx')) > d.anchoUtilEmu! * 1.02).length
    if (anchas) fallos.push(`${cuenta(anchas, 'imagen se sale', 'imágenes se salen')} de los márgenes`)
  }
  return cerrarRecibo({ que: 'Documento', comprobado, fallos, sinComprobar })
}

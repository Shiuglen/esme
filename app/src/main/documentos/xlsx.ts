// Escribir y volver a abrir .xlsx a mano (SpreadsheetML es poco y estable): así Esme controla cada fórmula que escribe y
// guarda junto a ella el valor que ella misma recalculó, para que el fichero se lea bien aunque quien lo abra no recalcule.
// Sin exceljs: menos peso y nada que se interponga entre la fórmula y su comprobación. Puro.
import { colANum, direccion, esError, partirDireccion, recalcular, type Celda, type Libro, type Valor } from './formulas'
import { abrirZip, attr, cerrarZip, desescaparXml, escaparXml, etiquetas, relaciones, textoDe, textos } from './ooxml'
import type { HojaSpec, SpecHoja, ValorCelda } from './tipos'

// Las funciones que Excel guarda con prefijo: sin él, Excel enseña #NAME? aunque la fórmula esté bien escrita.
const FUTURAS = ['CONCAT', 'TEXTJOIN', 'IFS', 'SWITCH', 'XLOOKUP', 'XMATCH', 'MAXIFS', 'MINIFS', 'UNIQUE', 'FILTER', 'SORT', 'SEQUENCE', 'IFNA']
/** Aplica `fn` a lo que está fuera de las comillas de una fórmula. */
const fueraDeComillas = (f: string, fn: (s: string) => string) => f.split(/("(?:[^"]|"")*")/).map((s, i) => i % 2 ? s : fn(s)).join('')
export const paraFichero = (formula: string): string => fueraDeComillas(formula.replace(/^=/, ''),
  (s) => s.replace(new RegExp(`(?<![\\w.])(${FUTURAS.join('|')})\\(`, 'gi'), (_, n: string) => `_xlfn.${n.toUpperCase()}(`))

/** Mueve las referencias relativas de una fórmula (lo que hace Excel al copiarla): las fórmulas compartidas se guardan así. */
export const desplazar = (formula: string, dc: number, df: number): string => fueraDeComillas(formula, (s) =>
  s.replace(/(?<![\w.$])((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])/g,
    (_, hoja: string | undefined, dc$: string, col: string, df$: string, fila: string) => {
      const c = dc$ ? colANum(col) : colANum(col) + dc
      const f = df$ ? Number(fila) : Number(fila) + df
      return `${hoja ?? ''}${dc$}${direccion(c, f).replace(/\d+$/, '')}${df$}${f}`
    }))

type Estilo = { formato?: string; negrita?: boolean }

/** Lo que pide la especificación, celda a celda (sin escribir nada todavía). */
export function libroDeSpec(spec: SpecHoja): { libro: Libro; estilos: Record<string, Record<string, Estilo>>; esperados: Record<string, number | string | boolean> } {
  const libro: Libro = { hojas: {} }
  const estilos: Record<string, Record<string, Estilo>> = {}
  const esperados: Record<string, number | string | boolean> = {}
  for (const h of spec.hojas) {
    const celdas: Record<string, Celda> = {}
    const est: Record<string, Estilo> = {}
    const poner = (dir: string, v: ValorCelda | undefined, formula?: string) => {
      if (formula !== undefined) celdas[dir] = { formula: formula.replace(/^=/, '') }
      else if (typeof v === 'string' && v.startsWith('=') && v.length > 1) celdas[dir] = { formula: v.slice(1) }
      else if (v !== undefined && v !== null && v !== '') celdas[dir] = { valor: v }
      else delete celdas[dir]
    }
    h.filas?.forEach((fila, i) => fila.forEach((v, j) => poner(direccion(j + 1, i + 1), v)))
    if (h.negritaPrimeraFila) for (const dir of Object.keys(celdas)) if (partirDireccion(dir)?.fila === 1) est[dir] = { negrita: true }
    for (const [donde, formato] of Object.entries(h.formatos ?? {})) for (const dir of Object.keys(celdas)) if (casa(donde, dir)) est[dir] = { ...est[dir], formato }
    for (const c of h.celdas ?? []) {
      const dir = c.celda.toUpperCase()
      if (c.formula !== undefined || c.valor !== undefined) poner(dir, c.valor, c.formula)
      if (c.formato || c.negrita) est[dir] = { ...est[dir], ...(c.formato ? { formato: c.formato } : {}), ...(c.negrita ? { negrita: true } : {}) }
      if (c.esperado !== undefined) esperados[`${h.nombre}!${dir}`] = c.esperado
    }
    libro.hojas[h.nombre] = celdas
    estilos[h.nombre] = est
  }
  return { libro, estilos, esperados }
}
/** «B» (columna), «B2» (celda) o «B2:C9» (rango) contra una dirección. */
function casa(donde: string, dir: string): boolean {
  const p = partirDireccion(dir)!
  const d = donde.toUpperCase()
  if (/^[A-Z]+$/.test(d)) return colANum(d) === p.col
  const [a, b = a] = d.split(':').map((x) => partirDireccion(x)!)
  return p.col >= Math.min(a.col, b.col) && p.col <= Math.max(a.col, b.col) && p.fila >= Math.min(a.fila, b.fila) && p.fila <= Math.max(a.fila, b.fila)
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

export function escribirXlsx(spec: SpecHoja): Uint8Array {
  const { libro, estilos } = libroDeSpec(spec)
  const calculado = recalcular(libro)
  // estilos: 0 es el normal; cada combinación de formato y negrita, uno más
  const formatos: string[] = []
  const xfs: Estilo[] = [{}]
  const xfDe = (e?: Estilo): number => {
    if (!e || (!e.formato && !e.negrita)) return 0
    if (e.formato && !formatos.includes(e.formato)) formatos.push(e.formato)
    const i = xfs.findIndex((x) => x.formato === e.formato && !!x.negrita === !!e.negrita)
    return i >= 0 ? i : xfs.push({ formato: e.formato, negrita: !!e.negrita }) - 1
  }
  const hojasXml = spec.hojas.map((h: HojaSpec, n) => {
    const celdas = libro.hojas[h.nombre]
    const porFila = new Map<number, { col: number; dir: string }[]>()
    for (const dir of Object.keys(celdas)) { const p = partirDireccion(dir)!; porFila.set(p.fila, [...(porFila.get(p.fila) ?? []), { col: p.col, dir }]) }
    const filas = [...porFila.keys()].sort((a, b) => a - b).map((f) => `<row r="${f}">${porFila.get(f)!.sort((a, b) => a.col - b.col).map(({ dir }) => {
      const c = celdas[dir]
      const s = xfDe(estilos[h.nombre][dir])
      const sa = s ? ` s="${s}"` : ''
      if (c.formula !== undefined) {
        const r = calculado.get(`${h.nombre}!${dir}`)
        const v = r?.tipo === 'valor' ? r.valor : undefined
        const f = `<f>${escaparXml(paraFichero(c.formula))}</f>`
        if (v === undefined || v === null) return `<c r="${dir}"${sa}>${f}</c>`
        if (esError(v)) return `<c r="${dir}"${sa} t="e">${f}<v>${v.error}</v></c>`
        if (typeof v === 'boolean') return `<c r="${dir}"${sa} t="b">${f}<v>${v ? 1 : 0}</v></c>`
        if (typeof v === 'string') return `<c r="${dir}"${sa} t="str">${f}<v>${escaparXml(v)}</v></c>`
        return `<c r="${dir}"${sa}>${f}<v>${v}</v></c>`
      }
      const v = c.valor
      if (typeof v === 'number') return `<c r="${dir}"${sa}><v>${v}</v></c>`
      if (typeof v === 'boolean') return `<c r="${dir}"${sa} t="b"><v>${v ? 1 : 0}</v></c>`
      return `<c r="${dir}"${sa} t="inlineStr"><is><t xml:space="preserve">${escaparXml(String(v))}</t></is></c>`
    }).join('')}</row>`).join('')
    const fr = h.fijarFilas ?? 0, fc = h.fijarColumnas ?? 0
    const panel = fr || fc
      ? `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${direccion(fc + 1, fr + 1)}" activePane="${fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'}" state="frozen"/>`
      : ''
    const cols = Object.entries(h.anchos ?? {}).map(([c, w]) => [colANum(c), w] as const).sort((a, b) => a[0] - b[0])
      .map(([c, w]) => `<col min="${c}" max="${c}" width="${w}" customWidth="1"/>`).join('')
    return `${XML}<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"${n === 0 ? ' tabSelected="1"' : ''}>${panel}</sheetView></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${filas}</sheetData></worksheet>`
  })
  const estilosXml = `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + (formatos.length ? `<numFmts count="${formatos.length}">${formatos.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escaparXml(f)}"/>`).join('')}</numFmts>` : '')
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.map((x) => {
      const nf = x.formato ? 164 + formatos.indexOf(x.formato) : 0
      return `<xf numFmtId="${nf}" fontId="${x.negrita ? 1 : 0}" fillId="0" borderId="0" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${x.negrita ? ' applyFont="1"' : ''}/>`
    }).join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  const ficheros: Record<string, string> = {
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + spec.hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>',
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    // fullCalcOnLoad: Excel y LibreOffice recalculan al abrir; el valor guardado es el de Esme, por si alguien no lo hace
    'xl/workbook.xml': `${XML}<workbook ${NS}><sheets>${spec.hojas.map((h, i) => `<sheet name="${escaparXml(h.nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + spec.hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${spec.hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': estilosXml,
  }
  hojasXml.forEach((x, i) => { ficheros[`xl/worksheets/sheet${i + 1}.xml`] = x })
  return cerrarZip(ficheros)
}

export type XlsxLeido = {
  libro: Libro
  orden: string[]                          // las hojas en su orden
  guardados: Map<string, Valor>            // «Hoja!A1» → el valor que el fichero trae guardado para una fórmula
  compartidasRaras: string[]               // fórmulas compartidas cuya celda madre no apareció
  paneles: Record<string, { filas: number; columnas: number }>
}

/** Vuelve a abrir un .xlsx (el de Esme o cualquiera): valores, fórmulas (también las compartidas) y lo que guardó. */
export function leerXlsx(datos: Uint8Array): XlsxLeido {
  const zip = abrirZip(datos)
  const wb = textoDe(zip, 'xl/workbook.xml')
  if (wb === null) throw new Error('no es una hoja de cálculo (le falta xl/workbook.xml)')
  const rels = relaciones(zip, 'xl/workbook.xml')
  const compartidas = etiquetas(textoDe(zip, 'xl/sharedStrings.xml') ?? '', 'si').map((si) => textos(si.dentro.replace(/<(\w+:)?rPh\b[\s\S]*?<\/(\w+:)?rPh>/g, '')))
  const out: XlsxLeido = { libro: { hojas: {} }, orden: [], guardados: new Map(), compartidasRaras: [], paneles: {} }
  for (const s of etiquetas(wb, 'sheet')) {
    const nombre = s.attrs.name
    const destino = rels.get(attr(s.attrs, 'id') ?? '')?.destino
    const xml = destino ? textoDe(zip, destino) : null
    if (!nombre || xml === null) continue
    const celdas: Record<string, Celda> = {}
    const madres = new Map<string, { formula: string; col: number; fila: number }>()
    for (const c of etiquetas(xml, 'c')) {
      const dir = c.attrs.r?.toUpperCase()
      if (!dir) continue
      const t = c.attrs.t ?? 'n'
      const fs = etiquetas(c.dentro, 'f')[0]
      const vTexto = etiquetas(c.dentro, 'v')[0]?.dentro
      const v = vTexto === undefined ? undefined : desescaparXml(vTexto)
      let valor: Valor | undefined
      if (t === 'inlineStr') valor = textos(etiquetas(c.dentro, 'is')[0]?.dentro ?? '')
      else if (v === undefined) valor = undefined
      else if (t === 's') valor = compartidas[Number(v)] ?? ''
      else if (t === 'b') valor = v === '1'
      else if (t === 'e') valor = { error: v as never }
      else if (t === 'str') valor = v
      else valor = Number(v)
      if (fs) {
        let formula = desescaparXml(fs.dentro)
        const p = partirDireccion(dir)!
        if (fs.attrs.t === 'shared' && fs.attrs.si !== undefined) {
          if (formula) madres.set(fs.attrs.si, { formula, col: p.col, fila: p.fila })
          else {
            const m = madres.get(fs.attrs.si)
            if (!m) { out.compartidasRaras.push(`${nombre}!${dir}`); continue }
            formula = desplazar(m.formula, p.col - m.col, p.fila - m.fila)
          }
        }
        if (formula) {
          celdas[dir] = { formula }
          if (valor !== undefined) out.guardados.set(`${nombre}!${dir}`, valor)
          continue
        }
      }
      if (valor !== undefined && valor !== '') celdas[dir] = { valor }
    }
    const panel = etiquetas(xml, 'pane').find((p) => p.attrs.state === 'frozen')
    out.paneles[nombre] = { filas: Number(panel?.attrs.ySplit ?? 0), columnas: Number(panel?.attrs.xSplit ?? 0) }
    out.libro.hojas[nombre] = celdas
    out.orden.push(nombre)
  }
  if (!out.orden.length) throw new Error('la hoja de cálculo no tiene hojas que se puedan leer')
  return out
}

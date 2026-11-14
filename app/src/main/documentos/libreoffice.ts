// LibreOffice, si está en el ordenador: un segundo par de ojos que no es Esme. Recalcula la hoja por su cuenta (se le
// quitan antes los valores que guardó Esme, o enseñaría esos) y maqueta documentos y presentaciones a PDF para contar
// las páginas. Si no está, no pasa nada: el recibo lo dice y sigue con lo que Esme comprobó sola.
// Con su propio perfil en una carpeta temporal, para no chocar con un LibreOffice que la persona tenga abierto.
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { esError, igualQue, partirDireccion, type Valor } from './formulas'
import { abrirZip, cerrarZip, etiquetas, relaciones, textoDe } from './ooxml'
import { partirCsv } from './leer'

export type Correr = (orden: string, args: string[], o: { timeoutMs: number }) => Promise<{ codigo: number | null }>

const SITIOS: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ['/Applications/LibreOffice.app/Contents/MacOS/soffice'],
  win32: ['C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'],
  linux: ['/usr/bin/soffice', '/usr/local/bin/soffice', '/opt/libreoffice/program/soffice', '/snap/bin/libreoffice'],
}
/** Dónde está `soffice`, o null. Mira el PATH y los sitios de siempre de cada sistema. */
export function buscarSoffice(o: { path?: string; plataforma?: NodeJS.Platform; existe?: (p: string) => boolean } = {}): string | null {
  const existe = o.existe ?? existsSync
  const plataforma = o.plataforma ?? process.platform
  const nombre = plataforma === 'win32' ? 'soffice.exe' : 'soffice'
  for (const d of (o.path ?? process.env.PATH ?? '').split(plataforma === 'win32' ? ';' : delimiter).filter(Boolean)) {
    const p = join(d, nombre)
    if (existe(p)) return p
  }
  return (SITIOS[plataforma] ?? []).find(existe) ?? null
}

const argsBase = (dir: string) => ['--headless', '--norestore', '--nologo', `-env:UserInstallation=${pathToFileURL(join(dir, 'perfil')).href}`]
const CSV_TODAS = 'csv:Text - txt - csv (StarCalc):44,34,UTF8,1,,0,false,true,false,false,false,-1'   // todas las hojas, valores sin formato

/** La hoja sin los valores guardados de sus fórmulas: así LibreOffice tiene que calcularlas él. */
export function sinValoresGuardados(datos: Uint8Array): Uint8Array {
  const zip = abrirZip(datos)
  const wb = textoDe(zip, 'xl/workbook.xml') ?? ''
  const rels = relaciones(zip, 'xl/workbook.xml')
  for (const s of etiquetas(wb, 'sheet')) {
    const ruta = rels.get(s.attrs['r:id'] ?? '')?.destino
    const xml = ruta ? textoDe(zip, ruta) : null
    if (!ruta || xml === null) continue
    const limpio = xml.replace(/<c\b([^>]*?)>(\s*<f\b[\s\S]*?)<\/c>/g, (_, attrs: string, dentro: string) =>
      `<c${attrs.replace(/\s+t="(str|e|b|n)"/, '')}>${dentro.replace(/<v>[\s\S]*?<\/v>/, '')}</c>`)
    zip[ruta] = new TextEncoder().encode(limpio)
  }
  return cerrarZip(zip)
}

/** El valor de un CSV de LibreOffice como Valor. */
const valorCsv = (s: string): Valor => s === '' ? null : s === 'TRUE' ? true : s === 'FALSE' ? false : /^-?(\d+\.?\d*|\.\d+)(E[+-]?\d+)?$/i.test(s) ? Number(s) : s

/** Recalcula con LibreOffice y compara celda a celda con lo que recalculó Esme. */
export async function cruzarHoja(o: { datos: Uint8Array; recalculado: Map<string, Valor>; orden: string[]; soffice: string; correr: Correr; dir: string }):
  Promise<{ estado: 'cruzado' | 'fallo'; discrepancias: string[]; motivo?: string }> {
  await mkdir(o.dir, { recursive: true })
  const fichero = join(o.dir, 'cruce.xlsx')
  await writeFile(fichero, sinValoresGuardados(o.datos))
  const r = await o.correr(o.soffice, [...argsBase(o.dir), '--convert-to', CSV_TODAS, '--outdir', join(o.dir, 'csv'), fichero], { timeoutMs: 90_000 })
  if (r.codigo !== 0) return { estado: 'fallo', discrepancias: [], motivo: `LibreOffice acabó con código ${r.codigo}` }
  const discrepancias: string[] = []
  let cruzadas = 0
  for (const hoja of o.orden) {
    const csv = await readFile(join(o.dir, 'csv', `cruce-${hoja}.csv`), 'utf8').catch(() => null)
    if (csv === null) continue
    const filas = partirCsv(csv, ',')
    for (const [clave, v] of o.recalculado) {
      if (!clave.startsWith(hoja + '!')) continue
      const p = partirDireccion(clave.slice(hoja.length + 1))!
      const suyo = valorCsv(filas[p.fila - 1]?.[p.col - 1] ?? '')
      cruzadas++
      const igual = esError(v) ? typeof suyo === 'string' && (suyo === v.error || suyo.startsWith('Err:')) : igualQue(suyo, v as never) || (v === null && suyo === null) || (v === '' && suyo === null)
      if (!igual) discrepancias.push(`${clave}: Esme da ${esError(v) ? v.error : String(v)} y LibreOffice ${suyo === null ? '(vacía)' : String(suyo)}`)
    }
  }
  if (!cruzadas && o.recalculado.size) return { estado: 'fallo', discrepancias: [], motivo: 'LibreOffice no devolvió las hojas' }
  return { estado: 'cruzado', discrepancias }
}

/** Las páginas del documento maquetado por LibreOffice (a PDF), o null si no se pudo. */
export async function contarPaginas(o: { datos: Uint8Array; extension: 'docx' | 'pptx'; soffice: string; correr: Correr; dir: string }): Promise<number | null> {
  await mkdir(o.dir, { recursive: true })
  const fichero = join(o.dir, `paginas.${o.extension}`)
  await writeFile(fichero, o.datos)
  const r = await o.correr(o.soffice, [...argsBase(o.dir), '--convert-to', 'pdf', '--outdir', join(o.dir, 'pdf'), fichero], { timeoutMs: 120_000 })
  if (r.codigo !== 0) return null
  const pdf = await readFile(join(o.dir, 'pdf', 'paginas.pdf'), 'latin1').catch(() => null)
  return pdf === null ? null : (pdf.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length
}

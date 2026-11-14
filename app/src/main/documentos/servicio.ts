// Crear, leer y comprobar documentos en disco. Cada creación se vuelve a leer DESDE EL DISCO antes de dar su recibo: lo
// que se comprueba es el fichero que recibe la persona, no lo que Esme creía haber escrito.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { crearDocx, comprobarDocx, type LeerImagen } from './docx'
import { esquemaDocumento, esquemaEsperado, esquemaHoja, esquemaPresentacion } from './esquemas'
import { comprobarHoja } from './hoja-recibo'
import { contarPaginas, cruzarHoja, buscarSoffice, type Correr } from './libreoffice'
import { leerDocumento } from './leer'
import { comprobarPptx, crearPptx } from './pptx'
import { ampliarRecibo, cuenta } from './recibo'
import type { Esperado, ReciboDocumento, ResultadoComprobar, ResultadoCrear, ResultadoLeer, SpecDocumento, SpecHoja, SpecPresentacion, TipoDocumento } from './tipos'
import { escribirXlsx, leerXlsx, libroDeSpec } from './xlsx'

export type DepsDocumentos = {
  soffice?: () => string | null        // dónde está LibreOffice; de serie, se busca
  correr?: Correr                      // cómo se lanza; sin él, no se cruza con LibreOffice
  leerImagen?: LeerImagen              // de serie, del disco, relativa a la carpeta del documento
}

const MAX_BYTES = 50 * 1024 * 1024
const errorDe = (e: unknown) => e instanceof Error ? e.message : String(e)
const zodError = (e: { issues: { path: PropertyKey[]; message: string }[] }) =>
  e.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'spec'}: ${i.message}`).join('; ')

/** Lo que se pidió en la propia especificación (secciones, imágenes, valores esperados), sumado a lo que se pase aparte. */
export function esperadoDeSpec(tipo: TipoDocumento, spec: SpecDocumento | SpecHoja | SpecPresentacion): Esperado & { notas?: number } {
  if (tipo === 'xlsx') return { celdas: libroDeSpec(spec as SpecHoja).esperados }
  if (tipo === 'docx') {
    const s = spec as SpecDocumento
    const titulos = s.bloques.flatMap((b) => b.tipo === 'titulo' ? [b.texto] : [])
    return { secciones: titulos, imagenes: s.bloques.filter((b) => b.tipo === 'imagen').length }
  }
  const s = spec as SpecPresentacion
  return { diapositivas: s.diapositivas.length, secciones: s.diapositivas.flatMap((d) => d.titulo ? [d.titulo] : []),
    imagenes: s.diapositivas.filter((d) => d.imagen).length, notas: s.diapositivas.filter((d) => d.notas?.trim()).length }
}
const juntar = (a: Esperado & { notas?: number }, b: Esperado = {}): Esperado & { notas?: number } =>
  ({ ...a, ...b, ...(a.celdas || b.celdas ? { celdas: { ...a.celdas, ...b.celdas } } : {}) })

export class ServicioDocumentos {
  constructor(private d: DepsDocumentos = {}) {}

  /** `leerImagen`: de dónde salen las imágenes (las herramientas de la IA pasan la jaula de la copia). */
  async crear(p: { tipo: TipoDocumento; spec: unknown; ruta: string; esperado?: unknown }, o: { leerImagen?: LeerImagen } = {}): Promise<ResultadoCrear> {
    if (!['docx', 'xlsx', 'pptx'].includes(p.tipo)) return { ok: false, error: 'el tipo es docx, xlsx o pptx' }
    if (typeof p.ruta !== 'string' || !isAbsolute(p.ruta)) return { ok: false, error: 'la ruta tiene que ser absoluta' }
    if (extname(p.ruta).toLowerCase() !== '.' + p.tipo) return { ok: false, error: `la ruta tiene que acabar en .${p.tipo}` }
    const esquema = p.tipo === 'docx' ? esquemaDocumento : p.tipo === 'xlsx' ? esquemaHoja : esquemaPresentacion
    const spec = esquema.safeParse(p.spec)
    if (!spec.success) return { ok: false, error: `la especificación no vale: ${zodError(spec.error)}` }
    const esperado = esquemaEsperado.safeParse(p.esperado ?? {})
    if (!esperado.success) return { ok: false, error: `lo esperado no vale: ${zodError(esperado.error)}` }
    const base = dirname(p.ruta)
    const leer: LeerImagen = o.leerImagen ?? this.d.leerImagen ?? (async (r) => readFile(isAbsolute(r) ? r : resolve(base, r)))
    let datos: Uint8Array
    try {
      datos = p.tipo === 'xlsx' ? escribirXlsx(spec.data as SpecHoja)
        : p.tipo === 'docx' ? await crearDocx(spec.data as SpecDocumento, leer)
          : await crearPptx(spec.data as SpecPresentacion, leer)
      await mkdir(base, { recursive: true })
      await writeFile(p.ruta, datos)
    } catch (e) { return { ok: false, error: `no se pudo crear: ${errorDe(e)}` } }
    const r = await this.comprobar(p.ruta, juntar(esperadoDeSpec(p.tipo, spec.data as never), esperado.data))
    return r.ok ? { ok: true, ruta: p.ruta, bytes: datos.length, recibo: r.recibo } : { ok: false, error: r.error }
  }

  async leer(ruta: unknown): Promise<ResultadoLeer> {
    if (typeof ruta !== 'string' || !isAbsolute(ruta)) return { ok: false, error: 'la ruta tiene que ser absoluta' }
    try {
      const datos = await readFile(ruta)
      if (datos.length > MAX_BYTES) return { ok: false, error: 'el fichero pasa de 50 MB' }
      return { ok: true, lectura: leerDocumento(ruta, datos) }
    } catch (e) { return { ok: false, error: errorDe(e) } }
  }

  /** Vuelve a abrir el fichero y lo contrasta con lo esperado; si hay LibreOffice, cruza la hoja o cuenta las páginas. */
  async comprobar(ruta: unknown, esperadoCrudo?: unknown): Promise<ResultadoComprobar> {
    if (typeof ruta !== 'string' || !isAbsolute(ruta)) return { ok: false, error: 'la ruta tiene que ser absoluta' }
    const e = esquemaEsperado.extend({ notas: esquemaEsperado.shape.imagenes }).safeParse(esperadoCrudo ?? {})
    if (!e.success) return { ok: false, error: `lo esperado no vale: ${zodError(e.error)}` }
    const esperado = e.data
    const ext = extname(ruta).toLowerCase().slice(1)
    let datos: Uint8Array
    try { datos = await readFile(ruta) } catch (x) { return { ok: false, error: errorDe(x) } }
    const soffice = this.d.correr ? (this.d.soffice ?? (() => buscarSoffice()))() : null
    const temporal = async <T>(fn: (dir: string) => Promise<T>): Promise<T> => {
      const dir = await mkdtemp(join(tmpdir(), 'esme-documentos-'))
      try { return await fn(dir) } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}) }
    }
    try {
      if (ext === 'xlsx' || ext === 'xlsm') {
        const leido = leerXlsx(datos)
        const h = comprobarHoja(leido, esperado)
        const que = `Hoja de cálculo (${cuenta(leido.orden.length, 'hoja', 'hojas')})`
        const { recalculado, ...base } = h
        const recibo = base as ReciboDocumento
        if (!recalculado.size) return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'no-hacia-falta' }) }
        if (!soffice || !this.d.correr) return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'no-instalado' }) }
        const c = await temporal((dir) => cruzarHoja({ datos, recalculado, orden: leido.orden, soffice, correr: this.d.correr!, dir }))
        if (c.estado === 'fallo') return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'fallo' }) }
        return { ok: true, recibo: ampliarRecibo(recibo, que, {
          libreoffice: 'cruzado',
          ...(c.discrepancias.length ? { fallos: c.discrepancias } : { comprobado: ['LibreOffice recalcula lo mismo'] }),
        }) }
      }
      if (ext !== 'docx' && ext !== 'pptx') return { ok: false, error: `no sé comprobar ficheros .${ext} (sí .docx, .xlsx y .pptx)` }
      const recibo = ext === 'docx' ? comprobarDocx(datos, esperado) : comprobarPptx(datos, esperado)
      const que = ext === 'docx' ? 'Documento' : 'Presentación'
      if (esperado.paginas === undefined) return { ok: true, recibo }
      if (!soffice || !this.d.correr) return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'no-instalado', sinComprobar: ['las páginas (sin LibreOffice en este ordenador no se maquetan)'] }) }
      const n = await temporal((dir) => contarPaginas({ datos, extension: ext, soffice, correr: this.d.correr!, dir }))
      if (n === null) return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'fallo', sinComprobar: ['las páginas (LibreOffice no pudo maquetarlo)'] }) }
      return { ok: true, recibo: ampliarRecibo(recibo, que, { libreoffice: 'cruzado',
        ...(n === esperado.paginas ? { comprobado: [`${cuenta(n, 'página', 'páginas')}, maquetado por LibreOffice`] } : { fallos: [`tiene ${cuenta(n, 'página', 'páginas')} y se pidieron ${esperado.paginas}`] }) }) }
    } catch (x) { return { ok: false, error: errorDe(x) } }
  }
}

// El escritorio aislado conectado con Electron: window.daimon.escritorio y la herramienta usar_escritorio para las
// tareas del motor propio. La IA que maneja es una de las de la persona que ve imágenes (de cualquier proveedor), y el
// juez, una de OTRA empresa que también las vea (elegirJuez de medios/matriz.ts). Si hay tesseract, además se lee el
// texto de la pantalla. En reposo no hay nada abierto: cada escritorio se abre al usarlo y se cierra solo.
import { app, BrowserWindow, ipcMain } from 'electron'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { ToolSet } from 'ai'
import { tallerParaProyectos } from '../ipc-taller'
import { catalogoProveedores, precioDe } from '../ipc-proveedores'
import { keys } from '../keys'
import { elegirJuez, empresaDe } from '../medios/matriz'
import { modeloDeId } from '../motor-propio/modelos'
import { herramientaEscritorio, pideEscritorio } from './herramienta'
import { juzgarPantalla } from './juez'
import { buscarPrograma, disponible, PantallaXvfb } from './pantalla'
import { proponerConModelo } from './propuesta'
import { ServicioEscritorio, type ModeloEscritorio } from './servicio'
import type { ClasePermiso, PreferenciasEscritorio } from './tipos'

const DIAS_CAPTURAS = 7
const raiz = () => join(app.getPath('userData'), 'escritorio')
const fichero = () => join(app.getPath('userData'), 'escritorio.json')
const DE_SERIE: PreferenciasEscritorio = { enTareas: false, programas: [] }
let preferencias: PreferenciasEscritorio = { ...DE_SERIE }
async function leerPreferencias(): Promise<PreferenciasEscritorio> {
  try {
    const j = JSON.parse(await readFile(fichero(), 'utf8'))
    return { enTareas: j?.enTareas === true, programas: Array.isArray(j?.programas) ? j.programas.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [] }
  } catch { return { ...DE_SERIE } }
}
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

/** Las claves del llavero: solo para no teclearlas nunca. No salen de aquí. */
const secretos = () => keys.guardadas().flatMap((id) => { try { const v = keys.get(id as never); return v ? [v] : [] } catch { return [] } })

/** Las IAs de la persona, y cuáles ven imágenes (según el catálogo). */
async function modelosConVista(): Promise<{ modelos: { id: string; nombre: string }[]; ve: (id: string) => boolean | undefined }> {
  const [modelos, catalogo] = await Promise.all([tallerParaProyectos.modelos().catch(() => [] as { id: string; nombre: string }[]), catalogoProveedores().catch(() => [])])
  const ve = new Map<string, boolean>()
  for (const p of catalogo) for (const m of p.modelos) ve.set(`${p.id}/${m.id}`, m.modalidades.includes('image'))
  return { modelos, ve: (id) => ve.get(id) }
}
const precioDeId = (id: string) => { const { proveedor, modelo } = modeloDeId(id); const c = precioDe(proveedor, modelo)?.coste; return c ? { entrada: c.entrada, salida: c.salida } : undefined }
const nombreDeId = (id: string) => { const { proveedor, modelo } = modeloDeId(id); return `${proveedor} · ${modelo}` }

/** tesseract, si está: lee el texto de una captura. */
function lectorTesseract(): ((png: Uint8Array) => Promise<string>) | null {
  const bin = buscarPrograma('tesseract')
  if (!bin) return null
  return (png) => new Promise((ok) => {
    const p = execFile(bin, ['stdin', 'stdout'], { timeout: 20_000, maxBuffer: 4 << 20 }, (_e, so) => ok(String(so ?? '')))
    p.stdin?.end(Buffer.from(png))
  })
}

let servicio: ServicioEscritorio | null = null
function elServicio(): ServicioEscritorio {
  servicio ??= new ServicioEscritorio({
    disponible: () => disponible(),
    abrirPantalla: () => PantallaXvfb.abrir({ arbol: (() => { const d = disponible(); return d.ok && d.arbol })() }),
    secretos,
    programas: () => preferencias.programas,
    modelo: async (id): Promise<ModeloEscritorio | null> => {
      const { modelos, ve } = await modelosConVista()
      const m = (id ? modelos.find((x) => x.id === id) : undefined) ?? modelos.find((x) => ve(x.id) === true)
      if (!m) return null
      const precio = precioDeId(m.id)
      return { proponer: proponerConModelo(tallerParaProyectos.hacerModelo(m.id)), nombre: nombreDeId(m.id), empresa: empresaDe(m.id), ...(precio ? { precio } : {}) }
    },
    juez: async (empresa) => {
      const { modelos, ve } = await modelosConVista()
      const j = elegirJuez(modelos, empresa, ve)
      if (!j) return null
      const nombre = nombreDeId(j.id), modelo = tallerParaProyectos.hacerModelo(j.id), precio = precioDeId(j.id)
      return { nombre, ...(precio ? { precio } : {}), juzgar: (png, objetivo, señal) => juzgarPantalla({ juez: { modelo, nombre }, png, objetivo, ...(señal ? { abortSignal: señal } : {}) }) }
    },
    leerTexto: lectorTesseract(),
    guardarCaptura: (sha, png) => {
      if (!/^[0-9a-f]{64}$/.test(sha)) return
      const dir = join(raiz(), 'capturas')
      void mkdir(dir, { recursive: true }).then(() => writeFile(join(dir, `${sha}.png`), png, { flag: 'wx' })).catch(() => {})
    },
    guardarRastro: (id, datos) => {
      const dir = join(raiz(), 'rastros')
      void mkdir(dir, { recursive: true }).then(() => writeFile(join(dir, `${id}-${Date.now()}.json`), JSON.stringify(datos, null, 1))).catch(() => {})
    },
    alPaso: (a) => emitir('escritorio:paso', a),
  })
  return servicio
}

async function podarCapturas() {
  const dir = join(raiz(), 'capturas')
  const limite = Date.now() - DIAS_CAPTURAS * 86_400_000
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    const r = join(dir, f)
    if (((await stat(r).catch(() => null))?.mtimeMs ?? Infinity) < limite) await unlink(r).catch(() => {})
  }
}

/** El texto de la tarea que trabaja en esa copia (para ver si pide el escritorio). */
function textoDeLaTarea(cwd: string): string {
  const t = tallerParaProyectos.taller()?.lista().find((x) => x.copia && (cwd === x.copia.ruta || cwd.startsWith(x.copia.ruta + sep)))
  return t ? `${t.titulo}\n${t.texto}` : ''
}

/** Para las tareas del motor propio: si la tarea lo pide o la persona lo encendió (y si hay escritorio aislado aquí).
 *  Cada tarea, su escritorio; si la tarea lo pidió, cuenta como declarado; si no, la primera acción pide permiso. */
export function herramientasDeEscritorio(o: { cwd: string; pedirPermiso(p: { titulo: string; clase: 'read' | 'search' | 'edit' | 'execute' }): Promise<boolean> }): ToolSet {
  const texto = textoDeLaTarea(o.cwd)
  const pide = pideEscritorio(texto)
  if (!preferencias.enTareas && !pide) return {}
  if (!disponible().ok) return {}
  const id = `tarea-${createHash('sha256').update(o.cwd).digest('hex').slice(0, 12)}`
  return herramientaEscritorio({ usar: (e, señal) => elServicio().usar({ ...e, id, declarada: pide }, (c) => o.pedirPermiso({ titulo: c.motivo, clase: 'execute' }), señal) })
}

const error = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })
const obj = (p: unknown) => (p && typeof p === 'object' ? p as Record<string, unknown> : {})
const idValido = (id: unknown) => (typeof id === 'string' && /^[\w-]{1,64}$/.test(id) ? id : '')
const cadenas = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string').slice(0, 20) : undefined)

export function registerEscritorio(): void {
  void leerPreferencias().then((p) => { preferencias = p })
  setTimeout(() => { void podarCapturas() }, 60_000).unref?.()
  app.on('will-quit', () => { void servicio?.cerrarTodo() })
  ipcMain.handle('escritorio:disponible', () => disponible())
  // Desde la ventana, la persona abre el escritorio (cuenta como declarado); un programa fuera de la lista, con «confirmado»
  ipcMain.handle('escritorio:abrir', async (_e, p: unknown) => {
    const q = obj(p)
    try {
      return await elServicio().abrir({ ...(typeof q.programa === 'string' ? { programa: q.programa } : {}), ...(cadenas(q.args) ? { args: cadenas(q.args) } : {}) }, async () => q.confirmado === true)
    } catch (e) { return error(e) }
  })
  ipcMain.handle('escritorio:captura', async (_e, id: unknown) => elServicio().captura(idValido(id)))
  ipcMain.handle('escritorio:accion', async (_e, id: unknown, a: unknown, o: unknown) => {
    try { return await elServicio().accion(idValido(id), a, async () => obj(o).confirmado === true) } catch (e) { return error(e) }
  })
  ipcMain.handle('escritorio:usar', async (_e, p: unknown) => {
    const q = obj(p)
    const permitir = new Set<ClasePermiso>(['escritorio', ...((cadenas(q.permitir) ?? []) as ClasePermiso[])])
    try {
      return await elServicio().usar({
        objetivo: String(q.objetivo ?? ''),
        ...(typeof q.texto === 'string' && q.texto.trim() ? { texto: q.texto } : {}),
        ...(idValido(q.id) ? { id: idValido(q.id) } : {}),
        ...(typeof q.maxPasos === 'number' ? { maxPasos: q.maxPasos } : {}),
        ...(typeof q.modelo === 'string' ? { modelo: q.modelo } : {}),
        ...(typeof q.programa === 'string' ? { programa: q.programa } : {}),
        ...(cadenas(q.args) ? { args: cadenas(q.args) } : {}),
        declarada: true,
      }, async (c) => permitir.has(c.clase))
    } catch (e) { return error(e) }
  })
  ipcMain.handle('escritorio:rastro', (_e, id: unknown) => elServicio().rastro(idValido(id)))
  ipcMain.handle('escritorio:cerrar', (_e, id: unknown) => elServicio().cerrar(idValido(id)))
  ipcMain.handle('escritorio:preferencias', async () => (preferencias = await leerPreferencias()))
  ipcMain.handle('escritorio:ajustar', async (_e, c: unknown) => {
    const q = obj(c)
    if (typeof q.enTareas === 'boolean') preferencias = { ...preferencias, enTareas: q.enTareas }
    if (Array.isArray(q.programas)) preferencias = { ...preferencias, programas: (cadenas(q.programas) ?? []).map((x) => x.trim()).filter(Boolean) }
    await writeFile(fichero(), JSON.stringify(preferencias, null, 2)).catch(() => {})
    return preferencias
  })
}

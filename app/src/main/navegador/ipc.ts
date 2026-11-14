// El navegador de verdad conectado con Electron: las sesiones (una por tarea, una para la conversación y una para la
// ventana), window.daimon.navegador, y las herramientas para la conversación y para las tareas del motor propio.
//
// En reposo no hay nada abierto: cada sesión se crea al usarla y se cierra sola a los 10 minutos sin uso (guardando su
// rastro). Las capturas se guardan por su huella (así cualquiera puede recalcularla) y se borran a los 7 días.
import { app, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { ToolSet } from 'ai'
import { tallerParaProyectos } from '../ipc-taller'
import { precioDe } from '../ipc-proveedores'
import { keys } from '../keys'
import { modeloDeId } from '../motor-propio/modelos'
import { decisorConModelo, elegirModeloDecisor, grandeConModelo, type Decisor, type Escritor } from './decisor'
import { herramientasNavegador, pideNavegador, type ManosNavegador } from './herramientas'
import { navegacionElectron } from './pestana-electron'
import { SesionNavegador } from './sesion'
import type { AccionNavegador, Consecuencia, ObjetivoPagina, PreferenciasNavegador, RespuestaActuar, RespuestaFoto } from './tipos'

const MS_SIN_USO = 10 * 60_000
const DIAS_CAPTURAS = 7
const raiz = () => join(app.getPath('userData'), 'navegador')
const fichero = () => join(app.getPath('userData'), 'navegador.json')
const DE_SERIE: PreferenciasNavegador = { enConversacion: false, enTareas: false, usarMiSesion: false }
let preferencias: PreferenciasNavegador = { ...DE_SERIE }
async function leerPreferencias(): Promise<PreferenciasNavegador> {
  try {
    const j = JSON.parse(await readFile(fichero(), 'utf8'))
    return { enConversacion: j?.enConversacion === true, enTareas: j?.enTareas === true, usarMiSesion: j?.usarMiSesion === true }
  } catch { return { ...DE_SERIE } }
}

/** Las claves del llavero: solo para comprobar que la IA no las teclea en una página. Nunca salen de aquí. */
const secretos = () => keys.guardadas().flatMap((id) => { try { const v = keys.get(id as never); return v ? [v] : [] } catch { return [] } })
const guardarCaptura = (sha: string, png: Uint8Array) => {
  const dir = join(raiz(), 'capturas')
  void mkdir(dir, { recursive: true }).then(() => writeFile(join(dir, `${sha}.png`), png, { flag: 'wx' })).catch(() => {})
}

const sesiones = new Map<string, { s: SesionNavegador; uso: number }>()
let reloj: NodeJS.Timeout | null = null
/** La sesión con ese nombre (se crea al usarla). Aislada en su partición salvo que tú permitas usar tu sesión. */
function sesion(id: string, carpeta?: string): SesionNavegador {
  let x = sesiones.get(id)
  if (!x) {
    const aislada = !preferencias.usarMiSesion
    x = { s: new SesionNavegador(id, aislada, { navegacion: navegacionElectron({ id, aislada }), ...(carpeta ? { carpeta } : {}), secretos, guardarCaptura }), uso: Date.now() }
    sesiones.set(id, x)
    reloj ??= setInterval(() => { for (const [k, v] of sesiones) if (Date.now() - v.uso > MS_SIN_USO) void cerrarSesion(k) }, 60_000)
    reloj.unref?.()
  }
  x.uso = Date.now()
  return x.s
}
async function cerrarSesion(id: string): Promise<void> {
  const x = sesiones.get(id)
  if (!x) return
  sesiones.delete(id)
  if (!sesiones.size && reloj) { clearInterval(reloj); reloj = null }
  const pasos = x.s.rastro.pasos
  if (pasos.length) {
    const dir = join(raiz(), 'rastros')
    await mkdir(dir, { recursive: true }).then(() => writeFile(join(dir, `${id}-${Date.now()}.json`), JSON.stringify({ pasos, recibo: x.s.recibo() }, null, 1))).catch(() => {})
  }
  await x.s.cerrar()
}
async function podarCapturas() {
  const dir = join(raiz(), 'capturas')
  const limite = Date.now() - DIAS_CAPTURAS * 86_400_000
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    const r = join(dir, f)
    if (((await stat(r).catch(() => null))?.mtimeMs ?? Infinity) < limite) await unlink(r).catch(() => {})
  }
}

/** El decisor barato y el modelo grande, de entre las IAs con sitio de la persona (sin atarse a ninguna). */
async function decisores(): Promise<{ decisor: Decisor; grande: Decisor & Escritor } | null> {
  const modelos = await tallerParaProyectos.modelos().catch(() => [] as { id: string; nombre: string }[])
  const precio = (id: string) => { const { proveedor, modelo } = modeloDeId(id); const c = precioDe(proveedor, modelo)?.coste; return c ? c.entrada + c.salida : undefined }
  const barato = elegirModeloDecisor(modelos, precio)
  if (!barato) return null
  const grande = modelos.find((m) => m.id !== barato.id) ?? barato
  return { decisor: decisorConModelo(tallerParaProyectos.hacerModelo(barato.id), barato.nombre), grande: grandeConModelo(tallerParaProyectos.hacerModelo(grande.id), grande.nombre) }
}

/** El texto de la tarea que trabaja en esa copia (para ver si navega). */
function textoDeLaTarea(cwd: string): string {
  const t = tallerParaProyectos.taller()?.lista().find((x) => x.copia && (cwd === x.copia.ruta || cwd.startsWith(x.copia.ruta + sep)))
  return t ? `${t.titulo}\n${t.texto}` : ''
}

/** Para las tareas del motor propio: si la tarea navega o la persona las encendió. Cada tarea, su sesión aislada; las
 *  descargas, a su copia; lo que tiene consecuencias, al permiso de la tarea («te necesita»). */
export function herramientasDeNavegador(o: { cwd: string; pedirPermiso(p: { titulo: string; clase: 'read' | 'search' | 'edit' | 'execute' }): Promise<boolean> }): ToolSet {
  if (!preferencias.enTareas && !pideNavegador(textoDeLaTarea(o.cwd))) return {}
  const id = `tarea-${createHash('sha256').update(o.cwd).digest('hex').slice(0, 12)}`
  return herramientasNavegador({ sesion: async () => sesion(id, o.cwd), pedirPermiso: (c) => o.pedirPermiso({ titulo: c.motivo, clase: 'execute' }), decisores })
}

/** Para la conversación: ¿viajan? (si las encendiste o si tu último mensaje navega) */
export const navegadorViaja = (ultimoMensaje: string): boolean => preferencias.enConversacion || pideNavegador(ultimoMensaje)
/** Las manos de la conversación (el permiso lo pone el guardián de la conversación). */
export const manosNavegadorChat = (): Omit<ManosNavegador, 'pedirPermiso'> => ({ sesion: async () => sesion('conversacion', app.getPath('downloads')), decisores })

const error = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })
const obj = (p: unknown) => (p && typeof p === 'object' ? p as Record<string, unknown> : {})
const nombreSesion = (p: Record<string, unknown>) => (typeof p.sesion === 'string' && /^[\w-]{1,64}$/.test(p.sesion) ? p.sesion : 'ventana')

export function registerNavegadorVerdad(): void {
  void leerPreferencias().then((p) => { preferencias = p })
  setTimeout(() => { void podarCapturas() }, 60_000).unref?.()
  ipcMain.handle('navegador:abrir', async (_e, p: unknown): Promise<RespuestaFoto> => {
    const q = obj(p)
    try {
      const s = sesion(nombreSesion(q), app.getPath('downloads'))
      const f = await s.abrir(String(q.url ?? ''), { nueva: q.nueva === true })
      return { ok: true, texto: f.texto, url: f.url, titulo: f.titulo, pestana: s.vista().pestanas.find((x) => x.activa)?.id ?? '' }
    } catch (e) { return error(e) }
  })
  ipcMain.handle('navegador:foto', async (_e, p: unknown): Promise<RespuestaFoto> => {
    const q = obj(p)
    try {
      const r = await sesion(nombreSesion(q)).foto({ todo: q.todo === true, captura: q.captura === true })
      return { ok: true, texto: r.foto.texto, url: r.foto.url, titulo: r.foto.titulo, pestana: r.pestana, ...(r.captura ? { captura: { base64: Buffer.from(r.captura.png).toString('base64'), sha256: r.captura.sha256 } } : {}) }
    } catch (e) { return error(e) }
  })
  // Desde la ventana, lo que tiene consecuencias solo se hace con «confirmado»: sin él, vuelve «te necesita».
  ipcMain.handle('navegador:actuar', async (_e, p: unknown): Promise<RespuestaActuar> => {
    const q = obj(p)
    try {
      if (!Array.isArray(q.acciones) || !q.acciones.length) return { ok: false, error: 'Faltan las acciones.' }
      const r = await sesion(nombreSesion(q)).actuar((q.acciones as AccionNavegador[]).slice(0, 20), async (_c: Consecuencia) => q.confirmado === true)
      return { ok: true, hechas: r.hechas, ...(r.parada ? { parada: r.parada } : {}), ...(r.teNecesita ? { teNecesita: r.teNecesita } : {}), foto: r.foto.texto }
    } catch (e) { return error(e) }
  })
  ipcMain.handle('navegador:comprobar', async (_e, p: unknown) => {
    const q = obj(p)
    try { return await sesion(nombreSesion(q)).comprobar(obj(q.objetivo) as ObjetivoPagina) } catch (e) { return error(e) }
  })
  ipcMain.handle('navegador:recibo', (_e, id: unknown) => sesiones.get(nombreSesion({ sesion: id }))?.s.recibo() ?? null)
  ipcMain.handle('navegador:rastro', (_e, id: unknown) => sesiones.get(nombreSesion({ sesion: id }))?.s.rastro.pasos ?? [])
  ipcMain.handle('navegador:sesiones', () => [...sesiones.values()].map((x) => x.s.vista()))
  ipcMain.handle('navegador:cerrar', async (_e, id: unknown) => { await cerrarSesion(nombreSesion({ sesion: id })); return { ok: true as const } })
  ipcMain.handle('navegador:preferencias', async () => (preferencias = await leerPreferencias()))
  ipcMain.handle('navegador:ajustar', async (_e, c: unknown) => {
    const q = obj(c)
    for (const k of ['enConversacion', 'enTareas', 'usarMiSesion'] as const) if (typeof q[k] === 'boolean') preferencias = { ...preferencias, [k]: q[k] }
    await writeFile(fichero(), JSON.stringify(preferencias, null, 2)).catch(() => {})
    return preferencias
  })
}

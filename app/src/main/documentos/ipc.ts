// Documentos conectados con Electron: window.daimon.documentos y las herramientas de las tareas del motor propio.
import { app, ipcMain } from 'electron'
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { ToolSet } from 'ai'
import { tallerParaProyectos } from '../ipc-taller'
import { herramientasDocumentos, pideDocumentos, type ManosDocumentos } from './herramientas'
import { buscarSoffice, type Correr } from './libreoffice'
import { ServicioDocumentos } from './servicio'
import type { PreferenciasDocumentos } from './tipos'

// LibreOffice sin pantalla, con tope de tiempo; si no está, el servicio ni lo intenta
const correr: Correr = (orden, args, o) => new Promise((ok) =>
  execFile(orden, args, { timeout: o.timeoutMs, windowsHide: true }, (e) => ok({ codigo: e ? (typeof e.code === 'number' ? e.code : 1) : 0 })))
let soffice: string | null | undefined
const sofficeUnaVez = () => (soffice === undefined ? (soffice = buscarSoffice()) : soffice)
export const servicioDocumentos = new ServicioDocumentos({ correr, soffice: sofficeUnaVez })

const fichero = () => join(app.getPath('userData'), 'documentos.json')
let preferencias: PreferenciasDocumentos = { enTareas: false }
async function leerPreferencias(): Promise<PreferenciasDocumentos> {
  try { const j = JSON.parse(await readFile(fichero(), 'utf8')); return { enTareas: j?.enTareas === true } } catch { return { enTareas: false } }
}

/** El texto de la tarea que trabaja en esa copia (para ver si pide documentos). */
function textoDeLaTarea(cwd: string): string {
  const t = tallerParaProyectos.taller()?.lista().find((x) => x.copia && (cwd === x.copia.ruta || cwd.startsWith(x.copia.ruta + sep)))
  return t ? `${t.titulo}\n${t.texto}` : ''
}

/** Para las tareas del motor propio: solo las que pide la tarea, o todas si la persona las encendió. De serie, ninguna. */
export function herramientasDeDocumentos(o: { cwd: string; pedirPermiso: ManosDocumentos['pedirPermiso'] }): ToolSet {
  const pide = preferencias.enTareas ? (['docx', 'xlsx', 'pptx'] as const) : pideDocumentos(textoDeLaTarea(o.cwd))
  return pide.length ? herramientasDocumentos({ ...o, servicio: servicioDocumentos }, pide) : {}
}

export function registerDocumentos(): void {
  void leerPreferencias().then((p) => { preferencias = p })
  const s = servicioDocumentos
  ipcMain.handle('documentos:crear', (_e, p: unknown) => {
    const q = p && typeof p === 'object' ? p as Record<string, unknown> : {}
    return s.crear({ tipo: q.tipo as never, spec: q.spec, ruta: q.ruta as string, esperado: q.esperado })
  })
  ipcMain.handle('documentos:leer', (_e, ruta: unknown) => s.leer(ruta))
  ipcMain.handle('documentos:comprobar', (_e, ruta: unknown, esperado: unknown) => s.comprobar(ruta, esperado))
  ipcMain.handle('documentos:libreoffice', () => { const r = sofficeUnaVez(); return { instalado: !!r, ruta: r } })
  ipcMain.handle('documentos:preferencias', async () => (preferencias = await leerPreferencias()))
  ipcMain.handle('documentos:ajustar', async (_e, c: unknown) => {
    const en = c && typeof c === 'object' ? (c as Record<string, unknown>).enTareas : undefined
    if (typeof en === 'boolean') preferencias = { ...preferencias, enTareas: en }
    await writeFile(fichero(), JSON.stringify(preferencias, null, 2)).catch(() => {})
    return preferencias
  })
}

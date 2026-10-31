// Las conversaciones en la app: viven en la carpeta de datos de Esme (userData/conversaciones). Cada guardado se apunta
// además en su registro de sesión, a nombre del aparato de esta instalación (ver sombra.ts).
import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { borrarHilo, buscarHilos, guardarHilo, leerHilo, listarHilos, nuevoId, type Hilo } from './hilos'
import { aparatoDe } from './sombra'

const dir = () => join(app.getPath('userData'), 'conversaciones')
let de: string | null | undefined
/** El aparato de esta instalación (se mira una vez). Si no se puede saber, no hay sombra: la conversación se guarda igual. */
function sombra(): { de: string } | undefined {
  if (de === undefined) {
    try { de = aparatoDe(app.getPath('userData')) } catch (e) { de = null; console.error('[sombra] no sé qué aparato soy:', e instanceof Error ? e.message : e) }
  }
  return de ? { de } : undefined
}
export function registerHilos() {
  ipcMain.handle('hilos:lista', () => listarHilos(dir()))
  ipcMain.handle('hilos:leer', (_e, id: string) => leerHilo(dir(), String(id)))
  ipcMain.handle('hilos:guardar', (_e, h: Hilo) => { guardarHilo(dir(), h, sombra()); return true })
  ipcMain.handle('hilos:borrar', (_e, id: string) => { borrarHilo(dir(), String(id)); return true })
  ipcMain.handle('hilos:buscar', (_e, q: string) => buscarHilos(dir(), String(q ?? '')))
  ipcMain.handle('hilos:nuevoId', () => nuevoId())
}

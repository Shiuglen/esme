// El equipo en la app: unirse con una invitación, ver cómo está la conexión, compartir un recuerdo y salir. El token
// vive en el llavero; la ventana sólo ve nombres y estados.
import { ipcMain } from 'electron'
import { keys } from '../keys'
import { fijarEquipo } from './activo'
import { equipoDe, estado, salir, unirse, type Guardado } from './equipo'

const guardado: Guardado = {
  leer: () => keys.get('equipo'),
  guardar: (v) => keys.set('equipo', v),
  borrar: () => keys.remove('equipo'),
}

export function registerEquipo() {
  fijarEquipo(() => equipoDe(guardado))
  ipcMain.handle('equipo:estado', () => estado(fetch, guardado))
  ipcMain.handle('equipo:unirse', (_e, codigo: string) => unirse(String(codigo ?? ''), fetch, guardado))
  ipcMain.handle('equipo:salir', () => salir(guardado))
  // Compartir es un acto: sólo sube lo que la persona pulsa, con su texto tal cual.
  ipcMain.handle('equipo:compartir', async (_e, texto: unknown, kind: unknown) => {
    const eq = equipoDe(guardado)
    if (!eq) return { ok: false, error: 'No estás en ningún equipo.' }
    const t = String(texto ?? '').trim()
    if (!t) return { ok: false, error: 'No hay nada que compartir.' }
    try { return { ok: true, id: (await eq.cliente.escribir(t, String(kind ?? 'note'))).id } }
    catch (e) { return { ok: false, error: /respondió 403/.test(String(e)) ? 'Tu papel en el equipo es de solo lectura.' : 'El equipo no respondió. Inténtalo en un momento.' } }
  })
}

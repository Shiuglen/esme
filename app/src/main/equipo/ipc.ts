// El equipo en la app: unirse con una invitación, ver cómo está la conexión, compartir un recuerdo y salir. El token
// vive en el llavero; la ventana sólo ve nombres y estados.
import { ipcMain } from 'electron'
import { keys } from '../keys'
import { equipoActivo, fijarEquipo } from './activo'
import { equipoDe, estado, motivoDe, salir, unirse, type Guardado } from './equipo'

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
  // El tablero: lo que el equipo pide, recogerlo (lo haces en tu Taller, con tus motores) y dejar un encargo.
  const conEquipo = async <T>(fn: (e: NonNullable<ReturnType<typeof equipoActivo>>) => Promise<T>) => {
    const eq = equipoActivo()
    if (!eq) return { ok: false as const, error: 'No estás en ningún equipo.' }
    try { return { ok: true as const, dato: await fn(eq) } }
    catch (e) { return { ok: false as const, error: motivoDe(e) } }
  }
  ipcMain.handle('equipo:tablero', () => conEquipo((e) => e.cliente.tablero()))
  ipcMain.handle('equipo:recoger', (_e, id: unknown) => conEquipo((e) => e.cliente.responderEncargo(String(id ?? ''), 'aceptado')))
  ipcMain.handle('equipo:encargar', (_e, texto: unknown, titulo: unknown) => conEquipo((e) => e.cliente.encargar(String(texto ?? ''), titulo ? String(titulo) : undefined)))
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

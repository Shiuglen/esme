// El equipo en la app: unirse con una invitación, ver cómo está la conexión y salir. El token vive en el llavero.
import { ipcMain } from 'electron'
import { keys } from '../keys'
import { estado, salir, unirse, type Guardado } from './equipo'

const guardado: Guardado = {
  leer: () => keys.get('equipo'),
  guardar: (v) => keys.set('equipo', v),
  borrar: () => keys.remove('equipo'),
}

export function registerEquipo() {
  ipcMain.handle('equipo:estado', () => estado(fetch, guardado))
  ipcMain.handle('equipo:unirse', (_e, codigo: string) => unirse(String(codigo ?? ''), fetch, guardado))
  ipcMain.handle('equipo:salir', () => salir(guardado))
}

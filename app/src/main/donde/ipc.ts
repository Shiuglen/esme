// Dónde trabaja, conectado con Electron: window.daimon.donde (lista, anadir, quitar, probar, elegir), las claves de la
// nube en el llavero y el «no» de tu organización. El Taller lo usa por ipc-taller.ts (paraMotor, comprobar, dondeDe).
import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { salidaVetada } from '../empresa/gancho'
import { keys } from '../keys'
import { ServicioDonde } from './servicio'

let servicio: ServicioDonde | null = null

export function servicioDonde(): ServicioDonde {
  servicio ??= new ServicioDonde({
    fichero: join(app.getPath('userData'), 'donde.json'),
    clave: (id) => keys.get(`donde:${id}`),
    guardarClave: (id, v) => keys.set(`donde:${id}`, v),
    quitarClave: (id) => keys.remove(`donde:${id}`),
    salidaVetada: (s, o) => salidaVetada(s, o),
  })
  return servicio
}

const mal = { ok: false as const, error: 'Datos no válidos.' }

export function registerDonde(): void {
  ipcMain.handle('donde:lista', () => servicioDonde().lista())
  ipcMain.handle('donde:anadir', (_e, l: unknown) => servicioDonde().anadir(l))
  ipcMain.handle('donde:quitar', (_e, id: unknown) => (typeof id === 'string' ? servicioDonde().quitar(id) : mal))
  ipcMain.handle('donde:probar', (_e, id: unknown) => (typeof id === 'string' ? servicioDonde().probar(id) : mal))
  ipcMain.handle('donde:elegir', (_e, id: unknown) => (id === null || typeof id === 'string' ? servicioDonde().elegir(id) : mal))
  // al salir, nada se queda abierto fuera: ni contenedores, ni carpetas en tu servidor, ni sandboxes pagando
  app.on('will-quit', () => { void servicio?.cerrarTodo() })
}

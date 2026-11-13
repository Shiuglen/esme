// «Contar algo» en la app: la ventana manda el tipo y el texto; el token lo pone este proceso.
import { app, ipcMain } from 'electron'
import { cuentaActiva, faroActual, sistemaActual } from '../cuenta/ipc'
import type { Edicion } from '../edicion'
import { crearOpiniones } from './opiniones'

export function registerOpiniones(o: { edicion: Edicion }) {
  const op = crearOpiniones({
    faro: () => faroActual().url, http: fetch,
    token: async () => (await cuentaActiva()?.token()) ?? null,
    datos: () => ({ version: app.getVersion(), edicion: o.edicion, sistema: sistemaActual() }),
  })
  ipcMain.handle('opiniones:enviar', (_e, p: unknown) => op.enviar(p))
}

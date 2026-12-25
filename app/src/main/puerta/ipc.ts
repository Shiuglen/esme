// window.daimon.puerta: la persona enciende la puerta, da y quita llaves a cada programa, decide carpetas y si se aplica
// desde fuera, y ve cómo conectar cada uno. Aquí solo se le dan a la puerta las manos de Electron: el Taller de verdad, la
// pregunta antes de aplicar y dónde guardar.
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { encargarDesdeChat, oirTaller, tallerParaProyectos } from '../ipc-taller'
import { crearPuerta, type Puerta } from './servicio'
import type { TallerPuerta } from './nucleo'

let puerta: Puerta | null = null
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

function tallerDeVerdad(): TallerPuerta {
  const t = () => { const x = tallerParaProyectos.taller(); if (!x) throw new Error('Las tareas aún se están cargando.'); return x }
  return {
    lista: () => tallerParaProyectos.taller()?.lista() ?? [],
    encargar: async (p) => ({ id: (await encargarDesdeChat(p.texto, undefined, undefined, p.carpeta, { ...(p.esfuerzo ? { esfuerzo: p.esfuerzo } : {}), origen: p.origen })).id }),
    aplicar: (id) => t().aplicar(id),
    deshacer: (id) => t().deshacer(id),
    parar: (id) => t().parar(id),
    diff: (id) => t().diff(id),
    oir: (fn) => oirTaller(fn),
  }
}

export function registerPuerta(o: { puertoDeSerie: number }) {
  puerta = crearPuerta({
    fichero: join(app.getPath('userData'), 'puerta.json'),
    puertoDeSerie: o.puertoDeSerie,
    version: app.getVersion(),
    taller: tallerDeVerdad(),
    home: homedir(),
    real: (r) => realpathSync(r),
    // con «preguntar», Esme le pregunta a la persona antes de llevar nada a su carpeta
    preguntar: async ({ tarea, quien }) => {
      const ventana = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
      const pregunta = { type: 'question' as const, buttons: ['Aplicar', 'No'], defaultId: 1, cancelId: 1, title: 'Aplicar desde fuera',
        message: `${quien.nombre} quiere aplicar «${tarea.titulo}» a tu carpeta.`,
        detail: `${tarea.cambios?.ficheros ?? 0} ficheros en ${tarea.carpeta ?? ''}. Recibo: ${tarea.recibo?.estado ?? 'sin recibo'}.` }
      const r = ventana ? await dialog.showMessageBox(ventana, pregunta) : await dialog.showMessageBox(pregunta)
      return r.response === 0
    },
    alCambiar: (e) => emitir('puerta:estado', e),
  })
  // lo que pide una IA de fuera cambia: la ventana lo ve (quién la pidió va en cada tarea)
  oirTaller((canal, dato) => { if (canal === 'cambio' && typeof (dato as { origen?: unknown })?.origen === 'string' && (dato as { origen: string }).origen.startsWith('puerta:')) emitir('puerta:estado', puerta!.estado()) })
  void puerta.iniciar()

  ipcMain.handle('puerta:estado', () => puerta!.estado())
  ipcMain.handle('puerta:ajustar', (_e, c: unknown) => puerta!.ajustar(c))
  ipcMain.handle('puerta:clientes', () => puerta!.clientes())
  ipcMain.handle('puerta:nuevo-cliente', (_e, nombre: unknown) => puerta!.nuevoCliente(nombre))
  ipcMain.handle('puerta:quitar-cliente', (_e, id: unknown) => puerta!.quitarCliente(id))
  ipcMain.handle('puerta:instrucciones', (_e, programa: unknown, token?: unknown) => puerta!.instrucciones(programa, token))
  ipcMain.handle('puerta:conectar', (_e, programa: unknown) => puerta!.conectar(programa))
}

export const cerrarPuerta = () => puerta?.cerrar() ?? Promise.resolve()

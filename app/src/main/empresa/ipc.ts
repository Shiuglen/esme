// La organización en la app (spec 2026-11-13-empresa): window.daimon.empresa. El servicio vive aquí; el resto de Esme
// lo pregunta por gancho.ts (el Taller al crear y al pedir permiso, el enchufe al hacer un modelo, la puerta de fuera).
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { cuentaActiva } from '../cuenta/ipc'
import { enchufe } from '../enchufe/instancia'
import { precioDe } from '../ipc-proveedores'
import { oirTaller, tallerParaProyectos } from '../ipc-taller'
import { RegistroUso } from '../uso/registro'
import { fijarControl } from './gancho'
import { ServicioEmpresa, rutasDeSistema } from './servicio'

/** Quién usa este ordenador, como lo conoce la organización: su cuenta de Esme; sin cuenta, «local». */
const quien = () => { try { return cuentaActiva()?.yo()?.id || 'local' } catch { return 'local' } }

export function registerEmpresa(): void {
  const userData = app.getPath('userData')
  const uso = new RegistroUso(join(userData, 'uso.jsonl'))   // el mismo fichero que apunta ipc-proveedores.ts: solo se lee
  const s = new ServicioEmpresa({
    dir: join(userData, 'empresa'),
    sistema: rutasDeSistema(process.platform, process.env),
    consumos: (desde) => uso.leer(desde),
    precio: (p, m) => precioDe(p, m),
    quien,
    casa: homedir(),
    sinMayusculas: process.platform === 'win32' || process.platform === 'darwin',
    local: (id) => { try { return !!enchufe().buscar(id)?.local } catch { return false } },
    tarea: (id) => tallerParaProyectos.taller()?.lista().find((x) => x.id === id),
  })
  fijarControl(s)
  enchufe().ponerGuardia((x, o) => s.salida(x, o))
  oirTaller((canal, dato) => s.alTaller(canal, dato))

  ipcMain.handle('empresa:estado', () => s.estado())
  ipcMain.handle('empresa:cargarPolitica', (_e, texto: unknown, huella: unknown) => s.cargarPolitica(texto, huella))
  ipcMain.handle('empresa:quitar', () => s.quitar())
  ipcMain.handle('empresa:gasto', () => s.gasto())
  ipcMain.handle('empresa:auditoria', (_e, o: unknown) => s.verAuditoria(o && typeof o === 'object' ? (o as { desde?: unknown; hasta?: unknown }) : {}))
  ipcMain.handle('empresa:verificarAuditoria', () => s.verificarAuditoria())
  // Sin ruta, Esme pregunta dónde (la ventana nunca elige un sitio cualquiera del disco); nunca pisa un fichero.
  ipcMain.handle('empresa:exportar', async (e, formato: unknown, ruta: unknown) => {
    if (formato !== 'jsonl' && formato !== 'csv') return { ok: false, error: 'El registro se saca en JSONL o en CSV.' }
    let destino = ruta
    if (typeof destino !== 'string' || !destino) {
      const w = BrowserWindow.fromWebContents(e.sender)
      const opciones = { defaultPath: join(app.getPath('documents'), `registro-esme.${formato}`), filters: [{ name: formato.toUpperCase(), extensions: [formato] }] }
      const r = w ? await dialog.showSaveDialog(w, opciones) : await dialog.showSaveDialog(opciones)
      if (r.canceled || !r.filePath) return { ok: false, error: 'No se guardó.' }
      destino = r.filePath
    }
    return s.exportar(formato, destino)
  })
}

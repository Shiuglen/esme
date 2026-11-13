// El enchufe universal por IPC (window.daimon.enchufe): la ventana ve todas las conexiones posibles, conecta una con
// su clave y sus datos, añade una dirección tuya (con su idioma averiguado) y busca lo encendido en este ordenador.
// Las claves entran y nunca salen.
import { ipcMain } from 'electron'
import { enchufe } from './enchufe/instancia'
import { NOMBRE_DIALECTO } from './enchufe/dialectos'

export function registerEnchufe() {
  const e = enchufe
  // lo encendido en este ordenador se busca solo: al arrancar y, si la búsqueda es vieja, cada vez que se pide la lista
  // (sin esperarla: la lista sale con lo último visto y la siguiente ya trae lo nuevo)
  void e().locales().catch(() => [])
  ipcMain.handle('enchufe:lista', () => { void e().locales().catch(() => []); return e().vista() })
  ipcMain.handle('enchufe:conectar', (_ev, o: unknown) => {
    const x = (o && typeof o === 'object' ? o : {}) as { id?: unknown; clave?: unknown; campos?: unknown }
    return e().conectar({ id: x.id, ...(x.clave !== undefined ? { clave: x.clave } : {}), ...(x.campos !== undefined ? { campos: x.campos } : {}) })
  })
  ipcMain.handle('enchufe:desconectar', (_ev, id: unknown) => e().desconectar(id))
  ipcMain.handle('enchufe:probar', (_ev, id: unknown) => e().probar(id))
  ipcMain.handle('enchufe:automatica', (_ev, id: unknown, si: unknown) => e().fijarAutomatica(id, si))
  ipcMain.handle('enchufe:detectar', (_ev, url: unknown, clave?: unknown) => e().detectar(url, clave))
  ipcMain.handle('enchufe:anadir', (_ev, o: unknown) => e().anadir((o && typeof o === 'object' ? o : {}) as Record<string, unknown>))
  ipcMain.handle('enchufe:quitar', (_ev, id: unknown) => e().quitar(id))
  ipcMain.handle('enchufe:locales', async (_ev, refrescar?: unknown) => { await e().locales({ refrescar: refrescar === true }); return e().vista().filter((v) => v.local) })
  ipcMain.handle('enchufe:modelos', async (_ev, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: 'No sé de qué conexión.' }
    try { return { ok: true, modelos: await e().listarModelos(id) } } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
  })
  ipcMain.handle('enchufe:dialectos', () => NOMBRE_DIALECTO)
}

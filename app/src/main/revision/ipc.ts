// La revisión con prueba conectada con Electron: la ventana (window.daimon.revision), las IAs de la persona, GitHub y
// las tareas de Esme (para saber qué IA hizo una rama). Las fichas van al Uso como las de cualquier tarea.
import { execFile } from 'node:child_process'
import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { anotarConsumo, precioDe } from '../ipc-proveedores'
import { tallerParaProyectos } from '../ipc-taller'
import { keys } from '../keys'
import { modeloDeId } from '../motor-propio/modelos'
import type { IA } from '../investigar/nucleo'
import { leerPR, publicarRevision } from './github'
import { ServicioRevision } from './servicio'

let servicio: ServicioRevision | null = null
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

/** El token de GitHub: el de `gh` si está instalado y con sesión; si no, una clave «github» del llavero; si no, nada
 *  (un repo público se lee igual). Nunca se guarda ni se escribe en ningún registro. */
async function tokenGitHub(): Promise<string | null> {
  const deGh = await new Promise<string | null>((ok) => {
    execFile('gh', ['auth', 'token', '--hostname', 'github.com'], { timeout: 5_000, windowsHide: true }, (err, salida) => ok(err ? null : String(salida).trim() || null))
  })
  return deGh ?? keys.get('propia:github') ?? null
}

function iaDe(m: { id: string; nombre: string }): IA {
  const { proveedor, modelo } = modeloDeId(m.id)
  const p = precioDe(proveedor, modelo)
  return { modelo: tallerParaProyectos.hacerModelo(m.id), nombre: m.nombre, id: m.id, ...(p?.coste ? { precio: { entrada: p.coste.entrada, salida: p.coste.salida } } : {}) }
}

/** Si la rama la hizo una tarea de Esme, con qué IA («programa/modelo»): el revisor será de otro laboratorio. */
async function iaDeLaRama(repo: string, cabeza: string): Promise<string | null> {
  const rama = cabeza.replace(/^refs\/heads\//, '')
  const t = tallerParaProyectos.taller()?.lista().find((x) => x.copia?.repo === repo && x.copia.rama === rama)
  if (!t) return null
  const modelo = t.opciones.find((o) => o.id === 'model')?.actual ?? t.modelo ?? ''
  return `${t.motor}/${modelo}`
}

export function servicioRevision(): ServicioRevision {
  servicio ??= new ServicioRevision({
    raiz: join(app.getPath('userData'), 'revisiones'),
    modelos: () => tallerParaProyectos.modelos(),
    hacerIA: iaDe,
    leerPR: async (ref) => leerPR(ref, { fetch, token: await tokenGitHub() }),
    token: tokenGitHub,
    iaDeLaRama,
    publicar: async (ref, r) => publicarRevision(ref, r, { fetch, token: await tokenGitHub() }),
    emitir: (p) => emitir('revision:progreso', p),
    alAcabar: (e) => {
      emitir('revision:fin', e)
      // las fichas de cada revisor, al Uso, con su proveedor
      for (const q of e.recibo?.revisores ?? []) {
        if (!q.fichas.entrada && !q.fichas.salida) continue
        const { proveedor, modelo } = modeloDeId(q.id)
        try { anotarConsumo({ ts: Date.now(), proveedor, modelo, entrada: q.fichas.entrada, salida: q.fichas.salida, origen: 'chat', titulo: `Revisión: ${e.titulo.slice(0, 60)}` }) } catch { /* el Uso no frena una revisión */ }
      }
    },
  })
  return servicio
}

export function registerRevision(): void {
  const s = servicioRevision()
  ipcMain.handle('revision:empezar', (_e, entrada: unknown, opciones: unknown) => s.empezar(entrada, opciones))
  ipcMain.handle('revision:estado', (_e, id: unknown) => s.estado(id))
  ipcMain.handle('revision:lista', () => s.lista())
  ipcMain.handle('revision:publicar', (_e, id: unknown) => s.publicar(id))
  app.on('before-quit', () => s.pararTodo())
}

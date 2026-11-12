// El panel de conexiones en main: junta los hechos (qué hay instalado, tus claves, lo que cada programa dijo de tu plan
// y lo que tus tareas demostraron) y se los da a componer.ts. Guarda cada lectura nueva y avisa a la ventana.
import { app, BrowserWindow, ipcMain } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { alVerLimite } from './conexiones/avisos'
import { ultimaDeCodex } from './conexiones/codex-sesiones'
import { alDiaOpenRouter, OPENROUTER } from './conexiones/openrouter'
import { componer, type Hechos, type Tarjeta } from './conexiones/componer'
import { hechosDeTareas } from './conexiones/de-tareas'
import { RegistroVentanas } from './conexiones/registro'
import { fundir, type Lectura } from './conexiones/ventanas'
import { SIN_SALIDA_MS } from './taller/fallos'

type Fuentes = {
  motores(): Promise<Hechos['motores']>
  claves(): Hechos['claves']
  tareas(): Parameters<typeof hechosDeTareas>[0]
  /** Si el programa oficial de Claude tiene tu sesión: él mismo lo dice, sin gastar. null: no se sabe. */
  sesionClaude(): Promise<boolean | null>
  /** Una clave del llavero, para preguntarle a su proveedor por ella misma. Solo en main; nunca sale hacia la ventana. */
  clave(id: 'openrouter'): string | undefined
}

const SESION_MS = 60_000
const ficheroDelPlan = () => join(app.getPath('userData'), 'conexiones.json')
const sesionesDeCodex = () => join(homedir(), '.codex', 'sessions')
/** Lo que se deja pasar sin volver a preguntarle a OpenRouter: al abrir el panel, y antes de un turno del Taller. */
const OPENROUTER_PANEL_MS = 5 * 60_000
const OPENROUTER_TURNO_MS = 60_000

let claveDe: Fuentes['clave'] | null = null
const openRouter = (registro: RegistroVentanas, masDe: number, ahora: number, plazoMs?: number) =>
  alDiaOpenRouter(registro, () => claveDe?.('openrouter'), masDe, ahora, plazoMs)

/** Lo último que el programa oficial de un proveedor dijo de tu plan: lo guardado y, de ChatGPT, lo que Codex apunta en
 *  sus sesiones. Con esto el Taller releva antes del corte (taller/relevo-ventana.ts). */
export async function planDe(proveedor: string, ahora = Date.now()): Promise<Lectura | undefined> {
  const registro = new RegistroVentanas(ficheroDelPlan())
  // lo de OpenRouter se le pregunta a él: así el Taller mide lo que gasta cada turno con tu clave
  if (proveedor === OPENROUTER) return openRouter(registro, OPENROUTER_TURNO_MS, ahora, 3_000)
  const guardada = registro.leer()[proveedor]
  if (proveedor !== 'chatgpt') return guardada
  const codex = await ultimaDeCodex(sesionesDeCodex(), ahora).catch(() => null)
  return codex ? fundir(guardada, codex) : guardada
}

export function registerConexiones(f: Fuentes) {
  const registro = new RegistroVentanas(ficheroDelPlan())
  let sesion: { cuando: number; dentro: boolean | null } | null = null
  claveDe = f.clave
  const avisar = () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('conexiones:cambio') }

  alVerLimite((proveedor, lectura) => {
    try { registro.anotar(proveedor, lectura) } catch (e) { console.error('[conexiones] no se guardó la lectura:', e) }
    avisar()
  })

  ipcMain.handle('conexiones:lista', async (): Promise<Tarjeta[]> => {
    const ahora = Date.now()
    const motores = await f.motores().catch(() => [])
    if (!sesion || ahora - sesion.cuando > SESION_MS) {
      const hayClaude = motores.some((m) => m.id === 'claude-code' && m.instalado)
      sesion = { cuando: ahora, dentro: hayClaude ? await f.sesionClaude().catch(() => null) : null }
    }
    const lecturas = registro.leer()
    // OpenRouter se pregunta sin hacer esperar al panel: cuando conteste, el panel se vuelve a pintar
    const vieja = lecturas[OPENROUTER]
    if (!vieja || ahora - vieja.leido >= OPENROUTER_PANEL_MS) void openRouter(registro, OPENROUTER_PANEL_MS, ahora).then((l) => { if (l && l !== vieja) avisar() })
    const codex = await ultimaDeCodex(sesionesDeCodex(), ahora).catch(() => null)
    if (codex) lecturas.chatgpt = fundir(lecturas.chatgpt, codex)
    return componer({ motores, claves: f.claves(), sesion: { 'claude-code': sesion.dentro }, lecturas, ...hechosDeTareas(f.tareas()), ahora, sinSalidaMs: SIN_SALIDA_MS })
  })
  // entrar o salir de Claude cambia lo que dice su programa: la próxima lista vuelve a preguntárselo
  ipcMain.handle('conexiones:refrescar', () => { sesion = null })
}

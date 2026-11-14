// Las manos de Electron para mejorarse de noche (servicio.ts decide): dónde se guarda, con qué IAs y con qué tareas, si
// estás usando el ordenador, el latido de cada minuto y cómo se avisa.
import { app, BrowserWindow, ipcMain, powerMonitor } from 'electron'
import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { leerBanco } from '../banco/banco'
import TAREAS from '../banco/tareas.json'
import { enchufe } from '../enchufe/instancia'
import { GENOMA_BASE } from '../genoma/genoma'
import { catalogoProveedores, precioDe } from '../ipc-proveedores'
import { tallerParaProyectos, tareasVivas } from '../ipc-taller'
import { modeloDeId } from '../motor-propio/modelos'
import { costeDe } from '../uso/registro'
import { leerArchivo, lineaDe, type Variante } from './archivo'
import { bancoLocal } from './banco-local'
import { hacerCorrer, sesionDeNoche } from './correr'
import { iasDeNoche } from './ias'
import { guardarNoche, leerNoche } from './preferencias'
import { vigia } from './quieto'
import { ServicioNoche, type AvisoNoche, type EstadoNoche } from './servicio'

/** Para empezar, tantos segundos sin tocar el ordenador; para seguir, basta con que no lo hayas tocado en el último. */
const EMPEZAR_S = 10 * 60
const SEGUIR_S = 60
const LATIDO_MS = 60_000

let servicio: ServicioNoche | null = null
/** Para lo que corra de noche (al salir de Esme). Las copias que queden se borran al volver a abrirla. */
export const pararNoche = () => servicio?.parar()

/** El archivo, sin las líneas viejas de cada variante cuando ya pesan más que lo que valen (cada corrida añade una). */
function leerYCompactar(fichero: string): Variante[] {
  let texto = ''
  try { texto = readFileSync(fichero, 'utf8') } catch { return [] }
  const xs = leerArchivo(texto)
  const limpio = xs.map(lineaDe).join('')
  if (texto.length > 2 * limpio.length + 4096) {
    try { writeFileSync(`${fichero}.tmp`, limpio); renameSync(`${fichero}.tmp`, fichero) } catch { /* se queda como estaba */ }
  }
  return xs
}

const git = (repo: string, args: string[]): Promise<boolean> => new Promise((ok) => {
  execFile('git', ['-C', repo, ...args], { timeout: 10_000 }, (e) => ok(!e))
})

export function registerNoche(o: { avisar(a: AvisoNoche): void }) {
  const datos = join(app.getPath('userData'), 'taller')
  const ficheroNoche = join(datos, 'nocturno.json'), ficheroArchivo = join(datos, 'variantes.jsonl')
  const copias = join(tmpdir(), 'esme-noche')
  try { rmSync(copias, { recursive: true, force: true }) } catch { /* lo de una noche anterior que se cortó */ }

  const v = vigia()
  let bloqueada = false
  let sinMirarDesde: number | null = BrowserWindow.getFocusedWindow() ? null : Date.now()
  app.on('browser-window-focus', () => { sinMirarDesde = null })
  app.on('browser-window-blur', () => { sinMirarDesde = Date.now() })
  powerMonitor.on('lock-screen', () => { bloqueada = true })
  powerMonitor.on('unlock-screen', () => { bloqueada = false })
  const señales = () => {
    let quietoS: number | null = null
    try { quietoS = powerMonitor.getSystemIdleTime() } catch { /* sin dato */ }
    return { quietoS, bloqueada, sinMirarDesde, ahora: Date.now() }
  }
  const conBateria = () => { try { return powerMonitor.isOnBatteryPower() } catch { return false } }

  // de donde salen tus tareas de examen: el repositorio de esta copia de Esme (si corre desde el código) o los de siempre
  const candidatos = [...(app.isPackaged ? [] : [resolve(app.getAppPath(), '..')]), join(homedir(), 'Daimon'), join(homedir(), 'esme'), join(homedir(), 'Esme')]
  const tareas = leerBanco(TAREAS).tareas

  servicio = new ServicioNoche({
    leer: () => leerNoche(ficheroNoche),
    escribir: (g) => guardarNoche(ficheroNoche, g),
    archivo: () => leerYCompactar(ficheroArchivo),
    guardarVariante: (x) => { mkdirSync(dirname(ficheroArchivo), { recursive: true }); appendFileSync(ficheroArchivo, lineaDe(x)) },
    ias: async () => {
      const catalogo = await catalogoProveedores()
      return iasDeNoche(catalogo, enchufe().vista())
    },
    banco: (p) => bancoLocal({ repo: p.repo, candidatos, tareas }, { existe: existsSync, tieneCommit: (repo, c) => git(repo, ['cat-file', '-e', `${c}^{commit}`]), plataforma: process.platform }),
    genoma: () => tallerParaProyectos.taller()?.genoma ?? null,
    base: GENOMA_BASE,
    correr: ({ ia, entorno, señal }) => {
      const { proveedor, modelo } = modeloDeId(ia)
      return hacerCorrer({
        entorno, ia, base: GENOMA_BASE, dir: copias, señal,
        abrir: sesionDeNoche({ id: ia, nombre: ia }, { hacerModelo: (id) => tallerParaProyectos.hacerModelo(id) }),
        // lo que diga el catálogo que cuesta: con una IA gratis o local, 0; si sale más, la noche para (noche.ts)
        usd: (u) => costeDe({ ts: Date.now(), proveedor, modelo, origen: 'taller', ...u }, precioDe(proveedor, modelo)),
      })
    },
    libre: (siguiendo) => !conBateria() && tareasVivas() === 0 && v.quieto(señales(), siguiendo ? SEGUIR_S : EMPEZAR_S),
    presente: () => v.presente(señales()),
    avisar: (a) => {
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('noche:aviso', a)
      o.avisar(a)
    },
    emitir: (e: EstadoNoche) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('noche:estado', e) },
    ahora: Date.now,
  })

  ipcMain.handle('noche:estado', () => servicio!.estado())
  ipcMain.handle('noche:ajustar', (_e, c: unknown) => servicio!.ajustar(c))
  ipcMain.handle('noche:deshacer', () => servicio!.deshacer())
  ipcMain.handle('noche:ahora', () => servicio!.ahoraMismo())
  ipcMain.handle('noche:parar', async () => { await servicio!.parar(); return { ok: true } })

  // con tus tareas cargadas, un latido por minuto: empieza si toca, para si vuelves, y te dice lo de anoche cuando estás
  void tallerParaProyectos.listo().then(() => {
    const latido = () => { void servicio?.revisar().catch((e) => console.error('[noche]', e instanceof Error ? e.message : e)) }
    latido()
    setInterval(latido, LATIDO_MS).unref()
    powerMonitor.on('unlock-screen', latido)
  })
}

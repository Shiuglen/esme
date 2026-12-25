// Capa de proveedores en main: catálogo models.dev, registro de uso y presupuesto, y detección de motores ACP.
import { app, BrowserWindow, ipcMain } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { cargarCatalogo, type ProveedorCatalogo } from './catalogo/modelsdev'
import { RegistroUso, costeDe, nombresDe, type Consumo, type Nombres, type Presupuesto } from './uso/registro'
import { MOTORES_ACP } from './motores/acp-motores'
import { PROVIDERS } from './providers'
import { buscarPrecio, calcularEstado, hayAlerta, normalizarPresupuesto, resumirProveedores, PRESUPUESTO_DEFECTO, type Evaluacion } from './uso/estado'
import { usoExterno } from './uso/externo'
import { detectarDelEquipo } from './motores/detectar-equipo'
import { enchufe } from './enchufe/instancia'

type Catalogo = Awaited<ReturnType<typeof cargarCatalogo>>
let catalogo: Promise<Catalogo> | null = null
let registro: RegistroUso | null = null
let presupuesto: Presupuesto = PRESUPUESTO_DEFECTO
let archivoPresupuesto = ''
let estadoPrevio: Evaluacion['estado'] = 'ok'

// Todo el catálogo con los nombres de la app, más tus direcciones y lo encendido en este ordenador (enchufe/servicio.ts)
const proveedores = (): ProveedorCatalogo[] => enchufe().catalogoAmpliado()
/** Los proveedores del catálogo (models.dev), con sus modelos: el router los usa para elegir motor. */
export const catalogoProveedores = async (): Promise<ProveedorCatalogo[]> => { await catalogo!.catch(() => undefined); return proveedores() }

const precio = (p: string, m: string) => buscarPrecio(proveedores(), p, m)
/** El precio del catálogo de un modelo (lo usan el libro de resultados y la curva que baja cuando el motor no dijo su coste). */
export const precioDe = (p: string, m: string) => precio(p, m)
// Los nombres que el registro no guarda: el Uso habla de proveedores, nunca del id de un motor. El catálogo llega tarde: se mira al pedir.
const nombres = (): Nombres => nombresDe({ catalogo: proveedores(), claves: PROVIDERS, motores: MOTORES_ACP })
const estado = () => calcularEstado(registro!, precio, presupuesto, Date.now())
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

function leerPresupuesto(): Presupuesto {
  try { return normalizarPresupuesto(JSON.parse(readFileSync(archivoPresupuesto, 'utf8'))) } catch { return PRESUPUESTO_DEFECTO }
}

// Anota un consumo, lo emite a las ventanas con su coste y avisa si el presupuesto empeora. Devuelve el coste en USD.
export function anotarConsumo(c: Consumo): number {
  if (!registro) return 0
  registro.anotar(c)
  const costeUSD = costeDe(c, precio(c.proveedor, c.modelo))
  emitir('uso:consumo', { ...c, costeUSD })
  const e = estado()
  if (hayAlerta(estadoPrevio, e.evaluacion.estado)) emitir('uso:alerta', e.evaluacion)
  estadoPrevio = e.evaluacion.estado
  return costeUSD
}

export function registerProveedores() {
  const userData = app.getPath('userData')
  registro = new RegistroUso(join(userData, 'uso.jsonl'))
  archivoPresupuesto = join(userData, 'presupuesto.json')
  presupuesto = leerPresupuesto()
  catalogo = cargarCatalogo({ dirCache: userData }).then((c) => { enchufe().ponerCatalogo(c.proveedores); estadoPrevio = estado().evaluacion.estado; return c })
  catalogo.catch((err) => console.error('[catálogo] no cargó:', err))
  const cat = async () => { await catalogo; return proveedores() }

  ipcMain.handle('catalogo:proveedores', async () => resumirProveedores(await cat()))
  ipcMain.handle('catalogo:modelos', async (_e, id: string) => (await cat()).find((p) => p.id === id)?.modelos ?? [])
  ipcMain.handle('catalogo:origen', async () => { const c = await catalogo!; return { origen: c.origen, fecha: c.fecha } })
  ipcMain.handle('uso:estado', async () => { await catalogo!.catch(() => undefined); return estado() })
  ipcMain.handle('uso:resumen', async (_e, desde: number, hasta: number) => {
    await catalogo!.catch(() => undefined)
    return registro!.resumen({ desde, hasta, precio, nombres: nombres() })
  })
  ipcMain.handle('uso:presupuesto', async (_e, p: unknown) => {
    presupuesto = normalizarPresupuesto(p)
    try { mkdirSync(userData, { recursive: true }); writeFileSync(archivoPresupuesto, JSON.stringify(presupuesto, null, 2)) } catch (err) { console.error('[presupuesto] no se guardó:', err) }
    await catalogo!.catch(() => undefined)
    const e = estado(); estadoPrevio = e.evaluacion.estado
    return e
  })
  // Uso fuera de Esme: solo contadores de los registros locales de Claude Code y Codex; nada sale del equipo.
  ipcMain.handle('uso:externo', async () => {
    await catalogo!.catch(() => undefined)
    return usoExterno({ claudeCode: join(homedir(), '.claude', 'projects'), codex: join(homedir(), '.codex', 'sessions') }, Date.now(), (m) => buscarPrecio(proveedores(), '', m))
  })
  // el mismo «which» que el Taller (PATH de tu terminal y la carpeta de motores de Esme): si no, Ajustes decía
  // «instálalo» de un motor que el Taller sí encontraba
  ipcMain.handle('motores:detectar', () => detectarDelEquipo(app.getPath('userData')))
}

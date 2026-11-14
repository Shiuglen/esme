// Los canales del instinto (window.daimon.instinto) y la sombra que el Taller recibe. Aquí se enchufa lo de Electron:
// la carpeta de datos y la red. Lo demás vive en módulos puros con sus pruebas.
import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { guardarAjustes, leerAjustes, salDe, type AjustesInstinto } from './ajustes'
import { decisorCostumbre } from './costumbre'
import { Examen } from './examen'
import { Instinto, type Decisor } from './instinto'
import { sombraDePermisos, type SombraDePermisos } from './permisos'
import { decisorSistemaUno, modelosDe } from './sistema-uno'

const dir = () => join(app.getPath('userData'), 'instinto')
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

let ajustes: AjustesInstinto | null = null
let servidores: Decisor[] | null = null
let instinto: Instinto | null = null
let sal: Buffer | null = null

const losAjustes = () => (ajustes ??= leerAjustes(dir()))
/** El instinto de esta instalación: la costumbre siempre, y los servidores locales que tú hayas apuntado. */
export const elInstinto = () => (instinto ??= (() => {
  const examen = new Examen(dir())
  const costumbre = decisorCostumbre((clase, huella) => examen.historia(clase, huella))
  return new Instinto({ examen, decisores: () => [costumbre, ...(servidores ??= losAjustes().servidores.flatMap((s) => decisorSistemaUno(s) ?? []))] })
})())

/** Lo que el Taller recibe: se hace en sombra la pregunta de cada permiso que se te pide (permisos.ts). */
export const sombraParaElTaller = (): SombraDePermisos => sombraDePermisos({ instinto: { preguntar: (c) => elInstinto().preguntar(c), verdad: (id, o) => elInstinto().verdad(id, o) }, sal: () => (sal ??= salDe(dir())) })

export function registerInstinto() {
  ipcMain.handle('instinto:cuentas', () => elInstinto().cuentas())
  ipcMain.handle('instinto:ajustes', () => losAjustes())
  ipcMain.handle('instinto:ajustar', (_e, a: unknown) => {
    try { ajustes = guardarAjustes(dir(), a); servidores = null; return { ok: true as const, ajustes } } catch (e) { return { ok: false as const, error: mensaje(e) } }
  })
  // lo que sirve un servidor local de modelos de decisión (ollaya, Ollama), para elegir uno: solo de bucle local
  ipcMain.handle('instinto:modelos', async (_e, url: unknown) => (typeof url === 'string' ? await modelosDe(url) : null))
}

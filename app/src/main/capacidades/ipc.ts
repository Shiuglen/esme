// Los canales de las capacidades (window.daimon.capacidades) y las dos herramientas para la conversación y el motor
// propio. Aquí se enchufa lo de Electron: la carpeta de datos, el llavero, la red, los procesos y las herramientas MCP
// ya conectadas. Lo demás vive en módulos puros con sus pruebas.
import { app, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { ToolSet } from 'ai'
import { leerConfig } from '../herramientas/config'
import { herramientasConectadas } from '../herramientas/ipc'
import { Conocidas } from '../herramientas/permisos'
import type { Manos } from '../herramientas/propias'
import { keys, type IdClave } from '../keys'
import { capacidadesDeMcp } from './mcp'
import { herramientasDeCapacidades, pasosDeConversacion, permisoDeConversacion, permisoDeTarea } from './para-la-ia'
import { RegistroCapacidades } from './registro'
import type { Capacidad, ManifiestoPrograma, NuevaOpenApi } from './tipos'

// el secreto de cada fuente: `cap:<fuente>` en el llavero (keys.ts no conoce el prefijo; el tipo se fuerza aquí)
const llave = (k: string) => k as unknown as IdClave
const llavero = { get: (k: string) => keys.get(llave(k)), set: (k: string, v: string) => keys.set(llave(k), v), remove: (k: string) => keys.remove(llave(k)) }

// Las MCP ya conectadas, envueltas. Su guardián se queda con tus políticas (un «nunca» sigue bloqueando) y no vuelve a
// preguntar: el permiso ya lo pidió usar_capacidad.
async function mcpComoCapacidades(): Promise<Capacidad[]> {
  const politicas = leerConfig(join(app.getPath('userData'), 'herramientas.json')).politicas ?? {}
  const { tools } = await herramientasConectadas({ politicas, conocidas: new Conocidas(), guardarPolitica: () => {}, alPaso: () => {}, preguntar: async () => 'una' })
  return capacidadesDeMcp(tools as Record<string, unknown>)
}

let registro: RegistroCapacidades | null = null
export const registroCapacidades = () => (registro ??= new RegistroCapacidades({
  dir: join(app.getPath('userData'), 'capacidades'), fetch: globalThis.fetch.bind(globalThis), spawn, llavero, mcp: mcpComoCapacidades,
}))

/** Para la conversación (chat.ts): las dos herramientas, solo si hay algo tuyo encendido. */
export function capacidadesParaConversar(m: Pick<Manos, 'preguntar' | 'politicas' | 'guardarPolitica' | 'conocidas' | 'alPaso'>): ToolSet {
  return herramientasDeCapacidades(registroCapacidades(), { permiso: permisoDeConversacion(m), pasos: pasosDeConversacion(m) })
}
/** Para el motor propio: el permiso de la tarea, con la clase de cada capacidad. */
export function capacidadesParaMotor(o: { pedirPermiso(p: { titulo: string; clase: Capacidad['clase'] }): Promise<boolean>; tarea?: string }): ToolSet {
  return herramientasDeCapacidades(registroCapacidades(), { permiso: permisoDeTarea(o.pedirPermiso), ...(o.tarea ? { ctx: { tarea: o.tarea } } : {}) })
}

const texto = (x: unknown) => typeof x === 'string' && x.length > 0
const objeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
const NO_VALIDO = { ok: false as const, error: 'Datos no válidos.' }

export function registerCapacidades() {
  const r = () => registroCapacidades()
  ipcMain.handle('capacidades:lista', () => r().lista())
  ipcMain.handle('capacidades:anadirOpenApi', async (_e, o: unknown) => {
    if (!objeto(o)) return NO_VALIDO
    try { return await r().anadirOpenApi(o as NuevaOpenApi) } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('capacidades:anadirPrograma', async (_e, m: unknown) => {
    if (!objeto(m)) return NO_VALIDO
    try { return await r().anadirPrograma(m as ManifiestoPrograma) } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('capacidades:anadirAgente', async (_e, url: unknown, o: unknown) => {
    if (!texto(url)) return NO_VALIDO
    const op = objeto(o) ? { ...(texto(o.nombre) ? { nombre: o.nombre as string } : {}), ...(texto(o.token) ? { token: o.token as string } : {}) } : {}
    try { return await r().anadirAgente(url as string, op) } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('capacidades:encender', (_e, id: unknown, si: unknown) => (texto(id) && typeof si === 'boolean' ? r().encender(id as string, si) : NO_VALIDO))
  ipcMain.handle('capacidades:quitar', (_e, id: unknown) => (texto(id) ? r().quitar(id as string) : NO_VALIDO))
  ipcMain.handle('capacidades:probar', async (_e, id: unknown, entrada: unknown) => {
    if (!texto(id)) return NO_VALIDO
    try { return await r().probar(id as string, objeto(entrada) ? entrada : {}) } catch (e) { return { ok: false, error: mensaje(e) } }
  })
  ipcMain.handle('capacidades:fiabilidad', (_e, id: unknown) => r().fiabilidad(texto(id) ? (id as string) : undefined))
}

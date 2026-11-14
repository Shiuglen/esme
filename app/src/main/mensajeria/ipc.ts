// window.daimon.mensajeria: conectar tu bot de Telegram (el token, al llavero), vincular tus chats con un código, decidir
// qué avisos salen (y por ntfy) y probarlo. Aquí solo se le dan las manos de Electron: el Taller de verdad, el llavero, el
// oído de un proveedor que tengas (para las notas de voz), el registro de empresa y dónde guardar.
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { app, BrowserWindow, ipcMain } from 'electron'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { hechoDeFuera } from '../empresa/gancho'
import { enchufe } from '../enchufe/instancia'
import type { AvisoFondo } from '../fondo/avisos'
import { encargarDesdeChat, oirTaller, tallerParaProyectos } from '../ipc-taller'
import { keys } from '../keys'
import { elegirOido, LOCAL, matriz } from '../medios/matriz'
import { oirConModelo } from '../medios/voz'
import { Rastro } from './rastro'
import { crearMensajeria, type Mensajeria, type TallerMensajeria, type Transcriptor } from './servicio'

let m: Mensajeria | null = null
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

function tallerDeVerdad(): TallerMensajeria {
  const t = () => { const x = tallerParaProyectos.taller(); if (!x) throw new Error('Las tareas aún se están cargando.'); return x }
  return {
    lista: () => tallerParaProyectos.taller()?.lista() ?? [],
    encargar: async (p) => ({ id: (await encargarDesdeChat(p.texto, undefined, undefined, p.carpeta, { ...(p.esfuerzo ? { esfuerzo: p.esfuerzo } : {}), origen: p.origen })).id }),
    aplicar: (id) => t().aplicar(id),
    deshacer: (id) => t().deshacer(id),
    parar: (id) => t().parar(id),
    diff: (id) => t().diff(id),
    oir: (fn) => oirTaller(fn),
    responder: (id, opcion) => t().responder(id, opcion),
  }
}

/** El oído para las notas de voz: el más barato de tus proveedores con transcripción (OpenAI o Google). El de la memoria
 *  no vale aquí: solo lee WAV y Telegram manda OGG. Sin ninguno, null (y el chat lo dice). */
function transcriptor(): Transcriptor | null {
  const conectados = enchufe().vista().filter((v) => v.conectada && (v.id === 'openai' || v.id === 'google')).map((v) => v.id)
  const elegido = elegirOido({ proveedor: '' }, matriz(conectados).transcripcion.filter((x) => x.proveedor !== LOCAL))
  if (!elegido) return null
  return async (audio) => {
    const r = enchufe().resolver(elegido.modelo.proveedor)
    if (!r.ok) throw new Error(r.error)
    const c = r.conexion
    const modelo = c.dialecto === 'openai' ? createOpenAI({ baseURL: c.baseURL, apiKey: c.apiKey }).transcription(elegido.modelo.modelo)
      : createGoogleGenerativeAI({ baseURL: c.baseURL, apiKey: c.apiKey }).transcription(elegido.modelo.modelo)
    return { texto: (await oirConModelo(modelo)(audio, {})).texto }
  }
}

export function registerMensajeria(): void {
  const datos = app.getPath('userData')
  m = crearMensajeria({
    fichero: join(datos, 'mensajeria.json'),
    llavero: { leer: () => keys.get('telegram'), guardar: (t) => keys.set('telegram', t), borrar: () => keys.remove('telegram') },
    taller: tallerDeVerdad(),
    transcriptor,
    rastro: new Rastro({ fichero: join(datos, 'registro', 'mensajeria.jsonl'), alApuntar: hechoDeFuera }),
    real: (r) => realpathSync(r),
    alCambiar: (e) => emitir('mensajeria:estado', e),
  })
  void m.iniciar().catch((e) => console.error('[mensajeria] no arrancó:', e instanceof Error ? e.message : e))

  ipcMain.handle('mensajeria:estado', () => m!.estado())
  ipcMain.handle('mensajeria:conectar', (_e, token: unknown) => m!.conectarTelegram(token))
  ipcMain.handle('mensajeria:desconectar', () => m!.desconectarTelegram())
  ipcMain.handle('mensajeria:codigo', () => m!.codigo())
  ipcMain.handle('mensajeria:desvincular', (_e, huella: unknown) => m!.desvincular(huella))
  ipcMain.handle('mensajeria:preferencias', () => m!.preferencias())
  ipcMain.handle('mensajeria:ajustar', (_e, c: unknown) => m!.ajustar(c))
  ipcMain.handle('mensajeria:probar', () => m!.probar())
}

/** Los avisos de Esme sin ventana (fondo/servicio.ts → fuera): lo que no sale de una tarea también llega al móvil. */
export const avisoAMensajeria = (a: AvisoFondo): void => m?.alAvisoFondo(a)
/** Con Telegram escuchando, cerrar la ventana deja a Esme junto al reloj (en «automático»): si no, el móvil no llega. */
export const mensajeriaEscucha = (): boolean => m?.escuchando() ?? false
export const cerrarMensajeria = (): Promise<void> => m?.cerrar() ?? Promise.resolve()

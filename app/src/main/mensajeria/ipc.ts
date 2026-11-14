// window.daimon.mensajeria: conectar tu bot de Telegram (el token, al llavero), vincular tus chats con un código, decidir
// qué avisos salen (y por ntfy) y probarlo. Aquí solo se le dan las manos de Electron: el Taller de verdad, el llavero, el
// oído de la voz (para las notas de voz), el registro de empresa y dónde guardar.
import { app, BrowserWindow, ipcMain } from 'electron'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { hechoDeFuera } from '../empresa/gancho'
import type { AvisoFondo } from '../fondo/avisos'
import { encargarDesdeChat, oirTaller, tallerParaProyectos } from '../ipc-taller'
import { keys } from '../keys'
import { transcribirNota } from '../voz/ipc'
import { transcriptorDeVoz } from './oido'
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

/** El oído de las notas de voz es el de la voz (`voz/`): tu modo (en «local» la nota no sale de tu ordenador), tus medidas y la
 *  regla de empresa. Telegram manda OGG: con ffmpeg lo oye también el oído local; sin él, otro (y en «local», se dice). */
const transcriptor = (): Transcriptor => transcriptorDeVoz((audio) => transcribirNota(audio))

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

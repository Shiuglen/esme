// La voz conectada con Electron: la ventana (window.daimon.voz) manda los trozos del micro y recibe los eventos; las
// claves de tus proveedores llegan por el enchufe (nunca leídas aquí a mano); la voz y el oído locales son los de la
// memoria; pensar va con la primera IA con sitio de las de Esme (o la local, en modo local), con lo que tu memoria
// recuerde. Lo que actúa sobre tus tareas pasa por la confirmación de turnos.ts.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { streamText, type LanguageModelUsage, type ModelMessage } from 'ai'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { BrainInfo } from '../brain-process'
import { enchufe } from '../enchufe/instancia'
import { anotarConsumo, precioDe } from '../ipc-proveedores'
import { encargarDesdeChat, tallerParaProyectos } from '../ipc-taller'
import { LOCAL, type ModeloMedio } from '../medios/matriz'
import { generadorDeModelo, generadorLocal, oirConModelo, oirEnLocal } from '../medios/voz'
import { ClienteCerebro } from '../mente/cliente'
import { MARCA_GRATIS, modeloDeId } from '../motor-propio/modelos'
import { buildSystem } from '../providers'
import { GRATIS } from '../taller/gratis'
import { objetivoDe } from './ordenes'
import { ServicioVoz, type Pensador } from './servicio'
import type { Accion } from './turnos'

/** Las conexiones que oyen y hablan hoy: las oficiales de OpenAI y Google (como en medios/ipc.ts). */
const CON_VOZ = ['openai', 'google']
/** Cuántas IAs de la nube entran a la elección para pensar (en «rápido» cada una se mide antes de compararla). */
const MAX_PENSAR_NUBE = 3
/** Lo que la memoria tiene para recordar antes de pensar: si tarda más, se piensa sin ella (la voz no espera). */
const MEMORIA_MS = 400

let servicio: ServicioVoz | null = null
let brainInfo: () => BrainInfo | null = () => null
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }
const mente = () => { const i = brainInfo(); if (!i) throw new Error('La memoria no está en marcha.'); return new ClienteCerebro(i) }

function proveedor(id: string) {
  const r = enchufe().resolver(id)
  if (!r.ok) throw new Error(r.error)
  const c = r.conexion
  if (c.dialecto === 'openai') return { openai: createOpenAI({ baseURL: c.baseURL, apiKey: c.apiKey }) }
  if (c.dialecto === 'google') return { google: createGoogleGenerativeAI({ baseURL: c.baseURL, apiKey: c.apiKey }) }
  throw new Error(`${c.nombre} no oye ni habla desde Esme.`)
}

// Sin shell y con plazo: de cualquier audio a WAV mono de 16 kHz para el oído local. Sin ffmpeg, null (y oye otro).
const aWav = (audio: Uint8Array): Promise<Uint8Array | null> => new Promise((ok) => {
  const p = execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 'wav', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 30_000, windowsHide: true },
    (e, salida) => ok(e || !salida?.length ? null : new Uint8Array(salida)))
  p.stdin?.on('error', () => ok(null))
  p.stdin?.end(audio)
})

async function pensadores(): Promise<Pensador[]> {
  const modelos = await tallerParaProyectos.modelos()
  const locales = new Set(enchufe().vista().filter((v) => v.local).map((v) => v.id))
  const todos = modelos.map((m) => ({ id: m.id, nombre: m.nombre, local: locales.has(modeloDeId(m.id).proveedor), gratis: m.id.includes(MARCA_GRATIS) || GRATIS.test(m.id) }))
  return [...todos.filter((m) => !m.local).slice(0, MAX_PENSAR_NUBE), ...todos.filter((m) => m.local)]
}

async function recuerdos(texto: string): Promise<{ context: string; ids: string[] } | null> {
  if (!brainInfo()) return null
  const r = mente().recordar(texto, { budget: 600 }).then((x) => (x.abstained || !x.context ? null : { context: x.context, ids: x.ids }), () => null)
  return Promise.race([r, new Promise<null>((ok) => setTimeout(() => ok(null), MEMORIA_MS))])
}

const TAREA_EN_MARCHA = ['preparando', 'trabajando', 'esperando']
async function actuar(a: Accion): Promise<string> {
  if (a.orden === 'empezar') {
    const t = await encargarDesdeChat(a.texto, undefined, undefined, null, { origen: 'voz' })
    return `Empecé la tarea «${t.titulo}» con ${t.agente}.`
  }
  const taller = tallerParaProyectos.taller()
  if (!taller) return 'Las tareas aún se están cargando.'
  if (a.orden === 'parar') {
    if (!TAREA_EN_MARCHA.includes(taller.lista().find((t) => t.id === a.tarea)?.estado ?? '')) return `«${a.titulo}» ya no está en marcha.`
    await taller.parar(a.tarea)
    return `Paré «${a.titulo}».`
  }
  const r = a.orden === 'aplicar' ? await taller.aplicar(a.tarea) : await taller.deshacer(a.tarea)
  if (!r.ok) return `No se pudo: ${r.error}`
  return a.orden === 'aplicar' ? `Apliqué los cambios de «${a.titulo}» en tu carpeta${'ficheros' in r ? ` (${r.ficheros} ${r.ficheros === 1 ? 'fichero' : 'ficheros'})` : ''}.` : `Deshice los cambios de «${a.titulo}».`
}

export function servicioVoz(): ServicioVoz {
  servicio ??= new ServicioVoz({
    raiz: join(app.getPath('userData'), 'voz'),
    conectados: async () => [...enchufe().vista().filter((v) => v.conectada && CON_VOZ.includes(v.id)).map((v) => v.id), ...(brainInfo() ? [LOCAL] : [])],
    oido: (m: ModeloMedio) => {
      if (m.proveedor === LOCAL) return oirEnLocal((pcm, idioma) => mente().oir(pcm, idioma))
      const p = proveedor(m.proveedor); return oirConModelo(p.openai ? p.openai.transcription(m.modelo) : p.google!.transcription(m.modelo))
    },
    voz: (m: ModeloMedio) => {
      if (m.proveedor === LOCAL) return generadorLocal((t) => mente().decir(t))
      const p = proveedor(m.proveedor); return generadorDeModelo(p.openai ? p.openai.speech(m.modelo) : p.google!.speech(m.modelo))
    },
    pensadores,
    pensar: (id, d) => {
      let uso: PromiseLike<LanguageModelUsage> | null = null
      const historia: ModelMessage[] = d.historia.map((m) => ({ role: m.rol === 'usuario' ? 'user' : 'assistant', content: m.texto }))
      const texto = (async function* () {
        const memoria = await recuerdos(d.texto)
        const r = streamText({ model: tallerParaProyectos.hacerModelo(id), system: buildSystem(memoria, { voz: true }),
          messages: [...historia, { role: 'user', content: d.texto }], abortSignal: d.abortSignal, maxRetries: 1 })
        uso = r.totalUsage
        yield* r.textStream
      })()
      return {
        texto,
        coste: async () => {
          if (!uso) return null
          const u = await uso
          const { proveedor: p, modelo } = modeloDeId(id)
          const entrada = u.inputTokens ?? 0, salida = u.outputTokens ?? 0
          try { anotarConsumo({ ts: Date.now(), proveedor: p, modelo, entrada, salida, origen: 'chat', titulo: 'Conversación por voz' }) } catch { /* el Uso no frena la voz */ }
          const c = precioDe(p, modelo)?.coste
          return c ? Math.round(((entrada * c.entrada + salida * c.salida) / 1e6) * 10_000) / 10_000 : null
        },
      }
    },
    objetivo: async (orden) => objetivoDe(tallerParaProyectos.taller()?.lista() ?? [], orden),
    actuar,
    aWav,
    emitir: (e) => emitir('voz:evento', e),
  })
  return servicio
}

/** Para la mensajería y quien lo necesite: una nota de voz a texto con el oído que toca. */
export const transcribirNota = (audio: Uint8Array, o?: { idioma?: string }) => servicioVoz().transcribir(audio, o ?? {})

export function registerVoz(o: { brainInfo: () => BrainInfo | null }): void {
  brainInfo = o.brainInfo
  const s = servicioVoz()
  ipcMain.handle('voz:disponible', () => s.disponible())
  ipcMain.handle('voz:preferencias', () => s.preferencias())
  ipcMain.handle('voz:ajustar', (_e, c: unknown) => s.ajustar(c))
  ipcMain.handle('voz:empezar', () => s.empezar())
  // los trozos del micro van sin respuesta (llegan decenas por segundo)
  ipcMain.on('voz:audio', (_e, id: unknown, trozo: unknown, muestreo: unknown) => { s.audio(id, trozo, muestreo) })
  ipcMain.handle('voz:confirmar', (_e, id: unknown, token: unknown, si: unknown) => s.confirmar(id, token, si))
  ipcMain.handle('voz:parar', (_e, id: unknown) => s.parar(id))
  ipcMain.handle('voz:transcribir', (_e, audio: unknown, op: unknown) => s.transcribir(audio, op ?? {}))
  ipcMain.handle('voz:medidas', () => s.medidas())
  app.on('before-quit', () => { void s.cerrar() })
}

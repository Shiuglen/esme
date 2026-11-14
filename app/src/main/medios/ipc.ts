// Medios conectados con Electron: la ventana (window.daimon.medios), las claves de tus proveedores (por el enchufe, nunca
// leídas aquí a mano), la voz y el oído de la memoria, y ffprobe/ffmpeg si están. El juez es la primera IA de las de Esme
// que vea imágenes y sea de otra empresa. Nada se genera sin `confirmado`; en una tarea, sin tu permiso con el precio.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { ToolSet } from 'ai'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { BrainInfo } from '../brain-process'
import { enchufe } from '../enchufe/instancia'
import { PREFERENCIAS_BASE, guardarPreferencias, leerPreferencias } from '../investigar/preferencias'
import type { PreferenciasInvestigar } from '../investigar/tipos'
import { catalogoProveedores, precioDe } from '../ipc-proveedores'
import { tallerParaProyectos } from '../ipc-taller'
import { ClienteCerebro } from '../mente/cliente'
import { modeloDeId } from '../motor-propio/modelos'
import { FICHAS_ESQUEMA, herramientasMedios, pedidoDeHerramienta, resumenMedio, viajanEnConversacion, type NombreHerramienta } from './herramienta'
import type { Juez } from './imagen'
import { LOCAL, NOMBRE_TIPO, elegirJuez, type ModeloMedio } from './matriz'
import { dolares } from './recibo'
import { ServicioMedios } from './servicio'
import type { Ejecutar } from './video'
import { generadorDeModelo, generadorLocal, oirConModelo, oirEnLocal } from './voz'

/** Las conexiones que sirven medios hoy: las oficiales de OpenAI y Google (otras con su idioma no tienen /images ni /audio). */
const CON_MEDIOS = ['openai', 'google']
let servicio: ServicioMedios | null = null
let brainInfo: () => BrainInfo | null = () => null
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

function proveedor(id: string) {
  const r = enchufe().resolver(id)
  if (!r.ok) throw new Error(r.error)
  const c = r.conexion
  if (c.dialecto === 'openai') return { openai: createOpenAI({ baseURL: c.baseURL, apiKey: c.apiKey }) }
  if (c.dialecto === 'google') return { google: createGoogleGenerativeAI({ baseURL: c.baseURL, apiKey: c.apiKey }) }
  throw new Error(`${c.nombre} no crea imágenes, voz ni vídeo desde Esme.`)
}
const mente = () => { const i = brainInfo(); if (!i) throw new Error('La memoria no está en marcha.'); return new ClienteCerebro(i) }

// Sin shell, con plazo: ffprobe y ffmpeg (si no están, ENOENT y el recibo dice «sin-pruebas»)
const ejecutar: Ejecutar = (programa, args) => new Promise((ok, mal) => {
  execFile(programa, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000, windowsHide: true }, (e, salida) => {
    if (e && (e as { code?: unknown }).code === 'ENOENT') return mal(e)
    ok({ codigo: e ? 1 : 0, salida: new Uint8Array(salida ?? []) })
  })
})

async function juez(empresaGeneradora: string): Promise<Juez | null> {
  const [modelos, catalogo] = await Promise.all([tallerParaProyectos.modelos(), catalogoProveedores().catch(() => [])])
  const ve = new Map<string, boolean>()
  for (const p of catalogo) for (const m of p.modelos) ve.set(`${p.id}/${m.id}`, m.modalidades.includes('image'))
  const elegido = elegirJuez(modelos, empresaGeneradora, (id) => ve.get(id))
  if (!elegido) return null
  const { proveedor: p, modelo } = modeloDeId(elegido.id)
  const coste = precioDe(p, modelo)?.coste
  return { modelo: tallerParaProyectos.hacerModelo(elegido.id), nombre: `${p} · ${modelo}`, ...(coste ? { precio: { entrada: coste.entrada, salida: coste.salida } } : {}) }
}

export function servicioMedios(): ServicioMedios {
  servicio ??= new ServicioMedios({
    raiz: join(app.getPath('userData'), 'medios'),
    conectados: async () => [...enchufe().vista().filter((v) => v.conectada && CON_MEDIOS.includes(v.id)).map((v) => v.id), ...(brainInfo() ? [LOCAL] : [])],
    imagen: (m) => { const p = proveedor(m.proveedor); return p.openai ? p.openai.image(m.modelo) : p.google!.image(m.modelo) },
    voz: (m) => {
      if (m.proveedor === LOCAL) return generadorLocal((t) => mente().decir(t))
      const p = proveedor(m.proveedor); return generadorDeModelo(p.openai ? p.openai.speech(m.modelo) : p.google!.speech(m.modelo))
    },
    oido: (m: ModeloMedio) => {
      if (m.proveedor === LOCAL) return oirEnLocal((pcm, idioma) => mente().oir(pcm, idioma))
      const p = proveedor(m.proveedor); return oirConModelo(p.openai ? p.openai.transcription(m.modelo) : p.google!.transcription(m.modelo))
    },
    video: (m) => { const p = proveedor(m.proveedor); if (!p.google) throw new Error('Solo Google hace vídeo hoy.'); return p.google.video(m.modelo) },
    juez,
    ejecutar,
    fichasHerramientas: FICHAS_ESQUEMA,
    emitir: (e) => emitir('medios:progreso', e),
  })
  return servicio
}

let preferencias: PreferenciasInvestigar = { ...PREFERENCIAS_BASE }
const ficheroPreferencias = () => join(app.getPath('userData'), 'medios.json')

/** ¿Viajan crear_imagen, crear_voz y crear_video en este turno de la conversación? */
export const mediosViajan = (ultimoMensaje: string): boolean => viajanEnConversacion(preferencias, ultimoMensaje)

/** Para la conversación: primero el precio (sin gastar); con `confirmado`, crea, espera y devuelve el recibo. */
export async function crearMedioDesdeChat(nombre: NombreHerramienta, a: Record<string, unknown>): Promise<string> {
  const s = servicioMedios()
  const p = pedidoDeHerramienta(nombre, a)
  const r = await s.crear({ ...p, opciones: { ...p.opciones, carpeta: undefined } })
  if (!r.ok) return `No se pudo: ${r.error}`
  return resumenMedio(r.estado.estado === 'presupuesto' ? r.estado : await s.esperar(r.id), ServicioMedios.presupuesto)
}

/** Para las tareas del motor propio, solo si las encendiste: el permiso lleva el precio, y lo creado se queda en la
 *  carpeta `medios/` de la copia de la tarea (nunca fuera). */
export function herramientasDeMedios(o?: { cwd: string; pedirPermiso(p: { titulo: string; clase: 'execute' }): Promise<boolean> }): ToolSet {
  if (!preferencias.enTareas || !o) return {}
  return herramientasMedios(async (nombre, a) => {
    const s = servicioMedios()
    const p = pedidoDeHerramienta(nombre, a)
    const presupuesto = await s.crear({ ...p, opciones: { ...p.opciones, confirmado: false } })
    if (!presupuesto.ok) return `No se pudo: ${presupuesto.error}`
    const e = presupuesto.estado
    if (!(await o.pedirPermiso({ titulo: `Crear ${NOMBRE_TIPO[p.tipo]} con ${e.modelo?.nombre} (≈ ${dolares(e.presupuesto?.usd ?? null)})`, clase: 'execute' }))) {
      return 'La persona no dio permiso para gastar en esto. No insistas.'
    }
    const r = await s.crear({ ...p, opciones: { ...p.opciones, confirmado: true, carpeta: join(o.cwd, 'medios') } })
    return r.ok ? resumenMedio(await s.esperar(r.id), ServicioMedios.presupuesto) : `No se pudo: ${r.error}`
  })
}

export function registerMedios(o: { brainInfo: () => BrainInfo | null }): void {
  brainInfo = o.brainInfo
  const s = servicioMedios()
  ipcMain.handle('medios:proveedores', () => s.proveedores())
  // desde la ventana, siempre en <datos>/medios/<id>/: la carpeta de una tarea solo la pone una herramienta
  ipcMain.handle('medios:crear', (_e, p: unknown) => s.crear(p && typeof p === 'object' ? { ...(p as object), opciones: { ...((p as { opciones?: object }).opciones ?? {}), carpeta: undefined } } : p))
  ipcMain.handle('medios:estado', (_e, id: unknown) => s.estado(id))
  ipcMain.handle('medios:comprobar', (_e, ruta: unknown, pedido: unknown, opciones: unknown) => s.comprobar(ruta, pedido, opciones ?? {}))
  void leerPreferencias(ficheroPreferencias()).then((p) => { preferencias = p })
  ipcMain.handle('medios:preferencias', async () => (preferencias = await leerPreferencias(ficheroPreferencias())))
  ipcMain.handle('medios:ajustar', async (_e, c: unknown) => (preferencias = await guardarPreferencias(ficheroPreferencias(), c)))
}

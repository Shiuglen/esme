// «Investigar comprobado» conectado con Electron: la ventana (window.daimon.investigar), las IAs de la persona y la web.
// La IA se elige como en el resto de la casa: la primera con sitio de las de Esme (modelosDeEsme); el contraste, con la
// primera de OTRO proveedor. Las fichas van al Uso como las de cualquier tarea.
import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { leerConfig } from '../herramientas/config'
import { buscarWeb } from '../herramientas/web'
import { anotarConsumo, precioDe } from '../ipc-proveedores'
import { tallerParaProyectos } from '../ipc-taller'
import { keys } from '../keys'
import { modeloDeId } from '../motor-propio/modelos'
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { ToolSet } from 'ai'
import { herramientaInvestigar, resumenParaConversacion } from './herramienta'
import { leerFuente } from './leer'
import type { IA } from './nucleo'
import { PREFERENCIAS_BASE, guardarPreferencias, leerPreferencias, viajaEnConversacion } from './preferencias'
import type { PreferenciasInvestigar } from './tipos'
import { ServicioInvestigar } from './servicio'

let servicio: ServicioInvestigar | null = null
const ficheroPreferencias = () => join(app.getPath('userData'), 'investigar.json')
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }

/** Una IA con su nombre y su precio del catálogo (si lo hay). */
function iaDe(id: string, nombre: string): IA {
  const { proveedor, modelo } = modeloDeId(id)
  const p = precioDe(proveedor, modelo)
  return { modelo: tallerParaProyectos.hacerModelo(id), nombre, id, ...(p?.coste ? { precio: { entrada: p.coste.entrada, salida: p.coste.salida } } : {}) }
}

async function preparar() {
  const modelos = await tallerParaProyectos.modelos()
  if (!modelos.length) return { error: 'Esme aún no tiene con qué investigar: conecta una IA en Ajustes (con una clave de OpenRouter hay modelos gratis).' }
  const primera = modelos[0]
  const proveedor = modeloDeId(primera.id).proveedor
  const otra = modelos.find((m) => modeloDeId(m.id).proveedor !== proveedor)
  const cfg = leerConfig(join(app.getPath('userData'), 'herramientas.json'))
  return {
    web: {
      buscar: async (q: string) => (await buscarWeb(q, { brave: keys.get('brave'), searxng: cfg.searxng })).resultados,
      leer: (u: string, s?: AbortSignal) => leerFuente(u, fetch, s),
    },
    ia: iaDe(primera.id, primera.nombre),
    otra: otra ? iaDe(otra.id, otra.nombre) : null,
  }
}

export function servicioInvestigar(): ServicioInvestigar {
  servicio ??= new ServicioInvestigar({
    raiz: join(app.getPath('userData'), 'investigaciones'),
    preparar,
    leer: (u, s) => leerFuente(u, fetch, s),
    emitir: (p) => emitir('investigar:progreso', p),
    alAcabar: (e) => {
      emitir('investigar:fin', e)
      const f = e.recibo?.fichas
      if (f && (f.entrada || f.salida)) {
        const { proveedor, modelo } = modeloDeId(e.recibo!.modeloId ?? 'esme/' + e.recibo!.modelo)
        try { anotarConsumo({ ts: Date.now(), proveedor, modelo, entrada: f.entrada, salida: f.salida, origen: 'chat', titulo: `Investigar: ${e.pregunta.slice(0, 60)}` }) } catch { /* el Uso no frena una investigación */ }
      }
    },
  })
  return servicio
}

/** Para la herramienta de la conversación: empieza, espera y devuelve el recibo y el informe. */
export async function investigarDesdeChat(a: { pregunta: string; esfuerzo?: NivelEsfuerzo }): Promise<string> {
  const s = servicioInvestigar()
  const r = await s.empezar(a)
  if (!r.ok) return `No se pudo investigar: ${r.error}`
  return resumenParaConversacion(await s.esperar(r.id))
}
// la conversación decide al vuelo si la herramienta viaja: las preferencias, en memoria
let preferencias: PreferenciasInvestigar = { ...PREFERENCIAS_BASE }
/** ¿Viaja `investigar` en este turno? Si la encendiste o si tu último mensaje pide investigar. */
export const investigarViaja = (ultimoMensaje: string): boolean => viajaEnConversacion(preferencias, ultimoMensaje)

/** Para las tareas del motor propio: `investigar` solo si la persona la encendió para sus tareas. */
export const herramientasDeTareas = (): ToolSet => (preferencias.enTareas ? { investigar: herramientaInvestigar((a) => investigarDesdeChat(a)) } : {})

export function registerInvestigar(): void {
  const s = servicioInvestigar()
  ipcMain.handle('investigar:empezar', (_e, p: unknown) => s.empezar(p && typeof p === 'object' ? p as never : { pregunta: '' }))
  ipcMain.handle('investigar:estado', (_e, id: unknown) => s.estado(id))
  ipcMain.handle('investigar:lista', () => s.lista())
  ipcMain.handle('investigar:parar', (_e, id: unknown) => s.parar(id))
  ipcMain.handle('investigar:recomprobar', (_e, id: unknown) => s.recomprobar(id))
  void leerPreferencias(ficheroPreferencias()).then((p) => { preferencias = p })
  ipcMain.handle('investigar:preferencias', async () => (preferencias = await leerPreferencias(ficheroPreferencias())))
  ipcMain.handle('investigar:ajustar', async (_e, c: unknown) => (preferencias = await guardarPreferencias(ficheroPreferencias(), c)))
  app.on('before-quit', () => s.pararTodo())
}

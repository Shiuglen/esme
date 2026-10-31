// Proyectos en la app: el director (proyectos/director.ts) sobre el Taller de verdad, y los canales de la ventana.
// Cada proyecto vive en <datos de Esme>/proyectos/<id>/eventos.jsonl; tus plantillas, en
// <datos de Esme>/proyectos/plantillas-proyecto.json (si repites un id de casa, manda la tuya).
// Lo que llega de la ventana se comprueba en proyectos/canales.ts, y cada canal contesta { ok, … } o { ok: false, error }:
// la ventana nunca ve una excepción. El director no arranca hasta que el Taller ha cargado sus tareas: antes creería que
// se perdieron y las volvería a lanzar.
import { app, BrowserWindow, ipcMain } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { oirTaller, tallerParaProyectos } from './ipc-taller'
import { Almacen } from './proyectos/almacen'
import { Coordinadora } from './proyectos/coordinadora'
import { eventosDePedido, idDe, MAX_TEXTO, pedidoDeCrear, resumenDe, vistaDe, type ResumenProyecto } from './proyectos/canales'
import { Director, type Despertar } from './proyectos/director'
import type { Autor } from './proyectos/modelo'
import { desdePlantilla, juntarPlantillas, PLANTILLAS_CASA, type PlantillaProyecto } from './proyectos/plantillas'
import { puertoDelTaller } from './proyectos/puerto'
import { parcheCopia } from './taller/copias'
import type { Tarea } from './taller/taller'

const TU: Autor = { tipo: 'persona' }
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const idValido = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
const emitir = (canal: string, dato: unknown) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(canal, dato) }
const entrada = { ok: false as const, error: 'Datos no válidos.' }

let director: Director | null = null
// Lo que despierta a la coordinadora antes de que esté lista se guarda y se le da al arrancar.
const pendientes: Array<[string, Despertar]> = []
let alDespertar: (proyecto: string, d: Despertar) => void = (p, d) => { pendientes.push([p, d]) }

export function registerProyectos() {
  const dir = join(app.getPath('userData'), 'proyectos')
  const almacen = new Almacen(dir)
  const d = new Director({
    almacen,
    taller: puertoDelTaller({ taller: tallerParaProyectos.taller, elegirMotor: tallerParaProyectos.elegirMotor, preferido: tallerParaProyectos.preferido, parche: (c) => parcheCopia(c) }),
    alCambio: (id, e) => emitir('proyectos:cambio', { id, vista: vistaDe(e) }),
    despertar: (id, x) => alDespertar(id, x),
  })
  oirTaller((canal, dato) => {
    if (canal === 'cambio') void d.alCambiarTarea(dato as Tarea).catch((e) => console.error('[proyectos] no pude contar un cambio:', mensaje(e)))
    else if (canal === 'evento') { const x = dato as { id: string; evento: { tipo: string } }; d.alEventoTarea(x.id, x.evento) }
  })
  void tallerParaProyectos.listo().then(async (ok) => {
    if (!ok) { console.error('[proyectos] el Taller no cargó: los proyectos esperan'); return }
    director = d
    // la coordinadora piensa con los modelos de tus proveedores, como Esme en el Taller (lo gratis primero)
    const coord = new Coordinadora({ director: d, modelos: tallerParaProyectos.modelos, hacerModelo: tallerParaProyectos.hacerModelo, alPensar: (id, pensando) => emitir('proyectos:pensando', { id, pensando }) })
    app.once('will-quit', () => coord.cerrar())
    alDespertar = (p, x) => coord.despertar(p, x)
    for (const [p, x] of pendientes.splice(0)) coord.despertar(p, x)
    await d.arrancar()
  }).catch((e) => console.error('[proyectos] no arrancó:', mensaje(e)))

  const listo = () => { if (!director) throw new Error('Proyectos aún se está preparando: el Taller está cargando sus tareas.'); return director }
  const responde = async <T extends object>(f: () => Promise<T> | T) => { try { return { ok: true as const, ...(await f()) } } catch (e) { return { ok: false as const, error: mensaje(e) } } }
  const plantillas = () => {
    let tuyas: unknown = []
    try { tuyas = JSON.parse(readFileSync(join(dir, 'plantillas-proyecto.json'), 'utf8')) } catch { /* sin plantillas tuyas */ }
    return juntarPlantillas(PLANTILLAS_CASA, tuyas)
  }

  ipcMain.handle('proyectos:lista', () => responde(() => {
    const proyectos: ResumenProyecto[] = [], ajenos: Array<{ id: string; motivo: string }> = []
    for (const id of almacen.ids()) {
      try { const e = almacen.estado(id); if (e) proyectos.push(resumenDe(e)) } catch (e) { ajenos.push({ id, motivo: mensaje(e) }) }
    }
    return { proyectos: proyectos.sort((a, b) => b.actualizado - a.actualizado), ajenos }
  }))
  ipcMain.handle('proyectos:ver', (_e, id: unknown) => (idValido(id) ? responde(() => {
    const e = almacen.estado(id)
    if (!e) throw new Error(`No hay un proyecto «${id}».`)
    return { vista: vistaDe(e) }
  }) : entrada))
  ipcMain.handle('proyectos:plantillas', () => responde(() => plantillas()))
  ipcMain.handle('proyectos:crear', (_e, p: unknown) => {
    const c = pedidoDeCrear(p)
    if ('error' in c) return { ok: false, error: c.error }
    return responde(async () => {
      const pl: PlantillaProyecto | undefined = plantillas().plantillas.find((x) => x.id === c.plantilla)
      if (!pl) throw new Error(`No hay una plantilla «${c.plantilla}».`)
      const id = idDe(c.nombre ?? pl.nombre, almacen.ids())
      const e = await listo().crear(desdePlantilla(pl, { id, carpetas: c.carpeta ? [c.carpeta] : [], por: TU, valores: c.valores, ...(c.nombre ? { nombre: c.nombre } : {}), ...(c.objetivo ? { objetivo: c.objetivo } : {}) }))
      return { id, vista: vistaDe(e) }
    })
  })
  ipcMain.handle('proyectos:pedir', (_e, id: unknown, pedido: unknown) => {
    if (!idValido(id)) return entrada
    return responde(() => {
      const e = almacen.estado(id)
      if (!e) throw new Error(`No hay un proyecto «${id}».`)
      const evs = eventosDePedido(pedido, { por: TU, nuevoId: () => globalThis.crypto.randomUUID().slice(0, 12), hilos: e.orden })
      if ('error' in evs) throw new Error(evs.error)
      return { vista: vistaDe(listo().hacer(id, evs)) }
    })
  })
  ipcMain.handle('proyectos:decir', (_e, id: unknown, hilo: unknown, texto: unknown) => {
    if (!idValido(id) || !idValido(hilo) || typeof texto !== 'string' || !texto.trim() || texto.length > MAX_TEXTO) return entrada
    return responde(async () => { const r = await listo().decirAHilo(id, hilo, texto); return { vista: vistaDe(r.estado), entregado: r.entregado, ...(r.error ? { aviso: r.error } : {}) } })
  })
  ipcMain.handle('proyectos:parar', (_e, id: unknown, hilo: unknown) => (idValido(id) && idValido(hilo) ? responde(async () => ({ vista: vistaDe(await listo().pararHilo(id, hilo)) })) : entrada))
  ipcMain.handle('proyectos:reintentar', (_e, id: unknown, hilo: unknown) => (idValido(id) && idValido(hilo) ? responde(() => ({ vista: vistaDe(listo().reintentarHilo(id, hilo)) })) : entrada))
  ipcMain.handle('proyectos:traer', (_e, id: unknown, hilo: unknown) => {
    if (!idValido(id) || !idValido(hilo)) return entrada
    return responde(async () => {
      const r = await listo().traer(id, hilo)
      if (!r.ok) throw new Error(r.error)
      return { vista: vistaDe(almacen.estado(id)!) }
    })
  })
}

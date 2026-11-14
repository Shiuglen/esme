// La puerta, del lado de la app: el renderer NO habla con el cerebro (que es Python). Pide por IPC y el proceso
// principal habla con el cerebro por la puerta (`mente/cliente.ts`). Así el token de la mente no sale del proceso
// principal: la ventana es la parte menos de fiar de la casa y no necesita la llave de la memoria.
import { basename } from 'node:path'
import { clipboard, dialog, ipcMain } from 'electron'
import type { BrainInfo } from '../brain-process'
import { ClienteCerebro, type DondeHechos } from './cliente'
import { entradaParaCopiar } from './compartir'
import { equipoActivo } from '../equipo/activo'
import { recordarConEquipo } from '../equipo/equipo'

export type Resultado<T> = { ok: true; dato: T } | { ok: false; error: string }

export type Opciones = {
  brainInfo: () => BrainInfo | null
  /** Para los tests: la puerta con un fetch falso. */
  http?: typeof fetch
  /** A dónde se reenvían los eventos de la mente (SSE) para que la ventana los vea. */
  emitir?: (evento: unknown) => void
}

export function registerMente(o: Opciones) {
  const conMente = async <T>(fn: (c: ClienteCerebro) => Promise<T>): Promise<Resultado<T>> => {
    const i = o.brainInfo()
    if (!i) return { ok: false, error: 'La memoria no está disponible ahora mismo.' }
    try { return { ok: true, dato: await fn(new ClienteCerebro(i, o.http)) } }
    catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'la memoria falló' } }
  }

  ipcMain.handle('mente:salud', () => conMente((c) => c.salud()))
  // el rumbo: para qué trabaja esta mente
  ipcMain.handle('mente:rumbo', () => conMente((c) => c.rumbo()))
  ipcMain.handle('mente:rumbo:mover', (_e, accion: unknown, datos: unknown) =>
    conMente((c) => c.moverRumbo(String(accion ?? ''), (datos ?? {}) as Record<string, unknown>)))
  ipcMain.handle('mente:recuerdos', (_e, q: unknown, limit: unknown) => conMente((c) => c.recuerdos(String(q ?? ''), Number(limit) || 20)))
  ipcMain.handle('mente:recordar', (_e, query: unknown, opts: unknown) => conMente((c) => recordarConEquipo(c, equipoActivo(), String(query ?? ''), (opts ?? {}) as { motor?: string; budget?: number; who?: string })))
  ipcMain.handle('mente:escribir', (_e, texto: unknown, kind: unknown, o: unknown) => {
    // con `tema` (su casilla) y `carpeta` (su proyecto), lo que escribes es un hecho: lo dice la persona, así que sustituye
    const d = (o ?? {}) as { tema?: unknown; carpeta?: unknown; vence?: unknown }
    return conMente((c) => c.escribir(String(texto ?? ''), String(kind ?? 'note'), undefined,
      { ...(typeof d.tema === 'string' && d.tema.trim() ? { tema: d.tema } : {}), ...(typeof d.carpeta === 'string' && d.carpeta ? { carpeta: d.carpeta } : {}),
        ...(typeof d.vence === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d.vence) ? { vence: d.vence } : {}) }))
  })
  // Los hechos: lo que vale hoy (de ti y del proyecto de una carpeta), su historia, lo que valía en una fecha y lo que decides.
  const donde = (o: unknown): DondeHechos => {
    const d = (o ?? {}) as { carpeta?: unknown; todos?: unknown }
    return { ...(typeof d.carpeta === 'string' && d.carpeta ? { carpeta: d.carpeta } : {}), ...(d.todos === true ? { todos: true } : {}) }
  }
  ipcMain.handle('mente:hechos', (_e, o: unknown) => conMente((c) => c.hechos(donde(o))))
  ipcMain.handle('mente:hechos:historia', (_e, n: unknown) => conMente((c) => c.historiaDeHecho(Number(n) || 0)))
  ipcMain.handle('mente:hechos:en', (_e, cuando: unknown, o: unknown) => conMente((c) => c.hechosEn(String(cuando ?? ''), donde(o))))
  ipcMain.handle('mente:hechos:mover', (_e, n: unknown, accion: unknown) => {
    if (accion !== 'elegir' && accion !== 'ambos' && accion !== 'fijar' && accion !== 'soltar') return { ok: false, error: 'Eso no se puede hacer con un hecho.' }
    return conMente((c) => c.moverHecho(Number(n) || 0, accion))
  })
  // Los episodios: las tareas que la mente recuerda, cómo acabaron y cómo le fue a cada IA; y las parecidas a un encargo.
  ipcMain.handle('mente:episodios', (_e, o: unknown) => {
    const d = (o ?? {}) as { carpeta?: unknown; limite?: unknown }
    return conMente((c) => c.episodios({ ...(typeof d.carpeta === 'string' && d.carpeta ? { carpeta: d.carpeta } : {}),
      ...(typeof d.limite === 'number' && d.limite > 0 ? { limite: d.limite } : {}) }))
  })
  ipcMain.handle('mente:episodios:parecidas', (_e, texto: unknown, o: unknown) => {
    const d = (o ?? {}) as { carpeta?: unknown; tarea?: unknown }
    return conMente((c) => c.parecidas(String(texto ?? ''), { ...(typeof d.carpeta === 'string' && d.carpeta ? { carpeta: d.carpeta } : {}),
      ...(typeof d.tarea === 'string' && d.tarea ? { tarea: d.tarea } : {}) }))
  })
  ipcMain.handle('mente:feedback', (_e, ids: unknown, useful: unknown, query: unknown) => conMente((c) => c.feedback(Array.isArray(ids) ? ids.map(String).filter((i) => !i.startsWith('equipo:')) : [], Boolean(useful), String(query ?? ''))))
  ipcMain.handle('mente:olvidar', (_e, id: unknown) => conMente((c) => c.olvidar(String(id ?? ''))))
  ipcMain.handle('mente:ingerir', (_e, paths: unknown) => conMente((c) => c.ingerir(Array.isArray(paths) ? paths.map(String) : [])))
  // Trae tu historial (ChatGPT, Claude.ai). Dos pasos, y la ruta nunca sale de aquí: la ventana pide elegir y el
  // proceso principal abre el diálogo y se la queda; la ventana sólo ve el nombre del fichero. Traer lleva lo
  // elegido (y se olvida): una ventana comprometida no puede hacer que la mente lea un fichero que tú no elegiste.
  let historialElegido: string | null = null
  ipcMain.handle('mente:historial:elegir', async () => {
    const r = await dialog.showOpenDialog({
      title: 'Tu exportación de ChatGPT o de Claude',
      properties: ['openFile'],
      filters: [{ name: 'Exportación', extensions: ['zip', 'json'] }],
    })
    historialElegido = r.canceled ? null : (r.filePaths[0] ?? null)
    return { ok: true, dato: historialElegido ? { nombre: basename(historialElegido) } : null }
  })
  ipcMain.handle('mente:historial:traer', async (_e, respuestas: unknown) => {
    const ruta = historialElegido
    historialElegido = null
    if (!ruta) return { ok: false, error: 'Elige primero la exportación.' }
    const r = await conMente((c) => c.traerHistorial(ruta, respuestas !== false))
    return r.ok && !r.dato.ok ? { ok: false, error: r.dato.error } : r
  })
  ipcMain.handle('mente:atlas', () => conMente((c) => c.atlas()))
  // El espejo: entender un programa (tarda lo que tarda REA: el reloj va largo) y ver el informe.
  ipcMain.handle('mente:espejo', (_e, ruta: unknown, motivo: unknown) =>
    conMente((c) => c.absorberPrograma(String(ruta ?? ''), String(motivo ?? ''))))
  ipcMain.handle('mente:espejo:comparar', (_e, ruta: unknown, contra: unknown) =>
    conMente((c) => c.compararProgramas(String(ruta ?? ''), String(contra ?? ''))))
  // Las tareas que el creador repite: la mente propone la skill, el usuario la decide.
  ipcMain.handle('mente:repeticiones', () => conMente((c) => c.repeticiones()))
  // Las herramientas que el equipo echa de menos: lo que falló y se repitió.
  ipcMain.handle('mente:necesidad', () => conMente((c) => c.necesidad()))
  // La puerta del Taller: encargos que llegaron de fuera y esperan tu aprobación (la creación
  // la hace el Taller, no la mente: aquí sólo se pregunta y se contesta).
  ipcMain.handle('mente:tallerEncargos', () => conMente((c) => c.encargosDeFuera()))
  ipcMain.handle('mente:tallerEncargoResponder', (_e, id: unknown, decision: unknown) =>
    (typeof id === 'string' && id.startsWith('enc-') && (decision === 'aceptado' || decision === 'rechazado')
      ? conMente((c) => c.responderEncargo(id, decision))
      : Promise.resolve({ ok: false as const, error: 'La decisión es aceptado o rechazado, y el id es de la cola.' })))
  ipcMain.handle('mente:memoria', (_e, id: unknown) => conMente((c) => c.memoria(String(id ?? ''))))
  ipcMain.handle('mente:oir', (_e, pcm: unknown, idioma: unknown) => conMente((c) => c.oir(pcm as ArrayBuffer, String(idioma ?? 'es'))))
  ipcMain.handle('mente:decir', (_e, texto: unknown) => conMente((c) => c.decir(String(texto ?? ''))))

  // Los eventos (SSE) los lee el proceso principal y los reenvía: la ventana no abre flujos ni lleva el token.
  let lector: AbortController | null = null
  ipcMain.handle('mente:eventos', async () => {
    const i = o.brainInfo()
    if (!i) return { ok: false, error: 'La memoria no está disponible ahora mismo.' }
    lector?.abort()
    const ctrl = new AbortController()
    lector = ctrl
    const c = new ClienteCerebro(i, o.http)
    void c.eventos((e) => o.emitir?.(e), ctrl.signal).catch(() => { /* se cerró la mente */ })
    return { ok: true }
  })
  ipcMain.handle('mente:eventos:parar', () => { lector?.abort(); lector = null; return { ok: true } })

  // La entrada de tu mente para dársela a otra IA. El token **no** vuelve al renderer:
  // se compone aquí y va al portapapeles; la ventana sólo se entera de que se copió.
  ipcMain.handle('mente:copiarEntrada', () => {
    const i = o.brainInfo()
    if (!i) return { ok: false, error: 'La memoria no está disponible ahora mismo.' }
    clipboard.writeText(entradaParaCopiar(i.url, i.token))
    return { ok: true }
  })
}

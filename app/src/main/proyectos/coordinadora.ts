// La coordinadora: la que conversa contigo, propone el plan y reparte el trabajo. Es un modelo (lo gratis primero, de
// tus proveedores) con las mismas herramientas que tendría una persona en el proyecto: crear un hilo, decirle algo,
// preguntarte, anotar, ajustar, parar, reintentar, traer y cerrar. No decide CUÁNDO arranca nada (eso es el plan) y
// lo que hace pasa por el director, que no apunta nada que no case con el proyecto.
// Se despierta por lo que pasa (tu mensaje, tu decisión, un hilo que acaba, falla o te espera), junta lo que llega en
// un momento y piensa una vez; mientras nada pasa, no gasta nada. Si ningún modelo contesta, lo dice y los hilos siguen.
import { generateText, stepCountIs, tool, type LanguageModel, type ToolSet } from 'ai'
import { z } from 'zod'
import { eventosDePedido } from './canales'
import { NADA, sistemaCoordinadora, situacion } from './coordinadora-contexto'
import type { Despertar, Director } from './director'
import type { Autor, EstadoProyecto, EventoProyecto } from './modelo'
import { planificar } from './plan'
import { DONDE_CLAVES } from '../donde-claves'

const COORD: Autor = { tipo: 'coordinadora' }
const ESME: Autor = { tipo: 'esme' }
/** Cuántos modelos se prueban por vuelta si los primeros fallan (cada uno de un proveedor distinto si se puede). */
const INTENTOS = 3

export type DepsCoordinadora = {
  director: Pick<Director, 'estado' | 'hacer' | 'decirAHilo' | 'pararHilo' | 'reintentarHilo' | 'traer'>
  /** Los modelos con los que puede pensar, lo gratis primero (ids «proveedor/modelo»). */
  modelos(): Promise<Array<{ id: string; nombre: string }>>
  hacerModelo(id: string): LanguageModel
  /** Cuánto junta lo que la despierta antes de pensar. */
  esperaMs?: number
  pasos?: number
  nuevoId?: () => string
  /** Para la vista: cuándo empieza y acaba de pensar. */
  alPensar?: (proyecto: string, pensando: boolean) => void
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
const proveedor = (id: string) => id.split('/')[0]

/** Lo que no la despierta: que un hilo arranque o vuelva a la cola no pide juicio. */
const importa = (d: Despertar) => d.tipo !== 'hilo' || !['trabajando', 'en-cola'].includes(d.estado)

export class Coordinadora {
  private readonly d: DepsCoordinadora
  private colas = new Map<string, Despertar[]>()
  private relojes = new Map<string, ReturnType<typeof setTimeout>>()
  private vueltas = new Map<string, Promise<void>>()

  constructor(d: DepsCoordinadora) { this.d = d }

  /** Algo pasó en un proyecto: se apunta y, pasado un momento (por si llega más), piensa. */
  despertar(proyecto: string, d: Despertar): void {
    if (!importa(d)) return
    const cola = this.colas.get(proyecto) ?? []
    cola.push(d)
    this.colas.set(proyecto, cola)
    if (this.relojes.has(proyecto)) return
    this.relojes.set(proyecto, setTimeout(() => { this.relojes.delete(proyecto); void this.pensar(proyecto) }, this.d.esperaMs ?? 1_500))
  }

  /** Piensa ya con lo que haya en su cola. Una vuelta a la vez por proyecto: si llega otra, va detrás. */
  pensar(proyecto: string): Promise<void> {
    const previa = this.vueltas.get(proyecto) ?? Promise.resolve()
    const esta = previa.then(() => this.vuelta(proyecto)).catch((e) => console.error('[coordinadora]', mensaje(e)))
    this.vueltas.set(proyecto, esta)
    return esta
  }

  /** Para que no quede nada colgado al cerrar la app. */
  cerrar(): void { for (const r of this.relojes.values()) clearTimeout(r); this.relojes.clear() }

  private async vuelta(proyecto: string): Promise<void> {
    const porque = this.colas.get(proyecto)?.splice(0) ?? []
    const e = this.d.director.estado(proyecto)
    if (!porque.length || !e) return
    // un proyecto en pausa o cerrado solo piensa si le hablas
    if (e.proyecto.estado !== 'activo' && !porque.some((x) => x.tipo === 'mensaje')) return
    this.d.alPensar?.(proyecto, true)
    try {
      const candidatos = await this.modelosPara(e)
      if (!candidatos.length) return this.avisar(proyecto, `La coordinadora no tiene con qué pensar: pega una clave en ${DONDE_CLAVES} (con una de OpenRouter hay modelos gratis). Los hilos siguen solos.`)
      const errores: string[] = []
      for (const id of candidatos) {
        try {
          const r = await generateText({ model: this.d.hacerModelo(id), system: sistemaCoordinadora(e), prompt: situacion(e, porque), tools: this.herramientas(proyecto, e), stopWhen: stepCountIs(this.d.pasos ?? 10) })
          const evs: EventoProyecto[] = [{ tipo: 'uso', entrada: r.totalUsage.inputTokens ?? 0, salida: r.totalUsage.outputTokens ?? 0 }]
          const texto = r.text.trim()
          if (texto && !texto.startsWith(NADA)) evs.push({ tipo: 'mensaje', id: this.id(), por: COORD, a: { proyecto: true }, texto })
          this.d.director.hacer(proyecto, evs)
          return
        } catch (err) { errores.push(`${id}: ${mensaje(err)}`) }
      }
      this.avisar(proyecto, `La coordinadora no pudo pensar (${errores.join(' · ')}). Los hilos siguen solos; escríbele cuando quieras y lo vuelve a intentar.`)
    } finally { this.d.alPensar?.(proyecto, false) }
  }

  /** El modelo que pide el proyecto primero; después los gratis, uno por proveedor antes de repetir proveedor. */
  private async modelosPara(e: EstadoProyecto): Promise<string[]> {
    const todos = (await this.d.modelos().catch(() => [])).map((m) => m.id)
    const pedido = e.proyecto.coordinadora?.modelo
    const orden = [...(pedido ? [pedido] : []), ...todos.filter((x) => x !== pedido)]
    const vistos = new Set<string>(), primero: string[] = [], luego: string[] = []
    for (const id of orden) (vistos.has(proveedor(id)) ? luego : primero).push(id), vistos.add(proveedor(id))
    return [...primero, ...luego].slice(0, INTENTOS)
  }

  /** Un aviso de Esme en la conversación, sin repetirlo si ya es lo último que se dijo. */
  private avisar(proyecto: string, texto: string): void {
    const e = this.d.director.estado(proyecto)
    if (e?.mensajes.filter((m) => 'proyecto' in m.a).at(-1)?.texto === texto) return
    this.d.director.hacer(proyecto, [{ tipo: 'mensaje', id: this.id(), por: ESME, a: { proyecto: true }, texto }])
  }

  private id() { return this.d.nuevoId?.() ?? globalThis.crypto.randomUUID().slice(0, 12) }

  private herramientas(proyecto: string, e0: EstadoProyecto): ToolSet {
    const dir = this.d.director
    const autonomia = e0.proyecto.autonomia
    const ahora = () => dir.estado(proyecto)!
    // lo que falla vuelve al modelo como texto: así puede corregirse en el paso siguiente
    const seguro = <T,>(f: (i: T) => Promise<string> | string) => async (i: T) => { try { return await f(i) } catch (err) { return `No se pudo: ${mensaje(err)}` } }
    const hilo = z.string().min(1).describe('El id del hilo (el que va delante de su título en «Los hilos»).')
    const t: ToolSet = {
      crear_hilo: tool({
        description: 'Crea un hilo: una parte del trabajo que hará un agente solo, en su copia. Arranca cuando el plan lo diga (sus dependencias, el cupo y sus zonas).',
        inputSchema: z.object({
          titulo: z.string().min(1).max(200).describe('Corto y con verbo: «Arreglar el botón de exportar».'),
          encargo: z.string().min(1).describe('Qué tiene que hacer, dónde y cómo se comprueba. El agente no ve esta conversación: escríbele todo lo que necesita.'),
          dependeDe: z.array(z.string()).optional().describe('Ids de hilos que tienen que acabar antes (solo de los que ya existen).'),
          zonas: z.array(z.string()).optional().describe('Rutas o globs donde trabaja («app/src/renderer/**»): dos hilos con zonas que se pisan no trabajan a la vez.'),
          motor: z.string().optional().describe('El agente que lo hace (claude, gemini, qwen, opencode, esme…). Sin él, elige Esme por lo que mejor ha funcionado.'),
        }),
        execute: seguro((i: { titulo: string; encargo: string; dependeDe?: string[]; zonas?: string[]; motor?: string }) => {
          const evs = eventosDePedido({ que: 'hilo', ...i }, { por: COORD, nuevoId: () => this.id(), hilos: ahora().orden })
          if ('error' in evs) return `No se pudo: ${evs.error}`
          const nuevo = evs[0] as Extract<EventoProyecto, { tipo: 'hilo' }>
          if (autonomia === 'pregunta') evs.push({ tipo: 'decision', id: this.id(), hilo: nuevo.id, bloquea: true, recomendada: 0, por: COORD, pregunta: `¿Arranco «${nuevo.titulo}»?`,
            opciones: [{ etiqueta: 'Sí, arráncalo', consecuencia: 'Empieza en cuanto le toque.' },
              { etiqueta: 'No', consecuencia: 'Se para y no se lanza.', efectos: [{ tipo: 'hilo-estado', hilo: nuevo.id, estado: 'parado', motivo: 'dijiste que no' }] }] })
          dir.hacer(proyecto, evs)
          return `Creé el hilo ${nuevo.id}.${autonomia === 'pregunta' ? ' Espera a que la persona diga que sí.' : ''}`
        }),
      }),
      decir_a_hilo: tool({
        description: 'Le dice algo al agente de un hilo. Si trabaja, le llega ya sin cortar lo hecho; si no ha arrancado, lo leerá en su encargo.',
        inputSchema: z.object({ hilo, texto: z.string().min(1) }),
        execute: seguro(async (i: { hilo: string; texto: string }) => {
          const r = await dir.decirAHilo(proyecto, i.hilo, i.texto, COORD)
          return r.entregado ? 'Se lo dije.' : r.error ? `Lo apunté, pero no le llegó: ${r.error}` : 'Lo apunté: lo leerá en su encargo cuando arranque.'
        }),
      }),
      preguntar: tool({
        description: 'Le pregunta algo a la persona, con 2 a 4 opciones y una recomendada. Mientras no conteste, el trabajo sigue por la recomendada, salvo que bloquee un hilo.',
        inputSchema: z.object({
          pregunta: z.string().min(1).max(300),
          opciones: z.array(z.object({ etiqueta: z.string().min(1).max(60), consecuencia: z.string().max(300).describe('Qué pasa si la elige.') })).min(2).max(4),
          recomendada: z.number().int().min(0).describe('La posición (desde 0) de la que recomiendas.'),
          motivo: z.string().max(300).optional().describe('Por qué la recomiendas.'),
          hilo: z.string().optional().describe('El hilo al que afecta.'),
          bloquea: z.boolean().optional().describe('Si el hilo no puede arrancar sin la respuesta (lo que viene no tiene vuelta atrás).'),
        }),
        execute: seguro((i: { pregunta: string; opciones: Array<{ etiqueta: string; consecuencia: string }>; recomendada: number; motivo?: string; hilo?: string; bloquea?: boolean }) => {
          dir.hacer(proyecto, [{ tipo: 'decision', id: this.id(), pregunta: i.pregunta, opciones: i.opciones, recomendada: i.recomendada, por: COORD,
            ...(i.motivo ? { motivo: i.motivo } : {}), ...(i.hilo ? { hilo: i.hilo } : {}), ...(i.bloquea ? { bloquea: true } : {}) }])
          return 'Se lo pregunté.'
        }),
      }),
      anotar: tool({
        description: 'Anota lo que el proyecto ya sabe y sirve a todos los hilos (una nota por tema; el mismo tema crea su versión siguiente).',
        inputSchema: z.object({ tema: z.string().min(1).max(80), texto: z.string().min(1) }),
        execute: seguro((i: { tema: string; texto: string }) => { dir.hacer(proyecto, [{ tipo: 'nota', tema: i.tema, texto: i.texto, autor: COORD }]); return 'Anotado.' }),
      }),
      parar_hilo: tool({
        description: 'Para un hilo (y a su agente, si trabaja).',
        inputSchema: z.object({ hilo, motivo: z.string().min(1).max(200) }),
        execute: seguro(async (i: { hilo: string; motivo: string }) => { await dir.pararHilo(proyecto, i.hilo, `la coordinadora: ${i.motivo}`); return 'Parado.' }),
      }),
      reintentar_hilo: tool({
        description: 'Vuelve a poner en la cola un hilo que falló o se paró: arrancará con una tarea nueva. Si hace falta decirle algo antes, usa decir_a_hilo.',
        inputSchema: z.object({ hilo }),
        execute: seguro((i: { hilo: string }) => { dir.reintentarHilo(proyecto, i.hilo); return 'Vuelve a la cola.' }),
      }),
      ajustar: tool({
        description: 'Ajusta el proyecto: cuántos hilos trabajan a la vez (cupo) o sus reglas. El presupuesto, la autonomía y cerrar o pausar son de la persona: pregúntaselo.',
        inputSchema: z.object({ cupo: z.number().int().min(1).max(16).optional(), reglas: z.array(z.string().min(1)).optional() }),
        execute: seguro((i: { cupo?: number; reglas?: string[] }) => {
          const evs = eventosDePedido({ que: 'ajustar', cambios: i }, { por: COORD, nuevoId: () => this.id(), hilos: [] })
          if ('error' in evs) return 'No se pudo: no hay nada que ajustar.'
          dir.hacer(proyecto, evs)
          return 'Ajustado.'
        }),
      }),
      cerrar: tool({
        description: 'Da el proyecto por hecho, con un resumen de lo que se entregó. Solo cuando ya no queda nada por hacer.',
        inputSchema: z.object({ resumen: z.string().min(1) }),
        execute: seguro((i: { resumen: string }) => {
          const e = ahora()
          const faltan = e.orden.filter((x) => !['hecho', 'fallido', 'parado'].includes(e.hilos[x].estado))
          if (faltan.length || !planificar(e).terminado) return `Aún no: quedan hilos sin acabar (${faltan.join(', ') || 'ninguno creado'}).`
          dir.hacer(proyecto, [{ tipo: 'mensaje', id: this.id(), por: COORD, a: { proyecto: true }, texto: i.resumen }, { tipo: 'ajuste', cambios: { estado: 'hecho' }, por: COORD }])
          return 'Cerrado.'
        }),
      }),
    }
    if (autonomia === 'manos-libres') t.traer_hilo = tool({
      description: 'Trae a la carpeta de la persona lo que hizo un hilo que está para revisar (con deshacer).',
      inputSchema: z.object({ hilo }),
      execute: seguro(async (i: { hilo: string }) => { const r = await dir.traer(proyecto, i.hilo); return r.ok ? 'Traído.' : `No se pudo: ${r.error}` }),
    })
    return t
  }
}

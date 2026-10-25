// El idioma del AI SDK (las partes de su flujo) traducido al del Taller (sus eventos): el texto, lo pensado, cada
// herramienta con su título y su estado, el uso acumulado de la sesión y el error del proveedor —que el SDK no lanza:
// llega como una parte más (la lección de `bombear` en chat.ts)—. Sin red ni estado del mundo: lo que entra, lo que sale.
import type { EventoMotor } from '../motores/sesion-acp'
import { CLASE, tituloDe } from './herramientas'

const MAX_DETALLE = 4000
type Uso = { inputTokens?: number; outputTokens?: number; reasoningTokens?: number
  inputTokenDetails?: { noCacheTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }
  outputTokenDetails?: { reasoningTokens?: number } }

export type UsoSesion = { entrada: number; salida: number; pensamiento: number; cacheLectura: number; cacheEscritura: number }
export const nuevoUso = (): UsoSesion => ({ entrada: 0, salida: 0, pensamiento: 0, cacheLectura: 0, cacheEscritura: 0 })
const recorte = (s: string) => (s.length > MAX_DETALLE ? `${s.slice(0, MAX_DETALLE)}…` : s)
const mensajeDe = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message
  : typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : JSON.stringify(e))

export class Traductor {
  error: string | null = null
  pasos = 0                          // los pasos del turno (cada respuesta del modelo, con o sin herramientas)
  ultimoFin: string | undefined      // por qué acabó el último: 'stop' es que terminó solo
  hechas: string[] = []              // los títulos de lo que hizo: si le interrumpes, la conversación lo recuerda
  texto = ''                         // lo que iba diciendo
  /** El uso es de la SESIÓN, no del turno: la sesión presta el mismo a cada turno, así el contador nunca baja (uso.ts). */
  constructor(private readonly alEvento: (e: EventoMotor) => void, private readonly uso: UsoSesion = nuevoUso()) {}

  parte(p: unknown): void {
    const x = p as { type: string; [k: string]: unknown }
    switch (x.type) {
      case 'text-delta': if (x.text) { this.texto += String(x.text); this.alEvento({ tipo: 'texto', texto: String(x.text) }) } return
      case 'reasoning-delta': if (x.text) this.alEvento({ tipo: 'pensamiento', texto: String(x.text) }); return
      case 'tool-call': {
        const nombre = String(x.toolName), input = (x.input ?? {}) as { ruta?: unknown }
        this.hechas.push(tituloDe(nombre, input))
        this.alEvento({ tipo: 'herramienta', id: String(x.toolCallId), titulo: tituloDe(nombre, input), clase: CLASE[nombre] ?? 'other', nombre,
          estado: 'in_progress', ...(typeof input.ruta === 'string' ? { rutas: [input.ruta] } : {}) })
        return
      }
      // de lo que devuelve una herramienta solo viaja lo que dijo una orden o lo que opinaron otros modelos: lo leído pesa y no se pinta
      case 'tool-result':
        this.alEvento({ tipo: 'herramienta', id: String(x.toolCallId), estado: 'completed',
          ...((x.toolName === 'ejecutar' || x.toolName === 'consultar') && typeof x.output === 'string' ? { detalle: recorte(x.output) } : {}) })
        return
      case 'tool-error': this.alEvento({ tipo: 'herramienta', id: String(x.toolCallId), estado: 'failed', detalle: recorte(mensajeDe(x.error)) }); return
      case 'finish-step': {
        // acumulado en la sesión: el Taller saca el delta de cada turno (uso.ts); la caché, aparte, como en el chat
        this.pasos++
        this.ultimoFin = typeof x.finishReason === 'string' ? x.finishReason : undefined
        const u = (x.usage ?? {}) as Uso
        const lectura = u.inputTokenDetails?.cacheReadTokens ?? 0, escritura = u.inputTokenDetails?.cacheWriteTokens ?? 0
        this.uso.entrada += u.inputTokenDetails?.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - lectura - escritura)
        this.uso.salida += u.outputTokens ?? 0
        this.uso.pensamiento += u.outputTokenDetails?.reasoningTokens ?? u.reasoningTokens ?? 0
        this.uso.cacheLectura += lectura
        this.uso.cacheEscritura += escritura
        this.alEvento({ tipo: 'uso', ...this.uso })
        return
      }
      case 'error': this.error = mensajeDe(x.error); return
      default: return
    }
  }
}

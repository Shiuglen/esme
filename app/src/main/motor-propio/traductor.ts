// El idioma del AI SDK (las partes de su flujo) traducido al del Taller (sus eventos): el texto, lo pensado, cada
// herramienta con su título y su estado, el uso acumulado de la sesión y el error del proveedor —que el SDK no lanza:
// llega como una parte más (la lección de `bombear` en chat.ts)—. Sin red ni estado del mundo: lo que entra, lo que sale.
import type { EventoMotor } from '../motores/sesion-acp'
import { CLASE, tituloDe } from './herramientas'

const MAX_DETALLE = 4000
type Uso = { inputTokens?: number; outputTokens?: number; reasoningTokens?: number
  inputTokenDetails?: { noCacheTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }
  outputTokenDetails?: { reasoningTokens?: number } }

/** Lo gastado en la sesión. `llamadas` son las del propio motor al modelo (las consultas a otros no cuentan); `conCache`,
 *  si el proveedor ha contado algo de su caché alguna vez. */
export type UsoSesion = { entrada: number; salida: number; pensamiento: number; cacheLectura: number; cacheEscritura: number; llamadas: number; conCache: boolean }
export const nuevoUso = (): UsoSesion => ({ entrada: 0, salida: 0, pensamiento: 0, cacheLectura: 0, cacheEscritura: 0, llamadas: 0, conCache: false })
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
        // Cada paso es una llamada al modelo. El uso va acumulado en la sesión y lo dice (`modo`): el Taller saca el
        // delta de cada turno sin adivinar (uso.ts). La caché, aparte, como en el chat.
        this.pasos++
        this.ultimoFin = typeof x.finishReason === 'string' ? x.finishReason : undefined
        const u = (x.usage ?? {}) as Uso, s = this.uso
        const lectura = u.inputTokenDetails?.cacheReadTokens ?? 0, escritura = u.inputTokenDetails?.cacheWriteTokens ?? 0
        const nueva = u.inputTokenDetails?.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - lectura - escritura)
        // la mochila: lo que leyó la primera llamada de la sesión antes de trabajar (instrucciones, herramientas y el encargo)
        const base = s.llamadas === 0 ? nueva + lectura + escritura : 0
        s.llamadas++
        s.entrada += nueva
        s.salida += u.outputTokens ?? 0
        s.pensamiento += u.outputTokenDetails?.reasoningTokens ?? u.reasoningTokens ?? 0
        s.cacheLectura += lectura
        s.cacheEscritura += escritura
        // El proveedor que no cuenta su caché llega aquí como un 0 (lo pone el SDK por él). Callar no es un 0: la caché
        // solo viaja desde que cuenta algo; si no, la vista diría «0 % releer» de quien lo releyó todo a precio entero.
        s.conCache ||= lectura + escritura > 0
        this.alEvento({ tipo: 'uso', entrada: s.entrada, salida: s.salida, pensamiento: s.pensamiento,
          ...(s.conCache ? { cacheLectura: s.cacheLectura, cacheEscritura: s.cacheEscritura } : {}),
          modo: 'acumulado', llamadas: 1, ...(base > 0 ? { base } : {}) })
        return
      }
      case 'error': this.error = mensajeDe(x.error); return
      default: return
    }
  }
}

// Los tipos de la voz que ve la ventana (window.daimon.voz). Solo tipos: bridge.ts los importa con `import type`.
import type { ModoVoz } from './elegir'
import type { Latencia, ResumenVoz } from './medida'
import type { EventoVoz } from './turnos'

export type { ModoVoz } from './elegir'
export type { MedidaTurno, ResumenVoz } from './medida'
export type { AccionVista, EstadoVoz, EventoVoz } from './turnos'

/** Un modelo fijado por ti (sin él, decide el modo). `nombre`: la voz del proveedor («alloy», «Kore»…). */
export type FijadoVoz = { proveedor: string; modelo?: string; nombre?: string }

export type PreferenciasVoz = {
  /** local: nada sale de tu ordenador · rapido: la menor latencia medida · barato: lo que menos cuesta. */
  modo: ModoVoz
  /** Idioma en que hablas («es», «en»…). */
  idioma: string
  voz?: FijadoVoz
  oido?: FijadoVoz
}

/** Un oído, una voz o una IA para pensar que puedes usar, con lo medido en tus turnos. */
export type OpcionVoz = { clave: string; proveedor: string; nombre: string; local: boolean; precio: number | null; medido: Latencia | null }
export type EleccionVista = { ok: true; clave: string; nombre: string; local: boolean; porque: string } | { ok: false; error: string }

export type DisponibleVoz = {
  oidos: OpcionVoz[]
  voces: OpcionVoz[]
  pensar: OpcionVoz[]
  /** Lo que se usaría ahora con tus preferencias. */
  eleccion: { oido: EleccionVista; voz: EleccionVista; pensar: EleccionVista }
  /** Las tres partes son de tu ordenador: nada de lo que digas sale a internet. */
  todoLocal: boolean
  precios: { fecha: string; fuente: string }
}

export type ResultadoTranscribir =
  | { ok: true; texto: string; oido: string; nombre: string; local: boolean; segundos: number | null; ms: number; coste: number | null }
  | { ok: false; error: string }

export type ApiVoz = {
  disponible(): Promise<DisponibleVoz>
  preferencias(): Promise<PreferenciasVoz>
  ajustar(c: Partial<PreferenciasVoz> & { voz?: FijadoVoz | null; oido?: FijadoVoz | null }): Promise<PreferenciasVoz>
  /** Empieza una conversación hablada (para la que hubiera: hay un solo micro). */
  empezar(): Promise<{ ok: true; id: string; eleccion: DisponibleVoz['eleccion']; todoLocal: boolean } | { ok: false; error: string }>
  /** Un trozo del micro: flotantes mono de -1 a 1 (o Int16) a `muestreo` Hz (de serie, 16 000). */
  audio(id: string, trozo: Float32Array | Int16Array, muestreo?: number): void
  onEvento(fn: (e: EventoVoz) => void): () => void
  /** El botón de «¿lo hago?»: con el token que trajo el evento `te-necesita`. */
  confirmar(id: string, token: string, si: boolean): Promise<{ ok: boolean }>
  parar(id: string): Promise<{ ok: boolean }>
  /** Una nota de voz a texto con el oído elegido (WAV, MP3, OGG…), para la ventana y la mensajería por igual. */
  transcribir(audio: Uint8Array, o?: { idioma?: string }): Promise<ResultadoTranscribir>
  /** El recibo: media y p90 hasta el primer sonido, y el precio del minuto, por proveedor. */
  medidas(): Promise<ResumenVoz>
}

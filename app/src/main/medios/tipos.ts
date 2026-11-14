// Los tipos de medios que ve la ventana (window.daimon.medios). Solo tipos: bridge.ts los importa con `import type`.
import type { EstadoRecibo } from '../taller/recibo'

export type TipoMedio = 'imagen' | 'voz' | 'transcripcion' | 'video'
/** Lo que se crea (la transcripción solo se usa para comprobar). */
export type TipoCreable = 'imagen' | 'voz' | 'video'

export type OpcionesMedio = {
  /** El proveedor y el modelo que eliges; sin ellos, Esme elige el más barato que lo haga. */
  proveedor?: string
  modelo?: string
  /** Imagen: «1024x1024» o proporción «16:9»; cuántas (1 a 4). */
  tamano?: string
  proporcion?: string
  cantidad?: number
  /** Voz: la voz del proveedor, el formato («mp3», «wav») y el idioma («es»). */
  voz?: string
  formato?: string
  idioma?: string
  /** Vídeo: segundos y resolución («1280x720»). */
  segundos?: number
  resolucion?: string
  /** Carpeta donde guardarlo (la copia de una tarea); sin ella, <datos>/medios/<id>/. */
  carpeta?: string
  /** Sí al gasto: sin esto, `crear` solo devuelve el precio estimado y no genera nada. */
  confirmado?: boolean
}

export type PedidoMedio = { tipo: TipoCreable; pedido: string; opciones?: OpcionesMedio }

/** Una comprobación del recibo: qué se miró, si pasó (null: no se pudo mirar) y por qué. */
export type ComprobacionMedio = { que: string; ok: boolean | null; detalle: string }

export type ReciboMedio = {
  estado: EstadoRecibo
  frase: string
  comprobaciones: ComprobacionMedio[]
  /** Dólares: lo estimado antes y lo que se calcula después (generar + comprobar). null: precio desconocido. */
  coste: { estimado: number | null; generar: number | null; comprobar: number | null }
  ms: number
  /** Quién generó y quién comprobó (proveedor · modelo). */
  generador: string
  comprobador?: string
}

export type EstadoMedio = {
  id: string
  tipo: TipoCreable
  pedido: string
  estado: 'presupuesto' | 'creando' | 'comprobando' | 'lista' | 'fallo'
  creado: number
  modelo?: { proveedor: string; modelo: string; nombre: string }
  /** Antes de generar: lo que costaría (dólares; null si no se sabe), con su fuente. */
  presupuesto?: { usd: number | null; fuente: string }
  ficheros: string[]
  recibo?: ReciboMedio
  error?: string
}

export type ModeloMedioVista = { proveedor: string; modelo: string; tipo: TipoMedio; nombre: string; precio: { usd: number; por: 'imagen' | 'minuto' | 'segundo' } | null }
export type ProveedoresMedios = { modelos: ModeloMedioVista[]; precios: { fecha: string; fuente: string }; herramientas: { fichas: number } }

export type ApiMedios = {
  proveedores(): Promise<ProveedoresMedios>
  crear(p: PedidoMedio): Promise<{ ok: true; id: string; estado: EstadoMedio } | { ok: false; error: string }>
  estado(id: string): Promise<EstadoMedio | null>
  comprobar(ruta: string, pedido: string, opciones?: OpcionesMedio): Promise<{ ok: true; recibo: ReciboMedio } | { ok: false; error: string }>
  /** Si crear_imagen, crear_voz y crear_video viajan siempre en la conversación y en tus tareas (de serie, no). */
  preferencias(): Promise<PreferenciasMedios>
  ajustar(c: Partial<PreferenciasMedios>): Promise<PreferenciasMedios>
  onProgreso(fn: (e: EstadoMedio) => void): () => void
}
export type PreferenciasMedios = { enConversacion: boolean; enTareas: boolean }

// Los tipos de la revisión con prueba que cruzan a la ventana (window.daimon.revision). Solo tipos: bridge.ts los
// importa con `import type` y la ventana no arrastra nada de Node.
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { Clasificacion } from './fallos'
import type { Descartado, HallazgoValido, MotivoDescarte } from './hallazgos'

/** Qué revisar: una PR de GitHub (con `carpeta`, tu clon, de donde se toman prestadas las dependencias instaladas) o
 *  una rama local frente a su base. `cabeza` por defecto: HEAD. */
export type EntradaRevision = { url: string; carpeta?: string } | { carpeta: string; base: string; cabeza?: string }
/** `probar`: correr las pruebas del proyecto en la base y en la cabeza. De serie, sí en una rama tuya; en una PR de
 *  GitHub hay que pedirlo, porque corre código de otra persona en tu ordenador. */
export type OpcionesRevision = { esfuerzo?: NivelEsfuerzo; probar?: boolean }

export type FaseRevision = 'leer' | 'copias' | 'base' | 'cabeza' | 'revisar' | 'comprobar' | 'lista'
export type ProgresoRevision = { id: string; fase: FaseRevision; texto: string }

export type LadoPrueba = { orden: string; carpeta: string; ok: boolean | null; codigo?: number; motivo?: 'tiempo' | 'no-corre' | 'parada'; ms: number; fallos: string[] }
export type Revisor = { nombre: string; id: string; laboratorio: string; ok: boolean; error?: string; hallazgos: number; descartados: number; fichas: { entrada: number; salida: number } }
export type EstadoReciboRevision = 'verificado' | 'falla' | 'sin-pruebas'
export type ReciboRevision = {
  estado: EstadoReciboRevision
  frase: string
  pruebas: { base: LadoPrueba | null; cabeza: LadoPrueba | null; clasificacion: Clasificacion; nota?: string; prestadas?: string[] }
  hallazgos: { validos: number; descartados: number; porMotivo: Record<MotivoDescarte, number>; contradicen: number; confirmados: number }
  revisores: Revisor[]
  /** el laboratorio que escribió la PR, si se sabe, y si quien la revisó es de otro */
  autor: string | null
  independiente: boolean | null
  fichas: { entrada: number; salida: number }
  /** USD; null si alguna IA no tiene precio conocido */
  coste: number | null
  ms: number
  diff: { ficheros: number; mas: number; menos: number; truncado: boolean }
}

export type OrigenRevision =
  | { tipo: 'github'; url: string; dueño: string; repo: string; numero: number }
  | { tipo: 'local'; carpeta: string; base: string; cabeza: string }
export type EstadoRevision = {
  id: string
  titulo: string
  origen: OrigenRevision
  esfuerzo: NivelEsfuerzo
  estado: 'trabajando' | 'lista' | 'fallo'
  creada: number
  acabada?: number
  progreso?: ProgresoRevision
  error?: string
  /** el commit revisado: lo que se publica va anclado a él */
  cabeza?: string
  hallazgos?: HallazgoValido[]
  descartados?: Descartado[]
  recibo?: ReciboRevision
  publicada?: { url: string | null; cuando: number }
}

export type ResultadoEmpezarRevision = { ok: true; id: string } | { ok: false; error: string }
export type ResultadoPublicar = { ok: true; url: string | null } | { ok: false; error: string }

export type ApiRevision = {
  empezar(entrada: EntradaRevision, opciones?: OpcionesRevision): Promise<ResultadoEmpezarRevision>
  estado(id: string): Promise<EstadoRevision | null>
  lista(): Promise<EstadoRevision[]>
  /** Publica en GitHub la revisión acabada, con un comentario en cada línea. Solo así: nunca sola. */
  publicar(id: string): Promise<ResultadoPublicar>
  onProgreso(fn: (p: ProgresoRevision) => void): () => void
}

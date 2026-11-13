// Los tipos de «investigar comprobado» (solo tipos: los importa la ventana por el puente, sin traer nada de Node).
import type { NivelEsfuerzo } from '../esfuerzo/niveles'
import type { EstadoRecibo } from '../taller/recibo'
import type { ModoCita, MotivoDescarte } from './citas'

/** Lo que dice otra IA, de otro proveedor, al leer la afirmación junto a su cita. */
export type Veredicto = 'apoya' | 'contradice' | 'no-basta'
/** Por qué una afirmación no entra en el informe: su cita no pasó la comprobación mecánica, la fuente no es de las
 *  leídas, ya estaba, u otra IA no vio que se siga de su cita. */
export type MotivoCaida = MotivoDescarte | 'fuente-no-leida' | 'repetida' | 'no-se-sigue' | 'contradice'

export type AfirmacionComprobada = {
  /** el número con que el informe la cita: [n] */
  n: number
  afirmacion: string
  /** la cita literal, tal como la dio la IA */
  cita: string
  url: string
  /** cómo casó con la fuente: tal cual, sin mirar mayúsculas o sin las llamadas a nota de la página */
  modo: ModoCita
  trozos: number
  /** el pasaje de la fuente donde está, para enseñarlo */
  contexto: string
  subpregunta: string
  contraste?: Veredicto
}
export type AfirmacionCaida = { afirmacion: string; cita: string; url: string; motivo: MotivoCaida }
export type FuenteLeida = { url: string; titulo: string; dominio: string; leida: number; sha256: string; caracteres: number; primaria: boolean; subpregunta: string }
export type Contradiccion = { a: number; b: number; porque: string }

export type Cifras = {
  subpreguntas: number
  vueltas: number
  busquedas: number
  /** fuentes leídas, y las que no se dejaron leer */
  fuentes: number
  fuentesFallidas: number
  dominios: number
  primarias: number
  /** afirmaciones que dio la IA (sin repetir) */
  afirmaciones: number
  /** las que entran en el informe: su cita está en la fuente y, si hubo contraste, otra IA vio que se sigue de ella */
  comprobadas: number
  descartadas: number
  motivos: Partial<Record<MotivoCaida, number>>
  /** de las comprobadas, cómo casó la cita */
  literales: number
  sinMayusculas: number
  sinNotas: number
  partidas: number
  contraste: { hecho: boolean; con?: string; apoya: number; noBasta: number; contradice: number; sinRespuesta: number; motivo?: string }
  contradicciones: number
  /** la comprobación final del informe: las [n] que resuelven, las que no, y las que se quitaron del borrador */
  citasEnInforme: number
  citasRotas: number
  citasQuitadas: number
  frases: number
  frasesSinFuente: number
  /** quién redactó: la IA con las afirmaciones comprobadas, o la lista mecánica si no pudo */
  redaccion: 'ia' | 'mecanica'
}

export type ReciboInvestigacion = {
  estado: EstadoRecibo
  frase: string
  cifras: Cifras
  fichas: { entrada: number; salida: number; llamadas: number }
  /** null: no se sabe (la IA no tiene precio en el catálogo) */
  costeUSD: number | null
  ms: number
  /** la IA que investigó y, si hubo contraste, la de otro proveedor que lo hizo */
  modelo: string
  /** «proveedor/modelo» de la IA que investigó */
  modeloId?: string
  otro?: string
}

export type FaseInvestigacion = 'plan' | 'buscar' | 'leer' | 'extraer' | 'comprobar' | 'contrastar' | 'huecos' | 'redactar' | 'guardar'
export type Progreso = {
  id: string
  fase: FaseInvestigacion
  vuelta: number
  /** una línea para la persona */
  texto: string
  fuentes: number
  afirmaciones: number
  comprobadas: number
  descartadas: number
}

export type EstadoCitaAhora = 'sigue' | 'cambio' | 'muerta'
export type Recomprobacion = {
  cuando: number
  fuentes: { url: string; estado: 'igual' | 'cambio' | 'muerta'; error?: string }[]
  citas: { n: number; url: string; estado: EstadoCitaAhora }[]
  siguen: number
  cambiaron: number
  muertas: number
  /** además, las [n] del informe guardado que ya no apuntan a nada (alguien lo tocó) */
  citasRotas: number
  estado: EstadoRecibo
  frase: string
}

export type EstadoInvestigacion = {
  id: string
  pregunta: string
  esfuerzo: NivelEsfuerzo
  estado: 'trabajando' | 'lista' | 'parada' | 'fallo'
  creada: number
  acabada?: number
  /** la última noticia mientras trabaja */
  progreso?: Progreso
  /** la carpeta donde quedaron `informe.md` y `fuentes.json` */
  carpeta?: string
  informe?: string
  recibo?: ReciboInvestigacion
  error?: string
  /** la última vez que se volvieron a mirar sus citas */
  recomprobacion?: Recomprobacion
}

export type PreferenciasInvestigar = {
  /** la herramienta `investigar` viaja con cada conversación (si no, solo cuando el mensaje lo pide) */
  enConversacion: boolean
  /** la herramienta `investigar` viaja con las tareas de Esme */
  enTareas: boolean
}

export type ResultadoEmpezar = { ok: true; id: string } | { ok: false; error: string }
export type ResultadoRecomprobar = { ok: true; recomprobacion: Recomprobacion } | { ok: false; error: string }

export type PeticionEmpezar = { pregunta: string; esfuerzo?: NivelEsfuerzo; /** ruta completa; dentro se crea `investigacion-<id>` */ carpeta?: string }
/** `window.daimon.investigar`: lo que la ventana puede pedir. */
export type ApiInvestigar = {
  empezar(p: PeticionEmpezar): Promise<ResultadoEmpezar>
  estado(id: string): Promise<EstadoInvestigacion | null>
  lista(): Promise<EstadoInvestigacion[]>
  parar(id: string): Promise<boolean>
  recomprobar(id: string): Promise<ResultadoRecomprobar>
  preferencias(): Promise<PreferenciasInvestigar>
  ajustar(p: Partial<PreferenciasInvestigar>): Promise<PreferenciasInvestigar>
  onProgreso(fn: (p: Progreso) => void): () => void
  /** cuando una investigación acaba (lista, parada o con fallo) */
  onFin(fn: (e: EstadoInvestigacion) => void): () => void
}

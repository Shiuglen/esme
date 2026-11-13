// Las capacidades (docs/superpowers/specs/2026-11-13-capacidades.md): una sola idea para todo lo que Esme puede usar.
// Da igual de dónde venga —un servidor MCP, una API con OpenAPI, un programa de tu ordenador, otro agente por A2A o una
// skill—: es algo con nombre, descripción, un esquema de entrada y una clase de permiso, que se ejecuta y devuelve un
// resultado con su recibo. Cada uso se apunta (solo números) y Esme elige por fiabilidad medida, no por lo que promete
// la descripción. Este fichero es SOLO tipos: lo importa la ventana (`import type`) sin arrastrar Node.
import type { Recibo } from '../taller/recibo'

export type Origen = 'mcp' | 'openapi' | 'programa' | 'a2a' | 'skill' | 'propia'
/** La clase de permiso, la misma del motor propio: mirar es libre, actuar pregunta. */
export type Clase = 'read' | 'search' | 'edit' | 'execute'
/** Por qué falló un uso. Es lo único que se guarda de un fallo: nunca su mensaje (puede llevar datos tuyos). */
export type ClaseFallo = 'entrada' | 'credencial' | 'rechazo' | 'servidor' | 'red' | 'tiempo' | 'jaula' | 'otro'
export type Esquema = { [clave: string]: unknown }

export type Resultado = { ok: boolean; texto: string; datos?: unknown; recibo?: Recibo; fallo?: ClaseFallo }
/** Lo que acompaña a un uso: la señal para cortarlo y la tarea en la que ocurre (una clave corta, nunca una ruta). */
export type Contexto = { senal?: AbortSignal; tarea?: string }
export type Capacidad = {
  id: string; origen: Origen; fuente: string; nombre: string; descripcion: string
  esquema: Esquema; clase: Clase; etiquetas?: string[]
  ejecutar(entrada: Record<string, unknown>, ctx: Contexto): Promise<Resultado>
}

/** Cómo le ha ido a una capacidad, medido. `fiabilidad` es la cota inferior de Wilson (95 %) de sus usos: con pocos
 *  usos es baja aunque no haya fallado nunca, porque aún no se sabe. */
export type Fiabilidad = {
  id: string; usos: number; bien: number; fiabilidad: number; tasa: number
  fallos: Partial<Record<ClaseFallo, number>>
  ms: number                                    // la mediana de lo que tarda
  ultimo: number                                // cuándo se usó por última vez (ms desde 1970)
  recientes: { usos: number; bien: number }     // las últimas N
  estropeandose: boolean                        // las últimas N van peor que su historia
  tareas: { comprobadas: number; fallidas: number }   // tareas donde se usó y el recibo acabó verificado, o en falla
}

// ── las fuentes: lo que tú añades ────────────────────────────────────────────────────────────────────────────────────
export type AuthOpenApi = { tipo: 'ninguna' } | { tipo: 'bearer' } | { tipo: 'basic' } | { tipo: 'apiKey'; en: 'header' | 'query'; nombre: string }
/** Lo que llega de la ventana al añadir: el secreto viaja una vez y se queda en el llavero, nunca en el fichero. */
export type AuthNueva = AuthOpenApi & { secreto?: string }
export type NuevaOpenApi = { url?: string; texto?: string; nombre?: string; auth?: AuthNueva; servidor?: string; etiquetas?: string[]; operaciones?: string[] }

export type TipoParametro = 'texto' | 'numero' | 'entero' | 'booleano' | 'opcion'
export type ParametroPrograma = {
  nombre: string; tipo: TipoParametro; descripcion?: string; requerido?: boolean
  opciones?: string[]; min?: number; max?: number; patron?: string; guion?: boolean
}
/** Un argumento es un texto (con «{parametro}» dentro) o un grupo que solo se pone si el parámetro viene y no es falso. */
export type ArgumentoPrograma = string | { si: string; poner: string[] }
export type ManifiestoPrograma = {
  nombre: string; descripcion: string; orden: string; argumentos?: ArgumentoPrograma[]; parametros?: ParametroPrograma[]
  carpeta?: string; tiempoMs?: number; entorno?: string[]
}

export type VistaCapacidad = {
  id: string; origen: Origen; fuente: string; nombre: string; descripcion: string; clase: Clase
  encendida: boolean; esquema: Esquema; fiabilidad: Fiabilidad | null
}
export type VistaFuente = {
  id: string; tipo: 'openapi' | 'programa' | 'a2a' | 'mcp' | 'skill'; nombre: string; encendida: boolean
  detalle: string                    // el servidor, la orden o la dirección del agente: adónde sale lo que se use
  conSecreto?: boolean; capacidades: number; avisos?: string[]
}
export type ListaCapacidades = { fuentes: VistaFuente[]; capacidades: VistaCapacidad[]; fallos: string[]; paraLaIA: { activas: boolean; caracteres: number } }
export type Etiqueta = { nombre: string; operaciones: number }
export type RespuestaAnadir =
  | { ok: true; fuente: VistaFuente; capacidades: number; omitidas?: number; avisos?: string[] }
  | { ok: false; error: string; etiquetas?: Etiqueta[]; total?: number }
export type RespuestaProbar = { ok: true; resultado: Resultado; ms: number } | { ok: false; error: string }

/** `window.daimon.capacidades`. */
export type ApiCapacidades = {
  lista(): Promise<ListaCapacidades>
  anadirOpenApi(o: NuevaOpenApi): Promise<RespuestaAnadir>
  anadirPrograma(manifiesto: ManifiestoPrograma): Promise<RespuestaAnadir>
  anadirAgente(url: string, o?: { nombre?: string; token?: string }): Promise<RespuestaAnadir>
  encender(id: string, si: boolean): Promise<{ ok: boolean; error?: string }>
  quitar(id: string): Promise<{ ok: boolean; error?: string }>
  probar(id: string, entrada?: Record<string, unknown>): Promise<RespuestaProbar>
  fiabilidad(id?: string): Promise<Fiabilidad[]>
}

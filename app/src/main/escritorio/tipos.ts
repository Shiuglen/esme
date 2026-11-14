// Los tipos del escritorio aislado que ve la ventana (window.daimon.escritorio). Solo tipos: bridge.ts los importa con
// `import type`, y los módulos puros de aquí al lado también.
import type { EstadoRecibo } from '../taller/recibo'

// ── Acciones ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type OpEscritorio = 'captura' | 'mover' | 'clic' | 'arrastrar' | 'escribir' | 'tecla' | 'desplazar' | 'esperar' | 'abrir'
export type Punto = { x: number; y: number }
export type Tamano = { ancho: number; alto: number }
/** Una acción neutral entre proveedores, plana a propósito (un esquema corto pesa menos fichas que una unión). Las
 *  coordenadas van en el espacio de la captura que ve la IA; `acciones.ts` las pasa a la pantalla de verdad. Lo que
 *  sobra según `op` se ignora. */
export type AccionEscritorio = {
  op: OpEscritorio
  x?: number                  // mover, clic, desplazar (dónde) y arrastrar (adónde)
  y?: number
  desde?: Punto               // arrastrar: de dónde (sin él, desde donde esté el puntero)
  ref?: string                // clic o escribir sobre un elemento del árbol de accesibilidad (si lo hay)
  boton?: 'izquierdo' | 'derecho' | 'central'
  veces?: number              // clic: 2 doble, 3 triple; tecla: cuántas veces
  con?: string                // clic, desplazar: teclas que se mantienen pulsadas («shift», «ctrl+shift»)
  texto?: string              // escribir
  teclas?: string             // tecla: «Return», «ctrl+s», «alt+F4»
  hacia?: 'arriba' | 'abajo' | 'izquierda' | 'derecha'
  cantidad?: number           // desplazar: muescas de la rueda
  ms?: number                 // esperar
  zona?: [number, number, number, number]   // captura: solo esta zona (x1, y1, x2, y2), a su resolución de verdad
  programa?: string           // abrir
  args?: string[]
}

// ── El árbol de accesibilidad (si lo hay) ─────────────────────────────────────────────────────────────────────────
export type ElementoArbol = {
  ref: string                 // 'e3': la referencia que ve la IA
  rol: string
  nombre: string
  valor?: string
  estados: string[]           // 'focused', 'secure' (contraseña), 'disabled'…, como los da AT-SPI vía agent-desktop
  caja?: { x: number; y: number; ancho: number; alto: number }   // en píxeles de la pantalla
}
/** `lineas`: el orden y la sangría del árbol (un elemento por su ref, o un texto suelto), para volver a escribirlo con las
 *  coordenadas de la captura que toque. */
export type FotoArbol = { app: string; ventana?: string; elementos: ElementoArbol[]; lineas: { nivel: number; ref?: string; texto?: string }[]; texto: string; completo: boolean }

// ── La pantalla (la de verdad es Xvfb, pantalla.ts; en las pruebas, una falsa) ──────────────────────────────────────
export type CapturaPantalla = { png: Uint8Array; sha256: string; ancho: number; alto: number }
export interface Pantalla {
  tamano(): Tamano
  /** `max`: reducida para la IA (sin deformar); `zona`: solo ese trozo, en píxeles de la pantalla. */
  captura(o?: { max?: Tamano; zona?: [number, number, number, number] }): Promise<CapturaPantalla>
  /** Hace una acción ya en coordenadas de la pantalla (y ya permitida). Lanza si no se pudo. */
  accion(a: AccionEscritorio): Promise<void>
  /** El árbol de accesibilidad, si esta pantalla sabe leerlo. */
  arbol?(): Promise<FotoArbol | null>
  cerrar(): Promise<void>
}

// ── Permiso ────────────────────────────────────────────────────────────────────────────────────────────────────────
export type ClasePermiso = 'escritorio' | 'campo-sensible' | 'boton' | 'tecla-peligrosa' | 'tecla-envia' | 'programa'
export type DecisionPermiso =
  | { tipo: 'libre' }
  | { tipo: 'pregunta'; clase: ClasePermiso; motivo: string }
  | { tipo: 'nunca'; motivo: string }

// ── El rastro y el recibo ──────────────────────────────────────────────────────────────────────────────────────────
export type Veredicto = 'se-cumple' | 'no' | 'no-se-sabe'
export type PasoEscritorio = {
  n: number
  ts: number
  op: OpEscritorio | 'comprobar'
  linea: string               // una línea legible: «clic en (412, 300)»
  accion?: AccionEscritorio   // en coordenadas de la pantalla de verdad
  antes: string | null        // sha256 de la captura de antes
  despues: string | null      // y de después
  cambio: boolean             // ¿cambió la pantalla? (un clic que deja la misma huella es «no pasó nada»)
  ok: boolean
  ms: number                  // lo que tardó
  nota?: string
  previa: string              // la huella del paso anterior: la cadena
  huella: string              // sha256 de este paso con su `previa`: quitar o cambiar un paso rompe la cadena
}
export type ObjetivoComprobado = { objetivo: string; veredicto: Veredicto; porque: string; juez: string; paso: number; captura: string | null }
export type ReciboEscritorio = {
  estado: Extract<EstadoRecibo, 'verificado' | 'falla' | 'sin-pruebas'>
  frase: string
  acciones: number
  cambiaron: number
  sinEfecto: number           // acciones que debían cambiar algo y dejaron la misma huella
  objetivos: { cumplidos: number; total: number; lista: ObjetivoComprobado[] }
  cadena: { ok: boolean; huella: string }
}

// ── El bucle ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type FinBucle = 'cumplido' | 'rendido' | 'tope' | 'parado' | 'denegado' | 'error'
export type ResultadoUso = {
  fin: FinBucle
  motivo: string
  pasos: number
  recibo: ReciboEscritorio
  fichas: { entrada: number; salida: number }
  llamadas: number
  coste?: number              // en dólares, si se sabe el precio del modelo
  ms: number
  modelo: string
  juez?: string
}
/** Lo que llega a la ventana con cada paso (para pintarlo en vivo). */
export type AvisoPaso = { id: string; paso: PasoEscritorio; captura?: string }

// ── La API de la ventana ───────────────────────────────────────────────────────────────────────────────────────────
export type Disponible = { ok: true; como: 'xvfb'; arbol: boolean } | { ok: false; porque: string }
export type RespuestaCaptura = { ok: true; base64: string; sha256: string; ancho: number; alto: number } | { ok: false; error: string }
export type RespuestaAccion = { ok: true; paso: PasoEscritorio } | { ok: false; error: string; teNecesita?: { clase: ClasePermiso; motivo: string } }
export type ApiEscritorio = {
  disponible(): Promise<Disponible>
  /** Abre un escritorio aislado (otra pantalla, otra carpeta de usuario, sin tus credenciales). */
  abrir(p?: { programa?: string; args?: string[]; confirmado?: boolean }): Promise<{ ok: true; id: string; ancho: number; alto: number } | { ok: false; error: string }>
  captura(id: string): Promise<RespuestaCaptura>
  /** Lo que tiene consecuencias solo se hace con `confirmado`: sin él, vuelve «te necesita». Coordenadas de la pantalla. */
  accion(id: string, a: AccionEscritorio, o?: { confirmado?: boolean }): Promise<RespuestaAccion>
  /** El bucle entero: la IA con visión mira, propone, se pide permiso, se hace y se comprueba. Desde la ventana no hay
   *  a quién preguntar a mitad: lo que tiene consecuencias solo se hace si su clase va en `permitir`. */
  usar(p: { objetivo: string; texto?: string; id?: string; maxPasos?: number; modelo?: string; programa?: string; args?: string[]; permitir?: ClasePermiso[] }): Promise<({ ok: true; id: string } & ResultadoUso) | { ok: false; error: string }>
  rastro(id: string): Promise<{ pasos: PasoEscritorio[]; recibo: ReciboEscritorio } | null>
  cerrar(id: string): Promise<{ ok: true }>
  onPaso(fn: (a: AvisoPaso) => void): () => void
  preferencias(): Promise<PreferenciasEscritorio>
  ajustar(c: Partial<PreferenciasEscritorio>): Promise<PreferenciasEscritorio>
}
export type PreferenciasEscritorio = {
  enTareas: boolean           // usar_escritorio viaja en todas las tareas (si no, solo si la tarea lo pide)
  programas: string[]         // los que se abren sin preguntar
}

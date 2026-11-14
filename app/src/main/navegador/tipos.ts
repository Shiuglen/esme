// Los tipos del navegador de verdad que ve la ventana (window.daimon.navegador). Solo tipos: bridge.ts los importa con
// `import type`, y los módulos puros de aquí al lado también.
import type { EstadoRecibo } from '../taller/recibo'

// ── Lo que devuelve el guion de la página (un árbol tipo accesibilidad) ─────────────────────────────────────────────
/** Un nodo del árbol que lee el guion inyectado. `pid` es el número que la página da a cada elemento y que no cambia
 *  mientras el elemento viva; las referencias que ve la IA (`e1`, `e2`…) se asignan fuera, en `foto.ts`. */
export type NodoPagina = {
  pid?: number
  rol: string                 // 'link', 'button', 'textbox'… o 'texto' para el texto suelto; '' para un contenedor sin rol
  nombre?: string
  valor?: string
  estados?: string[]          // 'desactivado', 'marcado', 'sin marcar', 'abierto', 'con foco', 'fuera de vista'…
  nivel?: number              // los títulos
  tipo?: string               // el type de un input (password, email…) o la etiqueta (select, textarea)
  auto?: string               // su autocomplete (cc-number, current-password…)
  clave?: string              // su name o id, por si la etiqueta miente
  form?: number               // el pid del formulario al que pertenece
  url?: string                // los enlaces
  opciones?: string[]         // los select
  vista?: boolean             // el texto: si está en la pantalla o cerca
  hijos?: NodoPagina[]
}
/** Lo que el guion de la foto devuelve de una vez: una sola llamada al navegador por foto. */
export type CrudoPagina = {
  doc: string                 // cambia con cada documento: los pid de otro documento no valen
  url: string
  titulo: string
  vista: { y: number; alto: number; v: number }
  arbol: NodoPagina | null
}

// ── La foto que ve la IA ──────────────────────────────────────────────────────────────────────────────────────────
export type ElementoFoto = {
  ref: string                 // 'e7': estable entre fotos mientras sea el mismo elemento
  pid: number
  rol: string
  nombre: string
  valor?: string
  estados: string[]
  tipo?: string
  auto?: string
  clave?: string
  form?: number
  url?: string
  opciones?: string[]
}
/** Lo que se sabe de cada formulario para la regla de permisos: si pide una contraseña o un pago. */
export type FormularioFoto = { pid: number; contrasena: boolean; pago: boolean }
export type Foto = {
  doc: string
  url: string
  titulo: string
  elementos: ElementoFoto[]
  formularios: FormularioFoto[]
  texto: string               // el árbol compacto en texto: lo que viaja a la IA
  vista: { y: number; alto: number; v: number }
}

// ── Acciones ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type OpAccion = 'clic' | 'escribir' | 'elegir' | 'marcar' | 'encima' | 'tecla' | 'desplazar' | 'esperar'
  | 'atras' | 'adelante' | 'pestana' | 'descargar'
/** Una acción, plana a propósito (un esquema corto pesa menos fichas que una unión). Lo que sobra según `op` se ignora. */
export type AccionNavegador = {
  op: OpAccion
  ref?: string
  texto?: string              // escribir: lo que se teclea; esperar: el texto que tiene que aparecer
  borrar?: boolean            // escribir: vaciar antes (de serie, sí)
  enviar?: boolean            // escribir: pulsar Intro después
  opcion?: string             // elegir
  marcado?: boolean           // marcar (de serie, sí)
  tecla?: string              // tecla: 'Enter', 'Tab', 'Escape', 'ArrowDown', 'Control+a'…
  hacia?: 'abajo' | 'arriba'  // desplazar
  url?: string                // esperar (que la dirección contenga esto) o pestana (abrir)
  pestana?: string            // pestana: cambiar a esta
  cerrar?: string             // pestana: cerrar esta
  ms?: number                 // esperar: plazo
}
/** Lo que necesita a la persona antes de hacerse. */
export type Consecuencia = { clase: 'formulario-sensible' | 'boton' | 'campo-sensible' | 'descarga' | 'tecla-envia'; motivo: string }

// ── El rastro y el recibo ──────────────────────────────────────────────────────────────────────────────────────────
export type PasoRastro = {
  n: number
  ts: number
  op: OpAccion | 'abrir' | 'comprobar'
  ref?: string
  linea: string               // una línea legible: «escribir en e3 (Correo)»
  url: string                 // después de la acción
  antes: string | null        // sha256 de la captura de antes (null si no hubo captura)
  despues: string | null
  ok: boolean
  comprobada: boolean         // el efecto se leyó de vuelta en la página (valor, marcado, clic recibido…)
  nota?: string
  previa: string              // la huella del paso anterior: la cadena
  huella: string              // sha256 de este paso con su `previa`: quitar o cambiar un paso rompe la cadena
}
export type ObjetivoPagina = { contiene?: string; url?: string; elemento?: { rol?: string; nombre: string; estado?: string } }
export type ResultadoObjetivo = { objetivo: ObjetivoPagina; pasa: boolean; detalle: string; paso: number }
export type ReciboNavegador = {
  estado: Extract<EstadoRecibo, 'verificado' | 'falla' | 'sin-pruebas'>
  frase: string
  acciones: number
  comprobadas: number
  objetivos: { pasaron: number; total: number; lista: ResultadoObjetivo[] }
  llamadas: { decisor: number; grande: number; navegador: number }
  cadena: { ok: boolean; huella: string }
}

// ── La API de la ventana ───────────────────────────────────────────────────────────────────────────────────────────
export type RespuestaFoto = { ok: true; texto: string; url: string; titulo: string; pestana: string; captura?: { base64: string; sha256: string } } | { ok: false; error: string }
export type ResultadoAccion = { accion: AccionNavegador; ok: boolean; comprobada: boolean; linea: string; nota?: string }
export type RespuestaActuar =
  | { ok: true; hechas: ResultadoAccion[]; parada?: string; teNecesita?: Consecuencia; foto: string }
  | { ok: false; error: string }
export type PestanaVista = { id: string; url: string; titulo: string; activa: boolean }
export type SesionVista = { id: string; aislada: boolean; pestanas: PestanaVista[]; acciones: number }
export type PreferenciasNavegador = {
  enConversacion: boolean     // las herramientas viajan siempre en la conversación (si no, solo si el mensaje lo pide)
  enTareas: boolean           // igual en las tareas
  usarMiSesion: boolean       // la IA navega con la sesión guardada del navegador de Esme (tus cookies). De serie, no.
}
export type ApiNavegador = {
  abrir(p: { sesion?: string; url: string; nueva?: boolean }): Promise<RespuestaFoto>
  foto(p?: { sesion?: string; captura?: boolean; todo?: boolean }): Promise<RespuestaFoto>
  /** Lo que tiene consecuencias (comprar, enviar un formulario con contraseña…) solo se hace con `confirmado`. */
  actuar(p: { sesion?: string; acciones: AccionNavegador[]; confirmado?: boolean }): Promise<RespuestaActuar>
  comprobar(p: { sesion?: string; objetivo: ObjetivoPagina }): Promise<ResultadoObjetivo | { ok: false; error: string }>
  recibo(sesion?: string): Promise<ReciboNavegador | null>
  rastro(sesion?: string): Promise<PasoRastro[]>
  sesiones(): Promise<SesionVista[]>
  cerrar(sesion?: string): Promise<{ ok: true }>
  preferencias(): Promise<PreferenciasNavegador>
  ajustar(c: Partial<PreferenciasNavegador>): Promise<PreferenciasNavegador>
}

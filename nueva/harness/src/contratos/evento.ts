// Contrato Evento: UN único flujo tipado. La interfaz, el móvil y Telegram son suscriptores.
// Garantiza: cada evento lleva sesión, turno y marca de tiempo; el orden de emisión es el orden causal.
import type { Coste, Uso } from "./proveedor.js";
import type { CorreccionDeRecibo } from "./rumbo.js";
import type { Decision, PerfilAislamiento, RespuestaAprobacion } from "./politica.js";

export type EventoBase = {
  /** Identificador único del evento dentro de la sesión (creciente). */
  readonly n: number;
  readonly sesion: string;
  readonly turno: number;
  /** Milisegundos desde 1970. */
  readonly en: number;
};

export type ResultadoTurno = "completado" | "denegado" | "cancelado" | "error";

export type Recibo = {
  readonly tarea: string;
  readonly resultado: ResultadoTurno;
  readonly textoFinal: string;
  readonly herramientasUsadas: readonly string[];
  readonly denegaciones: number;
  readonly llamadasAlModelo: number;
  readonly coste: Coste;
  readonly uso: Uso;
  readonly error?: string;
  /** Cada vez que la persona cambió el rumbo con la tarea en marcha. */
  readonly rumbo?: readonly CorreccionDeRecibo[];
  /** Reintentos por fallo de red o de límite de ritmo: cada uno cuesta dinero. */
  readonly reintentos?: { readonly cantidad: number; readonly coste: Coste };
  /** Paso 6: lo que pesó cada herramienta en el contexto (solo si el bucle lleva herramientas dinámicas, p. ej. MCP). */
  readonly herramientasGasto?: readonly GastoHerramientaRecibo[];
  /** Fichas que NO se enviaron al modelo por tener herramientas diferidas o excluidas, sumadas en todas las llamadas del turno. */
  readonly fichasAhorradas?: number;
};

export type GastoHerramientaRecibo = {
  readonly herramienta: string;
  /** Fichas que pesa su definición (nombre, descripción y parámetros) en cada llamada en la que va. */
  readonly fichas: number;
  /** En cuántas llamadas al modelo de este turno iba. */
  readonly enviadaEnLlamadas: number;
  /** Cuántas veces la usó el modelo. */
  readonly usos: number;
};

export type EventoTurnoInicio = EventoBase & { readonly tipo: "turno.inicio"; readonly tarea: string; readonly modelo: string };
export type EventoHerramientaLlamada = EventoBase & {
  readonly tipo: "herramienta.llamada";
  readonly idLlamada: string;
  readonly herramienta: string;
  readonly parametros: unknown;
};
export type EventoPermisoPedido = EventoBase & {
  readonly tipo: "permiso.pedido";
  readonly idLlamada: string;
  readonly herramienta: string;
  readonly motivo: string;
};
/** Paso 4: la política preguntó; el flujo espera la respuesta (o el plazo) antes de seguir. */
export type EventoAprobacionPedida = EventoBase & {
  readonly tipo: "aprobacion-pedida";
  readonly id: string;
  readonly idLlamada: string;
  readonly herramienta: string;
  readonly parametros: unknown;
  /** La orden real tal cual se va a ejecutar, si la herramienta ejecuta órdenes. */
  readonly orden?: string;
  readonly motivo: string;
  readonly perfil: PerfilAislamiento;
  readonly red: boolean;
  readonly prefijo?: readonly string[];
  readonly respuestasPosibles: readonly RespuestaAprobacion[];
  readonly vence: number;
};
export type EventoAprobacionRespondida = EventoBase & {
  readonly tipo: "aprobacion-respondida";
  readonly id: string;
  readonly idLlamada: string;
  readonly respuesta: RespuestaAprobacion;
  /** «persona» si contestó alguien; el resto son denegaciones automáticas (falla cerrado). */
  readonly origen: "persona" | "plazo" | "abortado" | "error";
  readonly razon?: string;
};
export type EventoPermisoDecision = EventoBase & {
  readonly tipo: "permiso.decision";
  readonly idLlamada: string;
  readonly herramienta: string;
  readonly decision: Decision;
  /** Quién resolvió: la política sola o la persona tras un «preguntar». */
  readonly resueltoPor: "politica" | "persona";
};
export type EventoHerramientaResultado = EventoBase & {
  readonly tipo: "herramienta.resultado";
  readonly idLlamada: string;
  readonly ok: boolean;
  readonly salida: string;
};
export type EventoModeloTexto = EventoBase & { readonly tipo: "modelo.texto"; readonly texto: string };
export type EventoCosteTurno = EventoBase & { readonly tipo: "coste.turno"; readonly coste: Coste; readonly uso: Uso; readonly llamadasAlModelo: number };
export type EventoSesionPunto = EventoBase & { readonly tipo: "sesion.punto"; readonly punto: string; readonly etiqueta: string };
export type EventoRecibo = EventoBase & { readonly tipo: "recibo"; readonly recibo: Recibo };

/** La persona dijo algo con la tarea en marcha y el bucle lo recogió en el límite entre herramientas. */
export type EventoRumboEntregado = EventoBase & { readonly tipo: "rumbo.entregado"; readonly id: string; readonly texto: string; readonly paso: number };
/** El proveedor falló por red o por límite de ritmo: se espera y se repite la llamada (con su coste a la vista). */
export type EventoModeloReintento = EventoBase & {
  readonly tipo: "modelo.reintento"; readonly intento: number; readonly maximo: number; readonly esperaMs: number;
  readonly clase: "red" | "limite"; readonly error: string; readonly coste: Coste;
};
/** El proveedor cortó por cuota o dinero: NO se reintenta a ciegas contra el mismo (`relevo`: conviene otro proveedor). */
export type EventoModeloCorte = EventoBase & { readonly tipo: "modelo.corte"; readonly clase: "cuota"; readonly error: string; readonly relevo: boolean };
/** Lo que queda del plan de la persona con ese proveedor, tal como lo cuenta su programa oficial (hoy, Claude Code). `usado` es la
 *  fracción gastada (0..1) de esa ventana; `renueva`, cuándo vuelve a cero (ms desde 1970). Puede faltar cualquiera de los dos. */
export type EventoPlanVentana = EventoBase & {
  readonly tipo: "plan.ventana"; readonly proveedor: string; readonly ventana: string; readonly estado: "permitido" | "aviso" | "cortado";
  readonly usado?: number; readonly renueva?: number;
};

export type Evento =
  | EventoPlanVentana
  | EventoRumboEntregado
  | EventoModeloReintento
  | EventoModeloCorte
  | EventoTurnoInicio
  | EventoHerramientaLlamada
  | EventoPermisoPedido
  | EventoAprobacionPedida
  | EventoAprobacionRespondida
  | EventoPermisoDecision
  | EventoHerramientaResultado
  | EventoModeloTexto
  | EventoCosteTurno
  | EventoSesionPunto
  | EventoRecibo;

export type TipoEvento = Evento["tipo"];

/** Quien consume el flujo (ventana, móvil, registro). Debe ser rápido y no lanzar. */
export type Suscriptor = (evento: Evento) => void;

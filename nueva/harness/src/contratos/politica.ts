// Contrato Política: decide si una llamada a herramienta se permite, se pregunta o se deniega.
// Garantiza: toda decisión lleva un motivo legible y el perfil de aislamiento con el que
// debe ejecutarse; sin decisión explícita, el núcleo deniega.
// Paso 4: una decisión «preguntar» se resuelve por el flujo de eventos (`aprobacion-pedida`); si la
// persona no contesta a tiempo, se aborta o no hay a quién preguntar, el resultado es denegar.
import type { Efecto } from "./herramienta.js";

export type PerfilAislamiento = "solo-lectura" | "escritura-en-copia" | "completo";
export type AccionPolitica = "permitir" | "preguntar" | "denegar";

export type Decision = {
  readonly accion: AccionPolitica;
  readonly perfil: PerfilAislamiento;
  readonly motivo: string;
  /** La orden necesita red dentro del aislamiento (solo tiene sentido con un perfil aislado). */
  readonly red?: boolean;
  /** Prefijo de orden que la persona puede recordar para esta sesión («permitir siempre este prefijo»). */
  readonly prefijo?: readonly string[];
};

export type LlamadaEvaluable = {
  readonly herramienta: string;
  readonly efectos: readonly Efecto[];
  readonly rutas: readonly string[];
  readonly parametros: unknown;
  /** Orden de shell tal cual se ejecutaría (solo en herramientas que ejecutan órdenes). */
  readonly orden?: string;
};

export type ContextoPolitica = { readonly carpeta: string; readonly turno: number };

export type ReglaRecordada = { readonly prefijo: readonly string[]; readonly accion: "permitir"; /** La persona aprobó también la red dentro del aislamiento. */ readonly red?: boolean };

export interface Politica {
  decidir(llamada: LlamadaEvaluable, ctx: ContextoPolitica): Decision | Promise<Decision>;
  /** «Permitir siempre este prefijo en esta sesión»: la política lo guarda donde guarde su estado de sesión. */
  recordar?(regla: ReglaRecordada): void;
}

// Aprobaciones: lo que se le pregunta a la persona y lo que puede contestar.
export type RespuestaAprobacion = "permitir-una-vez" | "permitir-prefijo" | "denegar";

export type PeticionAprobacion = {
  /** Id de la petición (único en el turno). */
  readonly id: string;
  readonly idLlamada: string;
  readonly herramienta: string;
  readonly parametros: unknown;
  /** La orden real tal cual se va a ejecutar (si la herramienta ejecuta órdenes). */
  readonly orden?: string;
  readonly motivo: string;
  /** Perfil con el que se ejecutaría si se permite. */
  readonly perfil: PerfilAislamiento;
  readonly red: boolean;
  /** Prefijo que «permitir-prefijo» recordaría; si falta, esa respuesta no se ofrece. */
  readonly prefijo?: readonly string[];
  readonly respuestasPosibles: readonly RespuestaAprobacion[];
  /** Milisegundos desde 1970 en que vence el plazo (pasado ese instante, es denegar). */
  readonly vence: number;
};

export type ResultadoAprobacion = { readonly respuesta: RespuestaAprobacion; readonly razon?: string };

/** Quien contesta a las aprobaciones (terminal, ventana, móvil). Falla cerrado: ante cualquier duda, «denegar». */
export interface Aprobador {
  /** Si lo tiene, da un id de aprobación que no se haya usado ya en esta sesión (el id de llamada lo elige el modelo y puede repetirse). */
  idUnico?(base: string): string;
  pedir(peticion: PeticionAprobacion, senal: AbortSignal): Promise<ResultadoAprobacion>;
}

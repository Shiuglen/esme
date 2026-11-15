// Contrato Proveedor: habla con un modelo y devuelve un flujo de eventos.
// Garantiza: el flujo termina SIEMPRE con un evento `fin` (con uso y coste de esa respuesta);
// la clave se lee del entorno en el momento de usarla, nunca se guarda en el proveedor.

export type Coste = { readonly moneda: "USD"; readonly total: number };
export type Uso = {
  readonly entrada: number;
  readonly salida: number;
  readonly cacheLeida: number;
  readonly cacheEscrita: number;
};

export const COSTE_CERO: Coste = { moneda: "USD", total: 0 };
export const USO_CERO: Uso = { entrada: 0, salida: 0, cacheLeida: 0, cacheEscrita: 0 };

/** Cómo se autentica un proveedor. Nunca contiene el secreto, solo dónde está. */
export type Autenticacion =
  | { readonly tipo: "clave"; readonly variableEntorno: string }
  | { readonly tipo: "oauth" }
  | { readonly tipo: "binario"; readonly ejecutable: string }
  | { readonly tipo: "ninguna" };

export type ModeloInfo = {
  readonly id: string;
  readonly proveedor: string;
  readonly ventana: number;
  readonly razonamiento: boolean;
};

export type LlamadaModelo = { readonly id: string; readonly herramienta: string; readonly parametros: unknown };

export type MensajeModelo =
  | { readonly rol: "usuario"; readonly texto: string }
  | { readonly rol: "asistente"; readonly texto: string; readonly llamadas: readonly LlamadaModelo[] }
  | { readonly rol: "herramienta"; readonly idLlamada: string; readonly herramienta: string; readonly texto: string; readonly error: boolean };

export type DescripcionHerramienta = { readonly nombre: string; readonly descripcion: string; readonly parametros: unknown };

export type PeticionModelo = {
  readonly modelo: string;
  readonly sistema?: string;
  readonly mensajes: readonly MensajeModelo[];
  readonly herramientas: readonly DescripcionHerramienta[];
};

export type RazonFin = "parada" | "herramientas" | "longitud" | "cancelado" | "error";

export type EventoProveedor =
  | { readonly tipo: "texto"; readonly delta: string }
  | { readonly tipo: "llamada"; readonly llamada: LlamadaModelo }
  | { readonly tipo: "fin"; readonly razon: RazonFin; readonly uso: Uso; readonly coste: Coste; readonly error?: string };

export interface Proveedor {
  readonly id: string;
  readonly autenticacion: Autenticacion;
  catalogo(): Promise<readonly ModeloInfo[]> | readonly ModeloInfo[];
  transmitir(peticion: PeticionModelo, senal: AbortSignal): AsyncIterable<EventoProveedor>;
}

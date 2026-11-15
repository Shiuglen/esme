// Contrato Extensión: manifiesto + contribuciones.
// Garantiza: una extensión no hace nada hasta que se consienten TODAS las capacidades que pide;
// su modo de ejecución declara cuánta confianza necesita.
import type { Herramienta } from "./herramienta.js";
import type { Proveedor } from "./proveedor.js";

export type ModoEjecucion = "datos" | "interfaz-aislada" | "proceso-confiable";
export type Capacidad = "leer-carpeta" | "escribir-carpeta" | "ejecutar" | "red" | "interfaz";

export type Manifiesto = {
  readonly id: string;
  readonly nombre: string;
  readonly version: string;
  readonly modo: ModoEjecucion;
  readonly capacidades: readonly Capacidad[];
};

export type Comando = { readonly nombre: string; readonly descripcion: string; ejecutar(args: readonly string[]): Promise<string> };
export type Tema = { readonly id: string; readonly nombre: string; readonly tokens: Readonly<Record<string, string>> };

export type Contribuciones = {
  readonly herramientas?: readonly Herramienta<never>[];
  readonly proveedores?: readonly Proveedor[];
  readonly comandos?: readonly Comando[];
  readonly temas?: readonly Tema[];
};

/** Lo que el anfitrión ofrece a la extensión al activarla. */
export interface Anfitrion {
  readonly version: string;
  registrarAviso(texto: string): void;
}

export interface Extension {
  readonly manifiesto: Manifiesto;
  activar(anfitrion: Anfitrion): Promise<Contribuciones> | Contribuciones;
}

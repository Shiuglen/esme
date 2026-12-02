// Ronda 34 (v3.34.0) — Contrato wire compartido: Centro de Modelos, Esfuerzo por Modelo y Suscripciones.
// 0 ciclos AST (solo importa el tipo CasaIA).
import type { CasaIA } from "../IconosCasa";

export type EstadoConexionModeloV3 =
  | "suscripcion-activa"
  | "api-conectada"
  | "byok-activo"
  | "sin-conectar";

export type ParametroEsfuerzoApiV3 =
  | "pareto_rust"
  | "output_config.effort"
  | "reasoning.effort"
  | "thinking_level"
  | "effort_mode"
  | "reasoning"
  | "directo";

export interface OpcionEsfuerzoModeloV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly parametroApi: ParametroEsfuerzoApiV3;
  readonly valorApi: string;
  readonly tokensPensamientoEstimados: number;
  readonly descripcion: string;
}

export interface ModeloCentroV3 {
  readonly id: string;
  readonly casa: CasaIA;
  readonly nombre: string;
  readonly proveedorNombre: string;
  readonly descripcionCorta: string;
  readonly contextoK: number;
  readonly costoEntradaPor1M: number;
  readonly costoSalidaPor1M: number;
  readonly soportaRazonamiento: boolean;
  readonly soportaHerramientas: boolean;
  readonly soportaCodigo: boolean;
  readonly esfuerzos: readonly OpcionEsfuerzoModeloV3[];
  readonly esfuerzoPorDefecto: string;
  readonly estadoConexion: EstadoConexionModeloV3;
  readonly planSuscripcion?: string;
  readonly etiquetaAcceso: string;
  readonly esByok?: boolean;
}

export interface EstadoSuscripcionCasaV3 {
  readonly casa: CasaIA;
  readonly nombreCasa: string;
  readonly planNombre: string;
  readonly cliOficial?: string;
  readonly cliDetectado: boolean;
  readonly apiKeyEnEntorno: boolean;
  readonly tieneByok: boolean;
  readonly estadoConexion: EstadoConexionModeloV3;
  readonly comandoConectar?: string;
  readonly variableEntorno?: string;
}

export interface SeleccionModeloActivaV3 {
  readonly modeloId: string;
  readonly esfuerzoId: string;
}

export interface RespuestaCentroModelosV3 {
  readonly ok: boolean;
  readonly version: string;
  readonly sinGpuLocal: true;
  readonly seleccionActual: SeleccionModeloActivaV3;
  readonly modelos: readonly ModeloCentroV3[];
  readonly suscripciones: readonly EstadoSuscripcionCasaV3[];
  readonly totalConectados: number;
  readonly generadoEnIso: string;
  readonly error?: string;
}

export interface SolicitudSeleccionarModeloV3 {
  readonly modeloId: string;
  readonly esfuerzoId?: string;
}

export interface RespuestaSeleccionarModeloV3 {
  readonly ok: boolean;
  readonly sinGpuLocal: true;
  readonly seleccionActual?: SeleccionModeloActivaV3;
  readonly modelo?: ModeloCentroV3;
  readonly esfuerzo?: OpcionEsfuerzoModeloV3;
  readonly error?: string;
}

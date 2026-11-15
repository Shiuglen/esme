// Protocolo: el cable. JSON-RPC 2.0 sobre stdio o websocket que transporta los Evento y los comandos.
// Garantiza: toda solicitud con `id` recibe una respuesta con el mismo `id`; los eventos viajan
// como notificaciones (sin id) del método `evento`.
import type { Evento } from "./evento.js";
import type { Decision } from "./politica.js";

export type IdRpc = string | number;

export type ErrorRpc = { readonly code: number; readonly message: string; readonly data?: unknown };

export type SolicitudRpc<M extends string = string, P = unknown> = {
  readonly jsonrpc: "2.0";
  readonly id: IdRpc;
  readonly method: M;
  readonly params: P;
};
export type NotificacionRpc<M extends string = string, P = unknown> = {
  readonly jsonrpc: "2.0";
  readonly method: M;
  readonly params: P;
};
export type RespuestaRpc<R = unknown> =
  | { readonly jsonrpc: "2.0"; readonly id: IdRpc; readonly result: R }
  | { readonly jsonrpc: "2.0"; readonly id: IdRpc | null; readonly error: ErrorRpc };

/** Comandos cliente -> servidor. */
export type ComandosRpc = {
  "tarea.iniciar": { params: { tarea: string; modelo: string; carpeta: string }; result: { sesion: string } };
  "tarea.cancelar": { params: { sesion: string }; result: { ok: true } };
  "permiso.responder": { params: { sesion: string; idLlamada: string; permitir: boolean }; result: { ok: true } };
  "aprobacion.responder": { params: { sesion: string; id: string; respuesta: "permitir-una-vez" | "permitir-prefijo" | "denegar" }; result: { ok: true } };
  "sesion.volverA": { params: { sesion: string; punto: string }; result: { ok: true } };
};
export type MetodoComando = keyof ComandosRpc;

/** Notificaciones servidor -> cliente. */
export type NotificacionesRpc = {
  evento: Evento;
  "politica.cambiada": { perfil: Decision["perfil"] };
};

export const CODIGOS_RPC = {
  jsonInvalido: -32700,
  solicitudInvalida: -32600,
  metodoDesconocido: -32601,
  parametrosInvalidos: -32602,
  interno: -32603,
} as const;

export function notificacionDeEvento(evento: Evento): NotificacionRpc<"evento", Evento> {
  return { jsonrpc: "2.0", method: "evento", params: evento };
}

export function codificarLinea(mensaje: SolicitudRpc | NotificacionRpc | RespuestaRpc): string {
  return JSON.stringify(mensaje) + "\n";
}

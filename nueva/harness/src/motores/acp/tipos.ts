// Tipos de ACP (Agent Client Protocol) v1 que usa Esme como CLIENTE: lanza al agente (Gemini CLI, OpenCode, Qwen Code, Kimi Code)
// y le habla por stdio. Escritos a mano del esquema oficial `schema/v1/schema.json` de `@agentclientprotocol/sdk` 2.1.0 (Apache-2.0,
// el que trae instalado claude-agent-acp en este PC) y de https://agentclientprotocol.com/protocol/v1/ . Solo lo que se usa.
// `PromptResponse.usage` es del esquema INESTABLE (schema.unstable.json), pero Gemini CLI y OpenCode lo envían: se lee si viene.
// No se importa el SDK: el harness no lo tiene como dependencia y así nada de un paquete ajeno corre en el camino del motor.

export const VERSION_PROTOCOLO_ACP = 1;

/** Códigos de error de ACP (https://agentclientprotocol.com/protocol/v1/error). Un código desconocido es un fallo genérico. */
export const CODIGOS_ACP = {
  parseo: -32700,
  peticionInvalida: -32600,
  metodoNoEncontrado: -32601,
  parametrosInvalidos: -32602,
  interno: -32603,
  cancelada: -32800,
  autenticacionRequerida: -32000,
  noEncontrado: -32002,
} as const;

export type Implementacion = { readonly name: string; readonly title?: string | null; readonly version: string };

export type CapacidadesCliente = {
  readonly fs?: { readonly readTextFile?: boolean; readonly writeTextFile?: boolean };
  readonly terminal?: boolean;
  readonly auth?: { readonly terminal?: boolean };
};

export type CapacidadesAgente = {
  readonly loadSession?: boolean;
  readonly promptCapabilities?: { readonly image?: boolean; readonly audio?: boolean; readonly embeddedContext?: boolean };
  readonly mcpCapabilities?: { readonly http?: boolean; readonly sse?: boolean };
  readonly sessionCapabilities?: {
    readonly list?: object | null; readonly delete?: object | null; readonly additionalDirectories?: object | null;
    readonly resume?: object | null; readonly close?: object | null; readonly fork?: object | null;
  };
  readonly _meta?: Readonly<Record<string, unknown>>;
};

/** Resumen normalizado de las capacidades ACP v1 negociadas con el agente. */
export type CapacidadesSesionAcp = {
  readonly loadSession: boolean;
  readonly fork: boolean;
  readonly resume: boolean;
  readonly close: boolean;
  readonly delete: boolean;
  readonly list: boolean;
  readonly additionalDirectories: boolean;
  readonly childSessionUpdates: boolean;
};

/** Extrae de forma segura las capacidades de sesión ACP v1 (incluyendo `_meta["opencode/child-session-updates"]`). */
export function capacidadesSesionAcp(caps?: CapacidadesAgente): CapacidadesSesionAcp {
  const sc = caps?.sessionCapabilities;
  const meta = caps?._meta;
  const childUpdates = Boolean(meta && meta["opencode/child-session-updates"]);
  return {
    loadSession: caps?.loadSession === true,
    fork: sc !== undefined && sc.fork !== undefined && sc.fork !== null,
    resume: sc !== undefined && sc.resume !== undefined && sc.resume !== null,
    close: sc !== undefined && sc.close !== undefined && sc.close !== null,
    delete: sc !== undefined && sc.delete !== undefined && sc.delete !== null,
    list: sc !== undefined && sc.list !== undefined && sc.list !== null,
    additionalDirectories: sc !== undefined && sc.additionalDirectories !== undefined && sc.additionalDirectories !== null,
    childSessionUpdates: childUpdates,
  };
}

export type MetodoAutenticacion = { readonly id: string; readonly name: string; readonly description?: string | null; readonly type?: string };

export type RespuestaInitialize = {
  readonly protocolVersion: number;
  readonly agentCapabilities?: CapacidadesAgente;
  readonly authMethods?: readonly MetodoAutenticacion[];
  readonly agentInfo?: Implementacion | null;
};

export type ModoSesion = { readonly id: string; readonly name: string; readonly description?: string | null };
export type EstadoModos = { readonly currentModeId: string; readonly availableModes: readonly ModoSesion[] };
/** Opción de configuración de sesión (modelo, modo, razonamiento…). Solo se leen estos campos. */
export type OpcionConfig = {
  readonly id: string; readonly name: string; readonly category?: string | null; readonly type?: string;
  readonly currentValue?: unknown; readonly options?: readonly unknown[];
};

export type RespuestaSesion = {
  readonly sessionId?: string;
  readonly modes?: EstadoModos | null;
  readonly configOptions?: readonly OpcionConfig[] | null;
  readonly _meta?: Readonly<Record<string, unknown>>;
};

export type RespuestaForkSesion = {
  readonly sessionId: string;
  readonly modes?: EstadoModos | null;
  readonly configOptions?: readonly OpcionConfig[] | null;
  readonly _meta?: Readonly<Record<string, unknown>>;
};

export type RespuestaResumeSesion = {
  readonly sessionId?: string;
  readonly modes?: EstadoModos | null;
  readonly configOptions?: readonly OpcionConfig[] | null;
  readonly _meta?: Readonly<Record<string, unknown>>;
};

export type ActualizacionSesionHija = {
  readonly parentSessionId: string;
  readonly childSessionId: string;
  readonly update: ActualizacionSesion;
  readonly meta?: Readonly<Record<string, unknown>>;
};

export type BloqueContenido =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "resource_link"; readonly uri: string; readonly name: string }
  | { readonly type: "resource"; readonly resource: { readonly uri: string; readonly text?: string; readonly mimeType?: string | null } }
  | { readonly type: "image" | "audio"; readonly data: string; readonly mimeType: string };

export type TipoHerramientaAcp = "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "switch_mode" | "other";
export type EstadoHerramientaAcp = "pending" | "in_progress" | "completed" | "failed";

export type ContenidoHerramienta =
  | { readonly type: "content"; readonly content: BloqueContenido }
  | { readonly type: "diff"; readonly path: string; readonly oldText?: string | null; readonly newText: string }
  | { readonly type: "terminal"; readonly terminalId: string };

/** `ToolCall` y `ToolCallUpdate` comparten forma (en la actualización todo es opcional salvo el id). */
export type LlamadaHerramientaAcp = {
  readonly toolCallId: string;
  readonly title?: string | null;
  readonly name?: string | null;
  readonly kind?: TipoHerramientaAcp | null;
  readonly status?: EstadoHerramientaAcp | null;
  readonly content?: readonly ContenidoHerramienta[] | null;
  readonly locations?: readonly { readonly path: string; readonly line?: number | null }[] | null;
  readonly rawInput?: unknown;
  readonly rawOutput?: unknown;
  readonly _meta?: Record<string, unknown>;
};

export type ActualizacionSesion =
  | { readonly sessionUpdate: "user_message_chunk" | "agent_message_chunk" | "agent_thought_chunk"; readonly content: BloqueContenido; readonly messageId?: string | null }
  | ({ readonly sessionUpdate: "tool_call" } & LlamadaHerramientaAcp)
  | ({ readonly sessionUpdate: "tool_call_update" } & LlamadaHerramientaAcp)
  | { readonly sessionUpdate: "plan"; readonly entries: readonly { readonly content: string; readonly priority: string; readonly status: string }[] }
  | { readonly sessionUpdate: "current_mode_update"; readonly currentModeId: string }
  | { readonly sessionUpdate: "config_option_update"; readonly configOptions: readonly OpcionConfig[] }
  | { readonly sessionUpdate: "usage_update"; readonly used: number; readonly size: number; readonly cost?: { readonly amount: number; readonly currency: string } | null }
  | { readonly sessionUpdate: "notice"; readonly severity: string; readonly title: string; readonly description?: string | null }
  | { readonly sessionUpdate: "available_commands_update" | "session_info_update" | "compaction_update" | "compaction_summary_chunk"; readonly [k: string]: unknown };

export type NotificacionSesion = {
  readonly sessionId: string;
  readonly update: ActualizacionSesion;
  readonly _meta?: Readonly<Record<string, unknown>>;
};

export type TipoOpcionPermiso = "allow_once" | "allow_always" | "reject_once" | "reject_always";
export type OpcionPermiso = { readonly optionId: string; readonly name: string; readonly kind: TipoOpcionPermiso };

export type PeticionPermisoAcp = { readonly sessionId: string; readonly toolCall: LlamadaHerramientaAcp; readonly options: readonly OpcionPermiso[] };
export type RespuestaPermisoAcp = { readonly outcome: { readonly outcome: "cancelled" } | { readonly outcome: "selected"; readonly optionId: string } };

export type MotivoParada = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled";

/** Uso del turno (esquema inestable de ACP; lo mandan Gemini CLI y OpenCode). */
export type UsoAcp = {
  readonly totalTokens: number; readonly inputTokens: number; readonly outputTokens: number;
  readonly thoughtTokens?: number | null; readonly cachedReadTokens?: number | null; readonly cachedWriteTokens?: number | null;
};

export type RespuestaPrompt = { readonly stopReason: MotivoParada; readonly usage?: UsoAcp | null; readonly _meta?: Record<string, unknown> };

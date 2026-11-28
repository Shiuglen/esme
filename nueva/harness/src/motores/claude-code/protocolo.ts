// El protocolo de máquina de Claude Code: `claude -p --input-format stream-json --output-format stream-json --verbose`.
// Una línea JSON por mensaje en cada sentido. Hacia Esme: `system` (init, api_retry, permission_denied…), `assistant`, `user`
// (resultados de herramientas), `stream_event` (con --include-partial-messages), `rate_limit_event`, `result` (uno por turno) y
// `control_request` (el binario pide algo: un permiso o un gancho). Hacia el binario: mensajes `user`, `control_request` (initialize,
// interrupt, get_usage…) y `control_response` (la respuesta a lo que pidió). Una petición puede retirarse con `control_cancel_request`.
// Tipos: un SUBCONJUNTO de los de @anthropic-ai/claude-agent-sdk 0.3.319 (sdk.d.ts), la versión que casa con el binario instalado
// (2.1.319). Solo lo que Esme lee; lo demás se ignora (el binario añade tipos y campos en cada versión: «conjunto abierto»).
// Ejemplos literales de cada forma: ./ejemplos-oficiales.ts.

export type Json = Record<string, unknown>;

/** Bloque de contenido de la API de mensajes (texto, razonamiento, llamada, resultado). */
export type Bloque = {
  readonly type?: string;
  readonly text?: string;
  readonly thinking?: string;
  readonly id?: string;
  readonly name?: string;
  readonly input?: Json;
  readonly tool_use_id?: string;
  readonly content?: unknown;
  readonly is_error?: boolean;
};

/** Uso de una llamada o de un turno (campos de la API de mensajes). */
export type UsoClaude = {
  readonly input_tokens?: number;
  readonly output_tokens?: number;
  readonly cache_read_input_tokens?: number;
  readonly cache_creation_input_tokens?: number;
};

/** `SDKSystemMessage` (init) y los demás `system` que Esme mira. */
export type MensajeSistema = {
  readonly type: "system";
  readonly subtype: string;
  readonly session_id?: string;
  /** init: de dónde sale la credencial. "none" = sesión de claude.ai (la suscripción); "ANTHROPIC_API_KEY", "apiKeyHelper"… = clave. */
  readonly apiKeySource?: string;
  readonly claude_code_version?: string;
  readonly cwd?: string;
  readonly tools?: readonly string[];
  readonly model?: string;
  readonly permissionMode?: string;
  readonly capabilities?: readonly string[];
  readonly mcp_servers?: readonly { readonly name: string; readonly status: string }[];
  // api_retry (`SDKAPIRetryMessage`)
  readonly attempt?: number;
  readonly max_retries?: number;
  readonly retry_delay_ms?: number;
  readonly error_status?: number | null;
  readonly error?: string;
  // permission_denied (`SDKPermissionDeniedMessage`)
  readonly tool_name?: string;
  readonly tool_use_id?: string;
  readonly message?: string;
};

/** `SDKAssistantMessage`: uno por bloque terminado; varios pueden compartir `message.id`. */
export type MensajeAsistente = {
  readonly type: "assistant";
  readonly message: { readonly id?: string; readonly model?: string; readonly content?: readonly Bloque[]; readonly usage?: UsoClaude };
  /** No nulo si lo produjo un subagente lanzado por esa llamada. */
  readonly parent_tool_use_id?: string | null;
  /** `SDKAssistantMessageError`: authentication_failed, rate_limit, billing_error, overloaded… */
  readonly error?: string;
  readonly session_id?: string;
};

/** `SDKUserMessage` que el binario devuelve: los resultados de herramientas. */
export type MensajeUsuario = {
  readonly type: "user";
  readonly message: { readonly content?: readonly Bloque[] | string };
  readonly parent_tool_use_id?: string | null;
  readonly session_id?: string;
};

/** `SDKPartialAssistantMessage` (con --include-partial-messages). */
export type MensajeFlujo = {
  readonly type: "stream_event";
  readonly event: { readonly type?: string; readonly delta?: { readonly type?: string; readonly text?: string; readonly thinking?: string } };
  readonly parent_tool_use_id?: string | null;
  readonly session_id?: string;
};

/** `SDKRateLimitInfo`: solo para sesiones de suscripción de claude.ai. */
export type InfoLimite = {
  readonly status: "allowed" | "allowed_warning" | "rejected";
  readonly resetsAt?: number;
  readonly rateLimitType?: string;
  readonly utilization?: number;
  readonly overageStatus?: string;
  readonly overageDisabledReason?: string;
  readonly isUsingOverage?: boolean;
  readonly errorCode?: string;
};
export type MensajeLimite = { readonly type: "rate_limit_event"; readonly rate_limit_info: InfoLimite; readonly session_id?: string };

/** `SDKResultMessage`: exactamente uno por turno. `total_cost_usd` y `modelUsage` son ACUMULADOS del proceso (y de la sesión
 *  reanudada); `usage` es solo del bucle principal y de este turno. */
export type MensajeResultado = {
  readonly type: "result";
  readonly subtype: string;
  readonly is_error?: boolean;
  readonly result?: string;
  readonly errors?: readonly string[];
  readonly num_turns?: number;
  readonly stop_reason?: string | null;
  readonly terminal_reason?: string;
  readonly total_cost_usd?: number;
  readonly usage?: UsoClaude;
  readonly permission_denials?: readonly { readonly tool_name: string; readonly tool_use_id: string }[];
  readonly api_error_status?: number | null;
  readonly session_id?: string;
};

export type PeticionPermiso = {
  readonly subtype: "can_use_tool";
  readonly tool_name: string;
  readonly input: Json;
  readonly tool_use_id?: string;
  readonly blocked_path?: string;
  readonly decision_reason?: string;
  readonly decision_reason_type?: string;
  readonly title?: string;
  readonly agent_id?: string;
};
export type PeticionGancho = { readonly subtype: "hook_callback"; readonly callback_id: string; readonly input: Json; readonly tool_use_id?: string };
export type PeticionDelBinario = PeticionPermiso | PeticionGancho | { readonly subtype: string };
export type SolicitudControl = { readonly type: "control_request"; readonly request_id: string; readonly request: PeticionDelBinario };
export type RespuestaControl = {
  readonly type: "control_response";
  readonly response: { readonly subtype: "success" | "error"; readonly request_id: string; readonly response?: Json; readonly error?: string };
};
export type CancelacionControl = { readonly type: "control_cancel_request"; readonly request_id: string };

export type MensajeClaude =
  | MensajeSistema | MensajeAsistente | MensajeUsuario | MensajeFlujo | MensajeLimite | MensajeResultado
  | SolicitudControl | RespuestaControl | CancelacionControl;

const TIPOS = new Set(["system", "assistant", "user", "stream_event", "rate_limit_event", "result", "control_request", "control_response", "control_cancel_request"]);

/** Lee una línea. Lo que no es JSON, no es objeto o es de un tipo que Esme no conoce devuelve undefined (se ignora, no rompe). */
export function leerLinea(linea: string): MensajeClaude | undefined {
  let v: unknown;
  try { v = JSON.parse(linea); } catch { return undefined; }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const t = (v as Json).type;
  if (typeof t !== "string" || !TIPOS.has(t)) return undefined;
  if (t === "control_request") {
    const r = (v as Json).request as Json | undefined;
    if (typeof (v as Json).request_id !== "string" || typeof r !== "object" || r === null || typeof r.subtype !== "string") return undefined;
  }
  return v as MensajeClaude;
}

// ---------- lo que Esme escribe en stdin ----------
const linea = (o: Json): string => `${JSON.stringify(o)}\n`;

/** Un turno nuevo: el mensaje de la persona (forma de client.py del SDK oficial). */
export const mensajeDeUsuario = (texto: string): string =>
  linea({ type: "user", message: { role: "user", content: texto }, parent_tool_use_id: null, session_id: "default" });

export const peticionControl = (requestId: string, request: Json): string => linea({ type: "control_request", request_id: requestId, request });

export const respuestaControl = (requestId: string, response: Json): string =>
  linea({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });

export const respuestaError = (requestId: string, error: string): string =>
  linea({ type: "control_response", response: { subtype: "error", request_id: requestId, error } });

/** La decisión de un permiso (`PermissionResult`). Al permitir se devuelve la entrada tal cual (como hace el SDK oficial). */
export const decisionPermiso = (d: { permitir: true; entrada: Json } | { permitir: false; motivo: string }): Json =>
  d.permitir ? { behavior: "allow", updatedInput: d.entrada } : { behavior: "deny", message: d.motivo };

/** La salida de un gancho PreToolUse (`SyncHookJSONOutput` con `PreToolUseHookSpecificOutput`). */
export const salidaPreToolUse = (permitir: boolean, motivo: string): Json =>
  ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: permitir ? "allow" : "deny", permissionDecisionReason: motivo } });

/** Id del gancho PreToolUse que Esme registra en `initialize`: con él ve TODAS las llamadas, también las que Claude Code permitiría solo. */
export const ID_GANCHO_PREVIO = "esme-pretooluse";

/** `initialize`: registra el gancho PreToolUse para todas las herramientas. Plazo en SEGUNDOS (sdk.d.ts, HookCallbackMatcher) y
 *  `onFailure: "block"`: si Esme no contesta bien, la llamada se bloquea (falla cerrado). */
export const peticionInicializar = (plazoGanchoS: number): Json => ({
  subtype: "initialize",
  hooks: { PreToolUse: [{ hookCallbackIds: [ID_GANCHO_PREVIO], timeout: plazoGanchoS, onFailure: "block" }] },
});

/** Texto plano de un `content` de tool_result (cadena o lista de bloques). */
export const textoDe = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (typeof (x as Bloque)?.text === "string" ? (x as Bloque).text : "")).join("") : "";

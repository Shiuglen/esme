// Ejemplos de mensajes del protocolo de Claude Code (stream-json), TAL CUAL los dan las fuentes oficiales. Las pruebas y el
// binario falso los usan para imitar el formato real: si una versión nueva lo cambia, se cambia aquí con su fuente.
// Leído el 16-nov-2026. Fuentes:
//  [PY]   github.com/anthropics/claude-agent-sdk-python (MIT, Anthropic), commit 4720d367f7db9d5df8a166c74d7f36a538ac8c34:
//         tests/test_rate_limit_event_repro.py, tests/test_tool_callbacks.py, tests/test_message_parser.py,
//         src/claude_agent_sdk/_internal/query.py (cómo se escriben initialize, interrupt y las control_response),
//         src/claude_agent_sdk/client.py (el mensaje de usuario por stdin).
//  [DOC]  code.claude.com/docs/en/hooks.md (entrada común y salida de PreToolUse), /errors.md (la herramienta de permisos y los
//         textos de límite y de sesión), /headless.md (api_retry y el filtro de text_delta).
//  [TS]   @anthropic-ai/claude-agent-sdk 0.3.319 (claudeCodeVersion 2.1.319, la versión instalada), sdk.d.ts: los tipos que
//         no traen ejemplo literal. Lo «construido del tipo» lo dice en su comentario.
// Nada de esto es una respuesta real de un modelo: son los ejemplos de la documentación y de las pruebas oficiales.

/** [PY] tests/test_rate_limit_event_repro.py, `test_rate_limit_event_parsed_as_typed_message` (aviso de la ventana de 5 h). */
export const LIMITE_AVISO = {
  type: "rate_limit_event",
  rate_limit_info: {
    status: "allowed_warning",
    resetsAt: 1700000000,
    rateLimitType: "five_hour",
    utilization: 0.85,
    isUsingOverage: false,
  },
  uuid: "550e8400-e29b-41d4-a716-446655440000",
  session_id: "test-session-id",
} as const;

/** [PY] `test_rate_limit_event_rejected_parsed` (corte de la semana, sin crédito extra). */
export const LIMITE_RECHAZO = {
  type: "rate_limit_event",
  rate_limit_info: {
    status: "rejected",
    resetsAt: 1700003600,
    rateLimitType: "seven_day",
    isUsingOverage: false,
    overageStatus: "rejected",
    overageDisabledReason: "out_of_credits",
  },
  uuid: "660e8400-e29b-41d4-a716-446655440001",
  session_id: "test-session-id",
} as const;

/** [PY] `test_rate_limit_event_minimal_fields`. */
export const LIMITE_MINIMO = {
  type: "rate_limit_event",
  rate_limit_info: { status: "allowed" },
  uuid: "770e8400-e29b-41d4-a716-446655440002",
  session_id: "test-session-id",
} as const;

/** [PY] tests/test_tool_callbacks.py, `test_permission_callback_allow`: la petición de permiso más simple. */
export const PERMISO_SIMPLE = {
  type: "control_request",
  request_id: "test-1",
  request: {
    subtype: "can_use_tool",
    tool_name: "TestTool",
    input: { param: "value" },
    permission_suggestions: [],
  },
} as const;

/** [PY] `test_permission_callback_deny`. */
export const PERMISO_PELIGROSO = {
  type: "control_request",
  request_id: "test-2",
  request: {
    subtype: "can_use_tool",
    tool_name: "DangerousTool",
    input: { command: "rm -rf /" },
    permission_suggestions: [],
  },
} as const;

/** [PY] la petición con todos los campos de contexto (motivo, ruta bloqueada, título). */
export const PERMISO_CON_MOTIVO = {
  type: "control_request",
  request_id: "test-reason",
  request: {
    subtype: "can_use_tool",
    tool_name: "Bash",
    input: { command: "rm -rf /tmp/x" },
    permission_suggestions: [],
    tool_use_id: "toolu_01DEF456",
    blocked_path: "/tmp/x",
    decision_reason: "PreToolUse hook flagged this as destructive",
    title: "Claude wants to run a Bash command",
    display_name: "Bash",
    description: "rm -rf /tmp/x",
  },
} as const;

/** [PY] `test_hook_callback`: el binario llama a un gancho registrado en `initialize` (la entrada aquí es la de la prueba). */
export const GANCHO_LLAMADA = {
  type: "control_request",
  request_id: "test-hook-1",
  request: {
    subtype: "hook_callback",
    callback_id: "test_hook_0",
    input: { test: "data" },
    tool_use_id: "tool-123",
  },
} as const;

/** [DOC] hooks.md, «Common input fields»: la entrada de un PreToolUse (Bash). */
export const ENTRADA_PRETOOLUSE = {
  session_id: "abc123",
  prompt_id: "550e8400-e29b-41d4-a716-446655440000",
  transcript_path: "/home/user/.claude/projects/.../transcript.jsonl",
  cwd: "/home/user/my-project",
  scratchpad_dir: "/tmp/claude-1000/-home-user-my-project/abc123/scratchpad",
  permission_mode: "default",
  hook_event_name: "PreToolUse",
  tool_name: "Bash",
  tool_input: {
    command: "npm test",
    description: "Run test suite",
    timeout: 120000,
    run_in_background: false,
  },
  tool_use_id: "toolu_01ABC123...",
} as const;

/** [DOC] hooks.md, «PreToolUse decision control»: la salida de un PreToolUse. */
export const SALIDA_PRETOOLUSE = {
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "allow",
    permissionDecisionReason: "My reason here",
    updatedInput: { field_to_modify: "new value" },
    additionalContext: "Current environment: production. Proceed with caution.",
  },
} as const;

/** [PY] tests/test_message_parser.py, `test_parse_valid_assistant_message`: texto y una llamada a herramienta. */
export const ASISTENTE_CON_HERRAMIENTA = {
  type: "assistant",
  message: {
    content: [
      { type: "text", text: "Hello" },
      { type: "tool_use", id: "tool_123", name: "Read", input: { file_path: "/test.txt" } },
    ],
    model: "claude-opus-4-1-20250805",
  },
} as const;

/** [PY] `test_parse_assistant_message_with_thinking`. */
export const ASISTENTE_PENSANDO = {
  type: "assistant",
  message: {
    content: [
      { type: "thinking", thinking: "I'm thinking about the answer...", signature: "sig-123" },
      { type: "text", text: "Here's my response" },
    ],
    model: "claude-opus-4-1-20250805",
  },
} as const;

/** [PY] `test_parse_user_message_with_tool_result`. */
export const RESULTADO_HERRAMIENTA = {
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: "tool_789", content: "File contents here" }] },
} as const;

/** [PY] el resultado de herramienta con error. */
export const RESULTADO_HERRAMIENTA_ERROR = {
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: "tool_error", content: "File not found", is_error: true }] },
} as const;

/** [PY] `test_parse_valid_result_message`: el `result` mínimo que cierra un turno. */
export const RESULTADO_MINIMO = {
  type: "result",
  subtype: "success",
  duration_ms: 1000,
  duration_api_ms: 500,
  is_error: false,
  num_turns: 2,
  session_id: "session_123",
} as const;

/** [PY] un evento de flujo parcial (con `--include-partial-messages`). */
export const FLUJO_INICIO = { type: "stream_event", uuid: "event-1", session_id: "session_123", event: { type: "message_start" } } as const;

/** Construido del filtro de headless.md (`select(.type == "stream_event" and .event.delta.type? == "text_delta") | .event.delta.text`)
 *  y del evento `content_block_delta` de la API de mensajes en streaming: un trozo de texto. */
export const FLUJO_TEXTO = {
  type: "stream_event",
  uuid: "event-2",
  session_id: "session_123",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hola" } },
} as const;

/** [DOC] hooks.md, «defer»: un turno que termina con una herramienta aplazada. */
export const RESULTADO_APLAZADO = {
  type: "result",
  subtype: "success",
  stop_reason: "tool_deferred",
  session_id: "abc123",
  deferred_tool_use: {
    id: "toolu_01abc",
    name: "AskUserQuestion",
    input: { questions: [{ question: "Which framework?", header: "Framework", options: [{ label: "React", description: "Component library" }, { label: "Vue", description: "Progressive framework" }], multiSelect: false }] },
  },
} as const;

/** [PY] src/claude_agent_sdk/client.py: el mensaje de usuario que el SDK escribe en stdin. */
export const MENSAJE_USUARIO = { type: "user", message: { role: "user", content: "Hello" }, parent_tool_use_id: null, session_id: "default" } as const;

/** [PY] _internal/query.py: la petición `initialize` (sin ganchos) y la de interrumpir. El `request_id` lo elige quien envía. */
export const PETICION_INICIALIZAR = { type: "control_request", request_id: "req_1_0a1b2c3d", request: { subtype: "initialize", hooks: null } } as const;
export const PETICION_INTERRUMPIR = { type: "control_request", request_id: "req_2_0a1b2c3d", request: { subtype: "interrupt" } } as const;

/** [PY] _internal/query.py: cómo se contesta a una petición (bien o con error). */
export const RESPUESTA_PERMITIR = {
  type: "control_response",
  response: { subtype: "success", request_id: "test-1", response: { behavior: "allow", updatedInput: { param: "value" } } },
} as const;
export const RESPUESTA_DENEGAR = {
  type: "control_response",
  response: { subtype: "success", request_id: "test-2", response: { behavior: "deny", message: "Security policy violation" } },
} as const;
export const RESPUESTA_ERROR = {
  type: "control_response",
  response: { subtype: "error", request_id: "test-3", error: "Unsupported control request subtype: algo" },
} as const;

/** [DOC] headless.md, tabla de `system/api_retry`. Construido con los campos y valores de esa tabla (no trae JSON literal). */
export const REINTENTO_API = {
  type: "system",
  subtype: "api_retry",
  attempt: 1,
  max_retries: 10,
  retry_delay_ms: 2000,
  error_status: 529,
  error: "overloaded",
  uuid: "aa0e8400-e29b-41d4-a716-446655440009",
  session_id: "session_123",
} as const;

/** [TS] sdk.d.ts, `SDKSystemMessage` (subtype "init"): construido del tipo con los campos obligatorios. `apiKeySource: "none"`
 *  es una sesión de claude.ai (OAuth), la de la suscripción de la persona. */
export const INICIO_SESION = {
  type: "system",
  subtype: "init",
  apiKeySource: "none",
  claude_code_version: "2.1.319",
  cwd: "/home/user/my-project",
  tools: ["Bash", "Read", "Edit", "Write"],
  mcp_servers: [],
  model: "claude-sonnet-4-6",
  permissionMode: "default",
  slash_commands: [],
  output_style: "default",
  skills: [],
  plugins: [],
  uuid: "bb0e8400-e29b-41d4-a716-446655440010",
  session_id: "session_123",
} as const;

/** [DOC] errors.md: los textos con los que acaba un turno por límite del plan y por sesión no iniciada. */
export const TEXTOS_LIMITE = [
  "You've hit your session limit · resets 3:45pm",
  "You've hit your weekly limit · resets Mon 12:00am",
  "You've hit your Opus limit · resets 3:45pm",
  "You've hit your Sonnet limit · resets 3:45pm",
] as const;
export const TEXTO_SIN_SESION = "Not logged in · Please run /login";
export const TEXTO_SIN_SESION_ESCRITORIO = "Authentication required · Sign in again to continue";

/** [DOC] errors.md: lo que debe devolver una herramienta MCP pasada con `--permission-prompt-tool` (un solo bloque de texto). */
export const HERRAMIENTA_PERMISO_PERMITIR = '{"behavior": "allow"}';
export const HERRAMIENTA_PERMISO_DENEGAR = '{"behavior": "deny", "message": "<reason>"}';

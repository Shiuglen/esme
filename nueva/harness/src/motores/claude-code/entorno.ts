// El entorno con el que se lanza Claude Code. Lista de PERMITIDOS (como el aislamiento, src/aislamiento/entorno.ts) más lo que
// el binario necesita para llegar a la red de la persona (proxies y certificados de su empresa) y encontrar su sesión (HOME).
// Garantiza: nunca pasan las variables que cambian a quién se cobra o adónde van las peticiones (ANTHROPIC_*, tokens de OAuth),
// ni las de una sesión de Claude Code que esté lanzando a Esme (CLAUDECODE, CLAUDE_CODE_*, CLAUDE_AGENT_SDK_*…), ni aunque
// lleguen como `extra`. Así el binario usa la sesión que la persona ya inició con `claude` y nada más.
// Por qué cada prohibida (code.claude.com/docs/en/env-vars.md): ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / CLAUDE_CODE_OAUTH_TOKEN
// cambian la credencial; ANTHROPIC_BASE_URL manda las peticiones (con la credencial) a otro servidor; CLAUDE_CODE_SIMPLE (que una
// sesión de Claude Code exporta) apaga la lectura de OAuth y del llavero: el binario no vería la suscripción; CLAUDECODE hace creer
// al binario que corre dentro de otro (el SDK oficial también la quita, claude-agent-sdk-python #573).

/** Exactas que pasan si están en el entorno de Esme. */
const PERMITIDAS = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TERM", "TZ", "LANG", "LANGUAGE", "TMPDIR",
  // red de la persona (su empresa puede exigir proxy y una autoridad de certificados propia)
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  // dónde viven configuración y datos (el binario busca ahí su sesión en Linux)
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR",
  // Windows y macOS
  "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "HOMEDRIVE", "HOMEPATH",
  "__CF_USER_TEXT_ENCODING",
]);

/** Prohibidas SIEMPRE, también como `extra`. */
const PROHIBIDA = /^(ANTHROPIC_|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_DESKTOP_|CLAUDE_EFFORT$|CLAUDE_PID$|CLAUDE_PREVIEW_|AI_AGENT$|MCP_|OTEL_|AWS_|GOOGLE_|GCLOUD_|AZURE_|VERTEX_|BEDROCK_)/;

/** Las que Esme puede fijar a propósito (no se heredan nunca): otra carpeta de configuración de Claude Code (otra cuenta de la persona). */
const EXTRA_PERMITIDAS = new Set(["CLAUDE_CONFIG_DIR", "DISABLE_TELEMETRY", "DISABLE_AUTOUPDATER", "DISABLE_ERROR_REPORTING"]);

export const esProhibida = (nombre: string): boolean => PROHIBIDA.test(nombre);

/** El entorno del motor. `extra` solo puede añadir PERMITIDAS o EXTRA_PERMITIDAS; lo demás se rechaza (lanza): un error ruidoso
 *  antes que un motor que cobra a otra cuenta en silencio. */
export function entornoClaudeCode(origen: NodeJS.ProcessEnv, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(origen)) if (v !== undefined && !esProhibida(k) && (PERMITIDAS.has(k) || /^LC_[A-Z_]+$/.test(k))) r[k] = v;
  for (const [k, v] of Object.entries(extra)) {
    if (esProhibida(k) || !(PERMITIDAS.has(k) || EXTRA_PERMITIDAS.has(k) || /^LC_[A-Z_]+$/.test(k))) throw new Error(`variable no permitida para Claude Code: ${k}`);
    r[k] = v;
  }
  // Sin actualizarse solo a mitad de una tarea: el binario que se probó es el que corre.
  r.DISABLE_AUTOUPDATER ??= "1";
  return r;
}

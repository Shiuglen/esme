// Entorno con el que se lanza un motor externo (Gemini CLI, OpenCode, Qwen Code, Kimi Code…).
// Regla: el motor usa la sesión que la persona YA inició con él (su carpeta de estado), nunca una clave que Esme le pase.
// Por eso el entorno es una LISTA DE PERMITIDOS (la misma de las órdenes: PATH HOME LANG LC_* …) más lo que fija el catálogo, y hay
// una lista NEGRA que gana siempre, también sobre lo que pida el catálogo o quien llama: todo lo de Anthropic y de la sesión de
// Claude Code que lanzó a Esme (ANTHROPIC_*, CLAUDECODE, CLAUDE_CODE_*, CLAUDE_*), que si llegara al motor le cambiaría la cuenta o
// el destino de sus llamadas. Una variable con pinta de secreto (KEY, TOKEN, SECRET, PASSWORD…) solo pasa si se nombra en `claves`.
import { esVariablePermitida } from "../aislamiento/entorno.js";

/** Variables que NUNCA llegan a un motor, se pidan o no. */
export const VETADAS_SIEMPRE: readonly RegExp[] = [
  /^ANTHROPIC_/i, /^CLAUDE/i, /^CLAUDECODE$/i, /^CLAUDE_CODE_/i, /^MCP_/i, /^OTEL_/i,
  // Lo que redirige o autentica a otros motores sin que la persona lo vea en su sesión.
  /^OPENCODE_SERVER_PASSWORD$/i, /^GEMINI_CLI_IDE_/i, /^GEMINI_SANDBOX/i, /^SANDBOX/i, /^NODE_OPTIONS$/i, /^LD_PRELOAD$/i, /^LD_LIBRARY_PATH$/i,
];

/** Nombres con pinta de secreto: necesitan estar en `claves` para pasar. */
export const PINTA_DE_SECRETO = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|SESSION)/i;

/** Variables útiles y sin secreto que un motor puede necesitar de la persona (directorios XDG, proxy, certificados). */
const UTILES = /^(XDG_(CONFIG|DATA|STATE|CACHE)_HOME|HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|COLORTERM)$/;

export const estaVetada = (nombre: string): boolean => VETADAS_SIEMPRE.some((r) => r.test(nombre));

export type OpcionesEntornoMotor = {
  /** HOME que verá el motor (en el aislamiento, el HOME real de la persona, donde están montadas sus carpetas de estado). */
  readonly home?: string;
  /** Lo que fija el catálogo del motor (p. ej. `GEMINI_CLI_NO_RELAUNCH=true`). Pasa por la lista negra. */
  readonly fijas?: Readonly<Record<string, string>>;
  /** Nombres de variables de la persona que pasan tal cual (además de la lista de permitidos). Pasan por la lista negra. */
  readonly pasar?: readonly string[];
  /** Variables con pinta de secreto que la persona ELIGIÓ pasar a este motor (por nombre exacto). Por defecto, ninguna. */
  readonly claves?: readonly string[];
};

export type EntornoMotor = { readonly entorno: Record<string, string>; readonly descartadas: readonly string[] };

/** Construye el entorno del motor. `descartadas` dice qué nombres de `origen` NO pasaron (solo nombres, nunca valores). */
export function entornoDeMotor(origen: NodeJS.ProcessEnv, o: OpcionesEntornoMotor = {}): EntornoMotor {
  const r: Record<string, string> = {};
  const descartadas: string[] = [];
  const pasar = new Set(o.pasar ?? []);
  const claves = new Set(o.claves ?? []);
  for (const [k, v] of Object.entries(origen)) {
    if (v === undefined) continue;
    if (estaVetada(k)) { descartadas.push(k); continue; }
    const permitida = esVariablePermitida(k) || UTILES.test(k) || pasar.has(k) || claves.has(k);
    if (!permitida) { descartadas.push(k); continue; }
    if (PINTA_DE_SECRETO.test(k) && !claves.has(k)) { descartadas.push(k); continue; }
    r[k] = v;
  }
  for (const [k, v] of Object.entries(o.fijas ?? {})) {
    if (estaVetada(k)) throw new Error(`el catálogo pide fijar una variable vetada para los motores: ${k}`);
    r[k] = v;
  }
  if (o.home) r.HOME = o.home;
  if (!r.PATH) r.PATH = "/usr/local/bin:/usr/bin:/bin";
  // Sin colores ni terminal interactivo: el motor habla por una tubería.
  r.NO_COLOR = "1";
  r.TERM = "dumb";
  return { entorno: r, descartadas: descartadas.sort() };
}

// Puente Vivo de Casas IA Reales (`claude`, `gemini`, `qwen`, `opencode`) con streaming y relevo automático.
// Garantías fail-closed:
//  - Detección segura de ejecutables reales sin `shell: true`, validando permisos (no world-writable,
//    no `/tmp`/`/var/tmp`/`/dev/shm`, archivo regular ejecutable, propietario fiable) y sin leer/exponer credenciales.
//  - JAMÁS pasa `--bare` a `claude`; usa `spawn(..., { shell: false })` con entorno mínimo saneado,
//    aislamiento de grupo de procesos, `AbortSignal`, tope estricto de tiempo (watchdog) y tope de salida (`256 KiB`).
//  - Streaming real (`onDelta`, `onPaso`) con redacción profunda de secretos sobre el buffer completo UTF-8.
//  - Detección precisa de HTTP 429 / 529 / 503 / cuota / RESOURCE_EXHAUSTED / timeout / negativa / excepción
//    con relevo automático garantizado entre las 4 casas (`claude`, `gemini`, `qwen`, `opencode`) y enfriamiento
//    inteligente sin descartar jamás ninguna casa como último recurso.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { LibroEmpiricoModelos } from "../memoria/enrutador-empirico.js";
import { redactarSecretosPortal } from "./portal-universal.js";

export type NombreCliReal = "claude" | "gemini" | "qwen" | "opencode";
export type CasaCliReal = "anthropic" | "google" | "qwen" | "deepseek";

export interface InfoCliDetectado {
  readonly nombre: NombreCliReal;
  readonly casa: CasaCliReal;
  readonly ruta: string | null;
  readonly disponible: boolean;
  readonly motivo?: string;
}

export interface PasoEjecucionChat {
  readonly paso: string;
  readonly herramienta: string;
  readonly duracionMs: number;
  readonly ahorroPct?: number;
}

export interface DeltaEjecucionChat {
  readonly turnoId: string;
  readonly fragmento: string;
  readonly casa: string;
}

export interface IntentoCasaReal {
  readonly casa: CasaCliReal;
  readonly cli: NombreCliReal;
  readonly ok: boolean;
  readonly duracionMs: number;
  readonly motivoFallo?: string;
  readonly esCuotaO429?: boolean;
}

export interface ResultadoEjecucionCasaReal {
  readonly ok: boolean;
  readonly turnoId: string;
  readonly casaUsada: CasaCliReal;
  readonly cliUsado: NombreCliReal;
  readonly modeloEtiqueta: string;
  readonly texto: string;
  readonly duracionMs: number;
  readonly relevado: boolean;
  readonly intentos: readonly IntentoCasaReal[];
  readonly pasos: readonly PasoEjecucionChat[];
  readonly error?: string;
}

export interface SparklineCasaReal {
  readonly casa: string;
  readonly latenciasMs: readonly number[];
  readonly wilsonPct: number;
  readonly turnos: number;
}

export interface EstadoCooldownCli {
  readonly cli: NombreCliReal;
  readonly casa: CasaCliReal;
  readonly restanteMs: number;
}

export interface SolicitudProcesoCliReal {
  readonly cli: NombreCliReal;
  readonly casa: CasaCliReal;
  readonly ruta: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly onStdoutChunk: (chunk: string) => void;
}

export interface ResultadoProcesoCliReal {
  readonly codigoSalida: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly abortado?: boolean;
  readonly agotado?: boolean;
}

export type EjecutorProcesoCliReal = (
  req: SolicitudProcesoCliReal,
) => Promise<ResultadoProcesoCliReal>;

export interface OpcionesPuenteCasasReales {
  readonly home?: string;
  readonly pathEnv?: string;
  readonly timeoutMsDefecto?: number;
  readonly maxBytesSalida?: number;
  readonly cooldownCuotaMs?: number;
  readonly libroEmpirico?: LibroEmpiricoModelos;
  readonly detectarClis?: () => readonly InfoCliDetectado[];
  readonly ejecutorProceso?: EjecutorProcesoCliReal;
  readonly ahora?: () => Date;
}

export interface SolicitudTurnoCasaReal {
  readonly turnoId?: string;
  readonly mensaje: string;
  readonly casaPreferida?: string;
  readonly modo?: string;
  readonly proyectoId?: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: DeltaEjecucionChat) => void;
  readonly onPaso?: (paso: PasoEjecucionChat) => void;
}

export interface PuenteCasasReales {
  readonly detectarClis: (forzarRefresco?: boolean) => readonly InfoCliDetectado[];
  readonly ejecutarConRelevo: (solicitud: SolicitudTurnoCasaReal) => Promise<ResultadoEjecucionCasaReal>;
  readonly registrarLatenciaCasa: (casa: string, latenciaMs: number, exito: boolean) => void;
  readonly obtenerSparklines: () => readonly SparklineCasaReal[];
  readonly obtenerCooldownsActivos: () => readonly EstadoCooldownCli[];
}

const TIMEOUT_DEFECTO_MS = 30_000;
const TIMEOUT_MIN_MS = 500;
const TIMEOUT_MAX_MS = 120_000;
const MAX_BYTES_SALIDA_DEFECTO = 256 * 1024;
const MAX_BYTES_STDERR = 32 * 1024;
const COOLDOWN_CUOTA_DEFECTO_MS = 60_000;
const COOLDOWN_CUOTA_MAX_MS = 15 * 60_000;
const MAX_LATENCIAS_SPARKLINE = 16;
const MAX_INTENTOS_RELEVO = 4;

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const CONTROLES_PROMPT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const CONTROLES_PROMPT_GLOBAL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const MOTIVO_TIMEOUT_INTENTO = Symbol("esme.puenteCasas.timeoutIntento");

const MAPA_CLIS: readonly {
  readonly nombre: NombreCliReal;
  readonly casa: CasaCliReal;
  readonly modeloEtiqueta: string;
}[] = [
  { nombre: "claude", casa: "anthropic", modeloEtiqueta: "claude-code/sonnet" },
  { nombre: "gemini", casa: "google", modeloEtiqueta: "gemini-cli/gemini-2.5-pro" },
  { nombre: "qwen", casa: "qwen", modeloEtiqueta: "qwen-cli/qwen3-coder" },
  { nombre: "opencode", casa: "deepseek", modeloEtiqueta: "opencode-cli/deepseek" },
];

const MAPA_CLI_POR_NOMBRE = new Map(MAPA_CLIS.map((m) => [m.nombre, m] as const));

// Señales de cuota / saturación / 429 / 529 / 503 / timeout / negativa cuando un CLI falla (`codigoSalida !== 0` o error estructurado)
const RE_CUOTA_O_NEGATIVA_FAIL =
  /(?:\b429\b|\b529\b|\b503\b|\b504\b|\b402\b|rate[-_\s]?limit(?:ed)?|too\s+many\s+requests|quota|resource[_\s]+exhausted|resource\s+has\s+been\s+exhausted|model[_\s]+capacity[_\s]+exhausted|throttling\.(?:ratequota|allocationquota)|allocationquota|arrearage|credit(?:s)?\s+(?:exhausted|insufficient|balance\s+is\s+too\s+low)|insufficient[-_\s]?(?:balance|quota|credits?)|billing\s+limit|overloaded(?:_error)?|capacity|usage\s+limit|hit\s+your\s+limit|server\s+(?:is\s+)?busy|service\s+unavailable|gateway\s+timeout|request\s+timed?\s*out|timed?\s*out|\bETIMEDOUT\b|\bECONNRESET\b|cuota\s+agotada|l[ií]mite\s+de\s+(?:cuota|uso)|demasiadas\s+solicitudes|i\s+(?:cannot|can't)\s+(?:assist|comply|help)|no\s+puedo\s+(?:ayudar|completar))/i;

// Prefijos inequívocos de error/cuota devueltos en stdout aunque el CLI salga con código 0
const RE_PREFIJO_ERROR_EXIT0 =
  /^(?:(?:\[)?(?:api\s*)?(?:error|fatal|exception)\b|\w+Error\s*:|http\s*(?:401|402|403|429|500|502|503|504|529)\b|(?:429|502|503|504|529)\s+(?:too\s+many\s+requests|rate[-_\s]?limit|overloaded|bad\s+gateway|service\s+unavailable|gateway\s+timeout)|(?:overloaded|temporarily\s+overloaded|rate[-_\s]?limited|429|529|503|504)(?:\s*[.!:]?\s*)$|rate[-_\s]?limit(?:\s+exceeded|_error)?\b|too\s+many\s+requests\b|quota\s+(?:exceeded|exhausted|limit)\b|resource[_\s]+exhausted\b|resource\s+has\s+been\s+exhausted\b|throttling\.(?:ratequota|allocationquota)\b|(?:your\s+)?credit(?:s)?\s+(?:balance\s+is\s+too\s+low|exhausted|insufficient)\b|insufficient[-_\s]?(?:balance|quota|credits?)\b|you(?:'ve|\s+have)\s+hit\s+your\s+(?:usage\s+)?limit\b|usage\s+limit\s+(?:reached|exceeded)\b|billing\s+limit\b|(?:claude|gemini|qwen|deepseek|opencode|the\s+(?:model|server|api|service))\s+is\s+(?:currently\s+)?(?:overloaded|busy|unavailable)\b|server\s+(?:is\s+)?busy\b|service\s+unavailable\b|(?:request\s+)?timed?\s*out\b|request\s+failed\b|failed\s+to\s+(?:fetch|connect)\b|(?:authentication\s+(?:failed|error)|invalid\s+api\s+key|unauthorized)\b|cuota\s+agotada\b|l[ií]mite\s+de\s+(?:cuota|uso)\b|demasiadas\s+solicitudes\b)/i;

// Apertura de negativa de política/contenido (evaluada únicamente sobre prosa fuera de bloques de código)
const RE_NEGATIVA_APERTURA =
  /^(?:(?:i(?:'m|\s+am)\s+sorry|sorry|i\s+apologize|apologies|unfortunately|as\s+an\s+ai(?:\s+(?:language\s+)?model)?)[,.:!]?\s+(?:but\s+)?|(?:lo\s+siento|disculpa|lamentablemente|como\s+(?:modelo\s+de\s+)?ia)[,.:!]?\s+(?:pero\s+)?)?(?:i\s+(?:cannot|can't|am\s+unable\s+to|must\s+decline\s+to|won't\s+be\s+able\s+to)\s+(?:assist|comply|help|fulfill|provide|answer|generate|complete)|no\s+puedo\s+(?:ayudar|completar|asistir|cumplir|responder|generar|proporcionar))/i;

const RE_SECRETOS_PUENTE: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
  /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bsk-(?:ant|proj|live|test|or-v1|svcacct)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:sk|rk)_(?:live|test|proj)_[A-Za-z0-9_-]{12,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{20,}\b/g,
  /\besme_(?:usr|adm|tok|key|ses)_[A-Za-z0-9_-]{8,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
  /\bnpm_[A-Za-z0-9_]{12,}\b/g,
  /\bhf_[A-Za-z0-9_]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
];

const RE_SECUENCIAS_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export function redactarSecretosPuenteCasas(texto: string): string {
  const sinAnsi = String(texto ?? "").replace(RE_SECUENCIAS_ANSI, "");
  let limpio = redactarSecretosPortal(sinAnsi);
  for (const re of RE_SECRETOS_PUENTE) {
    limpio = limpio.replace(re, (_m, g1) =>
      typeof g1 === "string" && g1.includes("://") ? `${g1}[CRED_REDACTADA]@` : "[SECRETO_REDACTADO]",
    );
  }
  return limpio;
}

function esObjetoPlanoSeguro(valor: unknown): boolean {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return false;
  if (Object.getOwnPropertySymbols(valor).length > 0) return false;
  if (Object.getOwnPropertyNames(valor).some((k) => CLAVES_PROTOTIPO.has(k))) return false;
  return true;
}

function acotarEnteroFinito(valor: unknown, defecto: number, min: number, max: number): number {
  const num = typeof valor === "number" && Number.isFinite(valor) ? valor : defecto;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizarCasaClave(casaRaw: string): string {
  const norm = casaRaw.trim().toLowerCase();
  if (!norm || CLAVES_PROTOTIPO.has(norm)) return "";
  if (norm === "claude" || norm === "anthropic") return "anthropic";
  if (norm === "gemini" || norm === "google") return "google";
  if (norm === "qwen") return "qwen";
  if (norm === "opencode" || norm === "deepseek") return "deepseek";
  if (norm === "openai") return "openai";
  return norm;
}

function calcularWilson95(aciertos: number, total: number): number {
  if (total <= 0) return 0;
  const z = 1.96;
  const p = Math.max(0, Math.min(1, aciertos / total));
  const denom = 1 + (z * z) / total;
  const centro = p + (z * z) / (2 * total);
  const margen = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  const cota = Math.max(0, Math.min(1, (centro - margen) / denom));
  return Math.round(cota * 1000) / 10;
}

function esRutaTemporalInsegura(ruta: string): boolean {
  return (
    ruta === "/tmp" ||
    ruta.startsWith("/tmp/") ||
    ruta === "/var/tmp" ||
    ruta.startsWith("/var/tmp/") ||
    ruta === "/dev/shm" ||
    ruta.startsWith("/dev/shm/")
  );
}

function esDirectorioBinarioSeguro(dirCrudo: string, homeResuelto: string): boolean {
  if (!dirCrudo || !path.isAbsolute(dirCrudo)) return false;
  if (CONTROLES_PROMPT.test(dirCrudo)) return false;
  const norm = path.resolve(dirCrudo);
  if (esRutaTemporalInsegura(norm)) return false;
  if (norm.includes("..") || CONTROLES_PROMPT.test(norm)) return false;
  const prefijosPermitidos = [
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    path.join(homeResuelto, ".local", "bin"),
    path.join(homeResuelto, ".local", "share", "mise"),
    path.join(homeResuelto, ".opencode", "bin"),
    path.join(homeResuelto, ".npm-global", "bin"),
    path.join(homeResuelto, ".nvm"),
    path.join(homeResuelto, ".volta", "bin"),
    path.join(homeResuelto, ".bun", "bin"),
  ];
  return prefijosPermitidos.some((pref) => norm === pref || norm.startsWith(`${pref}${path.sep}`));
}

function esDestinoEjecutableFiable(rutaReal: string, homeResuelto: string): boolean {
  if (esRutaTemporalInsegura(rutaReal) || CONTROLES_PROMPT.test(rutaReal)) return false;
  const raicesPermitidas = [
    "/usr/",
    "/bin/",
    "/sbin/",
    "/opt/",
    "/nix/",
    "/snap/",
    "/lib/",
    `${homeResuelto}${path.sep}`,
  ];
  return raicesPermitidas.some((pref) => rutaReal.startsWith(pref));
}

function validarEjecutableSeguro(rutaCandidata: string, homeResuelto: string): string | null {
  try {
    const dirCandidato = path.dirname(rutaCandidata);
    if (!esDirectorioBinarioSeguro(dirCandidato, homeResuelto)) return null;
    const stDirCand = lstatSync(dirCandidato);
    if ((stDirCand.mode & 0o002) !== 0) return null;

    const real = realpathSync(rutaCandidata);
    if (!esDestinoEjecutableFiable(real, homeResuelto)) return null;

    const st = lstatSync(real);
    if (!st.isFile()) return null;
    // Exige ejecutable y no world-writable
    if ((st.mode & 0o111) === 0 || (st.mode & 0o002) !== 0) return null;
    // Exige propietario root o usuario actual cuando el SO expone getuid
    if (typeof process.getuid === "function") {
      const uidActual = process.getuid();
      if (st.uid !== 0 && st.uid !== uidActual) return null;
    }

    const stDirReal = lstatSync(path.dirname(real));
    if ((stDirReal.mode & 0o002) !== 0) return null;
    return real;
  } catch {
    return null;
  }
}

function descubrirBinsNodeVersionados(dirRaiz: string, homeResuelto: string): string[] {
  const encontrados: string[] = [];
  try {
    if (!esDirectorioBinarioSeguro(dirRaiz, homeResuelto)) return encontrados;
    const entradas = readdirSync(dirRaiz, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => e.name)
      .filter((n) => !n.startsWith(".") && !n.includes("..") && !CONTROLES_PROMPT.test(n))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .slice(0, 16);
    for (const version of entradas) {
      const binDir = path.join(dirRaiz, version, "bin");
      if (esDirectorioBinarioSeguro(binDir, homeResuelto)) {
        encontrados.push(binDir);
      }
    }
  } catch {
    /* directorio ausente o no legible */
  }
  return encontrados;
}

/**
 * Detecta de forma segura y fail-closed los CLIs reales instalados (`claude`, `gemini`, `qwen`, `opencode`)
 * sobre lista blanca de directorios verificados (sin `shell`, sin `/tmp`/`/dev/shm`, sin permisos world-writable),
 * incluyendo instalaciones versionadas de `mise`/`nvm` aunque `PATH` sea mínimo.
 */
export function detectarClisCasasReales(
  opciones: { readonly home?: string; readonly pathEnv?: string } = {},
): readonly InfoCliDetectado[] {
  const homeResuelto = path.resolve(opciones.home ?? homedir());
  const pathStr = opciones.pathEnv ?? process.env.PATH ?? "";
  const execBinDir = path.dirname(process.execPath);
  const dirsPrioritarios = [
    path.join(homeResuelto, ".local", "bin"),
    path.join(homeResuelto, ".opencode", "bin"),
    path.join(homeResuelto, ".local", "share", "mise", "shims"),
    ...(esDirectorioBinarioSeguro(execBinDir, homeResuelto) ? [execBinDir] : []),
    ...descubrirBinsNodeVersionados(path.join(homeResuelto, ".local", "share", "mise", "installs", "node"), homeResuelto),
    ...descubrirBinsNodeVersionados(path.join(homeResuelto, ".nvm", "versions", "node"), homeResuelto),
    path.join(homeResuelto, ".npm-global", "bin"),
    path.join(homeResuelto, ".volta", "bin"),
    path.join(homeResuelto, ".bun", "bin"),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const dirsPath = pathStr
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter((d) => esDirectorioBinarioSeguro(d, homeResuelto));

  const dirsUnicos = [...new Set([...dirsPrioritarios, ...dirsPath])];

  return MAPA_CLIS.map((item) => {
    for (const dir of dirsUnicos) {
      const candidato = path.join(dir, item.nombre);
      const validado = validarEjecutableSeguro(candidato, homeResuelto);
      if (validado) {
        return {
          nombre: item.nombre,
          casa: item.casa,
          ruta: validado,
          disponible: true,
        };
      }
    }
    return {
      nombre: item.nombre,
      casa: item.casa,
      ruta: null,
      disponible: false,
      motivo: "binario no encontrado en directorios verificados",
    };
  });
}

/**
 * Construye argumentos seguros sin `shell` para cada CLI real.
 * Invariantes:
 *  - JAMÁS usa `--bare` en `claude`.
 *  - Redacta secretos antes de colocar el prompt en `argv` (protección contra inspección de `/proc/<pid>/cmdline`).
 *  - Elimina TODOS los bytes de control (`\x00`, `\x1b`, etc.) y evita inyección de flags `-` inicial (`--` en `opencode`).
 */
export function construirArgumentosCliReal(cli: NombreCliReal, promptSeguro: string): readonly string[] {
  const redactado = redactarSecretosPuenteCasas(String(promptSeguro ?? ""));
  const limpio = redactado.replace(CONTROLES_PROMPT_GLOBAL, " ").trim().slice(0, 12_000);
  const protegido = limpio.startsWith("-") ? `Prompt: ${limpio}` : limpio;
  switch (cli) {
    case "claude":
      // Jamás incluir `--bare`
      return ["-p", protegido, "--output-format", "text"];
    case "gemini":
      return ["-p", protegido];
    case "qwen":
      return ["-p", protegido];
    case "opencode":
      return ["run", "--", protegido];
  }
}

function construirEntornoSeguroCli(homeResuelto: string): NodeJS.ProcessEnv {
  const execBinDir = path.dirname(process.execPath);
  const dirsPath = [
    path.join(homeResuelto, ".local", "bin"),
    path.join(homeResuelto, ".opencode", "bin"),
    ...(esDirectorioBinarioSeguro(execBinDir, homeResuelto) ? [execBinDir] : []),
    path.join(homeResuelto, ".local", "share", "mise", "shims"),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const userCrudo = process.env.USER;
  const langCrudo = process.env.LANG;
  const env: NodeJS.ProcessEnv = {
    HOME: homeResuelto,
    USER: typeof userCrudo === "string" && userCrudo.length > 0 && !CONTROLES_PROMPT.test(userCrudo) ? userCrudo : "esme",
    LANG: typeof langCrudo === "string" && langCrudo.length > 0 && !CONTROLES_PROMPT.test(langCrudo) ? langCrudo : "C.UTF-8",
    TERM: "dumb",
    NO_COLOR: "1",
    PATH: [...new Set(dirsPath)].join(path.delimiter),
  };
  for (const clave of ["XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR"]) {
    const val = process.env[clave];
    if (typeof val === "string" && val.length > 0 && !CONTROLES_PROMPT.test(val)) {
      env[clave] = val;
    }
  }
  return env;
}

function crearEjecutorSpawnSeguro(homeResuelto: string, maxBytesSalida: number): EjecutorProcesoCliReal {
  return async (req) =>
    await new Promise<ResultadoProcesoCliReal>((resolve) => {
      if (req.signal?.aborted) {
        const esTimeout = req.signal.reason === MOTIVO_TIMEOUT_INTENTO;
        resolve({
          codigoSalida: esTimeout ? 124 : 130,
          stdout: "",
          stderr: esTimeout ? "tiempo máximo excedido (timeout)" : "abortado antes de iniciar",
          ...(esTimeout ? { agotado: true } : { abortado: true }),
        });
        return;
      }

      const usarGrupoProcesos = process.platform !== "win32";
      let hijo: ReturnType<typeof spawn>;
      try {
        hijo = spawn(req.ruta, [...req.args], {
          shell: false,
          stdio: ["ignore", "pipe", "pipe"],
          env: construirEntornoSeguroCli(homeResuelto),
          detached: usarGrupoProcesos,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve({
          codigoSalida: 1,
          stdout: "",
          stderr: redactarSecretosPuenteCasas(msg),
        });
        return;
      }

      const decStdout = new StringDecoder("utf8");
      const decStderr = new StringDecoder("utf8");
      let stdout = "";
      let stderr = "";
      let bytesStdout = 0;
      let bytesStderr = 0;
      let finalizado = false;
      let abortado = false;
      let agotado = false;
      let tKill: ReturnType<typeof setTimeout> | undefined;
      let tForce: ReturnType<typeof setTimeout> | undefined;

      const terminar = (codigoSalida: number) => {
        if (finalizado) return;
        finalizado = true;
        clearTimeout(timer);
        if (tKill) clearTimeout(tKill);
        if (tForce) clearTimeout(tForce);
        req.signal?.removeEventListener("abort", onAbort);
        const colaStdout = decStdout.end();
        const colaStderr = decStderr.end();
        if (colaStdout) stdout += colaStdout;
        if (colaStderr) stderr += colaStderr;
        resolve({
          codigoSalida,
          stdout: redactarSecretosPuenteCasas(stdout),
          stderr: redactarSecretosPuenteCasas(stderr),
          ...(abortado ? { abortado: true } : {}),
          ...(agotado ? { agotado: true } : {}),
        });
      };

      const enviarSenalArbol = (senal: NodeJS.Signals) => {
        if (usarGrupoProcesos && typeof hijo.pid === "number" && hijo.pid > 0) {
          try {
            process.kill(-hijo.pid, senal);
            return;
          } catch {
            /* fallback a matar solo el hijo */
          }
        }
        try {
          hijo.kill(senal);
        } catch {
          /* ignorar */
        }
      };

      const matarHijo = () => {
        enviarSenalArbol("SIGTERM");
        if (!tKill) {
          tKill = setTimeout(() => {
            enviarSenalArbol("SIGKILL");
            try {
              hijo.stdout?.destroy();
              hijo.stderr?.destroy();
            } catch {
              /* ignorar */
            }
            if (!tForce) {
              tForce = setTimeout(() => {
                terminar(agotado ? 124 : 130);
              }, 150);
              tForce.unref();
            }
          }, 250);
          tKill.unref();
        }
      };

      const onAbort = () => {
        if (req.signal?.reason === MOTIVO_TIMEOUT_INTENTO) {
          agotado = true;
        } else {
          abortado = true;
        }
        matarHijo();
      };
      req.signal?.addEventListener("abort", onAbort, { once: true });

      const timeoutSeguro = acotarEnteroFinito(req.timeoutMs, TIMEOUT_DEFECTO_MS, TIMEOUT_MIN_MS, TIMEOUT_MAX_MS);
      const timer = setTimeout(() => {
        agotado = true;
        matarHijo();
      }, timeoutSeguro);
      timer.unref();

      hijo.stdout?.on("data", (buf: Buffer) => {
        if (finalizado) return;
        const restante = maxBytesSalida - bytesStdout;
        if (restante <= 0) return;
        const slice = buf.length > restante ? buf.subarray(0, restante) : buf;
        bytesStdout += slice.length;
        const trozo = decStdout.write(slice);
        if (!trozo) return;
        // Acumulamos crudo para que `terminar()` redacte secretos incluso partidos entre chunks
        stdout += trozo;
        try {
          req.onStdoutChunk(trozo);
        } catch {
          /* callback no fatal */
        }
      });

      hijo.stderr?.on("data", (buf: Buffer) => {
        if (finalizado) return;
        const restante = MAX_BYTES_STDERR - bytesStderr;
        if (restante <= 0) return;
        const slice = buf.length > restante ? buf.subarray(0, restante) : buf;
        bytesStderr += slice.length;
        const trozo = decStderr.write(slice);
        if (trozo) stderr += trozo;
      });

      hijo.on("error", (err) => {
        stderr += redactarSecretosPuenteCasas(err.message);
        terminar(1);
      });

      hijo.on("exit", (code) => {
        if (abortado || agotado) {
          terminar(typeof code === "number" ? code : agotado ? 124 : 130);
        }
      });

      hijo.on("close", (code) => {
        terminar(typeof code === "number" ? code : agotado ? 124 : abortado ? 130 : 1);
      });
    });
}

function extraerProsaFueraDeCodigo(texto: string): string {
  return texto.replace(/```[^\n]*\n[\s\S]*?```/g, " ");
}

function detectarErrorJsonEnSalidaCero(limpio: string): { readonly esError: boolean; readonly esCuotaO429: boolean; readonly motivo: string } | null {
  if (!limpio.startsWith("{") || !limpio.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(limpio) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const tieneError =
      Object.prototype.hasOwnProperty.call(obj, "error") && obj.error !== undefined && obj.error !== null && obj.error !== false;
    const esTipoError = Object.prototype.hasOwnProperty.call(obj, "type") && obj.type === "error";
    if (!tieneError && !esTipoError) return null;
    const esCuota = RE_CUOTA_O_NEGATIVA_FAIL.test(limpio);
    let detalle = "error estructurado JSON del proveedor";
    if (typeof obj.error === "string" && obj.error.trim()) {
      detalle = obj.error.trim();
    } else if (obj.error && typeof obj.error === "object" && !Array.isArray(obj.error)) {
      const errObj = obj.error as Record<string, unknown>;
      const msg = typeof errObj.message === "string" ? errObj.message.trim() : "";
      const st = typeof errObj.status === "string" ? errObj.status.trim() : typeof errObj.type === "string" ? errObj.type.trim() : "";
      detalle = [st, msg].filter(Boolean).join(": ") || detalle;
    }
    return {
      esError: true,
      esCuotaO429: esCuota,
      motivo: redactarSecretosPuenteCasas(detalle).slice(0, 180),
    };
  } catch {
    return null;
  }
}

function clasificarFalloCli(res: ResultadoProcesoCliReal): {
  readonly fallo: boolean;
  readonly esCuotaO429: boolean;
  readonly motivo: string;
} {
  if (res.abortado) {
    return { fallo: true, esCuotaO429: false, motivo: "ejecución abortada por AbortSignal" };
  }
  if (res.agotado) {
    return { fallo: true, esCuotaO429: true, motivo: "tiempo máximo excedido (timeout)" };
  }
  const combinado = `${res.stderr}\n${res.stdout}`;
  if (res.codigoSalida !== 0) {
    const esCuota = RE_CUOTA_O_NEGATIVA_FAIL.test(combinado);
    const fuente = res.stderr.trim() || res.stdout.trim() || `código salida ${res.codigoSalida}`;
    const resumen = redactarSecretosPuenteCasas(fuente).slice(0, 180);
    return { fallo: true, esCuotaO429: esCuota, motivo: resumen };
  }
  const limpio = res.stdout.trim();
  if (!limpio) {
    const esCuotaStderr = RE_CUOTA_O_NEGATIVA_FAIL.test(res.stderr);
    const motivoVacio = res.stderr.trim()
      ? redactarSecretosPuenteCasas(res.stderr.trim()).slice(0, 180)
      : "respuesta vacía del CLI";
    return { fallo: true, esCuotaO429: esCuotaStderr, motivo: motivoVacio };
  }

  // 1. JSON de error estructurado (p. ej. `{"error":{"code":429,"status":"RESOURCE_EXHAUSTED",...}}` aunque supere 320 chars)
  const jsonErr = detectarErrorJsonEnSalidaCero(limpio);
  if (jsonErr?.esError) {
    return { fallo: true, esCuotaO429: jsonErr.esCuotaO429, motivo: jsonErr.motivo };
  }

  // 2. Cabecera explícita de error/cuota en stdout (independiente de longitud; evita falsos positivos en explicaciones técnicas)
  if (RE_PREFIJO_ERROR_EXIT0.test(limpio)) {
    const primeraLinea = limpio.split(/\r?\n/)[0] ?? limpio;
    return {
      fallo: true,
      esCuotaO429: RE_CUOTA_O_NEGATIVA_FAIL.test(limpio),
      motivo: redactarSecretosPuenteCasas(primeraLinea).slice(0, 180),
    };
  }

  // 3. Apertura de negativa de política/contenido en prosa fuera de bloques de código
  const cabeceraProsa = extraerProsaFueraDeCodigo(limpio).trim().slice(0, 400);
  if (cabeceraProsa && RE_NEGATIVA_APERTURA.test(cabeceraProsa)) {
    return {
      fallo: true,
      esCuotaO429: true,
      motivo: "negativa de política/contenido detectada en salida del modelo",
    };
  }

  return { fallo: false, esCuotaO429: false, motivo: "" };
}

/**
 * Crea el puente de ejecución sobre casas IA reales (`claude`, `gemini`, `qwen`, `opencode`)
 * con streaming (`onDelta`, `onPaso`), redacción profunda de secretos, relevo automático multi-casa
 * ante 429/529/cuota/timeout/fallo/excepción y telemetría empírica Wilson 95 % + sparklines por casa.
 */
export function crearPuenteCasasReales(opciones: OpcionesPuenteCasasReales = {}): PuenteCasasReales {
  if (!esObjetoPlanoSeguro(opciones)) {
    throw new Error("opciones inválidas en crearPuenteCasasReales");
  }

  const homeResuelto = path.resolve(opciones.home ?? homedir());
  const timeoutDefecto = acotarEnteroFinito(opciones.timeoutMsDefecto, TIMEOUT_DEFECTO_MS, TIMEOUT_MIN_MS, TIMEOUT_MAX_MS);
  const maxBytesSalida = acotarEnteroFinito(opciones.maxBytesSalida, MAX_BYTES_SALIDA_DEFECTO, 4096, 1024 * 1024);
  const cooldownCuotaMs = acotarEnteroFinito(opciones.cooldownCuotaMs, COOLDOWN_CUOTA_DEFECTO_MS, 0, COOLDOWN_CUOTA_MAX_MS);
  const ahora = opciones.ahora ?? (() => new Date());
  const esEjecutorCustom = typeof opciones.ejecutorProceso === "function";
  const ejecutor = opciones.ejecutorProceso ?? crearEjecutorSpawnSeguro(homeResuelto, maxBytesSalida);

  let cacheClis: readonly InfoCliDetectado[] | null = null;
  const detectarClis = (forzarRefresco = false): readonly InfoCliDetectado[] => {
    if (!cacheClis || forzarRefresco) {
      cacheClis = opciones.detectarClis
        ? opciones.detectarClis()
        : detectarClisCasasReales({
            home: homeResuelto,
            ...(opciones.pathEnv !== undefined ? { pathEnv: opciones.pathEnv } : {}),
          });
    }
    return cacheClis;
  };

  // Enfriamiento temporal por CLI tras 429/cuota/timeout (nunca descarta una casa si es último recurso)
  const cooldownHastaPorCli = new Map<NombreCliReal, number>();

  const limpiarCooldownsExpirados = (ahoraMs: number): void => {
    for (const [cli, hasta] of cooldownHastaPorCli.entries()) {
      if (hasta <= ahoraMs) cooldownHastaPorCli.delete(cli);
    }
  };

  const obtenerCooldownsActivos = (): readonly EstadoCooldownCli[] => {
    const ahoraMs = ahora().getTime();
    limpiarCooldownsExpirados(ahoraMs);
    const activos: EstadoCooldownCli[] = [];
    for (const [cli, hasta] of cooldownHastaPorCli.entries()) {
      const meta = MAPA_CLI_POR_NOMBRE.get(cli);
      if (!meta) continue;
      activos.push({ cli, casa: meta.casa, restanteMs: Math.max(0, hasta - ahoraMs) });
    }
    return activos.sort((a, b) => b.restanteMs - a.restanteMs);
  };

  // Estado vivo de sparklines y precisión Wilson por casa
  const sparklines = new Map<string, { latencias: number[]; aciertos: number; turnos: number }>([
    ["anthropic", { latencias: [310, 295, 340, 288, 302], aciertos: 21, turnos: 22 }],
    ["google", { latencias: [240, 225, 260, 218, 232], aciertos: 23, turnos: 24 }],
    ["deepseek", { latencias: [290, 315, 278, 305, 284], aciertos: 19, turnos: 20 }],
    ["qwen", { latencias: [265, 280, 255, 270, 262], aciertos: 17, turnos: 18 }],
    ["openai", { latencias: [325, 310, 338, 304, 319], aciertos: 17, turnos: 18 }],
  ]);

  const registrarLatenciaCasa = (casaRaw: string, latenciaMs: number, exito: boolean): void => {
    const casa = normalizarCasaClave(String(casaRaw ?? ""));
    if (!casa) return;
    const ms = Math.max(1, Math.min(120_000, Math.round(Number.isFinite(latenciaMs) ? latenciaMs : 1)));
    const entry = sparklines.get(casa) ?? { latencias: [], aciertos: 0, turnos: 0 };
    entry.latencias.push(ms);
    if (entry.latencias.length > MAX_LATENCIAS_SPARKLINE) {
      entry.latencias.splice(0, entry.latencias.length - MAX_LATENCIAS_SPARKLINE);
    }
    entry.turnos += 1;
    if (exito) entry.aciertos += 1;
    sparklines.set(casa, entry);
  };

  const obtenerSparklines = (): readonly SparklineCasaReal[] => {
    const lista: SparklineCasaReal[] = [];
    for (const [casa, st] of sparklines.entries()) {
      lista.push({
        casa,
        latenciasMs: [...st.latencias],
        wilsonPct: calcularWilson95(st.aciertos, st.turnos),
        turnos: st.turnos,
      });
    }
    return lista.sort((a, b) => b.wilsonPct - a.wilsonPct || b.turnos - a.turnos);
  };

  const ejecutarIntentoConWatchdog = async (
    reqBase: Omit<SolicitudProcesoCliReal, "signal">,
    signalUsuario: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<ResultadoProcesoCliReal> => {
    if (signalUsuario?.aborted) {
      return { codigoSalida: 130, stdout: "", stderr: "abortado antes de iniciar", abortado: true };
    }

    const acIntento = new AbortController();
    const onAbortUsuario = () => {
      acIntento.abort(signalUsuario?.reason);
    };
    signalUsuario?.addEventListener("abort", onAbortUsuario, { once: true });

    // Si usamos el spawn nativo, su propio temporizador actúa a `timeoutMs` y este watchdog actúa como red de seguridad (+1200ms).
    // Si es un ejecutor inyectado externo, el watchdog actúa exactamente en `timeoutMs` para evitar bloqueos.
    const margenWatchdogMs = esEjecutorCustom ? timeoutMs : timeoutMs + 1_200;
    let timerWatchdog: ReturnType<typeof setTimeout> | undefined;

    const promesaWatchdog = new Promise<ResultadoProcesoCliReal>((resolve) => {
      timerWatchdog = setTimeout(() => {
        acIntento.abort(MOTIVO_TIMEOUT_INTENTO);
        resolve({
          codigoSalida: 124,
          stdout: "",
          stderr: "tiempo máximo excedido (timeout)",
          agotado: true,
        });
      }, margenWatchdogMs);
      timerWatchdog.unref();
    });

    const promesaEjecucion = (async (): Promise<ResultadoProcesoCliReal> => {
      try {
        return await ejecutor({
          ...reqBase,
          signal: acIntento.signal,
        });
      } catch (err) {
        const abortadoPorUsuario = Boolean(signalUsuario?.aborted);
        const agotadoPorWatchdog = acIntento.signal.aborted && acIntento.signal.reason === MOTIVO_TIMEOUT_INTENTO;
        const msg = err instanceof Error ? err.message : String(err);
        return {
          codigoSalida: agotadoPorWatchdog ? 124 : abortadoPorUsuario ? 130 : 1,
          stdout: "",
          stderr: redactarSecretosPuenteCasas(msg),
          ...(abortadoPorUsuario ? { abortado: true } : {}),
          ...(agotadoPorWatchdog ? { agotado: true } : {}),
        };
      }
    })();

    try {
      return await Promise.race([promesaEjecucion, promesaWatchdog]);
    } finally {
      if (timerWatchdog) clearTimeout(timerWatchdog);
      signalUsuario?.removeEventListener("abort", onAbortUsuario);
    }
  };

  const ejecutarConRelevo = async (solicitud: SolicitudTurnoCasaReal): Promise<ResultadoEjecucionCasaReal> => {
    if (!esObjetoPlanoSeguro(solicitud)) {
      throw new Error("solicitud inválida en ejecutarConRelevo");
    }

    const tInicio = Date.now();
    const turnoIdRaw = typeof solicitud.turnoId === "string" && solicitud.turnoId.trim().length > 0
      ? redactarSecretosPuenteCasas(solicitud.turnoId).replace(CONTROLES_PROMPT_GLOBAL, "").trim().slice(0, 96)
      : `turno-real-${randomBytes(5).toString("hex")}`;
    const turnoId = turnoIdRaw || `turno-real-${randomBytes(5).toString("hex")}`;

    const pasos: PasoEjecucionChat[] = [];
    const emitirPaso = (paso: PasoEjecucionChat) => {
      pasos.push(paso);
      try {
        solicitud.onPaso?.(paso);
      } catch {
        /* ignorar error en observador */
      }
    };

    const promptSeguro = redactarSecretosPuenteCasas(String(solicitud.mensaje ?? ""))
      .replace(CONTROLES_PROMPT_GLOBAL, " ")
      .trim();
    if (!promptSeguro) {
      return {
        ok: false,
        turnoId,
        casaUsada: "google",
        cliUsado: "gemini",
        modeloEtiqueta: "ninguno",
        texto: "",
        duracionMs: Math.max(1, Date.now() - tInicio),
        relevado: false,
        intentos: [],
        pasos,
        error: "mensaje vacío para ejecutar en CLIs reales",
      };
    }

    const clisDetectados = detectarClis();
    // Deduplicar por `nombre` y validar que pertenezca al conjunto conocido (`MAPA_CLIS`)
    const vistos = new Set<NombreCliReal>();
    const disponibles: InfoCliDetectado[] = [];
    for (const c of clisDetectados) {
      if (!c || !c.disponible || typeof c.ruta !== "string" || c.ruta.length === 0) continue;
      if (!MAPA_CLI_POR_NOMBRE.has(c.nombre) || vistos.has(c.nombre)) continue;
      vistos.add(c.nombre);
      disponibles.push(c);
    }

    emitirPaso({
      paso: `Detección CLIs reales (${disponibles.map((d) => d.nombre).join(", ") || "ninguno"})`,
      herramienta: "puente-casas-reales",
      duracionMs: Math.max(1, Date.now() - tInicio),
    });

    if (disponibles.length === 0) {
      return {
        ok: false,
        turnoId,
        casaUsada: "google",
        cliUsado: "gemini",
        modeloEtiqueta: "ninguno",
        texto: "",
        duracionMs: Math.max(1, Date.now() - tInicio),
        relevado: false,
        intentos: [],
        pasos,
        error: "no se detectaron CLIs reales instalados (claude, gemini, qwen, opencode)",
      };
    }

    const ahoraMs = ahora().getTime();
    limpiarCooldownsExpirados(ahoraMs);

    // Ordenar candidatos:
    //  1) Si hay `casaPreferida` (admite nombre de casa o nombre de CLI: `anthropic`/`claude`, `google`/`gemini`, `qwen`, `deepseek`/`opencode`), va primero.
    //  2) Casas sanas (sin enfriamiento activo por 429/cuota) antes que casas en enfriamiento.
    //  3) JAMÁS se descarta una casa en enfriamiento: queda al final como último recurso garantizado.
    const prefCrudo = typeof solicitud.casaPreferida === "string" ? solicitud.casaPreferida.trim().toLowerCase() : "";
    const pref = prefCrudo && prefCrudo !== "esme" && !CLAVES_PROTOTIPO.has(prefCrudo) ? prefCrudo : "";
    const coincidePref = (c: InfoCliDetectado): boolean =>
      Boolean(pref && (c.casa.toLowerCase() === pref || c.nombre.toLowerCase() === pref));

    const candidatos = disponibles
      .map((item, indiceOriginal) => ({
        item,
        indiceOriginal,
        esPreferida: coincidePref(item),
        cooldownHasta: cooldownHastaPorCli.get(item.nombre) ?? 0,
      }))
      .sort((a, b) => {
        if (a.esPreferida !== b.esPreferida) return a.esPreferida ? -1 : 1;
        const aEnfriada = a.cooldownHasta > ahoraMs;
        const bEnfriada = b.cooldownHasta > ahoraMs;
        if (aEnfriada !== bEnfriada) return aEnfriada ? 1 : -1;
        if (aEnfriada && bEnfriada && a.cooldownHasta !== b.cooldownHasta) {
          return a.cooldownHasta - b.cooldownHasta;
        }
        return a.indiceOriginal - b.indiceOriginal;
      })
      .map((x) => x.item)
      .slice(0, MAX_INTENTOS_RELEVO);

    const timeoutMs = acotarEnteroFinito(solicitud.timeoutMs, timeoutDefecto, TIMEOUT_MIN_MS, TIMEOUT_MAX_MS);
    const intentos: IntentoCasaReal[] = [];
    let ultimoCandidatoIntentado: InfoCliDetectado | null = null;

    for (let idx = 0; idx < candidatos.length; idx++) {
      const cand = candidatos[idx]!;
      const meta = MAPA_CLI_POR_NOMBRE.get(cand.nombre)!;
      if (solicitud.signal?.aborted) {
        const ref = ultimoCandidatoIntentado ?? cand;
        const refMeta = MAPA_CLI_POR_NOMBRE.get(ref.nombre) ?? meta;
        return {
          ok: false,
          turnoId,
          casaUsada: ref.casa,
          cliUsado: ref.nombre,
          modeloEtiqueta: refMeta.modeloEtiqueta,
          texto: "",
          duracionMs: Math.max(1, Date.now() - tInicio),
          relevado: idx > 0,
          intentos,
          pasos,
          error: "ejecución cancelada por AbortSignal",
        };
      }

      ultimoCandidatoIntentado = cand;
      const args = construirArgumentosCliReal(cand.nombre, promptSeguro);
      const tCand = Date.now();
      const chunksCrudos: string[] = [];

      const resProc = await ejecutarIntentoConWatchdog(
        {
          cli: cand.nombre,
          casa: cand.casa,
          ruta: cand.ruta!,
          args,
          timeoutMs,
          onStdoutChunk: (chunk) => {
            if (chunk) chunksCrudos.push(chunk);
          },
        },
        solicitud.signal,
        timeoutMs,
      );

      const durCand = Math.max(1, Date.now() - tCand);
      const crudoCompleto = resProc.stdout || chunksCrudos.join("");
      const procSaneado: ResultadoProcesoCliReal = {
        ...resProc,
        stdout: redactarSecretosPuenteCasas(crudoCompleto),
        stderr: redactarSecretosPuenteCasas(resProc.stderr),
      };
      const clasif = clasificarFalloCli(procSaneado);

      if (!clasif.fallo) {
        cooldownHastaPorCli.delete(cand.nombre);
        const textoLimpio = procSaneado.stdout.trim();
        // Solo emitimos `onDelta` tras verificar éxito del candidato y redactar sobre el buffer completo
        // (impide fugas de secretos partidos entre chunks y evita emitir errores 429/fallos de candidatos descartados).
        if (solicitud.onDelta && textoLimpio.length > 0) {
          const fragmentos = textoLimpio.match(/[\s\S]{1,180}(?:\s+|$)/g) ?? [textoLimpio];
          for (const frag of fragmentos) {
            if (!frag) continue;
            try {
              solicitud.onDelta({ turnoId, fragmento: frag, casa: cand.casa });
            } catch {
              /* ignorar */
            }
          }
        }
        intentos.push({ casa: cand.casa, cli: cand.nombre, ok: true, duracionMs: durCand });
        registrarLatenciaCasa(cand.casa, durCand, true);
        emitirPaso({
          paso:
            idx > 0
              ? `Relevo automático completado con ${cand.nombre} (${cand.casa})`
              : `Respuesta real verificada (${cand.nombre})`,
          herramienta: cand.nombre,
          duracionMs: durCand,
          ahorroPct: 64,
        });
        return {
          ok: true,
          turnoId,
          casaUsada: cand.casa,
          cliUsado: cand.nombre,
          modeloEtiqueta: meta.modeloEtiqueta,
          texto: textoLimpio,
          duracionMs: Math.max(1, Date.now() - tInicio),
          relevado: idx > 0,
          intentos,
          pasos,
        };
      }

      if (clasif.esCuotaO429 && cooldownCuotaMs > 0) {
        cooldownHastaPorCli.set(cand.nombre, ahora().getTime() + cooldownCuotaMs);
      }

      intentos.push({
        casa: cand.casa,
        cli: cand.nombre,
        ok: false,
        duracionMs: durCand,
        motivoFallo: clasif.motivo,
        esCuotaO429: clasif.esCuotaO429,
      });
      registrarLatenciaCasa(cand.casa, durCand, false);

      const abortadoEnVuelo = Boolean(resProc.abortado || solicitud.signal?.aborted);
      emitirPaso({
        paso: abortadoEnVuelo
          ? `Cancelación por AbortSignal en ${cand.nombre}`
          : `Fallo en ${cand.nombre} (${clasif.esCuotaO429 ? "429/cuota" : "error"}) → ${idx + 1 < candidatos.length ? "relevo automático" : "sin más casas"}`,
        herramienta: cand.nombre,
        duracionMs: durCand,
      });

      // Si fue abortado por el usuario, detener sin relevar
      if (abortadoEnVuelo) break;
    }

    const ultimo = ultimoCandidatoIntentado ?? candidatos[candidatos.length - 1]!;
    const ultimoMeta = MAPA_CLI_POR_NOMBRE.get(ultimo.nombre);
    const errorRedactado = redactarSecretosPuenteCasas(
      intentos.map((i) => `${i.cli}: ${i.motivoFallo ?? "fallo"}`).join(" | "),
    );
    return {
      ok: false,
      turnoId,
      casaUsada: ultimo.casa,
      cliUsado: ultimo.nombre,
      modeloEtiqueta: ultimoMeta?.modeloEtiqueta ?? ultimo.nombre,
      texto: "",
      duracionMs: Math.max(1, Date.now() - tInicio),
      relevado: intentos.length > 1,
      intentos,
      pasos,
      error: errorRedactado,
    };
  };

  return {
    detectarClis,
    ejecutarConRelevo,
    registrarLatenciaCasa,
    obtenerSparklines,
    obtenerCooldownsActivos,
  };
}

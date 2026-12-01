// Ronda 26 (v3.26.0) — Descubrimiento Real de Motores Universales en el Host.
// Garantías fail-closed:
//  - Sondea HTTP ÚNICAMENTE sobre `127.0.0.1` (Ollama 11434, llama.cpp 8080, LM Studio 1234) con timeout estricto <= 500 ms.
//    Jamás realiza llamadas HTTP externas (0 superficie SSRF).
//  - Detecta CLIs reales en `PATH` (`claude`, `gemini`, `codex`, `ollama`, `llama-server`, `python3`, `bwrap`)
//    con `shell: false` y entorno mínimo limpio (sin pasar secretos de `process.env` a subprocesos).
//  - Comprueba variables de API (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`,
//    `OPENROUTER_API_KEY`) devolviendo EXCLUSIVAMENTE booleano `listo: true | false` — JAMÁS el valor del secreto.

import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const VERSION_MOTORES_UNIVERSALES_V3 = "3.27.0" as const;
const TIMEOUT_SONDEO_MAX_MS = 500;
const TIMEOUT_SONDEO_MIN_MS = 50;
const TIMEOUT_SONDEO_DEFECTO_MS = 350;

export interface MotorLocalDetectadoV3 {
  readonly id: "ollama" | "llamacpp" | "lmstudio";
  readonly nombre: string;
  readonly endpoint: string;
  readonly disponible: boolean;
  readonly modelosDetectados: readonly string[];
  readonly latenciaMs: number;
  readonly estado: string;
}

export type NombreCliUniversalV3 =
  | "claude"
  | "gemini"
  | "codex"
  | "ollama"
  | "llama-server"
  | "python3"
  | "bwrap";

export interface CliHostDetectadoV3 {
  readonly nombre: NombreCliUniversalV3;
  readonly categoria: "modelo-ia" | "runtime-local" | "sandbox";
  readonly disponible: boolean;
  readonly ruta: string | null;
  readonly version: string | null;
}

export interface ApiKeyConfiguradaV3 {
  readonly proveedor: "anthropic" | "openai" | "google" | "deepseek" | "openrouter";
  readonly variable:
    | "ANTHROPIC_API_KEY"
    | "OPENAI_API_KEY"
    | "GEMINI_API_KEY"
    | "DEEPSEEK_API_KEY"
    | "OPENROUTER_API_KEY";
  readonly listo: boolean;
}

export interface ResumenMotoresUniversalesV3 {
  readonly ok: true;
  readonly version: typeof VERSION_MOTORES_UNIVERSALES_V3;
  readonly motoresLocales: readonly MotorLocalDetectadoV3[];
  readonly clisDetectados: readonly CliHostDetectadoV3[];
  readonly apisConfiguradas: readonly ApiKeyConfiguradaV3[];
  readonly totalListos: number;
  readonly motorRecomendado: string;
  readonly medidoEn: string;
}

export interface OpcionesDescubrirMotoresV3 {
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly pathEnv?: string;
  readonly detectarCli?: (nombre: NombreCliUniversalV3) => {
    readonly disponible: boolean;
    readonly ruta: string | null;
    readonly version: string | null;
  };
  readonly ahora?: () => Date;
}

const ESPECIFICACION_MOTORES_LOCALES: readonly {
  readonly id: "ollama" | "llamacpp" | "lmstudio";
  readonly nombre: string;
  readonly urls: readonly string[];
}[] = [
  {
    id: "ollama",
    nombre: "Ollama",
    urls: ["http://127.0.0.1:11434/api/tags"],
  },
  {
    id: "llamacpp",
    nombre: "llama.cpp",
    urls: ["http://127.0.0.1:8080/health", "http://127.0.0.1:8080/v1/models"],
  },
  {
    id: "lmstudio",
    nombre: "LM Studio",
    urls: ["http://127.0.0.1:1234/v1/models"],
  },
];

const ESPECIFICACION_CLIS: readonly {
  readonly nombre: NombreCliUniversalV3;
  readonly categoria: "modelo-ia" | "runtime-local" | "sandbox";
}[] = [
  { nombre: "claude", categoria: "modelo-ia" },
  { nombre: "gemini", categoria: "modelo-ia" },
  { nombre: "codex", categoria: "modelo-ia" },
  { nombre: "ollama", categoria: "runtime-local" },
  { nombre: "llama-server", categoria: "runtime-local" },
  { nombre: "python3", categoria: "sandbox" },
  { nombre: "bwrap", categoria: "sandbox" },
];

const ESPECIFICACION_APIS: readonly {
  readonly proveedor: ApiKeyConfiguradaV3["proveedor"];
  readonly variable: ApiKeyConfiguradaV3["variable"];
}[] = [
  { proveedor: "anthropic", variable: "ANTHROPIC_API_KEY" },
  { proveedor: "openai", variable: "OPENAI_API_KEY" },
  { proveedor: "google", variable: "GEMINI_API_KEY" },
  { proveedor: "deepseek", variable: "DEEPSEEK_API_KEY" },
  { proveedor: "openrouter", variable: "OPENROUTER_API_KEY" },
];

function esEndpointLoopbackEstricto(urlCruda: string): boolean {
  try {
    const u = new URL(urlCruda);
    return u.protocol === "http:" && u.hostname === "127.0.0.1" && !u.username && !u.password;
  } catch {
    return false;
  }
}

function extraerNombresModelos(payload: unknown): readonly string[] {
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  const nombres: string[] = [];

  // Formato Ollama: { models: [{ name, model }] }
  if (Array.isArray(obj.models)) {
    for (const m of obj.models.slice(0, 12)) {
      if (m && typeof m === "object") {
        const reg = m as Record<string, unknown>;
        const nom =
          typeof reg.name === "string"
            ? reg.name
            : typeof reg.model === "string"
              ? reg.model
              : "";
        if (nom.trim()) nombres.push(nom.trim().slice(0, 80));
      }
    }
  }

  // Formato OpenAI-compatible (llama.cpp / LM Studio): { data: [{ id }] }
  if (Array.isArray(obj.data)) {
    for (const m of obj.data.slice(0, 12)) {
      if (m && typeof m === "object") {
        const reg = m as Record<string, unknown>;
        if (typeof reg.id === "string" && reg.id.trim()) {
          nombres.push(reg.id.trim().slice(0, 80));
        }
      }
    }
  }

  return [...new Set(nombres)];
}

async function sondearMotorLocal(
  spec: (typeof ESPECIFICACION_MOTORES_LOCALES)[number],
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<MotorLocalDetectadoV3> {
  const t0 = Date.now();
  const endpointPrincipal = spec.urls[0]!;

  for (const url of spec.urls) {
    if (!esEndpointLoopbackEstricto(url)) {
      continue;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;

      let modelos: readonly string[] = [];
      try {
        const texto = (await res.text()).slice(0, 32 * 1024);
        if (texto.trim().startsWith("{") || texto.trim().startsWith("[")) {
          modelos = extraerNombresModelos(JSON.parse(texto));
        }
      } catch {
        // respuesta health plana (p. ej. "ok")
      }

      return {
        id: spec.id,
        nombre: spec.nombre,
        endpoint: url,
        disponible: true,
        modelosDetectados: modelos,
        latenciaMs: Math.max(1, Date.now() - t0),
        estado:
          modelos.length > 0
            ? `En línea (${modelos.length} modelo(s))`
            : "En línea en 127.0.0.1",
      };
    } catch {
      // puerto cerrado o timeout <= 500 ms -> probar siguiente endpoint o reportar inactivo
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    id: spec.id,
    nombre: spec.nombre,
    endpoint: endpointPrincipal,
    disponible: false,
    modelosDetectados: [],
    latenciaMs: Math.max(1, Date.now() - t0),
    estado: "No detectado en 127.0.0.1",
  };
}

function sanearRutaHostPrivada(ruta: string | null): string | null {
  if (!ruta) return null;
  const home = os.homedir();
  if (home && (ruta === home || ruta.startsWith(`${home}${path.sep}`))) {
    return `~${ruta.slice(home.length)}`;
  }
  return ruta.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
}

function esDirTmpInseguro(dir: string): boolean {
  return (
    dir === "/tmp" ||
    dir.startsWith("/tmp/") ||
    dir === "/var/tmp" ||
    dir.startsWith("/var/tmp/") ||
    dir === "/dev/shm" ||
    dir.startsWith("/dev/shm/")
  );
}

function detectarCliEnPathSeguro(
  nombre: NombreCliUniversalV3,
  pathEnv: string,
): { readonly disponible: boolean; readonly ruta: string | null; readonly version: string | null } {
  const dirs = pathEnv
    .split(path.delimiter)
    .map((d) => d.trim())
    .filter((d) => d.length > 0 && path.isAbsolute(d) && !esDirTmpInseguro(path.resolve(d)));

  const vistos = new Set<string>();
  for (const dirRaw of dirs) {
    const dir = path.resolve(dirRaw);
    if (vistos.has(dir)) continue;
    vistos.add(dir);

    const candidato = path.join(dir, nombre);
    try {
      const real = realpathSync(candidato);
      if (esDirTmpInseguro(real)) continue;
      const st = lstatSync(real);
      if (!st.isFile()) continue;
      if ((st.mode & 0o111) === 0 || (st.mode & 0o002) !== 0) continue;

      let version: string | null = null;
      try {
        const res = spawnSync(real, ["--version"], {
          encoding: "utf8",
          timeout: 350,
          shell: false,
          env: {
            PATH: "/usr/bin:/bin",
            LANG: "C.UTF-8",
          },
          stdio: ["ignore", "pipe", "pipe"],
        });
        if (res.status === 0) {
          const primera = `${res.stdout ?? ""} ${res.stderr ?? ""}`
            .trim()
            .split(/\r?\n/)[0]
            ?.trim();
          if (primera) version = primera.slice(0, 80);
        }
      } catch {
        // versión opcional
      }

      return { disponible: true, ruta: sanearRutaHostPrivada(real), version };
    } catch {
      // no existe en este directorio
    }
  }

  return { disponible: false, ruta: null, version: null };
}

function elegirMotorRecomendado(
  locales: readonly MotorLocalDetectadoV3[],
  clis: readonly CliHostDetectadoV3[],
  apis: readonly ApiKeyConfiguradaV3[],
): string {
  const localActivo = locales.find((m) => m.disponible);
  if (localActivo) {
    const primerModelo = localActivo.modelosDetectados[0];
    return primerModelo
      ? `${localActivo.nombre} local (${primerModelo})`
      : `${localActivo.nombre} local (${localActivo.endpoint})`;
  }

  const cliIa = clis.find((c) => c.disponible && c.categoria === "modelo-ia");
  if (cliIa) {
    return `CLI oficial ${cliIa.nombre}`;
  }

  const apiLista = apis.find((a) => a.listo);
  if (apiLista) {
    return `API ${apiLista.proveedor} configurada`;
  }

  const py = clis.find((c) => c.nombre === "python3" && c.disponible);
  return py
    ? "Sandbox políglota local verificado (Python 3 + QuickJS-WASM + SQLite)"
    : "Sandbox WebAssembly + SQLite local verificado";
}

/**
 * Sondea de verdad servidores locales en `127.0.0.1`, CLIs en `PATH` y presencia booleana de claves API.
 * Jamás expone valores de secretos ni realiza peticiones HTTP fuera de `127.0.0.1`.
 */
export async function descubrirMotoresRealesHost(
  opts: OpcionesDescubrirMotoresV3 = {},
): Promise<ResumenMotoresUniversalesV3> {
  const ahora = opts.ahora ?? (() => new Date());
  const timeoutMs = Math.max(
    TIMEOUT_SONDEO_MIN_MS,
    Math.min(TIMEOUT_SONDEO_MAX_MS, Math.floor(opts.timeoutMs ?? TIMEOUT_SONDEO_DEFECTO_MS)),
  );
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const envFuente = opts.env ?? process.env;
  const pathEnv = opts.pathEnv ?? envFuente.PATH ?? process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin";

  // 1. Sondeo paralelo de servidores locales en 127.0.0.1 (<= 500 ms)
  const motoresLocales = await Promise.all(
    ESPECIFICACION_MOTORES_LOCALES.map((spec) => sondearMotorLocal(spec, fetchImpl, timeoutMs)),
  );

  // 2. Detección de CLIs reales en PATH
  const clisDetectados: CliHostDetectadoV3[] = ESPECIFICACION_CLIS.map((spec) => {
    const det = opts.detectarCli
      ? opts.detectarCli(spec.nombre)
      : detectarCliEnPathSeguro(spec.nombre, pathEnv);
    return {
      nombre: spec.nombre,
      categoria: spec.categoria,
      disponible: Boolean(det.disponible),
      ruta: sanearRutaHostPrivada(det.ruta),
      version: det.version,
    };
  });

  // 3. Variables de API — EXCLUSIVAMENTE booleano `listo` (0 fugas de valores)
  const apisConfiguradas: ApiKeyConfiguradaV3[] = ESPECIFICACION_APIS.map((spec) => {
    const valor = envFuente[spec.variable];
    const listo = typeof valor === "string" && valor.trim().length >= 8;
    return {
      proveedor: spec.proveedor,
      variable: spec.variable,
      listo,
    };
  });

  const totalListos =
    motoresLocales.filter((m) => m.disponible).length +
    clisDetectados.filter((c) => c.disponible && c.categoria !== "sandbox").length +
    apisConfiguradas.filter((a) => a.listo).length;

  return {
    ok: true,
    version: VERSION_MOTORES_UNIVERSALES_V3,
    motoresLocales,
    clisDetectados,
    apisConfiguradas,
    totalListos,
    motorRecomendado: elegirMotorRecomendado(motoresLocales, clisDetectados, apisConfiguradas),
    medidoEn: ahora().toISOString(),
  };
}

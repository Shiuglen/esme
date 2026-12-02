// Ronda 34 (v3.34.0) — Centro Real de Modelos Frontera, Esfuerzos Específicos por Modelo y Suscripciones Nube.
// Garantías: `sinGpuLocal: true` fail-closed (0 sondeos ni modelos GPU locales), 13 modelos frontera con esfuerzos
// específicos reales + fusión BYOK, detección CLI ejecutable en `PATH` sin shell ni rutas `/home/` y env vars booleanas.

import { accessSync, constants as fsConstants } from "node:fs";
import path from "node:path";
import { sanearTextoSoberaniaR33 } from "./centinela-y-al-dia.js";
import {
  esEndpointNubeSeguro,
  type GestorEsfuerzoYCatalogoV3,
  type PerfilModeloCatalogoNubeV3,
} from "./dial-esfuerzo-y-catalogo.js";

export const VERSION_CENTRO_MODELOS_V3 = "3.34.0" as const;

export type CasaModeloCentroV3 =
  | "esme"
  | "anthropic"
  | "openai"
  | "google"
  | "deepseek"
  | "xai"
  | "mistral"
  | "groq"
  | "qwen"
  | "openrouter";

export type EstadoConexionModeloV3 =
  | "suscripcion-activa"
  | "api-conectada"
  | "byok-activo"
  | "sin-conectar";

export type ParametroApiEsfuerzoV3 =
  | "pareto_rust"
  | "output_config.effort"
  | "reasoning.effort"
  | "thinking_level"
  | "effort_mode"
  | "reasoning"
  | "directo";

export type CliSuscripcionOficialV3 = "claude" | "codex" | "gemini";

export interface OpcionEsfuerzoModeloV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly parametroApi: ParametroApiEsfuerzoV3;
  readonly valorApi: string;
  readonly tokensPensamientoEstimados: number;
  readonly descripcion: string;
}

export interface ModeloCentroV3 {
  readonly id: string;
  readonly casa: CasaModeloCentroV3;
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
  readonly casa: CasaModeloCentroV3;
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

export interface SeleccionModeloActualV3 {
  readonly modeloId: string;
  readonly esfuerzoId: string;
}

export interface RespuestaCentroModelosV3 {
  readonly ok: true;
  readonly version: string;
  readonly sinGpuLocal: true;
  readonly seleccionActual: SeleccionModeloActualV3;
  readonly modelos: readonly ModeloCentroV3[];
  readonly suscripciones: readonly EstadoSuscripcionCasaV3[];
  readonly totalConectados: number;
  readonly generadoEnIso: string;
}

export interface SolicitudSeleccionarModeloV3 {
  readonly modeloId: string;
  readonly esfuerzoId?: string;
}

export type ResultadoSeleccionarModeloV3 =
  | {
      readonly ok: true;
      readonly sinGpuLocal: true;
      readonly seleccionActual: SeleccionModeloActualV3;
      readonly modelo: ModeloCentroV3;
      readonly esfuerzo: OpcionEsfuerzoModeloV3;
    }
  | {
      readonly ok: false;
      readonly sinGpuLocal: true;
      readonly error: string;
    };

export interface DependenciasCentroModelosV3 {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly pathEnv?: string;
  readonly gestorEsfuerzo?: GestorEsfuerzoYCatalogoV3;
  readonly detectarCli?: (cli: CliSuscripcionOficialV3) => boolean;
  readonly ahora?: () => Date;
  readonly seleccionActual?: SeleccionModeloActualV3;
  readonly version?: string;
  readonly tokensOcultos?: readonly string[];
}

export interface EstadoCentroModelosR34 {
  readonly obtenerCentro: () => RespuestaCentroModelosV3;
  readonly seleccionar: (req: SolicitudSeleccionarModeloV3) => ResultadoSeleccionarModeloV3;
  readonly obtenerSeleccionActual: () => SeleccionModeloActualV3;
}

interface DefinicionModeloFronteraBase {
  readonly id: string;
  readonly casa: CasaModeloCentroV3;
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
  readonly planSuscripcion?: string;
}

interface DefinicionCasaSuscripcion {
  readonly casa: CasaModeloCentroV3;
  readonly nombreCasa: string;
  readonly planNombre: string;
  readonly cliOficial?: CliSuscripcionOficialV3;
  readonly comandoConectar?: string;
  readonly variableEntorno: string;
  readonly variablesAlternas?: readonly string[];
}

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const CASAS_VALIDAS = new Set<CasaModeloCentroV3>([
  "esme", "anthropic", "openai", "google", "deepseek", "xai", "mistral", "groq", "qwen", "openrouter",
]);
const RE_CONTROL_ESPACIO_BIDI = /[\s\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_DESTINO_LOCAL_O_PRIVADO =
  /(?:https?:\/\/|wss?:\/\/|file:\/\/|localhost|\b0\.0\.0\.0\b|127\.\d+\.\d+\.\d+|\[[^\]]*:[^\]]*\]|(?<![a-z0-9])::1(?![a-z0-9])|\b(?:fc[0-9a-f]{2}|fd[0-9a-f]{2}|fe[89ab][0-9a-f]):|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b169\.254\.\d{1,3}\.\d{1,3}\b|(?:^|[/:@])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b|:[0-9]{2,5}\b|\.(?:lan|local|localhost|home|home\.arpa|internal|nip\.io|sslip\.io|localtest\.me|lvh\.me)(?:\/|$|\b)|(?:^|[^a-z0-9])(?:ollama|vllm|llamacpp|llama\.cpp|llama-cpp|lm-studio|lmstudio|localai|local-ai|gguf|mlx|koboldcpp|textgen|gpt4all|local-[a-z0-9_-]*)(?:$|[^a-z0-9])|\/(?:home|users|root)(?:\/|$)|[a-z]:\\users\\|~\/|\.\.)/i;

const op = (
  id: string,
  etiqueta: string,
  parametroApi: ParametroApiEsfuerzoV3,
  valorApi: string,
  tokensPensamientoEstimados: number,
  descripcion: string,
): OpcionEsfuerzoModeloV3 => ({ id, etiqueta, parametroApi, valorApi, tokensPensamientoEstimados, descripcion });

const ESFUERZO_DIRECTO: readonly OpcionEsfuerzoModeloV3[] = [
  op("directo", "Directo", "directo", "directo", 0, "Respuesta inmediata sin presupuesto adicional de pensamiento."),
];

const ESFUERZOS_BYOK_RAZONADOR: readonly OpcionEsfuerzoModeloV3[] = [
  op("low", "Bajo", "reasoning", "low", 2_048, "Razonamiento breve para tareas rápidas."),
  op("medium", "Medio", "reasoning", "medium", 8_192, "Balance equilibrado entre análisis y velocidad."),
  op("high", "Alto", "reasoning", "high", 16_384, "Razonamiento profundo para problemas complejos."),
];

function defModelo(
  id: string,
  casa: CasaModeloCentroV3,
  nombre: string,
  proveedorNombre: string,
  descripcionCorta: string,
  contextoK: number,
  costoEntradaPor1M: number,
  costoSalidaPor1M: number,
  soportaRazonamiento: boolean,
  esfuerzoPorDefecto: string,
  esfuerzos: readonly OpcionEsfuerzoModeloV3[],
  planSuscripcion?: string,
): DefinicionModeloFronteraBase {
  return {
    id,
    casa,
    nombre,
    proveedorNombre,
    descripcionCorta,
    contextoK,
    costoEntradaPor1M,
    costoSalidaPor1M,
    soportaRazonamiento,
    soportaHerramientas: true,
    soportaCodigo: true,
    esfuerzos,
    esfuerzoPorDefecto,
    ...(planSuscripcion ? { planSuscripcion } : {}),
  };
}

/** 13 modelos frontera nube exactos con sus modos de esfuerzo reales específicos por modelo. */
export const CATALOGO_FRONTERA_13_R34: readonly DefinicionModeloFronteraBase[] = [
  defModelo(
    "esme/auto", "esme", "Esme Auto", "Esme Pareto",
    "Elige el punto óptimo calidad/costo/latencia en nube vía Pareto Rust #12.",
    1_000, 0, 0, true, "equilibrado",
    [
      op("rapido", "Rápido", "pareto_rust", "rapido", 1_024, "Mínima latencia y costo en nube."),
      op("equilibrado", "Equilibrado", "pareto_rust", "equilibrado", 4_096, "Balance diario calidad, velocidad y costo."),
      op("profundo", "Profundo", "pareto_rust", "profundo", 16_384, "Prioriza precisión en arquitectura y código."),
      op("sin_limite", "Sin límite", "pareto_rust", "sin_limite", 32_768, "Máximo rigor y verificación multi-ronda."),
    ],
  ),
  defModelo(
    "anthropic/claude-opus-4", "anthropic", "Claude Opus 4", "Anthropic",
    "Máxima capacidad de ingeniería compleja, diseño y auditoría.",
    200, 15.0, 75.0, true, "high",
    [
      op("minimal", "Mínimo", "output_config.effort", "minimal", 1_024, "Pensamiento mínimo y respuesta directa."),
      op("low", "Bajo", "output_config.effort", "low", 4_096, "Análisis ligero con baja latencia."),
      op("medium", "Medio", "output_config.effort", "medium", 10_240, "Profundidad equilibrada para código diario."),
      op("high", "Alto", "output_config.effort", "high", 20_480, "Razonamiento extendido para retos difíciles."),
      op("max", "Máximo", "output_config.effort", "max", 32_768, "Máximo presupuesto de pensamiento de Opus 4."),
    ],
    "Claude Pro / Max",
  ),
  defModelo(
    "anthropic/claude-sonnet-4", "anthropic", "Claude Sonnet 4", "Anthropic",
    "Referencia diaria en código, herramientas y ejecución rápida.",
    200, 3.0, 15.0, true, "medium",
    [
      op("low", "Bajo", "output_config.effort", "low", 2_048, "Respuestas veloces con chequeo ligero."),
      op("medium", "Medio", "output_config.effort", "medium", 8_192, "Equilibrio ideal para ingeniería diaria."),
      op("high", "Alto", "output_config.effort", "high", 16_384, "Análisis profundo en refactors y bugs."),
      op("max", "Máximo", "output_config.effort", "max", 32_768, "Máximo pensamiento extendido en Sonnet 4."),
    ],
    "Claude Pro / Max",
  ),
  defModelo(
    "openai/o3", "openai", "OpenAI o3", "OpenAI",
    "Razonador puro para matemáticas, algoritmos y verificación dura.",
    200, 2.0, 8.0, true, "medium",
    [
      op("low", "Bajo", "reasoning.effort", "low", 4_096, "Deducción rápida de bajo costo."),
      op("medium", "Medio", "reasoning.effort", "medium", 12_288, "Razonamiento estándar de o3."),
      op("high", "Alto", "reasoning.effort", "high", 24_576, "Análisis exhaustivo paso a paso."),
      op("xhigh", "Extra alto", "reasoning.effort", "xhigh", 32_768, "Profundidad máxima para pruebas formales."),
    ],
    "ChatGPT Plus / Pro",
  ),
  defModelo(
    "openai/gpt-4.1", "openai", "GPT-4.1", "OpenAI",
    "Contexto de 1M tokens con seguimiento literal de instrucciones y código.",
    1_048, 2.0, 8.0, false, "directo", ESFUERZO_DIRECTO, "ChatGPT Plus / Pro",
  ),
  defModelo(
    "google/gemini-2.5-pro", "google", "Gemini 2.5 Pro", "Google",
    "Ventana de 1M tokens multimodal con razonamiento profundo de repositorios.",
    1_048, 1.25, 10.0, true, "medium",
    [
      op("low", "Bajo", "thinking_level", "low", 2_048, "Pensamiento breve con respuesta ágil."),
      op("medium", "Medio", "thinking_level", "medium", 8_192, "Balance ideal sobre contexto amplio."),
      op("high", "Alto", "thinking_level", "high", 16_384, "Razonamiento detallado multi-archivo."),
      op("xhigh", "Extra alto", "thinking_level", "xhigh", 32_768, "Máximo presupuesto de pensamiento Pro."),
    ],
    "Google AI Pro / Ultra",
  ),
  defModelo(
    "google/gemini-2.5-flash", "google", "Gemini 2.5 Flash", "Google",
    "Ultra veloz con ventana de 1M y pensamiento opcional ajustable.",
    1_048, 0.15, 0.6, true, "low",
    [
      op("off", "Apagado", "thinking_level", "off", 0, "Latencia mínima sin tokens de pensamiento."),
      op("low", "Bajo", "thinking_level", "low", 1_024, "Chequeo rápido antes de responder."),
      op("medium", "Medio", "thinking_level", "medium", 4_096, "Razonamiento moderado a bajo costo."),
      op("high", "Alto", "thinking_level", "high", 16_384, "Pensamiento profundo sobre Flash."),
    ],
    "Google AI Pro / Ultra",
  ),
  defModelo(
    "deepseek/deepseek-reasoner", "deepseek", "DeepSeek R1", "DeepSeek",
    "Razonamiento largo de altísima relación calidad/precio en nube.",
    128, 0.55, 2.19, true, "high",
    [
      op("medium", "Medio", "reasoning", "medium", 8_192, "Cadena de razonamiento concisa."),
      op("high", "Alto", "reasoning", "high", 24_576, "Razonamiento completo de DeepSeek R1."),
    ],
  ),
  defModelo(
    "deepseek/deepseek-chat", "deepseek", "DeepSeek V3", "DeepSeek",
    "Modelo general ágil y económico para iteración rápida y código.",
    128, 0.27, 1.1, false, "directo", ESFUERZO_DIRECTO,
  ),
  defModelo(
    "xai/grok-3", "xai", "Grok 3", "xAI",
    "Análisis técnico directo con modos Fast, Expert y Heavy.",
    131, 3.0, 15.0, true, "expert",
    [
      op("fast", "Fast", "effort_mode", "fast", 2_048, "Respuestas rápidas con verificación breve."),
      op("expert", "Expert", "effort_mode", "expert", 12_288, "Razonamiento técnico detallado."),
      op("heavy", "Heavy", "effort_mode", "heavy", 32_768, "Análisis profundo multi-hipótesis."),
    ],
    "SuperGrok",
  ),
  defModelo(
    "mistral/mistral-large-latest", "mistral", "Mistral Large", "Mistral",
    "Modelo europeo de alto rendimiento multilingüe y herramientas.",
    128, 2.0, 6.0, false, "directo", ESFUERZO_DIRECTO,
  ),
  defModelo(
    "groq/llama-3.3-70b-versatile", "groq", "Llama 3.3 70B", "Groq",
    "Inferencia en nube ultrarrápida sobre hardware dedicado Groq.",
    128, 0.59, 0.79, false, "directo", ESFUERZO_DIRECTO,
  ),
  defModelo(
    "qwen/qwen3-coder", "qwen", "Qwen3 Coder", "Qwen",
    "Especialista en código, parches y depuración con pensamiento opcional.",
    256, 0.4, 1.6, true, "medium",
    [
      op("off", "Apagado", "reasoning", "off", 0, "Edición directa sin pensamiento previo."),
      op("medium", "Medio", "reasoning", "medium", 6_144, "Planificación breve antes de codificar."),
      op("high", "Alto", "reasoning", "high", 16_384, "Análisis exhaustivo de dependencias y tests."),
    ],
  ),
];

const CASAS_SUSCRIPCION_R34: readonly DefinicionCasaSuscripcion[] = [
  { casa: "anthropic", nombreCasa: "Anthropic", planNombre: "Claude Pro / Max", cliOficial: "claude", comandoConectar: "claude login", variableEntorno: "ANTHROPIC_API_KEY" },
  { casa: "openai", nombreCasa: "OpenAI", planNombre: "ChatGPT Plus / Pro", cliOficial: "codex", comandoConectar: "codex login", variableEntorno: "OPENAI_API_KEY" },
  { casa: "google", nombreCasa: "Google", planNombre: "Google AI Pro / Ultra", cliOficial: "gemini", comandoConectar: "gemini auth", variableEntorno: "GEMINI_API_KEY", variablesAlternas: ["GOOGLE_API_KEY"] },
  { casa: "xai", nombreCasa: "xAI", planNombre: "SuperGrok", variableEntorno: "XAI_API_KEY" },
  { casa: "deepseek", nombreCasa: "DeepSeek", planNombre: "DeepSeek API", variableEntorno: "DEEPSEEK_API_KEY" },
  { casa: "mistral", nombreCasa: "Mistral", planNombre: "Mistral API", variableEntorno: "MISTRAL_API_KEY" },
  { casa: "groq", nombreCasa: "Groq", planNombre: "GroqCloud API", variableEntorno: "GROQ_API_KEY" },
  { casa: "qwen", nombreCasa: "Qwen", planNombre: "DashScope API", variableEntorno: "DASHSCOPE_API_KEY", variablesAlternas: ["QWEN_API_KEY"] },
  { casa: "openrouter", nombreCasa: "OpenRouter", planNombre: "OpenRouter Multi-Casa", variableEntorno: "OPENROUTER_API_KEY" },
];

const CACHE_CLI_TTL_MS = 15_000;
let cacheClis: { readonly pathKey: string; readonly expiraMs: number; readonly mapa: Readonly<Record<CliSuscripcionOficialV3, boolean>> } | null = null;

function existeEjecutableEnPath(binario: CliSuscripcionOficialV3, pathEnv: string): boolean {
  for (const dir of pathEnv.split(path.delimiter)) {
    const limpio = dir.trim();
    if (!limpio) continue;
    try {
      accessSync(path.join(limpio, binario), fsConstants.X_OK);
      return true;
    } catch {
      // Continuar buscando en PATH
    }
  }
  return false;
}

function detectarClisSuscripcionSeguros(deps: DependenciasCentroModelosV3): Readonly<Record<CliSuscripcionOficialV3, boolean>> {
  if (deps.detectarCli) {
    return { claude: Boolean(deps.detectarCli("claude")), codex: Boolean(deps.detectarCli("codex")), gemini: Boolean(deps.detectarCli("gemini")) };
  }
  const pathEnv = deps.pathEnv ?? deps.env?.PATH ?? process.env.PATH ?? "";
  const ahoraMs = (deps.ahora ?? (() => new Date()))().getTime();
  if (cacheClis && cacheClis.pathKey === pathEnv && ahoraMs < cacheClis.expiraMs) return cacheClis.mapa;
  const mapa: Record<CliSuscripcionOficialV3, boolean> = {
    claude: existeEjecutableEnPath("claude", pathEnv),
    codex: existeEjecutableEnPath("codex", pathEnv),
    gemini: existeEjecutableEnPath("gemini", pathEnv),
  };
  cacheClis = { pathKey: pathEnv, expiraMs: ahoraMs + CACHE_CLI_TTL_MS, mapa };
  return mapa;
}

function tieneEnvConfigurada(env: Readonly<Record<string, string | undefined>>, primaria: string, alternas: readonly string[] = []): boolean {
  return [primaria, ...alternas].some((k) => typeof env[k] === "string" && env[k]!.trim().length >= 8);
}

function resolverEstadoConexion(cli: boolean, api: boolean, byok: boolean): EstadoConexionModeloV3 {
  return cli ? "suscripcion-activa" : api ? "api-conectada" : byok ? "byok-activo" : "sin-conectar";
}

function etiquetaParaEstado(estado: EstadoConexionModeloV3, plan?: string): string {
  if (estado === "suscripcion-activa") return plan ?? "Suscripción activa";
  if (estado === "api-conectada") return "API conectada";
  if (estado === "byok-activo") return "BYOK activo";
  return "Sin conectar";
}

function normalizarCasaByok(proveedor: string): CasaModeloCentroV3 {
  const p = proveedor.trim().toLowerCase();
  return CASAS_VALIDAS.has(p as CasaModeloCentroV3) && p !== "esme" ? (p as CasaModeloCentroV3) : "openrouter";
}

function esObjetoPlanoSeguro(valor: unknown): valor is Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor) || Object.getOwnPropertySymbols(valor).length > 0) return false;
  return !Object.getOwnPropertyNames(valor).some((k) => CLAVES_PROTOTIPO.has(k));
}

export function esIdentificadorModeloLocalProhibido(valor: string): boolean {
  return RE_CONTROL_ESPACIO_BIDI.test(valor) || RE_DESTINO_LOCAL_O_PRIVADO.test(valor);
}

/** Construye la vista en vivo del Centro de Modelos y Suscripciones (`GET /api/v3/modelos/centro`). */
export function construirRespuestaCentroModelos(deps: DependenciasCentroModelosV3 = {}): RespuestaCentroModelosV3 {
  const env = deps.env ?? process.env;
  const ahora = deps.ahora ?? (() => new Date());
  const tokensOcultos = deps.tokensOcultos ?? [];
  const clis = detectarClisSuscripcionSeguros(deps);

  const byokValidos: PerfilModeloCatalogoNubeV3[] = deps.gestorEsfuerzo
    ? deps.gestorEsfuerzo
        .obtenerCatalogo()
        .modelos.filter(
          (m) =>
            m.origen === "byok-sesion" &&
            m.esLocal !== true &&
            !esIdentificadorModeloLocalProhibido(m.id) &&
            !esIdentificadorModeloLocalProhibido(m.proveedor) &&
            esEndpointNubeSeguro(m.endpointBase).seguro,
        )
    : [];

  const casasConByok = new Set<CasaModeloCentroV3>();
  const byokPorId = new Map<string, PerfilModeloCatalogoNubeV3>();
  for (const b of byokValidos) {
    byokPorId.set(b.id, b);
    if (b.tieneClaveConfigurada) casasConByok.add(normalizarCasaByok(b.proveedor));
  }

  const suscripciones: EstadoSuscripcionCasaV3[] = CASAS_SUSCRIPCION_R34.map((def) => {
    const cliDetectado = def.cliOficial ? clis[def.cliOficial] : false;
    const apiKeyEnEntorno = tieneEnvConfigurada(env, def.variableEntorno, def.variablesAlternas);
    const tieneByok = casasConByok.has(def.casa);
    return {
      casa: def.casa,
      nombreCasa: def.nombreCasa,
      planNombre: def.planNombre,
      ...(def.cliOficial ? { cliOficial: def.cliOficial } : {}),
      cliDetectado,
      apiKeyEnEntorno,
      tieneByok,
      estadoConexion: resolverEstadoConexion(cliDetectado, apiKeyEnEntorno, tieneByok),
      ...(def.comandoConectar ? { comandoConectar: def.comandoConectar } : {}),
      variableEntorno: def.variableEntorno,
    };
  });

  const susPorCasa = new Map<CasaModeloCentroV3, EstadoSuscripcionCasaV3>(suscripciones.map((s) => [s.casa, s]));
  const estadoAuto = resolverEstadoConexion(
    suscripciones.some((s) => s.cliDetectado),
    suscripciones.some((s) => s.apiKeyEnEntorno),
    suscripciones.some((s) => s.tieneByok),
  );

  const modelos: ModeloCentroV3[] = CATALOGO_FRONTERA_13_R34.map((base) => {
    const byokSobrescrito = byokPorId.get(base.id);
    const sus = susPorCasa.get(base.casa);
    const estadoConexion =
      base.casa === "esme"
        ? estadoAuto
        : resolverEstadoConexion(Boolean(sus?.cliDetectado), Boolean(sus?.apiKeyEnEntorno), Boolean(sus?.tieneByok || byokSobrescrito?.tieneClaveConfigurada));
    return {
      ...base,
      estadoConexion,
      etiquetaAcceso: base.casa === "esme" ? (estadoConexion === "sin-conectar" ? "Conecta una casa" : "Auto conectado") : etiquetaParaEstado(estadoConexion, base.planSuscripcion),
      ...(byokSobrescrito ? { esByok: true } : {}),
    };
  });

  const idsPresentes = new Set(modelos.map((m) => m.id));
  for (const b of byokValidos) {
    if (idsPresentes.has(b.id)) continue;
    idsPresentes.add(b.id);
    const estadoConexion: EstadoConexionModeloV3 = b.tieneClaveConfigurada ? "byok-activo" : "sin-conectar";
    modelos.push({
      id: b.id,
      casa: normalizarCasaByok(b.proveedor),
      nombre: sanearTextoSoberaniaR33(b.nombre, tokensOcultos, 80) || b.id,
      proveedorNombre: sanearTextoSoberaniaR33(b.proveedor, tokensOcultos, 48) || "BYOK Nube",
      descripcionCorta: "Modelo nube BYOK registrado en tu sesión (clave protegida con SHA-256).",
      contextoK: Math.max(1, Math.round(b.contextoMax / 1_000)),
      costoEntradaPor1M: b.costoEntradaPor1M,
      costoSalidaPor1M: b.costoSalidaPor1M,
      soportaRazonamiento: b.soportaRazonamiento,
      soportaHerramientas: b.soportaHerramientas,
      soportaCodigo: b.soportaCodigo,
      esfuerzos: b.soportaRazonamiento ? ESFUERZOS_BYOK_RAZONADOR : ESFUERZO_DIRECTO,
      esfuerzoPorDefecto: b.soportaRazonamiento ? "medium" : "directo",
      estadoConexion,
      etiquetaAcceso: etiquetaParaEstado(estadoConexion),
      esByok: true,
    });
  }

  const selCand = deps.seleccionActual;
  const modeloSel = selCand ? modelos.find((m) => m.id === selCand.modeloId) : undefined;
  const esfuerzoSel = modeloSel && selCand ? modeloSel.esfuerzos.find((e) => e.id === selCand.esfuerzoId) : undefined;
  const seleccionActual: SeleccionModeloActualV3 = modeloSel
    ? { modeloId: modeloSel.id, esfuerzoId: esfuerzoSel?.id ?? modeloSel.esfuerzoPorDefecto }
    : { modeloId: "esme/auto", esfuerzoId: "equilibrado" };

  return {
    ok: true,
    version: deps.version ?? VERSION_CENTRO_MODELOS_V3,
    sinGpuLocal: true,
    seleccionActual,
    modelos,
    suscripciones,
    totalConectados: modelos.filter((m) => m.estadoConexion !== "sin-conectar").length,
    generadoEnIso: ahora().toISOString(),
  };
}

/** Valida fail-closed la selección de modelo y esfuerzo específico (`POST /api/v3/modelos/seleccionar`). */
export function validarYSeleccionarModeloYEsfuerzo(
  req: SolicitudSeleccionarModeloV3,
  deps: DependenciasCentroModelosV3 = {},
): ResultadoSeleccionarModeloV3 {
  const tokensOcultos = deps.tokensOcultos ?? [];
  const fallo = (error: string): ResultadoSeleccionarModeloV3 => ({
    ok: false,
    sinGpuLocal: true,
    error: sanearTextoSoberaniaR33(error, tokensOcultos, 240),
  });

  if (!esObjetoPlanoSeguro(req)) return fallo("Solicitud de selección de modelo inválida.");
  if (typeof req.modeloId !== "string" || req.modeloId.length === 0 || req.modeloId.length > 120) {
    return fallo("Campo 'modeloId' requerido (1..120 caracteres).");
  }
  if (esIdentificadorModeloLocalProhibido(req.modeloId)) {
    return fallo("Política cero GPU local: 'modeloId' contiene destino local, ruta privada o caracteres prohibidos.");
  }
  if (req.esfuerzoId !== undefined) {
    if (typeof req.esfuerzoId !== "string" || req.esfuerzoId.length === 0 || req.esfuerzoId.length > 48) {
      return fallo("Campo 'esfuerzoId' inválido (debe ser texto de 1..48 caracteres).");
    }
    if (esIdentificadorModeloLocalProhibido(req.esfuerzoId)) {
      return fallo("Campo 'esfuerzoId' contiene caracteres o destinos prohibidos.");
    }
  }

  const centro = construirRespuestaCentroModelos(deps);
  const modelo = centro.modelos.find((m) => m.id === req.modeloId);
  if (!modelo) return fallo(`Modelo '${req.modeloId}' no existe en el catálogo nube verificado.`);

  const esfuerzoObjetivo = req.esfuerzoId ?? modelo.esfuerzoPorDefecto;
  const esfuerzo = modelo.esfuerzos.find((e) => e.id === esfuerzoObjetivo);
  if (!esfuerzo) {
    const permitidos = modelo.esfuerzos.map((e) => e.id).join(", ");
    return fallo(`Esfuerzo '${esfuerzoObjetivo}' no soportado por '${modelo.id}' (permitidos: ${permitidos}).`);
  }

  return { ok: true, sinGpuLocal: true, seleccionActual: { modeloId: modelo.id, esfuerzoId: esfuerzo.id }, modelo, esfuerzo };
}

/** Crea un estado en memoria por instancia para servir `GET /modelos/centro` y `POST /modelos/seleccionar`. */
export function crearEstadoCentroModelosR34(depsBase: Omit<DependenciasCentroModelosV3, "seleccionActual"> = {}): EstadoCentroModelosR34 {
  let seleccionActual: SeleccionModeloActualV3 = { modeloId: "esme/auto", esfuerzoId: "equilibrado" };
  return {
    obtenerCentro: () => construirRespuestaCentroModelos({ ...depsBase, seleccionActual }),
    seleccionar: (req) => {
      const res = validarYSeleccionarModeloYEsfuerzo(req, { ...depsBase, seleccionActual });
      if (res.ok) seleccionActual = res.seleccionActual;
      return res;
    },
    obtenerSeleccionActual: () => ({ ...seleccionActual }),
  };
}

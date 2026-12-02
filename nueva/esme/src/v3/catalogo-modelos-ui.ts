// Ronda 34 (v3.34.0) — Catálogo real de los 13 modelos frontera con esfuerzos específicos por modelo,
// etiquetas honestas (0 porcentajes Wilson inventados) y persistencia segura en localStorage (0 secretos).
import type {
  EstadoConexionModeloV3,
  EstadoSuscripcionCasaV3,
  ModeloCentroV3,
  OpcionEsfuerzoModeloV3,
  ParametroEsfuerzoApiV3,
  SeleccionModeloActivaV3,
} from "./cliente/tipos-modelos-r34";

export const CLAVE_MODELO_PREFERIDO_V3 = "esme.v3.modelo-preferido.v1";

const RE_ID_MODELO_SEGURO = /^[a-z0-9][a-z0-9._/-]{1,95}$/i;
const RE_ID_ESFUERZO_SEGURO = /^[a-z0-9_-]{1,32}$/i;
const RE_CONTROL_BIDI_PREF = /[\x00-\x1f\x7f\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_SECRETO_PREF = /(?:sk-|gh[pousr]_|github_pat_|aiza|akia|eyj)/i;
const RE_PROTOTIPO_PREF = /(?:^|\/)(?:__proto__|constructor|prototype)(?:$|\/)/i;
const RE_RUTA_PRIVADA_PREF = /(?:\.\.|\\|\/(?:home|users|root)(?:\/|$))/i;
const RE_LOCAL_PREF =
  /(?:^https?:\/\/|\blocalhost\b|(?:^|[/:@_-])127\.|(?:^|[/:@_-])0\.0\.0\.0(?:$|[/:@_-])|(?:^|[/:@_-])10\.|(?:^|[/:@_-])172\.(?:1[6-9]|2\d|3[01])\.|(?:^|[/:@_-])192\.168\.|(?:^|[/:@_-])169\.254\.|(?:^|[/:@_-])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1|\[|\b(?:fd[0-9a-f]{2}|fe80):|:\d{2,5}\b|\.(?:lan|local|home|localhost)(?:$|[/:])|\bollama\b|\bvllm\b|llama\.cpp|\bllamacpp\b|lm-studio|\blmstudio\b|\blocalai\b|\bgguf\b|\bmlx\b|\blocal-)/i;

export function esValorPreferenciaSeguro(valor: unknown, tipo: "modelo" | "esfuerzo"): valor is string {
  if (typeof valor !== "string" || valor.length === 0) return false;
  if (RE_CONTROL_BIDI_PREF.test(valor)) return false;
  const patronBase = tipo === "modelo" ? RE_ID_MODELO_SEGURO : RE_ID_ESFUERZO_SEGURO;
  if (!patronBase.test(valor)) return false;
  if (RE_PROTOTIPO_PREF.test(valor) || RE_RUTA_PRIVADA_PREF.test(valor)) return false;
  if (RE_SECRETO_PREF.test(valor) || RE_LOCAL_PREF.test(valor)) return false;
  return true;
}

function esf(
  id: string,
  etiqueta: string,
  parametroApi: ParametroEsfuerzoApiV3,
  valorApi: string,
  tokensPensamientoEstimados: number,
  descripcion: string,
): OpcionEsfuerzoModeloV3 {
  return { id, etiqueta, parametroApi, valorApi, tokensPensamientoEstimados, descripcion };
}

const ESF_DIRECTO: readonly OpcionEsfuerzoModeloV3[] = Object.freeze([
  esf("directo", "Directo", "directo", "directo", 0, "Respuesta directa sin cadena de pensamiento extendida."),
]);

export const MODELOS_CENTRO_BASE_R34: readonly ModeloCentroV3[] = Object.freeze([
  {
    id: "esme/auto", casa: "esme", nombre: "Esme Auto", proveedorNombre: "Enrutador Pareto Rust",
    descripcionCorta: "Elige el mejor modelo nube conectado según calidad, costo y latencia.",
    contextoK: 1000, costoEntradaPor1M: 0, costoSalidaPor1M: 0,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("rapido", "Rápido", "pareto_rust", "rapido", 1024, "Baja latencia y costo mínimo en nube."),
      esf("equilibrado", "Equilibrado", "pareto_rust", "equilibrado", 4096, "Balance Pareto entre calidad, precio y velocidad."),
      esf("profundo", "Profundo", "pareto_rust", "profundo", 12000, "Razonamiento profundo con verificación cruzada."),
      esf("sin_limite", "Sin límite", "pareto_rust", "sin_limite", 24000, "Máxima capacidad multi-oleada sin techo de pensamiento."),
    ],
    esfuerzoPorDefecto: "equilibrado", estadoConexion: "api-conectada", etiquetaAcceso: "Enrutador",
  },
  {
    id: "anthropic/claude-opus-4", casa: "anthropic", nombre: "Claude Opus 4", proveedorNombre: "Anthropic",
    descripcionCorta: "Arquitectura compleja, auditoría profunda y razonamiento largo.",
    contextoK: 200, costoEntradaPor1M: 15, costoSalidaPor1M: 75,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("minimal", "Mínimo", "output_config.effort", "minimal", 512, "Respuesta breve con mínima latencia."),
      esf("low", "Bajo", "output_config.effort", "low", 2048, "Análisis rápido para tareas cotidianas."),
      esf("medium", "Medio", "output_config.effort", "medium", 6144, "Balance sólido entre precisión y costo."),
      esf("high", "Alto", "output_config.effort", "high", 16384, "Razonamiento profundo en código y diseño."),
      esf("max", "Máximo", "output_config.effort", "max", 32000, "Máximo presupuesto de pensamiento extendido."),
    ],
    esfuerzoPorDefecto: "high", estadoConexion: "sin-conectar", planSuscripcion: "Claude Pro / Max", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "anthropic/claude-sonnet-4", casa: "anthropic", nombre: "Claude Sonnet 4", proveedorNombre: "Anthropic",
    descripcionCorta: "Ingeniería diaria rápida, edición de código y herramientas.",
    contextoK: 200, costoEntradaPor1M: 3, costoSalidaPor1M: 15,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("low", "Bajo", "output_config.effort", "low", 1024, "Respuestas ágiles para ediciones directas."),
      esf("medium", "Medio", "output_config.effort", "medium", 4096, "Equilibrio recomendado para trabajo diario."),
      esf("high", "Alto", "output_config.effort", "high", 12288, "Mayor análisis antes de responder."),
      esf("max", "Máximo", "output_config.effort", "max", 24576, "Pensamiento extendido completo."),
    ],
    esfuerzoPorDefecto: "medium", estadoConexion: "sin-conectar", planSuscripcion: "Claude Pro / Max", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "openai/o3", casa: "openai", nombre: "o3", proveedorNombre: "OpenAI",
    descripcionCorta: "Razonador frontera para matemáticas, pruebas y depuración crítica.",
    contextoK: 200, costoEntradaPor1M: 2, costoSalidaPor1M: 8,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("low", "Bajo", "reasoning.effort", "low", 2048, "Razonamiento conciso y veloz."),
      esf("medium", "Medio", "reasoning.effort", "medium", 8192, "Profundidad estándar para problemas técnicos."),
      esf("high", "Alto", "reasoning.effort", "high", 20480, "Verificación exhaustiva paso a paso."),
      esf("xhigh", "Extra alto", "reasoning.effort", "xhigh", 32768, "Máxima exploración en problemas difíciles."),
    ],
    esfuerzoPorDefecto: "medium", estadoConexion: "sin-conectar", planSuscripcion: "ChatGPT Plus / Pro", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "openai/gpt-4.1", casa: "openai", nombre: "GPT-4.1", proveedorNombre: "OpenAI",
    descripcionCorta: "Contexto de 1M tokens con seguimiento estricto de instrucciones.",
    contextoK: 1000, costoEntradaPor1M: 2, costoSalidaPor1M: 8,
    soportaRazonamiento: false, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: ESF_DIRECTO, esfuerzoPorDefecto: "directo", estadoConexion: "sin-conectar", planSuscripcion: "ChatGPT Plus / Pro", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "google/gemini-2.5-pro", casa: "google", nombre: "Gemini 2.5 Pro", proveedorNombre: "Google",
    descripcionCorta: "Ventana de 1M tokens con pensamiento profundo multimodal y código.",
    contextoK: 1000, costoEntradaPor1M: 1.25, costoSalidaPor1M: 10,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("low", "Bajo", "thinking_level", "low", 2048, "Pensamiento ligero para síntesis rápida."),
      esf("medium", "Medio", "thinking_level", "medium", 8192, "Balance ideal en repositorios grandes."),
      esf("high", "Alto", "thinking_level", "high", 16384, "Análisis profundo con contexto extenso."),
      esf("xhigh", "Extra alto", "thinking_level", "xhigh", 32768, "Máximo presupuesto de pensamiento Gemini."),
    ],
    esfuerzoPorDefecto: "medium", estadoConexion: "sin-conectar", planSuscripcion: "Google AI Pro / Ultra", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "google/gemini-2.5-flash", casa: "google", nombre: "Gemini 2.5 Flash", proveedorNombre: "Google",
    descripcionCorta: "Ultra-rápido con pensamiento opcional y costo muy bajo.",
    contextoK: 1000, costoEntradaPor1M: 0.15, costoSalidaPor1M: 0.6,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("off", "Desactivado", "thinking_level", "off", 0, "Sin tokens de pensamiento; latencia mínima."),
      esf("low", "Bajo", "thinking_level", "low", 1024, "Breve verificación interna antes de contestar."),
      esf("medium", "Medio", "thinking_level", "medium", 4096, "Pensamiento equilibrado rápido."),
      esf("high", "Alto", "thinking_level", "high", 12288, "Pensamiento extendido en modo Flash."),
    ],
    esfuerzoPorDefecto: "low", estadoConexion: "sin-conectar", planSuscripcion: "Google AI Pro / Ultra", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "deepseek/deepseek-reasoner", casa: "deepseek", nombre: "DeepSeek Reasoner", proveedorNombre: "DeepSeek",
    descripcionCorta: "Cadena de razonamiento de alta eficiencia costo/calidad.",
    contextoK: 128, costoEntradaPor1M: 0.55, costoSalidaPor1M: 2.19,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("medium", "Medio", "reasoning", "medium", 6144, "Razonamiento estructurado económico."),
      esf("high", "Alto", "reasoning", "high", 16384, "Razonamiento profundo de múltiples pasos."),
    ],
    esfuerzoPorDefecto: "high", estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "deepseek/deepseek-chat", casa: "deepseek", nombre: "DeepSeek Chat", proveedorNombre: "DeepSeek",
    descripcionCorta: "Conversación general y código ágil de bajo costo.",
    contextoK: 128, costoEntradaPor1M: 0.27, costoSalidaPor1M: 1.1,
    soportaRazonamiento: false, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: ESF_DIRECTO, esfuerzoPorDefecto: "directo", estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "xai/grok-3", casa: "xai", nombre: "Grok 3", proveedorNombre: "xAI",
    descripcionCorta: "Análisis técnico y síntesis rápida con modos Fast/Expert/Heavy.",
    contextoK: 131, costoEntradaPor1M: 3, costoSalidaPor1M: 15,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("fast", "Fast", "effort_mode", "fast", 1024, "Respuesta inmediata con baja latencia."),
      esf("expert", "Expert", "effort_mode", "expert", 8192, "Razonamiento experto para problemas complejos."),
      esf("heavy", "Heavy", "effort_mode", "heavy", 24576, "Evaluación intensiva multi-ruta de xAI."),
    ],
    esfuerzoPorDefecto: "expert", estadoConexion: "sin-conectar", planSuscripcion: "SuperGrok", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "mistral/mistral-large-latest", casa: "mistral", nombre: "Mistral Large", proveedorNombre: "Mistral",
    descripcionCorta: "Modelo europeo multilingüe para redacción y herramientas.",
    contextoK: 128, costoEntradaPor1M: 2, costoSalidaPor1M: 6,
    soportaRazonamiento: false, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: ESF_DIRECTO, esfuerzoPorDefecto: "directo", estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "groq/llama-3.3-70b-versatile", casa: "groq", nombre: "Llama 3.3 70B", proveedorNombre: "Groq",
    descripcionCorta: "Inferencia en la nube LPU a cientos de tokens por segundo.",
    contextoK: 128, costoEntradaPor1M: 0.59, costoSalidaPor1M: 0.79,
    soportaRazonamiento: false, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: ESF_DIRECTO, esfuerzoPorDefecto: "directo", estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar",
  },
  {
    id: "qwen/qwen3-coder", casa: "qwen", nombre: "Qwen 3 Coder", proveedorNombre: "Qwen",
    descripcionCorta: "Especializado en refactorización y repositorios extensos.",
    contextoK: 256, costoEntradaPor1M: 0.4, costoSalidaPor1M: 1.2,
    soportaRazonamiento: true, soportaHerramientas: true, soportaCodigo: true,
    esfuerzos: [
      esf("off", "Desactivado", "reasoning", "off", 0, "Generación directa de código."),
      esf("medium", "Medio", "reasoning", "medium", 4096, "Planificación previa de cambios."),
      esf("high", "Alto", "reasoning", "high", 12288, "Análisis profundo de dependencias y pruebas."),
    ],
    esfuerzoPorDefecto: "medium", estadoConexion: "sin-conectar", etiquetaAcceso: "Sin conectar",
  },
]);

export const SUSCRIPCIONES_DEMO_R34: readonly EstadoSuscripcionCasaV3[] = Object.freeze([
  { casa: "anthropic", nombreCasa: "Anthropic", planNombre: "Claude Pro / Max", cliOficial: "claude", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", comandoConectar: "claude login", variableEntorno: "ANTHROPIC_API_KEY" },
  { casa: "openai", nombreCasa: "OpenAI", planNombre: "ChatGPT Plus / Pro", cliOficial: "codex", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", comandoConectar: "codex login", variableEntorno: "OPENAI_API_KEY" },
  { casa: "google", nombreCasa: "Google", planNombre: "Google AI Pro / Ultra", cliOficial: "gemini", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", comandoConectar: "gemini auth", variableEntorno: "GEMINI_API_KEY" },
  { casa: "xai", nombreCasa: "xAI", planNombre: "SuperGrok / API", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "XAI_API_KEY" },
  { casa: "deepseek", nombreCasa: "DeepSeek", planNombre: "DeepSeek API", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "DEEPSEEK_API_KEY" },
  { casa: "mistral", nombreCasa: "Mistral", planNombre: "La Plateforme API", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "MISTRAL_API_KEY" },
  { casa: "groq", nombreCasa: "Groq", planNombre: "GroqCloud LPU", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "GROQ_API_KEY" },
  { casa: "qwen", nombreCasa: "Qwen", planNombre: "DashScope API", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "DASHSCOPE_API_KEY" },
  { casa: "openrouter", nombreCasa: "OpenRouter", planNombre: "OpenRouter Unificado", cliDetectado: false, apiKeyEnEntorno: false, tieneByok: false, estadoConexion: "sin-conectar", variableEntorno: "OPENROUTER_API_KEY" },
]);

export function formatearContextoK(contextoK: number): string {
  if (!Number.isFinite(contextoK) || contextoK <= 0) return "—";
  if (contextoK >= 1000) return `${(contextoK / 1000).toFixed(contextoK % 1000 === 0 ? 0 : 1)}M`;
  return `${Math.round(contextoK)}K`;
}

export function formatearCosto1M(entrada: number, salida: number): string {
  if (entrada <= 0 && salida <= 0) return "Auto";
  return `$${entrada}/${salida} 1M`;
}

export function etiquetaEstadoConexion(estado: EstadoConexionModeloV3): string {
  if (estado === "suscripcion-activa") return "Suscripción";
  if (estado === "api-conectada") return "API";
  if (estado === "byok-activo") return "BYOK";
  return "Sin conectar";
}

export function obtenerEsfuerzosDeModelo(modelo: ModeloCentroV3): readonly OpcionEsfuerzoModeloV3[] {
  return modelo.esfuerzos.length > 0 ? modelo.esfuerzos : ESF_DIRECTO;
}

export function resolverEsfuerzoValidoDeModelo(
  modelo: ModeloCentroV3,
  esfuerzoId?: string,
): OpcionEsfuerzoModeloV3 {
  const lista = obtenerEsfuerzosDeModelo(modelo);
  if (esfuerzoId) {
    const exacto = lista.find((e) => e.id === esfuerzoId);
    if (exacto) return exacto;
  }
  return lista.find((e) => e.id === modelo.esfuerzoPorDefecto) ?? lista[0]!;
}

export function cargarModeloPreferido(storage?: Storage | null): SeleccionModeloActivaV3 | null {
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    const raw = st?.getItem(CLAVE_MODELO_PREFERIDO_V3);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (
      esValorPreferenciaSeguro(obj.modeloId, "modelo") &&
      esValorPreferenciaSeguro(obj.esfuerzoId, "esfuerzo")
    ) {
      return { modeloId: obj.modeloId, esfuerzoId: obj.esfuerzoId };
    }
    return null;
  } catch {
    return null;
  }
}

export function guardarModeloPreferido(sel: SeleccionModeloActivaV3, storage?: Storage | null): boolean {
  if (!esValorPreferenciaSeguro(sel.modeloId, "modelo") || !esValorPreferenciaSeguro(sel.esfuerzoId, "esfuerzo")) {
    return false;
  }
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    if (!st) return false;
    st.setItem(CLAVE_MODELO_PREFERIDO_V3, JSON.stringify({ modeloId: sel.modeloId, esfuerzoId: sel.esfuerzoId }));
    return true;
  } catch {
    return false;
  }
}

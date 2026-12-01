// Ronda 32 (v3.32.0) — Dial de «Esfuerzo Total» Pareto + Catálogo Universal Nube (`models.dev`) + BYOK Seguro.
// Garantías estrictas:
//  - Política dura `sinGpuLocal: true` (`politicaHardware: "cero-gpu-local"`): bloquea fail-closed cualquier modelo
//    o endpoint local (`ollama`, `llamacpp`, `lmstudio`, `vllm`, `127.0.0.1`, `localhost`, `::1`, RFC1918, link-local,
//    CGNAT, ULA, `.local`, `.nip.io`, HTTP no-TLS, IPs crudas).
//  - Registro BYOK de sesión: acepta clave API opcional pero JAMÁS la almacena ni devuelve en claro;
//    solo persiste en memoria de sesión `tieneClaveConfigurada: true`, `huellaClaveSha256` (hash salado)
//    y `etiquetaClaveRedactada: "[SECRET_REDACTED]"`.
//  - Compatible con snapshots `models.dev/api.json` (`normalizarCatalogoModelsDevJson`).
//  - Conecta con la capacidad Rust #12 (`calcular_esfuerzo_pareto_nube`) vía `puente-nucleo-rust.ts`
//    o respaldo determinista TS de paridad exacta, sin degradación silenciosa ante errores de validación.

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import os from "node:os";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";
import {
  calcularEsfuerzoParetoNubeRust,
  calcularEsfuerzoParetoNubeTs,
  type OpcionesPuenteRustV3,
} from "./puente-nucleo-rust.js";
import { validarEndpointHttpsNubeEsfuerzo } from "./rust-respaldos-ts.js";

export const VERSION_DIAL_ESFUERZO_V3 = "3.32.0" as const;
export const ETIQUETA_CLAVE_BYOK_REDACTADA = "[SECRET_REDACTED]" as const;
export const MAX_MODELOS_EVALUACION_PARETO = 64;
export const MAX_MODELOS_BYOK_SESION = 32;
export const MIN_TOKENS_ENTRADA_PARETO = 1;
export const MAX_TOKENS_ENTRADA_PARETO = 2_000_000;
export const MAX_PRESUPUESTO_USD_PARETO = 500;

export type NivelEsfuerzoTotal = "rapido" | "equilibrado" | "profundo" | "sin_limite";
export type ReasoningEffortNivelV3 = "low" | "medium" | "high" | "xhigh";

export interface PerfilModeloNubeRust {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly endpointBase: string;
  readonly costoEntradaPor1M: number;
  readonly costoSalidaPor1M: number;
  readonly costoPensamientoPor1M: number;
  readonly contextoMax: number;
  readonly salidaMax: number;
  readonly calidadBase: number;
  readonly latenciaBaseMs: number;
  readonly soportaRazonamiento: boolean;
  readonly soportaHerramientas: boolean;
  readonly soportaCodigo: boolean;
  readonly esLocal?: boolean;
}

export interface EntradaEsfuerzoParetoRust {
  readonly nivelEsfuerzo: NivelEsfuerzoTotal;
  readonly tokensEntrada: number;
  readonly complejidad?: number;
  readonly presupuestoMaxUsd?: number;
  readonly requiereHerramientas?: boolean;
  readonly requiereRazonamiento?: boolean;
  readonly requiereCodigo?: boolean;
  readonly soloNube?: boolean;
  readonly modelos: readonly PerfilModeloNubeRust[];
}

export interface ParametrosRazonamientoEsfuerzoRust {
  readonly reasoningEffort: ReasoningEffortNivelV3;
  readonly thinkingBudgetTokens: number;
  readonly maxOutputTokens: number;
  readonly temperature: number;
  readonly topP: number;
  readonly paralelismoOleadas: number;
  readonly rondasVerificacion: number;
}

export interface EvaluacionModeloParetoRust {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly calidadEsperada: number;
  readonly costoEstimadoUsd: number;
  readonly latenciaEstimadaMs: number;
  readonly tokensSalidaEstimados: number;
  readonly tokensPensamientoEstimados: number;
  readonly puntuacionCompuesta: number;
  readonly enFronteraPareto: boolean;
  readonly cumplePresupuesto: boolean;
  readonly razonSeleccion: string;
}

export interface ModeloDescartadoParetoRust {
  readonly id: string;
  readonly motivo: string;
}

export interface ResultadoEsfuerzoParetoRust {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly sinGpuLocal: true;
  readonly nivelEsfuerzo: NivelEsfuerzoTotal;
  readonly parametrosRazonamiento: ParametrosRazonamientoEsfuerzoRust;
  readonly ganador: EvaluacionModeloParetoRust | null;
  readonly fallbacks: readonly EvaluacionModeloParetoRust[];
  readonly fronteraPareto: readonly EvaluacionModeloParetoRust[];
  readonly evaluaciones: readonly EvaluacionModeloParetoRust[];
  readonly descartados: readonly ModeloDescartadoParetoRust[];
  readonly sha256: string;
  readonly duracionUs: number;
}

export interface PerfilModeloCatalogoNubeV3 extends PerfilModeloNubeRust {
  readonly origen: "catalogo-models-dev" | "byok-sesion";
  readonly familia: string;
  readonly variableEnv?: string;
  readonly modalidadesEntrada: readonly string[];
  readonly modalidadesSalida: readonly string[];
  readonly tieneClaveConfigurada: boolean;
  readonly huellaClaveSha256: string | null;
  readonly etiquetaClaveRedactada: typeof ETIQUETA_CLAVE_BYOK_REDACTADA | null;
  readonly actualizadoEn: string;
}

export interface EntradaRegistroModeloByokV3 {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly endpointBase: string;
  readonly costoEntradaPor1M: number;
  readonly costoSalidaPor1M: number;
  readonly costoPensamientoPor1M?: number;
  readonly contextoMax: number;
  readonly salidaMax: number;
  readonly calidadBase: number;
  readonly latenciaBaseMs: number;
  readonly soportaRazonamiento?: boolean;
  readonly soportaHerramientas?: boolean;
  readonly soportaCodigo?: boolean;
  readonly esLocal?: boolean;
  readonly familia?: string;
  /** Clave opcional en memoria transitoria: JAMÁS se almacena ni devuelve en claro (solo huella SHA-256). */
  readonly claveApi?: string;
}

export type ResultadoRegistroModeloByokV3 =
  | {
      readonly ok: true;
      readonly version: typeof VERSION_DIAL_ESFUERZO_V3;
      readonly sinGpuLocal: true;
      readonly modelo: PerfilModeloCatalogoNubeV3;
      readonly totalByok: number;
      readonly sha256: string;
    }
  | {
      readonly ok: false;
      readonly version: typeof VERSION_DIAL_ESFUERZO_V3;
      readonly sinGpuLocal: true;
      readonly error: string;
    };

export interface ResumenCatalogoModelosNubeV3 {
  readonly ok: true;
  readonly version: typeof VERSION_DIAL_ESFUERZO_V3;
  readonly sinGpuLocal: true;
  readonly politicaHardware: "cero-gpu-local";
  readonly fuenteCatalogo: string;
  readonly totalModelos: number;
  readonly totalByok: number;
  readonly proveedoresActivos: readonly string[];
  readonly modelos: readonly PerfilModeloCatalogoNubeV3[];
  readonly actualizadoEn: string;
  readonly sha256: string;
}

export interface ResultadoNormalizacionModelsDevV3 {
  readonly ok: boolean;
  readonly sinGpuLocal: true;
  readonly modelos: readonly PerfilModeloCatalogoNubeV3[];
  readonly descartados: readonly ModeloDescartadoParetoRust[];
  readonly totalImportados: number;
  readonly error?: string;
}

export interface SolicitudEvaluarEsfuerzoGestorV3 {
  readonly nivelEsfuerzo: NivelEsfuerzoTotal;
  readonly tokensEntrada: number;
  readonly complejidad?: number;
  readonly presupuestoMaxUsd?: number;
  readonly requiereHerramientas?: boolean;
  readonly requiereRazonamiento?: boolean;
  readonly requiereCodigo?: boolean;
  readonly soloNube?: boolean;
  readonly modelosExtra?: readonly PerfilModeloNubeRust[];
  readonly soloConClaveConfigurada?: boolean;
}

export type CalculadorEsfuerzoParetoFn = (
  entrada: EntradaEsfuerzoParetoRust,
  opts?: OpcionesPuenteRustV3,
) => Promise<ResultadoEsfuerzoParetoRust> | ResultadoEsfuerzoParetoRust;

export interface OpcionesGestorEsfuerzoYCatalogoV3 {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly ahora?: () => Date;
  readonly modelosIniciales?: readonly PerfilModeloCatalogoNubeV3[];
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly calcularEsfuerzoPareto?: CalculadorEsfuerzoParetoFn;
}

export interface GestorEsfuerzoYCatalogoV3 {
  readonly obtenerCatalogo: () => ResumenCatalogoModelosNubeV3;
  readonly registrarModeloByok: (entrada: EntradaRegistroModeloByokV3) => ResultadoRegistroModeloByokV3;
  readonly eliminarModeloByok: (id: string) => boolean;
  readonly importarCatalogoModelsDev: (raw: unknown) => ResultadoNormalizacionModelsDevV3;
  readonly evaluarEsfuerzo: (solicitud: SolicitudEvaluarEsfuerzoGestorV3) => Promise<ResultadoEsfuerzoParetoRust>;
  readonly listarPerfilesParaRust: (soloConClave?: boolean) => readonly PerfilModeloNubeRust[];
}

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL_ESTRICTO = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_ESPACIO_O_CONTROL = /[\s\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_ID_MODELO_SEGURO = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,79}$/;

const PROVEEDORES_LOCALES_BLOQUEADOS = new Set([
  "ollama",
  "llamacpp",
  "llama.cpp",
  "llama-cpp",
  "lmstudio",
  "lm-studio",
  "vllm",
  "localai",
  "local-ai",
  "local",
  "koboldcpp",
  "textgen",
  "mlx",
  "jan",
  "gpt4all",
]);

const SUFIJOS_HOST_PROHIBIDOS: readonly string[] = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".home.arpa",
  ".nip.io",
  ".sslip.io",
  ".localtest.me",
  ".lvh.me",
];

const RE_NOMBRE_HOST_LOCAL =
  /(?:^|\.)(?:localhost|ollama|llamacpp|llama-cpp|lmstudio|lm-studio|vllm|localai|local-ai|metadata\.google\.internal)(?:$|\.)/i;

const RE_SECRETOS_CATALOGO: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
];

function sanearRutasPrivadas(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4 && out.includes(home)) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/g, "~");
  return out;
}

function sanearTextoCatalogo(valor: unknown, maxChars = 160): string {
  if (typeof valor !== "string") return "";
  let out = valor.replace(/[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, " ");
  out = redactarSecretosPuenteCasas(out);
  for (const re of RE_SECRETOS_CATALOGO) {
    re.lastIndex = 0;
    out = out.replace(re, ETIQUETA_CLAVE_BYOK_REDACTADA);
  }
  out = sanearTextoEvidenciaWeb(out).texto;
  return sanearRutasPrivadas(out).replace(/\s+/g, " ").trim().slice(0, maxChars).trim();
}

function esObjetoPlanoSeguro(valor: unknown): valor is Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return false;
  if (Object.getOwnPropertySymbols(valor).length > 0) return false;
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO.has(k)) return false;
  }
  return true;
}

function serializarJsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor);
  if (Array.isArray(valor)) return `[${valor.map((x) => serializarJsonCanonico(x)).join(",")}]`;
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${serializarJsonCanonico(obj[k])}`).join(",")}}`;
}

function redondear(n: number, dec: number): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** dec;
  return Math.round(n * f) / f;
}

function esIpPrivadaOLocalTexto(host: string): boolean {
  const sinCorchetes = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  // Bloquear cualquier literal IP (IPv4/IPv6), IP decimal/octal/hex o prefijos numéricos puros
  if (isIP(sinCorchetes) !== 0) return true;
  if (/^\d+$/.test(sinCorchetes) || /^0x[0-9a-f]+$/i.test(sinCorchetes)) return true;
  if (/^\d+(?:\.\d+){1,3}$/.test(sinCorchetes)) return true;
  if (sinCorchetes.includes(":")) return true;
  return false;
}

/**
 * Valida fail-closed un endpoint base de proveedor nube (política `cero-gpu-local`):
 * exige `https://`, puerto estándar 443, sin credenciales ni query/hash, host DNS público
 * (rechaza IPs crudas, loopback, RFC1918, link-local, CGNAT, ULA, `.local`, `.localhost`,
 * `.nip.io` y motores locales como `ollama`/`llamacpp`/`lmstudio`/`vllm`).
 */
export function esEndpointNubeSeguro(
  urlCruda: unknown,
): { readonly seguro: true; readonly urlNormalizada: string; readonly host: string } | { readonly seguro: false; readonly motivo: string } {
  if (typeof urlCruda !== "string" || urlCruda.length === 0 || urlCruda.length > 512) {
    return { seguro: false, motivo: "endpointBase vacío o fuera de rango." };
  }
  if (RE_CONTROL_ESTRICTO.test(urlCruda) || urlCruda !== urlCruda.trim()) {
    return { seguro: false, motivo: "endpointBase contiene caracteres de control, bidi o espacios externos." };
  }
  if (urlCruda.includes("?") || urlCruda.includes("#")) {
    return { seguro: false, motivo: "endpointBase no puede incluir query (?...) ni fragmento (#...)." };
  }
  if (!urlCruda.startsWith("https://")) {
    return { seguro: false, motivo: "Política cero GPU local: solo se permite esquema estricto https://." };
  }

  let u: URL;
  try {
    u = new URL(urlCruda);
  } catch {
    return { seguro: false, motivo: "endpointBase no es una URL válida." };
  }

  if (u.protocol !== "https:") {
    return { seguro: false, motivo: `Política cero GPU local: solo se permite https:// (recibido ${u.protocol}).` };
  }
  if (u.username || u.password) {
    return { seguro: false, motivo: "endpointBase no puede contener credenciales incrustadas." };
  }
  if (u.search || u.hash) {
    return { seguro: false, motivo: "endpointBase no puede incluir query ni fragmento." };
  }
  if (u.port && u.port !== "443") {
    return { seguro: false, motivo: `Puerto no permitido para endpoint nube (${u.port}; solo 443).` };
  }

  const host = u.hostname.toLowerCase();
  if (host.endsWith(".")) {
    return { seguro: false, motivo: "Política cero GPU local: trailing dot prohibido en hostname de endpointBase." };
  }
  if (!host || !host.includes(".")) {
    return { seguro: false, motivo: "endpointBase requiere un dominio DNS público completo." };
  }
  if (esIpPrivadaOLocalTexto(host)) {
    return { seguro: false, motivo: "Política cero GPU local: direcciones IP directas prohibidas." };
  }
  if (RE_NOMBRE_HOST_LOCAL.test(host)) {
    return { seguro: false, motivo: `Política cero GPU local: host local o de motor local prohibido (${host}).` };
  }
  for (const sufijo of SUFIJOS_HOST_PROHIBIDOS) {
    if (host === sufijo.slice(1) || host.endsWith(sufijo)) {
      return { seguro: false, motivo: `Política cero GPU local: dominio local/interno prohibido (${host}).` };
    }
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    return { seguro: false, motivo: "Nombre de host inválido en endpointBase." };
  }
  const tld = host.slice(host.lastIndexOf(".") + 1);
  if (tld.length < 2 || /^\d+$/.test(tld)) {
    return { seguro: false, motivo: "TLD inválido en endpointBase." };
  }

  const errParidadRust = validarEndpointHttpsNubeEsfuerzo(urlCruda);
  if (errParidadRust) {
    return { seguro: false, motivo: `Política cero GPU local: ${errParidadRust}` };
  }

  const rutaLimpia = u.pathname.replace(/\/+$/, "");
  return {
    seguro: true,
    urlNormalizada: `https://${host}${rutaLimpia}`,
    host,
  };
}

function esProveedorLocalProhibido(proveedor: string): boolean {
  const norm = proveedor.trim().toLowerCase();
  if (!norm) return true;
  if (PROVEEDORES_LOCALES_BLOQUEADOS.has(norm)) return true;
  return /\b(?:ollama|llamacpp|llama\.cpp|lmstudio|vllm|localai|localhost|127\.0\.0\.1)\b/i.test(norm);
}

const FECHA_BASE_CATALOGO = "2026-12-01T00:00:00.000Z";

/**
 * Catálogo curado universal en formato compatible con `models.dev` (`api.json`):
 * exclusivamente modelos nube frontera con endpoints HTTPS oficiales (0 GPU local).
 */
export const CATALOGO_MODELOS_NUBE_CURADO_V3: readonly PerfilModeloCatalogoNubeV3[] = [
  {
    id: "google/gemini-2.5-pro",
    nombre: "Gemini 2.5 Pro",
    proveedor: "google",
    familia: "gemini-2.5",
    variableEnv: "GEMINI_API_KEY",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta",
    costoEntradaPor1M: 1.25,
    costoSalidaPor1M: 10.0,
    costoPensamientoPor1M: 10.0,
    contextoMax: 1_048_576,
    salidaMax: 65_536,
    calidadBase: 0.94,
    latenciaBaseMs: 1_450,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image", "audio", "pdf"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "google/gemini-2.5-flash",
    nombre: "Gemini 2.5 Flash",
    proveedor: "google",
    familia: "gemini-2.5",
    variableEnv: "GEMINI_API_KEY",
    endpointBase: "https://generativelanguage.googleapis.com/v1beta",
    costoEntradaPor1M: 0.15,
    costoSalidaPor1M: 0.6,
    costoPensamientoPor1M: 3.5,
    contextoMax: 1_048_576,
    salidaMax: 65_536,
    calidadBase: 0.85,
    latenciaBaseMs: 540,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image", "audio", "pdf"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "anthropic/claude-sonnet-4",
    nombre: "Claude Sonnet 4",
    proveedor: "anthropic",
    familia: "claude-4",
    variableEnv: "ANTHROPIC_API_KEY",
    endpointBase: "https://api.anthropic.com/v1",
    costoEntradaPor1M: 3.0,
    costoSalidaPor1M: 15.0,
    costoPensamientoPor1M: 15.0,
    contextoMax: 200_000,
    salidaMax: 64_000,
    calidadBase: 0.95,
    latenciaBaseMs: 1_350,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image", "pdf"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "anthropic/claude-opus-4",
    nombre: "Claude Opus 4",
    proveedor: "anthropic",
    familia: "claude-4",
    variableEnv: "ANTHROPIC_API_KEY",
    endpointBase: "https://api.anthropic.com/v1",
    costoEntradaPor1M: 15.0,
    costoSalidaPor1M: 75.0,
    costoPensamientoPor1M: 75.0,
    contextoMax: 200_000,
    salidaMax: 32_000,
    calidadBase: 0.98,
    latenciaBaseMs: 2_300,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image", "pdf"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "openai/gpt-4.1",
    nombre: "GPT-4.1",
    proveedor: "openai",
    familia: "gpt-4.1",
    variableEnv: "OPENAI_API_KEY",
    endpointBase: "https://api.openai.com/v1",
    costoEntradaPor1M: 2.0,
    costoSalidaPor1M: 8.0,
    costoPensamientoPor1M: 8.0,
    contextoMax: 1_047_576,
    salidaMax: 32_768,
    calidadBase: 0.92,
    latenciaBaseMs: 1_150,
    soportaRazonamiento: false,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "openai/o3",
    nombre: "OpenAI o3",
    proveedor: "openai",
    familia: "o-series",
    variableEnv: "OPENAI_API_KEY",
    endpointBase: "https://api.openai.com/v1",
    costoEntradaPor1M: 2.0,
    costoSalidaPor1M: 8.0,
    costoPensamientoPor1M: 8.0,
    contextoMax: 200_000,
    salidaMax: 100_000,
    calidadBase: 0.96,
    latenciaBaseMs: 2_100,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "deepseek/deepseek-reasoner",
    nombre: "DeepSeek R1",
    proveedor: "deepseek",
    familia: "deepseek-r1",
    variableEnv: "DEEPSEEK_API_KEY",
    endpointBase: "https://api.deepseek.com/v1",
    costoEntradaPor1M: 0.55,
    costoSalidaPor1M: 2.19,
    costoPensamientoPor1M: 2.19,
    contextoMax: 128_000,
    salidaMax: 32_768,
    calidadBase: 0.91,
    latenciaBaseMs: 1_750,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "deepseek/deepseek-chat",
    nombre: "DeepSeek V3",
    proveedor: "deepseek",
    familia: "deepseek-v3",
    variableEnv: "DEEPSEEK_API_KEY",
    endpointBase: "https://api.deepseek.com/v1",
    costoEntradaPor1M: 0.27,
    costoSalidaPor1M: 1.1,
    costoPensamientoPor1M: 1.1,
    contextoMax: 128_000,
    salidaMax: 8_192,
    calidadBase: 0.86,
    latenciaBaseMs: 880,
    soportaRazonamiento: false,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "xai/grok-3",
    nombre: "Grok 3",
    proveedor: "xai",
    familia: "grok-3",
    variableEnv: "XAI_API_KEY",
    endpointBase: "https://api.x.ai/v1",
    costoEntradaPor1M: 3.0,
    costoSalidaPor1M: 15.0,
    costoPensamientoPor1M: 15.0,
    contextoMax: 131_072,
    salidaMax: 32_768,
    calidadBase: 0.92,
    latenciaBaseMs: 1_300,
    soportaRazonamiento: true,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text", "image"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "mistral/mistral-large-latest",
    nombre: "Mistral Large",
    proveedor: "mistral",
    familia: "mistral-large",
    variableEnv: "MISTRAL_API_KEY",
    endpointBase: "https://api.mistral.ai/v1",
    costoEntradaPor1M: 2.0,
    costoSalidaPor1M: 6.0,
    costoPensamientoPor1M: 6.0,
    contextoMax: 128_000,
    salidaMax: 32_768,
    calidadBase: 0.87,
    latenciaBaseMs: 920,
    soportaRazonamiento: false,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    nombre: "Llama 3.3 70B (Groq Nube)",
    proveedor: "groq",
    familia: "llama-3.3",
    variableEnv: "GROQ_API_KEY",
    endpointBase: "https://api.groq.com/openai/v1",
    costoEntradaPor1M: 0.59,
    costoSalidaPor1M: 0.79,
    costoPensamientoPor1M: 0.79,
    contextoMax: 128_000,
    salidaMax: 32_768,
    calidadBase: 0.83,
    latenciaBaseMs: 320,
    soportaRazonamiento: false,
    soportaHerramientas: true,
    soportaCodigo: true,
    esLocal: false,
    origen: "catalogo-models-dev",
    modalidadesEntrada: ["text"],
    modalidadesSalida: ["text"],
    tieneClaveConfigurada: false,
    huellaClaveSha256: null,
    etiquetaClaveRedactada: null,
    actualizadoEn: FECHA_BASE_CATALOGO,
  },
];

const ENDPOINT_DEFECTO_PROVEEDOR: Readonly<Record<string, string>> = {
  google: "https://generativelanguage.googleapis.com/v1beta",
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
  xai: "https://api.x.ai/v1",
  mistral: "https://api.mistral.ai/v1",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

function normalizarNumeroFinito(val: unknown, def: number, min: number, max: number): number {
  const n = typeof val === "number" && Number.isFinite(val) ? val : def;
  return Math.max(min, Math.min(max, n));
}

function inferirCalidadBase(nombre: string, razonamiento: boolean, costoSalida: number): number {
  const lower = nombre.toLowerCase();
  if (lower.includes("opus") || lower.includes("o3") || lower.includes("2.5-pro") || lower.includes("2.5 pro")) {
    return 0.95;
  }
  if (lower.includes("sonnet") || lower.includes("gpt-4.1") || lower.includes("r1") || lower.includes("grok-3")) {
    return 0.92;
  }
  if (lower.includes("flash") || lower.includes("mini") || lower.includes("haiku")) {
    return razonamiento ? 0.85 : 0.81;
  }
  const base = razonamiento ? 0.88 : 0.82;
  const bonoCosto = Math.min(0.08, Math.log10(1 + Math.max(0, costoSalida)) * 0.05);
  return redondear(Math.min(0.98, base + bonoCosto), 3);
}

/**
 * Normaliza un snapshot JSON en formato `models.dev/api.json` (o lista plana de perfiles),
 * filtrando fail-closed cualquier modelo/endpoint local o privado (`sinGpuLocal: true`).
 */
export function normalizarCatalogoModelsDevJson(
  raw: unknown,
  ahoraIso = new Date().toISOString(),
): ResultadoNormalizacionModelsDevV3 {
  if (!esObjetoPlanoSeguro(raw) && !Array.isArray(raw)) {
    return {
      ok: false,
      sinGpuLocal: true,
      modelos: [],
      descartados: [],
      totalImportados: 0,
      error: "El catálogo models.dev debe ser un objeto JSON seguro o un arreglo de perfiles.",
    };
  }

  const modelos: PerfilModeloCatalogoNubeV3[] = [];
  const descartados: ModeloDescartadoParetoRust[] = [];
  const idsVistos = new Set<string>();

  const registrarCandidato = (
    idRaw: string,
    proveedorRaw: string,
    endpointRaw: string,
    info: Record<string, unknown>,
    varEnv?: string,
  ): void => {
    if (modelos.length >= MAX_MODELOS_EVALUACION_PARETO) return;
    if (RE_ESPACIO_O_CONTROL.test(idRaw) || !RE_ID_MODELO_SEGURO.test(idRaw)) {
      descartados.push({ id: sanearTextoCatalogo(idRaw, 64) || "(invalido)", motivo: "ID de modelo inválido." });
      return;
    }
    if (RE_CONTROL_ESTRICTO.test(proveedorRaw)) {
      descartados.push({ id: idRaw, motivo: "Proveedor contiene caracteres de control o bidi." });
      return;
    }
    const proveedor = sanearTextoCatalogo(proveedorRaw, 48).toLowerCase();
    if (info.esLocal === true || info.local === true || esProveedorLocalProhibido(proveedor) || esProveedorLocalProhibido(idRaw)) {
      descartados.push({ id: idRaw, motivo: "Política cero GPU local: proveedor/modelo local bloqueado." });
      return;
    }
    const valEp = esEndpointNubeSeguro(endpointRaw);
    if (!valEp.seguro) {
      descartados.push({ id: idRaw, motivo: valEp.motivo });
      return;
    }
    if (idsVistos.has(idRaw)) return;

    const cost = esObjetoPlanoSeguro(info.cost) ? info.cost : null;
    const limit = esObjetoPlanoSeguro(info.limit) ? info.limit : null;
    const modalities = esObjetoPlanoSeguro(info.modalities) ? info.modalities : null;

    const costoInRaw = cost ? cost.input : info.costoEntradaPor1M;
    const costoOutRaw = cost ? cost.output : info.costoSalidaPor1M;
    const costoThinkRaw = cost ? (cost.reasoning ?? cost.output) : (info.costoPensamientoPor1M ?? costoOutRaw);

    if (
      (typeof costoInRaw === "number" && (!Number.isFinite(costoInRaw) || costoInRaw < 0)) ||
      (typeof costoOutRaw === "number" && (!Number.isFinite(costoOutRaw) || costoOutRaw < 0)) ||
      (typeof costoThinkRaw === "number" && (!Number.isFinite(costoThinkRaw) || costoThinkRaw < 0))
    ) {
      descartados.push({ id: idRaw, motivo: "Costos negativos o no finitos rechazados." });
      return;
    }

    const costoEntradaPor1M = redondear(normalizarNumeroFinito(costoInRaw, 1.0, 0, 500), 4);
    const costoSalidaPor1M = redondear(normalizarNumeroFinito(costoOutRaw, 4.0, 0, 500), 4);
    const costoPensamientoPor1M = redondear(normalizarNumeroFinito(costoThinkRaw, costoSalidaPor1M, 0, 500), 4);
    const contextoMax = Math.round(normalizarNumeroFinito(limit ? limit.context : info.contextoMax, 128_000, 1_024, 10_000_000));
    const salidaMax = Math.round(normalizarNumeroFinito(limit ? limit.output : info.salidaMax, 16_384, 256, 512_000));
    const soportaRazonamiento = Boolean(info.reasoning ?? info.soportaRazonamiento ?? false);
    const soportaHerramientas = Boolean(info.tool_call ?? info.soportaHerramientas ?? true);
    const soportaCodigo = Boolean(info.soportaCodigo ?? true);
    const nombre = sanearTextoCatalogo(info.name ?? info.nombre ?? idRaw, 96) || idRaw;
    const calidadBase =
      typeof info.calidadBase === "number" && Number.isFinite(info.calidadBase)
        ? redondear(Math.max(0.05, Math.min(1, info.calidadBase)), 3)
        : inferirCalidadBase(nombre, soportaRazonamiento, costoSalidaPor1M);
    const latenciaBaseMs = Math.round(
      normalizarNumeroFinito(info.latenciaBaseMs, soportaRazonamiento ? 1_500 : 850, 80, 60_000),
    );
    const modIn =
      modalities && Array.isArray(modalities.input)
        ? modalities.input.map((x) => sanearTextoCatalogo(x, 24)).filter(Boolean).slice(0, 8)
        : ["text"];
    const modOut =
      modalities && Array.isArray(modalities.output)
        ? modalities.output.map((x) => sanearTextoCatalogo(x, 24)).filter(Boolean).slice(0, 8)
        : ["text"];

    idsVistos.add(idRaw);
    modelos.push({
      id: idRaw,
      nombre,
      proveedor,
      familia: sanearTextoCatalogo(info.family ?? info.familia ?? proveedor, 48) || proveedor,
      ...(varEnv ? { variableEnv: varEnv } : {}),
      endpointBase: valEp.urlNormalizada,
      costoEntradaPor1M,
      costoSalidaPor1M,
      costoPensamientoPor1M,
      contextoMax,
      salidaMax,
      calidadBase,
      latenciaBaseMs,
      soportaRazonamiento,
      soportaHerramientas,
      soportaCodigo,
      esLocal: false,
      origen: "catalogo-models-dev",
      modalidadesEntrada: modIn.length > 0 ? modIn : ["text"],
      modalidadesSalida: modOut.length > 0 ? modOut : ["text"],
      tieneClaveConfigurada: false,
      huellaClaveSha256: null,
      etiquetaClaveRedactada: null,
      actualizadoEn: ahoraIso,
    });
  };

  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, MAX_MODELOS_EVALUACION_PARETO * 2)) {
      if (!esObjetoPlanoSeguro(item)) continue;
      const id = typeof item.id === "string" ? item.id : "";
      const prov = typeof item.proveedor === "string" ? item.proveedor : typeof item.provider === "string" ? item.provider : "";
      const ep =
        typeof item.endpointBase === "string"
          ? item.endpointBase
          : ENDPOINT_DEFECTO_PROVEEDOR[prov.toLowerCase()] ?? "";
      registrarCandidato(id, prov, ep, item);
    }
  } else {
    // Formato estándar `models.dev/api.json`: { [providerId]: { id, name, api, env, models: { [modelId]: {...} } } }
    for (const [provKey, provVal] of Object.entries(raw)) {
      if (!esObjetoPlanoSeguro(provVal)) continue;
      const provId = typeof provVal.id === "string" ? provVal.id : provKey;
      const apiBase =
        typeof provVal.api === "string"
          ? provVal.api
          : ENDPOINT_DEFECTO_PROVEEDOR[provId.toLowerCase()] ?? "";
      const varEnv =
        Array.isArray(provVal.env) && typeof provVal.env[0] === "string"
          ? sanearTextoCatalogo(provVal.env[0], 48)
          : undefined;
      if (!esObjetoPlanoSeguro(provVal.models)) continue;
      for (const [modKey, modVal] of Object.entries(provVal.models)) {
        if (!esObjetoPlanoSeguro(modVal)) continue;
        const modId = typeof modVal.id === "string" ? modVal.id : modKey;
        const idCompuesto = modId.includes("/") ? modId : `${provId}/${modId}`;
        registrarCandidato(idCompuesto, provId, apiBase, modVal, varEnv);
      }
    }
  }

  return {
    ok: true,
    sinGpuLocal: true,
    modelos,
    descartados,
    totalImportados: modelos.length,
  };
}

// ============================================================================
// Respaldo determinista TS en paridad exacta con Rust #12 (`calcular_esfuerzo_pareto_nube`)
// Fuente única de verdad delegada a `calcularEsfuerzoParetoNubeTs` (`rust-respaldos-ts.ts`).
// ============================================================================

export function calcularEsfuerzoParetoNubeRespaldoLocal(
  entrada: EntradaEsfuerzoParetoRust,
): ResultadoEsfuerzoParetoRust {
  return calcularEsfuerzoParetoNubeTs(entrada);
}

/**
 * Crea un gestor vivo del Dial de «Esfuerzo Total» Pareto + catálogo universal `models.dev` + BYOK de sesión.
 * Mantiene `sinGpuLocal: true` y jamás persiste ni devuelve claves API en texto claro.
 */
export function crearGestorEsfuerzoYCatalogo(
  opciones: OpcionesGestorEsfuerzoYCatalogoV3 = {},
): GestorEsfuerzoYCatalogoV3 {
  const env = opciones.env ?? process.env;
  const ahora = opciones.ahora ?? (() => new Date());

  const aplicarEstadoEnv = (m: PerfilModeloCatalogoNubeV3): PerfilModeloCatalogoNubeV3 => {
    if (m.origen === "byok-sesion") return m;
    const varEnv = m.variableEnv;
    const rawEnv = varEnv ? env[varEnv] : undefined;
    const tieneEnv = typeof rawEnv === "string" && rawEnv.trim().length >= 8;
    return {
      ...m,
      tieneClaveConfigurada: m.tieneClaveConfigurada || tieneEnv,
      etiquetaClaveRedactada: m.tieneClaveConfigurada || tieneEnv ? ETIQUETA_CLAVE_BYOK_REDACTADA : null,
    };
  };

  let modelosBase: PerfilModeloCatalogoNubeV3[] = (
    opciones.modelosIniciales ?? CATALOGO_MODELOS_NUBE_CURADO_V3
  ).map(aplicarEstadoEnv);
  const modelosByok = new Map<string, PerfilModeloCatalogoNubeV3>();
  let fuenteCatalogo = "models.dev-curado";
  let actualizadoEn = ahora().toISOString();

  const listarCombinados = (): PerfilModeloCatalogoNubeV3[] => {
    const porId = new Map<string, PerfilModeloCatalogoNubeV3>();
    for (const m of modelosBase) porId.set(m.id, aplicarEstadoEnv(m));
    for (const [id, m] of modelosByok.entries()) porId.set(id, m);
    return [...porId.values()];
  };

  const obtenerCatalogo = (): ResumenCatalogoModelosNubeV3 => {
    const modelos = listarCombinados();
    const proveedoresActivos = [...new Set(modelos.filter((m) => m.tieneClaveConfigurada).map((m) => m.proveedor))].sort();
    const payload = {
      ok: true as const,
      version: VERSION_DIAL_ESFUERZO_V3,
      sinGpuLocal: true as const,
      politicaHardware: "cero-gpu-local" as const,
      fuenteCatalogo,
      totalModelos: modelos.length,
      totalByok: modelosByok.size,
      proveedoresActivos,
      modelos,
      actualizadoEn,
    };
    const sha256 = createHash("sha256").update(serializarJsonCanonico(payload)).digest("hex");
    return { ...payload, sha256 };
  };

  const registrarModeloByok = (entrada: EntradaRegistroModeloByokV3): ResultadoRegistroModeloByokV3 => {
    const fallo = (error: string): ResultadoRegistroModeloByokV3 => ({
      ok: false,
      version: VERSION_DIAL_ESFUERZO_V3,
      sinGpuLocal: true,
      error,
    });

    if (!esObjetoPlanoSeguro(entrada)) {
      return fallo("Perfil BYOK inválido (objeto inseguro).");
    }
    if (typeof entrada.id !== "string" || RE_ESPACIO_O_CONTROL.test(entrada.id) || !RE_ID_MODELO_SEGURO.test(entrada.id)) {
      return fallo("ID de modelo BYOK inválido (sin espacios ni caracteres de control).");
    }
    if (!modelosByok.has(entrada.id) && modelosByok.size >= MAX_MODELOS_BYOK_SESION) {
      return fallo(`Límite máximo de modelos BYOK en sesión alcanzado (${MAX_MODELOS_BYOK_SESION}).`);
    }
    if (entrada.esLocal === true) {
      return fallo("Política cero GPU local: modelos locales (esLocal=true) rechazados fail-closed.");
    }
    if (typeof entrada.proveedor !== "string" || RE_ESPACIO_O_CONTROL.test(entrada.proveedor)) {
      return fallo("Proveedor de modelo BYOK inválido (sin espacios ni caracteres de control o bidi).");
    }
    const proveedor = sanearTextoCatalogo(entrada.proveedor, 48).toLowerCase();
    if (!proveedor || esProveedorLocalProhibido(proveedor) || esProveedorLocalProhibido(entrada.id)) {
      return fallo("Política cero GPU local: proveedor local prohibido en BYOK.");
    }
    const valEp = esEndpointNubeSeguro(entrada.endpointBase);
    if (!valEp.seguro) {
      return fallo(valEp.motivo);
    }

    if (typeof entrada.nombre !== "string" || RE_CONTROL_ESTRICTO.test(entrada.nombre)) {
      return fallo("Nombre de modelo BYOK inválido (contiene caracteres de control o bidi).");
    }
    const nombre = sanearTextoCatalogo(entrada.nombre, 96);
    if (nombre.length < 2) {
      return fallo("Nombre de modelo BYOK demasiado corto.");
    }

    const costoIn = entrada.costoEntradaPor1M;
    const costoOut = entrada.costoSalidaPor1M;
    const costoThink = entrada.costoPensamientoPor1M ?? costoOut;
    if (
      !Number.isFinite(costoIn) || costoIn < 0 || costoIn > 1_000 ||
      !Number.isFinite(costoOut) || costoOut < 0 || costoOut > 1_000 ||
      !Number.isFinite(costoThink) || costoThink < 0 || costoThink > 1_000
    ) {
      return fallo("Costos por 1M de tokens inválidos (deben ser finitos en 0..1000).");
    }
    if (
      !Number.isFinite(entrada.contextoMax) || entrada.contextoMax < 1_024 || entrada.contextoMax > 10_000_000 ||
      !Number.isFinite(entrada.salidaMax) || entrada.salidaMax < 256 || entrada.salidaMax > 512_000 ||
      !Number.isFinite(entrada.calidadBase) || entrada.calidadBase <= 0 || entrada.calidadBase > 1 ||
      !Number.isFinite(entrada.latenciaBaseMs) || entrada.latenciaBaseMs < 50 || entrada.latenciaBaseMs > 60_000
    ) {
      return fallo("Métricas de contexto, salida, calidadBase o latenciaBaseMs fuera de rango.");
    }

    // Clave opcional: JAMÁS se almacena ni devuelve en claro — solo huella salada SHA-256 + etiqueta redactada
    let tieneClaveConfigurada = false;
    let huellaClaveSha256: string | null = null;
    let etiquetaClaveRedactada: typeof ETIQUETA_CLAVE_BYOK_REDACTADA | null = null;
    if (typeof entrada.claveApi === "string" && entrada.claveApi.length > 0) {
      if (RE_CONTROL_ESTRICTO.test(entrada.claveApi) || entrada.claveApi.trim().length < 8) {
        return fallo("claveApi inválida (muy corta o con caracteres de control).");
      }
      tieneClaveConfigurada = true;
      huellaClaveSha256 = createHash("sha256")
        .update(`esme-byok-v1:${entrada.id}:${entrada.claveApi.trim()}`)
        .digest("hex");
      etiquetaClaveRedactada = ETIQUETA_CLAVE_BYOK_REDACTADA;
    }

    const ts = ahora().toISOString();
    const perfil: PerfilModeloCatalogoNubeV3 = {
      id: entrada.id,
      nombre,
      proveedor,
      familia: sanearTextoCatalogo(entrada.familia ?? proveedor, 48) || proveedor,
      endpointBase: valEp.urlNormalizada,
      costoEntradaPor1M: redondear(costoIn, 4),
      costoSalidaPor1M: redondear(costoOut, 4),
      costoPensamientoPor1M: redondear(costoThink, 4),
      contextoMax: Math.round(entrada.contextoMax),
      salidaMax: Math.round(entrada.salidaMax),
      calidadBase: redondear(entrada.calidadBase, 3),
      latenciaBaseMs: Math.round(entrada.latenciaBaseMs),
      soportaRazonamiento: Boolean(entrada.soportaRazonamiento ?? false),
      soportaHerramientas: Boolean(entrada.soportaHerramientas ?? true),
      soportaCodigo: Boolean(entrada.soportaCodigo ?? true),
      esLocal: false,
      origen: "byok-sesion",
      modalidadesEntrada: ["text"],
      modalidadesSalida: ["text"],
      tieneClaveConfigurada,
      huellaClaveSha256,
      etiquetaClaveRedactada,
      actualizadoEn: ts,
    };

    modelosByok.set(perfil.id, perfil);
    actualizadoEn = ts;

    const sha256 = createHash("sha256").update(serializarJsonCanonico(perfil)).digest("hex");
    return {
      ok: true,
      version: VERSION_DIAL_ESFUERZO_V3,
      sinGpuLocal: true,
      modelo: perfil,
      totalByok: modelosByok.size,
      sha256,
    };
  };

  const eliminarModeloByok = (id: string): boolean => {
    const ok = modelosByok.delete(id);
    if (ok) actualizadoEn = ahora().toISOString();
    return ok;
  };

  const importarCatalogoModelsDev = (raw: unknown): ResultadoNormalizacionModelsDevV3 => {
    const ts = ahora().toISOString();
    const res = normalizarCatalogoModelsDevJson(raw, ts);
    if (res.ok && res.modelos.length > 0) {
      modelosBase = res.modelos.map(aplicarEstadoEnv);
      fuenteCatalogo = "models.dev-importado";
      actualizadoEn = ts;
    }
    return res;
  };

  const listarPerfilesParaRust = (soloConClave = false): readonly PerfilModeloNubeRust[] => {
    const lista = listarCombinados().filter((m) => !soloConClave || m.tieneClaveConfigurada);
    return lista.slice(0, MAX_MODELOS_EVALUACION_PARETO).map((m) => ({
      id: m.id,
      nombre: m.nombre,
      proveedor: m.proveedor,
      endpointBase: m.endpointBase,
      costoEntradaPor1M: m.costoEntradaPor1M,
      costoSalidaPor1M: m.costoSalidaPor1M,
      costoPensamientoPor1M: m.costoPensamientoPor1M,
      contextoMax: m.contextoMax,
      salidaMax: m.salidaMax,
      calidadBase: m.calidadBase,
      latenciaBaseMs: m.latenciaBaseMs,
      soportaRazonamiento: m.soportaRazonamiento,
      soportaHerramientas: m.soportaHerramientas,
      soportaCodigo: m.soportaCodigo,
      esLocal: false,
    }));
  };

  const evaluarEsfuerzo = async (
    solicitud: SolicitudEvaluarEsfuerzoGestorV3,
  ): Promise<ResultadoEsfuerzoParetoRust> => {
    const baseModelos = listarPerfilesParaRust(Boolean(solicitud.soloConClaveConfigurada));
    const combinados: PerfilModeloNubeRust[] = [...baseModelos];
    if (Array.isArray(solicitud.modelosExtra)) {
      const vistos = new Set(combinados.map((m) => m.id));
      for (const extra of solicitud.modelosExtra) {
        if (combinados.length >= MAX_MODELOS_EVALUACION_PARETO) break;
        if (!extra || typeof extra.id !== "string" || vistos.has(extra.id)) continue;
        vistos.add(extra.id);
        combinados.push(extra);
      }
    }

    const entradaRust: EntradaEsfuerzoParetoRust = {
      nivelEsfuerzo: solicitud.nivelEsfuerzo,
      tokensEntrada: solicitud.tokensEntrada,
      ...(solicitud.complejidad !== undefined ? { complejidad: solicitud.complejidad } : {}),
      ...(solicitud.presupuestoMaxUsd !== undefined ? { presupuestoMaxUsd: solicitud.presupuestoMaxUsd } : {}),
      ...(solicitud.requiereHerramientas !== undefined ? { requiereHerramientas: solicitud.requiereHerramientas } : {}),
      ...(solicitud.requiereRazonamiento !== undefined ? { requiereRazonamiento: solicitud.requiereRazonamiento } : {}),
      ...(solicitud.requiereCodigo !== undefined ? { requiereCodigo: solicitud.requiereCodigo } : {}),
      soloNube: solicitud.soloNube ?? true,
      modelos: combinados,
    };

    const fnCalculador = opciones.calcularEsfuerzoPareto ?? calcularEsfuerzoParetoNubeRust;
    // Sin degradación silenciosa cuando el puente Rust rechaza por validación fail-closed
    return Promise.resolve(fnCalculador(entradaRust, opciones.opcionesPuenteRust));
  };

  return {
    obtenerCatalogo,
    registrarModeloByok,
    eliminarModeloByok,
    importarCatalogoModelsDev,
    evaluarEsfuerzo,
    listarPerfilesParaRust,
  };
}

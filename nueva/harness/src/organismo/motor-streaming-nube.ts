// Ronda 30 (v3.30.0) — Router Streaming Multi-Casa en la Nube (Estrictamente 0 GPU Local).
// Garantías fail-closed:
//  - Política dura `sinGpuLocal: true`: bloquea fail-closed cualquier motor o dirección local
//    (`127.0.0.1`, `localhost`, `[::1]`, `ollama`, `llamacpp`, `lmstudio`, `vllm`, RFC1918, link-local, CGNAT).
//  - `detectarProveedoresNubeActivos(env?)`: reporta EXCLUSIVAMENTE booleanos `listo: boolean` para las
//    5 casas oficiales (`anthropic`, `google`, `deepseek`, `openai`, `openrouter`) — JAMÁS expone llaves.
//  - `ejecutarStreamingNubeVerificado(req, deps?)`: streaming SSE real por fragmentos (`onEvento`) hacia
//    hosts HTTPS en lista blanca exacta (`redirect: "manual"`, timeout `<= 8000 ms`, tope `256 KiB`),
//    con failover automático entre casas ante `429` / `5xx` / timeout, redacción profunda de llaves
//    incluso en bordes de chunk, degradación honesta verificada en sandbox (0 sondeos a `127.0.0.1`)
//    cuando no hay llaves configuradas, cálculo de coste USD y sello `sha256Rust`.

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { StringDecoder } from "node:string_decoder";
import { motivoIpPrivadaOReservada } from "../investigacion/deep-research.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import {
  ENDPOINTS_NUBE_ESTANDAR,
  estimarCosteModeloUsd,
  estimarFichasTexto,
  sanearSalidaSinSecretos,
  TIMEOUT_MAX_ADAPTADOR_MS,
  validarEndpointModeloCompatible,
} from "./adaptador-openai-local.js";
import { ejecutarEscaleraVerificada } from "./escalera-modelos-verificada.js";
import type { GestorPlaybookAceV3 } from "./playbook-ace-vivo.js";
import {
  sha256Rust,
  type OpcionesPuenteRustV3,
} from "./puente-nucleo-rust.js";
import type { ResumenMotoresUniversalesV3 } from "./puente-motores-universales.js";

export const VERSION_STREAMING_NUBE_V3 = "3.30.0" as const;
export const MAX_BYTES_STREAM_NUBE = 256 * 1024;
export const MAX_CHARS_PROMPT_STREAM_NUBE = 24_000;
export const TIMEOUT_DEFECTO_STREAM_NUBE_MS = 6_000;

export const PROVEEDORES_NUBE_STREAMING_V3 = [
  "anthropic",
  "google",
  "deepseek",
  "openai",
  "openrouter",
] as const;

export type ProveedorNubeStreamingV3 = (typeof PROVEEDORES_NUBE_STREAMING_V3)[number];

export interface ProveedorNubeEstadoV3 {
  readonly proveedor: ProveedorNubeStreamingV3;
  readonly nombre: string;
  readonly variableEnv:
    | "ANTHROPIC_API_KEY"
    | "GEMINI_API_KEY"
    | "DEEPSEEK_API_KEY"
    | "OPENAI_API_KEY"
    | "OPENROUTER_API_KEY";
  readonly hostOficial: string;
  readonly modeloDefecto: string;
  readonly listo: boolean;
}

export interface ResumenProveedoresNubeV3 {
  readonly ok: true;
  readonly version: typeof VERSION_STREAMING_NUBE_V3;
  readonly sinGpuLocal: true;
  readonly politicaHardware: "cero-gpu-local";
  readonly proveedores: readonly ProveedorNubeEstadoV3[];
  readonly totalListos: number;
  readonly recomendacion: string;
}

export interface EventoStreamingNubeV3 {
  readonly tipo: "inicio_casa" | "delta" | "failover" | "degradacion" | "fin";
  readonly marcaTiempoIso: string;
  readonly casa?: string;
  readonly modelo?: string;
  readonly texto?: string;
  readonly indiceFragmento?: number;
  readonly estadoHttp?: number;
  readonly motivo?: string;
}

export interface IntentoCasaStreamingNubeV3 {
  readonly casa: ProveedorNubeStreamingV3;
  readonly modelo: string;
  readonly ok: boolean;
  readonly estadoHttp?: number;
  readonly fragmentos: number;
  readonly fichasEntrada: number;
  readonly fichasSalida: number;
  readonly costeUsd: number;
  readonly duracionMs: number;
  readonly motivo?: string;
}

export interface SolicitudStreamingNubeV3 {
  readonly prompt: string;
  readonly sistema?: string;
  readonly casaPreferida?: string;
  readonly casasOrden?: readonly string[];
  readonly modeloPorCasa?: Readonly<Partial<Record<ProveedorNubeStreamingV3, string>>>;
  readonly apiKeys?: Readonly<Partial<Record<ProveedorNubeStreamingV3, string>>>;
  readonly tokenOculto?: string;
  readonly tokensOcultos?: readonly string[];
  readonly endpointPersonalizado?: string;
  readonly temperatura?: number;
  readonly maxTokens?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface DependenciasStreamingNubeV3 {
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly resolverDns?: (hostname: string) => Promise<readonly string[]>;
  readonly usarDnsSistema?: boolean;
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly opcionesRust?: OpcionesPuenteRustV3;
  readonly onEvento?: (ev: EventoStreamingNubeV3) => void;
  readonly tokenOculto?: string;
  readonly tokensOcultos?: readonly string[];
  readonly ahora?: () => Date;
}

export interface ResultadoStreamingNubeV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_STREAMING_NUBE_V3;
  readonly sinGpuLocal: true;
  readonly modo: "streaming-nube" | "degradacion-sandbox-verificada" | "bloqueado-politica";
  readonly casaGanadora: ProveedorNubeStreamingV3 | "sandbox-verificado" | "bloqueado";
  readonly modeloUsado: string;
  readonly textoCompleto: string;
  readonly fragmentosEmitidos: number;
  readonly huboFailover: boolean;
  readonly intentos: readonly IntentoCasaStreamingNubeV3[];
  readonly fichasEntrada: number;
  readonly fichasSalida: number;
  readonly costeUsd: number;
  readonly duracionTotalMs: number;
  readonly reciboSha256: string;
  readonly error?: string;
}

interface EspecificacionCasaNube {
  readonly proveedor: ProveedorNubeStreamingV3;
  readonly nombre: string;
  readonly variableEnv: ProveedorNubeEstadoV3["variableEnv"];
  readonly hostOficial: string;
  readonly endpoint: string;
  readonly modeloDefecto: string;
}

const CATALOGO_CASAS_NUBE: readonly EspecificacionCasaNube[] = [
  {
    proveedor: "anthropic",
    nombre: "Anthropic Claude",
    variableEnv: "ANTHROPIC_API_KEY",
    hostOficial: "api.anthropic.com",
    endpoint: ENDPOINTS_NUBE_ESTANDAR.anthropic,
    modeloDefecto: "claude-3-7-sonnet-latest",
  },
  {
    proveedor: "google",
    nombre: "Google Gemini",
    variableEnv: "GEMINI_API_KEY",
    hostOficial: "generativelanguage.googleapis.com",
    endpoint: ENDPOINTS_NUBE_ESTANDAR.google,
    modeloDefecto: "gemini-2.5-flash",
  },
  {
    proveedor: "deepseek",
    nombre: "DeepSeek",
    variableEnv: "DEEPSEEK_API_KEY",
    hostOficial: "api.deepseek.com",
    endpoint: ENDPOINTS_NUBE_ESTANDAR.deepseek,
    modeloDefecto: "deepseek-chat",
  },
  {
    proveedor: "openai",
    nombre: "OpenAI",
    variableEnv: "OPENAI_API_KEY",
    hostOficial: "api.openai.com",
    endpoint: ENDPOINTS_NUBE_ESTANDAR.openai,
    modeloDefecto: "gpt-4o-mini",
  },
  {
    proveedor: "openrouter",
    nombre: "OpenRouter",
    variableEnv: "OPENROUTER_API_KEY",
    hostOficial: "openrouter.ai",
    endpoint: ENDPOINTS_NUBE_ESTANDAR.openrouter,
    modeloDefecto: "deepseek/deepseek-chat",
  },
];

const MAPA_CASAS_NUBE = new Map<ProveedorNubeStreamingV3, EspecificacionCasaNube>(
  CATALOGO_CASAS_NUBE.map((c) => [c.proveedor, c]),
);

const IDENTIFICADORES_GPU_LOCAL_PROHIBIDOS = new Set([
  "ollama",
  "llamacpp",
  "llama.cpp",
  "llama-server",
  "lmstudio",
  "lm-studio",
  "vllm",
  "local",
  "local-llm",
  "local-openai",
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

const RE_PATRON_LOCAL_PROHIBIDO =
  /(?:127\.\d+\.\d+\.\d+|localhost|\[::1\]|\b::1\b|0\.0\.0\.0|\bollama\b|\bllamacpp\b|\bllama\.cpp\b|\blmstudio\b|\bvllm\b)/i;

const MOTORES_LOCALES_APAGADOS: ResumenMotoresUniversalesV3 = {
  ok: true,
  version: "3.29.0",
  motoresLocales: [
    {
      id: "ollama",
      nombre: "Ollama",
      endpoint: "deshabilitado-politica-cero-gpu",
      disponible: false,
      modelosDetectados: [],
      latenciaMs: 0,
      estado: "Deshabilitado por política cero GPU local",
    },
    {
      id: "llamacpp",
      nombre: "llama.cpp",
      endpoint: "deshabilitado-politica-cero-gpu",
      disponible: false,
      modelosDetectados: [],
      latenciaMs: 0,
      estado: "Deshabilitado por política cero GPU local",
    },
    {
      id: "lmstudio",
      nombre: "LM Studio",
      endpoint: "deshabilitado-politica-cero-gpu",
      disponible: false,
      modelosDetectados: [],
      latenciaMs: 0,
      estado: "Deshabilitado por política cero GPU local",
    },
  ],
  clisDetectados: [],
  apisConfiguradas: [],
  totalListos: 0,
  motorRecomendado: "Sandbox determinista verificado (0 GPU local)",
  medidoEn: "2026-01-01T00:00:00.000Z",
};

function canonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const obj = v as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico(obj[k])}`).join(",")}}`;
}

function redondearUsd6(valor: number): number {
  if (!Number.isFinite(valor) || valor <= 0) return 0;
  return Math.round(valor * 1_000_000) / 1_000_000;
}

/**
 * Valida fail-closed un proveedor o endpoint bajo política estricta `cero-gpu-local`:
 * bloquea `127.0.0.1`, `localhost`, `[::1]`, `ollama`, `llamacpp`, `lmstudio`, `vllm` y
 * cualquier URL fuera de la lista blanca HTTPS oficial.
 */
export function validarDestinoNubeSinGpuLocal(
  proveedorOUrl: string,
): { readonly permitido: true; readonly proveedor: ProveedorNubeStreamingV3; readonly endpoint: string } | { readonly permitido: false; readonly motivo: string } {
  if (typeof proveedorOUrl !== "string" || proveedorOUrl.trim().length === 0) {
    return { permitido: false, motivo: "Destino de proveedor vacío." };
  }
  const crudo = proveedorOUrl.trim();
  const lower = crudo.toLowerCase();

  if (IDENTIFICADORES_GPU_LOCAL_PROHIBIDOS.has(lower) || RE_PATRON_LOCAL_PROHIBIDO.test(lower)) {
    return {
      permitido: false,
      motivo: `Política cero GPU local: destino/motor local prohibido (${crudo.slice(0, 60)}).`,
    };
  }

  // Nombre de casa oficial directa
  if (MAPA_CASAS_NUBE.has(lower as ProveedorNubeStreamingV3)) {
    const spec = MAPA_CASAS_NUBE.get(lower as ProveedorNubeStreamingV3)!;
    return { permitido: true, proveedor: spec.proveedor, endpoint: spec.endpoint };
  }

  // URL explícita -> exigir HTTPS oficial en lista blanca
  const val = validarEndpointModeloCompatible(crudo);
  if (!val.permitida) {
    return { permitido: false, motivo: val.motivo };
  }
  if (val.ambito !== "nube") {
    return {
      permitido: false,
      motivo: "Política cero GPU local: solo se permiten endpoints HTTPS de nube oficial.",
    };
  }
  const spec = MAPA_CASAS_NUBE.get(val.proveedorInferido as ProveedorNubeStreamingV3);
  if (!spec) {
    return {
      permitido: false,
      motivo: `Proveedor fuera de catálogo nube permitido (${val.proveedorInferido}).`,
    };
  }
  return { permitido: true, proveedor: spec.proveedor, endpoint: val.urlNormalizada };
}

/**
 * Comprueba la presencia booleana de llaves API de los 5 proveedores oficiales de nube.
 * JAMÁS devuelve ni expone valores de llaves y declara explícitamente `sinGpuLocal: true`.
 */
export function detectarProveedoresNubeActivos(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ResumenProveedoresNubeV3 {
  const proveedores: ProveedorNubeEstadoV3[] = CATALOGO_CASAS_NUBE.map((spec) => {
    const valor = env[spec.variableEnv];
    const listo = typeof valor === "string" && valor.trim().length >= 8;
    return {
      proveedor: spec.proveedor,
      nombre: spec.nombre,
      variableEnv: spec.variableEnv,
      hostOficial: spec.hostOficial,
      modeloDefecto: spec.modeloDefecto,
      listo,
    };
  });

  const listos = proveedores.filter((p) => p.listo);
  const recomendacion =
    listos.length > 0
      ? `Streaming nube listo vía ${listos.map((p) => p.nombre).join(", ")} (0 GPU local)`
      : "Sin llaves nube configuradas; operando en modo determinista verificado en sandbox (0 GPU local)";

  return {
    ok: true,
    version: VERSION_STREAMING_NUBE_V3,
    sinGpuLocal: true,
    politicaHardware: "cero-gpu-local",
    proveedores,
    totalListos: listos.length,
    recomendacion,
  };
}

function extraerDeltaDeJsonSse(payload: unknown): {
  readonly texto: string;
  readonly fichasEntrada?: number;
  readonly fichasSalida?: number;
} {
  if (!payload || typeof payload !== "object") return { texto: "" };
  const obj = payload as Record<string, unknown>;
  let texto = "";
  let fichasEntrada: number | undefined;
  let fichasSalida: number | undefined;

  // 1. Formato OpenAI / DeepSeek / OpenRouter / Gemini OpenAI-compat SSE
  if (Array.isArray(obj.choices) && obj.choices.length > 0) {
    const c0 = obj.choices[0];
    if (c0 && typeof c0 === "object") {
      const reg = c0 as Record<string, unknown>;
      const delta = reg.delta as Record<string, unknown> | undefined;
      const msg = reg.message as Record<string, unknown> | undefined;
      if (delta && typeof delta.content === "string") {
        texto = delta.content;
      } else if (msg && typeof msg.content === "string") {
        texto = msg.content;
      } else if (typeof reg.text === "string") {
        texto = reg.text;
      }
    }
  }

  // 2. Formato Anthropic SSE (`content_block_delta` / respuesta completa `content[]`)
  if (!texto && obj.delta && typeof obj.delta === "object") {
    const d = obj.delta as Record<string, unknown>;
    if (typeof d.text === "string") texto = d.text;
  }
  if (!texto && Array.isArray(obj.content)) {
    texto = obj.content
      .map((b) =>
        b &&
        typeof b === "object" &&
        (b as Record<string, unknown>).type === "text" &&
        typeof (b as Record<string, unknown>).text === "string"
          ? ((b as Record<string, unknown>).text as string)
          : "",
      )
      .filter(Boolean)
      .join("");
  }

  // 3. Lectura de usage (OpenAI o Anthropic)
  const uObj =
    obj.usage && typeof obj.usage === "object"
      ? (obj.usage as Record<string, unknown>)
      : obj.message &&
          typeof obj.message === "object" &&
          (obj.message as Record<string, unknown>).usage &&
          typeof (obj.message as Record<string, unknown>).usage === "object"
        ? ((obj.message as Record<string, unknown>).usage as Record<string, unknown>)
        : null;
  if (uObj) {
    const inT =
      typeof uObj.prompt_tokens === "number"
        ? uObj.prompt_tokens
        : typeof uObj.input_tokens === "number"
          ? uObj.input_tokens
          : undefined;
    const outT =
      typeof uObj.completion_tokens === "number"
        ? uObj.completion_tokens
        : typeof uObj.output_tokens === "number"
          ? uObj.output_tokens
          : undefined;
    if (inT !== undefined && Number.isFinite(inT) && inT >= 0) fichasEntrada = Math.round(inT);
    if (outT !== undefined && Number.isFinite(outT) && outT >= 0) fichasSalida = Math.round(outT);
  }

  return { texto, fichasEntrada, fichasSalida };
}

const RE_CONTROLES_STREAM = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ANSI_STREAM = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_HEADER_AUTH_STREAM =
  /\b(?:authorization|x-api-key|api-key)\s*[:=]\s*(?:(?:bearer|basic)\s+)?[^\s,;}\]]+/gi;

function sanearVentanaStreamingSinTrim(
  texto: string,
  secretosOcultos: readonly (string | undefined)[],
): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI_STREAM, "")
    .replace(RE_CONTROLES_STREAM, "");

  for (const s of secretosOcultos) {
    if (typeof s === "string" && s.trim().length >= 4) {
      const clave = s.trim();
      if (limpio.includes(clave)) {
        limpio = limpio.split(clave).join("[SECRETO_REDACTADO]");
      }
      const codificada = encodeURIComponent(clave);
      if (codificada !== clave && limpio.includes(codificada)) {
        limpio = limpio.split(codificada).join("[SECRETO_REDACTADO]");
      }
    }
  }

  limpio = redactarSecretosPuenteCasas(limpio);
  limpio = limpio.replace(RE_HEADER_AUTH_STREAM, "[CABECERA_REDACTADA]");
  return limpio;
}

async function leerCuerpoAcotado(res: Response, maxBytes: number): Promise<string> {
  const limite = Math.max(64, Math.floor(maxBytes));
  if (!res.body || typeof res.body.getReader !== "function") {
    const txt = await res.text();
    return txt.length > limite ? txt.slice(0, limite) : txt;
  }
  const reader = res.body.getReader();
  const decoder = new StringDecoder("utf8");
  let bytesLeidos = 0;
  let salida = "";
  try {
    while (bytesLeidos < limite) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const restante = limite - bytesLeidos;
      if (value.byteLength >= restante) {
        salida += decoder.write(value.subarray(0, restante));
        bytesLeidos += restante;
        await reader.cancel().catch(() => {});
        break;
      }
      salida += decoder.write(value);
      bytesLeidos += value.byteLength;
    }
    salida += decoder.end();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignorar
    }
  }
  return salida;
}

async function leerRespuestaStreamingSegura(params: {
  readonly res: Response;
  readonly casa: ProveedorNubeStreamingV3;
  readonly modelo: string;
  readonly secretos: readonly (string | undefined)[];
  readonly onDelta: (textoSaneado: string, indice: number) => void;
}): Promise<{
  readonly textoCompleto: string;
  readonly fragmentos: number;
  readonly fichasEntrada?: number;
  readonly fichasSalida?: number;
}> {
  const { res, secretos, onDelta } = params;
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const esSse = contentType.includes("text/event-stream");

  // Cola deslizante EN CRUDO sin mutar: evita redacción parcial de prefijos (p. ej. `sk-ant-`/`sk-proj-`
  // partidos tras >=18 chars) que dejaría escapar el sufijo en el chunk siguiente.
  let maxLenSecreto = 0;
  for (const s of secretos) {
    if (typeof s === "string") {
      const clave = s.trim();
      const len = Math.max(clave.length, encodeURIComponent(clave).length);
      if (len > maxLenSecreto) maxLenSecreto = len;
    }
  }
  const margenCola = Math.max(256, maxLenSecreto + 32);
  const MAX_TOKEN_SIN_ESPACIOS = 4_096;
  const RE_PREFIJO_AUTH_COLGANTE =
    /(?:^|[\s,;{\["'])(?:(?:authorization|x-api-key|api-key)\s*[:=]\s*(?:(?:bearer|basic)\s*)?|(?:bearer|basic)\s+)$/i;

  const fragmentosEmitidosTexto: string[] = [];
  let colaCruda = "";
  let fragmentos = 0;
  let fichasEntrada: number | undefined;
  let fichasSalida: number | undefined;

  const emitirFragmentoSeguro = (crudo: string): void => {
    if (!crudo) return;
    colaCruda += crudo;
    if (colaCruda.length <= margenCola) {
      return;
    }

    let corte = colaCruda.length - margenCola;

    // Si hay un bloque PEM de llave privada abierto antes de `corte` sin su cierre `-----END`, retenerlo entero
    if (colaCruda.toUpperCase().includes("PRIVATE KEY")) {
      const prefijoCandidato = colaCruda.slice(0, corte);
      const reBegin = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/gi;
      let ultimoInicioPem = -1;
      let mBegin: RegExpExecArray | null;
      while ((mBegin = reBegin.exec(prefijoCandidato)) !== null) {
        ultimoInicioPem = mBegin.index;
      }
      if (ultimoInicioPem !== -1) {
        const tramoPem = prefijoCandidato.slice(ultimoInicioPem);
        if (!/-----END [A-Z0-9 ]*PRIVATE KEY-----/i.test(tramoPem)) {
          corte = ultimoInicioPem;
        }
      }
    }

    // Si `corte` cae dentro de un token sin espacios (\S), retroceder al último espacio para no partir un secreto
    if (corte > 0 && corte < colaCruda.length && /\S/.test(colaCruda[corte - 1]!) && /\S/.test(colaCruda[corte]!)) {
      let posEspacio = -1;
      const limiteBusqueda = Math.max(0, corte - MAX_TOKEN_SIN_ESPACIOS);
      for (let i = corte - 1; i >= limiteBusqueda; i--) {
        if (/\s/.test(colaCruda[i]!)) {
          posEspacio = i + 1;
          break;
        }
      }
      if (posEspacio > 0) {
        corte = posEspacio;
      } else if (corte < MAX_TOKEN_SIN_ESPACIOS) {
        // Todo el bloque hasta `corte` es un único token largo aún incompleto (< 4096 chars): esperar siguiente chunk
        return;
      }
    }

    // Si `corte` deja colgando un prefijo multipalabra de cabecera/esquema (`Authorization: Bearer `, `Bearer `),
    // retroceder para mantener cabecera + token juntos en `colaCruda`
    if (corte > 0) {
      const inicioVentana = Math.max(0, corte - 64);
      const colaPrefijo = colaCruda.slice(inicioVentana, corte);
      const mAuth = RE_PREFIJO_AUTH_COLGANTE.exec(colaPrefijo);
      if (mAuth && mAuth.index !== undefined) {
        const primerChar = mAuth[0]?.[0] ?? "";
        const ajusteDelimitador = /[\s,;{\["']/.test(primerChar) ? 1 : 0;
        corte = inicioVentana + mAuth.index + ajusteDelimitador;
      }
    }

    if (corte <= 0) return;
    const prefijoCrudo = colaCruda.slice(0, corte);
    colaCruda = colaCruda.slice(corte);
    const prefijoSeguro = sanearVentanaStreamingSinTrim(prefijoCrudo, secretos);
    if (prefijoSeguro.length > 0) {
      fragmentosEmitidosTexto.push(prefijoSeguro);
      fragmentos += 1;
      onDelta(prefijoSeguro, fragmentos);
    }
  };

  const vaciarColaSegura = (): void => {
    if (!colaCruda) return;
    const restoCrudo = colaCruda;
    colaCruda = "";
    const restoLimpio = sanearVentanaStreamingSinTrim(restoCrudo, secretos);
    if (restoLimpio.length > 0) {
      fragmentosEmitidosTexto.push(restoLimpio);
      fragmentos += 1;
      onDelta(restoLimpio, fragmentos);
    }
  };

  if (esSse && res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new StringDecoder("utf8");
    let bytesLeidos = 0;
    let pendiente = "";
    let terminado = false;
    try {
      while (!terminado && bytesLeidos < MAX_BYTES_STREAM_NUBE) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const restante = MAX_BYTES_STREAM_NUBE - bytesLeidos;
        const superaLimite = value.byteLength >= restante;
        const trozo = superaLimite ? value.subarray(0, restante) : value;
        bytesLeidos += trozo.byteLength;
        pendiente += decoder.write(trozo);

        let idxNl = pendiente.indexOf("\n");
        while (idxNl !== -1) {
          const linea = pendiente.slice(0, idxNl).trim();
          pendiente = pendiente.slice(idxNl + 1);
          if (linea.startsWith("data:")) {
            const dato = linea.slice(5).trim();
            if (dato === "[DONE]") {
              terminado = true;
              break;
            }
            if (dato.startsWith("{")) {
              try {
                const parsed = JSON.parse(dato) as unknown;
                const ext = extraerDeltaDeJsonSse(parsed);
                if (ext.fichasEntrada !== undefined) fichasEntrada = ext.fichasEntrada;
                if (ext.fichasSalida !== undefined) fichasSalida = ext.fichasSalida;
                if (ext.texto) emitirFragmentoSeguro(ext.texto);
              } catch {
                // línea SSE parcial/no-JSON ignorada con seguridad
              }
            }
          }
          idxNl = pendiente.indexOf("\n");
        }
        if (superaLimite || terminado) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
      const colaLinea = (pendiente + decoder.end()).trim();
      if (!terminado && colaLinea.startsWith("data:")) {
        const dato = colaLinea.slice(5).trim();
        if (dato && dato !== "[DONE]" && dato.startsWith("{")) {
          try {
            const ext = extraerDeltaDeJsonSse(JSON.parse(dato) as unknown);
            if (ext.fichasEntrada !== undefined) fichasEntrada = ext.fichasEntrada;
            if (ext.fichasSalida !== undefined) fichasSalida = ext.fichasSalida;
            if (ext.texto) emitirFragmentoSeguro(ext.texto);
          } catch {
            // ignorar
          }
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignorar
      }
    }

    vaciarColaSegura();
    const textoCompleto = sanearSalidaSinSecretos(fragmentosEmitidosTexto.join(""), secretos);
    return { textoCompleto, fragmentos, fichasEntrada, fichasSalida };
  }

  // Fallback no-SSE o respuesta JSON con lectura incremental estrictamente acotada a MAX_BYTES_STREAM_NUBE
  const textoCrudo = await leerCuerpoAcotado(res, MAX_BYTES_STREAM_NUBE);
  if (esSse) {
    for (const lineaRaw of textoCrudo.split(/\r?\n/)) {
      const linea = lineaRaw.trim();
      if (!linea.startsWith("data:")) continue;
      const dato = linea.slice(5).trim();
      if (dato === "[DONE]") break;
      if (dato.startsWith("{")) {
        try {
          const ext = extraerDeltaDeJsonSse(JSON.parse(dato) as unknown);
          if (ext.fichasEntrada !== undefined) fichasEntrada = ext.fichasEntrada;
          if (ext.fichasSalida !== undefined) fichasSalida = ext.fichasSalida;
          if (ext.texto) emitirFragmentoSeguro(ext.texto);
        } catch {
          // ignorar
        }
      }
    }
    vaciarColaSegura();
    return {
      textoCompleto: sanearSalidaSinSecretos(fragmentosEmitidosTexto.join(""), secretos),
      fragmentos,
      fichasEntrada,
      fichasSalida,
    };
  }

  try {
    const ext = extraerDeltaDeJsonSse(JSON.parse(textoCrudo) as unknown);
    if (ext.fichasEntrada !== undefined) fichasEntrada = ext.fichasEntrada;
    if (ext.fichasSalida !== undefined) fichasSalida = ext.fichasSalida;
    if (ext.texto) emitirFragmentoSeguro(ext.texto);
  } catch {
    // JSON malformado -> texto vacío
  }
  vaciarColaSegura();
  return {
    textoCompleto: sanearSalidaSinSecretos(fragmentosEmitidosTexto.join(""), secretos),
    fragmentos,
    fichasEntrada,
    fichasSalida,
  };
}

/**
 * Ejecuta streaming multi-casa en la nube con política estricta `sinGpuLocal: true`,
 * failover automático ante `429`/`5xx`/timeout, redacción de llaves en cada fragmento,
 * degradación honesta verificada en sandbox cuando no hay llaves y recibo `sha256Rust`.
 */
export async function ejecutarStreamingNubeVerificado(
  req: SolicitudStreamingNubeV3,
  deps: DependenciasStreamingNubeV3 = {},
): Promise<ResultadoStreamingNubeV3> {
  const ahoraDate = deps.ahora ?? (() => new Date());
  const t0 = ahoraDate().getTime();
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  const secretosOcultos: (string | undefined)[] = [
    deps.tokenOculto,
    ...(Array.isArray(deps.tokensOcultos) ? deps.tokensOcultos : []),
    req.tokenOculto,
    ...(Array.isArray(req.tokensOcultos) ? req.tokensOcultos : []),
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENAI_API_KEY,
    env.OPENROUTER_API_KEY,
    req.apiKeys?.anthropic,
    req.apiKeys?.google,
    req.apiKeys?.deepseek,
    req.apiKeys?.openai,
    req.apiKeys?.openrouter,
  ];

  const emitir = (ev: Omit<EventoStreamingNubeV3, "marcaTiempoIso">): void => {
    deps.onEvento?.({
      ...ev,
      marcaTiempoIso: ahoraDate().toISOString(),
    });
  };

  const construirBloqueoPolitica = async (motivo: string): Promise<ResultadoStreamingNubeV3> => {
    const motivoLimpio = sanearSalidaSinSecretos(motivo, secretosOcultos);
    const sello = await sha256Rust(
      canonico({
        version: VERSION_STREAMING_NUBE_V3,
        ok: false,
        modo: "bloqueado-politica",
        motivo: motivoLimpio,
      }),
      deps.opcionesRust,
    );
    emitir({ tipo: "fin", casa: "bloqueado", motivo: motivoLimpio });
    return {
      ok: false,
      version: VERSION_STREAMING_NUBE_V3,
      sinGpuLocal: true,
      modo: "bloqueado-politica",
      casaGanadora: "bloqueado",
      modeloUsado: "ninguno",
      textoCompleto: "",
      fragmentosEmitidos: 0,
      huboFailover: false,
      intentos: [],
      fichasEntrada: 0,
      fichasSalida: 0,
      costeUsd: 0,
      duracionTotalMs: Math.max(1, ahoraDate().getTime() - t0),
      reciboSha256: sello.sha256,
      error: motivoLimpio,
    };
  };

  const promptLimpio = sanearSalidaSinSecretos(
    String(req.prompt ?? "").slice(0, MAX_CHARS_PROMPT_STREAM_NUBE),
    secretosOcultos,
  );
  if (!promptLimpio) {
    return construirBloqueoPolitica("El prompt no puede estar vacío.");
  }

  // 1. Validación fail-closed estricta de política cero GPU local en parámetros explícitos
  let endpointCustomValidado: { readonly proveedor: ProveedorNubeStreamingV3; readonly endpoint: string } | null = null;
  if (req.endpointPersonalizado) {
    const val = validarDestinoNubeSinGpuLocal(req.endpointPersonalizado);
    if (!val.permitido) {
      return construirBloqueoPolitica(val.motivo);
    }
    endpointCustomValidado = { proveedor: val.proveedor, endpoint: val.endpoint };
  }

  if (req.casaPreferida) {
    const val = validarDestinoNubeSinGpuLocal(req.casaPreferida);
    if (!val.permitido) {
      return construirBloqueoPolitica(val.motivo);
    }
  }

  if (Array.isArray(req.casasOrden)) {
    for (const c of req.casasOrden) {
      const val = validarDestinoNubeSinGpuLocal(c);
      if (!val.permitido) {
        return construirBloqueoPolitica(val.motivo);
      }
    }
  }

  // 2. Construir orden priorizado de casas de nube que tengan llave API válida
  const ordenBase: ProveedorNubeStreamingV3[] = [];
  const agregarSiValida = (raw: string | undefined): void => {
    if (!raw) return;
    const val = validarDestinoNubeSinGpuLocal(raw);
    if (val.permitido && !ordenBase.includes(val.proveedor)) {
      ordenBase.push(val.proveedor);
    }
  };

  if (endpointCustomValidado) agregarSiValida(endpointCustomValidado.proveedor);
  agregarSiValida(req.casaPreferida);
  if (Array.isArray(req.casasOrden)) {
    for (const c of req.casasOrden) agregarSiValida(c);
  }
  for (const p of PROVEEDORES_NUBE_STREAMING_V3) {
    agregarSiValida(p);
  }

  const obtenerLlaveCasa = (prov: ProveedorNubeStreamingV3): string | null => {
    const deReq = req.apiKeys?.[prov];
    if (typeof deReq === "string" && deReq.trim().length >= 8) return deReq.trim();
    const spec = MAPA_CASAS_NUBE.get(prov)!;
    const deEnv = env[spec.variableEnv];
    if (typeof deEnv === "string" && deEnv.trim().length >= 8) return deEnv.trim();
    return null;
  };

  const casasListas = ordenBase
    .map((prov) => ({
      spec: MAPA_CASAS_NUBE.get(prov)!,
      apiKey: obtenerLlaveCasa(prov),
    }))
    .filter(
      (item): item is { readonly spec: EspecificacionCasaNube; readonly apiKey: string } =>
        item.apiKey !== null,
    );

  const timeoutCrudo =
    typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
      ? req.timeoutMs
      : TIMEOUT_DEFECTO_STREAM_NUBE_MS;
  const timeoutMs = Math.max(200, Math.min(TIMEOUT_MAX_ADAPTADOR_MS, Math.floor(timeoutCrudo)));
  const temperatura =
    typeof req.temperatura === "number" && Number.isFinite(req.temperatura)
      ? Math.max(0, Math.min(1.5, req.temperatura))
      : 0.2;
  const maxTokens =
    typeof req.maxTokens === "number" && Number.isFinite(req.maxTokens)
      ? Math.max(32, Math.min(4096, Math.floor(req.maxTokens)))
      : 1024;
  const sistemaLimpio =
    typeof req.sistema === "string" && req.sistema.trim().length > 0
      ? sanearSalidaSinSecretos(req.sistema.trim().slice(0, 4000), secretosOcultos)
      : "Eres Esme operando en streaming multi-casa verificado (política cero GPU local).";

  const intentos: IntentoCasaStreamingNubeV3[] = [];

  // 3. Ejecutar streaming HTTPS oficial con failover automático ante 429 / 5xx / timeout / red
  if (casasListas.length > 0 && typeof fetchImpl === "function") {
    for (let idx = 0; idx < casasListas.length; idx++) {
      const { spec, apiKey } = casasListas[idx]!;
      const tCasa = ahoraDate().getTime();
      const modelo = req.modeloPorCasa?.[spec.proveedor]?.trim() || spec.modeloDefecto;
      const urlDestino =
        endpointCustomValidado && endpointCustomValidado.proveedor === spec.proveedor
          ? endpointCustomValidado.endpoint
          : spec.endpoint;

      const valFinal = validarDestinoNubeSinGpuLocal(urlDestino);
      if (!valFinal.permitido) {
        intentos.push({
          casa: spec.proveedor,
          modelo,
          ok: false,
          fragmentos: 0,
          fichasEntrada: 0,
          fichasSalida: 0,
          costeUsd: 0,
          duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
          motivo: valFinal.motivo,
        });
        continue;
      }

      // Validación DNS anti-rebinding: activa por defecto en tráfico real (`!deps.fetchImpl`) o si se inyecta `resolverDns` / `usarDnsSistema`
      const resolverDnsEfectivo: ((hostname: string) => Promise<readonly string[]>) | null =
        deps.resolverDns
          ? deps.resolverDns
          : !deps.fetchImpl || deps.usarDnsSistema === true
            ? async (hostname: string): Promise<readonly string[]> => {
                const regs = await dnsLookup(hostname, { all: true });
                return regs.map((r) => r.address);
              }
            : null;

      if (resolverDnsEfectivo) {
        try {
          const ips = await resolverDnsEfectivo(spec.hostOficial);
          const ipInvalida =
            !Array.isArray(ips) ||
            ips.length === 0 ||
            ips.some((ip) => isIP(ip) === 0 || Boolean(motivoIpPrivadaOReservada(ip)));
          if (ipInvalida) {
            const mot = "Anti-SSRF: resolución DNS inválida o privada para host de nube.";
            intentos.push({
              casa: spec.proveedor,
              modelo,
              ok: false,
              fragmentos: 0,
              fichasEntrada: 0,
              fichasSalida: 0,
              costeUsd: 0,
              duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
              motivo: mot,
            });
            emitir({ tipo: "failover", casa: spec.proveedor, modelo, motivo: mot });
            continue;
          }
        } catch {
          const mot = "Anti-SSRF: fallo al resolver DNS de host oficial.";
          intentos.push({
            casa: spec.proveedor,
            modelo,
            ok: false,
            fragmentos: 0,
            fichasEntrada: 0,
            fichasSalida: 0,
            costeUsd: 0,
            duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
            motivo: mot,
          });
          emitir({ tipo: "failover", casa: spec.proveedor, modelo, motivo: mot });
          continue;
        }
      }

      emitir({ tipo: "inicio_casa", casa: spec.proveedor, modelo });

      const esAnthropic = spec.proveedor === "anthropic";
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "text/event-stream, application/json",
      };
      let bodyJson: Record<string, unknown>;
      if (esAnthropic) {
        headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
        bodyJson = {
          model: modelo,
          max_tokens: maxTokens,
          temperature: temperatura,
          system: sistemaLimpio,
          messages: [{ role: "user", content: promptLimpio }],
          stream: true,
        };
      } else {
        headers.Authorization = `Bearer ${apiKey}`;
        bodyJson = {
          model: modelo,
          messages: [
            { role: "system", content: sistemaLimpio },
            { role: "user", content: promptLimpio },
          ],
          temperature: temperatura,
          max_tokens: maxTokens,
          stream: true,
        };
      }

      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (req.signal) {
        if (req.signal.aborted) {
          return construirBloqueoPolitica("Solicitud abortada por AbortSignal.");
        }
        req.signal.addEventListener("abort", onAbort, { once: true });
      }
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetchImpl(urlDestino, {
          method: "POST",
          headers,
          body: JSON.stringify(bodyJson),
          redirect: "manual",
          signal: controller.signal,
        });

        // Rechazo estricto de redirecciones HTTP (anti-SSRF) cancelando el cuerpo sin consumirlo
        if (res.status >= 300 && res.status < 400) {
          await res.body?.cancel().catch(() => {});
          const mot = `Redirección HTTP ${res.status} bloqueada por política anti-SSRF.`;
          intentos.push({
            casa: spec.proveedor,
            modelo,
            ok: false,
            estadoHttp: res.status,
            fragmentos: 0,
            fichasEntrada: 0,
            fichasSalida: 0,
            costeUsd: 0,
            duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
            motivo: mot,
          });
          emitir({ tipo: "failover", casa: spec.proveedor, modelo, estadoHttp: res.status, motivo: mot });
          continue;
        }

        if (!res.ok) {
          const cuerpoErrCrudo = await leerCuerpoAcotado(res, 4096);
          const cuerpoErr = sanearSalidaSinSecretos(cuerpoErrCrudo, secretosOcultos).slice(0, 180);
          const mot = `HTTP ${res.status} en ${spec.proveedor}${cuerpoErr ? `: ${cuerpoErr}` : ""}`;
          intentos.push({
            casa: spec.proveedor,
            modelo,
            ok: false,
            estadoHttp: res.status,
            fragmentos: 0,
            fichasEntrada: 0,
            fichasSalida: 0,
            costeUsd: 0,
            duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
            motivo: mot,
          });
          emitir({ tipo: "failover", casa: spec.proveedor, modelo, estadoHttp: res.status, motivo: mot });
          continue;
        }

        const streamRes = await leerRespuestaStreamingSegura({
          res,
          casa: spec.proveedor,
          modelo,
          secretos: secretosOcultos,
          onDelta: (textoSaneado, indice) => {
            emitir({
              tipo: "delta",
              casa: spec.proveedor,
              modelo,
              texto: textoSaneado,
              indiceFragmento: indice,
            });
          },
        });

        if (!streamRes.textoCompleto) {
          const mot = `Respuesta vacía en streaming de ${spec.proveedor}.`;
          intentos.push({
            casa: spec.proveedor,
            modelo,
            ok: false,
            estadoHttp: res.status,
            fragmentos: 0,
            fichasEntrada: 0,
            fichasSalida: 0,
            costeUsd: 0,
            duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
            motivo: mot,
          });
          emitir({ tipo: "failover", casa: spec.proveedor, modelo, motivo: mot });
          continue;
        }

        const fichasIn =
          streamRes.fichasEntrada ?? estimarFichasTexto(`${sistemaLimpio}\n${promptLimpio}`);
        const fichasOut = streamRes.fichasSalida ?? estimarFichasTexto(streamRes.textoCompleto);
        const costeUsd = estimarCosteModeloUsd(spec.proveedor, modelo, fichasIn, fichasOut);
        const durCasa = Math.max(1, ahoraDate().getTime() - tCasa);

        intentos.push({
          casa: spec.proveedor,
          modelo,
          ok: true,
          estadoHttp: res.status,
          fragmentos: streamRes.fragmentos,
          fichasEntrada: fichasIn,
          fichasSalida: fichasOut,
          costeUsd,
          duracionMs: durCasa,
        });

        const huboFailover = idx > 0;
        const sello = await sha256Rust(
          canonico({
            version: VERSION_STREAMING_NUBE_V3,
            ok: true,
            modo: "streaming-nube",
            casa: spec.proveedor,
            modelo,
            textoCompleto: streamRes.textoCompleto,
            costeUsd,
            intentos: intentos.map((it) => ({ casa: it.casa, ok: it.ok, estadoHttp: it.estadoHttp })),
          }),
          deps.opcionesRust,
        );

        emitir({
          tipo: "fin",
          casa: spec.proveedor,
          modelo,
          motivo: huboFailover
            ? `Completado tras failover automático a ${spec.proveedor}.`
            : `Completado en streaming directo vía ${spec.proveedor}.`,
        });

        return {
          ok: true,
          version: VERSION_STREAMING_NUBE_V3,
          sinGpuLocal: true,
          modo: "streaming-nube",
          casaGanadora: spec.proveedor,
          modeloUsado: modelo,
          textoCompleto: streamRes.textoCompleto,
          fragmentosEmitidos: streamRes.fragmentos,
          huboFailover,
          intentos,
          fichasEntrada: fichasIn,
          fichasSalida: fichasOut,
          costeUsd: redondearUsd6(costeUsd),
          duracionTotalMs: Math.max(1, ahoraDate().getTime() - t0),
          reciboSha256: sello.sha256,
        };
      } catch (err) {
        const esTimeout = controller.signal.aborted;
        const msg = sanearSalidaSinSecretos(
          esTimeout
            ? `Timeout agotado (${timeoutMs} ms) en ${spec.proveedor}.`
            : err instanceof Error
              ? err.message
              : String(err),
          secretosOcultos,
        );
        intentos.push({
          casa: spec.proveedor,
          modelo,
          ok: false,
          fragmentos: 0,
          fichasEntrada: 0,
          fichasSalida: 0,
          costeUsd: 0,
          duracionMs: Math.max(1, ahoraDate().getTime() - tCasa),
          motivo: msg,
        });
        emitir({ tipo: "failover", casa: spec.proveedor, modelo, motivo: msg });
      } finally {
        clearTimeout(timer);
        if (req.signal) req.signal.removeEventListener("abort", onAbort);
      }
    }
  }

  // 4. Degradación honesta determinista verificada en Sandbox (0 llaves nube o todas fallaron; 0 sondeos locales)
  const motivoDeg =
    casasListas.length === 0
      ? "Sin llaves API de nube configuradas; degradando honestamente a ejecución determinista verificada en sandbox ($0 · 0 GPU local)."
      : "Todas las casas de nube configuradas fallaron; degradando honestamente a verificación determinista en sandbox ($0 · 0 GPU local).";

  emitir({ tipo: "degradacion", casa: "sandbox-verificado", motivo: motivoDeg });

  const resEsc = await ejecutarEscaleraVerificada(
    {
      pregunta: promptLimpio,
      permitirNube: false,
      timeoutMs: Math.min(2000, timeoutMs),
    },
    {
      playbookAce: deps.playbookAce,
      motoresHost: MOTORES_LOCALES_APAGADOS,
      env: {},
      tokenOculto: deps.tokenOculto,
      ahora: ahoraDate,
    },
  );

  const textoDeg = sanearSalidaSinSecretos(
    `> **Modo degradado verificado (0 GPU local · $0.0000):** ${motivoDeg}\n\n${resEsc.respuestaMarkdown}`,
    secretosOcultos,
  );

  // Emitir respuesta degradada en fragmentos limpios para uniformidad del stream
  const lineas = textoDeg.split("\n");
  let fragCount = 0;
  for (let i = 0; i < lineas.length; i += 4) {
    const bloque = lineas.slice(i, i + 4).join("\n") + (i + 4 < lineas.length ? "\n" : "");
    if (!bloque) continue;
    fragCount += 1;
    emitir({
      tipo: "delta",
      casa: "sandbox-verificado",
      modelo: resEsc.nombrePeldanoGanador,
      texto: bloque,
      indiceFragmento: fragCount,
    });
  }

  const fichasIn = estimarFichasTexto(promptLimpio);
  const fichasOut = estimarFichasTexto(textoDeg);
  const selloDeg = await sha256Rust(
    canonico({
      version: VERSION_STREAMING_NUBE_V3,
      ok: resEsc.ok,
      modo: "degradacion-sandbox-verificada",
      textoCompleto: textoDeg,
      intentos: intentos.map((it) => ({ casa: it.casa, ok: it.ok, estadoHttp: it.estadoHttp })),
      escaleraSha256: resEsc.reciboSha256,
    }),
    deps.opcionesRust,
  );

  emitir({
    tipo: "fin",
    casa: "sandbox-verificado",
    modelo: resEsc.nombrePeldanoGanador,
    motivo: motivoDeg,
  });

  return {
    ok: resEsc.ok,
    version: VERSION_STREAMING_NUBE_V3,
    sinGpuLocal: true,
    modo: "degradacion-sandbox-verificada",
    casaGanadora: "sandbox-verificado",
    modeloUsado: resEsc.nombrePeldanoGanador,
    textoCompleto: textoDeg,
    fragmentosEmitidos: fragCount,
    huboFailover: intentos.length > 0,
    intentos,
    fichasEntrada: fichasIn,
    fichasSalida: fichasOut,
    costeUsd: 0,
    duracionTotalMs: Math.max(1, ahoraDate().getTime() - t0),
    reciboSha256: selloDeg.sha256,
  };
}

// Ronda 27 (v3.27.0) — Adaptador OpenAI-Compatible Local y Nube (ligero, tipado, fail-closed).
// Garantías de seguridad:
//  - Anti-SSRF estricto:
//      * Motores locales: exige literalmente `http://127.0.0.1:<puerto>` o `http://localhost:<puerto>`
//        únicamente en puertos permitidos (`11434`, `8080`, `1234`, `8000`).
//      * Nube oficial: exige `https:` (puerto 443 implícito o explícito) exclusivamente sobre lista blanca
//        exacta (`api.openai.com`, `api.deepseek.com`, `openrouter.ai`, `api.anthropic.com`,
//        `generativelanguage.googleapis.com`) y requiere API key explícita antes de abrir red.
//      * Bloquea credenciales incrustadas en URL, puertos no permitidos, IPs privadas/metadata
//        (`169.254.169.254`, RFC1918, CGNAT, loopback no autorizado), DNS rebinding (si `resolverDns`
//        está inyectado) y redirecciones HTTP (`redirect: "manual"`, rechazo 3xx).
//  - Cero fugas de secretos: jamás registra, devuelve ni incluye headers `Authorization` / `x-api-key`
//    ni el valor de la clave en textos, metadatos o mensajes de error.
//  - Timeout estricto acotado (`<= 8000 ms`) y tope de lectura de respuesta (`<= 256 KiB`).

import { isIP } from "node:net";
import { motivoIpPrivadaOReservada } from "../investigacion/deep-research.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";

export const VERSION_ADAPTADOR_OPENAI_V3 = "3.28.0" as const;
export const TIMEOUT_MIN_ADAPTADOR_MS = 100;
export const TIMEOUT_DEFECTO_ADAPTADOR_MS = 5_000;
export const TIMEOUT_MAX_ADAPTADOR_MS = 8_000;
export const MAX_BYTES_RESPUESTA_MODELO = 256 * 1024;
export const MAX_CHARS_PROMPT_ADAPTADOR = 32_000;

export const PUERTOS_LOCALES_PERMITIDOS = [11434, 8080, 1234, 8000] as const;
const CONJUNTO_PUERTOS_LOCALES = new Set<number>(PUERTOS_LOCALES_PERMITIDOS);

export const HOSTS_NUBE_OFICIALES = [
  "api.openai.com",
  "api.deepseek.com",
  "openrouter.ai",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
] as const;
const CONJUNTO_HOSTS_NUBE = new Set<string>(HOSTS_NUBE_OFICIALES);

export type ProveedorCompatibleV3 =
  | "ollama"
  | "llamacpp"
  | "lmstudio"
  | "local-openai"
  | "openai"
  | "deepseek"
  | "openrouter"
  | "anthropic"
  | "google";

export const ENDPOINTS_LOCALES_ESTANDAR = {
  ollama: "http://127.0.0.1:11434/v1/chat/completions",
  llamacpp: "http://127.0.0.1:8080/v1/chat/completions",
  lmstudio: "http://127.0.0.1:1234/v1/chat/completions",
  "local-openai": "http://127.0.0.1:8000/v1/chat/completions",
} as const;

export const ENDPOINTS_NUBE_ESTANDAR = {
  openai: "https://api.openai.com/v1/chat/completions",
  deepseek: "https://api.deepseek.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
  google: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
} as const;

const ENV_POR_PROVEEDOR_NUBE: Readonly<Record<string, string>> = {
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GEMINI_API_KEY",
};

export interface MensajeChatCompatibleV3 {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface SolicitudModeloCompatibleV3 {
  readonly endpoint?: string;
  readonly proveedor?: ProveedorCompatibleV3;
  readonly modelo: string;
  readonly mensajes?: readonly MensajeChatCompatibleV3[];
  readonly prompt?: string;
  readonly sistema?: string;
  readonly temperatura?: number;
  readonly maxTokens?: number;
  readonly apiKey?: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface DependenciasModeloCompatibleV3 {
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly resolverDns?: (hostname: string) => Promise<readonly string[]>;
  readonly ahora?: () => number;
}

export interface RespuestaModeloCompatibleV3 {
  readonly ok: boolean;
  readonly proveedor: ProveedorCompatibleV3 | "bloqueado" | "desconocido";
  readonly modelo: string;
  readonly texto: string;
  readonly fichasEntrada: number;
  readonly fichasSalida: number;
  readonly costeUsd: number;
  readonly duracionMs: number;
  readonly error?: string;
}

export type ResultadoValidacionEndpointV3 =
  | {
      readonly permitida: true;
      readonly ambito: "local" | "nube";
      readonly proveedorInferido: ProveedorCompatibleV3;
      readonly urlNormalizada: string;
      readonly host: string;
      readonly puerto: number;
    }
  | {
      readonly permitida: false;
      readonly motivo: string;
    };

const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_HEADER_AUTH = /\b(?:authorization|x-api-key|api-key)\s*[:=]\s*(?:(?:bearer|basic)\s+)?[^\s,;}\]]+/gi;
const RE_KEY_QUERY = /[?&](?:key|api_key|apikey|token|access_token|secret)=/i;

function redondearUsd6(valor: number): number {
  if (!Number.isFinite(valor) || valor <= 0) return 0;
  return Math.round(valor * 1_000_000) / 1_000_000;
}

export function sanearSalidaSinSecretos(
  texto: string,
  secretosOcultos: readonly (string | undefined)[] = [],
): string {
  let limpio = String(texto ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES, "");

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
  limpio = limpio.replace(RE_HEADER_AUTH, "[CABECERA_REDACTADA]");
  return limpio.trim();
}

function inferirProveedorLocalPorPuerto(puerto: number): ProveedorCompatibleV3 {
  if (puerto === 11434) return "ollama";
  if (puerto === 8080) return "llamacpp";
  if (puerto === 1234) return "lmstudio";
  return "local-openai";
}

function inferirProveedorNubePorHost(host: string): ProveedorCompatibleV3 {
  switch (host) {
    case "api.openai.com":
      return "openai";
    case "api.deepseek.com":
      return "deepseek";
    case "openrouter.ai":
      return "openrouter";
    case "api.anthropic.com":
      return "anthropic";
    case "generativelanguage.googleapis.com":
      return "google";
    default:
      return "openai";
  }
}

/**
 * Valida estrictamente (fail-closed) una URL destino para el adaptador OpenAI-compatible.
 * - Local: exclusivamente `http://127.0.0.1:<puerto>` o `http://localhost:<puerto>` con puerto en `{11434, 8080, 1234, 8000}`.
 * - Nube: exclusivamente `https://` (puerto 443) hacia hosts exactos de `HOSTS_NUBE_OFICIALES`.
 */
export function validarEndpointModeloCompatible(urlCruda: string): ResultadoValidacionEndpointV3 {
  if (typeof urlCruda !== "string") {
    return { permitida: false, motivo: "Endpoint inválido: debe ser una cadena de texto." };
  }
  const limpia = urlCruda.trim();
  if (!limpia || limpia.length > 512) {
    return { permitida: false, motivo: "Endpoint vacío o demasiado largo." };
  }
  if (/[\x00-\x1f\x7f\s\\]/.test(limpia)) {
    return { permitida: false, motivo: "Endpoint bloqueado por caracteres prohibidos o barra invertida." };
  }

  // Extraer autoridad cruda para impedir formas ambiguas (p. ej. `127.1`, octal `0177.0.0.1`, hex `0x7f000001`).
  const matchAutoridad = /^(https?):\/\/([^/?#]+)(.*)$/i.exec(limpia);
  if (!matchAutoridad?.[1] || !matchAutoridad[2]) {
    return { permitida: false, motivo: "Endpoint bloqueado por esquema o autoridad inválida (solo http local o https oficial)." };
  }
  const esquemaCrudo = matchAutoridad[1].toLowerCase();
  const autoridadCruda = matchAutoridad[2];
  if (autoridadCruda.includes("@")) {
    return { permitida: false, motivo: "Endpoint bloqueado: no se permiten credenciales incrustadas en la URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(limpia);
  } catch {
    return { permitida: false, motivo: "Endpoint malformado." };
  }

  if (parsed.username || parsed.password) {
    return { permitida: false, motivo: "Endpoint bloqueado: credenciales embebidas prohibidas." };
  }
  if (parsed.hash) {
    return { permitida: false, motivo: "Endpoint bloqueado: fragmentos de URL no permitidos." };
  }
  if (RE_KEY_QUERY.test(parsed.search)) {
    return { permitida: false, motivo: "Endpoint bloqueado: prohibido transportar claves API en la query string." };
  }
  if (parsed.pathname.includes("..") || /%2e/i.test(limpia) || /%2f/i.test(limpia)) {
    return { permitida: false, motivo: "Endpoint bloqueado: recorrido de ruta '..' o separador codificado prohibido." };
  }

  const hostCrudoSinPuerto = autoridadCruda.split(":")[0]?.toLowerCase() ?? "";
  const hostname = parsed.hostname.toLowerCase();

  // Rama 1: Motores locales en loopback permitido
  if (esquemaCrudo === "http") {
    if (!/^(?:127\.0\.0\.1|localhost):(11434|8080|1234|8000)$/i.test(autoridadCruda)) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: HTTP solo permitido para 127.0.0.1 o localhost en puertos permitidos (${PUERTOS_LOCALES_PERMITIDOS.join(", ")}); recibido: ${hostname || "vacío"}${parsed.port ? `:${parsed.port}` : ""}.`,
      };
    }

    if (
      (hostCrudoSinPuerto !== "127.0.0.1" && hostCrudoSinPuerto !== "localhost") ||
      (hostname !== "127.0.0.1" && hostname !== "localhost")
    ) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: host local no permitido (${hostname || "vacío"}).`,
      };
    }

    const puerto = Number(parsed.port);
    if (!Number.isInteger(puerto) || !CONJUNTO_PUERTOS_LOCALES.has(puerto)) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: puerto local no permitido (${parsed.port}). Permitidos: ${PUERTOS_LOCALES_PERMITIDOS.join(", ")}.`,
      };
    }

    const ruta = parsed.pathname || "/";
    if (!ruta.startsWith("/v1/") && !ruta.startsWith("/api/") && ruta !== "/completion") {
      return {
        permitida: false,
        motivo: `Anti-SSRF: ruta local fuera de API OpenAI/Ollama permitida (${ruta}).`,
      };
    }

    return {
      permitida: true,
      ambito: "local",
      proveedorInferido: inferirProveedorLocalPorPuerto(puerto),
      urlNormalizada: parsed.toString(),
      host: hostname,
      puerto,
    };
  }

  // Rama 2: Nube oficial sobre HTTPS estricto
  if (esquemaCrudo === "https") {
    if (!/^[a-z0-9.-]+(?::443)?$/i.test(autoridadCruda) || (parsed.port && parsed.port !== "443")) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: autoridad o puerto HTTPS no permitido (${parsed.port || autoridadCruda}); solo puerto 443 permitido para nube oficial.`,
      };
    }
    // Bloquear sufijo de punto final (p. ej. `api.openai.com.`) o cualquier host fuera de lista blanca exacta
    if (hostCrudoSinPuerto !== hostname || !CONJUNTO_HOSTS_NUBE.has(hostname)) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: host de nube fuera de lista blanca oficial (${hostname || "desconocido"}).`,
      };
    }

    const rutaNube = parsed.pathname || "/";
    if (
      !rutaNube.startsWith("/v1/") &&
      !rutaNube.startsWith("/api/v1/") &&
      !rutaNube.startsWith("/v1beta/")
    ) {
      return {
        permitida: false,
        motivo: `Anti-SSRF: ruta de nube fuera de API oficial permitida (${rutaNube}).`,
      };
    }

    return {
      permitida: true,
      ambito: "nube",
      proveedorInferido: inferirProveedorNubePorHost(hostname),
      urlNormalizada: parsed.toString(),
      host: hostname,
      puerto: 443,
    };
  }

  return {
    permitida: false,
    motivo: `Anti-SSRF: esquema no permitido (${parsed.protocol}).`,
  };
}

export function estimarFichasTexto(texto: string): number {
  const longitud = String(texto ?? "").trim().length;
  if (longitud === 0) return 0;
  return Math.max(1, Math.ceil(longitud / 4));
}

export function estimarCosteModeloUsd(
  proveedor: ProveedorCompatibleV3,
  modelo: string,
  fichasEntrada: number,
  fichasSalida: number,
): number {
  if (
    proveedor === "ollama" ||
    proveedor === "llamacpp" ||
    proveedor === "lmstudio" ||
    proveedor === "local-openai"
  ) {
    return 0;
  }

  const m = modelo.toLowerCase();
  // Tarifas por millón de fichas (USD) aproximadas y conservadoras
  let usdPorMillonEntrada = 2.5;
  let usdPorMillonSalida = 10.0;

  if (proveedor === "deepseek" || m.includes("deepseek")) {
    usdPorMillonEntrada = 0.27;
    usdPorMillonSalida = 1.1;
  } else if (m.includes("flash") || m.includes("mini") || m.includes("nano") || m.includes("haiku")) {
    usdPorMillonEntrada = 0.25;
    usdPorMillonSalida = 1.0;
  } else if (proveedor === "anthropic" || m.includes("claude")) {
    usdPorMillonEntrada = 3.0;
    usdPorMillonSalida = 15.0;
  } else if (proveedor === "openai" || m.includes("gpt") || m.includes("o3") || m.includes("o4")) {
    usdPorMillonEntrada = 2.5;
    usdPorMillonSalida = 10.0;
  } else if (proveedor === "google" || m.includes("gemini")) {
    usdPorMillonEntrada = 1.25;
    usdPorMillonSalida = 5.0;
  } else if (proveedor === "openrouter") {
    usdPorMillonEntrada = 0.8;
    usdPorMillonSalida = 2.4;
  }

  const coste =
    (Math.max(0, fichasEntrada) * usdPorMillonEntrada +
      Math.max(0, fichasSalida) * usdPorMillonSalida) /
    1_000_000;
  return redondearUsd6(coste);
}

function resolverEndpointDesdeSolicitud(req: SolicitudModeloCompatibleV3): string | null {
  if (typeof req.endpoint === "string" && req.endpoint.trim().length > 0) {
    return req.endpoint.trim();
  }
  if (!req.proveedor) return null;
  if (req.proveedor in ENDPOINTS_LOCALES_ESTANDAR) {
    return ENDPOINTS_LOCALES_ESTANDAR[req.proveedor as keyof typeof ENDPOINTS_LOCALES_ESTANDAR];
  }
  if (req.proveedor in ENDPOINTS_NUBE_ESTANDAR) {
    return ENDPOINTS_NUBE_ESTANDAR[req.proveedor as keyof typeof ENDPOINTS_NUBE_ESTANDAR];
  }
  return null;
}

function construirMensajesNormalizados(req: SolicitudModeloCompatibleV3): MensajeChatCompatibleV3[] {
  const salida: MensajeChatCompatibleV3[] = [];
  if (typeof req.sistema === "string" && req.sistema.trim().length > 0) {
    salida.push({
      role: "system",
      content: req.sistema.trim().slice(0, MAX_CHARS_PROMPT_ADAPTADOR),
    });
  }
  if (Array.isArray(req.mensajes) && req.mensajes.length > 0) {
    for (const m of req.mensajes.slice(0, 24)) {
      if (!m || typeof m.content !== "string") continue;
      if (m.role !== "system" && m.role !== "user" && m.role !== "assistant") continue;
      const contenido = m.content.trim().slice(0, MAX_CHARS_PROMPT_ADAPTADOR);
      if (contenido.length > 0) {
        salida.push({ role: m.role, content: contenido });
      }
    }
  } else if (typeof req.prompt === "string" && req.prompt.trim().length > 0) {
    salida.push({
      role: "user",
      content: req.prompt.trim().slice(0, MAX_CHARS_PROMPT_ADAPTADOR),
    });
  }
  return salida;
}

async function leerTextoAcotado(res: Response, maxBytes: number): Promise<string> {
  if (!res.body || typeof res.body.getReader !== "function") {
    const txt = await res.text();
    return txt.length > maxBytes ? txt.slice(0, maxBytes) : txt;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const restante = maxBytes - total;
      if (restante <= 0) {
        try {
          await reader.cancel();
        } catch {
          // ignorar cancelación
        }
        break;
      }
      if (value.byteLength > restante) {
        chunks.push(value.subarray(0, restante));
        total += restante;
        try {
          await reader.cancel();
        } catch {
          // ignorar cancelación
        }
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignorar
    }
  }
  const buf = Buffer.concat(chunks);
  return buf.toString("utf8");
}

function extraerTextoYUsage(
  payload: unknown,
  charsEntrada: number,
): {
  readonly texto: string;
  readonly fichasEntrada: number;
  readonly fichasSalida: number;
} {
  let texto = "";
  let fichasEntrada: number | null = null;
  let fichasSalida: number | null = null;

  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;

    // 1. Formato estándar OpenAI (`choices[0].message.content` o `choices[0].text`)
    if (Array.isArray(obj.choices) && obj.choices.length > 0) {
      const primera = obj.choices[0];
      if (primera && typeof primera === "object") {
        const reg = primera as Record<string, unknown>;
        const msg = reg.message as Record<string, unknown> | undefined;
        if (msg && typeof msg.content === "string") {
          texto = msg.content;
        } else if (msg && Array.isArray(msg.content)) {
          texto = msg.content
            .map((parte) =>
              parte && typeof parte === "object" && typeof (parte as Record<string, unknown>).text === "string"
                ? ((parte as Record<string, unknown>).text as string)
                : "",
            )
            .filter(Boolean)
            .join("\n");
        } else if (typeof reg.text === "string") {
          texto = reg.text;
        }
      }
    }

    // 2. Formato Anthropic (`/v1/messages`: `content: [{ type: "text", text }]`)
    if (!texto && Array.isArray(obj.content)) {
      texto = obj.content
        .map((bloque) =>
          bloque &&
          typeof bloque === "object" &&
          (bloque as Record<string, unknown>).type === "text" &&
          typeof (bloque as Record<string, unknown>).text === "string"
            ? ((bloque as Record<string, unknown>).text as string)
            : "",
        )
        .filter(Boolean)
        .join("\n");
    }

    // 3. Formato Ollama nativo (`/api/chat`: `message.content`)
    if (!texto && obj.message && typeof obj.message === "object") {
      const msg = obj.message as Record<string, unknown>;
      if (typeof msg.content === "string") {
        texto = msg.content;
      }
    }

    // Lectura de `usage` (OpenAI o Anthropic)
    if (obj.usage && typeof obj.usage === "object") {
      const u = obj.usage as Record<string, unknown>;
      const inTok =
        typeof u.prompt_tokens === "number"
          ? u.prompt_tokens
          : typeof u.input_tokens === "number"
            ? u.input_tokens
            : null;
      const outTok =
        typeof u.completion_tokens === "number"
          ? u.completion_tokens
          : typeof u.output_tokens === "number"
            ? u.output_tokens
            : null;
      if (inTok !== null && Number.isFinite(inTok) && inTok >= 0) {
        fichasEntrada = Math.round(inTok);
      }
      if (outTok !== null && Number.isFinite(outTok) && outTok >= 0) {
        fichasSalida = Math.round(outTok);
      }
    }
  }

  const inFinal = fichasEntrada ?? Math.max(1, Math.ceil(charsEntrada / 4));
  const outFinal = fichasSalida ?? estimarFichasTexto(texto);

  return {
    texto,
    fichasEntrada: inFinal,
    fichasSalida: outFinal,
  };
}

/**
 * Invoca un modelo OpenAI-compatible local (`127.0.0.1` / `localhost` en puertos 11434/8080/1234/8000)
 * o nube oficial (HTTPS en hosts de lista blanca con API key explícita).
 * Fail-closed contra SSRF, redirecciones, timeouts > 8000 ms y fuga de credenciales.
 */
export async function invocarModeloCompatible(
  req: SolicitudModeloCompatibleV3,
  deps: DependenciasModeloCompatibleV3 = {},
): Promise<RespuestaModeloCompatibleV3> {
  const ahora = deps.ahora ?? (() => Date.now());
  const t0 = ahora();
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const secretosParaRedaccion: (string | undefined)[] = [
    req.apiKey,
    env.OPENAI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENROUTER_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
  ];
  const modeloLimpio =
    typeof req.modelo === "string"
      ? sanearSalidaSinSecretos(req.modelo.trim().slice(0, 120), secretosParaRedaccion)
      : "";

  const fallar = (
    proveedor: RespuestaModeloCompatibleV3["proveedor"],
    motivo: string,
    fichasIn = 0,
  ): RespuestaModeloCompatibleV3 => ({
    ok: false,
    proveedor,
    modelo: modeloLimpio || "desconocido",
    texto: "",
    fichasEntrada: fichasIn,
    fichasSalida: 0,
    costeUsd: 0,
    duracionMs: Math.max(1, ahora() - t0),
    error: sanearSalidaSinSecretos(motivo, secretosParaRedaccion),
  });

  if (!modeloLimpio) {
    return fallar("bloqueado", "Falta el nombre del modelo destino.");
  }

  const mensajes = construirMensajesNormalizados(req);
  if (mensajes.length === 0) {
    return fallar("bloqueado", "Solicitud vacía: proporciona `prompt` o `mensajes` con contenido.");
  }

  const endpointResuelto = resolverEndpointDesdeSolicitud(req);
  if (!endpointResuelto) {
    return fallar("bloqueado", "Falta `endpoint` o `proveedor` válido.");
  }

  const validacion = validarEndpointModeloCompatible(endpointResuelto);
  if (!validacion.permitida) {
    return fallar("bloqueado", validacion.motivo);
  }

  const proveedorEfectivo: ProveedorCompatibleV3 =
    req.proveedor &&
    ((validacion.ambito === "local" && req.proveedor in ENDPOINTS_LOCALES_ESTANDAR) ||
      (validacion.ambito === "nube" && req.proveedor in ENDPOINTS_NUBE_ESTANDAR))
      ? req.proveedor
      : validacion.proveedorInferido;

  // Defensa anti-DNS-rebinding opcional cuando el caller inyecta resolverDns para nube
  if (validacion.ambito === "nube" && deps.resolverDns) {
    try {
      const ips = await deps.resolverDns(validacion.host);
      if (!Array.isArray(ips) || ips.length === 0) {
        return fallar("bloqueado", "Anti-SSRF: resolución DNS vacía para host de nube.");
      }
      for (const ip of ips) {
        if (typeof ip !== "string" || isIP(ip.trim().replace(/^\[|\]$/g, "")) === 0) {
          return fallar("bloqueado", "Anti-SSRF: resolución DNS devolvió IP inválida.");
        }
        const motivoPrivada = motivoIpPrivadaOReservada(ip);
        if (motivoPrivada) {
          return fallar(
            "bloqueado",
            `Anti-SSRF: IP privada/reservada bloqueada tras DNS (${motivoPrivada}).`,
          );
        }
      }
    } catch {
      return fallar("bloqueado", "Anti-SSRF: error al validar resolución DNS del host de nube.");
    }
  }

  // Para endpoints de nube exigir explícitamente API key por parámetro o variable de entorno oficial
  let apiKeyEfectiva: string | undefined;
  if (validacion.ambito === "nube") {
    const varEnv = ENV_POR_PROVEEDOR_NUBE[proveedorEfectivo];
    const deParam = typeof req.apiKey === "string" ? req.apiKey.trim() : "";
    const deEnv = varEnv && typeof env[varEnv] === "string" ? env[varEnv]!.trim() : "";
    apiKeyEfectiva = deParam || deEnv || undefined;
    if (!apiKeyEfectiva || apiKeyEfectiva.length < 8) {
      return fallar(
        proveedorEfectivo,
        `Clave API requerida para nube (${proveedorEfectivo}) y no configurada.`,
      );
    }
    secretosParaRedaccion.push(apiKeyEfectiva);
  }

  if (typeof fetchImpl !== "function") {
    return fallar(proveedorEfectivo, "Cliente HTTP fetch no disponible en este runtime.");
  }

  const timeoutCrudo =
    typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs)
      ? req.timeoutMs
      : TIMEOUT_DEFECTO_ADAPTADOR_MS;
  const timeoutMs = Math.max(
    TIMEOUT_MIN_ADAPTADOR_MS,
    Math.min(TIMEOUT_MAX_ADAPTADOR_MS, Math.floor(timeoutCrudo)),
  );

  const temperatura =
    typeof req.temperatura === "number" && Number.isFinite(req.temperatura)
      ? Math.max(0, Math.min(1.5, req.temperatura))
      : 0.2;
  const maxTokens =
    typeof req.maxTokens === "number" && Number.isFinite(req.maxTokens)
      ? Math.max(32, Math.min(4096, Math.floor(req.maxTokens)))
      : 1024;

  const charsEntrada = mensajes.reduce((acc, m) => acc + m.content.length, 0);
  const esAnthropicNativo =
    validacion.ambito === "nube" &&
    validacion.host === "api.anthropic.com" &&
    validacion.urlNormalizada.includes("/v1/messages");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  let cuerpoJson: Record<string, unknown>;

  if (esAnthropicNativo) {
    headers["x-api-key"] = apiKeyEfectiva!;
    headers["anthropic-version"] = "2023-06-01";
    const sistemaMsgs = mensajes.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const convMsgs = mensajes
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role, content: m.content }));
    cuerpoJson = {
      model: modeloLimpio,
      max_tokens: maxTokens,
      temperature: temperatura,
      ...(sistemaMsgs ? { system: sistemaMsgs } : {}),
      messages: convMsgs.length > 0 ? convMsgs : [{ role: "user", content: req.prompt ?? "" }],
    };
  } else {
    if (apiKeyEfectiva) {
      headers.Authorization = `Bearer ${apiKeyEfectiva}`;
    }
    cuerpoJson = {
      model: modeloLimpio,
      messages: mensajes,
      temperature: temperatura,
      max_tokens: maxTokens,
      stream: false,
    };
  }

  const controller = new AbortController();
  const onAbortExterno = () => controller.abort();
  if (req.signal) {
    if (req.signal.aborted) {
      return fallar(proveedorEfectivo, "Solicitud abortada antes de ejecutarse.");
    }
    req.signal.addEventListener("abort", onAbortExterno, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(validacion.urlNormalizada, {
      method: "POST",
      headers,
      body: JSON.stringify(cuerpoJson),
      redirect: "manual",
      signal: controller.signal,
    });

    // Jamás seguir redirecciones HTTP (defensa anti-SSRF)
    if (res.status >= 300 && res.status < 400) {
      return fallar(
        proveedorEfectivo,
        `Redirección HTTP ${res.status} bloqueada por política anti-SSRF.`,
        estimarFichasTexto(mensajes.map((m) => m.content).join(" ")),
      );
    }

    const textoCrudo = await leerTextoAcotado(res, MAX_BYTES_RESPUESTA_MODELO);

    if (!res.ok) {
      const detalleSeguro = sanearSalidaSinSecretos(textoCrudo.slice(0, 220), secretosParaRedaccion);
      return fallar(
        proveedorEfectivo,
        `Error HTTP ${res.status} desde ${proveedorEfectivo}${detalleSeguro ? `: ${detalleSeguro}` : ""}`,
        estimarFichasTexto(mensajes.map((m) => m.content).join(" ")),
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(textoCrudo);
    } catch {
      return fallar(
        proveedorEfectivo,
        `Respuesta JSON malformada desde ${proveedorEfectivo}.`,
        estimarFichasTexto(mensajes.map((m) => m.content).join(" ")),
      );
    }

    const extraido = extraerTextoYUsage(payload, charsEntrada);
    const textoLimpio = sanearSalidaSinSecretos(extraido.texto, secretosParaRedaccion);
    if (!textoLimpio) {
      return fallar(
        proveedorEfectivo,
        `Respuesta vacía del modelo ${modeloLimpio} (${proveedorEfectivo}).`,
        extraido.fichasEntrada,
      );
    }

    const costeUsd = estimarCosteModeloUsd(
      proveedorEfectivo,
      modeloLimpio,
      extraido.fichasEntrada,
      extraido.fichasSalida,
    );

    return {
      ok: true,
      proveedor: proveedorEfectivo,
      modelo: modeloLimpio,
      texto: textoLimpio,
      fichasEntrada: extraido.fichasEntrada,
      fichasSalida: extraido.fichasSalida,
      costeUsd,
      duracionMs: Math.max(1, ahora() - t0),
    };
  } catch (err) {
    const esAbort = controller.signal.aborted;
    const msgBruto = esAbort
      ? `Timeout agotado (${timeoutMs} ms) al invocar ${proveedorEfectivo}.`
      : err instanceof Error
        ? err.message
        : String(err);
    return fallar(
      proveedorEfectivo,
      msgBruto,
      estimarFichasTexto(mensajes.map((m) => m.content).join(" ")),
    );
  } finally {
    clearTimeout(timer);
    if (req.signal) {
      req.signal.removeEventListener("abort", onAbortExterno);
    }
  }
}

// Esme v4.0.0 — Streaming HTTPS/SSE Real Token-a-Token (Anthropic, OpenAI/xAI/DeepSeek/Mistral/OpenRouter, Google Gemini).
// Garantías fail-closed: lista blanca estricta de hosts HTTPS, `redirect: "manual"`, `sinGpuLocal: true`, `AbortSignal`,
// `fetchImpl` inyectable, TTFT + tok/s + costo USD real y redacción de secretos en cada delta/pensamiento/error.

import { randomBytes } from "node:crypto";
import { CATALOGO_FRONTERA_13_R34 } from "../organismo/perfiles-modelos-y-suscripciones.js";
import { esProveedorNubeV4, sanearMultilineaSinSecretosV4, sanearTextoSinSecretosV4, type ProveedorNubeV4 } from "./boveda-llaves-nube.js";

export const HOSTS_NUBE_AUTORIZADOS_V4: Readonly<Record<ProveedorNubeV4, string>> = {
  anthropic: "api.anthropic.com", openai: "api.openai.com", google: "generativelanguage.googleapis.com",
  xai: "api.x.ai", deepseek: "api.deepseek.com", mistral: "api.mistral.ai", openrouter: "openrouter.ai",
};

const ENDPOINTS_CHAT_V4: Readonly<Record<Exclude<ProveedorNubeV4, "google">, string>> = {
  anthropic: "https://api.anthropic.com/v1/messages", openai: "https://api.openai.com/v1/chat/completions",
  xai: "https://api.x.ai/v1/chat/completions", deepseek: "https://api.deepseek.com/chat/completions",
  mistral: "https://api.mistral.ai/v1/chat/completions", openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

const MODELOS_API_OFICIALES: Readonly<Record<string, string>> = {
  "anthropic/claude-opus-4": "claude-opus-4-20250514", "anthropic/claude-sonnet-4": "claude-sonnet-4-20250514",
  "openai/o3": "o3", "openai/gpt-4.1": "gpt-4.1", "google/gemini-2.5-pro": "gemini-2.5-pro",
  "google/gemini-2.5-flash": "gemini-2.5-flash", "deepseek/deepseek-reasoner": "deepseek-reasoner",
  "deepseek/deepseek-chat": "deepseek-chat", "xai/grok-3": "grok-3", "mistral/mistral-large-latest": "mistral-large-latest",
};

const MODELO_DEFECTO_PROVEEDOR: Readonly<Record<ProveedorNubeV4, string>> = {
  anthropic: "anthropic/claude-sonnet-4", openai: "openai/gpt-4.1", google: "google/gemini-2.5-pro",
  xai: "xai/grok-3", deepseek: "deepseek/deepseek-chat", mistral: "mistral/mistral-large-latest",
  openrouter: "openrouter/anthropic/claude-sonnet-4",
};

export interface ModeloResueltoV4 {
  readonly proveedor: ProveedorNubeV4; readonly modeloId: string; readonly modeloApi: string; readonly contextoK: number;
  readonly costoEntradaPor1M: number; readonly costoSalidaPor1M: number; readonly soportaRazonamiento: boolean;
}
export interface DefinicionHerramientaLlmV4 {
  readonly nombre: string; readonly descripcion: string; readonly parametrosJsonSchema: Readonly<Record<string, unknown>>;
}
export interface LlamadaHerramientaLlmV4 {
  readonly id: string; readonly nombre: string; readonly argumentos: Readonly<Record<string, unknown>>;
}
export type MensajeLlmV4 =
  | { readonly rol: "user"; readonly contenido: string }
  | { readonly rol: "assistant"; readonly contenido: string; readonly llamadas?: readonly LlamadaHerramientaLlmV4[] }
  | { readonly rol: "tool"; readonly llamadaId: string; readonly nombre: string; readonly contenido: string };

export interface SolicitudStreamingNubeV4 {
  readonly proveedor: ProveedorNubeV4; readonly modeloApi: string; readonly clave: string; readonly sistema: string;
  readonly mensajes: readonly MensajeLlmV4[]; readonly herramientas?: readonly DefinicionHerramientaLlmV4[];
  readonly esfuerzoId?: string; readonly soportaRazonamiento?: boolean; readonly costoEntradaPor1M?: number;
  readonly costoSalidaPor1M?: number; readonly maxTokensSalida?: number; readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch; readonly tokensOcultos?: readonly string[];
  readonly onDelta?: (texto: string) => void; readonly onPensamiento?: (texto: string) => void;
}
export interface ResultadoStreamingNubeV4 {
  readonly ok: boolean; readonly error?: string; readonly codigoError?: string; readonly abortado?: boolean;
  readonly textoCompleto: string; readonly pensamientoCompleto: string; readonly llamadasHerramientas: readonly LlamadaHerramientaLlmV4[];
  readonly ttftMs: number; readonly duracionMs: number; readonly tokensEntrada: number; readonly tokensSalida: number;
  readonly tokensCache: number; readonly tokensPorSegundo: number; readonly costoUsd: number;
}
export interface ResultadoProbarClaveV4 {
  readonly ok: boolean; readonly proveedor: ProveedorNubeV4; readonly latenciaMs: number; readonly detalle: string;
}

const RE_MODELO_API_SEGURO = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,120}$/;
const RE_CONTROL_Y_BIDI_MOD = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_MODELO_GPU_LOCAL =
  /(?:\b(?:ollama|vllm|llamacpp|llama\.cpp|lmstudio|lm-studio|localai|local-ai|mlx|koboldcpp|gpt4all|localhost)\b|\.gguf\b|\bgguf\b|\.(?:lan|local|home|internal)\b|0\.0\.0\.0|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[?::1\]?|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b)/i;

export function esModeloApiSeguroV4(valor: string): boolean {
  return (
    typeof valor === "string" &&
    valor.length >= 2 &&
    valor.length <= 121 &&
    !valor.includes("..") &&
    !RE_CONTROL_Y_BIDI_MOD.test(valor) &&
    !RE_MODELO_GPU_LOCAL.test(valor) &&
    RE_MODELO_API_SEGURO.test(valor)
  );
}

export function validarUrlNubeAutorizadaV4(urlStr: string, proveedor: ProveedorNubeV4): string {
  const u = new URL(urlStr);
  if (u.protocol !== "https:") throw new Error("Solo se permiten endpoints HTTPS nube.");
  if (u.username || u.password) throw new Error("Credenciales incrustadas en URL prohibidas.");
  if (u.port && u.port !== "443") throw new Error("Puerto no estándar prohibido en nube.");
  if (u.hostname.toLowerCase() !== HOSTS_NUBE_AUTORIZADOS_V4[proveedor]) {
    throw new Error(`Host '${u.hostname}' fuera de la lista blanca de ${proveedor}.`);
  }
  return u.toString();
}

export function resolverModeloYProveedorV4(
  modeloId?: string,
  proveedoresConectados: readonly ProveedorNubeV4[] = [],
): ModeloResueltoV4 {
  const limpio = (modeloId ?? "").trim();
  const candidatoInvalido =
    limpio.length > 0 && (limpio.includes("..") || RE_CONTROL_Y_BIDI_MOD.test(limpio) || RE_MODELO_GPU_LOCAL.test(limpio));
  let idFinal = limpio && limpio !== "esme/auto" && !candidatoInvalido ? limpio : "";
  if (!idFinal) {
    const orden: readonly ProveedorNubeV4[] = ["anthropic", "openai", "google", "xai", "deepseek", "mistral", "openrouter"];
    const primero = orden.find((p) => proveedoresConectados.includes(p)) ?? "anthropic";
    idFinal = MODELO_DEFECTO_PROVEEDOR[primero];
  }
  const cat = CATALOGO_FRONTERA_13_R34.find((m) => m.id === idFinal);
  const slash = idFinal.indexOf("/");
  const prefijo = slash > 0 ? idFinal.slice(0, slash) : "";
  const proveedor: ProveedorNubeV4 = cat && esProveedorNubeV4(cat.casa)
    ? cat.casa
    : esProveedorNubeV4(prefijo)
      ? prefijo
      : proveedoresConectados[0] ?? "anthropic";
  const modeloApiCand = MODELOS_API_OFICIALES[idFinal] ?? (slash > 0 ? idFinal.slice(slash + 1) : idFinal);
  const modeloApi = esModeloApiSeguroV4(modeloApiCand)
    ? modeloApiCand
    : MODELOS_API_OFICIALES[MODELO_DEFECTO_PROVEEDOR[proveedor]] ?? "claude-sonnet-4-20250514";
  return {
    proveedor,
    modeloId: esModeloApiSeguroV4(idFinal) ? idFinal : MODELO_DEFECTO_PROVEEDOR[proveedor],
    modeloApi,
    contextoK: cat?.contextoK ?? 128,
    costoEntradaPor1M: cat?.costoEntradaPor1M ?? 2.0,
    costoSalidaPor1M: cat?.costoSalidaPor1M ?? 8.0,
    soportaRazonamiento: cat?.soportaRazonamiento ?? false,
  };
}

export function calcularCostoUsdV4(
  tokensEntrada: number,
  tokensSalida: number,
  tokensCache: number,
  costoEntradaPor1M: number,
  costoSalidaPor1M: number,
): number {
  const normales = Math.max(0, tokensEntrada - tokensCache);
  const costo = (normales * costoEntradaPor1M + tokensCache * costoEntradaPor1M * 0.1 + tokensSalida * costoSalidaPor1M) / 1_000_000;
  return Math.round(Math.max(0, costo) * 1_000_000) / 1_000_000;
}

function presupuestoPensamiento(esfuerzoId?: string): number {
  const e = (esfuerzoId ?? "").toLowerCase();
  if (!e || e === "directo" || e === "off" || e === "minimal") return 0;
  if (e === "rapido" || e === "low" || e === "fast") return 2_048;
  if (e === "equilibrado" || e === "medium" || e === "expert") return 6_144;
  if (e === "profundo" || e === "high") return 12_288;
  return 24_576;
}

function esfuerzoOpenAi(esfuerzoId?: string): "low" | "medium" | "high" | null {
  const e = (esfuerzoId ?? "").toLowerCase();
  if (!e || e === "directo" || e === "off" || e === "minimal") return null;
  if (e === "low" || e === "rapido" || e === "fast") return "low";
  if (e === "medium" || e === "equilibrado" || e === "expert") return "medium";
  return "high";
}

function parseArgsJson(raw: string): Readonly<Record<string, unknown>> {
  try {
    const p: unknown = JSON.parse(raw || "{}");
    return p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function construirPeticionProveedor(req: SolicitudStreamingNubeV4): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  if (!esModeloApiSeguroV4(req.modeloApi)) {
    throw new Error("Identificador de modelo API rechazado fail-closed.");
  }
  const maxSalida = Math.max(512, Math.min(32_768, req.maxTokensSalida ?? 4_096));
  const budget = req.soportaRazonamiento ? presupuestoPensamiento(req.esfuerzoId) : 0;

  if (req.proveedor === "anthropic") {
    const messages = req.mensajes.map((m) => {
      if (m.rol === "tool") {
        return { role: "user", content: [{ type: "tool_result", tool_use_id: m.llamadaId, content: m.contenido }] };
      }
      if (m.rol === "assistant" && m.llamadas && m.llamadas.length > 0) {
        const blocks: Record<string, unknown>[] = [];
        if (m.contenido) blocks.push({ type: "text", text: m.contenido });
        for (const ll of m.llamadas) blocks.push({ type: "tool_use", id: ll.id, name: ll.nombre, input: ll.argumentos });
        return { role: "assistant", content: blocks };
      }
      return { role: m.rol, content: m.contenido };
    });
    const body: Record<string, unknown> = {
      model: req.modeloApi,
      stream: true,
      max_tokens: budget > 0 ? Math.max(maxSalida, budget + 2_048) : maxSalida,
      system: [{ type: "text", text: req.sistema, cache_control: { type: "ephemeral" } }],
      messages,
      ...(budget > 0 ? { thinking: { type: "enabled", budget_tokens: budget } } : {}),
      ...(req.herramientas && req.herramientas.length > 0
        ? { tools: req.herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, input_schema: h.parametrosJsonSchema })) }
        : {}),
    };
    return {
      url: validarUrlNubeAutorizadaV4(ENDPOINTS_CHAT_V4.anthropic, "anthropic"),
      headers: { "content-type": "application/json", "x-api-key": req.clave, "anthropic-version": "2023-06-01" },
      body,
    };
  }

  if (req.proveedor === "google") {
    const contents = req.mensajes.map((m) => {
      if (m.rol === "tool") {
        return { role: "user", parts: [{ functionResponse: { name: m.nombre, response: { result: m.contenido } } }] };
      }
      if (m.rol === "assistant") {
        const parts: Record<string, unknown>[] = [];
        if (m.contenido) parts.push({ text: m.contenido });
        if (m.llamadas) for (const ll of m.llamadas) parts.push({ functionCall: { name: ll.nombre, args: ll.argumentos } });
        return { role: "model", parts: parts.length > 0 ? parts : [{ text: "" }] };
      }
      return { role: "user", parts: [{ text: m.contenido }] };
    });
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: req.sistema }] },
      contents,
      generationConfig: {
        maxOutputTokens: maxSalida,
        ...(budget > 0 ? { thinkingConfig: { thinkingBudget: budget, includeThoughts: true } } : {}),
      },
      ...(req.herramientas && req.herramientas.length > 0
        ? { tools: [{ functionDeclarations: req.herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, parameters: h.parametrosJsonSchema })) }] }
        : {}),
    };
    return {
      url: validarUrlNubeAutorizadaV4(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.modeloApi)}:streamGenerateContent?alt=sse`, "google"),
      headers: { "content-type": "application/json", "x-goog-api-key": req.clave },
      body,
    };
  }

  const messages: Record<string, unknown>[] = [{ role: "system", content: req.sistema }];
  for (const m of req.mensajes) {
    if (m.rol === "tool") {
      messages.push({ role: "tool", tool_call_id: m.llamadaId, name: m.nombre, content: m.contenido });
    } else if (m.rol === "assistant" && m.llamadas && m.llamadas.length > 0) {
      messages.push({
        role: "assistant",
        content: m.contenido || null,
        tool_calls: m.llamadas.map((ll) => ({ id: ll.id, type: "function", function: { name: ll.nombre, arguments: JSON.stringify(ll.argumentos) } })),
      });
    } else {
      messages.push({ role: m.rol, content: m.contenido });
    }
  }
  const effort = req.soportaRazonamiento ? esfuerzoOpenAi(req.esfuerzoId) : null;
  const body: Record<string, unknown> = {
    model: req.modeloApi,
    stream: true,
    messages,
    ...(req.proveedor !== "mistral" ? { stream_options: { include_usage: true } } : {}),
    ...(effort && (req.proveedor === "openai" || req.proveedor === "xai" || req.proveedor === "openrouter") ? { reasoning_effort: effort } : {}),
    ...(req.herramientas && req.herramientas.length > 0
      ? { tools: req.herramientas.map((h) => ({ type: "function", function: { name: h.nombre, description: h.descripcion, parameters: h.parametrosJsonSchema } })) }
      : {}),
  };
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${req.clave}` };
  if (req.proveedor === "openrouter") headers["X-Title"] = "Esme";
  return { url: validarUrlNubeAutorizadaV4(ENDPOINTS_CHAT_V4[req.proveedor], req.proveedor), headers, body };
}

/** Ejecuta streaming HTTPS/SSE real token-a-token para cualquiera de los 7 proveedores nube autorizados. */
export async function transmitirTurnoNubeV4(req: SolicitudStreamingNubeV4): Promise<ResultadoStreamingNubeV4> {
  const t0 = performance.now();
  const tokensOcultos = [...(req.tokensOcultos ?? []), req.clave];
  const fetchFn = req.fetchImpl ?? fetch;
  let ttftMs = 0;
  let textoCompleto = "";
  let pensamientoCompleto = "";
  let tokensEntrada = 0;
  let tokensSalida = 0;
  let tokensCache = 0;
  const llamadasParciales = new Map<number, { id: string; nombre: string; argsRaw: string }>();
  const llamadasDirectas: LlamadaHerramientaLlmV4[] = [];

  const emitirDelta = (frag: string): void => {
    const limpio = sanearMultilineaSinSecretosV4(frag, tokensOcultos, 16_384);
    if (!limpio) return;
    if (ttftMs === 0) ttftMs = Math.max(1, Math.round(performance.now() - t0));
    textoCompleto += limpio;
    req.onDelta?.(limpio);
  };
  const emitirPensamiento = (frag: string): void => {
    const limpio = sanearMultilineaSinSecretosV4(frag, tokensOcultos, 16_384);
    if (!limpio) return;
    if (ttftMs === 0) ttftMs = Math.max(1, Math.round(performance.now() - t0));
    pensamientoCompleto += limpio;
    req.onPensamiento?.(limpio);
  };

  const construirFin = (ok: boolean, extra: { error?: string; codigoError?: string; abortado?: boolean } = {}): ResultadoStreamingNubeV4 => {
    const duracionMs = Math.max(1, Math.round(performance.now() - t0));
    if (tokensSalida === 0 && (textoCompleto.length + pensamientoCompleto.length) > 0) {
      tokensSalida = Math.max(1, Math.ceil((textoCompleto.length + pensamientoCompleto.length) / 4));
    }
    const llamadas: LlamadaHerramientaLlmV4[] = [
      ...llamadasDirectas,
      ...[...llamadasParciales.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => ({
        id: v.id || `call_${randomBytes(4).toString("hex")}`,
        nombre: v.nombre,
        argumentos: parseArgsJson(v.argsRaw),
      })),
    ].filter((l) => l.nombre.length > 0);
    const costoUsd = calcularCostoUsdV4(tokensEntrada, tokensSalida, tokensCache, req.costoEntradaPor1M ?? 2.0, req.costoSalidaPor1M ?? 8.0);
    const segs = Math.max(0.001, duracionMs / 1000);
    return {
      ok,
      ...(extra.error ? { error: sanearTextoSinSecretosV4(extra.error, tokensOcultos, 240) } : {}),
      ...(extra.codigoError ? { codigoError: extra.codigoError } : {}),
      ...(extra.abortado ? { abortado: true } : {}),
      textoCompleto,
      pensamientoCompleto,
      llamadasHerramientas: llamadas,
      ttftMs: ttftMs || duracionMs,
      duracionMs,
      tokensEntrada,
      tokensSalida,
      tokensCache,
      tokensPorSegundo: Math.round((tokensSalida / segs) * 10) / 10,
      costoUsd,
    };
  };

  try {
    const { url, headers, body } = construirPeticionProveedor(req);
    const res = await fetchFn(url, { method: "POST", headers, body: JSON.stringify(body), redirect: "manual", signal: req.signal });
    if (res.status >= 300 && res.status < 400) return construirFin(false, { error: "Redirección HTTP rechazada fail-closed.", codigoError: "redirect_blocked" });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      return construirFin(false, { error: `Proveedor ${req.proveedor} devolvió HTTP ${res.status}: ${errTxt.slice(0, 180)}`, codigoError: `http_${res.status}` });
    }
    if (!res.body) return construirFin(false, { error: "Respuesta SSE vacía del proveedor.", codigoError: "empty_stream" });

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const procesarLinea = (lineaRaw: string): void => {
      const linea = lineaRaw.trim();
      if (!linea.startsWith("data:")) return;
      const dataStr = linea.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") return;
      let ev: Record<string, unknown>;
      try { ev = JSON.parse(dataStr) as Record<string, unknown>; } catch { return; }

      if (req.proveedor === "anthropic") {
        const tipo = ev.type;
        if (tipo === "message_start" && ev.message && typeof ev.message === "object") {
          const u = (ev.message as { usage?: Record<string, unknown> }).usage;
          if (u) {
            tokensEntrada = Number(u.input_tokens) || tokensEntrada;
            tokensCache = (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0);
          }
        } else if (tipo === "content_block_start" && ev.content_block && typeof ev.content_block === "object") {
          const cb = ev.content_block as Record<string, unknown>;
          const idx = Number(ev.index) || 0;
          if (cb.type === "tool_use") llamadasParciales.set(idx, { id: String(cb.id ?? ""), nombre: String(cb.name ?? ""), argsRaw: "" });
        } else if (tipo === "content_block_delta" && ev.delta && typeof ev.delta === "object") {
          const d = ev.delta as Record<string, unknown>;
          const idx = Number(ev.index) || 0;
          if (d.type === "thinking_delta" && typeof d.thinking === "string") emitirPensamiento(d.thinking);
          else if (d.type === "text_delta" && typeof d.text === "string") emitirDelta(d.text);
          else if (d.type === "input_json_delta" && typeof d.partial_json === "string") {
            const p = llamadasParciales.get(idx);
            if (p) p.argsRaw += d.partial_json;
          }
        } else if (tipo === "message_delta" && ev.usage && typeof ev.usage === "object") {
          const u = ev.usage as Record<string, unknown>;
          if (Number(u.output_tokens) > 0) tokensSalida = Number(u.output_tokens);
        }
        return;
      }

      if (req.proveedor === "google") {
        const cands = Array.isArray(ev.candidates) ? ev.candidates : [];
        const parts = (cands[0] as { content?: { parts?: Record<string, unknown>[] } } | undefined)?.content?.parts ?? [];
        for (const p of parts) {
          if (p.thought === true && typeof p.text === "string") emitirPensamiento(p.text);
          else if (typeof p.text === "string") emitirDelta(p.text);
          if (p.functionCall && typeof p.functionCall === "object") {
            const fc = p.functionCall as { name?: string; args?: Record<string, unknown> };
            if (fc.name) llamadasDirectas.push({ id: `gem_${randomBytes(4).toString("hex")}`, nombre: fc.name, argumentos: fc.args ?? {} });
          }
        }
        if (ev.usageMetadata && typeof ev.usageMetadata === "object") {
          const u = ev.usageMetadata as Record<string, unknown>;
          tokensEntrada = Number(u.promptTokenCount) || tokensEntrada;
          tokensSalida = Number(u.candidatesTokenCount) || tokensSalida;
          tokensCache = Number(u.cachedContentTokenCount) || tokensCache;
        }
        return;
      }

      // OpenAI / xAI Grok / DeepSeek / Mistral / OpenRouter
      if (ev.usage && typeof ev.usage === "object") {
        const u = ev.usage as Record<string, unknown>;
        tokensEntrada = Number(u.prompt_tokens) || tokensEntrada;
        tokensSalida = Number(u.completion_tokens) || tokensSalida;
        const det = u.prompt_tokens_details as Record<string, unknown> | undefined;
        if (det && Number(det.cached_tokens) > 0) tokensCache = Number(det.cached_tokens);
      }
      const choices = Array.isArray(ev.choices) ? ev.choices : [];
      const delta = (choices[0] as { delta?: Record<string, unknown> } | undefined)?.delta;
      if (!delta) return;
      if (typeof delta.reasoning_content === "string") emitirPensamiento(delta.reasoning_content);
      else if (typeof delta.reasoning === "string") emitirPensamiento(delta.reasoning);
      if (typeof delta.content === "string") emitirDelta(delta.content);
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls as Record<string, unknown>[]) {
          const idx = Number(tc.index) || 0;
          const prev = llamadasParciales.get(idx) ?? { id: "", nombre: "", argsRaw: "" };
          if (typeof tc.id === "string" && tc.id) prev.id = tc.id;
          const fn = tc.function as Record<string, unknown> | undefined;
          if (fn && typeof fn.name === "string" && fn.name) prev.nombre += fn.name;
          if (fn && typeof fn.arguments === "string") prev.argsRaw += fn.arguments;
          llamadasParciales.set(idx, prev);
        }
      }
    };

    while (true) {
      if (req.signal?.aborted) return construirFin(false, { abortado: true, error: "Turno detenido por el usuario.", codigoError: "aborted" });
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl = buffer.indexOf("\n");
      while (nl >= 0) {
        procesarLinea(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) procesarLinea(buffer);
    return construirFin(true);
  } catch (err) {
    if (req.signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      return construirFin(false, { abortado: true, error: "Turno detenido por el usuario.", codigoError: "aborted" });
    }
    return construirFin(false, { error: err instanceof Error ? err.message : "Error de red con proveedor nube.", codigoError: "network_error" });
  }
}

/** Verifica una credencial de proveedor nube contra su API HTTPS oficial con `redirect: "manual"`. */
export async function probarClaveProveedorV4(opts: {
  readonly proveedor: ProveedorNubeV4;
  readonly clave: string;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}): Promise<ResultadoProbarClaveV4> {
  const t0 = performance.now();
  const fetchFn = opts.fetchImpl ?? fetch;
  try {
    const endpoint: { readonly url: string; readonly headers: Record<string, string> } = opts.proveedor === "anthropic"
      ? { url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": opts.clave, "anthropic-version": "2023-06-01" } }
      : opts.proveedor === "google"
        ? { url: "https://generativelanguage.googleapis.com/v1beta/models", headers: { "x-goog-api-key": opts.clave } }
        : opts.proveedor === "openrouter"
          ? { url: "https://openrouter.ai/api/v1/models", headers: { authorization: `Bearer ${opts.clave}` } }
          : { url: `https://${HOSTS_NUBE_AUTORIZADOS_V4[opts.proveedor]}/v1/models`, headers: { authorization: `Bearer ${opts.clave}` } };
    const urlSegura = validarUrlNubeAutorizadaV4(endpoint.url, opts.proveedor);
    const res = await fetchFn(urlSegura, { method: "GET", headers: endpoint.headers, redirect: "manual", signal: opts.signal });
    const latenciaMs = Math.max(1, Math.round(performance.now() - t0));
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, proveedor: opts.proveedor, latenciaMs, detalle: "Redirección bloqueada fail-closed." };
    }
    return {
      ok: res.ok,
      proveedor: opts.proveedor,
      latenciaMs,
      detalle: res.ok ? `Conexión verificada con ${opts.proveedor} (HTTP ${res.status}).` : `Rechazada por ${opts.proveedor} (HTTP ${res.status}).`,
    };
  } catch (err) {
    return {
      ok: false,
      proveedor: opts.proveedor,
      latenciaMs: Math.max(1, Math.round(performance.now() - t0)),
      detalle: sanearTextoSinSecretosV4(err instanceof Error ? err.message : "Fallo de conexión.", [opts.clave], 180),
    };
  }
}

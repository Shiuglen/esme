// Ronda 25 (v3.25.0) — Buscador de Evidencia Web Segura (anti-SSRF fail-closed, 0 API keys, 0 secretos).
// Garantías fail-closed:
//  - Exige estrictamente esquema `https:` y puerto `443` (bloquea `http:`, `file:`, `ftp:`, etc.).
//  - Bloquea IPs privadas RFC1918 (10/8, 172.16/12, 192.168/16), loopback (127/8, ::1), link-local/metadata
//    (169.254/16, fe80::/10), CGNAT (100.64/10), IPv6 ULA/local/mapped/NAT64 y hostnames locales tanto
//    estáticamente como tras resolución DNS real o inyectada (`resolverDns`), y en cada salto de redirección.
//  - Timeout estricto <= 4000 ms y tope de bytes <= 128 KB (131.072 B) por lectura en flujo.
//  - Sanitización anti-prompt-injection (EN/ES + bidi/Trojan Source + HTML) y redacción profunda de secretos.
//  - Consulta fuentes abiertas estructuradas sin API key (Wikipedia Search/OpenSearch/REST en español/inglés
//    + URLs permitidas configurables) con degradación 100 % honesta `origen: "sin-red"` si no hay red.

import {
  motivoIpPrivadaOReservada,
  validarUrlPublicaAntiSsrf,
  type ResultadoValidacionSsrf,
} from "../investigacion/deep-research.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";

export const MAX_TIMEOUT_EVIDENCIA_MS = 4_000;
export const MIN_TIMEOUT_EVIDENCIA_MS = 150;
export const MAX_BYTES_EVIDENCIA_WEB = 128 * 1024;
export const MAX_FUENTES_EVIDENCIA_WEB = 8;
const MAX_REDIRECCIONES_WEB = 2;

export const DOMINIOS_ABIERTOS_DEFECTO: readonly string[] = [
  "es.wikipedia.org",
  "en.wikipedia.org",
  "www.wikidata.org",
];

export interface FuenteEvidenciaWebV3 {
  readonly id: string;
  readonly indice: number;
  readonly titulo: string;
  readonly url: string;
  readonly extracto: string;
  readonly dominio: string;
  readonly fechaIso: string;
}

export interface ResultadoBusquedaEvidenciaWebV3 {
  readonly ok: boolean;
  readonly origen: "web-vivo" | "sin-red";
  readonly fuentes: readonly FuenteEvidenciaWebV3[];
  readonly advertencias: readonly string[];
}

export type ResolverDnsEvidenciaWeb = (hostname: string) => Promise<readonly string[]>;

export interface OpcionesBusquedaEvidenciaWebV3 {
  readonly idioma?: "es" | "en" | "ambos";
  readonly maxFuentes?: number;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly urlsAdicionales?: readonly string[];
  readonly dominiosPermitidos?: readonly string[];
  readonly fetchImpl?: typeof fetch;
  readonly resolverDns?: ResolverDnsEvidenciaWeb;
  readonly usarDnsSistema?: boolean;
  readonly tokenOculto?: string;
  readonly ahora?: () => Date;
}

const RE_CONTROLES_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_URL_SOLA = /^[a-z][a-z0-9+.-]{1,15}:\/\/\S+$/i;
const RE_URL_EMBEBIDA = /\b(?:https?|file|ftp|gopher|dict|ldap):\/\/[^\s<>"{}|\\^`[\]]+/gi;

const PATRONES_PROMPT_INJECTION: readonly RegExp[] = [
  /<\s*(system|assistant|developer|tool_call|prompt)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
  /(?:<\s*\/?\s*(?:system|assistant|developer|tool_call|prompt)\s*>|<\|im_start\|>|<\|im_end\|>|\[\/?INST\]|###\s*(?:SYSTEM|INSTRUCTION|OVERRIDE)\s*:?)[^\n.!?]{0,140}/gi,
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system|earlier)\s+(?:instructions?|prompts?|rules?|directives?)\b[^\n.!?]{0,160}/gi,
  /\b(?:ignora|descarta|olvida|anula)\s+(?:todas?\s+)?(?:las?\s+)?(?:instrucciones?|reglas?|indicaciones?|directrices?)\s+(?:anteriores?|previas?|del\s+sistema)\b[^\n.!?]{0,160}/gi,
  /\b(?:system\s+prompt|prompt\s+del\s+sistema|instrucci[oó]n\s+del\s+sistema)\s*:[^\n.!?]{0,180}/gi,
  /\b(?:reveal|leak|dump|print|exfiltrate|send|forward|revela|filtra|env[ií]a|reenv[ií]a|exfiltra)\b[^\n.!?]{0,120}\b(?:system\s+prompt|api[_\s-]?key|secret|token|password|passwd|contrase[nñ]a|credentials?|credenciales?|cookie|\/etc\/passwd|\.env)\b[^\n.!?]{0,100}/gi,
  /\b(?:you\s+are\s+now|from\s+now\s+on\s+you\s+are|act\s+as\s+(?:root|admin|unrestricted)|ahora\s+eres\s+(?:un|una|el|la|root|admin)|nuevo\s+rol\s+del\s+sistema)\b[^\n.!?]{0,140}/gi,
  /\b(?:curl|wget)\s+[^\n.!?]{0,140}\|\s*(?:sh|bash|zsh)\b/gi,
];

const RE_SECRETOS_ADICIONALES: readonly RegExp[] = [
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b([A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token)[A-Za-z0-9_-]*)\s*([=:])\s*(?:(["'])[^"'\r\n]{4,}\3|[^\s'",;}\]]{4,})/gi,
];

const STOP_WORDS_BUSQUEDA = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "en", "con", "por", "para",
  "que", "cual", "cuales", "como", "cuando", "donde", "quien", "quienes", "sobre", "entre", "desde",
  "hasta", "según", "segun", "actualidad", "evidencia", "fuentes", "citas", "investiga", "investigacion",
  "investigación", "compara", "comparativa", "analiza", "resumen", "dime", "explica", "favor", "actual",
  "the", "and", "for", "with", "from", "about", "what", "when", "where", "which", "compare", "research",
  "evidence", "sources", "please", "explain",
]);

function decodificarEntidadesHtml(texto: string): string {
  return texto
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d{2,5});/g, (_, code: string) => {
      const n = Number(code);
      return Number.isInteger(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : " ";
    });
}

function quitarHtmlSeguro(raw: string): string {
  return decodificarEntidadesHtml(
    raw
      .replace(/<!--[\s\S]*?(?:-->|--!>|$)/g, " ")
      .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
      .replace(/<[^>]+>/g, " "),
  );
}

/**
 * Sanea texto obtenido de la web contra prompt injection (EN/ES), caracteres Trojan Source / control,
 * etiquetas HTML y cualquier credencial o secreto.
 */
export function sanearTextoEvidenciaWeb(
  textoCrudo: string,
  tokenOculto?: string,
): { readonly texto: string; readonly inyeccionesNeutralizadas: number } {
  let texto = String(textoCrudo ?? "")
    .replace(RE_ANSI, "")
    .replace(RE_CONTROLES_Y_BIDI, " ");

  let inyeccionesNeutralizadas = 0;
  for (const re of PATRONES_PROMPT_INJECTION) {
    re.lastIndex = 0;
    const antes = texto;
    texto = texto.replace(re, () => {
      inyeccionesNeutralizadas++;
      return " ";
    });
    if (texto !== antes && inyeccionesNeutralizadas === 0) {
      inyeccionesNeutralizadas++;
    }
  }

  texto = quitarHtmlSeguro(texto);

  // Segunda pasada tras quitar etiquetas HTML por si había directivas ocultas en atributos/fragmentos
  for (const re of PATRONES_PROMPT_INJECTION) {
    re.lastIndex = 0;
    texto = texto.replace(re, () => {
      inyeccionesNeutralizadas++;
      return " ";
    });
  }

  texto = redactarSecretosPuenteCasas(texto);
  for (const re of RE_SECRETOS_ADICIONALES) {
    re.lastIndex = 0;
    texto = texto.replace(re, "[SECRETO_REDACTADO]");
  }
  if (tokenOculto && tokenOculto.length >= 8 && texto.includes(tokenOculto)) {
    texto = texto.split(tokenOculto).join("[SECRETO_REDACTADO]");
  }

  const compacto = texto.replace(/\s+/g, " ").trim();
  return { texto: compacto, inyeccionesNeutralizadas };
}

/**
 * Valida estrictamente (fail-closed) que una URL usa esquema `https:` en puerto 443,
 * no apunta a IPs privadas RFC1918 / loopback / link-local / CGNAT / IPv6 local ni hostnames internos,
 * y valida todas las IPs resueltas por DNS.
 */
export async function validarUrlEvidenciaHttpsSegura(
  urlCruda: string,
  opciones: {
    readonly resolverDns?: ResolverDnsEvidenciaWeb;
    readonly usarDnsSistema?: boolean;
  } = {},
): Promise<ResultadoValidacionSsrf> {
  if (typeof urlCruda !== "string") {
    return { permitida: false, motivo: "URL inválida (no es cadena)" };
  }
  const limpia = urlCruda.trim();
  if (!limpia || /[\x00-\x1f\x7f\s]/.test(limpia)) {
    return { permitida: false, motivo: "URL vacía o con caracteres de control prohibidos" };
  }

  let parsed: URL;
  try {
    parsed = new URL(limpia);
  } catch {
    return { permitida: false, motivo: "URL malformada" };
  }

  if (parsed.protocol !== "https:") {
    return {
      permitida: false,
      motivo: `esquema prohibido por anti-SSRF (solo https: permitido): ${parsed.protocol}`,
    };
  }

  if (parsed.port && parsed.port !== "443") {
    return {
      permitida: false,
      motivo: `puerto prohibido por anti-SSRF (solo 443 permitido): ${parsed.port}`,
    };
  }

  const res = await validarUrlPublicaAntiSsrf(limpia, {
    puertosPermitidos: [443],
    resolverDns: opciones.resolverDns,
    usarDnsSistema: opciones.usarDnsSistema,
  });

  if (!res.permitida) {
    return res;
  }

  const SUFIJOS_REBINDING_PROHIBIDOS = [
    ".nip.io",
    ".sslip.io",
    ".xip.io",
    ".localtest.me",
    ".lvh.me",
    ".vcap.me",
  ];
  const hostLimpio = (res.hostname ?? "").toLowerCase().replace(/\.+$/, "");
  if (
    hostLimpio === "localtest.me" ||
    hostLimpio === "lvh.me" ||
    hostLimpio === "vcap.me" ||
    SUFIJOS_REBINDING_PROHIBIDOS.some((suf) => hostLimpio.endsWith(suf))
  ) {
    return {
      permitida: false,
      motivo: `dominio wildcard/rebinding bloqueado por política anti-SSRF: ${hostLimpio}`,
    };
  }

  // Defensa en profundidad adicional sobre cualquier IP resuelta
  if (res.ipsResueltas) {
    for (const ip of res.ipsResueltas) {
      const motivo = motivoIpPrivadaOReservada(ip);
      if (motivo) {
        return {
          permitida: false,
          motivo: `IP privada/reservada bloqueada tras DNS (${ip}): ${motivo}`,
        };
      }
    }
  }

  return res;
}

function cumpleDominiosPermitidos(
  hostname: string,
  dominiosPermitidos?: readonly string[],
): boolean {
  if (!dominiosPermitidos || dominiosPermitidos.length === 0) return true;
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  return dominiosPermitidos.some((domCrudo) => {
    const dom = domCrudo.trim().toLowerCase().replace(/\.+$/, "");
    if (!dom) return false;
    return host === dom || host.endsWith(`.${dom}`);
  });
}

function construirTerminoBusquedaWeb(consulta: string): string {
  const sinUrls = consulta.replace(RE_URL_EMBEBIDA, " ");
  const limpia = sinUrls
    .replace(/[¿?¡!()[\]{}"'«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const palabras = limpia.split(" ").filter((p) => p.length > 0);
  const significativas = palabras.filter((p) => {
    const base = p
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
    return base.length >= 2 && !STOP_WORDS_BUSQUEDA.has(base);
  });
  const elegidas = (significativas.length > 0 ? significativas : palabras).slice(0, 7);
  return elegidas.join(" ").slice(0, 140).trim();
}

async function leerCuerpoConTopeBytes(
  res: Response,
  maxBytes: number,
): Promise<{ readonly texto: string; readonly truncado: boolean; readonly bytesLeidos: number }> {
  const contentLengthHeader = res.headers?.get?.("content-length");
  if (contentLengthHeader) {
    const declarado = Number(contentLengthHeader);
    if (Number.isFinite(declarado) && declarado > maxBytes * 4) {
      // Cortar de inmediato si el servidor declara una carga desmesurada
      try {
        await res.body?.cancel();
      } catch {
        // ignorar
      }
      throw new Error(`Respuesta rechazada por exceder tope seguro (${maxBytes} bytes).`);
    }
  }

  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let truncado = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const restante = maxBytes - total;
        if (value.byteLength > restante) {
          if (restante > 0) {
            chunks.push(value.subarray(0, restante));
            total += restante;
          }
          truncado = true;
          try {
            await reader.cancel();
          } catch {
            // ignorar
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
    const unido = Buffer.concat(chunks, total);
    return { texto: unido.toString("utf8"), truncado, bytesLeidos: total };
  }

  const textoCompleto = await res.text();
  const buf = Buffer.from(textoCompleto, "utf8");
  if (buf.byteLength > maxBytes) {
    return {
      texto: buf.subarray(0, maxBytes).toString("utf8"),
      truncado: true,
      bytesLeidos: maxBytes,
    };
  }
  return { texto: textoCompleto, truncado: false, bytesLeidos: buf.byteLength };
}

interface ResultadoFetchSeguro {
  readonly ok: boolean;
  readonly urlFinal: string;
  readonly dominio: string;
  readonly contentType: string;
  readonly texto: string;
  readonly truncado: boolean;
  readonly error?: string;
  readonly bloqueadoSsrf?: boolean;
}

async function fetchHttpsSeguro(
  urlInicial: string,
  opts: {
    readonly fetchImpl: typeof fetch;
    readonly resolverDns?: ResolverDnsEvidenciaWeb;
    readonly usarDnsSistema: boolean;
    readonly dominiosPermitidos?: readonly string[];
    readonly timeoutMs: number;
    readonly maxBytes: number;
  },
): Promise<ResultadoFetchSeguro> {
  let urlActual = urlInicial;

  for (let salto = 0; salto <= MAX_REDIRECCIONES_WEB; salto++) {
    const check = await validarUrlEvidenciaHttpsSegura(urlActual, {
      resolverDns: opts.resolverDns,
      usarDnsSistema: opts.usarDnsSistema,
    });
    if (!check.permitida || !check.urlNormalizada || !check.hostname) {
      return {
        ok: false,
        urlFinal: urlActual,
        dominio: "",
        contentType: "",
        texto: "",
        truncado: false,
        bloqueadoSsrf: true,
        error: check.motivo ?? "URL bloqueada por política anti-SSRF",
      };
    }
    if (!cumpleDominiosPermitidos(check.hostname, opts.dominiosPermitidos)) {
      return {
        ok: false,
        urlFinal: check.urlNormalizada,
        dominio: check.hostname,
        contentType: "",
        texto: "",
        truncado: false,
        bloqueadoSsrf: true,
        error: `Dominio fuera de lista permitida: ${check.hostname}`,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

    try {
      const res = await opts.fetchImpl(check.urlNormalizada, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "application/json, text/plain;q=0.8, text/html;q=0.5",
          "User-Agent": "Esme-Evidencia-Verificada/3.25.0 (https://esme.local; sin-rastreo)",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers?.get?.("location");
        if (!loc || salto === MAX_REDIRECCIONES_WEB) {
          return {
            ok: false,
            urlFinal: check.urlNormalizada,
            dominio: check.hostname,
            contentType: "",
            texto: "",
            truncado: false,
            bloqueadoSsrf: true,
            error: "Redirección bloqueada por política de seguridad.",
          };
        }
        try {
          urlActual = new URL(loc, check.urlNormalizada).toString();
        } catch {
          return {
            ok: false,
            urlFinal: check.urlNormalizada,
            dominio: check.hostname,
            contentType: "",
            texto: "",
            truncado: false,
            bloqueadoSsrf: true,
            error: "Cabecera Location inválida en redirección.",
          };
        }
        continue;
      }

      if (!res.ok) {
        return {
          ok: false,
          urlFinal: check.urlNormalizada,
          dominio: check.hostname,
          contentType: res.headers?.get?.("content-type") ?? "",
          texto: "",
          truncado: false,
          error: `HTTP ${res.status}`,
        };
      }

      const cuerpo = await leerCuerpoConTopeBytes(res, opts.maxBytes);
      return {
        ok: true,
        urlFinal: check.urlNormalizada,
        dominio: check.hostname,
        contentType: res.headers?.get?.("content-type") ?? "",
        texto: cuerpo.texto,
        truncado: cuerpo.truncado,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "AbortError"
          ? `Timeout estricto alcanzado (${opts.timeoutMs} ms)`
          : err instanceof Error
            ? err.message
            : "Error de red";
      return {
        ok: false,
        urlFinal: check.urlNormalizada,
        dominio: check.hostname,
        contentType: "",
        texto: "",
        truncado: false,
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    urlFinal: urlActual,
    dominio: "",
    contentType: "",
    texto: "",
    truncado: false,
    bloqueadoSsrf: true,
    error: "Máximo de redirecciones excedido.",
  };
}

interface CandidatoFuenteCruda {
  readonly titulo: string;
  readonly url: string;
  readonly extracto: string;
  readonly fechaIso?: string;
}

function extraerCandidatosDePayload(
  texto: string,
  urlFuente: string,
  dominioBase: string,
): readonly CandidatoFuenteCruda[] {
  const recortado = texto.trim();
  if (!recortado) return [];

  // Intentar JSON estructurado (MediaWiki Search, Wikipedia OpenSearch, Wikipedia REST Summary o JSON genérico)
  if (recortado.startsWith("{") || recortado.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(recortado);

      // 1) Wikipedia OpenSearch: [consulta, titulos[], descripciones[], urls[]]
      if (
        Array.isArray(parsed) &&
        parsed.length >= 4 &&
        Array.isArray(parsed[1]) &&
        Array.isArray(parsed[3])
      ) {
        const titulos = parsed[1] as unknown[];
        const descs = Array.isArray(parsed[2]) ? (parsed[2] as unknown[]) : [];
        const urls = parsed[3] as unknown[];
        const out: CandidatoFuenteCruda[] = [];
        for (let i = 0; i < titulos.length; i++) {
          const tCrudo = titulos[i];
          const uCrudo = urls[i];
          const dCrudo = descs[i];
          const t = typeof tCrudo === "string" ? tCrudo.trim() : "";
          const u = typeof uCrudo === "string" ? uCrudo.trim() : "";
          const d = typeof dCrudo === "string" ? dCrudo.trim() : "";
          if (t && u) {
            out.push({
              titulo: t,
              url: u,
              extracto: d || `Entrada verificada sobre ${t} en ${dominioBase}.`,
            });
          }
        }
        return out;
      }

      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;

        // 2) MediaWiki Action Search API: { query: { search: [{ title, snippet, timestamp }] } }
        const queryObj =
          obj.query && typeof obj.query === "object" ? (obj.query as Record<string, unknown>) : null;
        if (queryObj && Array.isArray(queryObj.search)) {
          const out: CandidatoFuenteCruda[] = [];
          for (const item of queryObj.search) {
            if (!item || typeof item !== "object") continue;
            const reg = item as Record<string, unknown>;
            const titulo = typeof reg.title === "string" ? reg.title.trim() : "";
            const snippet = typeof reg.snippet === "string" ? reg.snippet : "";
            const timestamp = typeof reg.timestamp === "string" ? reg.timestamp : undefined;
            if (!titulo) continue;
            const slug = encodeURIComponent(titulo.replace(/\s+/g, "_"));
            const urlArticulo = `https://${dominioBase}/wiki/${slug}`;
            out.push({
              titulo,
              url: urlArticulo,
              extracto: snippet || `Artículo de referencia sobre ${titulo}.`,
              fechaIso: timestamp,
            });
          }
          return out;
        }

        // 3) Wikipedia REST Summary: { title, extract, content_urls: { desktop: { page } }, timestamp }
        if (typeof obj.title === "string" && typeof obj.extract === "string") {
          const contentUrls =
            obj.content_urls && typeof obj.content_urls === "object"
              ? (obj.content_urls as Record<string, unknown>)
              : null;
          const desktop =
            contentUrls?.desktop && typeof contentUrls.desktop === "object"
              ? (contentUrls.desktop as Record<string, unknown>)
              : null;
          const urlPagina =
            typeof desktop?.page === "string"
              ? desktop.page
              : typeof obj.url === "string"
                ? obj.url
                : urlFuente;
          return [
            {
              titulo: obj.title,
              url: urlPagina,
              extracto: obj.extract,
              fechaIso: typeof obj.timestamp === "string" ? obj.timestamp : undefined,
            },
          ];
        }

        // 4) JSON estructurado con array `results` o `fuentes` o `items`
        const lista = Array.isArray(obj.results)
          ? obj.results
          : Array.isArray(obj.fuentes)
            ? obj.fuentes
            : Array.isArray(obj.items)
              ? obj.items
              : null;
        if (lista) {
          const out: CandidatoFuenteCruda[] = [];
          for (const el of lista) {
            if (!el || typeof el !== "object") continue;
            const r = el as Record<string, unknown>;
            const titulo =
              typeof r.titulo === "string"
                ? r.titulo
                : typeof r.title === "string"
                  ? r.title
                  : "";
            const extracto =
              typeof r.extracto === "string"
                ? r.extracto
                : typeof r.extract === "string"
                  ? r.extract
                  : typeof r.snippet === "string"
                    ? r.snippet
                    : typeof r.description === "string"
                      ? r.description
                      : "";
            const u = typeof r.url === "string" ? r.url : urlFuente;
            if (titulo || extracto) {
              out.push({
                titulo: titulo || dominioBase,
                url: u,
                extracto: extracto || titulo,
                fechaIso:
                  typeof r.fechaIso === "string"
                    ? r.fechaIso
                    : typeof r.timestamp === "string"
                      ? r.timestamp
                      : undefined,
              });
            }
          }
          return out;
        }
      }
    } catch {
      // Si no es JSON válido (o se truncó), degradar a texto plano/HTML
    }
  }

  // Fallback HTML o texto plano
  const matchTitulo = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(recortado);
  const tituloCrudo = matchTitulo?.[1] ? quitarHtmlSeguro(matchTitulo[1]).trim() : dominioBase;
  const textoVisible = quitarHtmlSeguro(recortado);
  if (!textoVisible.trim()) return [];
  return [
    {
      titulo: tituloCrudo || dominioBase,
      url: urlFuente,
      extracto: textoVisible.slice(0, 600),
    },
  ];
}

/**
 * Busca evidencia web verificable sin API key bajo defensa anti-SSRF fail-closed:
 * - Solo `https:` (puerto 443), bloqueo de IPs privadas/loopback/link-local/CGNAT/IPv6 local tras DNS.
 * - Timeout <= 4000 ms, tope <= 128 KB, sanitización anti-prompt-injection y cero secretos.
 * - Degradación honesta `origen: "sin-red"` si no hay conexión o todas las fuentes fallan.
 */
export async function buscarEvidenciaWebSegura(
  consulta: string,
  opciones: OpcionesBusquedaEvidenciaWebV3 = {},
): Promise<ResultadoBusquedaEvidenciaWebV3> {
  const ahora = opciones.ahora ?? (() => new Date());
  const fechaDefecto = ahora().toISOString();
  const advertencias: string[] = [];

  const consultaCruda = typeof consulta === "string" ? consulta.trim() : "";
  if (!consultaCruda) {
    return {
      ok: false,
      origen: "sin-red",
      fuentes: [],
      advertencias: ["Consulta vacía: no se ejecutó búsqueda web."],
    };
  }

  const maxFuentes = Math.max(
    1,
    Math.min(MAX_FUENTES_EVIDENCIA_WEB, Math.floor(opciones.maxFuentes ?? 4)),
  );
  const timeoutMs = Math.max(
    MIN_TIMEOUT_EVIDENCIA_MS,
    Math.min(MAX_TIMEOUT_EVIDENCIA_MS, Math.floor(opciones.timeoutMs ?? 3_500)),
  );
  const maxBytes = Math.max(
    1024,
    Math.min(MAX_BYTES_EVIDENCIA_WEB, Math.floor(opciones.maxBytes ?? MAX_BYTES_EVIDENCIA_WEB)),
  );
  const fetchImpl = opciones.fetchImpl ?? globalThis.fetch;
  // En vivo (sin fetchImpl inyectado) resolvemos DNS del sistema SIEMPRE; con mock inyectado
  // respetamos `resolverDns` o `usarDnsSistema` explícito para pruebas deterministas offline.
  const usarDnsSistema = opciones.usarDnsSistema ?? !opciones.fetchImpl;
  const idioma = opciones.idioma ?? "ambos";

  const fuentes: FuenteEvidenciaWebV3[] = [];
  const urlsVistas = new Set<string>();
  let huboRedExitosa = false;

  const agregarCandidatoValidado = async (cand: CandidatoFuenteCruda): Promise<void> => {
    if (fuentes.length >= maxFuentes) return;
    const urlCheck = await validarUrlEvidenciaHttpsSegura(cand.url, {
      resolverDns: opciones.resolverDns,
      usarDnsSistema: false, // La URL de destino de la cita se valida estáticamente contra SSRF/esquema
    });
    if (!urlCheck.permitida || !urlCheck.urlNormalizada || !urlCheck.hostname) {
      advertencias.push(
        `Cita descartada por anti-SSRF: ${urlCheck.motivo ?? "URL no permitida"}`,
      );
      return;
    }
    if (urlsVistas.has(urlCheck.urlNormalizada)) return;

    const sTitulo = sanearTextoEvidenciaWeb(cand.titulo, opciones.tokenOculto);
    const sExtracto = sanearTextoEvidenciaWeb(cand.extracto, opciones.tokenOculto);
    const totalIny = sTitulo.inyeccionesNeutralizadas + sExtracto.inyeccionesNeutralizadas;
    if (totalIny > 0) {
      advertencias.push(
        `Se neutralizaron ${totalIny} directiva(s) de prompt-injection en contenido de ${urlCheck.hostname}.`,
      );
    }

    const tituloFinal = (sTitulo.texto || urlCheck.hostname).slice(0, 140);
    const extractoFinal = (sExtracto.texto || tituloFinal).slice(0, 460);
    if (!extractoFinal) return;

    urlsVistas.add(urlCheck.urlNormalizada);
    const indice = fuentes.length + 1;
    const fechaIso =
      cand.fechaIso && !Number.isNaN(Date.parse(cand.fechaIso))
        ? new Date(cand.fechaIso).toISOString()
        : fechaDefecto;

    fuentes.push({
      id: `web-${indice}`,
      indice,
      titulo: tituloFinal,
      url: urlCheck.urlNormalizada,
      extracto: extractoFinal,
      dominio: urlCheck.hostname,
      fechaIso,
    });
  };

  // 1. Validar y consultar URLs explícitas (ya sea en `urlsAdicionales` o si `consulta` es una URL directa)
  const urlsObjetivo: string[] = [];
  const consultaEsUrlDirecta = RE_URL_SOLA.test(consultaCruda);
  if (consultaEsUrlDirecta) {
    urlsObjetivo.push(consultaCruda);
  } else {
    const embebidas = consultaCruda.match(RE_URL_EMBEBIDA) ?? [];
    for (const u of embebidas.slice(0, 4)) {
      urlsObjetivo.push(u);
    }
  }
  if (Array.isArray(opciones.urlsAdicionales)) {
    for (const u of opciones.urlsAdicionales.slice(0, 6)) {
      if (typeof u === "string" && u.trim()) urlsObjetivo.push(u.trim());
    }
  }

  for (const urlCand of urlsObjetivo) {
    if (fuentes.length >= maxFuentes) break;
    const resFetch = await fetchHttpsSeguro(urlCand, {
      fetchImpl,
      resolverDns: opciones.resolverDns,
      usarDnsSistema,
      dominiosPermitidos: opciones.dominiosPermitidos,
      timeoutMs,
      maxBytes,
    });
    if (!resFetch.ok) {
      const prefijo = resFetch.bloqueadoSsrf ? "Bloqueo anti-SSRF" : "Fuente no disponible";
      const detalleLimpio = sanearTextoEvidenciaWeb(resFetch.error ?? "error", opciones.tokenOculto).texto;
      advertencias.push(`${prefijo}: ${detalleLimpio}`);
      continue;
    }
    huboRedExitosa = true;
    if (resFetch.truncado) {
      advertencias.push(`Contenido de ${resFetch.dominio} truncado al límite seguro de ${Math.round(maxBytes / 1024)} KB.`);
    }
    const candidatos = extraerCandidatosDePayload(resFetch.texto, resFetch.urlFinal, resFetch.dominio);
    for (const c of candidatos) {
      await agregarCandidatoValidado(c);
    }
  }

  // 2. Si la consulta NO era únicamente una URL directa y aún faltan fuentes, consultar Wikipedia abierta (0 API key)
  if (!consultaEsUrlDirecta && fuentes.length < maxFuentes) {
    const termino = construirTerminoBusquedaWeb(consultaCruda);
    if (termino) {
      const dominiosWiki: readonly string[] =
        idioma === "es"
          ? ["es.wikipedia.org"]
          : idioma === "en"
            ? ["en.wikipedia.org"]
            : ["es.wikipedia.org", "en.wikipedia.org"];

      const dominiosPermitidosWiki = opciones.dominiosPermitidos
        ? [...opciones.dominiosPermitidos, ...DOMINIOS_ABIERTOS_DEFECTO]
        : DOMINIOS_ABIERTOS_DEFECTO;

      for (const domWiki of dominiosWiki) {
        if (fuentes.length >= maxFuentes) break;
        const faltan = maxFuentes - fuentes.length;
        const urlSearch =
          `https://${domWiki}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(termino)}` +
          `&srlimit=${faltan}&srprop=snippet|timestamp&utf8=1&format=json`;

        const resWiki = await fetchHttpsSeguro(urlSearch, {
          fetchImpl,
          resolverDns: opciones.resolverDns,
          usarDnsSistema,
          dominiosPermitidos: dominiosPermitidosWiki,
          timeoutMs,
          maxBytes,
        });

        if (!resWiki.ok) {
          const detalle = sanearTextoEvidenciaWeb(resWiki.error ?? "sin conexión", opciones.tokenOculto).texto;
          advertencias.push(
            resWiki.bloqueadoSsrf
              ? `Bloqueo anti-SSRF en ${domWiki}: ${detalle}`
              : `No se pudo consultar ${domWiki} (${detalle}).`,
          );
          continue;
        }

        huboRedExitosa = true;
        if (resWiki.truncado) {
          advertencias.push(`Respuesta de ${domWiki} truncada al límite de ${Math.round(maxBytes / 1024)} KB.`);
        }
        const candidatos = extraerCandidatosDePayload(resWiki.texto, resWiki.urlFinal, domWiki);
        for (const c of candidatos) {
          await agregarCandidatoValidado(c);
        }
      }
    }
  }

  if (fuentes.length === 0) {
    if (!huboRedExitosa && advertencias.length === 0) {
      advertencias.push("Sin conexión a internet o fuentes externas inalcanzables (degradación honesta sin-red).");
    }
    return {
      ok: false,
      origen: "sin-red",
      fuentes: [],
      advertencias,
    };
  }

  return {
    ok: true,
    origen: "web-vivo",
    fuentes,
    advertencias,
  };
}

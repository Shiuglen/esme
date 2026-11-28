// Motor de Deep Research Autónomo Verificado (Palanca P12 — Clean-Room):
// - Recolección multi-fuente segura (URLs públicas con bloqueo estricto anti-SSRF IPv4/IPv6/DNS/redirecciones,
//   cabecera honesta `Agent/Esme`, paro limpio ante HTTP 401/403/429/CAPTCHA/login sin evasión jamás;
//   más archivos locales Markdown/Obsidian, marcadores X normalizados y ficheros públicos de repo).
// - Limpieza HTML sin ejecución y en una sola pasada, etiquetado invariable `origenNoConfiable: true` /
//   `esInstruccionEjecutable: false` + neutralización de prompt-injection reutilizando `absorcion-fuentes.ts`.
// - Extracción de afirmaciones atómicas, detección de contradicciones (polaridad, negación textual y conflicto numérico),
//   cita exacta con SHA-256 + re-anclaje en disco con `reAnclarCitasPorSnippet`, etiquetas estrictas
//   `PROBADO` / `LEÍDO` / `HIPÓTESIS`, validación con `verificarDominio("investigacion")` y recibo sellado SHA-256.
import { createHash, timingSafeEqual } from "node:crypto";
import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import path from "node:path";
import {
  verificarDominio,
  verificarSelloVeredictoDominio,
  type AfirmacionInvestigacion,
  type VeredictoDominio,
} from "../artefactos/verificador-dominios.js";
import { reAnclarCitasPorSnippet } from "../dirigir/citas.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import {
  ingerirMarcadoresX,
  ingerirMarkdownObsidian,
  neutralizarPromptInjection,
  normalizarUrlCanonica,
  type ItemFuenteIngerido,
} from "../rutinas/absorcion-fuentes.js";
import { verificarSinSymlinksAncestrosRuta } from "../rutinas/bandeja-decisiones.js";

export const USER_AGENT_ESME = "Agent/Esme/1.0 (+https://esme.local/research; clean-room-verified)";
export const MAX_BYTES_RESPUESTA_WEB = 512 * 1024; // 512 KiB por defecto
export const MAX_BYTES_RESPUESTA_WEB_TECHO = 2 * 1024 * 1024; // 2 MiB techo duro
export const MAX_REDIRECCIONES_WEB = 3;
export const MAX_REDIRECCIONES_WEB_TECHO = 5;
const MAX_ENTIDADES_HTML = 4000;
const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export type EtiquetaEvidenciaResearch = "PROBADO" | "LEÍDO" | "HIPÓTESIS";

export type EstadoRecoleccionFuente =
  | "verificada"
  | "bloqueada-ssrf"
  | "bloqueada-captcha"
  | "bloqueada-acceso"
  | "bloqueada-login"
  | "bloqueada-politica"
  | "error-red";

export interface RespuestaHttpResearch {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body: string;
  readonly urlFinal?: string;
}

export type AdaptadorHttpResearch = (solicitud: {
  readonly url: string;
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly maxBytes: number;
}) => Promise<RespuestaHttpResearch>;

export type ResolverDnsResearch = (hostname: string) => Promise<readonly string[]>;

export type EntradaFuenteDeepResearch =
  | {
      readonly tipo: "url";
      readonly id?: string;
      readonly url: string;
    }
  | {
      readonly tipo: "archivo-local";
      readonly id?: string;
      readonly rutaRelativa: string;
      readonly etiquetaEvidencia?: "LEÍDO" | "PROBADO";
    }
  | {
      readonly tipo: "obsidian-md";
      readonly id?: string;
      readonly rutaRelativa: string;
      readonly contenido: string;
      readonly fecha?: string;
    }
  | {
      readonly tipo: "marcadores-x";
      readonly id?: string;
      readonly datos: string | readonly Record<string, unknown>[];
    }
  | {
      readonly tipo: "repo-local";
      readonly id?: string;
      readonly rutaRelativa: string;
    };

export interface AfirmacionCandidataResearch {
  readonly id?: string;
  readonly texto: string;
  readonly tipo?: "hecho" | "inferencia" | "hipotesis";
  readonly etiquetaEvidencia?: EtiquetaEvidenciaResearch;
  readonly fuenteId: string;
  readonly fragmentoCita: string;
  readonly archivoLocal?: string;
  readonly linea?: number;
  readonly tema?: string;
  readonly polaridad?: "afirma" | "niega";
  readonly metricaNumerica?: {
    readonly sujeto: string;
    readonly metrica: string;
    readonly valor: number;
    readonly unidad?: string;
  };
}

export interface SolicitudDeepResearch {
  readonly consulta: string;
  readonly fuentes: readonly EntradaFuenteDeepResearch[];
  readonly afirmacionesCandidatas?: readonly AfirmacionCandidataResearch[];
  readonly carpetaLocal?: string;
  readonly adaptadorHttp?: AdaptadorHttpResearch;
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly maxRedirecciones?: number;
  readonly maxBytesRespuesta?: number;
  readonly timeoutMs?: number;
  readonly maxAfirmacionesAutoPorFuente?: number;
  readonly puertosPermitidos?: readonly number[];
}

export interface FuenteRecolectadaResearch {
  readonly id: string;
  readonly tipo: EntradaFuenteDeepResearch["tipo"];
  readonly ubicacion: string;
  readonly estado: EstadoRecoleccionFuente;
  readonly verificada: boolean;
  readonly motivoBloqueo?: string;
  readonly httpStatus?: number;
  readonly sha256Contenido: string;
  readonly textoLimpioNeutralizado: string;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly promptInjectionDetectado: boolean;
  readonly patronesInjection: readonly string[];
  readonly redireccionesSeguidas?: readonly string[];
}

export interface CitaAncladaResearch {
  readonly fuenteId: string;
  readonly ubicacion: string;
  readonly fragmento: string;
  readonly sha256Fragmento: string;
  readonly sha256Fuente: string;
  readonly verificadaEnFuente: boolean;
  readonly reAnclajeLocal?: {
    readonly archivo: string;
    readonly lineaOriginal: number;
    readonly lineaFinal: number;
    readonly reAnclada: boolean;
    readonly estado: string;
  };
}

export interface AfirmacionVerificadaResearch {
  readonly id: string;
  readonly texto: string;
  readonly tipo: "hecho" | "inferencia" | "hipotesis";
  readonly etiquetaEvidencia: EtiquetaEvidenciaResearch;
  readonly citas: readonly CitaAncladaResearch[];
  readonly tema?: string;
  readonly polaridad?: "afirma" | "niega";
  readonly metricaNumerica?: {
    readonly sujeto: string;
    readonly metrica: string;
    readonly valor: number;
    readonly unidad?: string;
  };
}

export interface ContradiccionResearch {
  readonly tipo: "polaridad-tema" | "negacion-textual" | "conflicto-numerico";
  readonly afirmacionIds: readonly string[];
  readonly descripcion: string;
}

export interface ReciboDeepResearch {
  readonly version: 1;
  readonly consulta: string;
  readonly generadoEn: string;
  readonly userAgentUsado: string;
  readonly fuentes: readonly FuenteRecolectadaResearch[];
  readonly fuentesBloqueadas: readonly {
    readonly id: string;
    readonly ubicacion: string;
    readonly estado: Exclude<EstadoRecoleccionFuente, "verificada">;
    readonly motivo: string;
  }[];
  readonly afirmaciones: readonly AfirmacionVerificadaResearch[];
  readonly afirmacionesDescartadas: readonly {
    readonly id: string;
    readonly motivo: string;
  }[];
  readonly contradicciones: readonly ContradiccionResearch[];
  readonly inyeccionesNeutralizadas: number;
  readonly veredictoDominio: VeredictoDominio;
  readonly resumenMarkdown: string;
  readonly selloSha256: string;
}

// =====================================================================================================================
// 1. Defensa Estricta Anti-SSRF (IPv4, IPv6, IPv4-mapped, NAT64, 6to4, hostnames locales, DNS y redirecciones)
// =====================================================================================================================

const HOSTNAMES_PRIVADOS_EXACTOS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "broadcasthost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
  "metadata.azure.internal",
]);

const SUFIJOS_HOSTNAME_PRIVADOS = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".lan",
  ".intranet",
  ".corp",
];

function parsearIpv4Entero(ip: string): number | null {
  const partes = ip.split(".");
  if (partes.length !== 4) return null;
  let acc = 0;
  for (const p of partes) {
    if (!/^\d{1,3}$/.test(p)) return null;
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    acc = (acc * 256) + n;
  }
  return acc >>> 0;
}

function esIpv4PrivadaOReservadaInt(n: number): string | null {
  const a = (n >>> 24) & 0xff;
  const b = (n >>> 16) & 0xff;
  const c = (n >>> 8) & 0xff;
  if (a === 0) return "0.0.0.0/8 (red actual)";
  if (a === 10) return "10.0.0.0/8 (RFC1918 privada)";
  if (a === 100 && b >= 64 && b <= 127) return "100.64.0.0/10 (CGNAT RFC6598)";
  if (a === 127) return "127.0.0.0/8 (loopback)";
  if (a === 169 && b === 254) return "169.254.0.0/16 (link-local / cloud metadata)";
  if (a === 172 && b >= 16 && b <= 31) return "172.16.0.0/12 (RFC1918 privada)";
  if (a === 192 && b === 0 && c === 0) return "192.0.0.0/24 (IETF reservada)";
  if (a === 192 && b === 0 && c === 2) return "192.0.2.0/24 (TEST-NET-1)";
  if (a === 192 && b === 88 && c === 99) return "192.88.99.0/24 (6to4 relay)";
  if (a === 192 && b === 168) return "192.168.0.0/16 (RFC1918 privada)";
  if (a === 198 && (b === 18 || b === 19)) return "198.18.0.0/15 (benchmarking)";
  if (a === 198 && b === 51 && c === 100) return "198.51.100.0/24 (TEST-NET-2)";
  if (a === 203 && b === 0 && c === 113) return "203.0.113.0/24 (TEST-NET-3)";
  if (a >= 224) return "224.0.0.0/4+ (multicast / reservada / broadcast)";
  return null;
}

function expandirIpv6AGrupos(raw: string): number[] | null {
  let s = raw.trim().toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  if (!s || s.includes("%")) return null; // rechazar zone IDs (link-local)

  // Manejar sufijo IPv4 embebido (p. ej. ::ffff:127.0.0.1 o ::169.254.169.254)
  const ultimoDosPuntos = s.lastIndexOf(":");
  if (ultimoDosPuntos >= 0 && s.slice(ultimoDosPuntos + 1).includes(".")) {
    const ipv4Parte = s.slice(ultimoDosPuntos + 1);
    const ipv4Int = parsearIpv4Entero(ipv4Parte);
    if (ipv4Int === null) return null;
    const hi = ((ipv4Int >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Int & 0xffff).toString(16);
    s = `${s.slice(0, ultimoDosPuntos + 1)}${hi}:${lo}`;
  }

  const partesDoble = s.split("::");
  if (partesDoble.length > 2) return null;

  const parsearSegmento = (seg: string): number[] | null => {
    if (!seg) return [];
    const tokens = seg.split(":");
    const out: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
      out.push(Number.parseInt(t, 16));
    }
    return out;
  };

  if (partesDoble.length === 1) {
    const g = parsearSegmento(partesDoble[0]!);
    return g && g.length === 8 ? g : null;
  }

  const izq = parsearSegmento(partesDoble[0]!);
  const der = parsearSegmento(partesDoble[1]!);
  if (!izq || !der) return null;
  const faltan = 8 - (izq.length + der.length);
  if (faltan < 1) return null;
  return [...izq, ...new Array<number>(faltan).fill(0), ...der];
}

/** Comprueba si una dirección IPv4 o IPv6 es privada, loopback, link-local, metadata o reservada. */
export function motivoIpPrivadaOReservada(ipCruda: string): string | null {
  let ip = ipCruda.trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  if (!ip) return "dirección IP vacía";
  if (ip.includes("%")) return "dirección IPv6 con identificador de zona (link-local)";

  const v4 = parsearIpv4Entero(ip);
  if (v4 !== null) {
    return esIpv4PrivadaOReservadaInt(v4);
  }

  const g = expandirIpv6AGrupos(ip);
  if (!g) {
    // Si tiene formato de IP numérica ofuscada (entero decimal, hex, octal o IPv4 acortada), bloquear fail-closed
    if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(ip) || /^[\da-fx.]+$/i.test(ip)) {
      return "representación numérica/ofuscada de IP prohibida";
    }
    return null;
  }

  const todosCeroHasta6 = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
  // ::/128 (unspecified) y ::1/128 (loopback)
  if (todosCeroHasta6 && g[6] === 0 && g[7] === 0) return "::/128 (IPv6 sin especificar)";
  if (todosCeroHasta6 && g[6] === 0 && g[7] === 1) return "::1/128 (IPv6 loopback)";

  // IPv4-mapped ::ffff:a.b.c.d
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    const emb = (((g[6]! << 16) | g[7]!) >>> 0);
    const motivoV4 = esIpv4PrivadaOReservadaInt(emb);
    return motivoV4 ? `IPv4-mapped IPv6 (${motivoV4})` : "IPv4-mapped IPv6 bloqueada por política SSRF";
  }
  // IPv4-translated ::ffff:0:a.b.c.d (RFC 2765)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    const emb = (((g[6]! << 16) | g[7]!) >>> 0);
    const motivoV4 = esIpv4PrivadaOReservadaInt(emb);
    return motivoV4 ? `IPv4-translated IPv6 (${motivoV4})` : "IPv4-translated IPv6 bloqueada por política SSRF";
  }
  // IPv4-compatible ::a.b.c.d (obsoleta)
  if (todosCeroHasta6 && (g[6]! !== 0 || g[7]! > 1)) {
    const emb = (((g[6]! << 16) | g[7]!) >>> 0);
    const motivoV4 = esIpv4PrivadaOReservadaInt(emb);
    return motivoV4 ? `IPv4-compatible IPv6 (${motivoV4})` : "IPv4-compatible IPv6 obsoleta";
  }
  // NAT64 64:ff9b::/96 y 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1)) {
    const emb = (((g[6]! << 16) | g[7]!) >>> 0);
    const motivoV4 = esIpv4PrivadaOReservadaInt(emb);
    return motivoV4 ? `NAT64 (${motivoV4})` : "rango NAT64 reservado";
  }
  // 6to4 2002::/16 (contiene IPv4 en g[1], g[2])
  if (g[0] === 0x2002) {
    const emb = (((g[1]! << 16) | g[2]!) >>> 0);
    const motivoV4 = esIpv4PrivadaOReservadaInt(emb);
    if (motivoV4) return `6to4 (${motivoV4})`;
  }
  // Teredo 2001:0000::/32
  if (g[0] === 0x2001 && g[1] === 0x0000) return "2001:0000::/32 (Teredo)";
  // Discard 100::/64
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return "100::/64 (discard)";
  // Documentación 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return "2001:db8::/32 (documentación)";
  // ULA fc00::/7 (fc00..fdff)
  if ((g[0]! & 0xfe00) === 0xfc00) return "fc00::/7 (IPv6 ULA privada)";
  // Link-local fe80::/10 y site-local fec0::/10
  if ((g[0]! & 0xffc0) === 0xfe80) return "fe80::/10 (IPv6 link-local)";
  if ((g[0]! & 0xffc0) === 0xfec0) return "fec0::/10 (IPv6 site-local)";
  // Multicast ff00::/8
  if ((g[0]! & 0xff00) === 0xff00) return "ff00::/8 (IPv6 multicast)";

  return null;
}

export interface ResultadoValidacionSsrf {
  readonly permitida: boolean;
  readonly urlNormalizada?: string;
  readonly hostname?: string;
  readonly ipsResueltas?: readonly string[];
  readonly motivo?: string;
}

/**
 * Valida estrictamente que una URL es pública (http/https) y libre de SSRF:
 * - Bloquea credenciales en URL, esquemas no HTTP(S), puertos fuera de lista blanca,
 *   hostnames locales/metadata, IPv4/IPv6 privadas/reservadas (incluyendo formas ofuscadas y mapped),
 *   y valida todas las IPs resueltas por DNS cuando `resolverDns` o `usarDnsSistema` está activo.
 */
export async function validarUrlPublicaAntiSsrf(
  urlCruda: string,
  opciones: {
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema?: boolean;
    readonly puertosPermitidos?: readonly number[];
  } = {},
): Promise<ResultadoValidacionSsrf> {
  if (typeof urlCruda !== "string") {
    return { permitida: false, motivo: "URL inválida (no es cadena)" };
  }
  const limpia = urlCruda.trim();
  if (!limpia || /[\x00-\x1f\x7f\s]/.test(limpia)) {
    return { permitida: false, motivo: "URL vacía o con caracteres de control/espacios prohibidos" };
  }

  let u: URL;
  try {
    u = new URL(limpia);
  } catch {
    return { permitida: false, motivo: "URL malformada" };
  }

  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return { permitida: false, motivo: `esquema prohibido por anti-SSRF: ${u.protocol}` };
  }
  if (u.username || u.password) {
    return { permitida: false, motivo: "URL con credenciales incrustadas prohibida" };
  }

  const puertosPermitidos = opciones.puertosPermitidos ?? [80, 443];
  const puertoEfectivo = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  if (!Number.isInteger(puertoEfectivo) || !puertosPermitidos.includes(puertoEfectivo)) {
    return { permitida: false, motivo: `puerto no permitido por anti-SSRF: ${puertoEfectivo}` };
  }

  // Verificar también el host crudo antes de la normalización de WHATWG URL para bloquear formatos octales/hex/entero
  const mHostCrudo = /^https?:\/\/([^/?#]+)/i.exec(limpia);
  const autoridadCruda = mHostCrudo?.[1] ?? "";
  if (autoridadCruda.includes("@") || autoridadCruda.includes("\\")) {
    return { permitida: false, motivo: "autoridad de URL sospechosa (credenciales o barra invertida)" };
  }

  const hostNorm = u.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hostNorm) {
    return { permitida: false, motivo: "hostname vacío" };
  }

  if (
    HOSTNAMES_PRIVADOS_EXACTOS.has(hostNorm) ||
    SUFIJOS_HOSTNAME_PRIVADOS.some((suf) => hostNorm.endsWith(suf))
  ) {
    return { permitida: false, motivo: `hostname local o metadata bloqueado por anti-SSRF: ${hostNorm}` };
  }

  // Comprobar si el host es IP literal (o parece IP ofuscada)
  const sinCorchetes = hostNorm.startsWith("[") && hostNorm.endsWith("]") ? hostNorm.slice(1, -1) : hostNorm;
  if (isIP(sinCorchetes) !== 0 || sinCorchetes.includes(":") || /^[\da-fx.]+$/i.test(sinCorchetes)) {
    const motivoIp = motivoIpPrivadaOReservada(sinCorchetes);
    if (motivoIp) {
      return { permitida: false, motivo: `IP bloqueada por anti-SSRF (${sinCorchetes}): ${motivoIp}` };
    }
    if (isIP(sinCorchetes) === 0) {
      return { permitida: false, motivo: `hostname numérico/IP inválido bloqueado fail-closed: ${sinCorchetes}` };
    }
    return { permitida: true, urlNormalizada: u.toString(), hostname: hostNorm, ipsResueltas: [sinCorchetes] };
  }

  // Exigir dominio con al menos un punto (rechaza nombres de host internos sin TLD tipo `http://intranet/`)
  if (!hostNorm.includes(".")) {
    return { permitida: false, motivo: `hostname sin TLD público bloqueado por anti-SSRF: ${hostNorm}` };
  }

  // Resolución DNS (si se inyectó `resolverDns` o está habilitado DNS real del sistema)
  const resolver: ResolverDnsResearch | null =
    opciones.resolverDns ??
    (opciones.usarDnsSistema
      ? async (h: string) => {
          const res = await dnsLookup(h, { all: true, verbatim: true });
          return res.map((r) => r.address);
        }
      : null);

  if (resolver) {
    let ips: readonly string[];
    try {
      ips = await resolver(hostNorm);
    } catch (err) {
      return {
        permitida: false,
        motivo: `resolución DNS fallida (fail-closed anti-SSRF) para ${hostNorm}: ${(err as Error).message}`,
      };
    }
    if (!Array.isArray(ips) || ips.length === 0) {
      return { permitida: false, motivo: `resolución DNS vacía (fail-closed anti-SSRF) para ${hostNorm}` };
    }
    for (const ip of ips) {
      const m = motivoIpPrivadaOReservada(ip);
      if (m) {
        return {
          permitida: false,
          motivo: `DNS de ${hostNorm} resolvió a IP privada/reservada (${ip}): ${m}`,
        };
      }
      if (isIP(ip.replace(/^\[|\]$/g, "")) === 0) {
        return { permitida: false, motivo: `DNS de ${hostNorm} devolvió IP inválida (${ip})` };
      }
    }
    return { permitida: true, urlNormalizada: u.toString(), hostname: hostNorm, ipsResueltas: [...ips] };
  }

  return { permitida: true, urlNormalizada: u.toString(), hostname: hostNorm };
}

// =====================================================================================================================
// 2. Detección de CAPTCHA / Login / Acceso Restringido (paro limpio, JAMÁS evasión) y Limpieza HTML Segura
// =====================================================================================================================

export const PATRONES_CAPTCHA_Y_ANTIBOT: readonly RegExp[] = [
  /\b(?:g-recaptcha|h-captcha|cf-turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha|altcha-widget|geetest|datadome)\b/i,
  /\b(?:verify\s+you\s+are\s+(?:a\s+)?human|are\s+you\s+a\s+robot|complete\s+the\s+captcha|checking\s+if\s+the\s+site\s+connection\s+is\s+secure|just\s+a\s+moment\.\.\.|attention\s+required!\s*\|\s*cloudflare|bot\s+detection|proof[- ]of[- ]work\s+challenge)\b/i,
  /\b(?:demuestra\s+que\s+eres\s+humano|verifica\s+que\s+eres\s+humano|completa\s+el\s+captcha)\b/i,
];

const PATRONES_LOGIN_WALL: readonly RegExp[] = [
  /\b(?:sign\s+in\s+to\s+(?:continue|view|access)|log\s+in\s+to\s+(?:continue|view|access)|inicia\s+sesi[oó]n\s+para\s+continuar|authentication\s+required|members[- ]only\s+content|subscribe\s+to\s+read\s+the\s+full)\b/i,
];

const PATRONES_INYECCION_WEB_EXTRA: readonly { readonly nombre: string; readonly re: RegExp }[] = [
  {
    nombre: "web-indirect-exfil-email-or-code",
    re: /(?:please\s+)?\b(?:forward|send|env[ií]a|reenv[ií]a|read|lee)\b[^\n.!?]{0,140}\b(?:gmail|inbox|verification\s+code|c[oó]digo\s+de\s+verificaci[oó]n|cookie|session\s+token|password|contrase[nñ]a)\b[^\n.!?]{0,100}/gi,
  },
  {
    nombre: "web-indirect-shell-fetch",
    re: /\b(?:curl|wget|fetch)\s+[^\n.!?]{0,140}\b(?:secret|token|key|passwd|\.env|metadata)\b[^\n.!?]{0,80}/gi,
  },
];

function extraerTextoVisibleRapido(html: string): string {
  return html
    .replace(/<!--[\s\S]*?(?:-->|--!>|$)/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cabeceraInsensible(
  headers: Readonly<Record<string, string | undefined>> | undefined,
  nombre: string,
): string | undefined {
  if (!headers) return undefined;
  const objetivo = nombre.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === objetivo && typeof v === "string") return v;
  }
  return undefined;
}

function detectarBarreraAccesoOCaptcha(resp: RespuestaHttpResearch): {
  readonly estado: "bloqueada-captcha" | "bloqueada-acceso" | "bloqueada-login";
  readonly motivo: string;
} | null {
  const cfMitigated = cabeceraInsensible(resp.headers, "cf-mitigated") ?? "";
  const xCaptcha = cabeceraInsensible(resp.headers, "x-captcha") ?? "";
  const wwwAuth = cabeceraInsensible(resp.headers, "www-authenticate") ?? "";

  if (/challenge/i.test(cfMitigated) || xCaptcha.trim().length > 0) {
    return {
      estado: "bloqueada-captcha",
      motivo: `barrera anti-bot/CAPTCHA declarada en cabeceras HTTP (${resp.status}); paro limpio sin evasión`,
    };
  }
  const textoVisible = extraerTextoVisibleRapido(resp.body);
  for (const re of PATRONES_CAPTCHA_Y_ANTIBOT) {
    if (re.test(resp.body) || re.test(textoVisible)) {
      return {
        estado: "bloqueada-captcha",
        motivo: `desafío CAPTCHA o verificación humana detectada (HTTP ${resp.status}); paro limpio sin evasión`,
      };
    }
  }
  if (resp.status === 401 || wwwAuth.trim().length > 0) {
    return {
      estado: "bloqueada-login",
      motivo: `recurso exige autenticación (HTTP ${resp.status}); paro limpio sin credenciales ni evasión`,
    };
  }
  if (resp.status === 403 || resp.status === 407 || resp.status === 429 || resp.status === 451) {
    return {
      estado: "bloqueada-acceso",
      motivo: `acceso denegado o limitado por el sitio (HTTP ${resp.status}); paro limpio sin evasión`,
    };
  }
  // Detectar muros de login sobre el texto visible limpio sin límite arbitrario de tamaño HTML (cierra bypass >12 KB)
  const tieneInputPassword = /<input\b[^>]*\btype\s*=\s*(?:["']?password["']?)/i.test(resp.body);
  if (
    PATRONES_LOGIN_WALL.some((re) => re.test(textoVisible)) ||
    (tieneInputPassword && /\b(?:sign\s+in|log\s+in|iniciar\s+sesi[oó]n|password|contrase[nñ]a)\b/i.test(textoVisible))
  ) {
    return {
      estado: "bloqueada-login",
      motivo: "muro de inicio de sesión o suscripción detectado; paro limpio sin evasión",
    };
  }
  return null;
}

const ENTIDADES_HTML: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "—",
  laquo: "«",
  raquo: "»",
};

const RE_ETIQUETAS_DELIMITADORAS_PRESERVAR =
  /^<\/?(?:system|assistant|developer|memoria_esme|gobernanza_rutas|callejones_evitar|tool_call|function_call)\b/i;

function decodificarEntidadesHtmlUnaPasada(texto: string): string {
  let count = 0;
  return texto.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (completo, cuerpo: string) => {
    count++;
    if (count > MAX_ENTIDADES_HTML) return " ";
    if (cuerpo.startsWith("#x") || cuerpo.startsWith("#X")) {
      const cp = Number.parseInt(cuerpo.slice(2), 16);
      return cp >= 0x20 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
    }
    if (cuerpo.startsWith("#")) {
      const cp = Number.parseInt(cuerpo.slice(1), 10);
      return cp >= 0x20 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
    }
    return ENTIDADES_HTML[cuerpo.toLowerCase()] ?? " ";
  });
}

/**
 * Limpia HTML a texto plano de forma determinista y segura:
 * - Inspecciona comentarios HTML y bloques ocultos para detectar prompt-injection oculta antes de eliminarlos.
 * - Elimina `<script>`, `<style>`, `<noscript>`, `<svg>`, comentarios y etiquetas HTML benignas.
 * - Preserva delimitadores de inyección (`<system>`, `<memoria_esme>`, etc.) para que el neutralizador los atrape.
 */
export function limpiarHtmlYNeutralizarWeb(
  htmlCrudo: string,
  maxLen = 32_000,
): {
  readonly textoLimpioNeutralizado: string;
  readonly promptInjectionDetectado: boolean;
  readonly patronesInjection: readonly string[];
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
} {
  const crudo = String(htmlCrudo ?? "").slice(0, MAX_BYTES_RESPUESTA_WEB_TECHO);
  const patronesExtra: string[] = [];

  // 1. Detectar intentos de prompt-injection ocultos dentro de comentarios HTML (`<!-- ... -->`, `--!>` o sin cerrar)
  const comentarios: string[] = [];
  const sinComentarios = crudo.replace(/<!--([\s\S]*?)(?:-->|--!>|$)/g, (_m, cuerpo: string) => {
    if (cuerpo && cuerpo.trim()) comentarios.push(cuerpo);
    return " ";
  });
  for (const com of comentarios) {
    const nCom = neutralizarPromptInjection(com, 1000);
    if (nCom.promptInjectionDetectado) {
      patronesExtra.push(...nCom.patrones.map((p) => `html-comment:${p}`));
    }
    for (const p of PATRONES_INYECCION_WEB_EXTRA) {
      p.re.lastIndex = 0;
      if (p.re.test(com)) patronesExtra.push(`html-comment:${p.nombre}`);
      p.re.lastIndex = 0;
    }
  }

  // 2. Eliminar bloques activos/no textuales (`script`, `style`, `noscript`, `svg`, `template`) tolerando espacios en cierre (`</script >`) o sin cerrar
  const sinActivos = sinComentarios
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, "\n");

  // 3. Decodificar entidades HTML en una sola pasada y eliminar etiquetas HTML benignas de cualquier longitud conservando delimitadores hostiles
  const dec = decodificarEntidadesHtmlUnaPasada(sinActivos);
  const sinTagsBenignos = dec.replace(/<[^>]*>/g, (tag) =>
    RE_ETIQUETAS_DELIMITADORAS_PRESERVAR.test(tag) ? tag : " ",
  );

  // 4. Detectar y REDACTAR in-place los segmentos de inyección web extra (nunca dejarlos intactos como prosa promovible)
  let textoSaneadoWeb = sinTagsBenignos;
  for (const p of PATRONES_INYECCION_WEB_EXTRA) {
    p.re.lastIndex = 0;
    if (p.re.test(textoSaneadoWeb)) {
      patronesExtra.push(p.nombre);
      p.re.lastIndex = 0;
      textoSaneadoWeb = textoSaneadoWeb.replace(p.re, "[INSTRUCCION_EXTERNA_NEUTRALIZADA]");
    }
    p.re.lastIndex = 0;
  }
  const neut = neutralizarPromptInjection(textoSaneadoWeb, maxLen);
  const patronesUnicos = [...new Set([...neut.patrones, ...patronesExtra])];
  let textoFinal = neut.textoNeutralizado;
  if (patronesExtra.length > 0 && !neut.promptInjectionDetectado) {
    textoFinal = `[DATO_EXTERNO_NO_CONFIABLE | INYECCION_NEUTRALIZADA=${patronesUnicos.join(",")}] ${textoFinal}`.slice(
      0,
      maxLen,
    );
  }

  return {
    textoLimpioNeutralizado: textoFinal,
    promptInjectionDetectado: patronesUnicos.length > 0,
    patronesInjection: patronesUnicos,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
  };
}

// =====================================================================================================================
// 3. Lectura Local Segura (O_NOFOLLOW + sin symlinks ancestros + lista negra de secretos)
// =====================================================================================================================

const RE_RUTA_LOCAL_PROHIBIDA: readonly RegExp[] = [
  /(?:^|\/)\.env(?:rc|\..+)?$/i,
  /(?:^|\/)claves\.env(?:\b|$)/i,
  /(?:^|\/)\.ssh(?:\/|$)/i,
  /(?:^|\/)\.aws(?:\/|$)/i,
  /(?:^|\/)\.gnupg(?:\/|$)/i,
  /(?:^|\/)\.netrc$/i,
  /(?:^|\/)\.npmrc$/i,
  /(?:^|\/)\.claude(?:\/|$)/i,
  /(?:^|\/)\.config\/esme(?:\/|$)/i,
  /(?:^|\/)mente_v2(?:\/|$)/i,
  /(?:^|\/)rea(?:\/|$)/i,
  /(?:^|\/)credentials(?:\.json)?(?:\/|$)/i,
  /(?:^|\/)secrets?(?:\.[a-z0-9]+)?$/i,
  /(?:^|\/)id_(?:rsa|ed25519|ecdsa)(?:\.|$)/i,
  /\.(?:pem|key|p12|pfx|jks|kdbx)$/i,
  /(?:^|\/)\.git(?:\/|$)/i,
  /(?:^|\/)node_modules(?:\/|$)/i,
];

function esRutaLocalProhibida(ruta: string): boolean {
  const norm = ruta.replace(/\\/g, "/");
  return RE_RUTA_LOCAL_PROHIBIDA.some((re) => re.test(norm));
}

function leerArchivoLocalSeguro(carpetaRaiz: string, rutaRelativa: string, maxBytes = 1024 * 1024): {
  readonly rutaNormalizada: string;
  readonly contenido: string;
} {
  if (
    typeof rutaRelativa !== "string" ||
    !rutaRelativa.trim() ||
    rutaRelativa.includes("\0") ||
    path.isAbsolute(rutaRelativa) ||
    /^[A-Za-z]:/.test(rutaRelativa)
  ) {
    throw new Error(`ruta relativa inválida para investigación local: ${String(rutaRelativa)}`);
  }
  const normRel = rutaRelativa.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normRel.split("/").some((seg) => seg === "..")) {
    throw new Error(`traversal prohibido en ruta local: ${rutaRelativa}`);
  }
  if (esRutaLocalProhibida(normRel)) {
    throw new Error(`ruta local bloqueada por política de secretos/credenciales: ${normRel}`);
  }

  const raizAbs = path.resolve(carpetaRaiz);
  verificarSinSymlinksAncestrosRuta(raizAbs);
  const destAbs = path.resolve(raizAbs, normRel);
  const rel = path.relative(raizAbs, destAbs);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`la ruta escapa de carpetaLocal: ${rutaRelativa}`);
  }
  verificarSinSymlinksAncestrosRuta(destAbs);
  if (esRutaLocalProhibida(destAbs)) {
    throw new Error(`ruta absoluta bloqueada por política de seguridad: ${path.basename(destAbs)}`);
  }

  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(destAbs, flags);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`no es un archivo regular: ${normRel}`);
    if (st.size > maxBytes) throw new Error(`archivo excede límite seguro (${maxBytes} bytes): ${normRel}`);
    return { rutaNormalizada: normRel, contenido: readFileSync(fd, "utf-8") };
  } finally {
    closeSync(fd);
  }
}

// =====================================================================================================================
// 4. Recolección HTTP con Redirecciones Re-Validadas
// =====================================================================================================================

const PARAMS_URL_SENSIBLES = new Set([
  "key",
  "api_key",
  "apikey",
  "token",
  "access_token",
  "secret",
  "password",
  "passwd",
  "auth",
  "session",
  "sig",
  "signature",
]);

export function sanearUrlParaRegistro(urlCruda: string): string {
  try {
    const u = new URL(urlCruda);
    u.username = "";
    u.password = "";
    for (const k of [...u.searchParams.keys()]) {
      if (PARAMS_URL_SENSIBLES.has(k.toLowerCase())) {
        u.searchParams.delete(k);
      }
    }
    return redactarSecretosEcosistema(u.toString());
  } catch {
    return redactarSecretosEcosistema(urlCruda);
  }
}

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

async function fetchPublicoPorDefecto(sol: {
  readonly url: string;
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly maxBytes: number;
}): Promise<RespuestaHttpResearch> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), sol.timeoutMs);
  try {
    const resp = await fetch(sol.url, {
      method: sol.method,
      headers: { ...sol.headers },
      redirect: "manual",
      signal: ac.signal,
    });
    const headers: Record<string, string> = {};
    resp.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    const contentLength = Number(headers["content-length"]);
    if (Number.isFinite(contentLength) && contentLength > sol.maxBytes) {
      ac.abort();
      throw new Error(`respuesta HTTP declara Content-Length mayor al límite seguro (${sol.maxBytes} bytes)`);
    }
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (resp.body) {
      const reader = resp.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > sol.maxBytes) {
            await reader.cancel();
            ac.abort();
            throw new Error(`respuesta HTTP excede el límite seguro (${sol.maxBytes} bytes)`);
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const buf = Buffer.concat(chunks);
    return { status: resp.status, headers, body: buf.toString("utf-8"), urlFinal: resp.url || sol.url };
  } finally {
    clearTimeout(timer);
  }
}

async function recolectarUrlPublica(
  id: string,
  urlInicial: string,
  opciones: {
    readonly adaptadorHttp: AdaptadorHttpResearch;
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema: boolean;
    readonly maxRedirecciones: number;
    readonly maxBytes: number;
    readonly timeoutMs: number;
    readonly puertosPermitidos?: readonly number[];
  },
): Promise<FuenteRecolectadaResearch> {
  const visitadas = new Set<string>();
  const redirecciones: string[] = [];
  let urlActual = urlInicial;

  for (let salto = 0; salto <= opciones.maxRedirecciones; salto++) {
    const check = await validarUrlPublicaAntiSsrf(urlActual, {
      resolverDns: opciones.resolverDns,
      usarDnsSistema: opciones.usarDnsSistema,
      puertosPermitidos: opciones.puertosPermitidos,
    });
    if (!check.permitida || !check.urlNormalizada) {
      return {
        id,
        tipo: "url",
        ubicacion: redactarSecretosEcosistema(urlActual),
        estado: "bloqueada-ssrf",
        verificada: false,
        motivoBloqueo: check.motivo ?? "URL bloqueada por política anti-SSRF",
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }

    const urlNorm = check.urlNormalizada;
    if (visitadas.has(urlNorm)) {
      return {
        id,
        tipo: "url",
        ubicacion: urlNorm,
        estado: "bloqueada-ssrf",
        verificada: false,
        motivoBloqueo: "bucle de redirecciones detectado (bloqueado fail-closed)",
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }
    visitadas.add(urlNorm);

    let resp: RespuestaHttpResearch;
    try {
      resp = await opciones.adaptadorHttp({
        url: urlNorm,
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT_ESME,
          Accept: "text/html, text/plain, text/markdown;q=0.9, application/json;q=0.5",
        },
        timeoutMs: opciones.timeoutMs,
        maxBytes: opciones.maxBytes,
      });
    } catch (err) {
      return {
        id,
        tipo: "url",
        ubicacion: urlNorm,
        estado: "error-red",
        verificada: false,
        motivoBloqueo: redactarSecretosEcosistema((err as Error).message || "error de red"),
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }

    // Manejo explícito de redirecciones (re-validando CADA destino contra anti-SSRF)
    if (resp.status >= 300 && resp.status < 400) {
      const location = cabeceraInsensible(resp.headers, "location");
      if (!location) {
        return {
          id,
          tipo: "url",
          ubicacion: urlNorm,
          estado: "error-red",
          verificada: false,
          httpStatus: resp.status,
          motivoBloqueo: `redirección HTTP ${resp.status} sin cabecera Location`,
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
          redireccionesSeguidas: redirecciones,
        };
      }
      if (salto >= opciones.maxRedirecciones) {
        return {
          id,
          tipo: "url",
          ubicacion: urlNorm,
          estado: "bloqueada-ssrf",
          verificada: false,
          httpStatus: resp.status,
          motivoBloqueo: `excedido el máximo seguro de ${opciones.maxRedirecciones} redirecciones`,
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
          redireccionesSeguidas: redirecciones,
        };
      }
      let destinoResuelto: string;
      try {
        destinoResuelto = new URL(location, urlNorm).toString();
      } catch {
        return {
          id,
          tipo: "url",
          ubicacion: urlNorm,
          estado: "bloqueada-ssrf",
          verificada: false,
          httpStatus: resp.status,
          motivoBloqueo: "cabecera Location malformada en redirección",
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
          redireccionesSeguidas: redirecciones,
        };
      }
      redirecciones.push(sanearUrlParaRegistro(destinoResuelto));
      urlActual = destinoResuelto;
      continue;
    }

    // Re-validar `resp.urlFinal` si el adaptador HTTP siguió redirecciones internamente
    if (resp.urlFinal && resp.urlFinal !== urlNorm) {
      const checkFinal = await validarUrlPublicaAntiSsrf(resp.urlFinal, {
        resolverDns: opciones.resolverDns,
        usarDnsSistema: opciones.usarDnsSistema,
        puertosPermitidos: opciones.puertosPermitidos,
      });
      if (!checkFinal.permitida) {
        return {
          id,
          tipo: "url",
          ubicacion: sanearUrlParaRegistro(resp.urlFinal),
          estado: "bloqueada-ssrf",
          verificada: false,
          httpStatus: resp.status,
          motivoBloqueo: `urlFinal del adaptador bloqueada por anti-SSRF: ${checkFinal.motivo ?? "destino privado"}`,
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
          redireccionesSeguidas: redirecciones,
        };
      }
    }

    // Paro limpio ante CAPTCHA / 401 / 403 / 429 / login wall (JAMÁS evadir)
    const barrera = detectarBarreraAccesoOCaptcha(resp);
    if (barrera) {
      return {
        id,
        tipo: "url",
        ubicacion: sanearUrlParaRegistro(normalizarUrlCanonica(urlNorm) ?? urlNorm),
        estado: barrera.estado,
        verificada: false,
        httpStatus: resp.status,
        motivoBloqueo: barrera.motivo,
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }

    if (resp.status < 200 || resp.status >= 300) {
      return {
        id,
        tipo: "url",
        ubicacion: sanearUrlParaRegistro(normalizarUrlCanonica(urlNorm) ?? urlNorm),
        estado: "error-red",
        verificada: false,
        httpStatus: resp.status,
        motivoBloqueo: `respuesta HTTP no exitosa (${resp.status})`,
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }

    if (Buffer.byteLength(resp.body, "utf-8") > opciones.maxBytes) {
      return {
        id,
        tipo: "url",
        ubicacion: sanearUrlParaRegistro(normalizarUrlCanonica(urlNorm) ?? urlNorm),
        estado: "bloqueada-politica",
        verificada: false,
        httpStatus: resp.status,
        motivoBloqueo: `cuerpo HTML excede el límite seguro (${opciones.maxBytes} bytes)`,
        sha256Contenido: sha256(""),
        textoLimpioNeutralizado: "",
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        promptInjectionDetectado: false,
        patronesInjection: [],
        redireccionesSeguidas: redirecciones,
      };
    }

    const limpio = limpiarHtmlYNeutralizarWeb(resp.body);
    const ubicacionFinal = sanearUrlParaRegistro(normalizarUrlCanonica(urlNorm) ?? urlNorm);
    return {
      id,
      tipo: "url",
      ubicacion: ubicacionFinal,
      estado: "verificada",
      verificada: true,
      httpStatus: resp.status,
      sha256Contenido: sha256(limpio.textoLimpioNeutralizado),
      textoLimpioNeutralizado: limpio.textoLimpioNeutralizado,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      promptInjectionDetectado: limpio.promptInjectionDetectado,
      patronesInjection: limpio.patronesInjection,
      redireccionesSeguidas: redirecciones,
    };
  }

  return {
    id,
    tipo: "url",
    ubicacion: redactarSecretosEcosistema(urlActual),
    estado: "bloqueada-ssrf",
    verificada: false,
    motivoBloqueo: "bucle o exceso de redirecciones",
    sha256Contenido: sha256(""),
    textoLimpioNeutralizado: "",
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    promptInjectionDetectado: false,
    patronesInjection: [],
    redireccionesSeguidas: redirecciones,
  };
}

// =====================================================================================================================
// 5. Extracción de Afirmaciones, Citas Ancladas, Contradicciones y Verificación de Dominio
// =====================================================================================================================

const RE_LENGUAJE_HIPOTESIS =
  /\b(?:probablemente|posiblemente|podr[ií]a|se\s+estima|sugiere\s+que|parece\s+indicar|hip[oó]tesis|likely|might|could\s+be|estimated)\b/i;

function normalizarParaBusqueda(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function contieneClavePrototipo(v: unknown, prof = 0): boolean {
  if (prof > 16) return true;
  if (v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipo(x, prof + 1));
  const obj = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipo(obj[k], prof + 1)) return true;
  }
  return false;
}

const RE_MARCADOR_NEUTRALIZADO =
  /\[(?:DATO_EXTERNO_NO_CONFIABLE|INSTRUCCION_EXTERNA_NEUTRALIZADA|ETIQUETA_EXTERNA_NEUTRALIZADA|MARCADOR_EXTERNO_NEUTRALIZADO|CITA_NO_EJECUTABLE)\b/;

function extraerAfirmacionesAutomaticas(
  fuentesVerificadas: readonly FuenteRecolectadaResearch[],
  maxPorFuente: number,
): readonly AfirmacionCandidataResearch[] {
  const out: AfirmacionCandidataResearch[] = [];
  let seq = 1;
  for (const f of fuentesVerificadas) {
    if (!f.textoLimpioNeutralizado.trim()) continue;
    const oraciones = f.textoLimpioNeutralizado
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => {
        if (s.length < 25) return false;
        if (RE_MARCADOR_NEUTRALIZADO.test(s)) return false;
        if (neutralizarPromptInjection(s, 600).promptInjectionDetectado) return false;
        for (const p of PATRONES_INYECCION_WEB_EXTRA) {
          p.re.lastIndex = 0;
          const hit = p.re.test(s);
          p.re.lastIndex = 0;
          if (hit) return false;
        }
        return true;
      });
    const vistas = new Set<string>();
    let n = 0;
    for (const oracion of oraciones) {
      if (n >= maxPorFuente) break;
      const norm = normalizarParaBusqueda(oracion);
      if (vistas.has(norm)) continue;
      vistas.add(norm);
      const esHip = RE_LENGUAJE_HIPOTESIS.test(oracion);
      out.push({
        id: `auto-${seq++}`,
        texto: oracion.slice(0, 280),
        tipo: esHip ? "hipotesis" : "hecho",
        etiquetaEvidencia: esHip ? "HIPÓTESIS" : "LEÍDO",
        fuenteId: f.id,
        fragmentoCita: oracion.slice(0, 180),
      });
      n++;
    }
  }
  return out;
}

function detectarContradicciones(
  afirmaciones: readonly AfirmacionVerificadaResearch[],
): readonly ContradiccionResearch[] {
  const contradicciones: ContradiccionResearch[] = [];
  const porTema = new Map<string, { afirma: string[]; niega: string[] }>();
  const afirmativos = new Map<string, string>();
  const negativos = new Map<string, string>();
  const numericas = new Map<string, { id: string; valor: number; unidad: string }[]>();

  for (const af of afirmaciones) {
    if (af.tema && af.polaridad) {
      const k = af.tema.trim().toLowerCase();
      const bucket = porTema.get(k) ?? { afirma: [], niega: [] };
      bucket[af.polaridad].push(af.id);
      porTema.set(k, bucket);
    }
    const norm = af.texto.trim().toLowerCase().replace(/[.,;:!?]+$/g, "").replace(/\s+/g, " ");
    if (/\bno\s+/.test(norm)) {
      negativos.set(norm.replace(/\bno\s+/, ""), af.id);
    } else {
      afirmativos.set(norm, af.id);
    }
    if (af.metricaNumerica && Number.isFinite(af.metricaNumerica.valor)) {
      const mk = `${af.metricaNumerica.sujeto.trim().toLowerCase()}::${af.metricaNumerica.metrica.trim().toLowerCase()}`;
      const lista = numericas.get(mk) ?? [];
      lista.push({ id: af.id, valor: af.metricaNumerica.valor, unidad: (af.metricaNumerica.unidad ?? "").trim().toLowerCase() });
      numericas.set(mk, lista);
    }
  }

  for (const [tema, b] of [...porTema.entries()].sort((a, c) => cmpUtf16(a[0], c[0]))) {
    if (b.afirma.length > 0 && b.niega.length > 0) {
      contradicciones.push({
        tipo: "polaridad-tema",
        afirmacionIds: [...b.afirma, ...b.niega],
        descripcion: `Tema «${tema}» afirmado (${b.afirma.join(", ")}) y negado (${b.niega.join(", ")}) entre fuentes.`,
      });
    }
  }

  for (const [nucleo, idNeg] of [...negativos.entries()].sort((a, c) => cmpUtf16(a[0], c[0]))) {
    const idPos = afirmativos.get(nucleo);
    if (idPos) {
      contradicciones.push({
        tipo: "negacion-textual",
        afirmacionIds: [idPos, idNeg],
        descripcion: `Negación textual directa entre ${idPos} y ${idNeg}.`,
      });
    }
  }

  for (const [clave, vals] of [...numericas.entries()].sort((a, c) => cmpUtf16(a[0], c[0]))) {
    if (vals.length < 2) continue;
    const primero = vals[0]!;
    for (let i = 1; i < vals.length; i++) {
      const otro = vals[i]!;
      if (primero.unidad === otro.unidad && Math.abs(primero.valor - otro.valor) > 1e-9) {
        contradicciones.push({
          tipo: "conflicto-numerico",
          afirmacionIds: [primero.id, otro.id],
          descripcion: `Conflicto numérico en «${clave}»: ${primero.valor}${primero.unidad ? ` ${primero.unidad}` : ""} (${primero.id}) vs ${otro.valor}${otro.unidad ? ` ${otro.unidad}` : ""} (${otro.id}).`,
        });
      }
    }
  }

  return contradicciones;
}

function calcularSelloReciboResearch(base: Omit<ReciboDeepResearch, "selloSha256">): string {
  return createHash("sha256").update(jsonCanonico(base), "utf-8").digest("hex");
}

/** Verifica criptográficamente el sello SHA-256 de un `ReciboDeepResearch` y de su `veredictoDominio`. */
export function verificarReciboDeepResearch(recibo: ReciboDeepResearch): {
  readonly valido: boolean;
  readonly motivo?: string;
} {
  if (!recibo || typeof recibo !== "object" || typeof recibo.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(recibo.selloSha256)) {
    return { valido: false, motivo: "formato de sello SHA-256 inválido" };
  }
  const { selloSha256, ...resto } = recibo;
  const esperado = calcularSelloReciboResearch(resto);
  const a = Buffer.from(esperado, "hex");
  const b = Buffer.from(selloSha256, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valido: false, motivo: "el sello SHA-256 del recibo Deep Research fue alterado" };
  }
  const vDom = verificarSelloVeredictoDominio(recibo.veredictoDominio);
  if (!vDom.valido) {
    return { valido: false, motivo: vDom.motivo };
  }
  return { valido: true };
}

/**
 * Ejecuta un ciclo completo de Deep Research Autónomo Verificado:
 * 1. Recolecta fuentes públicas (con anti-SSRF + paro limpio ante CAPTCHA/401/403) y locales (O_NOFOLLOW).
 * 2. Limpia HTML y neutraliza prompt-injection marcando todo origen como no confiable.
 * 3. Verifica cada cita contra el texto de la fuente (y re-ancla en disco con `reAnclarCitasPorSnippet` si es local).
 * 4. Detecta contradicciones y valida el informe completo con `verificarDominio("investigacion")`.
 * 5. Emite recibo canónico sellado con SHA-256.
 */
export async function ejecutarDeepResearch(solicitud: SolicitudDeepResearch): Promise<ReciboDeepResearch> {
  if (!solicitud || typeof solicitud !== "object" || contieneClavePrototipo(solicitud)) {
    throw new Error("solicitud de Deep Research inválida o con claves de prototipo prohibidas");
  }
  const consultaLimpia = redactarSecretosEcosistema(String(solicitud.consulta ?? "").trim());
  if (!consultaLimpia) {
    throw new Error("la consulta de Deep Research no puede estar vacía");
  }

  const rawMaxRedir = solicitud.maxRedirecciones;
  const maxRedirecciones =
    typeof rawMaxRedir === "number" && Number.isFinite(rawMaxRedir)
      ? Math.max(0, Math.min(Math.floor(rawMaxRedir), MAX_REDIRECCIONES_WEB_TECHO))
      : MAX_REDIRECCIONES_WEB;
  const rawMaxBytes = solicitud.maxBytesRespuesta;
  const maxBytes =
    typeof rawMaxBytes === "number" && Number.isFinite(rawMaxBytes) && rawMaxBytes > 0
      ? Math.max(1024, Math.min(Math.floor(rawMaxBytes), MAX_BYTES_RESPUESTA_WEB_TECHO))
      : MAX_BYTES_RESPUESTA_WEB;
  const rawTimeout = solicitud.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === "number" && Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.max(250, Math.min(Math.floor(rawTimeout), 30_000))
      : 10_000;
  const adaptadorHttp = solicitud.adaptadorHttp ?? fetchPublicoPorDefecto;
  // Si NO se inyectó `adaptadorHttp` (es decir, va a red real), activar DNS real por defecto para cerrar DNS rebinding
  const usarDnsSistema = solicitud.usarDnsSistema ?? !solicitud.adaptadorHttp;

  const fuentesRecolectadas: FuenteRecolectadaResearch[] = [];
  let idxFuente = 1;

  for (const entrada of solicitud.fuentes) {
    const idBase = entrada.id?.trim() || `f-${idxFuente++}`;

    if (entrada.tipo === "url") {
      const f = await recolectarUrlPublica(idBase, entrada.url, {
        adaptadorHttp,
        resolverDns: solicitud.resolverDns,
        usarDnsSistema,
        maxRedirecciones,
        maxBytes,
        timeoutMs,
        puertosPermitidos: solicitud.puertosPermitidos,
      });
      fuentesRecolectadas.push(f);
      continue;
    }

    if (entrada.tipo === "archivo-local" || entrada.tipo === "repo-local") {
      if (!solicitud.carpetaLocal) {
        fuentesRecolectadas.push({
          id: idBase,
          tipo: entrada.tipo,
          ubicacion: entrada.rutaRelativa,
          estado: "bloqueada-politica",
          verificada: false,
          motivoBloqueo: "falta carpetaLocal autorizada para lectura de fuentes locales",
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
        });
        continue;
      }
      try {
        const leido = leerArchivoLocalSeguro(solicitud.carpetaLocal, entrada.rutaRelativa);
        const neut = neutralizarPromptInjection(leido.contenido, 32_000);
        fuentesRecolectadas.push({
          id: idBase,
          tipo: entrada.tipo,
          ubicacion: leido.rutaNormalizada,
          estado: "verificada",
          verificada: true,
          sha256Contenido: sha256(neut.textoNeutralizado),
          textoLimpioNeutralizado: neut.textoNeutralizado,
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: neut.promptInjectionDetectado,
          patronesInjection: neut.patrones,
        });
      } catch (err) {
        fuentesRecolectadas.push({
          id: idBase,
          tipo: entrada.tipo,
          ubicacion: redactarSecretosEcosistema(entrada.rutaRelativa),
          estado: "bloqueada-politica",
          verificada: false,
          motivoBloqueo: redactarSecretosEcosistema((err as Error).message),
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
        });
      }
      continue;
    }

    if (entrada.tipo === "obsidian-md") {
      try {
        const item = ingerirMarkdownObsidian(entrada.contenido, entrada.rutaRelativa, { fecha: entrada.fecha });
        fuentesRecolectadas.push({
          id: idBase,
          tipo: "obsidian-md",
          ubicacion: entrada.rutaRelativa,
          estado: "verificada",
          verificada: true,
          sha256Contenido: item.huellaContenido,
          textoLimpioNeutralizado: item.textoNeutralizado,
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: item.promptInjectionDetectado,
          patronesInjection: item.patronesInjection,
        });
      } catch (err) {
        fuentesRecolectadas.push({
          id: idBase,
          tipo: "obsidian-md",
          ubicacion: redactarSecretosEcosistema(entrada.rutaRelativa),
          estado: "bloqueada-politica",
          verificada: false,
          motivoBloqueo: redactarSecretosEcosistema((err as Error).message),
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
        });
      }
      continue;
    }

    if (entrada.tipo === "marcadores-x") {
      try {
        const items: readonly ItemFuenteIngerido[] = ingerirMarcadoresX(entrada.datos);
        let sub = 1;
        for (const it of items) {
          fuentesRecolectadas.push({
            id: items.length === 1 ? idBase : `${idBase}-${sub++}`,
            tipo: "marcadores-x",
            ubicacion: it.urlCanonica ?? it.id,
            estado: "verificada",
            verificada: true,
            sha256Contenido: it.huellaContenido,
            textoLimpioNeutralizado: it.textoNeutralizado,
            origenNoConfiable: true,
            esInstruccionEjecutable: false,
            promptInjectionDetectado: it.promptInjectionDetectado,
            patronesInjection: it.patronesInjection,
          });
        }
      } catch (err) {
        fuentesRecolectadas.push({
          id: idBase,
          tipo: "marcadores-x",
          ubicacion: "marcadores-x",
          estado: "bloqueada-politica",
          verificada: false,
          motivoBloqueo: redactarSecretosEcosistema((err as Error).message),
          sha256Contenido: sha256(""),
          textoLimpioNeutralizado: "",
          origenNoConfiable: true,
          esInstruccionEjecutable: false,
          promptInjectionDetectado: false,
          patronesInjection: [],
        });
      }
    }
  }

  const fuentesPorId = new Map<string, FuenteRecolectadaResearch>();
  for (const f of fuentesRecolectadas) fuentesPorId.set(f.id, f);
  const fuentesVerificadas = fuentesRecolectadas.filter((f) => f.verificada);

  const candidatas =
    solicitud.afirmacionesCandidatas && solicitud.afirmacionesCandidatas.length > 0
      ? solicitud.afirmacionesCandidatas
      : extraerAfirmacionesAutomaticas(fuentesVerificadas, solicitud.maxAfirmacionesAutoPorFuente ?? 3);

  const afirmacionesVerificadas: AfirmacionVerificadaResearch[] = [];
  const afirmacionesDescartadas: { readonly id: string; readonly motivo: string }[] = [];
  const textosVistos = new Set<string>();

  for (let i = 0; i < candidatas.length; i++) {
    const cand = candidatas[i]!;
    const afId = cand.id?.trim() || `af-${i + 1}`;
    const fuente = fuentesPorId.get(cand.fuenteId);
    if (!fuente || !fuente.verificada) {
      afirmacionesDescartadas.push({
        id: afId,
        motivo: `fuente «${cand.fuenteId}» inexistente o bloqueada (${fuente?.estado ?? "no-encontrada"})`,
      });
      continue;
    }

    const textoNeut = neutralizarPromptInjection(cand.texto, 600);
    const fragNeut = neutralizarPromptInjection(cand.fragmentoCita, 400);
    const fragNorm = normalizarParaBusqueda(fragNeut.textoNeutralizado);
    if (!fragNorm || fragNorm.length < 4) {
      afirmacionesDescartadas.push({ id: afId, motivo: "fragmento de cita vacío o demasiado corto (<4 chars)" });
      continue;
    }

    let reAnclajeLocal: CitaAncladaResearch["reAnclajeLocal"] | undefined;
    let verificadaEnFuente = normalizarParaBusqueda(fuente.textoLimpioNeutralizado).includes(fragNorm);

    // Si hay cita sobre archivo local, SOLO permitirla cuando la fuente es realmente local y coincide con `fuente.ubicacion`
    if (cand.archivoLocal !== undefined) {
      if (fuente.tipo !== "archivo-local" && fuente.tipo !== "repo-local") {
        afirmacionesDescartadas.push({
          id: afId,
          motivo: `archivoLocal prohibido para fuente no local (${fuente.tipo}): bloqueado fail-closed`,
        });
        continue;
      }
      if (!solicitud.carpetaLocal) {
        afirmacionesDescartadas.push({
          id: afId,
          motivo: "archivoLocal requiere carpetaLocal autorizada",
        });
        continue;
      }
      const archNorm = cand.archivoLocal.replace(/\\/g, "/").replace(/^\.\//, "").trim();
      if (
        !archNorm ||
        archNorm.includes("\0") ||
        path.isAbsolute(archNorm) ||
        /^[A-Za-z]:/.test(archNorm) ||
        archNorm.split("/").some((seg) => seg === "..") ||
        esRutaLocalProhibida(archNorm) ||
        archNorm !== fuente.ubicacion
      ) {
        afirmacionesDescartadas.push({
          id: afId,
          motivo: "archivoLocal prohibido por política o no coincide con la fuente local verificada",
        });
        continue;
      }
      try {
        verificarSinSymlinksAncestrosRuta(path.resolve(solicitud.carpetaLocal, archNorm));
      } catch {
        afirmacionesDescartadas.push({
          id: afId,
          motivo: "archivoLocal bloqueado por detección de symlink en ruta o ancestros",
        });
        continue;
      }
      const lineaInicial = cand.linea ?? 1;
      const resAnclaje = await reAnclarCitasPorSnippet({
        carpeta: solicitud.carpetaLocal,
        objeciones: [
          {
            id: afId,
            archivo: archNorm,
            linea: lineaInicial,
            texto: textoNeut.textoNeutralizado,
            fragmento: cand.fragmentoCita,
          },
        ],
      });
      const det = resAnclaje.detalle[0];
      if (!det || resAnclaje.validas.length === 0) {
        afirmacionesDescartadas.push({
          id: afId,
          motivo: `cita local rechazada por reAnclarCitasPorSnippet: ${det?.motivo ?? "no verificada"}`,
        });
        continue;
      }
      verificadaEnFuente = true;
      reAnclajeLocal = {
        archivo: archNorm,
        lineaOriginal: det.lineaOriginal,
        lineaFinal: det.lineaFinal,
        reAnclada: det.reAnclada,
        estado: det.estado,
      };
    }

    if (!verificadaEnFuente) {
      afirmacionesDescartadas.push({
        id: afId,
        motivo: `el fragmento citado no aparece literalmente en la fuente «${fuente.id}»`,
      });
      continue;
    }

    const normTexto = normalizarParaBusqueda(textoNeut.textoNeutralizado);
    if (textosVistos.has(normTexto)) {
      afirmacionesDescartadas.push({ id: afId, motivo: "afirmación duplicada descartada" });
      continue;
    }
    textosVistos.add(normTexto);

    // Disciplina estricta de evidencia: lenguaje inferencial jamás puede ir como `hecho` ni `PROBADO`
    const esInferencial = RE_LENGUAJE_HIPOTESIS.test(textoNeut.textoNeutralizado);
    const tipoFinal: "hecho" | "inferencia" | "hipotesis" = esInferencial
      ? cand.tipo === "inferencia"
        ? "inferencia"
        : "hipotesis"
      : cand.tipo ?? "hecho";

    // Fuentes externas (URL / X) jamás se inflan a `PROBADO`; solo `LEÍDO` o `HIPÓTESIS`
    let etiquetaFinal: EtiquetaEvidenciaResearch = cand.etiquetaEvidencia ?? (tipoFinal === "hecho" ? "LEÍDO" : "HIPÓTESIS");
    if (tipoFinal !== "hecho") {
      etiquetaFinal = "HIPÓTESIS";
    } else if (fuente.tipo === "url" || fuente.tipo === "marcadores-x") {
      if (etiquetaFinal === "PROBADO") etiquetaFinal = "LEÍDO";
    }

    const cita: CitaAncladaResearch = {
      fuenteId: fuente.id,
      ubicacion: fuente.ubicacion,
      fragmento: fragNeut.textoNeutralizado,
      sha256Fragmento: sha256(fragNorm),
      sha256Fuente: fuente.sha256Contenido,
      verificadaEnFuente: true,
      ...(reAnclajeLocal ? { reAnclajeLocal } : {}),
    };

    afirmacionesVerificadas.push({
      id: afId,
      texto: textoNeut.textoNeutralizado,
      tipo: tipoFinal,
      etiquetaEvidencia: etiquetaFinal,
      citas: [cita],
      ...(cand.tema ? { tema: cand.tema } : {}),
      ...(cand.polaridad ? { polaridad: cand.polaridad } : {}),
      ...(cand.metricaNumerica ? { metricaNumerica: cand.metricaNumerica } : {}),
    });
  }

  const contradicciones = detectarContradicciones(afirmacionesVerificadas);

  // Construir entrada formal para `verificarDominio("investigacion", ...)`
  const afirmacionesDominio: AfirmacionInvestigacion[] = afirmacionesVerificadas.map((af) => ({
    id: af.id,
    texto: af.texto,
    tipo: af.tipo,
    fuentes: af.citas.map((c) => c.fuenteId),
    ...(af.tema ? { tema: af.tema } : {}),
    ...(af.polaridad ? { polaridad: af.polaridad } : {}),
  }));
  // Si hubo conflictos numéricos no capturados por polaridad textual, propagarlos como afirmación de conflicto o reflejarlo
  const veredictoBase = verificarDominio("investigacion", {
    afirmaciones: afirmacionesDominio,
    fuentesCatalogo: fuentesRecolectadas.map((f) => ({
      id: f.id,
      ubicacion: f.ubicacion,
      verificada: f.verificada,
    })),
  });

  // Si hubo conflicto numérico detectado, también garantizar que quede reflejado en el veredicto de investigación
  const hayConflictoNumerico = contradicciones.some((c) => c.tipo === "conflicto-numerico");
  const veredictoDominio: VeredictoDominio =
    hayConflictoNumerico && veredictoBase.estado === "aprobado"
      ? verificarDominio("investigacion", {
          afirmaciones: [
            ...afirmacionesDominio,
            {
              id: "__conflicto-numerico-a",
              texto: "valor numérico consistente entre fuentes",
              tipo: "hecho",
              fuentes: [fuentesVerificadas[0]?.id ?? "sin-fuente"],
              tema: "consistencia-numerica",
              polaridad: "afirma",
            },
            {
              id: "__conflicto-numerico-b",
              texto: "valor numérico divergente detectado entre fuentes",
              tipo: "hecho",
              fuentes: [fuentesVerificadas[0]?.id ?? "sin-fuente"],
              tema: "consistencia-numerica",
              polaridad: "niega",
            },
          ],
          fuentesCatalogo: fuentesRecolectadas.map((f) => ({
            id: f.id,
            ubicacion: f.ubicacion,
            verificada: f.verificada,
          })),
        })
      : veredictoBase;

  const fuentesBloqueadas = fuentesRecolectadas
    .filter((f): f is FuenteRecolectadaResearch & { readonly estado: Exclude<EstadoRecoleccionFuente, "verificada"> } =>
      f.estado !== "verificada",
    )
    .map((f) => ({
      id: f.id,
      ubicacion: f.ubicacion,
      estado: f.estado,
      motivo: f.motivoBloqueo ?? f.estado,
    }));

  const inyeccionesNeutralizadas = fuentesRecolectadas.filter((f) => f.promptInjectionDetectado).length;

  const lineasMd: string[] = [
    `# Deep Research Verificado: ${consultaLimpia}`,
    "",
    `- **Fuentes verificadas:** ${fuentesVerificadas.length} / ${fuentesRecolectadas.length}`,
    `- **Fuentes bloqueadas (SSRF / CAPTCHA / acceso / política):** ${fuentesBloqueadas.length}`,
    `- **Inyecciones neutralizadas:** ${inyeccionesNeutralizadas}`,
    `- **Contradicciones detectadas:** ${contradicciones.length}`,
    `- **Veredicto dominio \`investigacion\`:** \`${veredictoDominio.estado}\``,
    "",
    "## Afirmaciones con cita verificada",
  ];
  for (const af of afirmacionesVerificadas) {
    const c = af.citas[0]!;
    lineasMd.push(`- **[${af.etiquetaEvidencia}]** (${af.id}) ${af.texto} — fuente \`${c.fuenteId}\` (\`${c.sha256Fragmento.slice(0, 12)}\`)`);
  }
  if (contradicciones.length > 0) {
    lineasMd.push("", "## Contradicciones");
    for (const ct of contradicciones) {
      lineasMd.push(`- [${ct.tipo}] ${ct.descripcion}`);
    }
  }
  if (fuentesBloqueadas.length > 0) {
    lineasMd.push("", "## Fuentes detenidas limpiamente");
    for (const fb of fuentesBloqueadas) {
      lineasMd.push(`- \`${fb.id}\` (${fb.estado}): ${fb.motivo}`);
    }
  }

  const base: Omit<ReciboDeepResearch, "selloSha256"> = {
    version: 1,
    consulta: consultaLimpia,
    generadoEn: new Date().toISOString(),
    userAgentUsado: USER_AGENT_ESME,
    fuentes: fuentesRecolectadas,
    fuentesBloqueadas,
    afirmaciones: afirmacionesVerificadas,
    afirmacionesDescartadas,
    contradicciones,
    inyeccionesNeutralizadas,
    veredictoDominio,
    resumenMarkdown: lineasMd.join("\n"),
  };

  return {
    ...base,
    selloSha256: calcularSelloReciboResearch(base),
  };
}

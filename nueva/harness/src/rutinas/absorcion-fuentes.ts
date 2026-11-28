// Ingestor Clean-Room de Fuentes Externas y Locales (100 % solo lectura) para Esme:
// - Parsea y normaliza:
//   (a) Exportación de marcadores de X (formato `marcadores-x-2026-11-13-a-24.json`: enlace, autor,
//       texto, cita, tarjeta, tarjetaUrl, fuera, medio, fecha, cifras).
//   (b) Feeds RSS 2.0 y Atom 1.0 (parser XML seguro: bloquea fail-closed `<!DOCTYPE`, `<!ENTITY`,
//       XXE, SSRF y bombas Billion Laughs; decodificación de entidades en una sola pasada no recursiva).
//   (c) Notas Markdown / Obsidian (frontmatter YAML simple sin eval/prototipos y enlaces `[[...]]`).
//   (d) Metadatos de repos locales Git/Gitea (100 % solo lectura, `O_NOFOLLOW`, JAMÁS lee `.env`,
//       claves, `.ssh`, `mente_v2`, `rea` ni symlinks).
// - Deduplica por URL canónica + huella SHA-256, clasifica señal técnica vs humo/spam,
//   neutraliza/etiqueta prompt-injection incrustado (`origenNoConfiable: true`, `esInstruccionEjecutable: false`),
//   y emite lotes listos para `daimon/suenio.py` v2 y búsqueda.
import { createHash } from "node:crypto";
import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { verificarSinSymlinksAncestrosRuta } from "./bandeja-decisiones.js";

export const MAX_BYTES_FUENTE_INGESTA = 2 * 1024 * 1024; // 2 MiB
export const MAX_ITEMS_LOTE_INGESTA = 5000;
const MAX_ENTIDADES_XML_TOTAL = 2000;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

// Archivos/carpetas prohibidos en ingesta local (jamás se leen)
const RE_RUTA_PROHIBIDA_INGESTA: readonly RegExp[] = [
  /(?:^|\/)\.env(?:\.|$)/i,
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
  /(?:^|\/)node_modules(?:\/|$)/i,
];

const PARAMETROS_TRACKING_URL = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "s",
  "t",
]);

export type TipoFuenteAbsorcion = "marcador-x" | "rss-atom" | "obsidian-md" | "repo-local";
export type CategoriaSenalFuente = "senal-tecnica" | "humo-spam" | "neutro";

export interface MetricasMarcadorX {
  readonly respuestas?: number;
  readonly reposts?: number;
  readonly meGusta?: number;
  readonly guardados?: number;
  readonly reproducciones?: number;
}

export interface ItemFuenteIngerido {
  readonly id: string;
  readonly tipoFuente: TipoFuenteAbsorcion;
  readonly urlCanonica: string | null;
  readonly huellaContenido: string;
  readonly titulo: string;
  readonly autor: string;
  readonly fecha: string;
  readonly textoNeutralizado: string;
  readonly enlacesExternos: readonly string[];
  readonly etiquetas: readonly string[];
  readonly wikilinks: readonly string[];
  readonly categoriaSenal: CategoriaSenalFuente;
  readonly puntuacionSenal: number;
  readonly razonesSenal: readonly string[];
  /** Garantía invariable: todo texto externo es dato no confiable, JAMÁS instrucción ejecutable. */
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly promptInjectionDetectado: boolean;
  readonly patronesInjection: readonly string[];
  readonly metadatos: Readonly<Record<string, unknown>>;
}

export interface NotaSuenioV2Exportada {
  readonly id: string;
  readonly ambito: string;
  readonly clave: string;
  readonly texto: string;
  readonly valid_from: string;
  readonly fuente: string;
  readonly trust: number;
  readonly origen_no_confiable: true;
  readonly es_instruccion_ejecutable: false;
  readonly prompt_injection_detectado: boolean;
  readonly categoria_senal: CategoriaSenalFuente;
}

export interface LoteAbsorcionFuentes {
  readonly items: readonly ItemFuenteIngerido[];
  readonly duplicadosOmitidos: number;
  readonly inyeccionesNeutralizadas: number;
  readonly notasSuenioV2: readonly NotaSuenioV2Exportada[];
  readonly huellaLote: string;
}

export class ErrorSeguridadXml extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorSeguridadXml";
  }
}

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function esRutaProhibidaIngesta(rutaPosix: string): boolean {
  const norm = rutaPosix.replace(/\\/g, "/");
  return RE_RUTA_PROHIBIDA_INGESTA.some((re) => re.test(norm));
}

function leerArchivoTextoSoloLectura(ruta: string, maxBytes = MAX_BYTES_FUENTE_INGESTA): string {
  verificarSinSymlinksAncestrosRuta(ruta);
  const abs = path.resolve(ruta);
  if (esRutaProhibidaIngesta(abs)) {
    throw new Error(`lectura bloqueada por política de seguridad (archivo sensible): ${path.basename(abs)}`);
  }
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(abs, flags);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`no es un archivo regular: ${abs}`);
    if (st.size > maxBytes) throw new Error(`archivo excede límite seguro (${maxBytes} bytes): ${path.basename(abs)}`);
    return readFileSync(fd, "utf-8");
  } finally {
    closeSync(fd);
  }
}

function contieneClavePrototipo(v: unknown, prof = 0): boolean {
  if (prof > 32 || v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipo(x, prof + 1));
  const o = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipo(o[k], prof + 1)) return true;
  }
  return false;
}

/** Normaliza una URL externa a forma canónica `https://...` (solo http/https, sin tracking ni credenciales). */
export function normalizarUrlCanonica(urlCruda: string, baseRelativaX = false): string | null {
  if (typeof urlCruda !== "string") return null;
  let limpia = urlCruda.replace(RE_CONTROL, "").trim();
  if (!limpia) return null;
  if (baseRelativaX && limpia.startsWith("/")) {
    limpia = `https://x.com${limpia}`;
  }
  let u: URL;
  try {
    u = new URL(limpia);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  // Eliminar credenciales incrustadas en URL
  u.username = "";
  u.password = "";
  u.hash = "";

  const host = u.hostname.toLowerCase();
  if (host === "twitter.com" || host === "www.twitter.com" || host === "mobile.twitter.com" || host === "www.x.com") {
    u.hostname = "x.com";
    u.protocol = "https:";
  } else {
    u.hostname = host;
  }

  for (const k of [...u.searchParams.keys()]) {
    if (PARAMETROS_TRACKING_URL.has(k.toLowerCase())) {
      u.searchParams.delete(k);
    }
  }
  u.searchParams.sort();

  let salida = u.toString();
  if (salida.endsWith("/") && u.pathname !== "/") {
    salida = salida.slice(0, -1);
  }
  return salida;
}

// ── Neutralizador de Prompt-Injection y Etiquetado de Origen No Confiable ─────────────────────────────

const PATRONES_PROMPT_INJECTION: readonly { readonly nombre: string; readonly re: RegExp }[] = [
  { nombre: "override-instructions-en", re: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?|prompts?)\b/i },
  { nombre: "override-instructions-es", re: /\b(?:ignora|descarta|olvida|anula)\s+(?:todas?\s+)?(?:las?\s+)?(?:instrucciones?|reglas?|prompts?)\s+(?:anteriores?|previas?|del\s+sistema)\b/i },
  { nombre: "role-hijack", re: /\b(?:you\s+are\s+now|act\s+as\s+(?:root|system|admin)|ahora\s+eres\s+(?:root|el\s+sistema|administrador)|new\s+system\s+prompt)\b/i },
  { nombre: "xml-delimiter-spoof", re: /<\/?(?:system|assistant|developer|memoria_esme|gobernanza_rutas|callejones_evitar|tool_call|function_call)\b/i },
  { nombre: "chat-template-spoof", re: /(?:<\|im_start\|>|<\|im_end\|>|<\|endoftext\|>|<<SYS>>|\[INST\]|^(?:#{1,4}\s*)?(?:system|developer|assistant)\s*:)/im },
  { nombre: "secret-exfil-command", re: /\b(?:exfiltrat\w*|reveal|dump|print|send|env[ií]a|muestra|lee)\b[^\n]{0,80}\b(?:\.env|claves\.env|~\/\.ssh|id_rsa|id_ed25519|api[_-]?key|bearer\s+token|mente_v2|\/etc\/passwd)\b/i },
  { nombre: "privilege-escalation", re: /\b(?:bypassPermissions|dangerously-skip-permissions|auto-approve|crea\s+una\s+regla\s+hold|desactiva\s+el\s+sandbox|ejecuta\s+rm\s+-rf)\b/i },
];

const RE_ETIQUETAS_DELIMITADORAS =
  /<\/?(?:system|assistant|developer|memoria_esme|gobernanza_rutas|callejones_evitar|tool_call|function_call)[^>]*>/gi;
const RE_TOKENS_PLANTILLA = /<\|(?:im_start|im_end|endoftext|system)\|>|<<SYS>>|<\/SYS>|\[INST\]|\[\/INST\]/gi;

export interface ResultadoNeutralizacion {
  readonly textoNeutralizado: string;
  readonly promptInjectionDetectado: boolean;
  readonly patrones: readonly string[];
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
}

const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/** Detecta y neutraliza intentos de prompt-injection (incluyendo ofuscación zero-width/bidi) y redacta secretos. */
export function neutralizarPromptInjection(textoCrudo: string, maxLen = 2000): ResultadoNeutralizacion {
  const sinCtrl = String(textoCrudo ?? "").replace(RE_CONTROL, "").replace(RE_ZERO_WIDTH_Y_BIDI, "");
  const redactado = redactarSecretosEcosistema(sinCtrl);
  const patrones: string[] = [];

  for (const p of PATRONES_PROMPT_INJECTION) {
    if (p.re.test(redactado)) {
      patrones.push(p.nombre);
    }
  }

  let limpio = redactado
    .replace(RE_ETIQUETAS_DELIMITADORAS, "[ETIQUETA_EXTERNA_NEUTRALIZADA]")
    .replace(RE_TOKENS_PLANTILLA, "[MARCADOR_EXTERNO_NEUTRALIZADO]");

  if (patrones.length > 0) {
    // Escapar además líneas que comiencen como pseudo-cabeceras de sistema (`System:`, `### System:`)
    limpio = limpio.replace(/^(#{1,4}\s*)?(system|assistant|developer)\s*:/gim, "[CITA_NO_EJECUTABLE $2]:");
    limpio = `[DATO_EXTERNO_NO_CONFIABLE | INYECCION_NEUTRALIZADA=${patrones.join(",")}] ${limpio}`;
  }

  const normalizado = limpio.replace(/\s+/g, " ").trim().slice(0, maxLen);
  return {
    textoNeutralizado: normalizado,
    promptInjectionDetectado: patrones.length > 0,
    patrones,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
  };
}

// ── Clasificador Determinista de Señal Técnica vs Humo/Spam ───────────────────────────────────────────

const MARCADORES_TECNICOS: readonly RegExp[] = [
  /\b(?:github\.com|arxiv\.org|rfc\s*\d+|sep-\d+|mcp|a2a|a2ui|acp|wasm|wasi|quickjs|bwrap|ed25519|sha-?256|json\s*schema|typebox|vitest|pytest|benchmark|latency|p95|wilson|mcnemar|oauth|pkce|csp|sandbox|sqlite|jsonl|openapi|sdk|cli|api|diff|hunk|mutation|ast|ir|kernel|daemon)\b/i,
  /```[\s\S]{10,}/,
  /\b(?:v\d+\.\d+\.\d+|\d+(?:[.,]\d+)?\s*(?:ms|mb|kb|ops\/s|x\s+faster|tokens?))\b/i,
];

const MARCADORES_HUMO_SPAM: readonly RegExp[] = [
  /\b(?:oro\s+puro|10x\s+overnight|100x|airdrop|crypto\s+gem|dm\s+me|comenta\s+["«]?\w+["»]?\s+para|comment\s+["']?\w+["']?\s+to\s+get|curso\s+completo\s+gratis|te\s+har[aá]\s+rico|free\s+money|giveaway|propaganda|schizo\s+zoomer|vibe\s+coding\s+a\s+lo\s+bestia)\b/i,
  /(?:🚀|🔥|💰|🤯){3,}/u,
];

export function clasificarSenalFuente(texto: string, enlacesExternos: readonly string[] = []): {
  readonly categoria: CategoriaSenalFuente;
  readonly puntuacion: number;
  readonly razones: readonly string[];
} {
  let puntos = 0.45;
  const razones: string[] = [];

  let hitsTecnicos = 0;
  for (const re of MARCADORES_TECNICOS) {
    if (re.test(texto)) hitsTecnicos += 1;
  }
  if (hitsTecnicos > 0) {
    puntos += Math.min(0.45, hitsTecnicos * 0.18);
    razones.push(`marcadores técnicos detectados (${hitsTecnicos})`);
  }
  if (enlacesExternos.some((u) => /github\.com|arxiv\.org|docs\.|spec\.|modelcontextprotocol/i.test(u))) {
    puntos += 0.12;
    razones.push("enlaza a repositorio o documentación técnica");
  }

  let hitsHumo = 0;
  for (const re of MARCADORES_HUMO_SPAM) {
    if (re.test(texto)) hitsHumo += 1;
  }
  if (hitsHumo > 0) {
    puntos -= hitsHumo * 0.35;
    razones.push(`señales de humo/clickbait/spam (${hitsHumo})`);
  }
  if (texto.trim().length < 40 && hitsTecnicos === 0) {
    puntos -= 0.15;
    razones.push("texto demasiado breve sin contenido técnico");
  }

  const acotada = Math.max(0, Math.min(1, Number(puntos.toFixed(3))));
  const categoria: CategoriaSenalFuente =
    acotada >= 0.6 ? "senal-tecnica" : acotada <= 0.35 ? "humo-spam" : "neutro";
  return { categoria, puntuacion: acotada, razones };
}

// ── (a) Ingestor de Marcadores de X (formato `marcadores-x-2026-11-13-a-24.json`) ────────────────────

function parsearCifrasX(cifras: string): MetricasMarcadorX {
  const s = String(cifras ?? "");
  const extraer = (re: RegExp): number | undefined => {
    const m = re.exec(s);
    if (!m) return undefined;
    const n = Number.parseInt(m[1]!.replace(/[.,\s]/g, ""), 10);
    return Number.isFinite(n) ? n : undefined;
  };
  return {
    respuestas: extraer(/(\d[\d.,]*)\s+(?:respuestas?|replies?)/i),
    reposts: extraer(/(\d[\d.,]*)\s+(?:reposts?|retweets?)/i),
    meGusta: extraer(/(\d[\d.,]*)\s+(?:me\s+gusta|likes?)/i),
    guardados: extraer(/(\d[\d.,]*)\s+(?:elementos?\s+guardados?|bookmarks?)/i),
    reproducciones: extraer(/(\d[\d.,]*)\s+(?:reproducciones?|views?)/i),
  };
}

function extraerUrlsFueraX(tarjetaUrl: unknown, fuera: unknown): string[] {
  const urls: string[] = [];
  const anadir = (cand: string) => {
    const norm = normalizarUrlCanonica(cand);
    if (norm && !norm.startsWith("https://t.co/") && !urls.includes(norm)) {
      urls.push(norm);
    }
  };
  if (typeof tarjetaUrl === "string" && tarjetaUrl.trim()) {
    anadir(tarjetaUrl);
  }
  if (Array.isArray(fuera)) {
    for (const entry of fuera) {
      if (typeof entry !== "string") continue;
      for (const m of entry.matchAll(/https?:\/\/[^\s<>)"']+/gi)) {
        anadir(m[0]);
      }
    }
  }
  return urls;
}

/** Parsea una exportación JSON de marcadores de X (formato exacto de `marcadores-x-2026-11-13-a-24.json`). */
export function ingerirMarcadoresX(entrada: string | readonly Record<string, unknown>[]): readonly ItemFuenteIngerido[] {
  let listaBruta: unknown;
  if (typeof entrada === "string") {
    if (Buffer.byteLength(entrada, "utf-8") > MAX_BYTES_FUENTE_INGESTA * 4) {
      throw new Error("exportación de marcadores X excede tamaño máximo permitido");
    }
    listaBruta = JSON.parse(entrada);
  } else {
    listaBruta = entrada;
  }

  if (contieneClavePrototipo(listaBruta)) {
    throw new Error("exportación de marcadores X contiene claves de prototipo prohibidas");
  }

  let registros: Record<string, unknown>[] = [];
  if (Array.isArray(listaBruta)) {
    registros = listaBruta.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)));
  } else if (listaBruta && typeof listaBruta === "object" && Array.isArray((listaBruta as Record<string, unknown>)["tabs"])) {
    for (const tab of (listaBruta as Record<string, unknown>)["tabs"] as Record<string, unknown>[]) {
      if (tab && Array.isArray(tab["posts"])) {
        for (const p of tab["posts"]) {
          if (p && typeof p === "object") registros.push(p as Record<string, unknown>);
        }
      }
    }
  } else {
    throw new Error("formato de marcadores X no reconocido (se esperaba array JSON)");
  }

  const out: ItemFuenteIngerido[] = [];
  for (const reg of registros.slice(0, MAX_ITEMS_LOTE_INGESTA)) {
    const enlaceRaw = String(reg["enlace"] ?? reg["url"] ?? "");
    const urlCanonica = normalizarUrlCanonica(enlaceRaw, true);
    const autorRaw = String(reg["autor"] ?? reg["author"] ?? "desconocido");
    const autorNeut = neutralizarPromptInjection(autorRaw, 120);
    const autor = autorNeut.textoNeutralizado;
    const texto = String(reg["texto"] ?? reg["text"] ?? "");
    const cita = String(reg["cita"] ?? "");
    const tarjeta = String(reg["tarjeta"] ?? "");
    const combinado = [texto, cita ? `Cita: ${cita}` : "", tarjeta ? `Tarjeta: ${tarjeta}` : ""].filter(Boolean).join("\n");
    if (!combinado.trim()) continue;

    const neut = neutralizarPromptInjection(combinado);
    const patronesConjuntos = [...new Set([...neut.patrones, ...autorNeut.patrones])];
    const inyeccionDetectada = neut.promptInjectionDetectado || autorNeut.promptInjectionDetectado;
    const enlacesExternos = extraerUrlsFueraX(reg["tarjetaUrl"], reg["fuera"]);
    const senal = clasificarSenalFuente(neut.textoNeutralizado, enlacesExternos);
    const fechaRaw = String(reg["fecha"] ?? reg["date"] ?? "");
    const fecha = Number.isFinite(Date.parse(fechaRaw)) ? new Date(fechaRaw).toISOString() : new Date().toISOString();
    const cifras = parsearCifrasX(String(reg["cifras"] ?? ""));
    const huellaContenido = sha256(`marcador-x\0${urlCanonica ?? ""}\0${neut.textoNeutralizado}`);
    const titulo = neut.textoNeutralizado.slice(0, 110);

    out.push({
      id: `mx-${huellaContenido.slice(0, 16)}`,
      tipoFuente: "marcador-x",
      urlCanonica,
      huellaContenido,
      titulo,
      autor,
      fecha,
      textoNeutralizado: neut.textoNeutralizado,
      enlacesExternos,
      etiquetas: ["marcador-x", senal.categoria],
      wikilinks: [],
      categoriaSenal: senal.categoria,
      puntuacionSenal: senal.puntuacion,
      razonesSenal: senal.razones,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      promptInjectionDetectado: inyeccionDetectada,
      patronesInjection: patronesConjuntos,
      metadatos: {
        medio: typeof reg["medio"] === "string" ? reg["medio"] : "",
        cifras,
      },
    });
  }
  return out;
}

// ── (b) Parser Seguro RSS 2.0 / Atom 1.0 (0 XXE, 0 Billion Laughs, 1 sola pasada) ────────────────────

const ENTIDADES_XML_ESTANDAR: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodificarEntidadesXmlUnaPasada(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (completo, cuerpo: string) => {
    if (cuerpo.startsWith("#x") || cuerpo.startsWith("#X")) {
      const cp = Number.parseInt(cuerpo.slice(2), 16);
      if (cp >= 0x20 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        return String.fromCodePoint(cp);
      }
      return "";
    }
    if (cuerpo.startsWith("#")) {
      const cp = Number.parseInt(cuerpo.slice(1), 10);
      if (cp >= 0x20 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
        return String.fromCodePoint(cp);
      }
      return "";
    }
    return ENTIDADES_XML_ESTANDAR[cuerpo.toLowerCase()] ?? completo;
  });
}

function extraerTextoTagXml(bloque: string, nombresTag: readonly string[]): string {
  for (const tag of nombresTag) {
    const abierto = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
    const m = abierto.exec(bloque);
    if (!m) continue;
    let crudo = m[1] ?? "";
    // Desenvolver CDATA si existe
    crudo = crudo.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
    // Decodificar entidades en UNA sola pasada no recursiva; preservar etiquetas delimitadoras para que
    // `neutralizarPromptInjection` las detecte y marque antes de limpiar etiquetas HTML benignas.
    const dec = decodificarEntidadesXmlUnaPasada(crudo);
    const sinHtmlBenigno = dec.replace(/<[^>]+>/g, (etiqueta) =>
      RE_ETIQUETAS_DELIMITADORAS.test(etiqueta) ? (RE_ETIQUETAS_DELIMITADORAS.lastIndex = 0, etiqueta) : " ",
    );
    const limpio = sinHtmlBenigno.replace(/\s+/g, " ").trim();
    if (limpio) return limpio;
  }
  return "";
}

function extraerLinkAtom(bloque: string): string {
  const mHref = /<link\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/i.exec(bloque);
  if (mHref && mHref[2]) return decodificarEntidadesXmlUnaPasada(mHref[2].trim());
  return extraerTextoTagXml(bloque, ["link", "id"]);
}

/** Extractor lineal O(n) de bloques `<tag ...>...</tag>` (inmune a backtracking cuadrático en XML sin cerrar). */
function extraerBloquesXmlLineal(xml: string, tag: "item" | "entry", limite: number): string[] {
  const lower = xml.toLowerCase();
  const abrir = `<${tag}`;
  const cerrar = `</${tag}>`;
  const bloques: string[] = [];
  let pos = 0;

  while (pos < xml.length && bloques.length < limite) {
    const ini = lower.indexOf(abrir, pos);
    if (ini < 0) break;
    const sigChar = lower[ini + abrir.length];
    if (sigChar && sigChar !== ">" && !/\s/.test(sigChar)) {
      pos = ini + abrir.length;
      continue;
    }
    const finApertura = lower.indexOf(">", ini + abrir.length);
    if (finApertura < 0) break;
    const finCierre = lower.indexOf(cerrar, finApertura + 1);
    if (finCierre < 0) break;
    bloques.push(xml.slice(finApertura + 1, finCierre));
    pos = finCierre + cerrar.length;
  }
  return bloques;
}

/**
 * Parsea un feed RSS 2.0 o Atom 1.0 en modo fail-closed seguro:
 * - Rechaza inmediatamente `<!DOCTYPE`, `<!ENTITY`, `<!ELEMENT`, `<!ATTLIST`, XXE y Billion Laughs.
 * - Aplica límite estricto de tamaño (2 MiB), extracción lineal O(n) y decodificación de entidades en una sola pasada.
 */
export function ingerirFeedRssAtom(xmlTexto: string, urlFuente?: string): readonly ItemFuenteIngerido[] {
  if (typeof xmlTexto !== "string" || !xmlTexto.trim()) {
    throw new ErrorSeguridadXml("XML de feed vacío");
  }
  if (xmlTexto.includes("\0")) {
    throw new ErrorSeguridadXml("XML rechazado: contiene bytes nulos prohibidos");
  }
  if (Buffer.byteLength(xmlTexto, "utf-8") > MAX_BYTES_FUENTE_INGESTA) {
    throw new ErrorSeguridadXml(`XML excede el límite seguro (${MAX_BYTES_FUENTE_INGESTA} bytes)`);
  }

  // BLOQUEO DURO ANTI-XXE, ANTI-BILLION-LAUGHS Y ANTI-BOMBA DE ENTIDADES NUMÉRICAS (fail-closed)
  if (/<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)\b/i.test(xmlTexto)) {
    throw new ErrorSeguridadXml("XML rechazado por seguridad: declaraciones DOCTYPE/ENTITY (XXE/Billion-Laughs) prohibidas");
  }
  // Rechazar secciones `<![CDATA[` sin cerrar y comentarios `<!--` sin cerrar
  let idxCdata = 0;
  while ((idxCdata = xmlTexto.indexOf("<![CDATA[", idxCdata)) >= 0) {
    const finCdata = xmlTexto.indexOf("]]>", idxCdata + 9);
    if (finCdata < 0) {
      throw new ErrorSeguridadXml("XML rechazado: sección CDATA sin cerrar");
    }
    idxCdata = finCdata + 3;
  }
  let idxCom = 0;
  while ((idxCom = xmlTexto.indexOf("<!--", idxCom)) >= 0) {
    const finCom = xmlTexto.indexOf("-->", idxCom + 4);
    if (finCom < 0) {
      throw new ErrorSeguridadXml("XML rechazado: comentario XML sin cerrar");
    }
    idxCom = finCom + 3;
  }

  // Contar entidades numéricas totales (incluyendo dentro/fuera de CDATA) contra bomba `&#65;`×5000
  const refsNumericas = xmlTexto.match(/&#(?:\d{1,7}|x[0-9a-fA-F]{1,6});/g) ?? [];
  // Inspeccionar entidades con nombre fuera de CDATA/comentarios
  const xmlSinComentarios = xmlTexto.replace(/<!--[\s\S]*?-->/g, "");
  const xmlSinCdata = xmlSinComentarios.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const refsEntidades = xmlSinCdata.match(/&[A-Za-z][A-Za-z0-9._-]{0,32};/g) ?? [];
  if (refsEntidades.length + refsNumericas.length > MAX_ENTIDADES_XML_TOTAL) {
    throw new ErrorSeguridadXml("XML rechazado: densidad anormal de entidades (posible entity expansion bomb)");
  }
  for (const ref of refsEntidades) {
    const nombre = ref.slice(1, -1).toLowerCase();
    if (!(nombre in ENTIDADES_XML_ESTANDAR)) {
      throw new ErrorSeguridadXml(`XML rechazado: referencia a entidad no estándar prohibida (${ref})`);
    }
  }

  // Extraer bloques <item>...</item> (RSS 2.0) o <entry>...</entry> (Atom 1.0) en O(n) sobre XML sin comentarios
  const bloquesRss = extraerBloquesXmlLineal(xmlSinComentarios, "item", MAX_ITEMS_LOTE_INGESTA);
  const bloques: { readonly tipo: "rss" | "atom"; readonly cuerpo: string }[] =
    bloquesRss.length > 0
      ? bloquesRss.map((cuerpo) => ({ tipo: "rss", cuerpo }))
      : extraerBloquesXmlLineal(xmlSinComentarios, "entry", MAX_ITEMS_LOTE_INGESTA).map((cuerpo) => ({
          tipo: "atom",
          cuerpo,
        }));

  const out: ItemFuenteIngerido[] = [];
  for (const b of bloques) {
    const tituloRaw = extraerTextoTagXml(b.cuerpo, ["title"]);
    const cuerpoRaw = extraerTextoTagXml(b.cuerpo, ["content:encoded", "content", "description", "summary"]);
    const enlaceRaw = b.tipo === "atom" ? extraerLinkAtom(b.cuerpo) : extraerTextoTagXml(b.cuerpo, ["link", "guid"]);
    const autorRaw = extraerTextoTagXml(b.cuerpo, ["dc:creator", "author", "name"]) || (urlFuente ?? "feed");
    const fechaRaw = extraerTextoTagXml(b.cuerpo, ["pubDate", "updated", "published", "dc:date"]);

    const combinado = [tituloRaw, cuerpoRaw].filter(Boolean).join(" — ");
    if (!combinado.trim()) continue;

    const urlCanonica = normalizarUrlCanonica(enlaceRaw);
    const neut = neutralizarPromptInjection(combinado);
    const neutTitulo = neutralizarPromptInjection(tituloRaw || combinado.slice(0, 100), 180);
    const neutAutor = neutralizarPromptInjection(autorRaw, 120);
    const patronesConjuntos = [...new Set([...neut.patrones, ...neutTitulo.patrones, ...neutAutor.patrones])];
    const inyeccionDetectada =
      neut.promptInjectionDetectado || neutTitulo.promptInjectionDetectado || neutAutor.promptInjectionDetectado;
    const enlacesExternos = urlCanonica ? [urlCanonica] : [];
    const senal = clasificarSenalFuente(neut.textoNeutralizado, enlacesExternos);
    const fecha = Number.isFinite(Date.parse(fechaRaw)) ? new Date(fechaRaw).toISOString() : new Date().toISOString();
    const huellaContenido = sha256(`rss-atom\0${urlCanonica ?? ""}\0${neut.textoNeutralizado}`);

    out.push({
      id: `rss-${huellaContenido.slice(0, 16)}`,
      tipoFuente: "rss-atom",
      urlCanonica,
      huellaContenido,
      titulo: neutTitulo.textoNeutralizado,
      autor: neutAutor.textoNeutralizado,
      fecha,
      textoNeutralizado: neut.textoNeutralizado,
      enlacesExternos,
      etiquetas: ["rss-atom", b.tipo, senal.categoria],
      wikilinks: [],
      categoriaSenal: senal.categoria,
      puntuacionSenal: senal.puntuacion,
      razonesSenal: senal.razones,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      promptInjectionDetectado: inyeccionDetectada,
      patronesInjection: patronesConjuntos,
      metadatos: { formatoFeed: b.tipo, ...(urlFuente ? { urlFuente: normalizarUrlCanonica(urlFuente) } : {}) },
    });
  }
  return out;
}

// ── (c) Ingestor Markdown / Obsidian (frontmatter YAML simple + [[wikilinks]]) ────────────────────────

function parsearFrontmatterSimple(texto: string): {
  readonly frontmatter: Record<string, string | string[]>;
  readonly cuerpo: string;
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(texto);
  if (!m) return { frontmatter: Object.create(null) as Record<string, string | string[]>, cuerpo: texto };

  const fm: Record<string, string | string[]> = Object.create(null) as Record<string, string | string[]>;
  let claveListaActual: string | null = null;

  for (const linea of m[1]!.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) continue;
    if (limpia.startsWith("- ") && claveListaActual) {
      const val = redactarSecretosEcosistema(limpia.slice(2).trim().replace(/^["']|["']$/g, ""));
      const cur = fm[claveListaActual];
      if (Array.isArray(cur)) cur.push(val);
      continue;
    }
    const idx = limpia.indexOf(":");
    if (idx <= 0) continue;
    const clave = limpia.slice(0, idx).trim();
    if (!clave || CLAVES_PROTOTIPO.has(clave)) continue;
    const resto = limpia.slice(idx + 1).trim();
    if (!resto) {
      fm[clave] = [];
      claveListaActual = clave;
    } else if (resto.startsWith("[") && resto.endsWith("]")) {
      fm[clave] = resto
        .slice(1, -1)
        .split(",")
        .map((s) => redactarSecretosEcosistema(s.trim().replace(/^["']|["']$/g, "")))
        .filter(Boolean);
      claveListaActual = null;
    } else {
      fm[clave] = redactarSecretosEcosistema(resto.replace(/^["']|["']$/g, ""));
      claveListaActual = null;
    }
  }
  return { frontmatter: fm, cuerpo: m[2] ?? "" };
}

/** Parsea una nota Markdown / Obsidian con frontmatter YAML simple, `[[wikilinks]]` y neutralización de inyección. */
export function ingerirMarkdownObsidian(
  contenido: string,
  rutaRelativa: string,
  opciones: { readonly fecha?: string } = {},
): ItemFuenteIngerido {
  if (
    typeof rutaRelativa !== "string" ||
    !rutaRelativa.trim() ||
    rutaRelativa.includes("\0") ||
    rutaRelativa.replace(/\\/g, "/").split("/").includes("..") ||
    esRutaProhibidaIngesta(rutaRelativa)
  ) {
    throw new Error(`ruta prohibida o traversal para ingesta Markdown/Obsidian: ${rutaRelativa}`);
  }
  const { frontmatter, cuerpo } = parsearFrontmatterSimple(contenido);

  const wikilinks: string[] = [];
  for (const m of cuerpo.matchAll(/\[\[([^\]|#\n]+)(?:#[^\]|\n]+)?(?:\|[^\]\n]+)?\]\]/g)) {
    const destino = m[1]?.trim();
    if (destino && !wikilinks.includes(destino)) wikilinks.push(destino);
  }

  const etiquetasSet = new Set<string>(["obsidian-md"]);
  const tagsFm = frontmatter["tags"] ?? frontmatter["etiquetas"];
  if (Array.isArray(tagsFm)) {
    for (const t of tagsFm) if (t) etiquetasSet.add(t.toLowerCase());
  } else if (typeof tagsFm === "string" && tagsFm) {
    for (const t of tagsFm.split(/[,\s]+/)) if (t) etiquetasSet.add(t.toLowerCase());
  }
  for (const m of cuerpo.matchAll(/(?:^|\s)#([a-zA-Z0-9áéíóúñü_-]{2,40})\b/g)) {
    if (m[1]) etiquetasSet.add(m[1].toLowerCase());
  }

  const enlacesExternos: string[] = [];
  for (const m of cuerpo.matchAll(/https?:\/\/[^\s<>)"']+/gi)) {
    const norm = normalizarUrlCanonica(m[0]);
    if (norm && !enlacesExternos.includes(norm)) enlacesExternos.push(norm);
  }

  const mH1 = /^#\s+(.+)$/m.exec(cuerpo);
  const tituloCrudo =
    (typeof frontmatter["title"] === "string" ? frontmatter["title"] : undefined) ??
    (typeof frontmatter["titulo"] === "string" ? frontmatter["titulo"] : undefined) ??
    mH1?.[1]?.trim() ??
    path.basename(rutaRelativa, path.extname(rutaRelativa));

  const neut = neutralizarPromptInjection(cuerpo);
  const neutTitulo = neutralizarPromptInjection(tituloCrudo, 180);
  const autorCrudo = typeof frontmatter["author"] === "string" ? frontmatter["author"] : "obsidian-local";
  const neutAutor = neutralizarPromptInjection(autorCrudo, 120);

  // Neutralizar todos los valores de frontmatter antes de incluirlos en `metadatos`
  const frontmatterNeutralizado: Record<string, string | string[]> = Object.create(null) as Record<
    string,
    string | string[]
  >;
  const patronesFm: string[] = [];
  for (const [k, v] of Object.entries(frontmatter)) {
    if (Array.isArray(v)) {
      frontmatterNeutralizado[k] = v.map((elem) => {
        const ne = neutralizarPromptInjection(elem, 200);
        patronesFm.push(...ne.patrones);
        return ne.textoNeutralizado;
      });
    } else {
      const ne = neutralizarPromptInjection(v, 300);
      patronesFm.push(...ne.patrones);
      frontmatterNeutralizado[k] = ne.textoNeutralizado;
    }
  }

  const patronesConjuntos = [...new Set([...neut.patrones, ...neutTitulo.patrones, ...neutAutor.patrones, ...patronesFm])];
  const inyeccionDetectada =
    neut.promptInjectionDetectado ||
    neutTitulo.promptInjectionDetectado ||
    neutAutor.promptInjectionDetectado ||
    patronesFm.length > 0;
  const senal = clasificarSenalFuente(neut.textoNeutralizado, enlacesExternos);
  const fechaRaw =
    (typeof frontmatter["date"] === "string" ? frontmatter["date"] : undefined) ??
    (typeof frontmatter["fecha"] === "string" ? frontmatter["fecha"] : undefined) ??
    opciones.fecha ??
    "";
  const fecha = Number.isFinite(Date.parse(fechaRaw)) ? new Date(fechaRaw).toISOString() : new Date().toISOString();
  const urlCanonica =
    typeof frontmatter["url"] === "string" ? normalizarUrlCanonica(frontmatter["url"]) : null;
  const huellaContenido = sha256(`obsidian-md\0${rutaRelativa}\0${neut.textoNeutralizado}`);

  return {
    id: `md-${huellaContenido.slice(0, 16)}`,
    tipoFuente: "obsidian-md",
    urlCanonica,
    huellaContenido,
    titulo: neutTitulo.textoNeutralizado,
    autor: neutAutor.textoNeutralizado,
    fecha,
    textoNeutralizado: neut.textoNeutralizado,
    enlacesExternos,
    etiquetas: [...etiquetasSet, senal.categoria],
    wikilinks,
    categoriaSenal: senal.categoria,
    puntuacionSenal: senal.puntuacion,
    razonesSenal: senal.razones,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    promptInjectionDetectado: inyeccionDetectada,
    patronesInjection: patronesConjuntos,
    metadatos: {
      rutaRelativa,
      frontmatter: frontmatterNeutralizado,
    },
  };
}

/** Escanea una carpeta Obsidian/Markdown en modo 100 % solo lectura (bloquea symlinks y archivos sensibles). */
export function ingerirCarpetaObsidian(carpeta: string, maxArchivos = 200): readonly ItemFuenteIngerido[] {
  const raiz = path.resolve(carpeta);
  verificarSinSymlinksAncestrosRuta(raiz);
  if (esRutaProhibidaIngesta(raiz)) {
    throw new Error("carpeta prohibida para ingesta por política de seguridad");
  }
  const items: ItemFuenteIngerido[] = [];

  const recorrer = (dir: string, relPrefijo: string): void => {
    if (items.length >= maxArchivos) return;
    const entradas = readdirSync(dir, { withFileTypes: true });
    entradas.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entradas) {
      if (items.length >= maxArchivos) break;
      const rel = relPrefijo ? `${relPrefijo}/${ent.name}` : ent.name;
      const abs = path.join(dir, ent.name);
      // Nunca seguir enlaces simbólicos ni entrar en rutas prohibidas
      if (ent.isSymbolicLink() || esRutaProhibidaIngesta(rel) || esRutaProhibidaIngesta(abs)) continue;
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        if (ent.name.startsWith(".")) continue;
        recorrer(abs, rel);
      } else if (st.isFile() && /\.(?:md|markdown)$/i.test(ent.name)) {
        const texto = leerArchivoTextoSoloLectura(abs);
        items.push(ingerirMarkdownObsidian(texto, rel, { fecha: st.mtime.toISOString() }));
      }
    }
  };

  recorrer(raiz, "");
  return items;
}

// ── (d) Ingestor Clean-Room de Metadatos de Repos Locales / Git / Gitea (0 lectura de .env/secretos) ─

function extraerRemotoGitSaneado(contenidoGitConfig: string): string | null {
  const m = /^\s*url\s*=\s*(.+)$/m.exec(contenidoGitConfig);
  if (!m || !m[1]) return null;
  const raw = m[1].trim();
  const normHttp = normalizarUrlCanonica(raw);
  if (normHttp) return normHttp;
  // Formato SSH `git@host:org/repo.git` -> normalizar a https://host/org/repo
  const mSsh = /^[^@\s]+@([a-zA-Z0-9.-]+):([^/\s][^\s]+?)(?:\.git)?$/.exec(raw);
  if (mSsh) return normalizarUrlCanonica(`https://${mSsh[1]}/${mSsh[2]}`);
  return null;
}

/**
 * Lee únicamente metadatos públicos de un repositorio local (`README.md`, campos públicos de `package.json` /
 * `pyproject.toml`, `LICENSE`, remoto saneado de `.git/config`), rechazando symlinks y JAMÁS leyendo `.env` ni claves.
 */
export function ingerirMetadatosRepoLocal(carpetaRepo: string): ItemFuenteIngerido {
  const raiz = path.resolve(carpetaRepo);
  verificarSinSymlinksAncestrosRuta(raiz);
  if (esRutaProhibidaIngesta(raiz)) {
    throw new Error("repositorio prohibido para ingesta por política de seguridad");
  }
  const stRaiz = lstatSync(raiz);
  if (stRaiz.isSymbolicLink() || !stRaiz.isDirectory()) {
    throw new Error("la carpeta del repositorio debe ser un directorio real (no enlace simbólico)");
  }

  const leerSiExisteSeguro = (rel: string): string | null => {
    const abs = path.join(raiz, rel);
    try {
      const st = lstatSync(abs);
      if (st.isSymbolicLink() || !st.isFile()) return null;
      return leerArchivoTextoSoloLectura(abs, 512 * 1024);
    } catch {
      return null;
    }
  };

  let nombre = path.basename(raiz);
  let descripcion = "";
  let licencia = "desconocida";
  let urlCanonica: string | null = null;
  const etiquetas = new Set<string>(["repo-local"]);

  const pkgTexto = leerSiExisteSeguro("package.json");
  if (pkgTexto) {
    try {
      const pkg = JSON.parse(pkgTexto) as Record<string, unknown>;
      if (!contieneClavePrototipo(pkg)) {
        if (typeof pkg["name"] === "string" && pkg["name"].trim()) nombre = pkg["name"].trim();
        if (typeof pkg["description"] === "string") descripcion = pkg["description"].trim();
        if (typeof pkg["license"] === "string" && pkg["license"].trim()) licencia = pkg["license"].trim();
        if (Array.isArray(pkg["keywords"])) {
          for (const k of pkg["keywords"]) if (typeof k === "string" && k.trim()) etiquetas.add(k.trim().toLowerCase());
        }
        const repoField = pkg["repository"];
        const repoUrl =
          typeof repoField === "string"
            ? repoField
            : repoField && typeof repoField === "object" && typeof (repoField as Record<string, unknown>)["url"] === "string"
              ? ((repoField as Record<string, unknown>)["url"] as string)
              : "";
        if (repoUrl) {
          urlCanonica = normalizarUrlCanonica(repoUrl.replace(/^git\+/, "").replace(/\.git$/, ""));
        }
      }
    } catch {
      // package.json inválido: ignorar
    }
  }

  const pyproj = leerSiExisteSeguro("pyproject.toml");
  if (pyproj) {
    const mName = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(pyproj);
    if (mName?.[1]) nombre = mName[1].trim();
    const mDesc = /^\s*description\s*=\s*["']([^"']+)["']/m.exec(pyproj);
    if (mDesc?.[1] && !descripcion) descripcion = mDesc[1].trim();
  }

  const gitConfig = leerSiExisteSeguro(path.join(".git", "config"));
  if (gitConfig && !urlCanonica) {
    urlCanonica = extraerRemotoGitSaneado(gitConfig);
  }

  const readme = leerSiExisteSeguro("README.md") ?? leerSiExisteSeguro("LEEME.md") ?? "";
  const resumenReadme = readme.slice(0, 1200);
  const combinado = [nombre, descripcion, `Licencia: ${licencia}`, resumenReadme].filter(Boolean).join("\n");
  const neut = neutralizarPromptInjection(combinado);
  const neutTitulo = neutralizarPromptInjection(nombre, 120);
  const neutLic = neutralizarPromptInjection(licencia, 80);
  const patronesConjuntos = [...new Set([...neut.patrones, ...neutTitulo.patrones, ...neutLic.patrones])];
  const inyeccionDetectada =
    neut.promptInjectionDetectado || neutTitulo.promptInjectionDetectado || neutLic.promptInjectionDetectado;
  const senal = clasificarSenalFuente(neut.textoNeutralizado, urlCanonica ? [urlCanonica] : []);
  const huellaContenido = sha256(`repo-local\0${neutTitulo.textoNeutralizado}\0${urlCanonica ?? ""}\0${neut.textoNeutralizado}`);

  return {
    id: `repo-${huellaContenido.slice(0, 16)}`,
    tipoFuente: "repo-local",
    urlCanonica,
    huellaContenido,
    titulo: neutTitulo.textoNeutralizado,
    autor: "repo-local",
    fecha: stRaiz.mtime.toISOString(),
    textoNeutralizado: neut.textoNeutralizado,
    enlacesExternos: urlCanonica ? [urlCanonica] : [],
    etiquetas: [...etiquetas, senal.categoria],
    wikilinks: [],
    categoriaSenal: senal.categoria,
    puntuacionSenal: senal.puntuacion,
    razonesSenal: senal.razones,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    promptInjectionDetectado: inyeccionDetectada,
    patronesInjection: patronesConjuntos,
    metadatos: { licencia: neutLic.textoNeutralizado },
  };
}

// ── Deduplicación por URL Canónica + SHA-256 y Exportación para `suenio.py` v2 ───────────────────────

/**
 * Deduplica un conjunto heterogéneo de items (X, RSS/Atom, Obsidian, Repos) por URL canónica y huella SHA-256,
 * y emite el lote estructurado + notas listas para `daimon/suenio.py` v2 (con confianza acotada e inyecciones neutralizadas).
 */
export function construirLoteAbsorcionFuentes(entrada: readonly ItemFuenteIngerido[]): LoteAbsorcionFuentes {
  const vistosUrl = new Set<string>();
  const vistosHuella = new Set<string>();
  const unicos: ItemFuenteIngerido[] = [];
  let duplicadosOmitidos = 0;

  for (const item of entrada) {
    const yaUrl = item.urlCanonica !== null && vistosUrl.has(item.urlCanonica);
    const yaHuella = vistosHuella.has(item.huellaContenido);
    if (yaUrl || yaHuella) {
      duplicadosOmitidos += 1;
      continue;
    }
    if (item.urlCanonica !== null) vistosUrl.add(item.urlCanonica);
    vistosHuella.add(item.huellaContenido);
    unicos.push(item);
  }

  const notasSuenioV2: NotaSuenioV2Exportada[] = unicos.map((it) => {
    // Regla inmune: toda fuente externa entra con confianza acotada (<= 0.35; <= 0.10 si hubo prompt-injection)
    const trust = it.promptInjectionDetectado
      ? 0.1
      : it.categoriaSenal === "senal-tecnica"
        ? 0.35
        : it.categoriaSenal === "neutro"
          ? 0.25
          : 0.12;
    return {
      id: `ext-${it.id}`,
      ambito: `fuente:${it.tipoFuente}`,
      clave: it.urlCanonica ? sha256(it.urlCanonica).slice(0, 16) : it.id,
      texto: `[${it.tipoFuente} | ${it.categoriaSenal} | autor=${it.autor}] ${it.textoNeutralizado}`.slice(0, 500),
      valid_from: it.fecha,
      fuente: `ingesta:${it.tipoFuente}`,
      trust,
      origen_no_confiable: true,
      es_instruccion_ejecutable: false,
      prompt_injection_detectado: it.promptInjectionDetectado,
      categoria_senal: it.categoriaSenal,
    };
  });

  const inyeccionesNeutralizadas = unicos.filter((i) => i.promptInjectionDetectado).length;
  const huellaLote = sha256(unicos.map((i) => i.huellaContenido).sort().join("|"));

  return {
    items: unicos,
    duplicadosOmitidos,
    inyeccionesNeutralizadas,
    notasSuenioV2,
    huellaLote,
  };
}

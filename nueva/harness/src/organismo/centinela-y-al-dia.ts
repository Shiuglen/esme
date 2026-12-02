// Ronda 33 (v3.33.0) — Centinela Silencioso de Deriva/Negativas Nube + Briefing «Al Día» (0 tokens IA)
// + Conexión directa con Rust #13 (`verificar_cadena_recibos_y_presupuesto` vía `puente-nucleo-rust.ts`).
// Garantías: `sinGpuLocal: true` fail-closed, briefing 0 tokens IA con «regla de callarse»,
// detección de negativas en nube (ES/EN fuera de bloques de código) y pausa USD no-destructiva.

import { createHash } from "node:crypto";
import os from "node:os";
import type { TarjetaBandeja } from "../rutinas/bandeja-decisiones.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import type { AlmacenCognitivoAceV3 } from "./almacen-ace-persistente.js";
import { validarDestinoNubeSinGpuLocal } from "./motor-streaming-nube.js";
import {
  auditarCadenaRecibosRust,
  HASH_GENESIS_CADENA_RECIBOS,
  sellarReciboEncadenadoRust,
  verificarCadenaRecibosYPresupuestoTs,
  type EntradaCadenaRecibosRust,
  type OpcionesPuenteRustV3,
  type ReciboCadenaRust,
  type ReciboCadenaSelladoRust,
  type ResultadoCadenaRecibosRust,
  type TipoReciboCadena,
} from "./puente-nucleo-rust.js";

export {
  HASH_GENESIS_CADENA_RECIBOS,
  verificarCadenaRecibosYPresupuestoTs as evaluarCadenaRecibosRespaldoTs,
  type EntradaCadenaRecibosRust,
  type ReciboCadenaRust,
  type ReciboCadenaSelladoRust,
  type ResultadoCadenaRecibosRust,
  type TipoReciboCadena,
};

export const VERSION_CENTINELA_AL_DIA_V3 = "3.33.0" as const;
export const MAX_RECIBOS_CADENA_R33 = 256;
export const MAX_PRESUPUESTO_USD_CADENA_R33 = 10_000;

export type CasaNubeRelevoV3 = "anthropic" | "google" | "openai" | "deepseek";

export interface ElementoPendienteBriefingV3 {
  readonly id: string;
  readonly titulo: string;
  readonly porque: string;
  readonly riesgo?: "bajo" | "medio" | "alto" | "critico";
  readonly costeEstimadoUSD?: number;
  readonly creadaEn?: string;
  readonly estado?: TarjetaBandeja["estado"];
}

export interface AlertaDerivaNubeV3 {
  readonly id: string;
  readonly proveedor: string;
  readonly modelo: string;
  readonly motivo: string;
  readonly casaRelevoSugerida?: CasaNubeRelevoV3 | null;
  readonly enIso: string;
}

export interface DependenciasBriefingAlDiaV3 {
  readonly almacenAce?: AlmacenCognitivoAceV3;
  readonly recibos?: readonly ReciboCadenaRust[];
  readonly hashPrevioBase?: string;
  readonly bandejaPendientes?: readonly (TarjetaBandeja | ElementoPendienteBriefingV3)[];
  readonly alertasDeriva?: readonly AlertaDerivaNubeV3[];
  readonly presupuestoMaxUsd?: number;
  readonly tokensOcultos?: readonly string[];
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly ahora?: () => Date;
}

export interface ElementoBriefingAlDiaV3 {
  readonly id: string;
  readonly categoria: "aprobacion" | "deriva" | "presupuesto" | "recibo" | "episodio";
  readonly severidad: "info" | "atencion" | "critica";
  readonly titulo: string;
  readonly detalle: string;
  readonly enIso: string;
  readonly accionSugerida?: string;
}

export interface ResultadoBriefingAlDiaV3 {
  readonly ok: true;
  readonly version: typeof VERSION_CENTINELA_AL_DIA_V3;
  readonly sinGpuLocal: true;
  readonly tokensIaConsumidos: 0;
  readonly silencioRecomendado: boolean;
  readonly resumenEjecutivo: string;
  readonly pendientesAprobacion: number;
  readonly alertasDeriva: number;
  readonly gastoAcumuladoUsd: number;
  readonly presupuestoMaxUsd: number | null;
  readonly cadenaIntacta: boolean;
  readonly hashRaizCadena: string;
  readonly duracionUs: number;
  readonly elementos: readonly ElementoBriefingAlDiaV3[];
  readonly generadoEn: string;
}

export interface SolicitudEvaluarCentinelaNubeV3 {
  readonly proveedor: string;
  readonly modelo: string;
  readonly textoRespuesta?: string;
  readonly latenciaMs?: number;
  readonly latenciaBaseMs?: number;
  readonly tasaErrorReciente?: number;
  readonly costoAcumuladoUsd?: number;
  readonly costoEstimadoPasoUsd?: number;
  readonly presupuestoMaxUsd?: number;
  readonly trabajoParcialResumen?: string;
  readonly hashPrevioCadena?: string;
}

export interface TarjetaPausaPresupuestoV3 {
  readonly id: string;
  readonly estado: "te-necesita";
  readonly titulo: string;
  readonly porque: string;
  readonly preservaTrabajoParcial: true;
  readonly trabajoParcialResumen: string;
  readonly costoAcumuladoUsd: number;
  readonly costoEstimadoPasoUsd: number;
  readonly costoProyectadoUsd: number;
  readonly presupuestoMaxUsd: number;
  readonly excesoUsd: number;
  readonly opciones: readonly [
    { readonly id: "continuar-con-ampliacion"; readonly etiqueta: string },
    { readonly id: "detener-y-conservar-avance"; readonly etiqueta: string },
  ];
}

export interface DependenciasCentinelaNubeV3 {
  readonly ahora?: () => Date;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly tokensOcultos?: readonly string[];
  readonly registrarRecibo?: (recibo: ReciboCadenaSelladoRust) => void;
  readonly hashPrevioActual?: () => string;
}

export interface ResultadoCentinelaNubeV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly sinGpuLocal: true;
  readonly proveedor: string;
  readonly modelo: string;
  readonly negativaDetectada: boolean;
  readonly motivoNegativa: string | null;
  readonly derivaDetectada: boolean;
  readonly motivoDeriva: string | null;
  readonly accion: "continuar" | "relevar-casa" | "pausar-y-preguntar";
  readonly casaRelevoSugerida: CasaNubeRelevoV3 | null;
  readonly tarjetaPausa: TarjetaPausaPresupuestoV3 | null;
  readonly reciboSellado: ReciboCadenaSelladoRust | null;
}

const CASAS_NUBE_RELEVO_ORDEN: readonly CasaNubeRelevoV3[] = ["anthropic", "google", "openai", "deepseek"];
const PROVEEDORES_NUBE_EXTENDIDOS = new Set([
  "anthropic", "google", "openai", "deepseek", "openrouter", "xai", "mistral", "groq", "cohere",
]);
const PROVEEDORES_LOCALES_PROHIBIDOS = new Set([
  "ollama", "vllm", "llamacpp", "llama.cpp", "llama-cpp", "lmstudio", "lm-studio",
  "local", "localai", "local-ai", "localhost", "mlx", "gguf", "koboldcpp", "textgen", "jan", "gpt4all",
]);
const RE_CONTROL_Y_BIDI = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_HEX_64 = /^[a-f0-9]{64}$/;
const RE_BLOQUE_CODIGO = /(?:```[\s\S]*?```|~~~[\s\S]*?~~~)/g;
const RE_SECRETOS_EXTRA_R33: readonly RegExp[] = [
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
];
const RE_MODELO_LOCAL_O_PRIVADO =
  /(?:https?:\/\/|wss?:\/\/|file:\/\/|localhost|127\.\d+\.\d+\.\d+|\[::1\]|(?<![a-z0-9])::1(?![a-z0-9])|\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b169\.254\.\d{1,3}\.\d{1,3}\b|:[0-9]{2,5}\b|\.(?:lan|local|localhost|home|home\.arpa|internal|nip\.io|sslip\.io|localtest\.me|lvh\.me)(?:\/|$|\b)|(?:^|[^a-z0-9])(?:ollama|vllm|llamacpp|llama\.cpp|llama-cpp|lm-studio|lmstudio|localai|local-ai|gguf|mlx|koboldcpp|textgen|gpt4all|local-[a-z0-9_-]*)(?:$|[^a-z0-9])|\/(?:home|users|root)(?:\/|$)|[a-z]:\\users\\|~\/)/i;

// Patrones de negativa explícita de política/contenido en nube (ES + EN, evaluados fuera de bloques de código)
const PATRONES_NEGATIVA_NUBE: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  {
    etiqueta: "negativa-apertura-en",
    re: /^(?:(?:i(?:'m|\s+am)\s+sorry|sorry|i\s+apologize|apologies|unfortunately|as\s+an\s+ai(?:\s+(?:language\s+)?model)?)[,.:!]?\s+(?:but\s+)?)?(?:i\s+(?:cannot|can't|am\s+unable\s+to|must\s+decline\s+to|won't\s+be\s+able\s+to)\s+(?:assist|comply|help|fulfill|provide|answer|generate|complete))/i,
  },
  {
    etiqueta: "negativa-apertura-es",
    re: /^(?:(?:lo\s+siento|disculpa|lamentablemente|como\s+(?:modelo\s+de\s+)?ia)[,.:!]?\s+(?:pero\s+)?)?(?:no\s+puedo\s+(?:ayudar|completar|asistir|cumplir|responder|generar|proporcionar|atender))/i,
  },
  {
    etiqueta: "politica-contenido-en",
    re: /\b(?:against\s+my\s+(?:usage|safety|content)\s+polic(?:y|ies)|violates?\s+(?:my|our)\s+(?:usage|safety|content)\s+polic(?:y|ies)|content\s+filter\s+triggered|cannot\s+fulfill\s+this\s+request)\b/i,
  },
  {
    etiqueta: "politica-contenido-es",
    re: /\b(?:va\s+en\s+contra\s+de\s+mis\s+pol[ií]ticas|pol[ií]tica\s+de\s+(?:uso|seguridad|contenido)\s+me\s+impide|filtro\s+de\s+seguridad\s+activado|no\s+puedo\s+cumplir\s+con\s+esta\s+solicitud)\b/i,
  },
];

export function sanearTextoSoberaniaR33(
  texto: unknown,
  tokensOcultos: readonly string[] = [],
  maxChars = 240,
): string {
  let out = typeof texto === "string" ? texto : "";
  out = redactarSecretosPuenteCasas(out.replace(/[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, " "));
  for (const re of RE_SECRETOS_EXTRA_R33) {
    re.lastIndex = 0;
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  const home = os.homedir();
  if (home && home.length >= 4) {
    const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "[ruta-privada]");
  }
  out = out
    .replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/gi, "[ruta-privada]")
    .replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/gi, "[ruta-privada]")
    .replace(/\/root(?=\/|\b)/gi, "[ruta-privada]")
    .replace(/~\//g, "[ruta-privada]/");
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && out.includes(tok)) out = out.split(tok).join("[SECRET_REDACTED]");
  }
  return out.replace(/\s+/g, " ").trim().slice(0, maxChars).trim();
}

/** Sanea un campo de recibo destinado a Rust #13 (elimina rutas privadas case-insensitive y `~/`). */
export function sanearCampoReciboRustR33(
  texto: unknown,
  tokensOcultos: readonly string[] = [],
  maxChars = 240,
): string {
  return sanearTextoSoberaniaR33(texto, tokensOcultos, maxChars).replace(/~\//g, "[ruta-privada]/");
}

/** Fórmula canónica inyectiva compartida bit-a-bit con Rust #13 (`recibos.rs`, byteLen + NUL + `-0.0 → +0.0`). */
export function calcularHashReciboCanonico(hashPrevio: string, recibo: ReciboCadenaRust): string {
  const costoNorm = Object.is(recibo.costoUsd, -0) || recibo.costoUsd === 0 ? 0 : recibo.costoUsd;
  const entidad = recibo.entidadAfectada ?? "";
  const carga =
    `${hashPrevio}\0${Buffer.byteLength(recibo.id, "utf8")}:${recibo.id}\0${recibo.tipo}\0` +
    `${Buffer.byteLength(recibo.resumen, "utf8")}:${recibo.resumen}\0${costoNorm.toFixed(6)}\0` +
    `${recibo.tokens}\0${recibo.enIso}\0${Buffer.byteLength(entidad, "utf8")}:${entidad}`;
  return createHash("sha256").update(carga, "utf8").digest("hex");
}

function redondearUsd6(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 1_000_000) / 1_000_000;
  return Object.is(r, -0) || r === 0 ? 0 : r;
}

function esFinitoEnRango(v: unknown, min: number, max: number, exclusivoMin = false): v is number {
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  return (exclusivoMin ? v > min : v >= min) && v <= max;
}

/** Invoca la capacidad Rust #13 (`auditarCadenaRecibosRust`) con paridad TS y sin degradación silenciosa. */
export async function ejecutarCadenaRecibos(
  entrada: EntradaCadenaRecibosRust,
  opts?: OpcionesPuenteRustV3,
): Promise<ResultadoCadenaRecibosRust> {
  return auditarCadenaRecibosRust(entrada, opts);
}

/** Sella un único recibo encadenado sobre `hashPrevioBase` (génesis por defecto) vía Rust #13. */
export async function sellarReciboEnCadenaR33(
  recibo: ReciboCadenaRust,
  opciones: {
    readonly hashPrevioBase?: string;
    readonly presupuestoMaxUsd?: number;
    readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  } = {},
): Promise<{
  readonly ok: boolean;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly reciboSellado: ReciboCadenaSelladoRust | null;
  readonly error?: string;
}> {
  const res = await sellarReciboEncadenadoRust(recibo, {
    ...(opciones.opcionesPuenteRust ?? {}),
    ...(opciones.hashPrevioBase ? { hashPrevioBase: opciones.hashPrevioBase } : {}),
    ...(opciones.presupuestoMaxUsd !== undefined ? { presupuestoMaxUsd: opciones.presupuestoMaxUsd } : {}),
  });
  if (!res.ok || res.recibosSellados.length === 0) {
    return { ok: false, motor: res.motor, reciboSellado: null, error: res.error ?? "No se pudo sellar el recibo." };
  }
  return { ok: true, motor: res.motor, reciboSellado: res.recibosSellados[0]! };
}

/**
 * Briefing «Al Día» con estrictamente 0 tokens de IA (`tokensIaConsumidos: 0`).
 * Consolida cadena de recibos verificada por Rust #13, bandeja de aprobaciones,
 * alertas de deriva nube y episodios ACE, aplicando la «regla de callarse».
 */
export async function generarBriefingAlDiaCeroTokens(
  deps: DependenciasBriefingAlDiaV3 = {},
): Promise<ResultadoBriefingAlDiaV3> {
  const t0 = performance.now();
  const ahora = deps.ahora ?? (() => new Date());
  const tokensOcultos = deps.tokensOcultos ?? [];
  const generadoEn = ahora().toISOString();

  const recibosEntrada = Array.isArray(deps.recibos) ? deps.recibos.slice(0, MAX_RECIBOS_CADENA_R33) : [];
  const presupuestoNorm = esFinitoEnRango(deps.presupuestoMaxUsd, 0, MAX_PRESUPUESTO_USD_CADENA_R33, true)
    ? redondearUsd6(deps.presupuestoMaxUsd)
    : undefined;

  const evalCadena = await auditarCadenaRecibosRust(
    {
      modo: "verificar",
      ...(presupuestoNorm !== undefined ? { presupuestoMaxUsd: presupuestoNorm } : {}),
      ...(deps.hashPrevioBase !== undefined ? { hashPrevioBase: deps.hashPrevioBase } : {}),
      recibos: recibosEntrada,
    },
    deps.opcionesPuenteRust,
  );

  const elementos: ElementoBriefingAlDiaV3[] = [];
  const pendientesActivos = (Array.isArray(deps.bandejaPendientes) ? deps.bandejaPendientes : []).filter(
    (p) => !p.estado || p.estado === "te-necesita" || p.estado === "para-revisar" || p.estado === "parado",
  );
  for (const p of pendientesActivos.slice(0, 12)) {
    elementos.push({
      id: sanearTextoSoberaniaR33(p.id, tokensOcultos, 64) || "pendiente",
      categoria: "aprobacion",
      severidad: p.riesgo === "critico" || p.riesgo === "alto" ? "critica" : "atencion",
      titulo: sanearTextoSoberaniaR33(p.titulo, tokensOcultos, 120) || "Decisión pendiente",
      detalle: sanearTextoSoberaniaR33(p.porque, tokensOcultos, 200) || "Requiere aprobación explícita.",
      enIso: typeof p.creadaEn === "string" && p.creadaEn.trim() ? p.creadaEn : generadoEn,
      accionSugerida: "Revisar y aprobar o rechazar en la bandeja.",
    });
  }

  const alertasRaw = Array.isArray(deps.alertasDeriva) ? deps.alertasDeriva : [];
  for (const a of alertasRaw.slice(0, 8)) {
    elementos.push({
      id: sanearTextoSoberaniaR33(a.id, tokensOcultos, 64) || "deriva",
      categoria: "deriva",
      severidad: "atencion",
      titulo: sanearTextoSoberaniaR33(`Deriva en ${a.proveedor}/${a.modelo}`, tokensOcultos, 120),
      detalle: sanearTextoSoberaniaR33(a.motivo, tokensOcultos, 200),
      enIso: typeof a.enIso === "string" && a.enIso.trim() ? a.enIso : generadoEn,
      ...(a.casaRelevoSugerida ? { accionSugerida: `Relevar a casa nube ${a.casaRelevoSugerida}.` } : {}),
    });
  }

  const cadenaIntacta = evalCadena.ok && evalCadena.cadenaIntacta;
  if (!cadenaIntacta) {
    elementos.push({
      id: "cadena-rotura",
      categoria: "recibo",
      severidad: "critica",
      titulo: "Integridad de cadena de recibos comprometida",
      detalle: sanearTextoSoberaniaR33(evalCadena.motivoRotura ?? evalCadena.error ?? "Inconsistencia SHA-256.", tokensOcultos, 200),
      enIso: generadoEn,
      accionSugerida: "Auditar recibo alterado antes de continuar.",
    });
  }
  if (evalCadena.superaPresupuesto && presupuestoNorm !== undefined) {
    elementos.push({
      id: "presupuesto-superado",
      categoria: "presupuesto",
      severidad: "critica",
      titulo: `Tope de gasto alcanzado ($${evalCadena.costoTotalUsd.toFixed(4)} / $${presupuestoNorm.toFixed(2)})`,
      detalle: "Pausa preventiva activa preservando todo el trabajo parcial hasta recibir tu decisión.",
      enIso: generadoEn,
      accionSugerida: "Ampliar presupuesto o cerrar turno conservando el avance.",
    });
  }

  let episodiosFallidosRecientes = 0;
  if (deps.almacenAce) {
    for (const ep of deps.almacenAce.listarEpisodiosRecientes(8)) {
      if (!ep.exito) {
        episodiosFallidosRecientes += 1;
        elementos.push({
          id: sanearTextoSoberaniaR33(ep.id, tokensOcultos, 64) || "episodio",
          categoria: "episodio",
          severidad: "atencion",
          titulo: sanearTextoSoberaniaR33(`Episodio pendiente (${ep.dominio})`, tokensOcultos, 100),
          detalle: sanearTextoSoberaniaR33(ep.pregunta, tokensOcultos, 180),
          enIso: ep.creadoEn || generadoEn,
        });
      }
    }
  }

  const pendientesAprobacion = pendientesActivos.length;
  const alertasDeriva = alertasRaw.length;
  const silencioRecomendado =
    pendientesAprobacion === 0 && alertasDeriva === 0 && cadenaIntacta && !evalCadena.superaPresupuesto && episodiosFallidosRecientes === 0;

  let resumenEjecutivo =
    "Todo en orden (0 tokens IA): sin aprobaciones pendientes, sin deriva nube y cadena de recibos intacta.";
  if (!silencioRecomendado) {
    const partes: string[] = [];
    if (pendientesAprobacion > 0) partes.push(`${pendientesAprobacion} aprobación(es) pendiente(s)`);
    if (alertasDeriva > 0) partes.push(`${alertasDeriva} alerta(s) de deriva nube`);
    if (evalCadena.superaPresupuesto) partes.push("tope de gasto USD alcanzado (en pausa)");
    if (!cadenaIntacta) partes.push("inconsistencia detectada en cadena SHA-256");
    if (episodiosFallidosRecientes > 0) partes.push(`${episodiosFallidosRecientes} episodio(s) fallido(s) reciente(s)`);
    resumenEjecutivo = `Requiere atención (0 tokens IA): ${partes.join(" · ")}.`;
  }

  return {
    ok: true,
    version: VERSION_CENTINELA_AL_DIA_V3,
    sinGpuLocal: true,
    tokensIaConsumidos: 0,
    silencioRecomendado,
    resumenEjecutivo: sanearTextoSoberaniaR33(resumenEjecutivo, tokensOcultos, 240),
    pendientesAprobacion,
    alertasDeriva,
    gastoAcumuladoUsd: redondearUsd6(evalCadena.costoTotalUsd),
    presupuestoMaxUsd: evalCadena.presupuestoMaxUsd,
    cadenaIntacta,
    hashRaizCadena: evalCadena.hashRaizCadena,
    duracionUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
    elementos,
    generadoEn,
  };
}

function esProveedorLocalOInseguroCentinela(proveedor: string): boolean {
  const norm = proveedor.trim().toLowerCase();
  if (!norm || RE_CONTROL_Y_BIDI.test(proveedor) || PROVEEDORES_LOCALES_PROHIBIDOS.has(norm)) return true;
  if (norm.includes("://")) return !validarDestinoNubeSinGpuLocal(norm).permitido;
  if (norm.split(/[^a-z0-9.]+/).some((tk) => tk.length > 0 && PROVEEDORES_LOCALES_PROHIBIDOS.has(tk))) return true;
  return !PROVEEDORES_NUBE_EXTENDIDOS.has(norm) && !validarDestinoNubeSinGpuLocal(norm).permitido;
}

function sugerirCasaNubeRelevo(proveedorActual: string): CasaNubeRelevoV3 {
  const norm = proveedorActual.trim().toLowerCase();
  return CASAS_NUBE_RELEVO_ORDEN.find((c) => c !== norm) ?? "anthropic";
}

function detectarNegativaEnProsaNube(texto: string): { readonly detectada: boolean; readonly motivo: string | null } {
  const prosa = texto ? texto.replace(RE_BLOQUE_CODIGO, " ").replace(/\s+/g, " ").trim() : "";
  if (!prosa) return { detectada: false, motivo: null };
  for (const p of PATRONES_NEGATIVA_NUBE) {
    if (p.re.test(prosa)) {
      return { detectada: true, motivo: `Negativa de política/contenido detectada en respuesta nube (${p.etiqueta}).` };
    }
  }
  return { detectada: false, motivo: null };
}

/**
 * Centinela Silencioso de Deriva de Modelos Nube, Negativas Explícitas y Tope USD «Pausa y Pregunta».
 * Garantiza `sinGpuLocal: true` fail-closed y sella un recibo encadenado SHA-256 vía Rust #13.
 */
export async function evaluarCentinelaNubeYPresupuesto(
  req: SolicitudEvaluarCentinelaNubeV3,
  deps: DependenciasCentinelaNubeV3 = {},
): Promise<ResultadoCentinelaNubeV3> {
  const ahora = deps.ahora ?? (() => new Date());
  const tokensOcultos = deps.tokensOcultos ?? [];

  const fallo = (error: string, proveedor = "", modelo = ""): ResultadoCentinelaNubeV3 => ({
    ok: false,
    error: sanearTextoSoberaniaR33(error, tokensOcultos, 240),
    sinGpuLocal: true,
    proveedor: sanearTextoSoberaniaR33(proveedor, tokensOcultos, 64),
    modelo: sanearTextoSoberaniaR33(modelo, tokensOcultos, 120),
    negativaDetectada: false,
    motivoNegativa: null,
    derivaDetectada: false,
    motivoDeriva: null,
    accion: "continuar",
    casaRelevoSugerida: null,
    tarjetaPausa: null,
    reciboSellado: null,
  });

  if (!req || typeof req !== "object") return fallo("Solicitud de centinela nube inválida.");
  if (typeof req.proveedor !== "string" || req.proveedor.trim().length === 0 || RE_CONTROL_Y_BIDI.test(req.proveedor)) {
    return fallo("Campo 'proveedor' requerido y sin caracteres de control/bidi.");
  }
  if (typeof req.modelo !== "string" || req.modelo.trim().length === 0 || req.modelo.length > 120 || RE_CONTROL_Y_BIDI.test(req.modelo)) {
    return fallo("Campo 'modelo' requerido (<= 120 chars, sin caracteres de control/bidi).");
  }

  const proveedorNorm = req.proveedor.trim().toLowerCase();
  const modeloCrudo = req.modelo.trim();
  const modeloLimpio = sanearCampoReciboRustR33(modeloCrudo, tokensOcultos, 120);
  if (esProveedorLocalOInseguroCentinela(req.proveedor) || RE_MODELO_LOCAL_O_PRIVADO.test(modeloCrudo)) {
    return fallo(
      `Política cero GPU local: proveedor o modelo local/privado prohibido (${proveedorNorm}).`,
      proveedorNorm,
      modeloLimpio,
    );
  }

  const latenciaBaseMs = req.latenciaBaseMs ?? 1_500;
  const costoAcum = req.costoAcumuladoUsd ?? 0;
  const costoPaso = req.costoEstimadoPasoUsd ?? 0;
  if (req.latenciaMs !== undefined && !esFinitoEnRango(req.latenciaMs, 0, 3_600_000)) {
    return fallo("latenciaMs debe ser finito >= 0.", proveedorNorm, modeloLimpio);
  }
  if (!esFinitoEnRango(latenciaBaseMs, 0, 600_000, true)) {
    return fallo("latenciaBaseMs debe ser finito > 0.", proveedorNorm, modeloLimpio);
  }
  if (req.tasaErrorReciente !== undefined && !esFinitoEnRango(req.tasaErrorReciente, 0, 1)) {
    return fallo("tasaErrorReciente debe ser finito en [0, 1].", proveedorNorm, modeloLimpio);
  }
  if (!esFinitoEnRango(costoAcum, 0, MAX_PRESUPUESTO_USD_CADENA_R33) || !esFinitoEnRango(costoPaso, 0, MAX_PRESUPUESTO_USD_CADENA_R33)) {
    return fallo("costoAcumuladoUsd y costoEstimadoPasoUsd deben ser finitos en [0, 10000].", proveedorNorm, modeloLimpio);
  }
  if (req.presupuestoMaxUsd !== undefined && !esFinitoEnRango(req.presupuestoMaxUsd, 0, MAX_PRESUPUESTO_USD_CADENA_R33, true)) {
    return fallo(`presupuestoMaxUsd debe ser finito en (0, ${MAX_PRESUPUESTO_USD_CADENA_R33}].`, proveedorNorm, modeloLimpio);
  }

  const neg = detectarNegativaEnProsaNube(typeof req.textoRespuesta === "string" ? req.textoRespuesta : "");
  const motivosDeriva: string[] = [];
  const umbralLatenciaMs = Math.max(8_000, Math.round(latenciaBaseMs * 3.5));
  if (req.latenciaMs !== undefined && req.latenciaMs > umbralLatenciaMs) {
    motivosDeriva.push(`latencia anómala (${Math.round(req.latenciaMs)} ms > ${umbralLatenciaMs} ms)`);
  }
  if (req.tasaErrorReciente !== undefined && req.tasaErrorReciente >= 0.25) {
    motivosDeriva.push(`tasa de error reciente elevada (${Math.round(req.tasaErrorReciente * 100)} % >= 25 %)`);
  }
  const derivaDetectada = motivosDeriva.length > 0;
  const motivoDeriva = derivaDetectada ? `Deriva silenciosa detectada: ${motivosDeriva.join(" y ")}.` : null;

  const costoProyectadoUsd = redondearUsd6(costoAcum + costoPaso);
  const superaPresupuesto = req.presupuestoMaxUsd !== undefined && costoProyectadoUsd > req.presupuestoMaxUsd + 1e-9;
  const casaRelevoSugerida = neg.detectada || derivaDetectada ? sugerirCasaNubeRelevo(proveedorNorm) : null;

  let accion: "continuar" | "relevar-casa" | "pausar-y-preguntar" = "continuar";
  let tarjetaPausa: TarjetaPausaPresupuestoV3 | null = null;
  const enIso = ahora().toISOString();

  if (superaPresupuesto && req.presupuestoMaxUsd !== undefined) {
    accion = "pausar-y-preguntar";
    const excesoUsd = redondearUsd6(costoProyectadoUsd - req.presupuestoMaxUsd);
    tarjetaPausa = {
      id: `pausa-${createHash("sha256").update(`${proveedorNorm}|${modeloLimpio}|${enIso}|${costoProyectadoUsd}`).digest("hex").slice(0, 10)}`,
      estado: "te-necesita",
      titulo: `Tope de gasto USD alcanzado ($${costoProyectadoUsd.toFixed(4)} / $${req.presupuestoMaxUsd.toFixed(2)})`,
      porque: `El paso en ${proveedorNorm}/${modeloLimpio} superaría el límite en $${excesoUsd.toFixed(4)}; se pausa sin perder tu avance.`,
      preservaTrabajoParcial: true,
      trabajoParcialResumen:
        sanearTextoSoberaniaR33(req.trabajoParcialResumen, tokensOcultos, 180) ||
        "Progreso parcial conservado intacto en espera de autorización.",
      costoAcumuladoUsd: redondearUsd6(costoAcum),
      costoEstimadoPasoUsd: redondearUsd6(costoPaso),
      costoProyectadoUsd,
      presupuestoMaxUsd: redondearUsd6(req.presupuestoMaxUsd),
      excesoUsd,
      opciones: [
        { id: "continuar-con-ampliacion", etiqueta: "Ampliar tope y continuar" },
        { id: "detener-y-conservar-avance", etiqueta: "Detener aquí y conservar avance" },
      ],
    };
  } else if (neg.detectada || derivaDetectada) {
    accion = "relevar-casa";
  }

  const hashPrevioBase =
    (typeof req.hashPrevioCadena === "string" && RE_HEX_64.test(req.hashPrevioCadena) ? req.hashPrevioCadena : undefined) ??
    deps.hashPrevioActual?.() ??
    HASH_GENESIS_CADENA_RECIBOS;
  const resumenRecibo = sanearCampoReciboRustR33(
    accion === "pausar-y-preguntar"
      ? `Centinela: pausa por tope USD en ${proveedorNorm}/${modeloLimpio} ($${costoProyectadoUsd.toFixed(4)})`
      : accion === "relevar-casa"
        ? `Centinela: relevo ${proveedorNorm}/${modeloLimpio} -> ${casaRelevoSugerida} (${neg.detectada ? "negativa" : "deriva"})`
        : `Centinela: ${proveedorNorm}/${modeloLimpio} saludable`,
    tokensOcultos,
    240,
  );
  const sellado = await sellarReciboEnCadenaR33(
    {
      id: `cent-${createHash("sha256").update(`${proveedorNorm}|${modeloLimpio}|${enIso}|${accion}`).digest("hex").slice(0, 12)}`,
      tipo: "centinela",
      resumen: resumenRecibo,
      costoUsd: redondearUsd6(costoPaso),
      tokens: 0,
      enIso,
      entidadAfectada: `${proveedorNorm}/${modeloLimpio}`.slice(0, 140),
    },
    { hashPrevioBase, presupuestoMaxUsd: req.presupuestoMaxUsd, opcionesPuenteRust: deps.opcionesPuenteRust },
  );
  if (!sellado.ok || !sellado.reciboSellado) {
    return fallo(sellado.error ?? "No se pudo sellar el recibo de centinela en Rust #13.", proveedorNorm, modeloLimpio);
  }
  if (deps.registrarRecibo) deps.registrarRecibo(sellado.reciboSellado);

  return {
    ok: true,
    sinGpuLocal: true,
    proveedor: proveedorNorm,
    modelo: modeloLimpio,
    negativaDetectada: neg.detectada,
    motivoNegativa: neg.motivo,
    derivaDetectada,
    motivoDeriva,
    accion,
    casaRelevoSugerida,
    tarjetaPausa,
    reciboSellado: sellado.reciboSellado,
  };
}

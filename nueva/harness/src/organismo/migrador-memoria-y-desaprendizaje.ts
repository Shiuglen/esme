// Ronda 33 (v3.33.0) — Migración Día-1 de Historiales Externos (ChatGPT, Claude, JSONL Agente, Markdown)
// + Desaprendizaje Criptográfico Verificable con Certificados Encadenados SHA-256 (Rust #13).
// Garantías: límite fail-closed <= 2 MiB, anti-prototype-pollution, `neutralizarPromptInjection`,
// redacción de secretos/rutas privadas y purga física SQLite WAL sin retener contenido borrado.

import { createHash } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync as NodeSqliteDatabaseSync } from "node:sqlite";
import { neutralizarPromptInjection } from "../rutinas/absorcion-fuentes.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import type { AlmacenCognitivoAceV3 } from "./almacen-ace-persistente.js";
import {
  ejecutarCadenaRecibos,
  HASH_GENESIS_CADENA_RECIBOS,
  sanearCampoReciboRustR33,
  sanearTextoSoberaniaR33,
  sellarReciboEnCadenaR33,
  type ReciboCadenaSelladoRust,
} from "./centinela-y-al-dia.js";
import type { OpcionesPuenteRustV3 } from "./puente-nucleo-rust.js";

export const VERSION_MIGRADOR_MEMORIA_V3 = "3.33.0" as const;
export const MAX_BYTES_MIGRACION_MEMORIA = 2 * 1024 * 1024; // 2 MiB
export const MAX_HECHOS_POR_MIGRACION = 64;
export const MAX_LINEAS_JSONL_MIGRACION = 4_000;

export type FormatoHistorialExternoV3 = "chatgpt-json" | "claude-json" | "jsonl-agente" | "markdown-notas";

export interface ProcedenciaMigracionV3 {
  readonly formato: FormatoHistorialExternoV3;
  readonly conversacionTitulo: string;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
}

export interface HechoExtraidoMigracionV3 {
  readonly id?: string;
  readonly entidad: string;
  readonly atributo: string;
  readonly valor: string;
  readonly confianza: number;
  readonly origen: string;
  readonly procedencia: ProcedenciaMigracionV3;
  readonly inyeccionNeutralizada: boolean;
  readonly guardado: boolean;
  readonly accionAlmacen: "insertado" | "actualizado-sin-cambio" | "contradiccion-resuelta" | "rechazado" | "previsualizacion";
}

export interface SolicitudImportarHistorialV3 {
  readonly formato: FormatoHistorialExternoV3;
  readonly contenido: string;
  readonly soloPrevisualizar?: boolean;
  readonly maxHechos?: number;
  readonly hashPrevioCadena?: string;
}

export interface AlmacenAceConBorradoOpcional extends AlmacenCognitivoAceV3 {
  readonly eliminarHechoSemantico?: (id: string) => boolean;
}

export interface DependenciasMigradorMemoriaV3 {
  readonly almacenAce?: AlmacenAceConBorradoOpcional;
  readonly rutaArchivoSqlite?: string;
  readonly eliminarHechoExterno?: (id: string) => boolean;
  readonly ahora?: () => Date;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly tokensOcultos?: readonly string[];
  readonly registrarRecibo?: (recibo: ReciboCadenaSelladoRust) => void;
  readonly hashPrevioActual?: () => string;
}

export interface ResultadoImportarHistorialV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly sinGpuLocal: true;
  readonly formato: FormatoHistorialExternoV3;
  readonly soloPrevisualizar: boolean;
  readonly extraidos: number;
  readonly guardados: number;
  readonly neutralizadosInyeccion: number;
  readonly secretosRedactados: number;
  readonly hechos: readonly HechoExtraidoMigracionV3[];
  readonly reciboSellado: ReciboCadenaSelladoRust | null;
}

export interface SolicitudDesaprenderRecuerdoV3 {
  readonly objetivoId: string;
  readonly motivo?: string;
  readonly hashPrevioCadena?: string;
}

export interface CertificadoDesaprendizajeV3 {
  readonly id: string;
  readonly entidadAfectada: string;
  readonly hashPrevio: string;
  readonly hashActual: string;
  readonly enIso: string;
  readonly verificadoPorRust: boolean;
  readonly cadenaIntacta: boolean;
  readonly tipoObjetivo: "hecho-semantico" | "regla-ace" | "no-encontrado";
  readonly motivo: string;
}

export interface ResultadoDesaprenderRecuerdoV3 {
  readonly ok: boolean;
  readonly error?: string;
  readonly sinGpuLocal: true;
  readonly objetivoId: string;
  readonly eliminadoDeMemoria: boolean;
  readonly certificado: CertificadoDesaprendizajeV3 | null;
  readonly reciboSellado: ReciboCadenaSelladoRust | null;
}

interface FragmentoBrutoMigracion {
  readonly titulo: string;
  readonly rol: "usuario" | "asistente" | "nota" | "metadato";
  readonly texto: string;
  readonly claveExplicita?: string;
}

const FORMATOS_VALIDOS = new Set<FormatoHistorialExternoV3>(["chatgpt-json", "claude-json", "jsonl-agente", "markdown-notas"]);
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL_Y_BIDI = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_OBJETIVO_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const RE_HEX_64 = /^[a-f0-9]{64}$/;

const RE_PATRONES_SECRETO_CONTEO: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
  /\bsk-(?:ant|proj|live|test|or-v1|svcacct)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9_-]{14,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
  /\b[a-z][a-z0-9+.-]{1,12}:\/\/[^/\s:@]+:[^/\s@]+@/gi,
];

const RE_PREFERENCIA_ORACION: readonly { readonly atributo: string; readonly re: RegExp }[] = [
  { atributo: "preferencia", re: /^(?:yo\s+)?(?:prefiero|me\s+gusta|me\s+conviene|i\s+prefer|i\s+like)\s+(.{6,200})$/i },
  { atributo: "herramienta", re: /^(?:yo\s+)?(?:uso\s+siempre|uso|trabajamos\s+con|usamos|i\s+use|we\s+use|always\s+use)\s+(.{4,200})$/i },
  { atributo: "stack", re: /^(?:mi\s+stack\s+es|nuestro\s+stack\s+es|my\s+stack\s+is|our\s+stack\s+is)\s+(.{4,200})$/i },
  { atributo: "regla-usuario", re: /^(?:recuerda\s+que|siempre\s+usar|nunca\s+usar|remember\s+that|never\s+use)\s+(.{6,200})$/i },
  { atributo: "proyecto", re: /^(?:mi\s+proyecto|nuestro\s+proyecto|my\s+project|our\s+project)\s+(?:es|usa|corre\s+en|is|uses)\s+(.{4,200})$/i },
];

function contieneClavePrototipo(valor: unknown, vistos = new Set<unknown>(), prof = 0): boolean {
  if (prof > 32 || valor === null || typeof valor !== "object" || vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) return valor.some((x) => contieneClavePrototipo(x, vistos, prof + 1));
    const obj = valor as Record<string, unknown>;
    return Object.getOwnPropertyNames(obj).some((k) => CLAVES_PROTOTIPO.has(k) || contieneClavePrototipo(obj[k], vistos, prof + 1));
  } finally {
    vistos.delete(valor);
  }
}

function redactarYContarSecretos(
  texto: string,
  tokensOcultos: readonly string[],
): { readonly textoLimpio: string; readonly secretosRedactados: number } {
  let conteo = 0;
  let actual = texto;
  for (const re of RE_PATRONES_SECRETO_CONTEO) {
    re.lastIndex = 0;
    actual = actual.replace(re, () => {
      conteo += 1;
      return "[SECRETO_REDACTADO]";
    });
  }
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && actual.includes(tok)) {
      const partes = actual.split(tok);
      conteo += partes.length - 1;
      actual = partes.join("[SECRET_REDACTED]");
    }
  }
  const trasPuente = redactarSecretosPuenteCasas(actual);
  if (trasPuente !== actual && conteo === 0) conteo += 1;
  return { textoLimpio: sanearTextoSoberaniaR33(trasPuente, tokensOcultos, 1600), secretosRedactados: conteo };
}

function extraerTextoBloques(contenido: unknown): string {
  if (typeof contenido === "string") return contenido;
  if (!Array.isArray(contenido)) return "";
  return contenido
    .slice(0, 64)
    .map((b) => (typeof b === "string" ? b : b && typeof b === "object" ? String((b as Record<string, unknown>).text ?? (b as Record<string, unknown>).content ?? "") : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function extraerConversaciones(raw: unknown): Record<string, unknown>[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).conversations)
      ? ((raw as Record<string, unknown>).conversations as unknown[])
      : [raw];
  return arr.slice(0, 200).filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)));
}

function parsearChatGptJson(raw: unknown): FragmentoBrutoMigracion[] {
  const salida: FragmentoBrutoMigracion[] = [];
  for (const conv of extraerConversaciones(raw)) {
    const titulo = typeof conv.title === "string" && conv.title.trim() ? conv.title.trim() : "chatgpt";
    if (conv.mapping && typeof conv.mapping === "object" && !Array.isArray(conv.mapping)) {
      const nodos = Object.values(conv.mapping as Record<string, unknown>)
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object" && !Array.isArray(n)))
        .map((n) => {
          const msg = n.message && typeof n.message === "object" ? (n.message as Record<string, unknown>) : null;
          return { msg, ts: typeof msg?.create_time === "number" && Number.isFinite(msg.create_time) ? msg.create_time : 0 };
        })
        .sort((a, b) => a.ts - b.ts);
      for (const { msg } of nodos) {
        if (!msg) continue;
        const role = String((msg.author as Record<string, unknown> | undefined)?.role ?? "").toLowerCase();
        if (role !== "user" && role !== "assistant") continue;
        const content = msg.content && typeof msg.content === "object" ? (msg.content as Record<string, unknown>) : null;
        const texto = content ? extraerTextoBloques(content.parts ?? content.text) : "";
        if (texto.trim()) salida.push({ titulo, rol: role === "user" ? "usuario" : "asistente", texto });
      }
    } else if (Array.isArray(conv.messages)) {
      for (const m of conv.messages.slice(0, 200)) {
        if (!m || typeof m !== "object" || Array.isArray(m)) continue;
        const msg = m as Record<string, unknown>;
        const role = String(msg.role ?? "").toLowerCase();
        if (role !== "user" && role !== "assistant") continue;
        const texto = extraerTextoBloques(msg.content ?? msg.text);
        if (texto.trim()) salida.push({ titulo, rol: role === "user" ? "usuario" : "asistente", texto });
      }
    }
  }
  return salida;
}

function parsearClaudeJson(raw: unknown): FragmentoBrutoMigracion[] {
  const salida: FragmentoBrutoMigracion[] = [];
  for (const conv of extraerConversaciones(raw)) {
    const titulo = (typeof conv.name === "string" && conv.name.trim()) || (typeof conv.title === "string" && conv.title.trim()) || "claude";
    if (typeof conv.summary === "string" && conv.summary.trim().length >= 8) {
      salida.push({ titulo, rol: "nota", texto: conv.summary.trim(), claveExplicita: "resumen" });
    }
    const mensajes = Array.isArray(conv.chat_messages) ? conv.chat_messages : Array.isArray(conv.messages) ? conv.messages : [];
    for (const m of mensajes.slice(0, 200)) {
      if (!m || typeof m !== "object" || Array.isArray(m)) continue;
      const msg = m as Record<string, unknown>;
      const sender = String(msg.sender ?? msg.role ?? "").toLowerCase();
      if (sender !== "human" && sender !== "user" && sender !== "assistant") continue;
      const texto = typeof msg.text === "string" && msg.text.trim() ? msg.text.trim() : extraerTextoBloques(msg.content);
      if (texto.trim()) salida.push({ titulo, rol: sender === "assistant" ? "asistente" : "usuario", texto });
    }
  }
  return salida;
}

function parsearJsonlAgente(
  contenido: string,
): { readonly ok: true; readonly fragmentos: FragmentoBrutoMigracion[] } | { readonly ok: false; readonly error: string } {
  const lineas = contenido.split(/\r?\n/).slice(0, MAX_LINEAS_JSONL_MIGRACION);
  const salida: FragmentoBrutoMigracion[] = [];
  let validas = 0;

  for (let i = 0; i < lineas.length; i += 1) {
    const linea = lineas[i]!.trim();
    if (!linea) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(linea);
    } catch {
      return { ok: false, error: `Línea ${i + 1} de jsonl-agente no es JSON válido.` };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || contieneClavePrototipo(parsed)) {
      return { ok: false, error: `Línea ${i + 1} de jsonl-agente rechazada por estructura insegura.` };
    }
    validas += 1;
    const rec = parsed as Record<string, unknown>;
    const titulo =
      (typeof rec.sessionId === "string" && rec.sessionId.trim() ? `sesion-${rec.sessionId.trim().slice(0, 24)}` : "") ||
      (typeof rec.project === "string" && rec.project.trim() ? rec.project.trim() : "sesion-agente");
    if (typeof rec.summary === "string" && rec.summary.trim().length >= 8) {
      salida.push({ titulo, rol: "nota", texto: rec.summary.trim(), claveExplicita: "resumen" });
    }
    const msg = rec.message && typeof rec.message === "object" && !Array.isArray(rec.message) ? (rec.message as Record<string, unknown>) : rec;
    const role = String(msg.role ?? rec.type ?? "").toLowerCase();
    const texto = extraerTextoBloques(msg.content ?? msg.text ?? msg.prompt ?? msg.note);
    if (texto.trim()) {
      salida.push({ titulo, rol: role === "user" || role === "human" ? "usuario" : role === "assistant" ? "asistente" : "nota", texto });
    }
  }
  return validas > 0 ? { ok: true, fragmentos: salida } : { ok: false, error: "jsonl-agente no contiene registros JSON válidos." };
}

function parsearMarkdownNotas(contenido: string): FragmentoBrutoMigracion[] {
  const salida: FragmentoBrutoMigracion[] = [];
  const lineas = contenido.split(/\r?\n/).slice(0, MAX_LINEAS_JSONL_MIGRACION);
  let idx = 0;
  let tituloActual = "notas-usuario";

  if (lineas[0]?.trim() === "---") {
    idx = 1;
    while (idx < lineas.length && lineas[idx]?.trim() !== "---") {
      const m = /^([A-Za-z0-9_-]{2,40})\s*:\s*(.{1,200})$/.exec(lineas[idx]!.trim());
      if (m) {
        const k = m[1]!.toLowerCase();
        const v = m[2]!.replace(/^["']|["']$/g, "").trim();
        if (!CLAVES_PROTOTIPO.has(k) && v.length > 0) {
          if (k === "title" || k === "titulo" || k === "proyecto") tituloActual = v.slice(0, 64);
          salida.push({ titulo: tituloActual, rol: "metadato", texto: v, claveExplicita: k });
        }
      }
      idx += 1;
    }
    idx += 1;
  }

  for (; idx < lineas.length; idx += 1) {
    const raw = lineas[idx]!.trim();
    if (!raw || raw === "---") continue;
    const mHead = /^#{1,4}\s+(.{2,96})$/.exec(raw);
    if (mHead) {
      tituloActual = mHead[1]!.trim();
      continue;
    }
    const sinVineta = raw.replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "").trim();
    if (sinVineta.length >= 4) salida.push({ titulo: tituloActual, rol: "nota", texto: sinVineta });
  }
  return salida;
}

function extraerCandidatosLimpios(
  texto: string,
  tituloLimpio: string,
  rol: FragmentoBrutoMigracion["rol"],
  claveExplicita?: string,
): { readonly entidad: string; readonly atributo: string; readonly valor: string; readonly confianza: number }[] {
  const out: { entidad: string; atributo: string; valor: string; confianza: number }[] = [];
  const entidadBase = (tituloLimpio || "contexto-usuario").slice(0, 80);
  if (claveExplicita && texto.length >= 2) {
    return [{ entidad: entidadBase, atributo: claveExplicita.slice(0, 64), valor: texto.slice(0, 220), confianza: rol === "metadato" ? 0.9 : 0.82 }];
  }

  for (const seg of texto.split(/(?:\r?\n|[.;!?](?:\s+|$))/).map((s) => s.trim()).filter((s) => s.length >= 6).slice(0, 24)) {
    const mPar = /^([A-Za-zÁÉÍÓÚáéíóúÑñ0-9][A-Za-zÁÉÍÓÚáéíóúÑñ0-9 _-]{1,42})\s*:\s*(?!\/\/)(.{2,200})$/.exec(seg);
    if (mPar) {
      const atr = mPar[1]!.trim().toLowerCase().replace(/\s+/g, "_");
      const val = mPar[2]!.trim();
      if (!CLAVES_PROTOTIPO.has(atr) && val.length >= 2) {
        out.push({ entidad: entidadBase, atributo: atr.slice(0, 64), valor: val.slice(0, 220), confianza: 0.88 });
        continue;
      }
    }
    const reglaHit = RE_PREFERENCIA_ORACION.find((r) => r.re.test(seg));
    if (reglaHit) {
      const m = reglaHit.re.exec(seg);
      if (m?.[1]) {
        out.push({ entidad: entidadBase, atributo: reglaHit.atributo, valor: m[1].trim().slice(0, 220), confianza: 0.86 });
        continue;
      }
    }
    if ((rol === "usuario" || rol === "nota") && seg.length >= 16) {
      out.push({ entidad: entidadBase, atributo: rol === "nota" ? "nota" : "contexto", valor: seg.slice(0, 220), confianza: 0.76 });
    }
  }
  return out;
}

/**
 * Importa historiales externos (ChatGPT, Claude, JSONL de agentes, Markdown) a la Memoria Cognitiva ACE
 * con defensa fail-closed (`<= 2 MiB`, anti-prototype-pollution, `neutralizarPromptInjection`,
 * redacción de secretos/rutas `/home/`), previsualización y recibo encadenado SHA-256 vía Rust #13.
 */
export async function importarHistorialExterno(
  req: SolicitudImportarHistorialV3,
  deps: DependenciasMigradorMemoriaV3 = {},
): Promise<ResultadoImportarHistorialV3> {
  const ahora = deps.ahora ?? (() => new Date());
  const tokensOcultos = deps.tokensOcultos ?? [];
  const formato = FORMATOS_VALIDOS.has(req?.formato) ? req.formato : "markdown-notas";
  const soloPrevisualizar = req?.soloPrevisualizar === true;

  const fallo = (error: string): ResultadoImportarHistorialV3 => ({
    ok: false,
    error: sanearTextoSoberaniaR33(error, tokensOcultos, 240),
    sinGpuLocal: true,
    formato,
    soloPrevisualizar,
    extraidos: 0,
    guardados: 0,
    neutralizadosInyeccion: 0,
    secretosRedactados: 0,
    hechos: [],
    reciboSellado: null,
  });

  if (!req || typeof req !== "object") return fallo("Solicitud de migración inválida.");
  if (!FORMATOS_VALIDOS.has(req.formato)) return fallo("formato inválido (permitidos: chatgpt-json, claude-json, jsonl-agente, markdown-notas).");
  if (req.soloPrevisualizar !== undefined && typeof req.soloPrevisualizar !== "boolean") return fallo("soloPrevisualizar debe ser booleano.");
  if (typeof req.contenido !== "string" || req.contenido.trim().length === 0) return fallo("contenido requerido y no vacío.");
  if (Buffer.byteLength(req.contenido, "utf8") > MAX_BYTES_MIGRACION_MEMORIA) {
    return fallo(`contenido excede el límite seguro de ${MAX_BYTES_MIGRACION_MEMORIA} bytes (2 MiB).`);
  }

  let fragmentos: FragmentoBrutoMigracion[];
  if (req.formato === "chatgpt-json" || req.formato === "claude-json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(req.contenido);
    } catch {
      return fallo(`El contenido de ${req.formato} no es JSON válido.`);
    }
    if (!parsed || typeof parsed !== "object" || contieneClavePrototipo(parsed)) {
      return fallo(`JSON de ${req.formato} rechazado por claves de prototipo o estructura inválida.`);
    }
    fragmentos = req.formato === "chatgpt-json" ? parsearChatGptJson(parsed) : parsearClaudeJson(parsed);
  } else if (req.formato === "jsonl-agente") {
    const resJsonl = parsearJsonlAgente(req.contenido);
    if (!resJsonl.ok) return fallo(resJsonl.error);
    fragmentos = resJsonl.fragmentos;
  } else {
    fragmentos = parsearMarkdownNotas(req.contenido);
  }

  const limiteHechos = Math.max(
    1,
    Math.min(MAX_HECHOS_POR_MIGRACION, typeof req.maxHechos === "number" && Number.isFinite(req.maxHechos) ? Math.floor(req.maxHechos) : 32),
  );

  let neutralizadosInyeccion = 0;
  let secretosRedactados = 0;
  let guardados = 0;
  const hechos: HechoExtraidoMigracionV3[] = [];
  const clavesVistas = new Set<string>();

  for (const frag of fragmentos) {
    const titRed = redactarYContarSecretos(frag.titulo, tokensOcultos);
    secretosRedactados += titRed.secretosRedactados;
    const titNeut = neutralizarPromptInjection(titRed.textoLimpio, 96);
    const tituloSeguro = titNeut.promptInjectionDetectado ? "origen-externo" : titNeut.textoNeutralizado || "origen-externo";

    const txtRed = redactarYContarSecretos(frag.texto, tokensOcultos);
    secretosRedactados += txtRed.secretosRedactados;
    const txtNeut = neutralizarPromptInjection(txtRed.textoLimpio, 1200);
    if (txtNeut.promptInjectionDetectado) {
      neutralizadosInyeccion += 1;
      continue;
    }

    for (const c of extraerCandidatosLimpios(txtNeut.textoNeutralizado, tituloSeguro, frag.rol, frag.claveExplicita)) {
      if (hechos.length >= limiteHechos) break;
      const dedup = `${c.entidad.toLowerCase()}|${c.atributo.toLowerCase()}|${c.valor.toLowerCase()}`;
      if (clavesVistas.has(dedup)) continue;
      clavesVistas.add(dedup);

      const origen = `migracion:${req.formato}`;
      const procedencia: ProcedenciaMigracionV3 = {
        formato: req.formato,
        conversacionTitulo: tituloSeguro,
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
      };
      if (!soloPrevisualizar && deps.almacenAce) {
        const up = deps.almacenAce.upsertHechoSemantico({ entidad: c.entidad, atributo: c.atributo, valor: c.valor, confianza: c.confianza, origen });
        if (up.ok) guardados += 1;
        hechos.push({
          ...(up.hecho?.id ? { id: up.hecho.id } : {}),
          entidad: up.hecho?.entidad ?? c.entidad,
          atributo: up.hecho?.atributo ?? c.atributo,
          valor: up.hecho?.valor ?? c.valor,
          confianza: up.hecho?.confianza ?? c.confianza,
          origen,
          procedencia,
          inyeccionNeutralizada: false,
          guardado: up.ok,
          accionAlmacen: up.accion,
        });
      } else {
        hechos.push({ ...c, origen, procedencia, inyeccionNeutralizada: false, guardado: false, accionAlmacen: "previsualizacion" });
      }
    }
    if (hechos.length >= limiteHechos) break;
  }

  const enIso = ahora().toISOString();
  const hashPrevioBase =
    (typeof req.hashPrevioCadena === "string" && RE_HEX_64.test(req.hashPrevioCadena) ? req.hashPrevioCadena : undefined) ??
    deps.hashPrevioActual?.() ??
    HASH_GENESIS_CADENA_RECIBOS;
  const sellado = await sellarReciboEnCadenaR33(
    {
      id: `mig-${createHash("sha256").update(`${req.formato}|${enIso}|${hechos.length}|${guardados}`).digest("hex").slice(0, 12)}`,
      tipo: "migracion",
      resumen: sanearCampoReciboRustR33(
        soloPrevisualizar
          ? `Migracion ${req.formato} (previsualizacion): ${hechos.length} extraidos, ${neutralizadosInyeccion} inyecciones neutralizadas`
          : `Migracion ${req.formato}: ${guardados}/${hechos.length} guardados, ${neutralizadosInyeccion} inyecciones neutralizadas`,
        tokensOcultos,
        240,
      ),
      costoUsd: 0,
      tokens: 0,
      enIso,
      entidadAfectada: `formato:${req.formato}`,
    },
    { hashPrevioBase, opcionesPuenteRust: deps.opcionesPuenteRust },
  );
  if (!sellado.ok || !sellado.reciboSellado) {
    return fallo(sellado.error ?? "No se pudo sellar el recibo de migración en Rust #13.");
  }
  if (deps.registrarRecibo) deps.registrarRecibo(sellado.reciboSellado);

  return {
    ok: true,
    sinGpuLocal: true,
    formato: req.formato,
    soloPrevisualizar,
    extraidos: hechos.length,
    guardados,
    neutralizadosInyeccion,
    secretosRedactados,
    hechos,
    reciboSellado: sellado.reciboSellado,
  };
}

type DatabaseSyncCtor = new (location: string, options?: { open?: boolean; readOnly?: boolean }) => NodeSqliteDatabaseSync;

function purgarHechoEnSqliteWal(rutaDb: string, objetivoId: string): boolean {
  if (!existsSync(rutaDb)) return false;
  const st = lstatSync(rutaDb);
  if (st.isSymbolicLink() || !st.isFile()) return false;
  let Ctor: DatabaseSyncCtor | null = null;
  try {
    const mod = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync?: DatabaseSyncCtor };
    Ctor = typeof mod?.DatabaseSync === "function" ? mod.DatabaseSync : null;
  } catch {
    return false;
  }
  if (!Ctor) return false;
  const db = new Ctor(rutaDb);
  try {
    db.exec("PRAGMA busy_timeout = 3000; BEGIN IMMEDIATE;");
    try {
      db.prepare("UPDATE hechos_semanticos SET sustituido_por = NULL WHERE sustituido_por = ?").run(objetivoId);
      const res = db.prepare("DELETE FROM hechos_semanticos WHERE id = ?").run(objetivoId);
      db.exec("COMMIT;");
      return Number(res.changes ?? 0) > 0;
    } catch (err) {
      db.exec("ROLLBACK;");
      throw err;
    }
  } finally {
    db.close();
  }
}

/**
 * Elimina físicamente un recuerdo (hecho semántico o regla ACE) por `objetivoId` del Almacén SQLite WAL
 * y emite un certificado criptográfico SHA-256 encadenado y verificado por Rust #13 sin retener jamás
 * el contenido borrado.
 */
export async function desaprenderConCertificado(
  req: SolicitudDesaprenderRecuerdoV3,
  deps: DependenciasMigradorMemoriaV3 = {},
): Promise<ResultadoDesaprenderRecuerdoV3> {
  const ahora = deps.ahora ?? (() => new Date());
  const tokensOcultos = deps.tokensOcultos ?? [];

  const fallo = (error: string, objetivoId = ""): ResultadoDesaprenderRecuerdoV3 => ({
    ok: false,
    error: sanearTextoSoberaniaR33(error, tokensOcultos, 240),
    sinGpuLocal: true,
    objetivoId,
    eliminadoDeMemoria: false,
    certificado: null,
    reciboSellado: null,
  });

  if (!req || typeof req !== "object") return fallo("Solicitud de desaprendizaje inválida.");
  if (
    typeof req.objetivoId !== "string" ||
    req.objetivoId.length === 0 ||
    req.objetivoId.length > 128 ||
    RE_CONTROL_Y_BIDI.test(req.objetivoId) ||
    !RE_OBJETIVO_ID_SEGURO.test(req.objetivoId) ||
    req.objetivoId.includes("..") ||
    /\/(?:home|Users|root)(?:\/|$)/i.test(req.objetivoId) ||
    /[A-Za-z]:\\Users\\/i.test(req.objetivoId) ||
    req.objetivoId.includes("~/")
  ) {
    return fallo("objetivoId inválido (requiere identificador seguro sin espacios, control ni rutas privadas).");
  }

  const objetivoId = req.objetivoId;
  const motivoLimpio = sanearTextoSoberaniaR33(req.motivo, tokensOcultos, 140) || "solicitud-usuario";
  let eliminadoDeMemoria = false;
  let tipoObjetivo: CertificadoDesaprendizajeV3["tipoObjetivo"] = "no-encontrado";

  if (deps.almacenAce) {
    if (deps.almacenAce.cargarReglas().some((r) => r.id === objetivoId)) {
      eliminadoDeMemoria = deps.almacenAce.eliminarRegla(objetivoId);
      tipoObjetivo = "regla-ace";
    } else if (deps.almacenAce.listarHechosSemanticos({ incluirInactivos: true, limite: 2000 }).some((h) => h.id === objetivoId)) {
      tipoObjetivo = "hecho-semantico";
      if (typeof deps.almacenAce.eliminarHechoSemantico === "function") {
        eliminadoDeMemoria = deps.almacenAce.eliminarHechoSemantico(objetivoId);
      } else if (typeof deps.eliminarHechoExterno === "function") {
        eliminadoDeMemoria = deps.eliminarHechoExterno(objetivoId);
      } else if (deps.almacenAce.motorPersistencia === "sqlite-wal") {
        const cand = (typeof deps.rutaArchivoSqlite === "string" && deps.rutaArchivoSqlite.trim()) || deps.almacenAce.rutaPersistida;
        const rutaDb = cand && cand !== "~" ? (cand.startsWith("~/") ? path.join(os.homedir(), cand.slice(2)) : path.resolve(cand)) : null;
        if (rutaDb) eliminadoDeMemoria = purgarHechoEnSqliteWal(rutaDb, objetivoId);
      }
      if (eliminadoDeMemoria && deps.almacenAce.listarHechosSemanticos({ incluirInactivos: true, limite: 2000 }).some((h) => h.id === objetivoId)) {
        eliminadoDeMemoria = false;
      }
    }
  } else if (typeof deps.eliminarHechoExterno === "function") {
    eliminadoDeMemoria = deps.eliminarHechoExterno(objetivoId);
    if (eliminadoDeMemoria) tipoObjetivo = "hecho-semantico";
  }

  const enIso = ahora().toISOString();
  const hashPrevioBase =
    (typeof req.hashPrevioCadena === "string" && RE_HEX_64.test(req.hashPrevioCadena) ? req.hashPrevioCadena : undefined) ??
    deps.hashPrevioActual?.() ??
    HASH_GENESIS_CADENA_RECIBOS;

  // Privacidad estricta: el recibo y certificado JAMÁS contienen el valor o contenido eliminado
  const sellado = await sellarReciboEnCadenaR33(
    {
      id: `desap-${createHash("sha256").update(`${objetivoId}|${enIso}|${hashPrevioBase}`).digest("hex").slice(0, 12)}`,
      tipo: "desaprendizaje",
      resumen: eliminadoDeMemoria
        ? `Desaprendizaje criptografico verificado (${tipoObjetivo}; contenido purgado)`
        : "Desaprendizaje auditado (objetivo no presente o sin respaldo borrable)",
      costoUsd: 0,
      tokens: 0,
      enIso,
      entidadAfectada: objetivoId,
    },
    { hashPrevioBase, opcionesPuenteRust: deps.opcionesPuenteRust },
  );
  if (!sellado.ok || !sellado.reciboSellado) {
    return fallo(sellado.error ?? "No se pudo sellar el certificado de desaprendizaje.", objetivoId);
  }

  const verif = await ejecutarCadenaRecibos({ modo: "verificar", hashPrevioBase, recibos: [sellado.reciboSellado] }, deps.opcionesPuenteRust);
  if (deps.registrarRecibo) deps.registrarRecibo(sellado.reciboSellado);

  return {
    ok: true,
    sinGpuLocal: true,
    objetivoId,
    eliminadoDeMemoria,
    certificado: {
      id: sellado.reciboSellado.id,
      entidadAfectada: objetivoId,
      hashPrevio: sellado.reciboSellado.hashPrevio,
      hashActual: sellado.reciboSellado.hashActual,
      enIso: sellado.reciboSellado.enIso,
      verificadoPorRust: verif.ok && verif.motor === "rust-nativo",
      cadenaIntacta: verif.ok && verif.cadenaIntacta,
      tipoObjetivo,
      motivo: motivoLimpio,
    },
    reciboSellado: sellado.reciboSellado,
  };
}

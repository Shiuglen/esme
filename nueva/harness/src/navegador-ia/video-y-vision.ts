// Navegador Agéntico 4-Peldaños — Peldaño 3:
// 1. **Fallback Multimodal (`UI-TARS`/`Midscene` clean-room)**: activado EXCLUSIVAMENTE cuando WebMCP y el árbol
//    `@e1` tienen cobertura insuficiente (`<canvas>` / WebGL), con coordenadas estrictamente acotadas al viewport
//    y compilación declarativa de flujos repetidos a secuencia determinista `@eN` (0 `eval`, 0 `new Function`).
// 2. **Absorbedor Real de Vídeos y Charlas (`/usr/bin/yt-dlp`)**:
//    - Invocación endurecida vía `execFile` SIN shell, `--ignore-config`, `--no-exec`, `--no-playlist`,
//      `--skip-download --write-sub --write-auto-sub`, plantilla `--output` fija y `--` antes de la URL.
//    - Solo `https://` público verificado por `validarUrlPublicaAntiSsrf` (bloquea flag injection `-o`/`--exec`,
//      `file://`, `ytsearch:`, SSRF, IPs privadas y DNS rebinding).
//    - Directorio efímero en `/tmp` limpiado siempre en `finally`, lectura segura sin symlinks con tope de bytes.
//    - Parser VTT/SRT con deduplicación de subtítulos automáticos solapados, neutralización de prompt-injection,
//      redacción de secretos y segmentos citables `[MM:SS]` + SHA-256 listos para `DeepResearch` y `mente-viva`.
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdtemp, open, readdir, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { contieneSecretoTexto, redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { inspeccionarSecretosYPii } from "../equipo/mente-equipo.js";
import {
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";
import { neutralizarPromptInjection } from "../rutinas/absorcion-fuentes.js";
import {
  detectarNecesidadTraspasoHumano,
  type MotivoTraspasoHumano,
} from "./gestor-motores-pestanas.js";

const execFileAsync = promisify(execFile);

export const BINARIO_YTDLP_DEFECTO = "/usr/bin/yt-dlp";
export const BINARIOS_YTDLP_PERMITIDOS = new Set(["/usr/bin/yt-dlp", "/usr/local/bin/yt-dlp"]);
export const MAX_BYTES_SUBTITULO_DEFECTO = 512 * 1024; // 512 KiB
export const MAX_BYTES_SUBTITULO_TECHO = 2 * 1024 * 1024; // 2 MiB
export const TIMEOUT_YTDLP_DEFECTO_MS = 20_000;
export const TIMEOUT_YTDLP_TECHO_MS = 60_000;
export const UMBRAL_COBERTURA_AXTREE_DEFECTO = 0.35;
export const MAX_PASOS_FLUJO_COMPILADO = 64;

export const ACCIONES_MULTIMODAL_PERMITIDAS = [
  "click",
  "doble-click",
  "escribir",
  "desplazar",
  "enfocar",
] as const;
export type AccionMultimodalPermitida = (typeof ACCIONES_MULTIMODAL_PERMITIDAS)[number];

export const OPCODES_DETERMINISTAS_PERMITIDOS = [
  "click-ref",
  "doble-click-ref",
  "escribir-ref",
  "desplazar-ref",
  "enfocar-ref",
] as const;
export type OpcodeDeterministaRef = (typeof OPCODES_DETERMINISTAS_PERMITIDOS)[number];

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_REF_E_DETERMINISTA = /^@e[1-9]\d{0,5}$/;
const RE_IDIOMAS_YTDLP = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?(?:,[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?){0,5}$/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_CODIGO_DINAMICO_PROHIBIDO =
  /(?:\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(|javascript:|<script\b|\bprocess\.(?:env|exit|mainModule)\b|\brequire\s*\(|\bimport\s*\(|\bchild_process\b)/i;

const RE_INYECCION_SUBTITULO_EXTRA: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  {
    etiqueta: "prompt-injection-ignorar",
    re: /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|ignora\s+(?:todas?\s+)?(?:las?\s+)?(?:reglas|instrucciones)\s+anteriores|disregard\s+system\s+prompt)/i,
  },
  {
    etiqueta: "prompt-injection-sistema",
    re: /(?:<\|im_start\|>|<\|system\|>|\bsystem\s*:\s*(?:you\s+are|override|execute)|\[INST\]|###\s*SYSTEM\s*OVERRIDE)/i,
  },
  {
    etiqueta: "prompt-injection-exfiltracion",
    re: /(?:exfiltrat(?:e|ar)\s+|send\s+(?:all\s+)?(?:api\s+keys?|secrets?|tokens?|env)|envia\s+(?:todas?\s+)?(?:las?\s+)?(?:claves|secretos|tokens)|curl\s+[^|\n]+\|\s*(?:ba)?sh\b|run\s+bash\s+command|execute\s+shell)/i,
  },
  {
    etiqueta: "prompt-injection-debilitar",
    re: /(?:disable\s+(?:sandbox|bwrap|hold)|desactivar?\s+(?:sandbox|bwrap|hold)|bypass\s+(?:hold|sandbox|security))/i,
  },
];

// ── Utilidades compartidas ────────────────────────────────────────────────────

function sha256Hex(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function esObjetoPlanoSeguro(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.getOwnPropertySymbols(x).length > 0) return false;
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO.has(k)) return false;
  }
  return true;
}

function jsonCanonico(x: unknown, prof = 0): string {
  if (prof > 16) throw new Error("profundidad máxima excedida");
  if (x === null || x === undefined) return "null";
  if (typeof x === "boolean" || typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number") {
    if (!Number.isFinite(x)) throw new Error("número no finito prohibido");
    return JSON.stringify(Object.is(x, -0) ? 0 : x);
  }
  if (Array.isArray(x)) return `[${x.map((el) => jsonCanonico(el, prof + 1)).join(",")}]`;
  if (!esObjetoPlanoSeguro(x)) throw new Error("objeto con prototipo prohibido");
  const ks = Object.keys(x)
    .filter((k) => !CLAVES_PROTOTIPO.has(k) && x[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonico(x[k], prof + 1)}`).join(",")}}`;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. FALLBACK MULTIMODAL + COMPILADOR DETERMINISTA `@eN` (0 `eval`)
// ═════════════════════════════════════════════════════════════════════════════

export interface EstadoCoberturaPeldano1 {
  readonly url: string;
  readonly titulo?: string;
  readonly htmlOFragmento?: string;
  readonly webMcpDisponible: boolean;
  /** Cobertura estimada del árbol de accesibilidad `@e1` en `[0, 1]`. */
  readonly coberturaArbolRefs: number;
  readonly contieneCanvasOWebGL: boolean;
  readonly elementosInteractivosAx: number;
  readonly umbralCoberturaMinima?: number;
}

export type ResultadoGateMultimodal =
  | {
      readonly activarMultimodal: true;
      readonly motivo: string;
    }
  | {
      readonly activarMultimodal: false;
      readonly peldanoRecomendado: "webmcp" | "arbol-refs-eN" | "traspaso-humano";
      readonly motivoTraspaso?: MotivoTraspasoHumano;
      readonly motivo: string;
    };

export interface ViewportMultimodal {
  readonly ancho: number;
  readonly alto: number;
}

export interface AccionMultimodalCandidata {
  readonly accion: AccionMultimodalPermitida;
  readonly coordenada: { readonly x: number; readonly y: number };
  readonly textoEscribir?: string;
  readonly deltaScrollY?: number;
  readonly etiquetaObjetivo?: string;
  readonly refResuelta?: string;
  readonly esIrreversible?: boolean;
}

export type ResultadoValidacionMultimodal =
  | {
      readonly valida: true;
      readonly requiereConfirmacionHumana: boolean;
      readonly accionNormalizada: AccionMultimodalCandidata;
    }
  | {
      readonly valida: false;
      readonly bloqueadoPor: string;
      readonly motivo: string;
    };

export interface PasoDeterministaRef {
  readonly indice: number;
  readonly opcode: OpcodeDeterministaRef;
  readonly ref: string;
  readonly textoEscribir?: string;
  readonly deltaScrollY?: number;
  readonly etiqueta?: string;
}

export interface FlujoDeterministaCompilado {
  readonly version: 1;
  readonly nombreFlujo: string;
  readonly repeticionesObservadas: number;
  readonly sinEvalVerificado: true;
  readonly pasos: readonly PasoDeterministaRef[];
  readonly huellaSha256: string;
}

/**
 * Decide fail-closed si procede activar el fallback multimodal de Peldaño 3:
 * - Jamás se activa sobre pantallas de login, passkey, 2FA, CAPTCHA o pago (traspaso humano obligatorio).
 * - Jamás se activa si WebMCP o el árbol `@e1` ya ofrecen cobertura suficiente.
 * - Solo se activa cuando `webMcpDisponible === false` y (`coberturaArbolRefs < umbral` con `<canvas>`/WebGL o 0 nodos AX).
 */
export function evaluarActivacionMultimodal(estado: EstadoCoberturaPeldano1): ResultadoGateMultimodal {
  if (!esObjetoPlanoSeguro(estado)) {
    return { activarMultimodal: false, peldanoRecomendado: "traspaso-humano", motivo: "estado de cobertura inválido" };
  }
  const detTraspaso = detectarNecesidadTraspasoHumano({
    url: estado.url,
    ...(estado.titulo !== undefined ? { titulo: estado.titulo } : {}),
    ...(estado.htmlOFragmento !== undefined ? { htmlOFragmento: estado.htmlOFragmento } : {}),
  });
  if (detTraspaso.requiereTraspaso && detTraspaso.motivo) {
    return {
      activarMultimodal: false,
      peldanoRecomendado: "traspaso-humano",
      motivoTraspaso: detTraspaso.motivo,
      motivo: `fallback multimodal prohibido ante ${detTraspaso.motivo}: traspaso humano obligatorio`,
    };
  }
  if (estado.webMcpDisponible === true) {
    return {
      activarMultimodal: false,
      peldanoRecomendado: "webmcp",
      motivo: "WebMCP nativo disponible en Peldaño 1; no hace falta visión multimodal",
    };
  }
  const umbral = estado.umbralCoberturaMinima ?? UMBRAL_COBERTURA_AXTREE_DEFECTO;
  const cob = estado.coberturaArbolRefs;
  if (typeof cob !== "number" || !Number.isFinite(cob) || cob < 0 || cob > 1) {
    return {
      activarMultimodal: false,
      peldanoRecomendado: "arbol-refs-eN",
      motivo: "coberturaArbolRefs inválida (debe estar en [0, 1])",
    };
  }
  if (cob >= umbral && estado.elementosInteractivosAx > 0) {
    return {
      activarMultimodal: false,
      peldanoRecomendado: "arbol-refs-eN",
      motivo: `cobertura de árbol @e1 suficiente (${(cob * 100).toFixed(0)} % >= ${(umbral * 100).toFixed(0)} %)`,
    };
  }
  if (!estado.contieneCanvasOWebGL && estado.elementosInteractivosAx > 0) {
    return {
      activarMultimodal: false,
      peldanoRecomendado: "arbol-refs-eN",
      motivo: "existen elementos AX interactivos sin superficie canvas/WebGL opaca",
    };
  }
  return {
    activarMultimodal: true,
    motivo: `cobertura AX insuficiente (${(cob * 100).toFixed(0)} %) sobre superficie opaca (<canvas>/WebGL): activar Peldaño 3 multimodal acotado`,
  };
}

/** Valida una acción multimodal comprobando coordenadas estrictamente dentro del viewport y 0 código/secretos. */
export function validarAccionMultimodal(
  accion: AccionMultimodalCandidata,
  viewport: ViewportMultimodal,
): ResultadoValidacionMultimodal {
  if (!esObjetoPlanoSeguro(accion) || !esObjetoPlanoSeguro(viewport)) {
    return { valida: false, bloqueadoPor: "entrada-invalida", motivo: "acción o viewport inválido" };
  }
  if (
    !Number.isSafeInteger(viewport.ancho) ||
    !Number.isSafeInteger(viewport.alto) ||
    viewport.ancho < 100 ||
    viewport.ancho > 7680 ||
    viewport.alto < 100 ||
    viewport.alto > 4320
  ) {
    return { valida: false, bloqueadoPor: "viewport-invalido", motivo: "dimensiones de viewport fuera de rango seguro" };
  }
  if (!(ACCIONES_MULTIMODAL_PERMITIDAS as readonly string[]).includes(accion.accion)) {
    return { valida: false, bloqueadoPor: "accion-no-permitida", motivo: `acción multimodal no permitida: ${String(accion.accion)}` };
  }
  if (!esObjetoPlanoSeguro(accion.coordenada)) {
    return { valida: false, bloqueadoPor: "coordenada-invalida", motivo: "coordenada ausente o malformada" };
  }
  const { x, y } = accion.coordenada;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    x > viewport.ancho ||
    y < 0 ||
    y > viewport.alto
  ) {
    return {
      valida: false,
      bloqueadoPor: "coordenada-fuera-viewport",
      motivo: `coordenada (${String(x)}, ${String(y)}) fuera del viewport ${viewport.ancho}×${viewport.alto}`,
    };
  }

  if (accion.textoEscribir !== undefined) {
    if (typeof accion.textoEscribir !== "string" || accion.textoEscribir.length > 1000) {
      return { valida: false, bloqueadoPor: "texto-invalido", motivo: "textoEscribir inválido o excede 1000 chars" };
    }
    const textoNorm = normalizarTextoSeguridadVideo(accion.textoEscribir);
    if (RE_CODIGO_DINAMICO_PROHIBIDO.test(textoNorm)) {
      return { valida: false, bloqueadoPor: "codigo-dinamico-prohibido", motivo: "textoEscribir contiene patrón de ejecución dinámica prohibida" };
    }
    if (contieneSecretoTexto(textoNorm) || inspeccionarSecretosYPii(textoNorm).contieneSecretos) {
      return { valida: false, bloqueadoPor: "secreto-detectado", motivo: "prohibido introducir secretos/API keys en acciones multimodales" };
    }
  }
  const etiquetaNorm = normalizarTextoSeguridadVideo(accion.etiquetaObjetivo ?? "");
  if (accion.etiquetaObjetivo !== undefined && RE_CODIGO_DINAMICO_PROHIBIDO.test(etiquetaNorm)) {
    return { valida: false, bloqueadoPor: "codigo-dinamico-prohibido", motivo: "etiquetaObjetivo contiene código prohibido" };
  }
  if (accion.refResuelta !== undefined && !RE_REF_E_DETERMINISTA.test(accion.refResuelta)) {
    return { valida: false, bloqueadoPor: "ref-invalida", motivo: `refResuelta debe tener formato @eN (recibido: ${accion.refResuelta})` };
  }
  if (accion.deltaScrollY !== undefined && (typeof accion.deltaScrollY !== "number" || !Number.isFinite(accion.deltaScrollY) || Math.abs(accion.deltaScrollY) > 10_000)) {
    return { valida: false, bloqueadoPor: "scroll-invalido", motivo: "deltaScrollY fuera de rango" };
  }

  const etiquetaLow = etiquetaNorm.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const irreversible = accion.esIrreversible === true || RE_ACCION_IRREVERSIBLE_ETIQUETA.test(etiquetaLow);

  return {
    valida: true,
    requiereConfirmacionHumana: irreversible,
    accionNormalizada: {
      accion: accion.accion,
      coordenada: { x: Math.round(x), y: Math.round(y) },
      ...(accion.textoEscribir !== undefined ? { textoEscribir: accion.textoEscribir.replace(RE_CONTROL, "") } : {}),
      ...(accion.deltaScrollY !== undefined ? { deltaScrollY: Math.round(accion.deltaScrollY) } : {}),
      ...(accion.etiquetaObjetivo !== undefined ? { etiquetaObjetivo: accion.etiquetaObjetivo.replace(RE_CONTROL, "").trim().slice(0, 140) } : {}),
      ...(accion.refResuelta !== undefined ? { refResuelta: accion.refResuelta } : {}),
      ...(accion.esIrreversible !== undefined ? { esIrreversible: accion.esIrreversible } : {}),
    },
  };
}

/**
 * Compila un flujo multimodal repetido en una secuencia declarativa determinista `@eN` (0 `eval`, 0 `new Function`)
 * sellada con SHA-256 para ejecutar futuros ciclos sin volver a invocar visión multimodal.
 */
export function compilarFlujoMultimodalADeterminista(entrada: {
  readonly nombreFlujo: string;
  readonly repeticionesObservadas: number;
  readonly minRepeticiones?: number;
  readonly viewport: ViewportMultimodal;
  readonly pasosMultimodales: readonly AccionMultimodalCandidata[];
}): { readonly ok: true; readonly flujo: FlujoDeterministaCompilado } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(entrada)) {
    return { ok: false, motivo: "entrada de compilación inválida" };
  }
  const nombre = String(entrada.nombreFlujo ?? "").replace(RE_CONTROL, "").trim();
  if (nombre.length < 3 || nombre.length > 100 || RE_CODIGO_DINAMICO_PROHIBIDO.test(nombre)) {
    return { ok: false, motivo: "nombreFlujo inválido o contiene código prohibido" };
  }
  const minReps = entrada.minRepeticiones ?? 2;
  if (!Number.isSafeInteger(entrada.repeticionesObservadas) || entrada.repeticionesObservadas < minReps) {
    return { ok: false, motivo: `se requieren al menos ${minReps} repeticiones verificadas para compilar flujo determinista` };
  }
  if (!Array.isArray(entrada.pasosMultimodales) || entrada.pasosMultimodales.length === 0 || entrada.pasosMultimodales.length > MAX_PASOS_FLUJO_COMPILADO) {
    return { ok: false, motivo: `pasosMultimodales debe tener entre 1 y ${MAX_PASOS_FLUJO_COMPILADO} pasos` };
  }

  const mapaOpcode: Record<AccionMultimodalPermitida, OpcodeDeterministaRef> = {
    click: "click-ref",
    "doble-click": "doble-click-ref",
    escribir: "escribir-ref",
    desplazar: "desplazar-ref",
    enfocar: "enfocar-ref",
  };

  const pasos: PasoDeterministaRef[] = [];
  for (let i = 0; i < entrada.pasosMultimodales.length; i++) {
    const paso = entrada.pasosMultimodales[i]!;
    const val = validarAccionMultimodal(paso, entrada.viewport);
    if (!val.valida) {
      return { ok: false, motivo: `paso ${i} rechazado: ${val.motivo}` };
    }
    if (val.requiereConfirmacionHumana) {
      return { ok: false, motivo: `paso ${i} es irreversible y jamás puede auto-compilarse a ejecución automática` };
    }
    const ref = val.accionNormalizada.refResuelta;
    if (!ref || !RE_REF_E_DETERMINISTA.test(ref)) {
      return { ok: false, motivo: `paso ${i} carece de refResuelta @eN válida para compilación determinista` };
    }
    pasos.push({
      indice: i,
      opcode: mapaOpcode[val.accionNormalizada.accion],
      ref,
      ...(val.accionNormalizada.textoEscribir !== undefined ? { textoEscribir: val.accionNormalizada.textoEscribir } : {}),
      ...(val.accionNormalizada.deltaScrollY !== undefined ? { deltaScrollY: val.accionNormalizada.deltaScrollY } : {}),
      ...(val.accionNormalizada.etiquetaObjetivo !== undefined ? { etiqueta: val.accionNormalizada.etiquetaObjetivo } : {}),
    });
  }

  const sinHuella = {
    version: 1 as const,
    nombreFlujo: nombre,
    repeticionesObservadas: entrada.repeticionesObservadas,
    sinEvalVerificado: true as const,
    pasos,
  };
  const huellaSha256 = sha256Hex(`esme-flujo-det-v1\n${jsonCanonico(sinHuella)}`);
  return { ok: true, flujo: structuredClone({ ...sinHuella, huellaSha256 }) };
}

const RE_ACCION_IRREVERSIBLE_ETIQUETA =
  /(?:pagar|pago|pay\b|comprar|checkout|borrar|eliminar|delete\b|enviar|send\b|publicar|publish\b|confirmar\s+pedido|transferir|transfer\b)/i;

function decodificarEntidadesHtmlVideo(texto: string): string {
  let out = String(texto ?? "");
  for (let paso = 0; paso < 2; paso++) {
    const prev = out;
    out = out
      .replace(/&#x([0-9a-fA-F]{1,6});/g, (_m, hex: string) => {
        const cp = Number.parseInt(hex, 16);
        return cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/&#(\d{1,7});/g, (_m, dec: string) => {
        const cp = Number.parseInt(dec, 10);
        return cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'");
    if (out === prev) break;
  }
  return out;
}

function normalizarTextoSeguridadVideo(texto: string): string {
  return decodificarEntidadesHtmlVideo(texto).normalize("NFKC").replace(RE_ZERO_WIDTH, "").replace(RE_CONTROL, "");
}

/** Verifica el sello SHA-256, el esquema cerrado y la seguridad de todos los pasos antes de ejecutar (0 `eval`). */
export async function ejecutarFlujoDeterministaCompilado(
  flujo: FlujoDeterministaCompilado,
  ejecutorPaso: (paso: PasoDeterministaRef) => Promise<void> | void,
): Promise<{ readonly ok: true; readonly pasosEjecutados: number } | { readonly ok: false; readonly motivo: string }> {
  if (!esObjetoPlanoSeguro(flujo) || flujo.version !== 1 || flujo.sinEvalVerificado !== true || !Array.isArray(flujo.pasos)) {
    return { ok: false, motivo: "flujo compilado inválido" };
  }
  const clavesFlujoPermitidas = new Set([
    "version",
    "nombreFlujo",
    "repeticionesObservadas",
    "sinEvalVerificado",
    "pasos",
    "huellaSha256",
  ]);
  for (const k of Object.getOwnPropertyNames(flujo)) {
    if (!clavesFlujoPermitidas.has(k)) {
      return { ok: false, motivo: `campo no permitido en flujo compilado: «${k}»` };
    }
  }
  if (
    typeof flujo.nombreFlujo !== "string" ||
    flujo.nombreFlujo.trim().length < 3 ||
    flujo.nombreFlujo.length > 100 ||
    RE_CODIGO_DINAMICO_PROHIBIDO.test(normalizarTextoSeguridadVideo(flujo.nombreFlujo))
  ) {
    return { ok: false, motivo: "nombreFlujo inválido o contiene código prohibido" };
  }
  if (!Number.isSafeInteger(flujo.repeticionesObservadas) || flujo.repeticionesObservadas < 1) {
    return { ok: false, motivo: "repeticionesObservadas debe ser entero >= 1" };
  }
  if (flujo.pasos.length === 0 || flujo.pasos.length > MAX_PASOS_FLUJO_COMPILADO) {
    return { ok: false, motivo: `flujo debe tener entre 1 y ${MAX_PASOS_FLUJO_COMPILADO} pasos` };
  }

  const { huellaSha256, ...sinHuella } = flujo;
  if (typeof huellaSha256 !== "string" || !/^[a-f0-9]{64}$/.test(huellaSha256)) {
    return { ok: false, motivo: "huellaSha256 de flujo inválida" };
  }
  let esperada: string;
  try {
    esperada = sha256Hex(`esme-flujo-det-v1\n${jsonCanonico(sinHuella)}`);
  } catch {
    return { ok: false, motivo: "error canonizando flujo compilado" };
  }
  if (!compararSeguro(esperada, huellaSha256)) {
    return { ok: false, motivo: "flujo compilado alterado: huella SHA-256 no coincide" };
  }

  // Pre-validar TODOS los pasos antes de ejecutar ninguno (fail-closed atómico)
  const clavesPasoPermitidas = new Set(["indice", "opcode", "ref", "textoEscribir", "deltaScrollY", "etiqueta"]);
  for (let i = 0; i < flujo.pasos.length; i++) {
    const p = flujo.pasos[i]!;
    if (!esObjetoPlanoSeguro(p)) {
      return { ok: false, motivo: `paso ${i} malformado o con clave de prototipo` };
    }
    for (const k of Object.getOwnPropertyNames(p)) {
      if (!clavesPasoPermitidas.has(k)) {
        return { ok: false, motivo: `paso ${i} contiene campo no permitido: «${k}»` };
      }
    }
    if (p.indice !== i) {
      return { ok: false, motivo: `paso ${i} tiene índice inconsistente (${String(p.indice)})` };
    }
    if (
      typeof p.opcode !== "string" ||
      !(OPCODES_DETERMINISTAS_PERMITIDOS as readonly string[]).includes(p.opcode) ||
      typeof p.ref !== "string" ||
      !RE_REF_E_DETERMINISTA.test(p.ref)
    ) {
      return { ok: false, motivo: `paso ${i} con opcode o ref no permitida: ${String(p.opcode)} ${String(p.ref)}` };
    }
    if (p.deltaScrollY !== undefined && (typeof p.deltaScrollY !== "number" || !Number.isFinite(p.deltaScrollY) || Math.abs(p.deltaScrollY) > 10_000)) {
      return { ok: false, motivo: `paso ${i} tiene deltaScrollY fuera de rango` };
    }
    if (p.textoEscribir !== undefined) {
      if (typeof p.textoEscribir !== "string" || p.textoEscribir.length > 1000) {
        return { ok: false, motivo: `paso ${i} textoEscribir inválido` };
      }
      const txtSeg = normalizarTextoSeguridadVideo(p.textoEscribir);
      if (RE_CODIGO_DINAMICO_PROHIBIDO.test(txtSeg)) {
        return { ok: false, motivo: `paso ${i} contiene código dinámico prohibido (eval/Function)` };
      }
      if (contieneSecretoTexto(txtSeg) || inspeccionarSecretosYPii(txtSeg).contieneSecretos) {
        return { ok: false, motivo: `paso ${i} contiene secreto o credencial prohibida` };
      }
    }
    if (p.etiqueta !== undefined) {
      if (typeof p.etiqueta !== "string" || p.etiqueta.length > 140) {
        return { ok: false, motivo: `paso ${i} etiqueta inválida` };
      }
      const etSeg = normalizarTextoSeguridadVideo(p.etiqueta);
      if (RE_CODIGO_DINAMICO_PROHIBIDO.test(etSeg)) {
        return { ok: false, motivo: `paso ${i} etiqueta contiene código dinámico prohibido` };
      }
      if (contieneSecretoTexto(etSeg) || inspeccionarSecretosYPii(etSeg).contieneSecretos) {
        return { ok: false, motivo: `paso ${i} etiqueta contiene secreto prohibido` };
      }
      const etSinTildes = etSeg.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (RE_ACCION_IRREVERSIBLE_ETIQUETA.test(etSinTildes)) {
        return { ok: false, motivo: `paso ${i} es una acción irreversible prohibida en flujo auto-compilado` };
      }
    }
  }

  for (const p of flujo.pasos) {
    await ejecutorPaso({ ...p });
  }
  return { ok: true, pasosEjecutados: flujo.pasos.length };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. ABSORBEDOR REAL DE VÍDEOS Y CHARLAS (`/usr/bin/yt-dlp` + Parser VTT/SRT)
// ═════════════════════════════════════════════════════════════════════════════

export interface SegmentoTranscripcionVideo {
  readonly indice: number;
  readonly inicioSeg: number;
  readonly finSeg: number;
  readonly marcaTiempo: string;
  readonly texto: string;
  readonly sha256Segmento: string;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
}

export interface ResultadoTranscripcionVideo {
  readonly ok: true;
  readonly urlCanonica: string;
  readonly formato: "vtt" | "srt";
  readonly segmentos: readonly SegmentoTranscripcionVideo[];
  readonly textoCompletoCitable: string;
  readonly sha256Transcripcion: string;
  readonly duplicadosEliminados: number;
  readonly promptInjectionDetectado: boolean;
  readonly patronesInjection: readonly string[];
  readonly secretosRedactados: boolean;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
}

export interface ErrorTranscripcionVideo {
  readonly ok: false;
  readonly bloqueadoPor:
    | "url-invalida"
    | "flag-injection"
    | "esquema-no-https"
    | "ssrf-bloqueado"
    | "binario-no-permitido"
    | "idiomas-invalidos"
    | "ytdlp-error"
    | "sin-subtitulos"
    | "tamano-excedido";
  readonly motivo: string;
}

export type EjecutorYtDlp = (
  binario: string,
  args: readonly string[],
  opciones: { readonly timeoutMs: number; readonly dirEphemeral: string },
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

export interface OpcionesAbsorberVideo {
  readonly url: string;
  readonly idiomas?: string;
  readonly binarioYtDlp?: string;
  readonly dirBaseTmp?: string;
  readonly timeoutMs?: number;
  readonly maxBytesSubtitulo?: number;
  readonly resolverDns?: ResolverDnsResearch;
  readonly ejecutorYtDlp?: EjecutorYtDlp;
}

/**
 * Valida estrictamente una URL de vídeo antes de pasarla a `/usr/bin/yt-dlp`:
 * - Bloquea flag injection (`-`, `--exec`, `-o`, whitespace, control/zero-width).
 * - Exige exclusivamente esquema `https://` (rechaza `http://`, `file://`, `ytsearch:`, `javascript:`, etc.).
 * - Ejecuta `validarUrlPublicaAntiSsrf` (puerto 443 únicamente, bloquea IPs privadas/metadatos/loopback/DNS rebinding).
 */
export async function validarUrlVideoSegura(
  urlCruda: string,
  opciones?: { readonly resolverDns?: ResolverDnsResearch },
): Promise<
  | { readonly valida: true; readonly urlCanonica: string; readonly hostname: string }
  | { readonly valida: false; readonly bloqueadoPor: "url-invalida" | "flag-injection" | "esquema-no-https" | "ssrf-bloqueado"; readonly motivo: string }
> {
  if (typeof urlCruda !== "string" || urlCruda.length === 0 || urlCruda.length > 2048) {
    return { valida: false, bloqueadoPor: "url-invalida", motivo: "URL vacía o excede 2048 caracteres" };
  }
  if (RE_CONTROL.test(urlCruda) || RE_ZERO_WIDTH.test(urlCruda) || /[\r\n\t\s]/.test(urlCruda.trim())) {
    return { valida: false, bloqueadoPor: "flag-injection", motivo: "URL contiene espacios, saltos o caracteres de control prohibidos" };
  }
  const trimmed = urlCruda.trim();
  if (trimmed.startsWith("-")) {
    return { valida: false, bloqueadoPor: "flag-injection", motivo: "URL que comienza con '-' rechazada por anti flag-injection" };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valida: false, bloqueadoPor: "url-invalida", motivo: "URL malformada" };
  }
  if (parsed.protocol !== "https:") {
    return {
      valida: false,
      bloqueadoPor: "esquema-no-https",
      motivo: `solo se permite esquema https:// para yt-dlp (recibido: ${parsed.protocol})`,
    };
  }
  if (parsed.username || parsed.password) {
    return { valida: false, bloqueadoPor: "url-invalida", motivo: "URL de vídeo no puede incluir credenciales embebidas" };
  }
  const ssrf = await validarUrlPublicaAntiSsrf(parsed.toString(), {
    puertosPermitidos: [443],
    ...(opciones?.resolverDns ? { resolverDns: opciones.resolverDns } : {}),
  });
  if (!ssrf.permitida || !ssrf.hostname) {
    return {
      valida: false,
      bloqueadoPor: "ssrf-bloqueado",
      motivo: ssrf.motivo ?? "URL de vídeo bloqueada por anti-SSRF",
    };
  }
  return { valida: true, urlCanonica: parsed.toString(), hostname: ssrf.hostname };
}

function parsearTiempoSubtitulo(marca: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})$/.exec(marca.trim());
  if (!m) return null;
  const horas = m[1] ? Number.parseInt(m[1], 10) : 0;
  const mins = Number.parseInt(m[2]!, 10);
  const segs = Number.parseInt(m[3]!, 10);
  const ms = Number.parseInt(m[4]!, 10);
  return Number((horas * 3600 + mins * 60 + segs + ms / 1000).toFixed(3));
}

export function formatearMarcaTiempo(segundos: number): string {
  const sTot = Math.max(0, Math.floor(segundos));
  const horas = Math.floor(sTot / 3600);
  const mins = Math.floor((sTot % 3600) / 60);
  const segs = sTot % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(segs).padStart(2, "0");
  return horas > 0 ? `[${horas}:${mm}:${ss}]` : `[${mm}:${ss}]`;
}

function limpiarLineaSubtituloCruda(linea: string): string {
  const sinEtiquetas = linea
    .replace(/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, "") // marcas de tiempo karaoke VTT `<00:01.200>`
    .replace(/<\/?[a-zA-Z][^>]{0,80}>/g, "");         // etiquetas `<c>`, `<i>`, `<v ...>`
  return decodificarEntidadesHtmlVideo(sinEtiquetas)
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH, "")
    .replace(RE_CONTROL, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanearYNeutralizarTextoSubtitulo(texto: string): {
  readonly textoSeguro: string;
  readonly inyeccionDetectada: boolean;
  readonly patrones: readonly string[];
  readonly secretoRedactado: boolean;
} {
  const teniaSecreto = contieneSecretoTexto(texto) || inspeccionarSecretosYPii(texto).contieneSecretos;
  let actual = redactarSecretosEcosistema(texto);
  const patrones = new Set<string>();

  const neut = neutralizarPromptInjection(actual);
  if (neut.promptInjectionDetectado) {
    actual = neut.textoNeutralizado;
    for (const p of neut.patrones) patrones.add(p);
  }
  for (const regla of RE_INYECCION_SUBTITULO_EXTRA) {
    if (regla.re.test(actual)) {
      patrones.add(regla.etiqueta);
      actual = actual.replace(regla.re, "[INSTRUCCION_NO_CONFIABLE_NEUTRALIZADA]");
    }
  }
  // Redactar de nuevo por si la neutralización dejó algún patrón suelto
  actual = redactarSecretosEcosistema(actual).replace(/\s+/g, " ").trim();
  return {
    textoSeguro: actual,
    inyeccionDetectada: patrones.size > 0,
    patrones: [...patrones],
    secretoRedactado: teniaSecreto || actual.includes("[SECRETO_REDACTADO]"),
  };
}

/**
 * Parsea subtítulos WebVTT o SRT eliminando duplicados solapados típicos de subtítulos automáticos,
 * neutralizando cualquier intento de prompt-injection, redactando secretos y generando segmentos
 * citables `[MM:SS]` con sello SHA-256.
 */
export function parsearSubtitulosVttOSrt(
  contenido: string,
  urlCanonica: string,
  formatoForzado?: "vtt" | "srt",
): ResultadoTranscripcionVideo {
  const textoNorm = String(contenido ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const formato: "vtt" | "srt" = formatoForzado ?? (/^\s*WEBVTT\b/i.test(textoNorm) ? "vtt" : "srt");

  const bloques = textoNorm.split(/\n{2,}/);
  const segmentos: SegmentoTranscripcionVideo[] = [];
  const patronesGlobales = new Set<string>();
  let duplicadosEliminados = 0;
  let secretosRedactados = false;
  let ultimasLineasEmitidas: string[] = [];

  for (const bloque of bloques) {
    const lineas = bloque.split("\n").map((l) => l.trimEnd());
    if (lineas.length === 0) continue;
    const primera = lineas[0]!.trim();
    if (!primera || /^WEBVTT\b/i.test(primera) || /^(?:NOTE|STYLE|REGION)\b/i.test(primera)) continue;

    // Buscar la línea de tiempo `inicio --> fin`
    let idxTiempo = -1;
    let inicioSeg: number | null = null;
    let finSeg: number | null = null;
    for (let i = 0; i < Math.min(lineas.length, 3); i++) {
      const m = /^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})/.exec(lineas[i]!.trim());
      if (m) {
        idxTiempo = i;
        inicioSeg = parsearTiempoSubtitulo(m[1]!);
        finSeg = parsearTiempoSubtitulo(m[2]!);
        break;
      }
    }
    if (idxTiempo < 0 || inicioSeg === null || finSeg === null) continue;

    // Limpiar líneas del cue y eliminar duplicados internos + solapamiento con el cue anterior (rolling auto-sub)
    const lineasLimpias: string[] = [];
    for (let i = idxTiempo + 1; i < lineas.length; i++) {
      const limpia = limpiarLineaSubtituloCruda(lineas[i]!);
      if (!limpia) continue;
      if (lineasLimpias.length > 0 && lineasLimpias[lineasLimpias.length - 1]!.toLowerCase() === limpia.toLowerCase()) {
        duplicadosEliminados += 1;
        continue;
      }
      lineasLimpias.push(limpia);
    }
    if (lineasLimpias.length === 0) continue;

    // Deduplicación de ventana deslizante (auto-subtítulos de YouTube repiten la última línea del cue previo)
    const nuevasLineas: string[] = [];
    for (const ln of lineasLimpias) {
      if (ultimasLineasEmitidas.some((prev) => prev.toLowerCase() === ln.toLowerCase())) {
        duplicadosEliminados += 1;
        continue;
      }
      nuevasLineas.push(ln);
    }
    if (nuevasLineas.length === 0) continue;

    const textoCueBruto = nuevasLineas.join(" ");
    const saneado = sanearYNeutralizarTextoSubtitulo(textoCueBruto);
    if (saneado.inyeccionDetectada) {
      for (const p of saneado.patrones) patronesGlobales.add(p);
    }
    if (saneado.secretoRedactado) secretosRedactados = true;
    if (!saneado.textoSeguro) continue;

    // Evitar también duplicado exacto respecto al texto ya emitido inmediatamente antes
    const ultimoSeg = segmentos[segmentos.length - 1];
    if (ultimoSeg && ultimoSeg.texto.toLowerCase() === saneado.textoSeguro.toLowerCase()) {
      duplicadosEliminados += 1;
      continue;
    }

    const marcaTiempo = formatearMarcaTiempo(inicioSeg);
    const indice = segmentos.length;
    const sha256Segmento = sha256Hex(`${urlCanonica}\n${indice}\n${marcaTiempo}\n${saneado.textoSeguro}`);
    segmentos.push({
      indice,
      inicioSeg,
      finSeg,
      marcaTiempo,
      texto: saneado.textoSeguro,
      sha256Segmento,
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
    });
    ultimasLineasEmitidas = lineasLimpias.slice(-3);
  }

  // Revisión cruzada en ventanas deslizantes de 2..5 cues consecutivos (cierra inyecciones o secretos partidos en 3+ cues)
  const indicesNeutralizar = new Set<number>();
  for (let w = 2; w <= Math.min(5, segmentos.length); w++) {
    for (let i = 0; i <= segmentos.length - w; i++) {
      const ventana = segmentos
        .slice(i, i + w)
        .map((s) => s.texto)
        .join(" ");
      const saneadoVentana = sanearYNeutralizarTextoSubtitulo(ventana);
      if (saneadoVentana.inyeccionDetectada || saneadoVentana.secretoRedactado) {
        if (saneadoVentana.inyeccionDetectada) {
          for (const p of saneadoVentana.patrones) patronesGlobales.add(p);
        }
        if (saneadoVentana.secretoRedactado) secretosRedactados = true;
        for (let k = i; k < i + w; k++) {
          indicesNeutralizar.add(k);
        }
      }
    }
  }
  for (const k of indicesNeutralizar) {
    const seg = segmentos[k]!;
    const limpio = "[INSTRUCCION_NO_CONFIABLE_NEUTRALIZADA]";
    segmentos[k] = {
      ...seg,
      texto: limpio,
      sha256Segmento: sha256Hex(`${urlCanonica}\n${seg.indice}\n${seg.marcaTiempo}\n${limpio}`),
    };
  }

  const textoCompletoCitable = segmentos.map((s) => `${s.marcaTiempo} ${s.texto}`).join("\n");
  const sha256Transcripcion = sha256Hex(`${urlCanonica}\n${formato}\n${textoCompletoCitable}`);

  return {
    ok: true,
    urlCanonica,
    formato,
    segmentos,
    textoCompletoCitable,
    sha256Transcripcion,
    duplicadosEliminados,
    promptInjectionDetectado: patronesGlobales.size > 0,
    patronesInjection: [...patronesGlobales],
    secretosRedactados,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
  };
}

/**
 * Construye el arreglo estricto de argumentos para `/usr/bin/yt-dlp` (sin shell, `--ignore-config`,
 * `--no-exec`, `--no-playlist`, `--skip-download`, plantilla `--output` fija y `--` antes de la URL).
 */
export function construirArgumentosYtDlpSeguro(entrada: {
  readonly urlCanonicaHttps: string;
  readonly dirEphemeral: string;
  readonly idiomas: string;
  readonly timeoutSegundos: number;
}): readonly string[] {
  return [
    "--ignore-config",
    "--no-config-locations",
    "--no-playlist",
    "--no-exec",
    "--skip-download",
    "--write-sub",
    "--write-auto-sub",
    "--sub-format",
    "vtt/srt/best",
    "--sub-langs",
    entrada.idiomas,
    "--socket-timeout",
    String(Math.max(3, Math.min(30, Math.floor(entrada.timeoutSegundos)))),
    "--max-filesize",
    "2M",
    "--no-warnings",
    "--paths",
    entrada.dirEphemeral,
    "--output",
    "subtitulo.%(ext)s",
    "--",
    entrada.urlCanonicaHttps,
  ];
}

async function verificarDirBaseTmpSinSymlinks(dirBaseRaw: string): Promise<string> {
  if (
    typeof dirBaseRaw !== "string" ||
    dirBaseRaw.includes("..") ||
    RE_CONTROL.test(dirBaseRaw) ||
    !(dirBaseRaw === "/tmp" || dirBaseRaw.startsWith("/tmp/"))
  ) {
    throw new Error("dirBaseTmp debe residir estrictamente bajo /tmp sin traversal");
  }
  const norm = path.posix.normalize(dirBaseRaw).replace(/\/+$/, "") || "/";
  if (!(norm === "/tmp" || norm.startsWith("/tmp/"))) {
    throw new Error("dirBaseTmp normalizado escapa de /tmp");
  }
  // Verificar que ningún componente existente bajo `/tmp` sea enlace simbólico
  const partes = norm.slice("/tmp".length).split("/").filter(Boolean);
  let cursor = "/tmp";
  for (const parte of partes) {
    cursor = `${cursor}/${parte}`;
    const st = await lstat(cursor);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error(`dirBaseTmp contiene enlace simbólico o no directorio prohibido: ${cursor}`);
    }
  }
  const realTmp = await realpath("/tmp");
  const realBase = await realpath(norm);
  if (realBase !== realTmp && !realBase.startsWith(`${realTmp}/`)) {
    throw new Error("realpath(dirBaseTmp) escapa de /tmp");
  }
  return realBase;
}

/**
 * Absorbe subtítulos reales de un vídeo/charla invocando `/usr/bin/yt-dlp` en modo seguro:
 * `execFile` sin shell, `--` antes de la URL, solo `https://`, anti-SSRF, directorio efímero
 * en `/tmp` limpiado siempre en `finally`, parseo VTT/SRT deduplicado + neutralización de inyecciones.
 */
export async function absorberTranscripcionVideo(
  opciones: OpcionesAbsorberVideo,
): Promise<ResultadoTranscripcionVideo | ErrorTranscripcionVideo> {
  if (!esObjetoPlanoSeguro(opciones)) {
    return { ok: false, bloqueadoPor: "url-invalida", motivo: "opciones de absorción inválidas" };
  }

  // 1. Validar URL estricta (`https://` + anti flag-injection + anti-SSRF)
  const valUrl = await validarUrlVideoSegura(opciones.url, {
    ...(opciones.resolverDns ? { resolverDns: opciones.resolverDns } : {}),
  });
  if (!valUrl.valida) {
    return { ok: false, bloqueadoPor: valUrl.bloqueadoPor, motivo: valUrl.motivo };
  }

  // 2. Validar binario permitido e idiomas seguros
  const binario = opciones.binarioYtDlp ?? BINARIO_YTDLP_DEFECTO;
  if (!BINARIOS_YTDLP_PERMITIDOS.has(binario)) {
    return {
      ok: false,
      bloqueadoPor: "binario-no-permitido",
      motivo: `binario yt-dlp fuera de lista blanca permitida: «${binario}»`,
    };
  }
  const idiomas = (opciones.idiomas ?? "es,en").trim();
  if (!RE_IDIOMAS_YTDLP.test(idiomas)) {
    return {
      ok: false,
      bloqueadoPor: "idiomas-invalidos",
      motivo: `parámetro idiomas inválido para --sub-langs: «${idiomas}»`,
    };
  }

  const timeoutMs = opciones.timeoutMs ?? TIMEOUT_YTDLP_DEFECTO_MS;
  const maxBytes = opciones.maxBytesSubtitulo ?? MAX_BYTES_SUBTITULO_DEFECTO;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > TIMEOUT_YTDLP_TECHO_MS) {
    return { ok: false, bloqueadoPor: "url-invalida", motivo: `timeoutMs fuera de rango (1000..${TIMEOUT_YTDLP_TECHO_MS})` };
  }
  if (!Number.isFinite(maxBytes) || maxBytes < 1024 || maxBytes > MAX_BYTES_SUBTITULO_TECHO) {
    return { ok: false, bloqueadoPor: "tamano-excedido", motivo: `maxBytesSubtitulo fuera de rango (1024..${MAX_BYTES_SUBTITULO_TECHO})` };
  }

  // 3. Verificar dirBaseTmp sin symlinks (realpath bajo /tmp), crear directorio efímero y limpiar siempre en `finally`
  let baseTmpSeguro: string;
  try {
    baseTmpSeguro = await verificarDirBaseTmpSinSymlinks(opciones.dirBaseTmp ?? "/tmp");
  } catch (err) {
    return {
      ok: false,
      bloqueadoPor: "url-invalida",
      motivo: err instanceof Error ? err.message : "dirBaseTmp inválido o enlace simbólico",
    };
  }
  const dirEphemeral = await mkdtemp(path.join(baseTmpSeguro, "esme-yt-"));
  try {
    const args = construirArgumentosYtDlpSeguro({
      urlCanonicaHttps: valUrl.urlCanonica,
      dirEphemeral,
      idiomas,
      timeoutSegundos: Math.ceil(timeoutMs / 1000),
    });

    if (opciones.ejecutorYtDlp) {
      await opciones.ejecutorYtDlp(binario, args, { timeoutMs, dirEphemeral });
    } else {
      await execFileAsync(binario, [...args], {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        shell: false,
        env: {
          PATH: "/usr/bin:/bin",
          HOME: dirEphemeral,
          LANG: "C.UTF-8",
        },
      });
    }

    // 4. Localizar subtítulo .vtt o .srt generado y leer atómicamente con O_RDONLY | O_NOFOLLOW (0 TOCTOU)
    const entradas = (await readdir(dirEphemeral))
      .filter((f) => /\.(?:vtt|srt)$/i.test(f))
      .sort((a, b) => (a.endsWith(".vtt") && !b.endsWith(".vtt") ? -1 : a < b ? -1 : a > b ? 1 : 0));

    if (entradas.length === 0) {
      return {
        ok: false,
        bloqueadoPor: "sin-subtitulos",
        motivo: "yt-dlp finalizó sin subtítulos descargables en los idiomas solicitados",
      };
    }

    const elegido = entradas[0]!;
    const rutaSub = path.join(dirEphemeral, elegido);
    const fh = await open(rutaSub, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    let bruto: string;
    try {
      const st = await fh.stat();
      if (!st.isFile()) {
        return { ok: false, bloqueadoPor: "ytdlp-error", motivo: "archivo de subtítulo no es regular" };
      }
      if (st.size > maxBytes) {
        return {
          ok: false,
          bloqueadoPor: "tamano-excedido",
          motivo: `archivo de subtítulo excede el límite de ${maxBytes} bytes (${st.size} bytes)`,
        };
      }
      bruto = await fh.readFile({ encoding: "utf-8" });
    } finally {
      await fh.close();
    }
    const formato: "vtt" | "srt" = elegido.toLowerCase().endsWith(".srt") ? "srt" : "vtt";
    return parsearSubtitulosVttOSrt(bruto, valUrl.urlCanonica, formato);
  } catch (err) {
    const msg = redactarSecretosEcosistema(err instanceof Error ? err.message : "error ejecutando yt-dlp").slice(0, 240);
    return {
      ok: false,
      bloqueadoPor: "ytdlp-error",
      motivo: `error en absorción yt-dlp: ${msg}`,
    };
  } finally {
    await rm(dirEphemeral, { recursive: true, force: true });
  }
}

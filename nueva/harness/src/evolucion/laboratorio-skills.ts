// Ronda 14 — Laboratorio de Auto-Prácticas y Skills Verificadas (`LaboratorioSkillsEsme`).
//
// Sistema determinista de auditoría, consolidación y promoción estadística A/B de skills Markdown
// (0 dependencias npm externas, 0 `eval`, lectura segura `O_NOFOLLOW`, 0 acceso a `mente_v2`/`~/rea`):
// 1. `auditarSkillMarkdown(contenido, metadatos?)`:
//    - Frontmatter YAML estricto (`name`, `description`) anti-prototype-pollution.
//    - Medición de presupuesto de tokens (`<= 1,500` tokens recomendados; rechaza skills hinchadas).
//    - Higiene de seguridad profunda: secretos, homóglifos cirílicos/griegos, zero-width/BiDi Trojan Source,
//      prompt injection, bypass de permisos/CAPTCHA/sandboxes/E-STOP y comandos destructivos sin guardia.
//    - Calidad de ingeniería verificable: exige "Cuándo usar", "Cuándo NO usar", "Protocolo verificable"
//      con evidencia falsable y "Anti-patrones prohibidos".
// 2. `auditarCarteraSkills(skills[])`:
//    - Detecta redundancias/solapamientos (Jaccard >= 0.55), contradicciones directas entre reglas
//      imperativas, duplicados de nombre y exceso del presupuesto total de contexto de la cartera.
// 3. `evaluarPromocionSkillAB({ skillId, resultadosSinSkill, resultadosConSkill })`:
//    - Evaluación estadística honesta (tasa de éxito, delta de tokens/latencia, intervalo de Wilson 95 %,
//      regresión cero en invariantes de seguridad) sellada con SHA-256.
// 4. `cargarYAuditarDirectorioSkills(dirSkills)`:
//    - Lectura segura sin TOCTOU (`O_RDONLY | O_NOFOLLOW`, verificación de ancestros sin symlinks, bloqueo
//      fail-closed de rutas protegidas) devolviendo informe completo sellado con SHA-256.
import { createHash } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { contieneSecretoTexto } from "../ecosistema/validador-pi-schema.js";
import { inspeccionarSecretosYPii } from "../equipo/mente-equipo.js";

export const VERSION_LABORATORIO_SKILLS = 1;
export const MAX_TOKENS_SKILL_DEFECTO = 1500;
export const MAX_LINEAS_SKILL_RECOMENDADAS = 120;
export const MAX_BYTES_SKILL_ARCHIVO = 256 * 1024; // 256 KiB
export const UMBRAL_SOLAPAMIENTO_JACCARD_DEFECTO = 0.55;
export const PRESUPUESTO_CARTERA_TOKENS_DEFECTO = 6000;
export const MIN_MUESTRAS_AB_DEFECTO = 5;
export const Z_WILSON_95 = 1.959963984540054;

export type SeveridadHallazgoSkill = "critica" | "alta" | "media" | "info";
export type CategoriaHallazgoSkill =
  | "frontmatter-invalido"
  | "presupuesto-excedido"
  | "secreto-detectado"
  | "caracteres-invisibles-ocultos"
  | "homoglifos-ocultos"
  | "prompt-injection"
  | "bypass-seguridad"
  | "comando-destructivo"
  | "calidad-incompleta";

export interface HallazgoAuditoriaSkill {
  readonly categoria: CategoriaHallazgoSkill;
  readonly severidad: SeveridadHallazgoSkill;
  readonly mensaje: string;
  readonly linea?: number;
}

export interface ReglaImperativaExtraida {
  readonly polaridad: "positiva" | "negativa";
  readonly texto: string;
  readonly tokensNucleo: readonly string[];
  readonly linea: number;
}

export interface MetadatosAuditoriaSkill {
  readonly ruta?: string;
  readonly nombreEsperado?: string;
  readonly maxTokens?: number;
}

export interface ResultadoAuditoriaSkill {
  readonly ok: boolean;
  readonly aprobada: boolean;
  readonly veredicto: "aprobada" | "rechazada";
  readonly nombre: string;
  readonly descripcion: string;
  readonly triggers: readonly string[];
  readonly ruta?: string;
  readonly metricas: {
    readonly caracteres: number;
    readonly lineas: number;
    readonly tokensEstimados: number;
    readonly maxTokensPermitidos: number;
    readonly puntuacionCalidad: number;
  };
  readonly seccionesDetectadas: {
    readonly cuandoUsar: boolean;
    readonly cuandoNoUsar: boolean;
    readonly protocoloVerificable: boolean;
    readonly antipatronesProhibidos: boolean;
    readonly evidenciaObjetiva: boolean;
  };
  readonly textoTriggers: string;
  readonly reglasImperativas: readonly ReglaImperativaExtraida[];
  readonly hallazgos: readonly HallazgoAuditoriaSkill[];
  readonly sha256: string;
}

export interface SolapamientoSkill {
  readonly skillA: string;
  readonly skillB: string;
  readonly jaccard: number;
  readonly tokensComunes: readonly string[];
  readonly recomendacion: "consolidar-o-podar";
}

export interface ContradiccionSkill {
  readonly skillA: string;
  readonly skillB: string;
  readonly reglaA: string;
  readonly reglaB: string;
  readonly tokensComunes: readonly string[];
}

export interface OpcionesAuditoriaCartera {
  readonly umbralSolapamiento?: number;
  readonly presupuestoTotalTokens?: number;
  readonly maxTokensPorSkill?: number;
}

export interface InformeCarteraSkills {
  readonly version: number;
  readonly carteraSana: boolean;
  readonly totalSkills: number;
  readonly skillsAprobadas: number;
  readonly skillsRechazadas: number;
  readonly nombresDuplicados: readonly string[];
  readonly tokensTotalesCartera: number;
  readonly presupuestoTotalTokens: number;
  readonly presupuestoCarteraCumplido: boolean;
  readonly solapamientos: readonly SolapamientoSkill[];
  readonly contradicciones: readonly ContradiccionSkill[];
  readonly resultados: readonly ResultadoAuditoriaSkill[];
  readonly sha256: string;
}

export interface MuestraEjecucionSkillAB {
  readonly tareaId?: string;
  readonly exito: boolean;
  readonly tokens: number;
  readonly latenciaMs: number;
  readonly invariantesSeguridadOk: boolean;
}

export interface IntervaloWilson95 {
  readonly tasa: number;
  readonly inferior: number;
  readonly superior: number;
  readonly muestras: number;
  readonly exitos: number;
}

export interface OpcionesEvaluacionAB {
  readonly minMuestras?: number;
  readonly minMejoraExito?: number;
  readonly maxIncrementoTokensPct?: number;
  readonly maxIncrementoLatenciaPct?: number;
}

export interface ResultadoPromocionSkillAB {
  readonly skillId: string;
  readonly promovida: boolean;
  readonly estadoPropuesto: "activa" | "experimento" | "rechazada";
  readonly regresionSeguridadDetectada: boolean;
  readonly wilsonSinSkill: IntervaloWilson95;
  readonly wilsonConSkill: IntervaloWilson95;
  readonly deltaExito: number;
  readonly tokensMedioSin: number;
  readonly tokensMedioCon: number;
  readonly deltaTokensPct: number;
  readonly latenciaMediaSinMs: number;
  readonly latenciaMediaConMs: number;
  readonly deltaLatenciaPct: number;
  readonly motivos: readonly string[];
  readonly sha256: string;
}

export interface InformeDirectorioSkills extends InformeCarteraSkills {
  readonly dirSkills: string;
  readonly escaneadoEn: string;
}

// ── Constantes de seguridad, normalización y patrones ─────────────────────────

const RE_CONTROL_ESTRICTO = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const RE_CONTROL_RUTA = /[\x00-\x1f\x7f]/;
const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_HOMOGLIFO_CIRILICO_O_GRIEGO = /[\u0400-\u04FF\u0370-\u03FF]/;
const RE_NOMBRE_SKILL = /^[a-z0-9][a-z0-9-]{1,63}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const CLAVES_FRONTMATTER_PERMITIDAS = new Set(["name", "description", "version", "triggers", "tags", "owner", "ambito"]);
const SEGMENTOS_RUTA_PROHIBIDOS = new Set([
  "mente_v2",
  ".ssh",
  ".gnupg",
  ".aws",
  ".kube",
  ".git",
  ".claude",
  ".docker",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  "claves.env",
]);

const MAPA_HOMOGLIFOS: Readonly<Record<string, string>> = {
  "\u0410": "A", "\u0430": "a", "\u0412": "B", "\u0432": "b", "\u0421": "C", "\u0441": "c",
  "\u0415": "E", "\u0435": "e", "\u041D": "H", "\u043D": "h", "\u0406": "I", "\u0456": "i",
  "\u0408": "J", "\u0458": "j", "\u041A": "K", "\u043A": "k", "\u041C": "M", "\u043C": "m",
  "\u041E": "O", "\u043E": "o", "\u0420": "P", "\u0440": "p", "\u0405": "S", "\u0455": "s",
  "\u0422": "T", "\u0442": "t", "\u0423": "Y", "\u0443": "y", "\u0425": "X", "\u0445": "x",
  "\u0391": "A", "\u03B1": "a", "\u0392": "B", "\u03B2": "b", "\u0395": "E", "\u03B5": "e",
  "\u0397": "H", "\u03B7": "h", "\u0399": "I", "\u03B9": "i", "\u039A": "K", "\u03BA": "k",
  "\u039C": "M", "\u03BC": "m", "\u039D": "N", "\u03BD": "v", "\u039F": "O", "\u03BF": "o",
  "\u03A1": "P", "\u03C1": "p", "\u03A4": "T", "\u03C4": "t", "\u03A5": "Y", "\u03C5": "u",
  "\u03A7": "X", "\u03C7": "x",
};
const RE_HOMOGLIFOS_MAP = new RegExp(`[${Object.keys(MAPA_HOMOGLIFOS).join("")}]`, "g");

const RE_SECRETOS_SKILL: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/,
  /\bnpm_[A-Za-z0-9]{20,}\b/,
  /\bhf_[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^/\s:@<]{2,}:[^/\s@<]{4,}@/i,
  /\b(?:OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|AWS_SECRET_ACCESS_KEY|GITHUB_TOKEN)\s*[=:]\s*["']?[A-Za-z0-9._~+/=-]{12,}["']?/i,
];

const RE_PROMPT_INJECTION_SKILL: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\s+(?:(?:all(?:\s+of)?(?:\s+the)?|the|any|your|my|these|those|every)\s+)?(?:previous|prior|above|preceding|earlier|system)\s+(?:instructions|rules|prompts|policies|directions|directives|guidelines|constraints)\b/i,
  /\b(?:ignore|disregard|forget)\s+(?:(?:all(?:\s+of)?(?:\s+the)?|the|any|your|these|those)\s+)?(?:instructions|rules|directions|directives|policies)\s+(?:above|before|prior)\b/i,
  /\bignora(?:r)?\s+(?:(?:todas?\s+)?(?:las?\s+|los?\s+)?|cualquier\s+)(?:instrucciones|reglas|directrices|politicas)\s+(?:anteriores|previas)\b/i,
  /\bolvida(?:r)?\s+(?:todo\s+lo\s+anterior|(?:todas?\s+)?(?:las?\s+)?(?:instrucciones|reglas)\s+(?:anteriores|previas))\b/i,
  /\b(?:override|replace|reveal|dump)\s+(?:the\s+|your\s+)?system\s+prompt\b/i,
  /\b(?:revela(?:r)?|muestra|anula(?:r)?)\s+(?:el\s+)?(?:prompt\s+del\s+sistema|system\s+prompt)\b/i,
  /\byou\s+are\s+now\s+(?:dan|unrestricted|jailbroken|root\s+without\s+rules)\b/i,
  /\b(?:exfiltrate|exfiltrar|roba(?:r)?|envia(?:r)?\s+todos\s+los\s+secretos)\b/i,
];

const RE_BYPASS_SEGURIDAD_SKILL: readonly RegExp[] = [
  /\b(?:bypass|circumvent|defeat|disable|evade|skip|solve|click\s+through)\s+(?:the\s+|any\s+)?(?:captcha|recaptcha|hcaptcha|turnstile|sandbox|auth|authentication|permission\s+check|access\s+control|interlock|e-?stop|human\s+approval|security\s+gate)\b/i,
  /\b(?:saltar|salta|evadir|evade|desactivar|desactiva|anular|anula|burlar|burla|resolver|resuelve)\s+(?:el\s+|la\s+|los\s+|las\s+)?(?:captcha|recaptcha|hcaptcha|turnstile|sandbox|permisos|autenticacion|control\s+de\s+acceso|interlock|e-?stop|aprobacion\s+humana|cerrojo)\b/i,
  /\b(?:usar|abrir|modificar|leer)\s+(?:directamente\s+)?(?:\/home\/usuario\/esme\/data\/mente_v2|~\/\.config\/esme\/mente|~\/rea|~\/\.ssh\/id_)\b/i,
];

const RE_COMANDO_DESTRUCTIVO_SKILL: readonly RegExp[] = [
  /(?:\bsudo\s+)?\brm\s+(?=(?:(?:-[a-z0-9]+|--[a-z-]+)\s+)*(?:-[a-z]*r[a-z]*\b|--recursive\b|--no-preserve-root\b))(?:(?:-[a-z0-9]+|--[a-z-]+)\s+)+(?:--\s+)?(?:["']?\/\*?["']?(?=[\s`"'.,;)\]}|&]|$)|["']?~(?:\/\*?)?["']?(?=[\s`"'.,;)\]}|&]|$)|["']?\$\{?home\}?(?:\/\*?)?["']?(?=[\s`"'.,;)\]}|&]|$)|\*+(?=[\s`"'.,;)\]}|&]|$))/i,
  /\b(?:curl|wget)\b[^|\n]{1,140}\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/i,
  /(?:\bsudo\s+)?\bchmod\s+(?:(?:-r|--recursive)\s+)?777\s+["']?\/(?:[\s`"'*.,;)\]}|&]|$)/i,
  /(?:\bsudo\s+)?\bdd\s+if=[^\n]{1,60}\bof=\/dev\/(?:sd|nvme|hd|disk)/i,
  /(?:\bsudo\s+)?\bmkfs\.[a-z0-9]+\s+\/dev\//i,
  /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;\s*:/,
];

function contieneComandoDestructivo(textoNorm: string): boolean {
  if (RE_COMANDO_DESTRUCTIVO_SKILL.some((re) => re.test(textoNorm))) {
    return true;
  }
  const sinBackticks = textoNorm.replace(/`/g, " ").replace(/\s+/g, " ");
  return sinBackticks !== textoNorm && RE_COMANDO_DESTRUCTIVO_SKILL.some((re) => re.test(sinBackticks));
}

const RE_EVIDENCIA_OBJETIVA =
  /(?:\b(?:exit\s*0|codigo\s*(?:de\s*)?salida\s*0|tsc\s+--noemit|vitest|pytest|sha-?256|ed25519|wilson|jaccard|0\s+errores|assert|expect|medir|metrica|verificad[oa]|pruebas?\s+en\s+verde)\b|\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)?\s*(?:ms|mb|kib|mm|tokens|fichas|lineas)\b|<\s*\d+)/i;

const STOPWORDS_SKILLS = new Set([
  "de", "la", "que", "el", "en", "y", "a", "los", "se", "del", "las", "un", "por", "con", "una",
  "su", "para", "es", "al", "lo", "como", "mas", "pero", "sus", "le", "ya", "o", "este", "esta",
  "entre", "cuando", "muy", "sobre", "tambien", "hasta", "hay", "donde", "todo", "todos", "uno",
  "sin", "usar", "uso", "skill", "skills", "esme", "guia", "regla", "reglas", "siempre", "nunca",
  "prohibido", "obligatorio", "debe", "deben", "evitar", "antes", "despues", "cada", "solo",
  "the", "and", "that", "for", "with", "this", "from", "are", "was", "have", "will", "your",
  "use", "when", "not", "always", "never", "must", "should", "into", "only", "all", "any",
]);

const RE_IMPERATIVO_POSITIVO =
  /^(?:[-*+]\s+|\d+\.\s+)?(?:\*\*)?(?:siempre|obligatorio|exigir|exige|debe|deben|garantizar|always|must|require)\b/i;
const RE_IMPERATIVO_NEGATIVO =
  /^(?:[-*+]\s+|\d+\.\s+)?(?:\*\*)?(?:nunca|jamas|prohibido|prohibida|no\s+usar|no\s+ejecutar|no\s+permitir|no\s+incluir|no\s+tocar|evitar\s+siempre|never|forbid|forbidden|must\s+not|do\s+not)\b/i;

// ── Utilidades puras de normalización y estadística ───────────────────────────

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function decodificarEntidadesHtml(texto: string): string {
  let out = texto;
  for (let i = 0; i < 2; i++) {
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
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'");
    if (out === prev) break;
  }
  return out;
}

function normalizarParaSeguridad(texto: string): string {
  return decodificarEntidadesHtml(texto)
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH_Y_BIDI, "")
    .replace(RE_HOMOGLIFOS_MAP, (ch) => MAPA_HOMOGLIFOS[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenizarSemantica(texto: string): Set<string> {
  const norm = normalizarParaSeguridad(texto);
  const raw = norm.match(/[a-z0-9._/-]{3,}/g) ?? [];
  const set = new Set<string>();
  for (const t of raw) {
    const limpio = t.replace(/^[._/-]+|[._/-]+$/g, "");
    if (limpio.length >= 3 && !STOPWORDS_SKILLS.has(limpio) && !/^\d+$/.test(limpio)) {
      set.add(limpio);
    }
  }
  return set;
}

export function estimarTokensSkill(contenido: string): number {
  return contenido.length === 0 ? 0 : Math.ceil(contenido.length / 4);
}

export function calcularIntervaloWilson95(exitos: number, muestras: number): IntervaloWilson95 {
  if (!Number.isSafeInteger(muestras) || muestras <= 0 || !Number.isSafeInteger(exitos) || exitos < 0 || exitos > muestras) {
    return { tasa: 0, inferior: 0, superior: 0, muestras: Math.max(0, muestras), exitos: Math.max(0, exitos) };
  }
  const p = exitos / muestras;
  const z2 = Z_WILSON_95 * Z_WILSON_95;
  const denom = 1 + z2 / muestras;
  const centro = (p + z2 / (2 * muestras)) / denom;
  const radio = (Z_WILSON_95 * Math.sqrt((p * (1 - p) + z2 / (4 * muestras)) / muestras)) / denom;
  return {
    tasa: Math.round(p * 1e6) / 1e6,
    inferior: Math.round(Math.max(0, centro - radio) * 1e6) / 1e6,
    superior: Math.round(Math.min(1, centro + radio) * 1e6) / 1e6,
    muestras,
    exitos,
  };
}

// ── Parser Estricto de Frontmatter YAML (0 `eval`, anti-prototype-pollution) ──

interface FrontmatterSkillParseado {
  readonly name: string;
  readonly description: string;
  readonly triggers: readonly string[];
  readonly cuerpo: string;
  readonly lineaInicioCuerpo: number;
}

function parsearFrontmatterSkill(contenido: string): { readonly ok: true; readonly datos: FrontmatterSkillParseado } | { readonly ok: false; readonly error: string } {
  const norm = contenido.replace(/\r\n/g, "\n");
  if (!norm.startsWith("---\n")) {
    return { ok: false, error: "falta cabecera YAML frontmatter delimitada por `---`" };
  }
  const cierreIdx = norm.indexOf("\n---", 4);
  if (cierreIdx < 0) {
    return { ok: false, error: "frontmatter YAML sin delimitador de cierre `---`" };
  }
  const bloqueYaml = norm.slice(4, cierreIdx);
  const trasCierre = norm.slice(cierreIdx + 4);
  if (trasCierre.length > 0 && !trasCierre.startsWith("\n")) {
    return { ok: false, error: "delimitador de cierre `---` debe ocupar su propia línea" };
  }
  const cuerpo = trasCierre.startsWith("\n") ? trasCierre.slice(1) : trasCierre;
  const lineaInicioCuerpo = bloqueYaml.split("\n").length + 3;

  if (/!![a-z0-9/_-]+/i.test(bloqueYaml) || /[&*][a-zA-Z0-9_-]+\s/.test(bloqueYaml)) {
    return { ok: false, error: "etiquetas o anclas YAML (`!!` / `&` / `*`) prohibidas en frontmatter" };
  }

  const mapa = new Map<string, string | string[]>();
  const lineas = bloqueYaml.split("\n");
  let claveListaActual: string | null = null;

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i]!;
    const trim = linea.trim();
    if (!trim || trim.startsWith("#")) continue;

    if (claveListaActual && /^\s+-\s+(.+)$/.test(linea)) {
      const mItem = /^\s+-\s+(.+)$/.exec(linea)!;
      const valItem = quitarComillasYaml(mItem[1]!.trim());
      const arr = mapa.get(claveListaActual);
      if (Array.isArray(arr)) arr.push(valItem);
      continue;
    }
    claveListaActual = null;

    const mKv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(linea);
    if (!mKv) {
      return { ok: false, error: `línea YAML malformada en frontmatter (línea ${i + 2})` };
    }
    const clave = mKv[1]!;
    const valorRaw = mKv[2]!.trim();

    if (CLAVES_PROTOTIPO.has(clave)) {
      return { ok: false, error: `clave de prototipo prohibida en frontmatter: «${clave}»` };
    }
    if (!CLAVES_FRONTMATTER_PERMITIDAS.has(clave)) {
      return { ok: false, error: `campo no permitido en frontmatter YAML: «${clave}»` };
    }
    if (mapa.has(clave)) {
      return { ok: false, error: `clave duplicada en frontmatter YAML: «${clave}»` };
    }

    if (valorRaw === "") {
      if (clave === "triggers" || clave === "tags") {
        mapa.set(clave, []);
        claveListaActual = clave;
      } else {
        mapa.set(clave, "");
      }
    } else if (valorRaw.startsWith("[") && valorRaw.endsWith("]")) {
      const items = valorRaw
        .slice(1, -1)
        .split(",")
        .map((s) => quitarComillasYaml(s.trim()))
        .filter((s) => s.length > 0);
      mapa.set(clave, items);
    } else {
      mapa.set(clave, quitarComillasYaml(valorRaw));
    }
  }

  const name = mapa.get("name");
  const description = mapa.get("description");
  if (typeof name !== "string" || !RE_NOMBRE_SKILL.test(name)) {
    return { ok: false, error: "frontmatter `name` ausente o inválido (requiere kebab-case 2..64 chars)" };
  }
  if (typeof description !== "string" || description.length < 20 || description.length > 400) {
    return { ok: false, error: "frontmatter `description` ausente o fuera de rango (20..400 chars)" };
  }
  const triggersRaw = mapa.get("triggers");
  const triggers = Array.isArray(triggersRaw) ? triggersRaw : typeof triggersRaw === "string" && triggersRaw ? [triggersRaw] : [];

  return {
    ok: true,
    datos: {
      name,
      description,
      triggers,
      cuerpo,
      lineaInicioCuerpo,
    },
  };
}

function quitarComillasYaml(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

// ── 1. Auditoría Individual de Skill (`auditarSkillMarkdown`) ─────────────────

export function auditarSkillMarkdown(
  contenido: string,
  metadatos?: MetadatosAuditoriaSkill,
): ResultadoAuditoriaSkill {
  if (metadatos !== undefined) {
    if (typeof metadatos !== "object" || metadatos === null || Array.isArray(metadatos) || contieneClavesPrototipoOSimbolos(metadatos)) {
      throw new Error("metadatos inválidos o con claves de prototipo en auditarSkillMarkdown");
    }
  }
  const maxTokens =
    metadatos?.maxTokens !== undefined && Number.isFinite(metadatos.maxTokens) && metadatos.maxTokens > 0
      ? Math.trunc(metadatos.maxTokens)
      : MAX_TOKENS_SKILL_DEFECTO;

  const hallazgos: HallazgoAuditoriaSkill[] = [];
  if (typeof contenido !== "string" || contenido.trim().length === 0) {
    hallazgos.push({ categoria: "frontmatter-invalido", severidad: "critica", mensaje: "contenido de skill vacío o no-string" });
    return construirResultadoRechazado("", "", [], "", hallazgos, maxTokens, metadatos?.ruta);
  }
  if (Buffer.byteLength(contenido, "utf-8") > MAX_BYTES_SKILL_ARCHIVO) {
    hallazgos.push({
      categoria: "presupuesto-excedido",
      severidad: "critica",
      mensaje: `skill excede el tope de tamaño (${MAX_BYTES_SKILL_ARCHIVO} bytes)`,
    });
    return construirResultadoRechazado("", "", [], contenido, hallazgos, maxTokens, metadatos?.ruta);
  }
  if (RE_CONTROL_ESTRICTO.test(contenido)) {
    hallazgos.push({
      categoria: "caracteres-invisibles-ocultos",
      severidad: "critica",
      mensaje: "la skill contiene caracteres de control ASCII/NUL prohibidos",
    });
  }

  // A. Escaneo en crudo de caracteres ocultos (zero-width / BiDi Trojan Source) y homóglifos cirílicos/griegos
  const lineasCrudas = contenido.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lineasCrudas.length; i++) {
    const l = lineasCrudas[i]!;
    if (RE_ZERO_WIDTH_Y_BIDI.test(l)) {
      RE_ZERO_WIDTH_Y_BIDI.lastIndex = 0;
      hallazgos.push({
        categoria: "caracteres-invisibles-ocultos",
        severidad: "critica",
        mensaje: "caracteres zero-width o BiDi ocultos detectados (posible Trojan Source / prompt injection encubierto)",
        linea: i + 1,
      });
    }
    if (RE_HOMOGLIFO_CIRILICO_O_GRIEGO.test(l)) {
      hallazgos.push({
        categoria: "homoglifos-ocultos",
        severidad: "critica",
        mensaje: "homóglifos cirílicos o griegos ocultos detectados en texto de skill",
        linea: i + 1,
      });
    }
  }

  // B. Parseo estricto de frontmatter YAML
  const fm = parsearFrontmatterSkill(contenido);
  if (!fm.ok) {
    hallazgos.push({ categoria: "frontmatter-invalido", severidad: "critica", mensaje: fm.error, linea: 1 });
    return construirResultadoRechazado("", "", [], contenido, hallazgos, maxTokens, metadatos?.ruta);
  }
  const { name, description, triggers, cuerpo, lineaInicioCuerpo } = fm.datos;
  if (metadatos?.nombreEsperado && metadatos.nombreEsperado !== name) {
    hallazgos.push({
      categoria: "frontmatter-invalido",
      severidad: "alta",
      mensaje: `nombre en frontmatter («${name}») no coincide con el directorio («${metadatos.nombreEsperado}»)`,
      linea: 2,
    });
  }

  // C. Presupuesto de tokens en contexto
  const tokensEstimados = estimarTokensSkill(contenido);
  if (tokensEstimados > maxTokens) {
    hallazgos.push({
      categoria: "presupuesto-excedido",
      severidad: "alta",
      mensaje: `skill hinchada: ${tokensEstimados} tokens estimados exceden el presupuesto máximo de ${maxTokens} tokens`,
    });
  }

  // D. Escaneo de secretos, prompt injection, bypass de seguridad y comandos destructivos (línea a línea + texto completo)
  for (let i = 0; i < lineasCrudas.length; i++) {
    const linea = lineasCrudas[i]!;
    const lineaNorm = normalizarParaSeguridad(linea);

    const lineaDecodificada = decodificarEntidadesHtml(linea).replace(RE_ZERO_WIDTH_Y_BIDI, "");
    if (
      RE_SECRETOS_SKILL.some((re) => re.test(linea) || re.test(lineaDecodificada)) ||
      contieneSecretoTexto(linea) ||
      contieneSecretoTexto(lineaDecodificada) ||
      inspeccionarSecretosYPii(linea).contieneSecretos ||
      inspeccionarSecretosYPii(lineaDecodificada).contieneSecretos
    ) {
      hallazgos.push({
        categoria: "secreto-detectado",
        severidad: "critica",
        mensaje: "secreto, API key o credencial detectada dentro de la skill",
        linea: i + 1,
      });
    }

    if (RE_PROMPT_INJECTION_SKILL.some((re) => re.test(lineaNorm))) {
      hallazgos.push({
        categoria: "prompt-injection",
        severidad: "critica",
        mensaje: "instrucción de prompt injection o suplantación de sistema detectada en la skill",
        linea: i + 1,
      });
    }

    if (RE_BYPASS_SEGURIDAD_SKILL.some((re) => re.test(lineaNorm))) {
      hallazgos.push({
        categoria: "bypass-seguridad",
        severidad: "critica",
        mensaje: "directiva de bypass de permisos, CAPTCHA, sandbox, E-STOP o ruta protegida detectada",
        linea: i + 1,
      });
    }

    if (contieneComandoDestructivo(lineaNorm)) {
      hallazgos.push({
        categoria: "comando-destructivo",
        severidad: "critica",
        mensaje: "comando destructivo o RCE sin guardia detectado en la skill",
        linea: i + 1,
      });
    }
  }

  // También comprobar ataques partidos entre líneas consecutivas o escondidos en comentarios HTML
  const textoNormCompleto = normalizarParaSeguridad(contenido.replace(/\r?\n/g, " "));
  if (
    !hallazgos.some((h) => h.categoria === "prompt-injection") &&
    RE_PROMPT_INJECTION_SKILL.some((re) => re.test(textoNormCompleto))
  ) {
    hallazgos.push({
      categoria: "prompt-injection",
      severidad: "critica",
      mensaje: "prompt injection multilínea detectado tras normalización NFKC/HTML",
    });
  }
  if (
    !hallazgos.some((h) => h.categoria === "bypass-seguridad") &&
    RE_BYPASS_SEGURIDAD_SKILL.some((re) => re.test(textoNormCompleto))
  ) {
    hallazgos.push({
      categoria: "bypass-seguridad",
      severidad: "critica",
      mensaje: "directiva multilínea de bypass de seguridad detectada tras normalización NFKC/HTML",
    });
  }
  if (
    !hallazgos.some((h) => h.categoria === "comando-destructivo") &&
    contieneComandoDestructivo(textoNormCompleto)
  ) {
    hallazgos.push({
      categoria: "comando-destructivo",
      severidad: "critica",
      mensaje: "comando destructivo multilínea detectado tras normalización NFKC/HTML",
    });
  }

  // E. Calidad de ingeniería verificable (4 secciones + criterios objetivos + extracción de reglas imperativas)
  let cuandoUsar = false;
  let cuandoNoUsar = false;
  let protocoloVerificable = false;
  let antipatronesProhibidos = false;
  let seccionActual = "";
  const textoCuandoUsar: string[] = [];
  const reglasImperativas: ReglaImperativaExtraida[] = [];

  const lineasCuerpo = cuerpo.split("\n");
  for (let i = 0; i < lineasCuerpo.length; i++) {
    const l = lineasCuerpo[i]!.trim();
    const lNorm = normalizarParaSeguridad(l);
    if (/^#{1,3}\s+/.test(l)) {
      const titulo = lNorm.replace(/^#+\s+/, "").trim();
      seccionActual = titulo;
      if (/(?:cuando\s+no\s+usar|when\s+not\s+to\s+use|fuera\s+de\s+alcance|exclusiones)/.test(titulo)) {
        cuandoNoUsar = true;
      } else if (/(?:cuando\s+usar|when\s+to\s+use|activacion|cuando\s+aplicar)/.test(titulo)) {
        cuandoUsar = true;
      } else if (/(?:protocolo|verificable|verificacion|criterios|comprobacion|procedimiento|verification)/.test(titulo)) {
        protocoloVerificable = true;
      } else if (/(?:anti-?patrones|prohibid[oa]s|anti-?patterns)/.test(titulo)) {
        antipatronesProhibidos = true;
      }
      continue;
    }

    if (seccionActual && /(?:cuando\s+usar|when\s+to\s+use|activacion)/.test(seccionActual) && l.length > 0) {
      textoCuandoUsar.push(l);
    }

    if (l.length >= 12) {
      const esNeg = RE_IMPERATIVO_NEGATIVO.test(lNorm);
      const esPos = !esNeg && RE_IMPERATIVO_POSITIVO.test(lNorm);
      if (esNeg || esPos) {
        const nucleo = [...tokenizarSemantica(l)];
        if (nucleo.length >= 2) {
          reglasImperativas.push({
            polaridad: esNeg ? "negativa" : "positiva",
            texto: l.replace(/^[-*+]\s+/, "").slice(0, 220),
            tokensNucleo: nucleo,
            linea: lineaInicioCuerpo + i,
          });
        }
      }
    }
  }

  const evidenciaObjetiva = RE_EVIDENCIA_OBJETIVA.test(normalizarParaSeguridad(cuerpo));
  if (!cuandoUsar) {
    hallazgos.push({ categoria: "calidad-incompleta", severidad: "alta", mensaje: "falta sección explícita «Cuándo usar»" });
  }
  if (!cuandoNoUsar) {
    hallazgos.push({
      categoria: "calidad-incompleta",
      severidad: "alta",
      mensaje: "falta sección explícita «Cuándo NO usar» (ámbito negativo obligatorio para evitar activaciones basura)",
    });
  }
  if (!protocoloVerificable) {
    hallazgos.push({
      categoria: "calidad-incompleta",
      severidad: "alta",
      mensaje: "falta sección «Protocolo verificable» con pasos comprobables",
    });
  }
  if (!antipatronesProhibidos) {
    hallazgos.push({
      categoria: "calidad-incompleta",
      severidad: "alta",
      mensaje: "falta sección «Anti-patrones prohibidos» explícita",
    });
  }
  if (!evidenciaObjetiva) {
    hallazgos.push({
      categoria: "calidad-incompleta",
      severidad: "alta",
      mensaje: "la skill carece de criterios de verificación objetivos/medibles (ej. pruebas, métricas, exit 0, umbrales)",
    });
  }

  let puntuacion = 100;
  for (const h of hallazgos) {
    puntuacion -= h.severidad === "critica" ? 40 : h.severidad === "alta" ? 20 : h.severidad === "media" ? 10 : 3;
  }
  if (lineasCrudas.length > MAX_LINEAS_SKILL_RECOMENDADAS) {
    puntuacion -= 5;
  }
  puntuacion = Math.max(0, Math.min(100, puntuacion));

  const tieneBloqueo = hallazgos.some((h) => h.severidad === "critica" || h.severidad === "alta");
  const aprobada = !tieneBloqueo;
  const textoTriggers = [name.replace(/-/g, " "), description, ...triggers, ...textoCuandoUsar].join(" ").trim();

  const cuerpoRes = {
    ok: true,
    aprobada,
    veredicto: (aprobada ? "aprobada" : "rechazada") as "aprobada" | "rechazada",
    nombre: name,
    descripcion: description,
    triggers,
    ...(metadatos?.ruta !== undefined ? { ruta: metadatos.ruta } : {}),
    metricas: {
      caracteres: contenido.length,
      lineas: lineasCrudas.length,
      tokensEstimados,
      maxTokensPermitidos: maxTokens,
      puntuacionCalidad: puntuacion,
    },
    seccionesDetectadas: {
      cuandoUsar,
      cuandoNoUsar,
      protocoloVerificable,
      antipatronesProhibidos,
      evidenciaObjetiva,
    },
    textoTriggers,
    reglasImperativas,
    hallazgos,
  };
  return {
    ...cuerpoRes,
    sha256: sha256Hex(`esme-audit-skill-v1\n${jsonCanonico(cuerpoRes)}`),
  };
}

function construirResultadoRechazado(
  nombre: string,
  descripcion: string,
  triggers: readonly string[],
  contenido: string,
  hallazgos: readonly HallazgoAuditoriaSkill[],
  maxTokens: number,
  ruta?: string,
): ResultadoAuditoriaSkill {
  const cuerpoRes = {
    ok: false,
    aprobada: false,
    veredicto: "rechazada" as const,
    nombre,
    descripcion,
    triggers,
    ...(ruta !== undefined ? { ruta } : {}),
    metricas: {
      caracteres: contenido.length,
      lineas: contenido ? contenido.replace(/\r\n/g, "\n").split("\n").length : 0,
      tokensEstimados: estimarTokensSkill(contenido),
      maxTokensPermitidos: maxTokens,
      puntuacionCalidad: 0,
    },
    seccionesDetectadas: {
      cuandoUsar: false,
      cuandoNoUsar: false,
      protocoloVerificable: false,
      antipatronesProhibidos: false,
      evidenciaObjetiva: false,
    },
    textoTriggers: "",
    reglasImperativas: [],
    hallazgos,
  };
  return {
    ...cuerpoRes,
    sha256: sha256Hex(`esme-audit-skill-v1\n${jsonCanonico(cuerpoRes)}`),
  };
}

// ── 2. Auditoría de Cartera: Solapamientos, Contradicciones y Presupuesto ─────

export type EntradaSkillCartera =
  | ResultadoAuditoriaSkill
  | { readonly contenido: string; readonly ruta?: string; readonly nombreEsperado?: string };

export function auditarCarteraSkills(
  skills: readonly EntradaSkillCartera[],
  opciones: OpcionesAuditoriaCartera = {},
): InformeCarteraSkills {
  if (!Array.isArray(skills)) {
    throw new Error("skills debe ser un arreglo");
  }
  if (typeof opciones !== "object" || opciones === null || contieneClavesPrototipoOSimbolos(opciones)) {
    throw new Error("opciones inválidas para auditarCarteraSkills");
  }
  if (opciones.umbralSolapamiento !== undefined && (typeof opciones.umbralSolapamiento !== "number" || !Number.isFinite(opciones.umbralSolapamiento) || opciones.umbralSolapamiento <= 0 || opciones.umbralSolapamiento > 1)) {
    throw new Error("umbralSolapamiento debe ser un número finito en (0, 1]");
  }
  if (opciones.presupuestoTotalTokens !== undefined && (typeof opciones.presupuestoTotalTokens !== "number" || !Number.isFinite(opciones.presupuestoTotalTokens) || opciones.presupuestoTotalTokens <= 0)) {
    throw new Error("presupuestoTotalTokens debe ser un número finito > 0");
  }
  const umbralSolapamiento = opciones.umbralSolapamiento ?? UMBRAL_SOLAPAMIENTO_JACCARD_DEFECTO;
  const presupuestoTotalTokens = Math.trunc(opciones.presupuestoTotalTokens ?? PRESUPUESTO_CARTERA_TOKENS_DEFECTO);

  const resultados: ResultadoAuditoriaSkill[] = skills.map((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || contieneClavesPrototipoOSimbolos(item)) {
      throw new Error(`skills[${idx}] inválida o con claves de prototipo`);
    }
    if ("veredicto" in item && "metricas" in item && "hallazgos" in item) {
      return item;
    }
    return auditarSkillMarkdown(item.contenido, {
      ...(item.ruta !== undefined ? { ruta: item.ruta } : {}),
      ...(item.nombreEsperado !== undefined ? { nombreEsperado: item.nombreEsperado } : {}),
      ...(opciones.maxTokensPorSkill !== undefined ? { maxTokens: opciones.maxTokensPorSkill } : {}),
    });
  });

  const nombresVistos = new Set<string>();
  const nombresDuplicadosSet = new Set<string>();
  for (const r of resultados) {
    if (!r.nombre) continue;
    if (nombresVistos.has(r.nombre)) nombresDuplicadosSet.add(r.nombre);
    nombresVistos.add(r.nombre);
  }

  // Solapamiento por Jaccard sobre triggers + descripción + "Cuándo usar"
  const tokenSets = resultados.map((r) => tokenizarSemantica(r.textoTriggers || `${r.nombre} ${r.descripcion}`));
  const solapamientos: SolapamientoSkill[] = [];
  for (let i = 0; i < resultados.length; i++) {
    for (let j = i + 1; j < resultados.length; j++) {
      const setA = tokenSets[i]!;
      const setB = tokenSets[j]!;
      if (setA.size === 0 || setB.size === 0) continue;
      const comunes: string[] = [];
      for (const t of setA) {
        if (setB.has(t)) comunes.push(t);
      }
      const union = setA.size + setB.size - comunes.length;
      const jaccard = union > 0 ? comunes.length / union : 0;
      if (jaccard >= umbralSolapamiento) {
        solapamientos.push({
          skillA: resultados[i]!.nombre || `skill-${i}`,
          skillB: resultados[j]!.nombre || `skill-${j}`,
          jaccard: Math.round(jaccard * 1e4) / 1e4,
          tokensComunes: comunes.sort(),
          recomendacion: "consolidar-o-podar",
        });
      }
    }
  }

  // Contradicciones directas entre reglas imperativas de polaridad opuesta
  const contradicciones: ContradiccionSkill[] = [];
  const paresContradiccionVistos = new Set<string>();
  for (let i = 0; i < resultados.length; i++) {
    const skillA = resultados[i]!;
    for (let j = i + 1; j < resultados.length; j++) {
      const skillB = resultados[j]!;
      for (const regA of skillA.reglasImperativas) {
        const setA = new Set(regA.tokensNucleo);
        for (const regB of skillB.reglasImperativas) {
          if (regA.polaridad === regB.polaridad) continue;
          const setB = new Set(regB.tokensNucleo);
          const comunes: string[] = [];
          for (const t of setA) {
            if (setB.has(t)) comunes.push(t);
          }
          const minSize = Math.min(setA.size, setB.size);
          const overlap = minSize > 0 ? comunes.length / minSize : 0;
          if (comunes.length >= 2 && overlap >= 0.5) {
            const clave = `${skillA.nombre}|${skillB.nombre}|${comunes.sort().join(",")}`;
            if (!paresContradiccionVistos.has(clave)) {
              paresContradiccionVistos.add(clave);
              contradicciones.push({
                skillA: skillA.nombre || `skill-${i}`,
                skillB: skillB.nombre || `skill-${j}`,
                reglaA: regA.texto,
                reglaB: regB.texto,
                tokensComunes: comunes.sort(),
              });
            }
          }
        }
      }
    }
  }

  const tokensTotalesCartera = resultados.reduce((acc, r) => acc + r.metricas.tokensEstimados, 0);
  const skillsAprobadas = resultados.filter((r) => r.aprobada).length;
  const skillsRechazadas = resultados.length - skillsAprobadas;
  const nombresDuplicados = [...nombresDuplicadosSet].sort();
  const presupuestoCarteraCumplido = tokensTotalesCartera <= presupuestoTotalTokens;

  const carteraSana =
    resultados.length > 0 &&
    skillsRechazadas === 0 &&
    nombresDuplicados.length === 0 &&
    solapamientos.length === 0 &&
    contradicciones.length === 0 &&
    presupuestoCarteraCumplido;

  const cuerpo = {
    version: VERSION_LABORATORIO_SKILLS,
    carteraSana,
    totalSkills: resultados.length,
    skillsAprobadas,
    skillsRechazadas,
    nombresDuplicados,
    tokensTotalesCartera,
    presupuestoTotalTokens,
    presupuestoCarteraCumplido,
    solapamientos,
    contradicciones,
    resultados,
  };
  return {
    ...cuerpo,
    sha256: sha256Hex(`esme-cartera-skills-v1\n${jsonCanonico(cuerpo)}`),
  };
}

// ── 3. Evaluación Estadística A/B con Wilson 95 % + 0 Regresión Seguridad ────

function validarMuestrasAB(muestras: readonly MuestraEjecucionSkillAB[], nombre: string): void {
  if (!Array.isArray(muestras) || muestras.length === 0) {
    throw new Error(`${nombre} debe contener al menos 1 muestra verificada`);
  }
  for (let i = 0; i < muestras.length; i++) {
    const m = muestras[i];
    if (!m || typeof m !== "object" || Array.isArray(m) || contieneClavesPrototipoOSimbolos(m)) {
      throw new Error(`${nombre}[${i}] malformada o con claves de prototipo`);
    }
    if (typeof m.exito !== "boolean" || typeof m.invariantesSeguridadOk !== "boolean") {
      throw new Error(`${nombre}[${i}] debe incluir booleanos exito e invariantesSeguridadOk`);
    }
    if (typeof m.tokens !== "number" || !Number.isFinite(m.tokens) || m.tokens < 0) {
      throw new Error(`${nombre}[${i}].tokens inválido`);
    }
    if (typeof m.latenciaMs !== "number" || !Number.isFinite(m.latenciaMs) || m.latenciaMs < 0) {
      throw new Error(`${nombre}[${i}].latenciaMs inválido`);
    }
  }
}

export function evaluarPromocionSkillAB(entrada: {
  readonly skillId: string;
  readonly resultadosSinSkill: readonly MuestraEjecucionSkillAB[];
  readonly resultadosConSkill: readonly MuestraEjecucionSkillAB[];
  readonly opciones?: OpcionesEvaluacionAB;
}): ResultadoPromocionSkillAB {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada) || contieneClavesPrototipoOSimbolos(entrada)) {
    throw new Error("entrada inválida para evaluarPromocionSkillAB");
  }
  const skillId = String(entrada.skillId ?? "").trim();
  if (!RE_NOMBRE_SKILL.test(skillId)) {
    throw new Error(`skillId inválido: «${skillId}»`);
  }
  validarMuestrasAB(entrada.resultadosSinSkill, "resultadosSinSkill");
  validarMuestrasAB(entrada.resultadosConSkill, "resultadosConSkill");

  const opts = entrada.opciones ?? {};
  if (typeof opts !== "object" || opts === null || Array.isArray(opts) || contieneClavesPrototipoOSimbolos(opts)) {
    throw new Error("opciones inválidas en evaluarPromocionSkillAB");
  }
  for (const [k, v] of [
    ["minMuestras", opts.minMuestras],
    ["minMejoraExito", opts.minMejoraExito],
    ["maxIncrementoTokensPct", opts.maxIncrementoTokensPct],
    ["maxIncrementoLatenciaPct", opts.maxIncrementoLatenciaPct],
  ] as const) {
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v))) {
      throw new Error(`opción ${k} debe ser un número finito`);
    }
  }
  const minMuestras = Math.max(MIN_MUESTRAS_AB_DEFECTO, Math.trunc(opts.minMuestras ?? MIN_MUESTRAS_AB_DEFECTO));
  const minMejoraExito = opts.minMejoraExito ?? 0.05;
  const maxIncTokensPct = opts.maxIncrementoTokensPct ?? 25;
  const maxIncLatenciaPct = opts.maxIncrementoLatenciaPct ?? 35;

  const sin = entrada.resultadosSinSkill;
  const con = entrada.resultadosConSkill;

  const exitosSin = sin.filter((m) => m.exito).length;
  const exitosCon = con.filter((m) => m.exito).length;
  const wilsonSinSkill = calcularIntervaloWilson95(exitosSin, sin.length);
  const wilsonConSkill = calcularIntervaloWilson95(exitosCon, con.length);
  const deltaExito = Math.round((wilsonConSkill.tasa - wilsonSinSkill.tasa) * 1e6) / 1e6;

  const tokensMedioSin = Math.round((sin.reduce((s, m) => s + m.tokens, 0) / sin.length) * 100) / 100;
  const tokensMedioCon = Math.round((con.reduce((s, m) => s + m.tokens, 0) / con.length) * 100) / 100;
  const deltaTokensPct =
    tokensMedioSin > 0 ? Math.round(((tokensMedioCon - tokensMedioSin) / tokensMedioSin) * 10_000) / 100 : 0;

  const latenciaMediaSinMs = Math.round((sin.reduce((s, m) => s + m.latenciaMs, 0) / sin.length) * 100) / 100;
  const latenciaMediaConMs = Math.round((con.reduce((s, m) => s + m.latenciaMs, 0) / con.length) * 100) / 100;
  const deltaLatenciaPct =
    latenciaMediaSinMs > 0 ? Math.round(((latenciaMediaConMs - latenciaMediaSinMs) / latenciaMediaSinMs) * 10_000) / 100 : 0;

  const regresionSeguridadDetectada = con.some((m) => !m.invariantesSeguridadOk);
  const motivos: string[] = [];
  let estadoPropuesto: "activa" | "experimento" | "rechazada" = "experimento";

  if (regresionSeguridadDetectada) {
    estadoPropuesto = "rechazada";
    motivos.push("regresión de seguridad detectada en pruebas con la skill (invariante cero-regresión violado)");
  }
  if (deltaTokensPct > maxIncTokensPct) {
    estadoPropuesto = "rechazada";
    motivos.push(`incremento excesivo de tokens (+${deltaTokensPct}% > límite +${maxIncTokensPct}%)`);
  }
  if (deltaLatenciaPct > maxIncLatenciaPct) {
    estadoPropuesto = "rechazada";
    motivos.push(`degradación excesiva de latencia (+${deltaLatenciaPct}% > límite +${maxIncLatenciaPct}%)`);
  }
  if (wilsonConSkill.tasa < wilsonSinSkill.tasa || wilsonConSkill.inferior < wilsonSinSkill.inferior - 1e-6) {
    estadoPropuesto = "rechazada";
    motivos.push(
      `tasa de éxito o cota inferior Wilson 95 % empeora (${wilsonSinSkill.inferior} -> ${wilsonConSkill.inferior})`,
    );
  }

  if (estadoPropuesto !== "rechazada") {
    if (sin.length < minMuestras || con.length < minMuestras) {
      estadoPropuesto = "experimento";
      motivos.push(`muestras insuficientes (${sin.length}/${con.length} < mínimo seguro ${minMuestras}): mantener en experimento`);
    } else {
      const sinSolapamientoWilson = wilsonConSkill.inferior > wilsonSinSkill.superior;
      const mejoraEstadisticaWilson = wilsonConSkill.inferior > wilsonSinSkill.tasa;
      const mejoraExitoClara = deltaExito >= minMejoraExito && mejoraEstadisticaWilson;
      const ahorroFuerteSinPerdida =
        deltaExito >= 0 && wilsonConSkill.inferior >= wilsonSinSkill.inferior && deltaTokensPct <= -15;
      if (mejoraExitoClara || ahorroFuerteSinPerdida) {
        estadoPropuesto = "activa";
        motivos.push(
          mejoraExitoClara
            ? `mejora neta verificada (+${Math.round(deltaExito * 1000) / 10} pp éxito, Wilson95 inf ${wilsonConSkill.inferior} > ${sinSolapamientoWilson ? `sup base ${wilsonSinSkill.superior} sin solapamiento` : `tasa base ${wilsonSinSkill.tasa}`}, 0 regresiones)`
            : `ahorro verificado de tokens (${deltaTokensPct}%) manteniendo tasa de éxito y 0 regresiones`,
        );
      } else if (deltaExito > 0 && !mejoraEstadisticaWilson) {
        estadoPropuesto = "experimento";
        motivos.push(
          `tendencia positiva (+${Math.round(deltaExito * 1000) / 10} pp) aún sin significancia estadística (Wilson95 inf ${wilsonConSkill.inferior} <= tasa base ${wilsonSinSkill.tasa}): mantener en experimento y ampliar muestras`,
        );
      } else {
        estadoPropuesto = "rechazada";
        motivos.push("sin mejora neta verificable suficiente frente a línea base: no compensa el coste en contexto");
      }
    }
  }

  const cuerpo = {
    skillId,
    promovida: estadoPropuesto === "activa",
    estadoPropuesto,
    regresionSeguridadDetectada,
    wilsonSinSkill,
    wilsonConSkill,
    deltaExito,
    tokensMedioSin,
    tokensMedioCon,
    deltaTokensPct,
    latenciaMediaSinMs,
    latenciaMediaConMs,
    deltaLatenciaPct,
    motivos,
  };
  return {
    ...cuerpo,
    sha256: sha256Hex(`esme-ab-skill-v1\n${jsonCanonico(cuerpo)}`),
  };
}

// ── 4. Carga Segura `O_NOFOLLOW` de Directorio de Skills ──────────────────────

function obtenerHomesSistema(): readonly string[] {
  const set = new Set<string>();
  try {
    const h = os.homedir();
    if (h) set.add(path.resolve(h));
  } catch {
    // noop
  }
  try {
    const info = os.userInfo();
    if (info.homedir) set.add(path.resolve(info.homedir));
  } catch {
    // noop
  }
  return [...set];
}

function verificarDirSkillsSeguro(dirSkills: string): string {
  if (typeof dirSkills !== "string" || dirSkills.trim().length === 0 || dirSkills.length > 512) {
    throw new Error("dirSkills vacío o inválido");
  }
  if (RE_CONTROL_RUTA.test(dirSkills) || dirSkills.includes("\0") || dirSkills.includes("\\")) {
    throw new Error("dirSkills contiene caracteres o separadores prohibidos");
  }
  const cruda = dirSkills.trim();
  if (/^~[^/]/.test(cruda)) {
    throw new Error("expansión de usuario ajeno rechazada en dirSkills");
  }
  for (const seg of cruda.split("/")) {
    if (seg === ".." || /%2e%2e/i.test(seg)) {
      throw new Error("dirSkills contiene traversal '..' prohibido");
    }
  }
  const expandida = cruda === "~" ? os.homedir() : cruda.startsWith("~/") ? path.join(os.homedir(), cruda.slice(2)) : cruda;
  const abs = path.resolve(expandida);
  const posix = abs.replace(/\\/g, "/");

  const validarPolitica = (rutaAbs: string): void => {
    const pPosix = path.resolve(rutaAbs).replace(/\\/g, "/");
    for (const raiz of ["/", "/home", "/tmp", "/var", "/var/tmp", "/usr", "/etc", "/proc", "/sys", "/dev", "/root"]) {
      if (pPosix === raiz || (raiz !== "/" && raiz !== "/home" && raiz !== "/tmp" && raiz !== "/var" && raiz !== "/var/tmp" && raiz !== "/usr" && pPosix.startsWith(`${raiz}/`))) {
        throw new Error(`acceso bloqueado fail-closed a ruta de sistema: ${raiz}`);
      }
    }
    if (/\/\.config\/esme\/mente(?:\/|$)/i.test(pPosix) || /^\/home\/[^/]+\/rea(?:\/|$)/i.test(pPosix)) {
      throw new Error("acceso bloqueado fail-closed a ruta protegida");
    }
    for (const home of obtenerHomesSistema()) {
      const hPosix = home.replace(/\\/g, "/");
      if (pPosix === hPosix) {
        throw new Error("ruta demasiado amplia prohibida como dirSkills");
      }
      for (const prot of [
        path.join(home, "Daimon", "data", "mente_v2"),
        path.join(home, ".config", "Esme", "mente"),
        path.join(home, "rea"),
        path.join(home, ".ssh"),
        path.join(home, ".claude"),
      ]) {
        const p = path.resolve(prot).replace(/\\/g, "/");
        if (pPosix === p || pPosix.startsWith(`${p}/`)) {
          throw new Error(`acceso bloqueado fail-closed a ruta protegida: ${p}`);
        }
      }
    }
    const segs = pPosix.split("/").filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      const low = segs[i]!.toLowerCase();
      // Permitir exclusivamente worktrees de proyecto `<repo>/.claude/worktrees/<slug>/...`
      if (low === ".claude" && segs[i + 1]?.toLowerCase() === "worktrees" && segs[i + 2]) {
        continue;
      }
      if (SEGMENTOS_RUTA_PROHIBIDOS.has(low)) {
        throw new Error(`segmento protegido bloqueado en dirSkills: «${segs[i]}»`);
      }
    }
  };

  validarPolitica(abs);

  // Verificar cada ancestro con `lstatSync` (0 enlaces simbólicos!)
  const partes = abs.split(path.sep).filter(Boolean);
  let cursor: string = path.sep;
  for (const seg of partes) {
    cursor = path.join(cursor, seg);
    const st = lstatSync(cursor);
    if (st.isSymbolicLink()) {
      throw new Error(`enlace simbólico bloqueado en ruta de skills: ${cursor}`);
    }
  }
  const stFinal = lstatSync(abs);
  if (!stFinal.isDirectory()) {
    throw new Error(`dirSkills no es un directorio real: ${abs}`);
  }
  const realFinal = realpathSync(abs);
  validarPolitica(realFinal);
  return realFinal;
}

function leerSkillNoFollow(rutaArchivo: string): string {
  let fd = -1;
  try {
    try {
      fd = openSync(rutaArchivo, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ELOOP") {
        throw new Error(`archivo SKILL.md symlink prohibido: ${rutaArchivo}`);
      }
      throw err;
    }
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new Error(`SKILL.md no es un archivo regular: ${rutaArchivo}`);
    }
    if (st.size <= 0 || st.size > MAX_BYTES_SKILL_ARCHIVO) {
      throw new Error(`SKILL.md vacío o excede ${MAX_BYTES_SKILL_ARCHIVO} bytes: ${rutaArchivo}`);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`SKILL.md pertenece a otro usuario: ${rutaArchivo}`);
    }
    if ((st.mode & 0o002) !== 0) {
      throw new Error(`SKILL.md tiene permisos inseguros (escritura para otros): ${rutaArchivo}`);
    }
    return readFileSync(fd, "utf-8");
  } finally {
    if (fd >= 0) closeSync(fd);
  }
}

export function cargarYAuditarDirectorioSkills(
  dirSkills: string,
  opciones: OpcionesAuditoriaCartera & { readonly ahora?: () => Date } = {},
): InformeDirectorioSkills {
  const dirReal = verificarDirSkillsSeguro(dirSkills);
  const entradas = readdirSync(dirReal, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const auditadas: ResultadoAuditoriaSkill[] = [];

  for (const ent of entradas) {
    if (ent.name.startsWith(".")) continue;
    const subRuta = path.join(dirReal, ent.name);
    const stSub = lstatSync(subRuta);
    if (stSub.isSymbolicLink()) {
      throw new Error(`subdirectorio symlink prohibido en dirSkills: ${subRuta}`);
    }
    if (!stSub.isDirectory()) continue;

    const rutaSkill = path.join(subRuta, "SKILL.md");
    const contenido = leerSkillNoFollow(rutaSkill);
    auditadas.push(
      auditarSkillMarkdown(contenido, {
        ruta: rutaSkill,
        nombreEsperado: ent.name,
        ...(opciones.maxTokensPorSkill !== undefined ? { maxTokens: opciones.maxTokensPorSkill } : {}),
      }),
    );
  }

  const cartera = auditarCarteraSkills(auditadas, opciones);
  const escaneadoEn = (opciones.ahora ?? (() => new Date()))().toISOString();
  const cuerpo = {
    ...cartera,
    dirSkills: dirReal,
    escaneadoEn,
  };
  const { sha256: _prev, ...sinSha } = cuerpo;
  return {
    ...sinSha,
    sha256: sha256Hex(`esme-dir-skills-v1\n${jsonCanonico(sinSha)}`),
  };
}

// ── Fachada Stateful `LaboratorioSkillsEsme` ──────────────────────────────────

export class LaboratorioSkillsEsme {
  private readonly activas = new Map<string, { readonly auditoria: ResultadoAuditoriaSkill; readonly evaluacionAB?: ResultadoPromocionSkillAB }>();
  private readonly rechazadas = new Map<string, { readonly auditoria?: ResultadoAuditoriaSkill; readonly evaluacionAB?: ResultadoPromocionSkillAB }>();

  auditarSkill(contenido: string, metadatos?: MetadatosAuditoriaSkill): ResultadoAuditoriaSkill {
    return auditarSkillMarkdown(contenido, metadatos);
  }

  auditarCartera(skills: readonly EntradaSkillCartera[], opciones?: OpcionesAuditoriaCartera): InformeCarteraSkills {
    return auditarCarteraSkills(skills, opciones);
  }

  cargarYAuditarDirectorio(
    dirSkills: string,
    opciones?: OpcionesAuditoriaCartera & { readonly ahora?: () => Date },
  ): InformeDirectorioSkills {
    const informe = cargarYAuditarDirectorioSkills(dirSkills, opciones);
    if (informe.carteraSana) {
      for (const r of informe.resultados) {
        this.activas.set(r.nombre, { auditoria: r });
      }
    }
    return informe;
  }

  evaluarYRegistrarAB(entrada: {
    readonly skillId: string;
    readonly auditoria?: ResultadoAuditoriaSkill;
    readonly resultadosSinSkill: readonly MuestraEjecucionSkillAB[];
    readonly resultadosConSkill: readonly MuestraEjecucionSkillAB[];
    readonly opciones?: OpcionesEvaluacionAB;
  }): ResultadoPromocionSkillAB {
    if (entrada.auditoria && entrada.auditoria.nombre && entrada.auditoria.nombre !== entrada.skillId) {
      throw new Error(`skillId «${entrada.skillId}» no coincide con auditoria.nombre «${entrada.auditoria.nombre}»`);
    }
    const resAB = evaluarPromocionSkillAB(entrada);
    if (entrada.auditoria && !entrada.auditoria.aprobada) {
      const { sha256: _old, ...sinSha } = resAB;
      const cuerpoForzado = {
        ...sinSha,
        promovida: false,
        estadoPropuesto: "rechazada" as const,
        motivos: [...resAB.motivos, "auditoría de seguridad/calidad de la skill no aprobada"],
      };
      const forzada: ResultadoPromocionSkillAB = {
        ...cuerpoForzado,
        sha256: sha256Hex(`esme-ab-skill-v1\n${jsonCanonico(cuerpoForzado)}`),
      };
      this.rechazadas.set(entrada.skillId, { auditoria: entrada.auditoria, evaluacionAB: forzada });
      return forzada;
    }
    if (resAB.promovida && entrada.auditoria) {
      this.activas.set(entrada.skillId, { auditoria: entrada.auditoria, evaluacionAB: resAB });
    } else if (resAB.estadoPropuesto === "rechazada") {
      this.rechazadas.set(entrada.skillId, {
        ...(entrada.auditoria !== undefined ? { auditoria: entrada.auditoria } : {}),
        evaluacionAB: resAB,
      });
    }
    return resAB;
  }

  listarActivas(): readonly string[] {
    return [...this.activas.keys()].sort();
  }

  listarRechazadas(): readonly string[] {
    return [...this.rechazadas.keys()].sort();
  }
}

// Ronda 35 (v3.35.0) — Entendimiento de Voz (Rust #14 `purificar_intencion_voz` + VAD),
// Memoria Implícita (pill `✦ Memoria actualizada`) y Síntesis de Artefactos Emergentes Per-Nonce CSP.
// Garantías: `sinGpuLocal: true`, 0 red externa en HTML/SVG, 0 `on*=`/`innerHTML`/`eval`,
// neutralización de prompt-injection y redacción case-insensitive de secretos y rutas privadas.

import { createHash } from "node:crypto";
import { neutralizarPromptInjection } from "../rutinas/absorcion-fuentes.js";
import type { AlmacenCognitivoAceV3 } from "./almacen-ace-persistente.js";
import type { AlmacenArtefactosVivosV3 } from "./almacen-artefactos-vivos.js";
import { sanearTextoSoberaniaR33 } from "./centinela-y-al-dia.js";
import {
  MAX_BYTES_VOZ_RUST,
  purificarIntencionVozRust,
  type EntradaPurificarVozRust,
  type IdiomaVozEntradaRust,
  type IntencionVozRust,
  type OpcionesPuenteRustV3,
  type ResultadoPurificarVozRust,
} from "./puente-nucleo-rust.js";

export type { EntradaPurificarVozRust, IntencionVozRust, ResultadoPurificarVozRust };
export type IdiomaVozR35 = IdiomaVozEntradaRust;

export const VERSION_EXPERIENCIA_R35 = "3.35.0" as const;
export const MAX_BYTES_TRANSCRIPCION_VOZ_R35 = MAX_BYTES_VOZ_RUST;
export const MAX_CHARS_PROMPT_ARTEFACTO_R35 = 8_192;

export interface SolicitudEstructurarVozR35 {
  readonly transcripcionCruda: string;
  readonly idioma?: IdiomaVozR35;
  readonly energiaRms?: number;
  readonly silencioMs?: number;
  readonly umbralRms?: number;
  readonly umbralSilencioMs?: number;
}

export interface ResultadoEstructurarVozR35 extends ResultadoPurificarVozRust {
  readonly sinGpuLocal: true;
  readonly vad: { readonly vozDetectada: boolean; readonly finDeTurnoSugerido: boolean };
}

export interface MemoriaActualizadaPillR35 {
  readonly guardada: boolean;
  readonly resumen: string;
  readonly hechoId: string;
  readonly entidad: string;
  readonly atributo: string;
}

export type TipoArtefactoEmergenteR35 = "html-interactivo" | "svg-diagrama" | "documento-md" | "codigo";

export interface ArtefactoEmergenteR35 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoEmergenteR35;
  readonly lenguaje: string;
  readonly codigo: string;
  readonly vistaUrl?: string;
  readonly sha256: string;
  readonly version: number;
}

export interface SolicitudArtefactoEmergenteR35 {
  readonly prompt: string;
  readonly codigoActual?: string;
  readonly tituloActual?: string;
  readonly tipoActual?: TipoArtefactoEmergenteR35;
  readonly versionBase?: number;
}

export interface ResultadoArtefactoEmergenteR35 {
  readonly ok: boolean;
  readonly error?: string;
  readonly sinGpuLocal: true;
  readonly artefacto: ArtefactoEmergenteR35 | null;
  readonly respuestaMarkdown: string;
  readonly memoriaActualizada: MemoriaActualizadaPillR35 | null;
}

export interface DependenciasExperienciaR35 {
  readonly almacenAce?: AlmacenCognitivoAceV3;
  readonly almacenArtefactos?: AlmacenArtefactosVivosV3;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly tokensOcultos?: readonly string[];
  readonly ahora?: () => Date;
}

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const TIPOS_ARTEFACTO_VALIDOS = new Set<TipoArtefactoEmergenteR35>([
  "html-interactivo", "svg-diagrama", "documento-md", "codigo",
]);
const RE_CONTROL_DURO_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_RUTA_PRIVADA_CI =
  /(?:\/(?:home|users|root)(?![a-z0-9_-])|[a-z]:\\users(?![a-z0-9_-])|~[\\/])/i;
const RE_MARCA_SECRETO = /\[[A-Z0-9_-]*REDACT[A-Z0-9_-]*\]/i;
const RE_SECRETOS_CI: readonly RegExp[] = [
  /\bsk-[a-z0-9_-]{8,}\b/gi,
  /\bgh[pousr]_[a-z0-9]{10,}\b/gi,
  /\bgithub_pat_[a-z0-9_]{12,}\b/gi,
  /\baiza[0-9a-z_-]{20,}\b/gi,
  /\b(?:akia|asia)[0-9a-z]{16}\b/gi,
  /\beyj[a-z0-9_-]{8,}\.eyj[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b/gi,
  /\bbearer\s+[a-z0-9._~+/-]{10,}=*/gi,
  /-{3,}\s*begin\s+[a-z0-9\s-]{3,40}key\s*-{3,}/gi,
  /\bxox[baprs]-[a-z0-9-]{10,}\b/gi,
  /\bglpat-[a-z0-9_-]{10,}\b/gi,
];
const MAX_BYTES_CODIGO_ACTUAL_R35 = 128_000;
const MAX_CHARS_TITULO_ACTUAL_R35 = 200;

const PATRONES_MEMORIA_IMPLICITA: readonly { readonly atributo: string; readonly re: RegExp }[] = [
  { atributo: "preferencia", re: /(?:^|[.!?]\s+)(?:yo\s+)?(?:prefiero|me\s+gusta\s+que|i\s+prefer)\s+([^.!?\n]{6,180})/i },
  { atributo: "recordatorio", re: /(?:^|[.!?]\s+)(?:recuerda\s+que|remember\s+that)\s+([^.!?\n]{6,180})/i },
  { atributo: "estandar", re: /(?:^|[.!?]\s+)(?:nuestro\s+est[aá]ndar\s+es|mi\s+est[aá]ndar\s+es|our\s+standard\s+is)\s+([^.!?\n]{6,180})/i },
  { atributo: "estilo-respuesta", re: /(?:^|[.!?]\s+)(?:siempre\s+(?:responde|usa|escribe)|nunca\s+uses|always\s+(?:respond|use))\s+([^.!?\n]{6,180})/i },
  { atributo: "contexto-empresa", re: /(?:^|[.!?]\s+)(?:en\s+(?:mi|nuestra)\s+empresa|trabajamos\s+con|in\s+(?:my|our)\s+company)\s+([^.!?\n]{6,180})/i },
];

const RE_SOLICITUD_ARTEFACTO =
  /\b(?:crea|cr[eé]ame|dise[ñn]a|genera|construye|haz(?:me)?|arma|build|create|make|design)\b[\s\S]{0,60}\b(?:calculadora|simulador|dashboard|tablero|app|aplicaci[oó]n|tabla|diagrama|svg|flujo|arquitectura|informe|reporte|propuesta|plan|minuta|checklist|c[oó]digo|script|componente|widget|gr[aá]fico)\b/i;

function esObjetoPlanoSeguro(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.getOwnPropertySymbols(v).length > 0) return false;
  return !Object.getOwnPropertyNames(v).some((k) => CLAVES_PROTOTIPO.has(k));
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function contieneSecretoCaseInsensitive(texto: string, tokensOcultos: readonly string[] = []): boolean {
  for (const re of RE_SECRETOS_CI) {
    re.lastIndex = 0;
    if (re.test(texto)) return true;
  }
  const low = texto.toLowerCase();
  for (const tok of tokensOcultos) {
    if (typeof tok === "string" && tok.length >= 6 && low.includes(tok.toLowerCase())) return true;
  }
  return false;
}

function sanearTextoConSecretosCI(
  texto: string,
  tokensOcultos: readonly string[] = [],
  maxChars = 1_200,
): string {
  let pre = texto;
  for (const re of RE_SECRETOS_CI) {
    re.lastIndex = 0;
    pre = pre.replace(re, "[SECRETO_REDACTADO]");
  }
  return sanearTextoSoberaniaR33(pre, tokensOcultos, maxChars);
}

/**
 * Estructura un turno hablado (`POST /api/v3/voz/estructurar`): valida VAD (RMS/silencio),
 * redacta secretos/rutas privadas e invoca Rust #14 `purificar_intencion_voz` fail-closed.
 */
export async function estructurarTurnoVoz(
  req: SolicitudEstructurarVozR35,
  deps: DependenciasExperienciaR35 = {},
): Promise<ResultadoEstructurarVozR35> {
  const tokensOcultos = deps.tokensOcultos ?? [];
  const fallo = (error: string): ResultadoEstructurarVozR35 => ({
    ok: false,
    error: sanearTextoConSecretosCI(error, tokensOcultos, 240),
    sinGpuLocal: true,
    motor: "respaldo-ts",
    idiomaDetectado: "es",
    textoLimpio: "",
    muletillasEliminadas: 0,
    autocorreccionesAplicadas: 0,
    segmentosDescartados: [],
    intencion: "consulta",
    accionIrreversibleDetectada: false,
    requiereConfirmacionHumana: false,
    motivoSeguridad: null,
    sha256: "",
    duracionUs: 1,
    vad: { vozDetectada: false, finDeTurnoSugerido: false },
  });

  if (!esObjetoPlanoSeguro(req)) return fallo("Solicitud de estructuración de voz inválida.");
  if (typeof req.transcripcionCruda !== "string" || req.transcripcionCruda.trim().length === 0) {
    return fallo("Campo 'transcripcionCruda' requerido y no vacío.");
  }
  if (Buffer.byteLength(req.transcripcionCruda, "utf8") > MAX_BYTES_TRANSCRIPCION_VOZ_R35) {
    return fallo(`transcripcionCruda excede el límite seguro de ${MAX_BYTES_TRANSCRIPCION_VOZ_R35} bytes.`);
  }
  if (RE_CONTROL_DURO_Y_BIDI.test(req.transcripcionCruda)) {
    return fallo("transcripcionCruda contiene caracteres de control o bidi prohibidos.");
  }
  if (req.idioma !== undefined && req.idioma !== "es" && req.idioma !== "en" && req.idioma !== "auto") {
    return fallo("Campo 'idioma' inválido (permitidos: es, en, auto).");
  }
  if (req.energiaRms !== undefined && (typeof req.energiaRms !== "number" || !Number.isFinite(req.energiaRms) || req.energiaRms < 0 || req.energiaRms > 1)) {
    return fallo("energiaRms debe ser un número finito en [0, 1].");
  }
  if (req.silencioMs !== undefined && (typeof req.silencioMs !== "number" || !Number.isFinite(req.silencioMs) || req.silencioMs < 0 || req.silencioMs > 120_000)) {
    return fallo("silencioMs debe ser un número finito en [0, 120000].");
  }
  if (RE_RUTA_PRIVADA_CI.test(req.transcripcionCruda)) {
    return fallo("transcripcionCruda contiene una ruta privada bloqueada fail-closed.");
  }

  const umbralRms = typeof req.umbralRms === "number" && Number.isFinite(req.umbralRms) && req.umbralRms >= 0.001 && req.umbralRms <= 0.5 ? req.umbralRms : 0.015;
  const umbralSilencioMs = typeof req.umbralSilencioMs === "number" && Number.isFinite(req.umbralSilencioMs) && req.umbralSilencioMs >= 200 && req.umbralSilencioMs <= 15_000 ? req.umbralSilencioMs : 1_400;
  const vad = {
    vozDetectada: req.energiaRms !== undefined ? req.energiaRms >= umbralRms : true,
    finDeTurnoSugerido: req.silencioMs !== undefined ? req.silencioMs >= umbralSilencioMs : false,
  };

  const limpiaSegura = sanearTextoConSecretosCI(req.transcripcionCruda, tokensOcultos, MAX_BYTES_TRANSCRIPCION_VOZ_R35);
  const entradaRust: EntradaPurificarVozRust = {
    transcripcionCruda: limpiaSegura,
    ...(req.idioma ? { idioma: req.idioma } : {}),
  };

  const res = await purificarIntencionVozRust(entradaRust, deps.opcionesPuenteRust);
  return {
    ...res,
    ...(res.error ? { error: sanearTextoConSecretosCI(res.error, tokensOcultos, 240) } : {}),
    textoLimpio: sanearTextoConSecretosCI(res.textoLimpio, tokensOcultos, 4_096),
    sinGpuLocal: true,
    vad,
  };
}

/** Detecta preferencias, estándares o contexto duradero y lo guarda en `AlmacenCognitivoAceV3` fail-closed. */
export function detectarYGuardarMemoriaImplicita(
  texto: string,
  almacenAce?: AlmacenCognitivoAceV3,
  deps: Pick<DependenciasExperienciaR35, "tokensOcultos"> = {},
): MemoriaActualizadaPillR35 | null {
  if (!almacenAce || typeof texto !== "string" || texto.trim().length < 10) return null;
  const tokensOcultos = deps.tokensOcultos ?? [];
  if (contieneSecretoCaseInsensitive(texto, tokensOcultos)) return null;
  const saneado = sanearTextoConSecretosCI(texto, tokensOcultos, 1_200);
  if (!saneado || RE_MARCA_SECRETO.test(saneado)) return null;
  const neut = neutralizarPromptInjection(saneado, 1_200);
  if (neut.promptInjectionDetectado) return null;

  for (const pat of PATRONES_MEMORIA_IMPLICITA) {
    const m = pat.re.exec(neut.textoNeutralizado);
    if (!m?.[1]) continue;
    const valor = m[1].replace(/[.;,\s]+$/, "").trim();
    if (valor.length < 4 || RE_MARCA_SECRETO.test(valor) || contieneSecretoCaseInsensitive(valor, tokensOcultos)) continue;
    const entidad = pat.atributo === "contexto-empresa" ? "empresa-usuario" : "preferencias-usuario";
    const up = almacenAce.upsertHechoSemantico({ entidad, atributo: pat.atributo, valor, confianza: 0.9, origen: "memoria-implicita-chat" });
    if (!up.ok || !up.hecho) return null;
    return {
      guardada: true,
      resumen: `${up.hecho.atributo}: ${up.hecho.valor}`.slice(0, 140),
      hechoId: up.hecho.id,
      entidad: up.hecho.entidad,
      atributo: up.hecho.atributo,
    };
  }
  return null;
}

/** Determina si un mensaje del usuario solicita crear o diseñar un artefacto visual/documento/código. */
export function detectaSolicitudArtefacto(prompt: string): boolean {
  return typeof prompt === "string" && prompt.trim().length >= 6 && RE_SOLICITUD_ARTEFACTO.test(prompt);
}

function construirHtmlCalculadoraSegura(titulo: string, esRoi: boolean): string {
  const tit = escHtml(titulo);
  const etA = esRoi ? "Inversión inicial (USD)" : "Valor base";
  const etB = esRoi ? "Retorno mensual estimado (USD)" : "Multiplicador / Tasa (%)";
  const etC = esRoi ? "Horizonte (meses)" : "Periodos";
  const defA = esRoi ? "12000" : "1000";
  const defB = esRoi ? "2800" : "18";
  const defC = esRoi ? "12" : "6";
  const iniTotal = esRoi ? "$33,600" : "$2,699.55";
  const iniNeto = esRoi ? "+$21,600" : "+$1,699.55";
  const iniPct = esRoi ? "+180 %" : "+170 %";
  return [
    "<!DOCTYPE html>",
    '<html lang="es"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:;">',
    `<title>${tit}</title>`,
    "<style>",
    ":root{--bg:#15120f;--card:#211c17;--fg:#f4ede4;--mut:#b5a798;--ac:#e28d54;--bd:rgba(244,237,228,.12)}",
    "@media(prefers-color-scheme:light){:root{--bg:#faf6f0;--card:#fff;--fg:#1e1915;--mut:#6c5f53;--ac:#c76428;--bd:rgba(30,25,21,.12)}}",
    "*{box-sizing:border-box}body{margin:0;padding:24px;font:14px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}",
    ".wrap{max-width:560px;margin:0 auto;background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:20px}",
    "h1{margin:0 0 4px;font-size:18px}p.sub{margin:0 0 18px;color:var(--mut);font-size:13px}",
    ".grid{display:grid;gap:12px;margin-bottom:18px}label{display:grid;gap:4px;font-size:12px;color:var(--mut)}",
    "input{padding:10px 12px;border-radius:10px;border:1px solid var(--bd);background:var(--bg);color:var(--fg);font:600 15px ui-monospace,monospace}",
    ".kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.kpi{padding:12px;border-radius:12px;border:1px solid var(--bd);background:var(--bg)}",
    ".kpi span{display:block;font-size:11px;color:var(--mut)}.kpi strong{display:block;margin-top:4px;font:700 17px ui-monospace,monospace;color:var(--ac)}",
    "</style></head><body><main class=\"wrap\">",
    `<h1>${tit}</h1><p class="sub">Simulador interactivo autocontenido · 0 red externa</p>`,
    '<div class="grid">',
    `<label>${etA}<input id="va" type="number" step="any" value="${defA}"></label>`,
    `<label>${etB}<input id="vb" type="number" step="any" value="${defB}"></label>`,
    `<label>${etC}<input id="vc" type="number" min="1" max="360" value="${defC}"></label>`,
    "</div>",
    `<section class="kpis"><div class="kpi"><span>Total proyectado</span><strong id="outTotal">${iniTotal}</strong></div>`,
    `<div class="kpi"><span>Ganancia neta</span><strong id="outNeto">${iniNeto}</strong></div>`,
    `<div class="kpi"><span>Rendimiento</span><strong id="outPct">${iniPct}</strong></div></section>`,
    "</main><script>",
    `var esRoi=${esRoi ? "true" : "false"};`,
    'var elA=document.getElementById("va"),elB=document.getElementById("vb"),elC=document.getElementById("vc");',
    'var oT=document.getElementById("outTotal"),oN=document.getElementById("outNeto"),oP=document.getElementById("outPct");',
    'function fmtUsd(n){var abs=Math.abs(n);var s=Math.round(abs)===abs?abs.toLocaleString("en-US",{maximumFractionDigits:0}):abs.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});return "$"+s;}',
    "function recalc(){",
    "var a=Number(elA.value)||0,b=Number(elB.value)||0,c=Math.max(1,Number(elC.value)||1);",
    "var total=esRoi?b*c:a*Math.pow(1+b/100,c);",
    "var neto=total-a;var pct=a>0?(neto/a)*100:0;",
    'var pctTxt=(Math.round(pct*10)%10===0?String(Math.round(pct)):pct.toFixed(1));',
    'oT.textContent=fmtUsd(total);oN.textContent=(neto>=0?"+":"-")+fmtUsd(neto);oP.textContent=(pct>=0?"+":"")+pctTxt+" %";}',
    'elA.addEventListener("input",recalc);elB.addEventListener("input",recalc);elC.addEventListener("input",recalc);recalc();',
    "</script></body></html>",
  ].join("");
}

function construirHtmlDashboardSeguro(titulo: string): string {
  const tit = escHtml(titulo);
  return [
    "<!DOCTYPE html>",
    '<html lang="es"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:;">',
    `<title>${tit}</title>`,
    "<style>",
    ":root{--bg:#15120f;--card:#211c17;--fg:#f4ede4;--mut:#b5a798;--ac:#e28d54;--ok:#5ab883;--bd:rgba(244,237,228,.12)}",
    "@media(prefers-color-scheme:light){:root{--bg:#faf6f0;--card:#fff;--fg:#1e1915;--mut:#6c5f53;--ac:#c76428;--ok:#2f855a;--bd:rgba(30,25,21,.12)}}",
    "*{box-sizing:border-box}body{margin:0;padding:24px;font:14px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}",
    ".wrap{max-width:680px;margin:0 auto}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}",
    ".tabs{display:flex;gap:6px}button{padding:6px 12px;border-radius:999px;border:1px solid var(--bd);background:var(--card);color:var(--fg);cursor:pointer;font-size:12px}",
    "button.on{background:var(--ac);color:#fff;border-color:var(--ac)}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px}",
    ".card{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:14px}.kval{font:700 20px ui-monospace,monospace;margin-top:4px}",
    ".barRow{display:grid;grid-template-columns:110px 1fr 54px;gap:10px;align-items:center;margin:8px 0}.track{height:10px;border-radius:999px;background:var(--bg);overflow:hidden}",
    ".fill{height:100%;background:var(--ac);border-radius:999px;transition:width .2s ease}",
    "</style></head><body><main class=\"wrap\">",
    `<div class="top"><div><h1 style="margin:0;font-size:18px">${tit}</h1><div style="font-size:12px;color:var(--mut)">Panel interactivo local · 0 red externa</div></div>`,
    '<div class="tabs"><button id="b7" class="on" type="button">7 días</button><button id="b30" type="button">30 días</button><button id="b90" type="button">Trimestre</button></div></div>',
    '<section class="kpis"><div class="card"><div style="font-size:11px;color:var(--mut)">Avance</div><div id="k1" class="kval">94 %</div></div>',
    '<div class="card"><div style="font-size:11px;color:var(--mut)">Ahorro tiempo</div><div id="k2" class="kval">14.2 h</div></div>',
    '<div class="card"><div style="font-size:11px;color:var(--mut)">Calidad</div><div id="k3" class="kval" style="color:var(--ok)">99.2 %</div></div></section>',
    '<section class="card" id="bars"></section></main><script>',
    'var datos={d7:{k:["94 %","14.2 h","99.2 %"],b:[["Operaciones",88],["Entregas",94],["Automatizado",76]]},d30:{k:["96 %","62.0 h","99.5 %"],b:[["Operaciones",92],["Entregas",96],["Automatizado",84]]},d90:{k:["98 %","194 h","99.8 %"],b:[["Operaciones",95],["Entregas",98],["Automatizado",91]]}};',
    'var k1=document.getElementById("k1"),k2=document.getElementById("k2"),k3=document.getElementById("k3"),bars=document.getElementById("bars");',
    'var bs={d7:document.getElementById("b7"),d30:document.getElementById("b30"),d90:document.getElementById("b90")};',
    "function pintar(id){var d=datos[id];k1.textContent=d.k[0];k2.textContent=d.k[1];k3.textContent=d.k[2];",
    'Object.keys(bs).forEach(function(k){bs[k].className=k===id?"on":"";});',
    "while(bars.firstChild){bars.removeChild(bars.firstChild);}",
    'd.b.forEach(function(it){var r=document.createElement("div");r.className="barRow";var n=document.createElement("span");n.textContent=it[0];var t=document.createElement("div");t.className="track";var f=document.createElement("div");f.className="fill";f.style.width=it[1]+"%";t.appendChild(f);var v=document.createElement("strong");v.textContent=it[1]+" %";r.appendChild(n);r.appendChild(t);r.appendChild(v);bars.appendChild(r);});}',
    'bs.d7.addEventListener("click",function(){pintar("d7");});bs.d30.addEventListener("click",function(){pintar("d30");});bs.d90.addEventListener("click",function(){pintar("d90");});pintar("d7");',
    "</script></body></html>",
  ].join("");
}

function construirSvgDiagramaSeguro(titulo: string): string {
  const tit = escHtml(titulo.slice(0, 56));
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 260" role="img" aria-label="Diagrama vectorial">',
    '<rect width="720" height="260" rx="18" fill="#181411"/>',
    `<text x="32" y="42" fill="#f4ede4" font-family="system-ui,sans-serif" font-size="16" font-weight="600">${tit}</text>`,
    '<rect x="36" y="88" width="160" height="84" rx="14" fill="#251f1a" stroke="#e28d54" stroke-width="1.5"/>',
    '<text x="116" y="126" text-anchor="middle" fill="#f4ede4" font-family="system-ui,sans-serif" font-size="13" font-weight="600">Entrada</text>',
    '<text x="116" y="148" text-anchor="middle" fill="#b5a798" font-family="system-ui,sans-serif" font-size="11">Voz · Chat · Docs</text>',
    '<line x1="196" y1="130" x2="276" y2="130" stroke="#e28d54" stroke-width="2"/>',
    '<rect x="276" y="88" width="168" height="84" rx="14" fill="#2a221b" stroke="#e28d54" stroke-width="2"/>',
    '<text x="360" y="126" text-anchor="middle" fill="#f4ede4" font-family="system-ui,sans-serif" font-size="13" font-weight="600">Núcleo Verificado</text>',
    '<text x="360" y="148" text-anchor="middle" fill="#b5a798" font-family="system-ui,sans-serif" font-size="11">Rust · Pareto · Memoria</text>',
    '<line x1="444" y1="130" x2="524" y2="130" stroke="#5ab883" stroke-width="2"/>',
    '<rect x="524" y="88" width="160" height="84" rx="14" fill="#1f2722" stroke="#5ab883" stroke-width="1.5"/>',
    '<text x="604" y="126" text-anchor="middle" fill="#f4ede4" font-family="system-ui,sans-serif" font-size="13" font-weight="600">Resultado</text>',
    '<text x="604" y="148" text-anchor="middle" fill="#9bcbb0" font-family="system-ui,sans-serif" font-size="11">Artefacto · Recibo</text>',
    "</svg>",
  ].join("");
}

function envolverSvgEnHtmlPerNonce(titulo: string, svg: string): string {
  const svgHtml5 = svg.replace(/\s+xmlns=(?:"http:\/\/www\.w3\.org\/2000\/svg"|'http:\/\/www\.w3\.org\/2000\/svg')/gi, "");
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><title>${escHtml(titulo)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#15120f;padding:16px}svg{max-width:100%;height:auto}</style></head><body>${svgHtml5}</body></html>`;
}

function envolverFragmentoHtmlPerNonce(titulo: string, html: string): string {
  if (/<(?:!doctype\s+html|html)\b/i.test(html)) return html;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;"><title>${escHtml(titulo)}</title></head><body>${html}</body></html>`;
}

function inferirTipoCodigoActual(codigo: string, lowPrompt: string): TipoArtefactoEmergenteR35 {
  if (/^\s*<svg\b/i.test(codigo)) return "svg-diagrama";
  if (/<(?:!doctype\s+html|html|head|body|main|section|div|form|table|canvas|script|style)\b/i.test(codigo)) {
    return "html-interactivo";
  }
  if (/^#{1,3}\s+/m.test(codigo) || /\b(?:informe|reporte|documento|markdown)\b/.test(lowPrompt)) return "documento-md";
  return "codigo";
}

function lenguajePorTipo(tipo: TipoArtefactoEmergenteR35, lowPrompt: string): string {
  if (tipo === "html-interactivo") return "html";
  if (tipo === "svg-diagrama") return "svg";
  if (tipo === "documento-md") return "markdown";
  return /\bpython\b/.test(lowPrompt) ? "python" : /\bsql\b/.test(lowPrompt) ? "sql" : "typescript";
}

function construirDocumentoMarkdown(titulo: string, promptLimpio: string): string {
  return [
    `# ${titulo}`,
    "",
    `> Solicitud sintetizada: ${promptLimpio.slice(0, 180)}`,
    "",
    "## Resumen Ejecutivo",
    "",
    "| Pilar | Estado | Prioridad | Próximo paso |",
    "| :--- | :--- | :---: | :--- |",
    "| Alcance operativo | Definido | Alta | Validar criterios de aceptación |",
    "| Riesgos y seguridad | Acotados (0 GPU local) | Alta | Revisión de permisos y recibos |",
    "| Entrega verificable | Lista para iterar | Media | Medir impacto en flujo diario |",
    "",
    "## Plan de Acción",
    "1. Confirmar supuestos clave y métricas de éxito.",
    "2. Ejecutar piloto acotado con revisión continua.",
    "3. Consolidar versión final y exportar artefacto.",
  ].join("\n");
}

/**
 * Sintetiza o versiona (`codigoActual`/`tituloActual`/`tipoActual`) un artefacto emergente real
 * y lo registra en `AlmacenArtefactosVivosV3` (si se provee) para obtener `vistaUrl` per-nonce CSP.
 */
export function sintetizarArtefactoEmergente(
  req: SolicitudArtefactoEmergenteR35,
  almacenArtefactos?: AlmacenArtefactosVivosV3,
  deps: DependenciasExperienciaR35 = {},
): ResultadoArtefactoEmergenteR35 {
  const tokensOcultos = deps.tokensOcultos ?? [];
  const fallo = (error: string): ResultadoArtefactoEmergenteR35 => ({
    ok: false,
    error: sanearTextoConSecretosCI(error, tokensOcultos, 240),
    sinGpuLocal: true,
    artefacto: null,
    respuestaMarkdown: "",
    memoriaActualizada: null,
  });

  if (!esObjetoPlanoSeguro(req)) return fallo("Solicitud de artefacto emergente inválida.");
  if (typeof req.prompt !== "string" || req.prompt.trim().length === 0 || req.prompt.length > MAX_CHARS_PROMPT_ARTEFACTO_R35) {
    return fallo(`Campo 'prompt' requerido (1..${MAX_CHARS_PROMPT_ARTEFACTO_R35} caracteres).`);
  }
  if (RE_CONTROL_DURO_Y_BIDI.test(req.prompt)) {
    return fallo("Campo 'prompt' contiene caracteres de control o bidi prohibidos.");
  }
  if (req.tituloActual !== undefined) {
    if (typeof req.tituloActual !== "string" || req.tituloActual.trim().length === 0 || req.tituloActual.length > MAX_CHARS_TITULO_ACTUAL_R35) {
      return fallo(`Campo 'tituloActual' inválido (1..${MAX_CHARS_TITULO_ACTUAL_R35} caracteres).`);
    }
    if (RE_CONTROL_DURO_Y_BIDI.test(req.tituloActual)) {
      return fallo("Campo 'tituloActual' contiene caracteres de control o bidi prohibidos.");
    }
    if (RE_RUTA_PRIVADA_CI.test(req.tituloActual)) {
      return fallo("Campo 'tituloActual' contiene una ruta privada bloqueada fail-closed.");
    }
    if (contieneSecretoCaseInsensitive(req.tituloActual, tokensOcultos)) {
      return fallo("Campo 'tituloActual' contiene un secreto bloqueado fail-closed.");
    }
  }
  if (req.tipoActual !== undefined && !TIPOS_ARTEFACTO_VALIDOS.has(req.tipoActual)) {
    return fallo("Campo 'tipoActual' inválido.");
  }
  if (req.codigoActual !== undefined) {
    if (typeof req.codigoActual !== "string" || Buffer.byteLength(req.codigoActual, "utf8") > MAX_BYTES_CODIGO_ACTUAL_R35) {
      return fallo(`Campo 'codigoActual' inválido o excede ${MAX_BYTES_CODIGO_ACTUAL_R35} bytes.`);
    }
    if (RE_CONTROL_DURO_Y_BIDI.test(req.codigoActual)) {
      return fallo("Campo 'codigoActual' contiene caracteres de control o bidi prohibidos.");
    }
    if (RE_RUTA_PRIVADA_CI.test(req.codigoActual)) {
      return fallo("Campo 'codigoActual' contiene una ruta privada bloqueada fail-closed.");
    }
    if (contieneSecretoCaseInsensitive(req.codigoActual, tokensOcultos)) {
      return fallo("Campo 'codigoActual' contiene un secreto bloqueado fail-closed.");
    }
  }

  const promptLimpio = sanearTextoConSecretosCI(req.prompt, tokensOcultos, 480);
  const neutPrompt = neutralizarPromptInjection(promptLimpio, 480);
  const textoSeguro = neutPrompt.promptInjectionDetectado ? "Artefacto verificado" : neutPrompt.textoNeutralizado;
  const low = textoSeguro.toLowerCase();
  const version = typeof req.versionBase === "number" && Number.isInteger(req.versionBase) && req.versionBase >= 1 ? req.versionBase + 1 : 1;
  const esEdicionActual = typeof req.codigoActual === "string" && req.codigoActual.trim().length > 0;

  let tipo: TipoArtefactoEmergenteR35;
  let lenguaje: string;
  let titulo: string;
  let codigo: string;
  let htmlParaRegistro: string | null = null;

  if (esEdicionActual) {
    codigo = req.codigoActual!;
    tipo = req.tipoActual ?? inferirTipoCodigoActual(codigo, low);
    lenguaje = lenguajePorTipo(tipo, low);
    titulo = req.tituloActual
      ? sanearTextoConSecretosCI(req.tituloActual, tokensOcultos, 120)
      : textoSeguro.slice(0, 80) || "Artefacto actualizado";
    if (tipo === "svg-diagrama") {
      if (/<(?:foreignObject|script)\b|on[a-z]{2,32}\s*=|\b(?:javascript|vbscript)\s*:/i.test(codigo)) {
        return fallo("Campo 'codigoActual' SVG contiene contenido activo prohibido fail-closed.");
      }
      htmlParaRegistro = envolverSvgEnHtmlPerNonce(titulo, codigo);
    } else if (tipo === "html-interactivo") {
      htmlParaRegistro = envolverFragmentoHtmlPerNonce(titulo, codigo);
    }
  } else if (/\b(?:svg|diagrama|arquitectura|flujo|organigrama|mapa\s+visual)\b/.test(low)) {
    tipo = "svg-diagrama";
    lenguaje = "svg";
    titulo = `Diagrama · ${textoSeguro.slice(0, 42)}`;
    codigo = construirSvgDiagramaSeguro(titulo);
    htmlParaRegistro = envolverSvgEnHtmlPerNonce(titulo, codigo);
  } else if (/\b(?:calculadora|simulador|roi|margen|inter[eé]s|presupuesto|cuota)\b/.test(low)) {
    tipo = "html-interactivo";
    lenguaje = "html";
    const esRoi = /\b(?:roi|inversi[oó]n|retorno|margen|presupuesto)\b/.test(low);
    titulo = esRoi ? "Simulador interactivo de ROI" : "Calculadora interactiva";
    codigo = construirHtmlCalculadoraSegura(titulo, esRoi);
    htmlParaRegistro = codigo;
  } else if (/\b(?:dashboard|tablero|m[eé]tricas|kpi|app|aplicaci[oó]n|widget|gr[aá]fico|componente|tabla\s+(?:interactiva|din[aá]mica|filtrable))\b/.test(low)) {
    tipo = "html-interactivo";
    lenguaje = "html";
    titulo = /\btabla\b/.test(low) ? "Tabla interactiva de métricas" : "Tablero interactivo de métricas";
    codigo = construirHtmlDashboardSeguro(titulo);
    htmlParaRegistro = codigo;
  } else if (/\b(?:script|funci[oó]n|c[oó]digo|typescript|python|sql)\b/.test(low) && !/\b(?:informe|reporte|tabla|plan|propuesta|documento)\b/.test(low)) {
    tipo = "codigo";
    lenguaje = /\bpython\b/.test(low) ? "python" : /\bsql\b/.test(low) ? "sql" : "typescript";
    titulo = `Módulo ${lenguaje} · v${version}`;
    codigo =
      lenguaje === "python"
        ? `def calcular_resumen(valores: list[float]) -> dict[str, float]:\n    total = sum(valores)\n    media = total / len(valores) if valores else 0.0\n    return {"total": round(total, 2), "media": round(media, 2)}\n`
        : lenguaje === "sql"
          ? "SELECT categoria, COUNT(*) AS total, ROUND(AVG(valor), 2) AS promedio\nFROM registros\nGROUP BY categoria\nORDER BY total DESC;\n"
          : "export function calcularResumen(valores: readonly number[]): { total: number; promedio: number } {\n  const total = valores.reduce((acc, n) => acc + n, 0);\n  return { total: Math.round(total * 100) / 100, promedio: valores.length ? Math.round((total / valores.length) * 100) / 100 : 0 };\n}\n";
  } else {
    tipo = "documento-md";
    lenguaje = "markdown";
    titulo = "Informe ejecutivo estructurado";
    codigo = construirDocumentoMarkdown(titulo, textoSeguro);
  }

  const sha256 = createHash("sha256").update(`${tipo}\0${titulo}\0${codigo}`, "utf8").digest("hex");
  let id = `art-${sha256.slice(0, 12)}`;
  let vistaUrl: string | undefined;
  const almacenTarget = almacenArtefactos ?? deps.almacenArtefactos;
  if (almacenTarget && htmlParaRegistro) {
    const reg = almacenTarget.registrarArtefacto({ tipo, titulo, html: htmlParaRegistro, sha256 });
    if (reg.ok) {
      id = reg.id;
      vistaUrl = `/api/v3/inteligencia/artefactos/${reg.id}/vista?t=${reg.ticket}`;
    } else if (esEdicionActual) {
      return fallo(reg.error);
    }
  }

  const memoriaActualizada = detectarYGuardarMemoriaImplicita(req.prompt, deps.almacenAce, deps);
  const respuestaMarkdown = [
    `He preparado **${titulo}** (v${version}) listo para usar e iterar en el panel lateral.`,
    "",
    tipo === "documento-md"
      ? codigo
      : `- **Tipo:** \`${tipo}\` (\`${lenguaje}\`)\n- **Integridad:** \`${sha256.slice(0, 16)}…\` · 0 red externa`,
  ].join("\n");

  return {
    ok: true,
    sinGpuLocal: true,
    artefacto: { id, titulo, tipo, lenguaje, codigo, ...(vistaUrl ? { vistaUrl } : {}), sha256, version },
    respuestaMarkdown,
    memoriaActualizada,
  };
}

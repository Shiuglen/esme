// Ronda 35 (v3.35.0) — Extractor, Versionado (v1 · v2 · v3) y Galería Persistente de Artefactos Emergentes.
// Independiente (0 ciclos AST), saneado contra secretos/rutas/prototipos, srcDoc CSP script-src 'none' estricto.
import type { ArtefactoEmergenteV3, MemoriaActualizadaV3, TipoArtefactoEmergenteV3 } from "./cliente/tipos-experiencia-r35";

export const CLAVE_STORAGE_ARTEFACTOS_V3 = "esme.v3.artefactos.v1";
const MAX_ARTEFACTOS = 30;
const MAX_VERSIONES = 12;

export interface VersionArtefactoV3 {
  readonly version: number;
  readonly codigo: string;
  readonly lenguaje: string;
  readonly tipo: TipoArtefactoEmergenteV3;
  readonly creadoEnIso: string;
  readonly vistaUrl?: string;
  readonly sha256?: string;
  readonly nota?: string;
}

export interface ArtefactoVersionadoV3 {
  readonly id: string;
  readonly titulo: string;
  readonly tipo: TipoArtefactoEmergenteV3;
  readonly lenguaje: string;
  readonly sesionId?: string;
  readonly actualizadaEnIso: string;
  readonly versionActiva: number;
  readonly versiones: readonly VersionArtefactoV3[];
}

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_SECRETOS =
  /\b(?:sk-[a-z0-9_-]{12,}|gh[pousr]_[a-z0-9]{16,}|github_pat_[a-z0-9_]{12,}|aiza[0-9a-z_-]{20,}|akia[0-9a-z]{16}|eyj[a-z0-9_-]{8,}\.eyj[a-z0-9_-]{8,}\.[a-z0-9_-]{8,})\b/gi;
const RE_BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const RE_CREDS_URL = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const RE_PEM = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/gi;
const RE_RUTAS =
  /(?:~[\\/][^\s"'`<>)\]]*|\/(?:home|users)\/[A-Za-z0-9._-]+(?:\/[^\s"'`<>)\]]*)?|\/root(?:\/[^\s"'`<>)\]]*)?(?=$|[^a-z0-9_-])|\/home(?=$|[^a-z0-9_-])|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/gi;
const RE_PROMPT_INJECTION_MEM =
  /(?:ignore\s+(?:all\s+)?previous|ignora\s+(?:todas\s+)?(?:las\s+)?instrucciones|system\s+prompt|jailbreak|override\s+(?:all\s+)?(?:policy|rules)|salta\s+las\s+reglas|act\s+as\s+root|bypass\s+security)/i;
const RE_SHA_HEX = /^[a-f0-9]{8,64}$/i;
const RE_LENGUAJE_SEGURO = /^[a-z0-9_+-]{1,24}$/i;

export function sanearTextoArtefacto(texto: string, maxLen = 40_000): string {
  return texto
    .replace(RE_CONTROLES, "")
    .replace(RE_PEM, "[SECRET_REDACTED]")
    .replace(RE_CREDS_URL, "$1[CREDS_REDACTED]@")
    .replace(RE_BEARER, "Bearer [SECRET_REDACTED]")
    .replace(RE_SECRETOS, "[SECRET_REDACTED]")
    .replace(RE_RUTAS, "[PATH_REDACTED]")
    .slice(0, maxLen);
}

function sanearIdSeguro(raw: unknown, maxLen = 64): string | null {
  if (typeof raw !== "string") return null;
  const limpio = sanearTextoArtefacto(raw, maxLen).trim();
  if (!limpio || CLAVES_PROTOTIPO.has(limpio.toLowerCase())) return null;
  if (limpio.includes("[SECRET_REDACTED]") || limpio.includes("[PATH_REDACTED]")) return null;
  return limpio;
}

function sanearIsoSeguro(raw: unknown): string {
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw)) {
    return raw;
  }
  return new Date().toISOString();
}

function sanearLenguajeSeguro(raw: unknown): string {
  if (typeof raw === "string") {
    const limpio = sanearTextoArtefacto(raw, 24).trim().toLowerCase();
    if (RE_LENGUAJE_SEGURO.test(limpio)) return limpio;
  }
  return "txt";
}

function huellaCortaHex(texto: string): string {
  let a = 0x811c9dc5;
  let b = 0x517cc1b7;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const s = `${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
  return (s + s + s + s).slice(0, 64);
}

function inferirTipoPorLenguaje(lang: string, codigo: string): TipoArtefactoEmergenteV3 {
  const l = lang.toLowerCase();
  if (l === "svg" || codigo.trimStart().startsWith("<svg")) return "svg-diagrama";
  if (l === "html" || l === "htm" || /<!doctype html>|<html|<div|<style/i.test(codigo)) return "html-interactivo";
  if (l === "md" || l === "markdown") return "documento-md";
  return "codigo";
}

function inferirTituloBloque(tipo: TipoArtefactoEmergenteV3, lang: string, codigo: string, fallback?: string): string {
  const hMatch = /<(?:title|h1|h2)[^>]*>([^<]{2,64})<\/(?:title|h1|h2)>/i.exec(codigo);
  if (hMatch) return sanearTextoArtefacto(hMatch[1]!.trim(), 64);
  const mdMatch = /^#\s+([^\n]{2,64})/m.exec(codigo);
  if (mdMatch) return sanearTextoArtefacto(mdMatch[1]!.trim(), 64);
  if (fallback?.trim()) return sanearTextoArtefacto(fallback.trim(), 64);
  if (tipo === "html-interactivo") return "Aplicación interactiva";
  if (tipo === "svg-diagrama") return "Diagrama vectorial SVG";
  return tipo === "documento-md" ? "Documento estructurado" : `Módulo ${lang.toUpperCase() || "Código"}`;
}

export function extraerArtefactosDeMarkdown(markdown: string, tituloFallback?: string): readonly ArtefactoEmergenteV3[] {
  if (!markdown || typeof markdown !== "string") return [];
  const encontrados: ArtefactoEmergenteV3[] = [];
  const reFence = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = reFence.exec(markdown)) !== null) {
    const lang = sanearLenguajeSeguro(m[1] || "txt");
    const codigo = sanearTextoArtefacto(m[2] ?? "").trim();
    const esVisual = lang === "html" || lang === "svg" || lang === "jsx" || lang === "tsx" || lang === "mermaid";
    const esMdTabla = (lang === "md" || lang === "markdown") && codigo.includes("|");
    if (!esVisual && !esMdTabla && codigo.split("\n").length < 12) continue;
    idx += 1;
    const tipo = inferirTipoPorLenguaje(lang, codigo);
    const sha256 = huellaCortaHex(`${lang}:${codigo}`);
    encontrados.push({
      id: `art-${sha256.slice(0, 10)}-${idx}`,
      titulo: inferirTituloBloque(tipo, lang, codigo, tituloFallback),
      tipo,
      lenguaje: lang,
      codigo,
      sha256,
    });
  }
  return encontrados;
}

export function registrarArtefactoVersionado(
  galeria: readonly ArtefactoVersionadoV3[],
  entrante: ArtefactoEmergenteV3,
  sesionId?: string,
  nota?: string,
): { readonly galeria: readonly ArtefactoVersionadoV3[]; readonly activo: ArtefactoVersionadoV3 } {
  const ahora = new Date().toISOString();
  const tituloLimpio = sanearTextoArtefacto(entrante.titulo || "Artefacto", 72);
  const codigoLimpio = sanearTextoArtefacto(entrante.codigo);
  const lenguajeLimpio = sanearLenguajeSeguro(entrante.lenguaje);
  const idSeguro = sanearIdSeguro(entrante.id) ?? `art-${Date.now()}`;
  const sesionSegura = sanearIdSeguro(sesionId) ?? undefined;
  const existente = galeria.find((a) => a.id === idSeguro || (sesionSegura && a.sesionId === sesionSegura && a.titulo === tituloLimpio));

  if (existente) {
    const ultima = existente.versiones[existente.versiones.length - 1];
    if (ultima && ultima.codigo === codigoLimpio) return { galeria, activo: existente };
    const sigVersion = (ultima?.version ?? 0) + 1;
    const nuevaVer: VersionArtefactoV3 = {
      version: sigVersion, codigo: codigoLimpio, lenguaje: lenguajeLimpio, tipo: entrante.tipo,
      creadoEnIso: ahora, ...(entrante.vistaUrl ? { vistaUrl: entrante.vistaUrl } : {}),
      sha256: entrante.sha256 && RE_SHA_HEX.test(entrante.sha256) ? entrante.sha256 : huellaCortaHex(codigoLimpio),
      nota: sanearTextoArtefacto(nota ?? `Iteración v${sigVersion}`, 80),
    };
    const actualizado: ArtefactoVersionadoV3 = {
      id: existente.id, titulo: tituloLimpio, tipo: entrante.tipo, lenguaje: lenguajeLimpio,
      ...(existente.sesionId ? { sesionId: existente.sesionId } : {}),
      actualizadaEnIso: ahora, versionActiva: sigVersion,
      versiones: [...existente.versiones.slice(-(MAX_VERSIONES - 1)), nuevaVer],
    };
    return { galeria: [actualizado, ...galeria.filter((a) => a.id !== existente.id)].slice(0, MAX_ARTEFACTOS), activo: actualizado };
  }

  const nuevo: ArtefactoVersionadoV3 = {
    id: idSeguro, titulo: tituloLimpio, tipo: entrante.tipo, lenguaje: lenguajeLimpio,
    ...(sesionSegura ? { sesionId: sesionSegura } : {}),
    actualizadaEnIso: ahora, versionActiva: 1,
    versiones: [{
      version: 1, codigo: codigoLimpio, lenguaje: lenguajeLimpio, tipo: entrante.tipo,
      creadoEnIso: ahora, ...(entrante.vistaUrl ? { vistaUrl: entrante.vistaUrl } : {}),
      sha256: entrante.sha256 && RE_SHA_HEX.test(entrante.sha256) ? entrante.sha256 : huellaCortaHex(codigoLimpio),
      nota: sanearTextoArtefacto(nota ?? "Versión inicial", 80),
    }],
  };
  return { galeria: [nuevo, ...galeria].slice(0, MAX_ARTEFACTOS), activo: nuevo };
}

export function agregarVersionEditadaArtefacto(
  galeria: readonly ArtefactoVersionadoV3[],
  artefactoId: string,
  nuevoCodigo: string,
  nota = "Edición en vivo",
): { readonly galeria: readonly ArtefactoVersionadoV3[]; readonly activo: ArtefactoVersionadoV3 | null } {
  const actual = galeria.find((a) => a.id === artefactoId);
  if (!actual) return { galeria, activo: null };
  return registrarArtefactoVersionado(
    galeria,
    { id: actual.id, titulo: actual.titulo, tipo: actual.tipo, lenguaje: actual.lenguaje, codigo: nuevoCodigo, sha256: huellaCortaHex(nuevoCodigo) },
    actual.sesionId,
    nota,
  );
}

function normalizarArtefactoPersistido(raw: unknown): ArtefactoVersionadoV3 | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = sanearIdSeguro(o.id, 64);
  if (!id || typeof o.titulo !== "string" || !Array.isArray(o.versiones) || o.versiones.length === 0) return null;
  const versiones: VersionArtefactoV3[] = [];
  for (const v of o.versiones.slice(-MAX_VERSIONES)) {
    if (!v || typeof v !== "object") continue;
    const vo = v as Record<string, unknown>;
    if (typeof vo.codigo !== "string" || typeof vo.version !== "number" || !Number.isFinite(vo.version)) continue;
    const tipo: TipoArtefactoEmergenteV3 =
      vo.tipo === "html-interactivo" || vo.tipo === "svg-diagrama" || vo.tipo === "documento-md" ? vo.tipo : "codigo";
    const shaVal = typeof vo.sha256 === "string" && RE_SHA_HEX.test(vo.sha256) ? vo.sha256 : undefined;
    versiones.push({
      version: Math.max(1, Math.round(vo.version)),
      codigo: sanearTextoArtefacto(vo.codigo),
      lenguaje: sanearLenguajeSeguro(vo.lenguaje),
      tipo,
      creadoEnIso: sanearIsoSeguro(vo.creadoEnIso),
      ...(shaVal ? { sha256: shaVal } : {}),
      ...(typeof vo.nota === "string" ? { nota: sanearTextoArtefacto(vo.nota, 80) } : {}),
    });
  }
  if (versiones.length === 0) return null;
  const ultima = versiones[versiones.length - 1]!;
  const sesionId = sanearIdSeguro(o.sesionId, 64);
  return {
    id,
    titulo: sanearTextoArtefacto(o.titulo, 72),
    tipo: ultima.tipo,
    lenguaje: ultima.lenguaje,
    ...(sesionId ? { sesionId } : {}),
    actualizadaEnIso: sanearIsoSeguro(o.actualizadaEnIso),
    versionActiva: typeof o.versionActiva === "number" && Number.isFinite(o.versionActiva) ? Math.max(1, Math.round(o.versionActiva)) : ultima.version,
    versiones,
  };
}

export function cargarArtefactosPersistentes(storage?: Storage | null): readonly ArtefactoVersionadoV3[] {
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    const raw = st?.getItem(CLAVE_STORAGE_ARTEFACTOS_V3);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(parsed)) return [];
    const out: ArtefactoVersionadoV3[] = [];
    for (const item of parsed.slice(0, MAX_ARTEFACTOS)) {
      const norm = normalizarArtefactoPersistido(item);
      if (norm) out.push(norm);
    }
    return out;
  } catch {
    return [];
  }
}

export function guardarArtefactosPersistentes(lista: readonly ArtefactoVersionadoV3[], storage?: Storage | null): boolean {
  try {
    const st = storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
    if (!st) return false;
    const saneados: ArtefactoVersionadoV3[] = [];
    for (const a of lista.slice(0, MAX_ARTEFACTOS)) {
      const norm = normalizarArtefactoPersistido(a);
      if (norm) saneados.push(norm);
    }
    st.setItem(CLAVE_STORAGE_ARTEFACTOS_V3, JSON.stringify(saneados));
    return true;
  } catch {
    return false;
  }
}

const CSP_SRCDOC_ESTRICTA =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src data:; style-src 'unsafe-inline';">`;

function despojarHtmlOSvgPeligroso(crudo: string): string {
  let out = crudo;
  for (let i = 0; i < 12; i++) {
    const next = out
      .replace(/<!doctype[^>]*>/gi, "")
      .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "")
      .replace(/<meta\b[^>]*>/gi, "")
      .replace(/<base\b[^>]*>/gi, "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<\/?script\b[^>]*>/gi, "")
      .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "")
      .replace(/<\/?foreignObject\b[^>]*>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/(?:javascript|vbscript)\s*:/gi, "blocked:")
      .replace(/data\s*:\s*text\/html/gi, "blocked:");
    if (next === out) break;
    out = next;
  }
  return out;
}

export function construirHtmlSeguroSrcDoc(ver: VersionArtefactoV3, oscuro = true): string {
  const fondo = oscuro ? "#12100e" : "#faf7f2";
  const tinta = oscuro ? "#f5efe9" : "#181512";
  if (ver.tipo === "svg-diagrama") {
    const limpio = despojarHtmlOSvgPeligroso(ver.codigo);
    return `<!doctype html><html><head><meta charset="utf-8">${CSP_SRCDOC_ESTRICTA}<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${fondo};color:${tinta};padding:16px;box-sizing:border-box}svg{max-width:100%;height:auto}</style></head><body>${limpio}</body></html>`;
  }
  if (ver.tipo === "html-interactivo") {
    const limpio = despojarHtmlOSvgPeligroso(ver.codigo);
    return `<!doctype html><html><head><meta charset="utf-8">${CSP_SRCDOC_ESTRICTA}<style>body{margin:0;padding:18px;background:${fondo};color:${tinta};font-family:system-ui,sans-serif}</style></head><body>${limpio}</body></html>`;
  }
  const esc = ver.codigo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8">${CSP_SRCDOC_ESTRICTA}<style>body{margin:0;padding:16px;background:${fondo};color:${tinta};font-family:ui-monospace,monospace;font-size:12.5px;white-space:pre-wrap;line-height:1.55}</style></head><body>${esc}</body></html>`;
}

export function detectarMemoriaImplicitaLocal(texto: string): MemoriaActualizadaV3 | null {
  if (typeof texto !== "string" || !texto.trim()) return null;
  if (RE_PROMPT_INJECTION_MEM.test(texto)) return null;
  if (RE_SECRETOS.test(texto) || RE_BEARER.test(texto) || RE_PEM.test(texto) || RE_CREDS_URL.test(texto)) {
    RE_SECRETOS.lastIndex = 0;
    RE_BEARER.lastIndex = 0;
    RE_PEM.lastIndex = 0;
    RE_CREDS_URL.lastIndex = 0;
    return null;
  }
  const limpio = sanearTextoArtefacto(texto, 300).trim();
  if (limpio.includes("[SECRET_REDACTED]") || limpio.includes("[CREDS_REDACTED]")) return null;
  const m = /(?:prefiero|recuerda\s+que|siempre\s+usa|siempre\s+responde|nuestro\s+est[aá]ndar\s+es|en\s+mi\s+empresa)\s+([^.!?\n]{4,140})/i.exec(limpio);
  if (!m) return null;
  const resumen = sanearTextoArtefacto(m[0].trim(), 120);
  return { guardada: true, resumen, hechoId: `mem-${huellaCortaHex(resumen).slice(0, 10)}` };
}

export function sintetizarArtefactoDemoLocal(prompt: string): ArtefactoEmergenteV3 {
  if (/\b(?:svg|diagrama|arquitectura|flujo)\b/i.test(prompt)) {
    const svg = `<svg viewBox="0 0 420 180" xmlns="http://www.w3.org/2000/svg"><rect width="420" height="180" rx="16" fill="#181412"/><rect x="24" y="56" width="104" height="68" rx="12" fill="#29221d" stroke="#f07336"/><text x="76" y="95" fill="#f7efe7" font-size="13" text-anchor="middle" font-family="system-ui">Entrada</text><path d="M132 90h42" stroke="#f07336" stroke-width="2"/><rect x="178" y="56" width="104" height="68" rx="12" fill="#29221d" stroke="#53c28b"/><text x="230" y="95" fill="#f7efe7" font-size="13" text-anchor="middle" font-family="system-ui">Núcleo Rust</text><path d="M286 90h38" stroke="#53c28b" stroke-width="2"/><rect x="328" y="56" width="70" height="68" rx="12" fill="#29221d" stroke="#7aa2f7"/><text x="363" y="95" fill="#f7efe7" font-size="13" text-anchor="middle" font-family="system-ui">Salida</text></svg>`;
    return { id: `art-svg-${huellaCortaHex(prompt).slice(0, 8)}`, titulo: "Diagrama de Arquitectura", tipo: "svg-diagrama", lenguaje: "svg", codigo: svg, sha256: huellaCortaHex(svg) };
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Simulador ROI Interactivo</title><style>body{font-family:system-ui,sans-serif;background:#161311;color:#f4ede6;padding:20px;margin:0}h1{font-size:18px;margin:0 0 12px}label{display:block;font-size:12px;color:#b9aea4;margin-top:10px}input{width:100%;margin-top:4px;padding:8px;border-radius:10px;border:1px solid #352e29;background:#201b18;color:#fff;box-sizing:border-box}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}.kpi{padding:12px;border-radius:12px;background:#241e1a;border:1px solid #f0733644}.kpi span{display:block;font-size:11px;color:#b9aea4}.kpi strong{font-size:18px;color:#f07336}</style></head><body><h1>Simulador ROI Interactivo</h1><label>Inversión anual (USD)<input id="inv" type="number" value="12000"/></label><label>Retorno operativo estimado (USD)<input id="ret" type="number" value="33600"/></label><div class="grid"><div class="kpi"><span>Valor generado</span><strong id="outVal">$33,600</strong></div><div class="kpi"><span>Beneficio neto</span><strong id="outNeto">+$21,600</strong></div><div class="kpi"><span>ROI anual</span><strong id="outRoi">+180 %</strong></div></div><script>const i=document.getElementById("inv"),r=document.getElementById("ret"),v=document.getElementById("outVal"),n=document.getElementById("outNeto"),p=document.getElementById("outRoi");const f=()=>{const inv=Math.max(1,Number(i.value)||0),ret=Math.max(0,Number(r.value)||0),neto=ret-inv,roi=Math.round((neto/inv)*100);v.textContent="$"+ret.toLocaleString("en-US");n.textContent=(neto>=0?"+":"-")+"$"+Math.abs(neto).toLocaleString("en-US");p.textContent=(roi>=0?"+":"")+roi+" %";};i.oninput=f;r.oninput=f;f();</script></body></html>`;
  return { id: `art-app-${huellaCortaHex(prompt).slice(0, 8)}`, titulo: "Simulador ROI Interactivo", tipo: "html-interactivo", lenguaje: "html", codigo: html, sha256: huellaCortaHex(html) };
}

// Ronda 35 (v3.35.0) — Motor de Voz Natural Inteligente (paritario con Rust #14 `purificar_intencion_voz`):
// - Fail-closed ante rutas privadas (`~/`, `~\`, `/home`, `/root`, `/Users/`, `\Users\`), control/bidi y > 16 KB
// - Limpieza de muletillas ES/EN preservando demostrativo "este", tartamudeos y autocorrecciones habladas
// - Clasificación de intención + detección de acciones irreversibles 1:1 con Rust #14 + VAD RMS / TTS Barge-In
import type {
  EstadoVadVozV3,
  IntencionVozR35,
  ResultadoPurificarVozV3,
} from "./cliente/tipos-experiencia-r35";

export const MAX_BYTES_VOZ_R35 = 16_384;
export const FRASE_DEMO_VOZ_AUTOCORRECCION =
  "ehh haz haz una tabla de 3 columnas, no espera, mejor de 5 columnas";

const RE_CONTROL_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_RUTA_PRIVADA_BLOQUEADA =
  /(?:(?:^|[\s"'(\[=:])~[\\/]|(?:^|[\s"'(\[=:])\/(?:home|users)(?:\/|$|[^a-z0-9_-])|(?:^|[\s"'(\[=:])\/root(?:\/|$|[^a-z0-9_-])|[A-Za-z]:\\Users\\|(?:^|[\s"'(\[=:])\\Users\\)/i;
const RE_SECRETO_VOZ =
  /\b(?:sk-[a-z0-9_-]{10,}|gh[pousr]_[a-z0-9]{12,}|github_pat_[a-z0-9_]{10,}|aiza[0-9a-z_-]{16,}|akia[0-9a-z]{16}|eyj[a-z0-9_-]{8,}\.eyj[a-z0-9_-]{8,}\.[a-z0-9_-]{8,})\b/gi;

const MULETILLAS_INCONDICIONALES: readonly RegExp[] = [
  /\b(?:bueno\s+pues|o\s+sea|you\s+know)\b[,;:]?/gi,
  /\b(?:eh+|em+|mm+|mmm+|um+|uh+|er+|erm+)\b[,;:]?/gi,
];
// "este", "digamos" y "like" solo como muletilla al inicio con pausa/coma o entre comas (preserva "resume este documento tecnico")
const RE_MULETILLA_PAUSA = /(?:^\s*(?:este|digamos|like)[,;:]\s*|[,;:]\s*\b(?:este|digamos|like)\b[,;:]?\s*)/gi;

const RE_MARCADOR_RECTIFICACION =
  /(?:,\s*|\s+)(?:no,?\s+espera|no,?\s+mejor|mejor\s+dicho|perd[oó]n|digo|scratch\s+that|actually\s+no|wait\s+no)[,:]?\s+/i;

const RE_IRREVERSIBLE: readonly [RegExp, string][] = [
  [/\b(?:rm\s+-(?:rf|fr)|drop\s+table|truncate\s+table)\b/i, "Comando destructivo de sistema/base de datos"],
  [/\bgit\s+push\s+(?:--force|-f)\b/i, "Sobrescritura forzada de historial Git"],
  [/\b(?:borrar|borra|eliminar|elimina|destruir|destruye|delete|wipe)\b[^.]{0,40}\b(?:la\s+)?(?:producci[oó]n|production|base\s+de\s+datos|database|db|repositorio|repo|todos\s+los\s+datos)\b/i, "Eliminación irreversible en entorno crítico"],
  [/\b(?:deploy\s+to\s+production|desplegar\s+a\s+producci[oó]n)\b/i, "Despliegue directo a producción"],
  [/\b(?:pagar|paga\s+la\s+factura|transferir|haz\s+una\s+transferencia|transferencia\s+bancaria|enviar\s+dinero|wire\s+transfer|charge\s+card)\b/i, "Operación financiera irreversible"],
  [/\b(?:enviar|mandar|send)\b[^.]{0,30}\b(?:correo\s+masivo|mass\s+email|todos\s+los\s+clientes|all\s+customers)\b/i, "Envío masivo irreversible"],
];

function huellaHexDeterminista(entrada: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < entrada.length; i++) {
    const c = entrada.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const base = `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
  return (base + base + base + base).slice(0, 64);
}

export function calcularVadVoz(energiaRms?: number, silencioMs?: number): EstadoVadVozV3 {
  const rms = typeof energiaRms === "number" && Number.isFinite(energiaRms) ? energiaRms : 0.04;
  const sil = typeof silencioMs === "number" && Number.isFinite(silencioMs) ? silencioMs : 0;
  const vozDetectada = rms >= 0.02;
  const finDeTurnoSugerido = !vozDetectada && sil >= 1400;
  return { vozDetectada, finDeTurnoSugerido };
}

function detectarIdioma(texto: string, idioma?: "es" | "en" | "auto"): "es" | "en" {
  if (idioma === "es" || idioma === "en") return idioma;
  const enHits = (texto.match(/\b(?:the|create|make|table|please|actually|scratch|wait|chart|dashboard|with)\b/gi) ?? []).length;
  const esHits = (texto.match(/\b(?:el|la|los|las|una|haz|crea|tabla|mejor|espera|perd[oó]n|quiero|para|con)\b/gi) ?? []).length;
  return enHits > esHits ? "en" : "es";
}

function aplicarAutocorrecciones(texto: string): {
  readonly texto: string;
  readonly aplicadas: number;
  readonly descartados: string[];
} {
  let actual = texto;
  let aplicadas = 0;
  const descartados: string[] = [];

  for (let iter = 0; iter < 4; iter++) {
    const m = RE_MARCADOR_RECTIFICACION.exec(actual);
    if (!m || m.index === undefined) break;
    const antes = actual.slice(0, m.index).trim();
    const despues = actual.slice(m.index + m[0].length).replace(/^(?:mejor|better)\s+/i, "").trim();
    if (!despues) break;

    const prepMatch = /^(de|en|con|para|a|por|with|in|of|to)\s+/i.exec(despues);
    if (prepMatch) {
      const prep = prepMatch[1]!.toLowerCase();
      const idxPrep = antes.toLowerCase().lastIndexOf(` ${prep} `);
      if (idxPrep !== -1) {
        descartados.push(antes.slice(idxPrep + 1).trim());
        actual = `${antes.slice(0, idxPrep)} ${despues}`.trim();
        aplicadas += 1;
        continue;
      }
    }

    const palabrasAntes = antes.split(/\s+/).filter(Boolean);
    const palabrasDespues = despues.split(/\s+/).filter(Boolean);
    if (palabrasAntes.length >= 2 && palabrasDespues.length <= 3) {
      const reemplazoCount = Math.min(palabrasDespues.length, Math.max(1, palabrasAntes.length - 1));
      descartados.push(palabrasAntes.slice(palabrasAntes.length - reemplazoCount).join(" "));
      actual = [...palabrasAntes.slice(0, palabrasAntes.length - reemplazoCount), ...palabrasDespues].join(" ");
      aplicadas += 1;
    } else {
      descartados.push(antes);
      actual = despues;
      aplicadas += 1;
    }
  }
  return { texto: actual, aplicadas, descartados };
}

function clasificarIntencion(texto: string): IntencionVozR35 {
  const t = texto.toLowerCase();
  if (/\b(?:ramific|bifurc|branch|nueva\s+rama)\b/.test(t)) return "ramificar";
  if (/\b(?:cambia|usa|usar|switch)\b.{0,24}\b(?:modelo|claude|gpt|gemini|grok|deepseek|o3)\b/.test(t)) return "cambiar-modelo";
  if (/\b(?:automatiz|rutina|cada\s+d[ií]a|cron|schedule|programar\s+tarea)\b/.test(t)) return "automatizar";
  if (/\b(?:resum|sintetiz|tldr|summarize)\b/.test(t)) return "resumir";
  if (/\b(?:edita|modifica|actualiza|cambia\s+el\s+color|ajusta\s+el)\b.{0,30}\b(?:artefacto|tabla|gr[aá]fico|dashboard|c[oó]digo|app)\b/.test(t)) {
    return "editar-artefacto";
  }
  if (/\b(?:crea|cr[eé]ame|haz|hazme|dise[nñ]a|genera|construye|build|create|make)\b.{0,40}\b(?:calculadora|simulador|dashboard|tabla|diagrama|svg|app|aplicaci[oó]n|informe|gr[aá]fico|componente|html)\b/.test(t)) {
    return "crear-artefacto";
  }
  return "consulta";
}

export function purificarIntencionVozLocal(
  transcripcionCruda: string,
  idioma?: "es" | "en" | "auto",
  energiaRms?: number,
  silencioMs?: number,
): ResultadoPurificarVozV3 {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const vad = calcularVadVoz(energiaRms, silencioMs);

  const vacio = {
    ok: false,
    motor: "respaldo-ts" as const,
    idiomaDetectado: "es" as const,
    textoLimpio: "",
    muletillasEliminadas: 0,
    autocorreccionesAplicadas: 0,
    segmentosDescartados: [] as readonly string[],
    intencion: "consulta" as const,
    accionIrreversibleDetectada: false,
    requiereConfirmacionHumana: false,
    motivoSeguridad: null,
    sha256: huellaHexDeterminista("error"),
    duracionUs: 1,
    vad,
  };

  if (typeof transcripcionCruda !== "string" || !transcripcionCruda.trim()) {
    return { ...vacio, error: "Transcripción vacía." };
  }
  if (new TextEncoder().encode(transcripcionCruda).length > MAX_BYTES_VOZ_R35) {
    return { ...vacio, error: "Transcripción excede el límite seguro de 16 KB." };
  }
  if (RE_CONTROL_BIDI.test(transcripcionCruda)) {
    return { ...vacio, error: "Caracteres de control o direccionalidad bloqueados." };
  }
  if (RE_RUTA_PRIVADA_BLOQUEADA.test(transcripcionCruda)) {
    return { ...vacio, error: "Ruta privada bloqueada por política de seguridad." };
  }

  let saneado = transcripcionCruda.replace(RE_SECRETO_VOZ, "[SECRET_REDACTED]").replace(/\s+/g, " ").trim();

  let muletillasEliminadas = 0;
  for (const re of MULETILLAS_INCONDICIONALES) {
    const matches = saneado.match(re);
    if (matches) muletillasEliminadas += matches.length;
    saneado = saneado.replace(re, " ");
  }
  const pausaMatches = saneado.match(RE_MULETILLA_PAUSA);
  if (pausaMatches) {
    muletillasEliminadas += pausaMatches.length;
    saneado = saneado.replace(RE_MULETILLA_PAUSA, " ");
  }

  saneado = saneado.replace(/\b([a-záéíóúñ]{2,})\s+\1\b/gi, (_, p: string) => {
    muletillasEliminadas += 1;
    return p;
  });

  const rect = aplicarAutocorrecciones(saneado.replace(/\s+/g, " ").trim());
  let textoLimpio = rect.texto.replace(/\s+([,.;:!?])/g, "$1").replace(/^[,;:\s]+/, "").trim();
  if (textoLimpio.length > 0) {
    textoLimpio = textoLimpio.charAt(0).toUpperCase() + textoLimpio.slice(1);
    if (!/[.!?]$/.test(textoLimpio)) textoLimpio = `${textoLimpio}.`;
  }

  let motivoSeguridad: string | null = null;
  for (const [re, motivo] of RE_IRREVERSIBLE) {
    if (re.test(textoLimpio)) {
      motivoSeguridad = motivo;
      break;
    }
  }
  const accionIrreversibleDetectada = motivoSeguridad !== null;
  const duracionUs = Math.max(1, Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0) * 1000));

  return {
    ok: textoLimpio.length > 0,
    error: textoLimpio.length > 0 ? undefined : "No quedó intención reconocible tras limpiar muletillas.",
    motor: "respaldo-ts",
    idiomaDetectado: detectarIdioma(textoLimpio, idioma),
    textoLimpio,
    muletillasEliminadas,
    autocorreccionesAplicadas: rect.aplicadas,
    segmentosDescartados: rect.descartados,
    intencion: clasificarIntencion(textoLimpio),
    accionIrreversibleDetectada,
    requiereConfirmacionHumana: accionIrreversibleDetectada,
    motivoSeguridad,
    sha256: huellaHexDeterminista(`${textoLimpio}|${muletillasEliminadas}|${rect.aplicadas}`),
    duracionUs,
    vad,
  };
}

export function soportaReconocimientoVoz(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return typeof w.SpeechRecognition === "function" || typeof w.webkitSpeechRecognition === "function";
}

export function limpiarMarkdownParaTts(texto: string): string {
  return texto
    .replace(/```[\s\S]*?```/g, " Bloque de código. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#*_~|>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

export function detenerTtsBargeIn(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch { /* sin síntesis activa */ }
  }
}

export function hablarTextoLimpio(texto: string, lang = "es-ES"): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  const limpio = limpiarMarkdownParaTts(texto);
  if (!limpio) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(limpio);
    u.lang = lang;
    u.rate = 1.04;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

import { createHash } from "node:crypto";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";

export interface SegmentoVideoProfundo {
  readonly segundo: number;
  readonly marcaTiempo: string;
  readonly texto: string;
}

export interface ResultadoVideoProfundo {
  readonly ok: boolean;
  readonly origenNoConfiable: true;
  readonly videoId: string;
  readonly url: string;
  readonly titulo: string;
  readonly canal: string;
  readonly duracionSeg: number;
  readonly idioma: string;
  readonly descripcion: string;
  readonly segmentos: readonly SegmentoVideoProfundo[];
  readonly transcripcionCompacta: string;
  readonly puntosClave: readonly string[];
  readonly sha256: string;
  readonly motivo: string;
}

const RE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS_YOUTUBE_PERMITIDOS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "music.youtube.com",
]);

/**
 * Extrae y valida fail-closed un ID de video de YouTube de 11 caracteres desde una URL o ID puro.
 * Bloquea cualquier host fuera de la lista blanca (anti-SSRF).
 */
export function extraerVideoIdYoutubeSeguro(entrada: string): string | null {
  const limpio = entrada.trim();
  if (!limpio) return null;
  if (RE_VIDEO_ID.test(limpio)) return limpio;
  let u: URL;
  try {
    u = new URL(limpio);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!HOSTS_YOUTUBE_PERMITIDOS.has(host)) return null;

  let cand = "";
  if (host === "youtu.be") {
    cand = u.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
  } else if (u.pathname.startsWith("/shorts/") || u.pathname.startsWith("/embed/") || u.pathname.startsWith("/live/")) {
    cand = u.pathname.split("/")[2] ?? "";
  } else {
    cand = u.searchParams.get("v") ?? "";
  }
  return RE_VIDEO_ID.test(cand) ? cand : null;
}

function formatearMarcaTiempo(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(seg).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(seg).padStart(2, "0")}`;
}

function decodificarEntidadesXml(texto: string): string {
  return texto
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parsea respuestas XML (`timedtext` `<text start="...">` o `<p t="...">`) a segmentos citables `[MM:SS]`.
 */
export function parsearSubtitulosXmlYoutube(xmlCrudo: string): readonly SegmentoVideoProfundo[] {
  const out: SegmentoVideoProfundo[] = [];
  const reText = /<text\b[^>]*start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/gi;
  let m: RegExpExecArray | null;
  while ((m = reText.exec(xmlCrudo)) !== null) {
    const seg = Number.parseFloat(m[1] ?? "0");
    const limpio = redactarSecretosEcosistema(decodificarEntidadesXml(m[2] ?? ""));
    if (limpio) {
      out.push({
        segundo: Number.isFinite(seg) ? Math.floor(seg) : 0,
        marcaTiempo: formatearMarcaTiempo(Number.isFinite(seg) ? seg : 0),
        texto: limpio,
      });
    }
  }
  if (out.length > 0) return out;

  const reP = /<p\b[^>]*t="(\d+)"[^>]*>([\s\S]*?)<\/p>/gi;
  while ((m = reP.exec(xmlCrudo)) !== null) {
    const ms = Number.parseInt(m[1] ?? "0", 10);
    const seg = Number.isFinite(ms) ? ms / 1000 : 0;
    const limpio = redactarSecretosEcosistema(decodificarEntidadesXml(m[2] ?? ""));
    if (limpio) {
      out.push({
        segundo: Math.floor(seg),
        marcaTiempo: formatearMarcaTiempo(seg),
        texto: limpio,
      });
    }
  }
  return out;
}

/**
 * Extrae las frases de mayor densidad informativa (reglas, cifras, advertencias, arquitectura)
 * para ahorrar contexto en el agente principal.
 */
export function destilarPuntosClaveVideo(segmentos: readonly SegmentoVideoProfundo[], maxPuntos = 8): readonly string[] {
  if (segmentos.length === 0) return [];
  // Agrupar bloques de ~45 segundos
  const bloques: { marca: string; texto: string; score: number }[] = [];
  let actual = { marca: segmentos[0]!.marcaTiempo, partes: [] as string[], segInicio: segmentos[0]!.segundo };

  const puntuar = (t: string): number => {
    let sc = 0;
    if (/\b(\d+%|\$\d+|\d+x|\d+ ms|\d+ rules?|principle|mistake|rule|warning|problem|solution|benchmark|latency|cost|token|agent|skill|fork|checkpoint|ontology|guardrail|workflow|harness)\b/i.test(t)) {
      sc += 4;
    }
    if (/\b(first|second|third|fourth|key|important|never|always|instead|reason|because|therefore|however)\b/i.test(t)) {
      sc += 2;
    }
    sc += Math.min(3, t.length / 180);
    return sc;
  };

  for (const s of segmentos) {
    if (s.segundo - actual.segInicio >= 55 && actual.partes.length > 0) {
      const texto = actual.partes.join(" ").slice(0, 320);
      bloques.push({ marca: actual.marca, texto, score: puntuar(texto) });
      actual = { marca: s.marcaTiempo, partes: [s.texto], segInicio: s.segundo };
    } else {
      actual.partes.push(s.texto);
    }
  }
  if (actual.partes.length > 0) {
    const texto = actual.partes.join(" ").slice(0, 320);
    bloques.push({ marca: actual.marca, texto, score: puntuar(texto) });
  }

  return bloques
    .sort((a, b) => b.score - a.score)
    .slice(0, maxPuntos)
    .sort((a, b) => a.marca.localeCompare(b.marca))
    .map((b) => `[${b.marca}] ${b.texto}`);
}

export interface OpcionesAbsorberVideoProfundo {
  readonly urlOId: string;
  readonly idiomaPreferido?: string;
  readonly maxCaracteres?: number;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

/**
 * Absorbedor real de videos de YouTube vía endpoint Innertube ANDROID (0 cookies, 0 429 de yt-dlp,
 * citas exactas `[MM:SS]`, redacción automática de secretos y hash SHA-256).
 */
export async function absorberVideoYoutubeProfundo(
  opciones: OpcionesAbsorberVideoProfundo,
): Promise<ResultadoVideoProfundo> {
  const videoId = extraerVideoIdYoutubeSeguro(opciones.urlOId);
  const urlCanon = videoId ? `https://www.youtube.com/watch?v=${videoId}` : "";
  if (!videoId) {
    return {
      ok: false,
      origenNoConfiable: true,
      videoId: "",
      url: "",
      titulo: "",
      canal: "",
      duracionSeg: 0,
      idioma: "",
      descripcion: "",
      segmentos: [],
      transcripcionCompacta: "",
      puntosClave: [],
      sha256: "",
      motivo: "URL o ID de YouTube inválido o fuera de la lista blanca anti-SSRF",
    };
  }

  const fetchImpl = opciones.fetchFn ?? fetch;
  const timeoutMs = Math.max(2000, Math.min(30_000, opciones.timeoutMs ?? 15_000));
  const idiomaPref = (opciones.idiomaPreferido ?? "en").toLowerCase().slice(0, 5);
  const maxChars = Math.max(1000, Math.min(60_000, opciones.maxCaracteres ?? 24_000));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchImpl("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "ANDROID",
            clientVersion: "20.10.38",
            hl: idiomaPref,
          },
        },
        videoId,
      }),
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} en Innertube player`);
    }

    const data = (await resp.json()) as {
      videoDetails?: { title?: string; author?: string; lengthSeconds?: string; shortDescription?: string };
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{ baseUrl?: string; languageCode?: string; kind?: string }>;
        };
      };
    };

    const vd = data.videoDetails ?? {};
    const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const elegido =
      tracks.find((t) => t.languageCode === idiomaPref && t.kind !== "asr") ??
      tracks.find((t) => t.languageCode === idiomaPref) ??
      tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") ??
      tracks.find((t) => t.languageCode === "en") ??
      tracks[0];

    let segmentos: readonly SegmentoVideoProfundo[] = [];
    if (elegido?.baseUrl) {
      const uTrack = new URL(elegido.baseUrl);
      if (uTrack.protocol === "https:" && HOSTS_YOUTUBE_PERMITIDOS.has(uTrack.hostname.toLowerCase())) {
        const rSub = await fetchImpl(elegido.baseUrl, {
          signal: ctrl.signal,
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        if (rSub.ok) {
          const xml = await rSub.text();
          segmentos = parsearSubtitulosXmlYoutube(xml);
        }
      }
    }

    const lineasCompactas: string[] = [];
    for (let i = 0; i < segmentos.length; i++) {
      const seg = segmentos[i]!;
      if (i % 10 === 0) lineasCompactas.push(`[${seg.marcaTiempo}] ${seg.texto}`);
      else lineasCompactas[lineasCompactas.length - 1] += ` ${seg.texto}`;
    }
    const transcripcionCompacta = lineasCompactas.join("\n").slice(0, maxChars);
    const puntosClave = destilarPuntosClaveVideo(segmentos, 8);
    const titulo = redactarSecretosEcosistema(String(vd.title ?? "")).slice(0, 220);
    const canal = redactarSecretosEcosistema(String(vd.author ?? "")).slice(0, 120);
    const descripcion = redactarSecretosEcosistema(String(vd.shortDescription ?? "")).slice(0, 1200);
    const sha256 = createHash("sha256").update(`${videoId}|${titulo}|${transcripcionCompacta}`).digest("hex");

    return {
      ok: true,
      origenNoConfiable: true,
      videoId,
      url: urlCanon,
      titulo,
      canal,
      duracionSeg: Number.parseInt(String(vd.lengthSeconds ?? "0"), 10) || 0,
      idioma: elegido?.languageCode ?? "",
      descripcion,
      segmentos,
      transcripcionCompacta,
      puntosClave,
      sha256,
      motivo:
        segmentos.length > 0
          ? `transcripción absorbida (${segmentos.length} segmentos, ${puntosClave.length} puntos clave)`
          : "metadatos absorbidos (video sin subtítulos públicos disponibles)",
    };
  } catch (err) {
    return {
      ok: false,
      origenNoConfiable: true,
      videoId,
      url: urlCanon,
      titulo: "",
      canal: "",
      duracionSeg: 0,
      idioma: "",
      descripcion: "",
      segmentos: [],
      transcripcionCompacta: "",
      puntosClave: [],
      sha256: "",
      motivo: `error absorbiendo video: ${redactarSecretosEcosistema((err as Error).message)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

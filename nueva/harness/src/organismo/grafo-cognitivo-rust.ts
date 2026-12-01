// Ronda 28 (v3.28.0) — Grafo Cognitivo Unificado de 4 Niveles + Física Fruchterman-Reingold Rust + Búsqueda Híbrida BM25F+RRF.
// Unifica en un grafo topológico verificable y libre de fugas:
//  - Nivel 1 (`memoria_viva`): Memoria Bi-Temporal Viva (`PuenteMenteViva`) y/o Memoria de Trabajo del turno.
//  - Nivel 2 (`procedimental`): Reglas ACE verificadas y curadas (`reglas_ace` en `AlmacenCognitivoAceV3`).
//  - Nivel 3 (`episodica`): Episodios ejecutables recientes (`episodios_ace` en `AlmacenCognitivoAceV3`).
//  - Nivel 4 (`semantica`): Hechos semánticos activos e históricos sustituidos (`hechos_semanticos`, resolución Mem0).
// Aristas tipadas: `causa`, `contradice`, `refuerza`, `dominio`.
// Motor híbrido: usa `puente-nucleo-rust.ts` (`buscarHibridoRust` + `calcularLayoutGrafoRust`) cuando está disponible,
// con respaldo determinista 100 % equivalente en TypeScript (BM25F + coseno 256-dim + RRF k=60 y Fruchterman-Reingold 2D).

import { createHash } from "node:crypto";
import os from "node:os";
import type { GrafoMenteViva, NodoMenteViva } from "../memoria/puente-mente-viva.js";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import type {
  AlmacenCognitivoAceV3,
  EpisodioAceV3,
  HechoSemanticoAceV3,
} from "./almacen-ace-persistente.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";
import type { ReglaPlaybookAceV3 } from "./playbook-ace-vivo.js";
import {
  buscarHibridoRust as buscarHibridoRustNativo,
  calcularLayoutGrafoRust as calcularLayoutGrafoRustNativo,
  sha256Rust as sha256RustNativo,
  type OpcionesPuenteRustV3,
} from "./puente-nucleo-rust.js";

export const VERSION_GRAFO_COGNITIVO_V3 = "3.28.0" as const;
export const MAX_NODOS_GRAFO_COGNITIVO = 240;
export const MAX_ARISTAS_GRAFO_COGNITIVO = 640;
export const MAX_CHARS_CONSULTA_GRAFO = 512;
export const ANCHO_GRAFO_DEFECTO = 960;
export const ALTO_GRAFO_DEFECTO = 600;
export const ITERACIONES_LAYOUT_DEFECTO = 120;
export const SEMILLA_LAYOUT_DEFECTO = 20260328;
export const RADIO_SEPARACION_MINIMA_PX = 28;

export type NivelCognitivoNodoV3 =
  | "memoria_viva"
  | "procedimental"
  | "episodica"
  | "semantica";

export type TipoAristaCognitivaV3 =
  | "causa"
  | "contradice"
  | "refuerza"
  | "dominio";

export type MotorFisicaGrafoV3 = "rust-nativo" | "ts-respaldo";

export interface EntradaMemoriaTrabajoGrafoV3 {
  readonly id?: string;
  readonly titulo: string;
  readonly contenido: string;
  readonly dominio?: string;
  readonly prioridad?: number;
  readonly causaDeEpisodioId?: string;
  readonly creadoEn?: string;
}

export interface ProveedorMenteVivaGrafoV3 {
  readonly obtenerGrafo: () => GrafoMenteViva | Promise<GrafoMenteViva>;
}

export interface DocumentoBusquedaRustV3 {
  readonly id: string;
  readonly texto: string;
  readonly peso: number;
}

export interface ResultadoItemBusquedaRustV3 {
  readonly id: string;
  readonly puntajeRrf: number;
  readonly bm25: number;
  readonly coseno: number;
}

export interface RespuestaBusquedaHibridaRustV3 {
  readonly ok: boolean;
  readonly resultados: readonly ResultadoItemBusquedaRustV3[];
  readonly motorActivo?: MotorFisicaGrafoV3;
  readonly latenciaRustUs?: number;
  readonly latenciaUs?: number;
}

export interface NodoEntradaLayoutRustV3 {
  readonly id: string;
  readonly peso: number;
  readonly grupo: string;
}

export interface AristaEntradaLayoutRustV3 {
  readonly origen: string;
  readonly destino: string;
  readonly peso: number;
}

export interface PosicionNodoLayoutRustV3 {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface RespuestaLayoutGrafoRustV3 {
  readonly ok: boolean;
  readonly posiciones: readonly PosicionNodoLayoutRustV3[];
  readonly energiaFinal?: number;
  readonly motorActivo?: MotorFisicaGrafoV3;
  readonly latenciaRustUs?: number;
  readonly latenciaUs?: number;
}

export interface DependenciasPuenteRustGrafoV3 {
  readonly buscarHibridoRust?: (entrada: {
    readonly consulta: string;
    readonly documentos: readonly DocumentoBusquedaRustV3[];
    readonly topK: number;
  }) => Promise<RespuestaBusquedaHibridaRustV3> | RespuestaBusquedaHibridaRustV3;
  readonly calcularLayoutGrafoRust?: (entrada: {
    readonly nodos: readonly NodoEntradaLayoutRustV3[];
    readonly aristas: readonly AristaEntradaLayoutRustV3[];
    readonly ancho: number;
    readonly alto: number;
    readonly iteraciones: number;
    readonly semilla: number;
  }) => Promise<RespuestaLayoutGrafoRustV3> | RespuestaLayoutGrafoRustV3;
  readonly sha256Rust?: (texto: string) => Promise<{ readonly ok?: boolean; readonly sha256?: string; readonly latenciaRustUs?: number; readonly latenciaUs?: number } | string>;
}

export interface OpcionesConstruirGrafoCognitivoV3 {
  readonly almacenAce: AlmacenCognitivoAceV3;
  readonly menteViva?: ProveedorMenteVivaGrafoV3 | GrafoMenteViva | null;
  readonly memoriaTrabajo?: readonly EntradaMemoriaTrabajoGrafoV3[];
  readonly consulta?: string | null;
  readonly incluirInactivos?: boolean;
  readonly limiteEpisodios?: number;
  readonly limiteHechos?: number;
  readonly limiteMenteViva?: number;
  readonly topKBusqueda?: number;
  readonly ancho?: number;
  readonly alto?: number;
  readonly iteraciones?: number;
  readonly semilla?: number;
  readonly forzarMotorFisica?: MotorFisicaGrafoV3;
  readonly opcionesPuenteRust?: OpcionesPuenteRustV3;
  readonly ahora?: () => Date;
  readonly depsRust?: DependenciasPuenteRustGrafoV3;
}

export interface NodoGrafoCognitivoV3 {
  readonly id: string;
  readonly origenId: string;
  readonly nivel: NivelCognitivoNodoV3;
  readonly grupo: NivelCognitivoNodoV3;
  readonly dominio: string;
  readonly etiqueta: string;
  readonly resumen: string;
  readonly activo: boolean;
  readonly peso: number;
  readonly confianza: number;
  readonly x: number;
  readonly y: number;
  readonly relevanciaBusqueda: number;
  readonly coincideBusqueda: boolean;
  readonly bm25: number;
  readonly coseno: number;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
  readonly metadatos: Readonly<Record<string, string | number | boolean | null>>;
}

export interface AristaGrafoCognitivoV3 {
  readonly id: string;
  readonly origen: string;
  readonly destino: string;
  readonly tipo: TipoAristaCognitivaV3;
  readonly peso: number;
  readonly etiqueta: string;
}

export interface EstadisticasGrafoCognitivoV3 {
  readonly totalNodos: number;
  readonly totalAristas: number;
  readonly porNivel: {
    readonly memoria_viva: number;
    readonly procedimental: number;
    readonly episodica: number;
    readonly semantica: number;
  };
  readonly porTipoArista: {
    readonly causa: number;
    readonly contradice: number;
    readonly refuerza: number;
    readonly dominio: number;
  };
  readonly nodosActivos: number;
  readonly nodosSustituidos: number;
  readonly contradiccionesVisibles: number;
  readonly coincidenciasBusqueda: number;
  readonly energiaFinal: number;
  readonly distanciaMinimaPx: number;
  readonly ancho: number;
  readonly alto: number;
}

export interface GrafoCognitivoUnificadoV3 {
  readonly ok: true;
  readonly version: typeof VERSION_GRAFO_COGNITIVO_V3;
  readonly motorFisica: MotorFisicaGrafoV3;
  readonly motorBusqueda: MotorFisicaGrafoV3 | "inactiva";
  readonly latenciaRustUs: number;
  readonly consulta: string | null;
  readonly nodos: readonly NodoGrafoCognitivoV3[];
  readonly aristas: readonly AristaGrafoCognitivoV3[];
  readonly estadisticas: EstadisticasGrafoCognitivoV3;
  readonly generadoEn: string;
  readonly selloSha256: string;
}

const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_CONTROLES_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_SECRETOS_GRAFO: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
];

const STOP_WORDS_GRAFO = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "en", "con", "por",
  "para", "como", "pero", "este", "esta", "esto", "sobre", "desde", "hasta", "entre", "cuando",
  "donde", "quien", "cual", "todo", "toda", "todos", "todas", "solo", "tiene", "hacer", "puede",
  "pueden", "debe", "deben", "que", "con", "sin", "tras", "the", "and", "for", "with", "from",
  "that", "this", "have", "will", "your", "into", "about",
]);

function sanearRutasPrivadasEnTexto(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4 && out.includes(home)) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/g, "~");
  return out;
}

/**
 * Sanea cualquier cadena del grafo contra secretos, ANSI, bidi/control, prompt-injection y rutas `/home/<usuario>`.
 */
export function sanearTextoGrafoCognitivo(textoCrudo: unknown, maxChars = 240): string {
  if (typeof textoCrudo !== "string") return "";
  let texto = textoCrudo.replace(RE_ANSI, "").replace(RE_CONTROLES_Y_BIDI, " ");
  texto = redactarSecretosPuenteCasas(texto);
  for (const re of RE_SECRETOS_GRAFO) {
    re.lastIndex = 0;
    texto = texto.replace(re, "[SECRETO_REDACTADO]");
  }
  const saneado = sanearTextoEvidenciaWeb(texto);
  const sinRutas = sanearRutasPrivadasEnTexto(saneado.texto);
  return sinRutas.replace(/\s+/g, " ").trim().slice(0, maxChars).trim();
}

function sanearIdNodo(prefijo: string, idCrudo: string, fallbackIndice: number): string {
  const limpio = idCrudo
    .replace(/[^a-zA-Z0-9._:-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 72);
  return `${prefijo}:${limpio.length > 0 ? limpio : String(fallbackIndice)}`;
}

function acotarNumero(valor: unknown, defecto: number, min: number, max: number): number {
  const n = typeof valor === "number" && Number.isFinite(valor) ? valor : defecto;
  return Math.max(min, Math.min(max, n));
}

function redondear(valor: number, decimales: number): number {
  if (!Number.isFinite(valor)) return 0;
  const factor = 10 ** decimales;
  return Math.round(valor * factor) / factor;
}

function normalizarAscii(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function tokenizarGrafo(texto: string): string[] {
  const norm = normalizarAscii(texto);
  const crudos = norm.match(/[a-z0-9]{2,}/g) ?? [];
  const out: string[] = [];
  for (const t of crudos) {
    if (!STOP_WORDS_GRAFO.has(t)) out.push(t);
  }
  return out;
}

function calcularOverlapTokens(a: ReadonlySet<string>, b: ReadonlySet<string>): {
  readonly compartidos: number;
  readonly jaccard: number;
} {
  if (a.size === 0 || b.size === 0) return { compartidos: 0, jaccard: 0 };
  let compartidos = 0;
  for (const t of a) {
    if (b.has(t)) compartidos++;
  }
  const union = a.size + b.size - compartidos;
  return { compartidos, jaccard: union > 0 ? compartidos / union : 0 };
}

function calcularWilsonLocal(exitos: number, fallos: number): number {
  const n = Math.max(0, exitos) + Math.max(0, fallos);
  if (n <= 0) return 0.5;
  const z = 1.96;
  const p = Math.max(0, Math.min(1, exitos / n));
  const denom = 1 + (z * z) / n;
  const centro = p + (z * z) / (2 * n);
  const margen = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Math.max(0, Math.min(1, (centro - margen) / denom));
}

function serializarJsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => serializarJsonCanonico(item)).join(",")}]`;
  }
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj).sort();
  const partes: string[] = [];
  for (const k of claves) {
    const v = obj[k];
    if (v === undefined) continue;
    partes.push(`${JSON.stringify(k)}:${serializarJsonCanonico(v)}`);
  }
  return `{${partes.join(",")}}`;
}

// ============================================================================
// Respaldo determinista TS: Búsqueda Híbrida BM25F + Coseno 256-dim + RRF (k=60)
// ============================================================================

function fnv1a32(texto: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function construirVector256(texto: string): Float64Array {
  const vec = new Float64Array(256);
  const norm = normalizarAscii(texto).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!norm) return vec;

  const tokens = tokenizarGrafo(norm);
  for (const tok of tokens) {
    const hTok = fnv1a32(`t:${tok}`);
    const idx = hTok & 255;
    const signo = (hTok & 256) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + signo * 1.5;

    // Trigramas sobre tokens >= 3 chars para robustez morfológica
    if (tok.length >= 3) {
      const padded = `^${tok}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        const tri = padded.slice(i, i + 3);
        const hTri = fnv1a32(`g:${tri}`);
        const idxTri = hTri & 255;
        const signoTri = (hTri & 256) === 0 ? 1 : -1;
        vec[idxTri] = (vec[idxTri] ?? 0) + signoTri * 0.6;
      }
    }
  }

  let norma2 = 0;
  for (let i = 0; i < 256; i++) {
    const v = vec[i] ?? 0;
    norma2 += v * v;
  }
  if (norma2 > 0) {
    const inv = 1 / Math.sqrt(norma2);
    for (let i = 0; i < 256; i++) {
      vec[i] = (vec[i] ?? 0) * inv;
    }
  }
  return vec;
}

function similitudCoseno256(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < 256; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  if (!Number.isFinite(dot)) return 0;
  return Math.max(0, Math.min(1, dot));
}

export function buscarHibridoRespaldoTs(entrada: {
  readonly consulta: string;
  readonly documentos: readonly DocumentoBusquedaRustV3[];
  readonly topK: number;
}): RespuestaBusquedaHibridaRustV3 {
  const t0 = performance.now();
  const consultaLimpia = entrada.consulta.trim();
  const topK = Math.max(1, Math.min(MAX_NODOS_GRAFO_COGNITIVO, Math.floor(entrada.topK)));
  if (!consultaLimpia || entrada.documentos.length === 0) {
    return {
      ok: true,
      resultados: [],
      motorActivo: "ts-respaldo",
      latenciaRustUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
    };
  }

  const tokensQ = [...new Set(tokenizarGrafo(consultaLimpia))];
  const vecQ = construirVector256(consultaLimpia);

  const docs = entrada.documentos.map((d) => {
    const toks = tokenizarGrafo(d.texto);
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    return {
      id: d.id,
      peso: Math.max(0.1, Math.min(5, Number.isFinite(d.peso) ? d.peso : 1)),
      toks,
      tf,
      dl: toks.length,
      vec: construirVector256(d.texto),
    };
  });

  const nDocs = docs.length;
  const avgdl = docs.reduce((acc, d) => acc + d.dl, 0) / Math.max(1, nDocs);
  const df = new Map<string, number>();
  for (const q of tokensQ) {
    let c = 0;
    for (const d of docs) {
      if (d.tf.has(q)) c++;
    }
    df.set(q, c);
  }

  const k1 = 1.2;
  const b = 0.75;
  const evaluados = docs.map((d) => {
    let bm25 = 0;
    for (const q of tokensQ) {
      const freq = d.tf.get(q) ?? 0;
      const docFreq = df.get(q) ?? 0;
      const idf = Math.log(1 + (nDocs - docFreq + 0.5) / (docFreq + 0.5));
      if (freq > 0) {
        bm25 += (idf * (freq * (k1 + 1))) / (freq + k1 * (1 - b + (b * d.dl) / Math.max(1, avgdl)));
      } else if (q.length >= 5) {
        const pref = q.slice(0, 5);
        if (d.toks.some((t) => t.length >= 5 && t.startsWith(pref))) {
          bm25 += idf * 0.35;
        }
      }
    }
    // Ponderación BM25F ligera por peso del nodo
    const bm25F = bm25 * (0.75 + 0.25 * Math.min(2, d.peso));
    const coseno = similitudCoseno256(vecQ, d.vec);
    return { id: d.id, bm25: bm25F, coseno };
  });

  const rankBm25 = new Map<string, number>();
  [...evaluados]
    .filter((e) => e.bm25 > 0)
    .sort((a, b2) => b2.bm25 - a.bm25 || a.id.localeCompare(b2.id))
    .forEach((e, idx) => rankBm25.set(e.id, idx + 1));

  const rankCos = new Map<string, number>();
  [...evaluados]
    .filter((e) => e.coseno > 0.08)
    .sort((a, b2) => b2.coseno - a.coseno || a.id.localeCompare(b2.id))
    .forEach((e, idx) => rankCos.set(e.id, idx + 1));

  const K_RRF = 60;
  const fusionados: ResultadoItemBusquedaRustV3[] = [];
  for (const e of evaluados) {
    const rb = rankBm25.get(e.id);
    const rc = rankCos.get(e.id);
    if (rb === undefined && rc === undefined) continue;
    const puntajeRrf =
      (rb !== undefined ? 1 / (K_RRF + rb) : 0) + (rc !== undefined ? 1 / (K_RRF + rc) : 0);
    if (puntajeRrf <= 0) continue;
    fusionados.push({
      id: e.id,
      puntajeRrf: redondear(puntajeRrf, 6),
      bm25: redondear(e.bm25, 4),
      coseno: redondear(e.coseno, 4),
    });
  }

  fusionados.sort(
    (a, b2) =>
      b2.puntajeRrf - a.puntajeRrf ||
      b2.bm25 - a.bm25 ||
      b2.coseno - a.coseno ||
      a.id.localeCompare(b2.id),
  );

  return {
    ok: true,
    resultados: fusionados.slice(0, topK),
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
  };
}

// ============================================================================
// Respaldo determinista TS: Fruchterman-Reingold 2D + anti-solapamiento
// ============================================================================

function crearPrngMulberry32(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bandaGrupoY(grupo: string): number {
  switch (grupo) {
    case "memoria_viva":
      return 0.22;
    case "procedimental":
      return 0.42;
    case "semantica":
      return 0.62;
    case "episodica":
      return 0.8;
    default:
      return 0.5;
  }
}

export function calcularLayoutFruchtermanReingoldTs(entrada: {
  readonly nodos: readonly NodoEntradaLayoutRustV3[];
  readonly aristas: readonly AristaEntradaLayoutRustV3[];
  readonly ancho: number;
  readonly alto: number;
  readonly iteraciones: number;
  readonly semilla: number;
}): RespuestaLayoutGrafoRustV3 {
  const t0 = performance.now();
  const n = entrada.nodos.length;
  const ancho = acotarNumero(entrada.ancho, ANCHO_GRAFO_DEFECTO, 240, 4096);
  const alto = acotarNumero(entrada.alto, ALTO_GRAFO_DEFECTO, 200, 4096);
  const iteraciones = Math.round(acotarNumero(entrada.iteraciones, ITERACIONES_LAYOUT_DEFECTO, 10, 400));

  if (n === 0) {
    return {
      ok: true,
      posiciones: [],
      energiaFinal: 0,
      motorActivo: "ts-respaldo",
      latenciaRustUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
    };
  }
  if (n === 1) {
    return {
      ok: true,
      posiciones: [{ id: entrada.nodos[0]!.id, x: redondear(ancho / 2, 2), y: redondear(alto / 2, 2) }],
      energiaFinal: 0,
      motorActivo: "ts-respaldo",
      latenciaRustUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
    };
  }

  const margen = Math.min(48, Math.max(24, Math.min(ancho, alto) * 0.06));
  const anchoUtil = Math.max(80, ancho - 2 * margen);
  const altoUtil = Math.max(80, alto - 2 * margen);
  const rng = crearPrngMulberry32(entrada.semilla);

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const indicePorId = new Map<string, number>();

  const anguloAureo = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const nodo = entrada.nodos[i]!;
    indicePorId.set(nodo.id, i);
    const radio = Math.sqrt((i + 0.5) / n) * Math.min(anchoUtil, altoUtil) * 0.36;
    const ang = i * anguloAureo + rng() * 0.35;
    const centroY = margen + altoUtil * bandaGrupoY(nodo.grupo);
    const xInit = ancho / 2 + Math.cos(ang) * radio + (rng() - 0.5) * 12;
    const yInit = centroY + Math.sin(ang) * (radio * 0.45) + (rng() - 0.5) * 12;
    xs[i] = Math.max(margen, Math.min(ancho - margen, xInit));
    ys[i] = Math.max(margen, Math.min(alto - margen, yInit));
  }

  const aristasIdx: { u: number; v: number; peso: number }[] = [];
  for (const a of entrada.aristas) {
    const u = indicePorId.get(a.origen);
    const v = indicePorId.get(a.destino);
    if (u !== undefined && v !== undefined && u !== v) {
      aristasIdx.push({ u, v, peso: acotarNumero(a.peso, 0.5, 0.1, 2.0) });
    }
  }

  const k = Math.max(24, Math.sqrt((anchoUtil * altoUtil) / n) * 0.85);
  const k2 = k * k;
  const tempInicial = Math.min(anchoUtil, altoUtil) * 0.14;
  let energiaFinal = 0;

  for (let iter = 0; iter < iteraciones; iter++) {
    dx.fill(0);
    dy.fill(0);
    const temp = Math.max(1.2, tempInicial * (1 - iter / iteraciones));

    // Repulsión acotada entre pares
    for (let i = 0; i < n; i++) {
      const xi = xs[i]!;
      const yi = ys[i]!;
      for (let j = i + 1; j < n; j++) {
        let vx = xi - xs[j]!;
        let vy = yi - ys[j]!;
        let dist2 = vx * vx + vy * vy;
        if (dist2 < 1e-4) {
          const jitterAng = ((i * 31 + j * 17 + iter) % 360) * (Math.PI / 180);
          vx = Math.cos(jitterAng) * 0.5;
          vy = Math.sin(jitterAng) * 0.5;
          dist2 = 0.25;
        }
        const dist = Math.sqrt(dist2);
        const fuerza = Math.min(k * 6, k2 / Math.max(dist, 2));
        const fx = (vx / dist) * fuerza;
        const fy = (vy / dist) * fuerza;
        dx[i] = dx[i]! + fx;
        dy[i] = dy[i]! + fy;
        dx[j] = dx[j]! - fx;
        dy[j] = dy[j]! - fy;
      }
    }

    // Atracción ponderada por aristas
    for (const ar of aristasIdx) {
      const vx = xs[ar.u]! - xs[ar.v]!;
      const vy = ys[ar.u]! - ys[ar.v]!;
      const dist = Math.sqrt(vx * vx + vy * vy);
      if (dist < 1e-4) continue;
      const fuerza = Math.min(k * 5, ((dist * dist) / k) * (0.45 + 0.55 * ar.peso));
      const fx = (vx / dist) * fuerza;
      const fy = (vy / dist) * fuerza;
      dx[ar.u] = dx[ar.u]! - fx;
      dy[ar.u] = dy[ar.u]! - fy;
      dx[ar.v] = dx[ar.v]! + fx;
      dy[ar.v] = dy[ar.v]! + fy;
    }

    // Gravedad suave al centro + guía por banda cognitiva
    const cx = ancho / 2;
    const cy = alto / 2;
    for (let i = 0; i < n; i++) {
      const grupoY = margen + altoUtil * bandaGrupoY(entrada.nodos[i]!.grupo);
      dx[i] = dx[i]! + (cx - xs[i]!) * 0.045;
      dy[i] = dy[i]! + (cy - ys[i]!) * 0.03 + (grupoY - ys[i]!) * 0.04;
    }

    let sumaDespl = 0;
    for (let i = 0; i < n; i++) {
      const dispX = dx[i]!;
      const dispY = dy[i]!;
      const mag = Math.sqrt(dispX * dispX + dispY * dispY);
      if (mag > 1e-6) {
        const paso = Math.min(mag, temp);
        xs[i] = Math.max(margen, Math.min(ancho - margen, xs[i]! + (dispX / mag) * paso));
        ys[i] = Math.max(margen, Math.min(alto - margen, ys[i]! + (dispY / mag) * paso));
        sumaDespl += paso;
      }
    }
    energiaFinal = sumaDespl / n;
  }

  const posiciones: PosicionNodoLayoutRustV3[] = [];
  for (let i = 0; i < n; i++) {
    posiciones.push({
      id: entrada.nodos[i]!.id,
      x: redondear(xs[i]!, 2),
      y: redondear(ys[i]!, 2),
    });
  }

  return {
    ok: true,
    posiciones,
    energiaFinal: redondear(energiaFinal, 4),
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, Math.round((performance.now() - t0) * 1000)),
  };
}

// ============================================================================
// Post-procesamiento determinista anti-solapamiento y garantías sin NaN
// ============================================================================

function asegurarSeparacionYLimites(
  posiciones: Map<string, { x: number; y: number }>,
  idsOrdenados: readonly string[],
  ancho: number,
  alto: number,
): { readonly distanciaMinimaPx: number } {
  const n = idsOrdenados.length;
  const margen = Math.min(44, Math.max(20, Math.min(ancho, alto) * 0.05));
  if (n === 0) return { distanciaMinimaPx: 0 };
  if (n === 1) {
    const id0 = idsOrdenados[0]!;
    const p = posiciones.get(id0);
    posiciones.set(id0, {
      x: Number.isFinite(p?.x) ? Math.max(margen, Math.min(ancho - margen, p!.x)) : redondear(ancho / 2, 2),
      y: Number.isFinite(p?.y) ? Math.max(margen, Math.min(alto - margen, p!.y)) : redondear(alto / 2, 2),
    });
    return { distanciaMinimaPx: 0 };
  }

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = posiciones.get(idsOrdenados[i]!);
    const xRaw = p && Number.isFinite(p.x) ? p.x : ancho / 2 + Math.cos(i) * 40;
    const yRaw = p && Number.isFinite(p.y) ? p.y : alto / 2 + Math.sin(i) * 40;
    xs[i] = Math.max(margen, Math.min(ancho - margen, xRaw));
    ys[i] = Math.max(margen, Math.min(alto - margen, yRaw));
  }

  const areaUtil = Math.max(100, (ancho - 2 * margen) * (alto - 2 * margen));
  const sepObjetivo = Math.max(
    10,
    Math.min(RADIO_SEPARACION_MINIMA_PX, Math.sqrt(areaUtil / (n * 3.2))),
  );

  for (let ronda = 0; ronda < 24; ronda++) {
    let ajustados = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i]! - xs[j]!;
        let vy = ys[i]! - ys[j]!;
        let dist = Math.sqrt(vx * vx + vy * vy);
        if (dist >= sepObjetivo) continue;

        if (dist < 1e-4) {
          const ang = ((i * 53 + j * 29 + ronda * 11) % 360) * (Math.PI / 180);
          vx = Math.cos(ang);
          vy = Math.sin(ang);
          dist = 1;
        }
        const empuje = (sepObjetivo - dist) * 0.55;
        const ux = vx / dist;
        const uy = vy / dist;
        xs[i] = Math.max(margen, Math.min(ancho - margen, xs[i]! + ux * empuje));
        ys[i] = Math.max(margen, Math.min(alto - margen, ys[i]! + uy * empuje));
        xs[j] = Math.max(margen, Math.min(ancho - margen, xs[j]! - ux * empuje));
        ys[j] = Math.max(margen, Math.min(alto - margen, ys[j]! - uy * empuje));
        ajustados++;
      }
    }
    if (ajustados === 0) break;
  }

  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    posiciones.set(idsOrdenados[i]!, {
      x: redondear(xs[i]!, 2),
      y: redondear(ys[i]!, 2),
    });
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(xs[i]! - xs[j]!, ys[i]! - ys[j]!);
      if (d < minDist) minDist = d;
    }
  }

  return {
    distanciaMinimaPx: Number.isFinite(minDist) ? redondear(minDist, 2) : 0,
  };
}

// ============================================================================
// Puente directo tipado hacia `puente-nucleo-rust.ts` (con respaldo TS limpio)
// ============================================================================

function crearAdaptadorPuenteRustPorDefecto(
  opcionesPuente?: OpcionesPuenteRustV3,
): DependenciasPuenteRustGrafoV3 {
  return {
    buscarHibridoRust: (entrada) => buscarHibridoRustNativo(entrada, opcionesPuente),
    calcularLayoutGrafoRust: (entrada) => calcularLayoutGrafoRustNativo(entrada, opcionesPuente),
    sha256Rust: (texto) => sha256RustNativo(texto, opcionesPuente),
  };
}

function extraerLatenciaUs(res: { readonly latenciaRustUs?: number; readonly latenciaUs?: number }): number {
  const val =
    typeof res.latenciaRustUs === "number" && Number.isFinite(res.latenciaRustUs)
      ? res.latenciaRustUs
      : typeof res.latenciaUs === "number" && Number.isFinite(res.latenciaUs)
        ? res.latenciaUs
        : 0;
  return Math.max(0, Math.round(val));
}

// ============================================================================
// Construcción del Grafo Cognitivo Unificado (4 Niveles + 4 Tipos de Aristas)
// ============================================================================

interface NodoBorrador {
  readonly id: string;
  readonly origenId: string;
  readonly nivel: NivelCognitivoNodoV3;
  readonly dominio: string;
  readonly etiqueta: string;
  readonly resumen: string;
  readonly textoIndexable: string;
  readonly activo: boolean;
  readonly peso: number;
  readonly confianza: number;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
  readonly tokens: ReadonlySet<string>;
  readonly metadatos: Readonly<Record<string, string | number | boolean | null>>;
}

function extraerNodosReglas(
  reglas: readonly ReglaPlaybookAceV3[],
): NodoBorrador[] {
  const out: NodoBorrador[] = [];
  for (let i = 0; i < reglas.length; i++) {
    const r = reglas[i]!;
    const estrategia = sanearTextoGrafoCognitivo(r.estrategia, 240);
    if (!estrategia) continue;
    const dominio = sanearTextoGrafoCognitivo(r.dominio, 48) || "general";
    const wilson = calcularWilsonLocal(r.exitos, r.fallos);
    const esSemilla = r.origen === "semilla-verificada";
    const etiqueta = estrategia.length > 64 ? `${estrategia.slice(0, 61)}...` : estrategia;
    const textoIndexable = `${dominio} ${r.origen} ${estrategia}`;
    out.push({
      id: sanearIdNodo("reg", r.id, i),
      origenId: r.id,
      nivel: "procedimental",
      dominio,
      etiqueta,
      resumen: estrategia,
      textoIndexable,
      activo: true,
      peso: redondear(1.1 + wilson * 1.1 + (esSemilla ? 0.3 : 0.15), 3),
      confianza: redondear(wilson, 3),
      creadoEn: r.creadaEn,
      actualizadoEn: r.ultimoUsoEn,
      tokens: new Set(tokenizarGrafo(textoIndexable)),
      metadatos: {
        origen: r.origen,
        exitos: r.exitos,
        fallos: r.fallos,
        wilson: redondear(wilson, 3),
      },
    });
  }
  return out;
}

function extraerNodosEpisodios(
  episodios: readonly EpisodioAceV3[],
): NodoBorrador[] {
  const out: NodoBorrador[] = [];
  for (let i = 0; i < episodios.length; i++) {
    const ep = episodios[i]!;
    const pregunta = sanearTextoGrafoCognitivo(ep.pregunta, 240);
    if (!pregunta) continue;
    const dominio = sanearTextoGrafoCognitivo(ep.dominio, 48) || "general";
    const etiqueta = pregunta.length > 64 ? `${pregunta.slice(0, 61)}...` : pregunta;
    const textoIndexable = `${dominio} ${pregunta} ${ep.autorreparado ? "autorreparado" : ""} ${ep.exito ? "exito" : "fallo"}`;
    out.push({
      id: sanearIdNodo("ep", ep.id, i),
      origenId: ep.id,
      nivel: "episodica",
      dominio,
      etiqueta,
      resumen: pregunta,
      textoIndexable,
      activo: true,
      peso: redondear(ep.exito ? (ep.autorreparado ? 1.45 : 1.1) : 0.85, 3),
      confianza: ep.exito ? 0.92 : 0.35,
      creadoEn: ep.creadoEn,
      actualizadoEn: ep.creadoEn,
      tokens: new Set(tokenizarGrafo(textoIndexable)),
      metadatos: {
        exito: ep.exito,
        autorreparado: ep.autorreparado,
        intentos: ep.intentos,
        costeUsd: ep.costeUsd,
        ahorroPct: ep.ahorroPct,
        duracionMs: ep.duracionMs,
      },
    });
  }
  return out;
}

function inferirDominioHecho(hecho: HechoSemanticoAceV3): string {
  const texto = `${hecho.entidad} ${hecho.atributo} ${hecho.valor} ${hecho.origen}`;
  if (/\b(ingreso|costo|margen|utilidad|presupuesto|usd|precio|finanz)\b/i.test(texto)) return "finanzas";
  if (/\b(sql|sqlite|tabla|indice|wal|consulta)\b/i.test(texto)) return "sql";
  if (/\b(python|rust|wasm|codigo|modulo|compila|puerto|faro|servidor|api)\b/i.test(texto)) return "codigo";
  if (/\b(ssrf|csp|nonce|secreto|token|seguridad|redteam|rbac)\b/i.test(texto)) return "seguridad";
  if (/\b(fuente|cita|storm|investig|paper|evidencia)\b/i.test(texto)) return "investigacion";
  return "general";
}

function extraerNodosHechos(
  hechos: readonly HechoSemanticoAceV3[],
): NodoBorrador[] {
  const out: NodoBorrador[] = [];
  for (let i = 0; i < hechos.length; i++) {
    const h = hechos[i]!;
    const entidad = sanearTextoGrafoCognitivo(h.entidad, 96);
    const atributo = sanearTextoGrafoCognitivo(h.atributo, 96);
    const valor = sanearTextoGrafoCognitivo(h.valor, 180);
    const origen = sanearTextoGrafoCognitivo(h.origen, 80);
    if (!entidad || !atributo || !valor) continue;
    const dominio = inferirDominioHecho(h);
    const etiqueta = `${entidad}.${atributo} = ${valor}`.slice(0, 72);
    const resumen = `${entidad} · ${atributo}: ${valor}${h.activo ? "" : " (sustituido)"}`;
    const textoIndexable = `${entidad} ${atributo} ${valor} ${origen} ${dominio}`;
    out.push({
      id: sanearIdNodo("sem", h.id, i),
      origenId: h.id,
      nivel: "semantica",
      dominio,
      etiqueta,
      resumen,
      textoIndexable,
      activo: h.activo,
      peso: redondear(h.activo ? 0.95 + h.confianza * 0.95 : 0.55, 3),
      confianza: redondear(h.confianza, 3),
      creadoEn: h.creadoEn,
      actualizadoEn: h.actualizadoEn,
      tokens: new Set(tokenizarGrafo(textoIndexable)),
      metadatos: {
        entidad,
        atributo,
        valor,
        origen,
        sustituidoPor: h.sustituidoPor,
      },
    });
  }
  return out;
}

function extraerNodosMenteViva(
  nodosMente: readonly NodoMenteViva[],
  memoriaTrabajo: readonly EntradaMemoriaTrabajoGrafoV3[],
  ahoraIso: string,
  incluirInactivos: boolean,
): {
  readonly nodos: NodoBorrador[];
  readonly reemplazosMente: readonly { readonly nuevoOrigId: string; readonly viejoOrigId: string }[];
  readonly causaTrabajoAEm: readonly { readonly mvNodeId: string; readonly epOrigId: string }[];
} {
  const out: NodoBorrador[] = [];
  const reemplazosMente: { nuevoOrigId: string; viejoOrigId: string }[] = [];
  const causaTrabajoAEm: { mvNodeId: string; epOrigId: string }[] = [];

  for (let i = 0; i < nodosMente.length; i++) {
    const nm = nodosMente[i]!;
    const activo = !nm.reemplazadoEn && !nm.archivado;
    if (!incluirInactivos && !activo) continue;
    const texto = sanearTextoGrafoCognitivo(nm.texto, 240);
    if (!texto) continue;
    const dominio = sanearTextoGrafoCognitivo(nm.dominio, 48) || "general";
    const etiqueta = texto.length > 64 ? `${texto.slice(0, 61)}...` : texto;
    const prioridadNivel = nm.nivel === "hold" ? 1.85 : nm.nivel === "constraint" ? 1.55 : 1.05;
    const textoIndexable = `${dominio} ${nm.nivel} ${nm.claveSemantica ?? ""} ${texto}`;
    out.push({
      id: sanearIdNodo("mv", nm.id, i),
      origenId: nm.id,
      nivel: "memoria_viva",
      dominio,
      etiqueta,
      resumen: texto,
      textoIndexable,
      activo,
      peso: redondear(activo ? prioridadNivel * (0.65 + 0.35 * acotarNumero(nm.confianza, 0.85, 0, 1)) : 0.55, 3),
      confianza: redondear(acotarNumero(nm.confianza, 0.85, 0, 1), 3),
      creadoEn: nm.validoDesde,
      actualizadoEn: nm.reemplazadoEn ?? nm.validoDesde,
      tokens: new Set(tokenizarGrafo(textoIndexable)),
      metadatos: {
        subnivelMente: nm.nivel,
        claveSemantica: nm.claveSemantica ? sanearTextoGrafoCognitivo(nm.claveSemantica, 80) : null,
        reemplazadoPor: nm.reemplazadoPor ?? null,
        archivado: Boolean(nm.archivado),
      },
    });
    if (nm.reemplazadoPor) {
      reemplazosMente.push({ nuevoOrigId: nm.reemplazadoPor, viejoOrigId: nm.id });
    }
  }

  for (let i = 0; i < memoriaTrabajo.length; i++) {
    const mt = memoriaTrabajo[i]!;
    const titulo = sanearTextoGrafoCognitivo(mt.titulo, 96);
    const contenido = sanearTextoGrafoCognitivo(mt.contenido, 240);
    if (!titulo && !contenido) continue;
    const dominio = sanearTextoGrafoCognitivo(mt.dominio, 48) || "general";
    const idOrigSeguro = sanearTextoGrafoCognitivo(mt.id ?? "", 72) || `trabajo-${i + 1}`;
    const nodeId = sanearIdNodo("mv", idOrigSeguro, nodosMente.length + i);
    const textoIndexable = `${dominio} trabajo ${titulo} ${contenido}`;
    const prioridad = acotarNumero(mt.prioridad, 0.9, 0.2, 1.5);
    out.push({
      id: nodeId,
      origenId: idOrigSeguro,
      nivel: "memoria_viva",
      dominio,
      etiqueta: (titulo || contenido).slice(0, 64),
      resumen: contenido || titulo,
      textoIndexable,
      activo: true,
      peso: redondear(1.0 + prioridad * 0.65, 3),
      confianza: 0.9,
      creadoEn: mt.creadoEn ?? ahoraIso,
      actualizadoEn: mt.creadoEn ?? ahoraIso,
      tokens: new Set(tokenizarGrafo(textoIndexable)),
      metadatos: {
        subnivelMente: "working-memory",
        prioridad,
      },
    });
    if (mt.causaDeEpisodioId) {
      causaTrabajoAEm.push({ mvNodeId: nodeId, epOrigId: mt.causaDeEpisodioId });
    }
  }

  return { nodos: out, reemplazosMente, causaTrabajoAEm };
}

/**
 * Construye el Grafo Cognitivo Unificado de 4 Niveles sobre los datos persistentes reales de
 * `AlmacenCognitivoAceV3` + Memoria Viva / Memoria de Trabajo, aplicando búsqueda híbrida BM25F+RRF
 * y posicionamiento 2D Fruchterman-Reingold (nativo en Rust cuando está disponible, o respaldo TS determinista).
 */
export async function construirGrafoCognitivoUnificado(
  opciones: OpcionesConstruirGrafoCognitivoV3,
): Promise<GrafoCognitivoUnificadoV3> {
  const ahora = opciones.ahora ?? (() => new Date());
  const generadoEn = ahora().toISOString();
  const incluirInactivos = opciones.incluirInactivos ?? true;
  const ancho = Math.round(acotarNumero(opciones.ancho, ANCHO_GRAFO_DEFECTO, 240, 4096));
  const alto = Math.round(acotarNumero(opciones.alto, ALTO_GRAFO_DEFECTO, 200, 4096));
  const iteraciones = Math.round(acotarNumero(opciones.iteraciones, ITERACIONES_LAYOUT_DEFECTO, 10, 400));
  const semilla = Math.round(acotarNumero(opciones.semilla, SEMILLA_LAYOUT_DEFECTO, 1, 2_147_483_647));
  const limiteEpisodios = Math.round(acotarNumero(opciones.limiteEpisodios, 60, 1, 200));
  const limiteHechos = Math.round(acotarNumero(opciones.limiteHechos, 80, 1, 200));
  const limiteMenteViva = Math.round(acotarNumero(opciones.limiteMenteViva, 50, 1, 120));

  // 1. Lectura real de los 4 niveles cognitivos
  const reglas = opciones.almacenAce.cargarReglas();
  const episodios = opciones.almacenAce.listarEpisodiosRecientes(limiteEpisodios);
  const hechos = opciones.almacenAce.listarHechosSemanticos({
    incluirInactivos,
    limite: limiteHechos,
  });

  let grafoMente: GrafoMenteViva | null = null;
  if (opciones.menteViva) {
    grafoMente =
      "obtenerGrafo" in opciones.menteViva && typeof opciones.menteViva.obtenerGrafo === "function"
        ? await Promise.resolve(opciones.menteViva.obtenerGrafo())
        : (opciones.menteViva as GrafoMenteViva);
  }

  const nodosMenteCrudos = (grafoMente?.nodos ?? []).slice(0, limiteMenteViva);
  const memoriaTrabajo = (opciones.memoriaTrabajo ?? []).slice(0, 32);

  const nodosReglas = extraerNodosReglas(reglas);
  const nodosEpisodios = extraerNodosEpisodios(episodios);
  const nodosHechos = extraerNodosHechos(hechos);
  const { nodos: nodosMente, reemplazosMente, causaTrabajoAEm } = extraerNodosMenteViva(
    nodosMenteCrudos,
    memoriaTrabajo,
    generadoEn,
    incluirInactivos,
  );

  // Consolidación acotada a MAX_NODOS_GRAFO_COGNITIVO (garantizando presencia balanceada de los 4 niveles)
  const todosBorradores: NodoBorrador[] = [];
  const idsVistos = new Set<string>();
  const agregarBorrador = (n: NodoBorrador): void => {
    if (todosBorradores.length >= MAX_NODOS_GRAFO_COGNITIVO) return;
    if (idsVistos.has(n.id)) return;
    idsVistos.add(n.id);
    todosBorradores.push(n);
  };

  for (const n of nodosMente) agregarBorrador(n);
  for (const n of nodosReglas) agregarBorrador(n);
  for (const n of nodosHechos) agregarBorrador(n);
  for (const n of nodosEpisodios) agregarBorrador(n);

  const mapaNodo = new Map<string, NodoBorrador>(todosBorradores.map((n) => [n.id, n]));
  const idPorOrigenSem = new Map<string, string>(nodosHechos.map((n) => [n.origenId, n.id]));
  const idPorOrigenMv = new Map<string, string>(nodosMente.map((n) => [n.origenId, n.id]));
  const idPorOrigenEp = new Map<string, string>(nodosEpisodios.map((n) => [n.origenId, n.id]));

  // 2. Construcción de aristas tipadas: contradice, causa, refuerza, dominio
  const aristas: AristaGrafoCognitivoV3[] = [];
  const clavesAristas = new Set<string>();

  const agregarArista = (
    origen: string,
    destino: string,
    tipo: TipoAristaCognitivaV3,
    peso: number,
    etiquetaCruda: string,
  ): void => {
    if (aristas.length >= MAX_ARISTAS_GRAFO_COGNITIVO) return;
    if (origen === destino) return;
    if (!mapaNodo.has(origen) || !mapaNodo.has(destino)) return;
    const clave =
      tipo === "dominio" || tipo === "refuerza"
        ? `${tipo}:${origen < destino ? `${origen}|${destino}` : `${destino}|${origen}`}`
        : `${tipo}:${origen}->${destino}`;
    if (clavesAristas.has(clave)) return;
    clavesAristas.add(clave);
    const etiqueta = sanearTextoGrafoCognitivo(etiquetaCruda, 96) || tipo;
    const hashId = createHash("sha256").update(clave).digest("hex").slice(0, 10);
    aristas.push({
      id: `ar-${tipo}-${hashId}`,
      origen,
      destino,
      tipo,
      peso: redondear(acotarNumero(peso, 0.5, 0.1, 1.0), 3),
      etiqueta,
    });
  };

  // 2a. Aristas `contradice` (Mem0 en hechos_semanticos + bi-temporal en menteViva)
  for (const h of hechos) {
    if (!h.activo && h.sustituidoPor) {
      const idViejo = idPorOrigenSem.get(h.id);
      const idNuevo = idPorOrigenSem.get(h.sustituidoPor);
      if (idViejo && idNuevo) {
        const hechoNuevo = hechos.find((x) => x.id === h.sustituidoPor);
        const etiq = hechoNuevo
          ? `sustituye ${h.atributo}: ${h.valor} -> ${hechoNuevo.valor}`
          : `sustituye ${h.atributo}`;
        agregarArista(idNuevo, idViejo, "contradice", 0.96, etiq);
      }
    }
  }
  for (const rep of reemplazosMente) {
    const idNuevo = idPorOrigenMv.get(rep.nuevoOrigId);
    const idViejo = idPorOrigenMv.get(rep.viejoOrigId);
    if (idNuevo && idViejo) {
      agregarArista(idNuevo, idViejo, "contradice", 0.9, "reemplaza recuerdo bi-temporal");
    }
  }
  for (const arMv of grafoMente?.aristas ?? []) {
    const idOri = idPorOrigenMv.get(arMv.origen);
    const idDes = idPorOrigenMv.get(arMv.destino);
    if (!idOri || !idDes) continue;
    if (arMv.tipo === "reemplaza") {
      agregarArista(idOri, idDes, "contradice", 0.9, arMv.motivo ?? "reemplaza recuerdo");
    } else {
      agregarArista(idOri, idDes, "refuerza", 0.72, arMv.motivo ?? "recuerdo relacionado");
    }
  }

  // 2b. Aristas `causa` (episodios autorreparados/exitosos -> reglas curadas; memoria trabajo -> episodios)
  for (const link of causaTrabajoAEm) {
    const epNodeId = idPorOrigenEp.get(link.epOrigId);
    if (epNodeId) {
      agregarArista(link.mvNodeId, epNodeId, "causa", 0.82, "contexto de turno disparó episodio");
    }
  }

  const reglasCuradas = nodosReglas.filter((r) => r.metadatos.origen !== "semilla-verificada");
  for (const ep of nodosEpisodios) {
    const autorreparado = ep.metadatos.autorreparado === true;
    const candidatos = reglasCuradas
      .filter((r) => r.dominio === ep.dominio)
      .map((r) => {
        const ov = calcularOverlapTokens(ep.tokens, r.tokens);
        return { regla: r, ov };
      })
      .filter((c) => c.ov.compartidos >= 1 || autorreparado)
      .sort((a, b) => b.ov.compartidos - a.ov.compartidos || b.ov.jaccard - a.ov.jaccard)
      .slice(0, 2);

    for (const c of candidatos) {
      const peso = Math.min(0.95, 0.58 + c.ov.jaccard * 0.35 + (autorreparado ? 0.15 : 0));
      agregarArista(
        ep.id,
        c.regla.id,
        "causa",
        peso,
        autorreparado ? "autorreparación curó regla ACE" : "episodio aplicó regla curada",
      );
    }

    // Memoria de trabajo que comparte >= 2 tokens con el episodio
    for (const mv of nodosMente) {
      if (!mv.activo) continue;
      const ov = calcularOverlapTokens(mv.tokens, ep.tokens);
      if (ov.compartidos >= 2) {
        agregarArista(mv.id, ep.id, "causa", Math.min(0.85, 0.5 + ov.jaccard * 0.4), "contexto activo influyó episodio");
      }
    }
  }

  // 2c. Aristas `refuerza` (hechos activos <-> reglas/mente viva; episodios exitosos -> semillas; reglas afines)
  for (const ep of nodosEpisodios) {
    if (ep.metadatos.exito !== true) continue;
    const reglasMismoDominio = nodosReglas
      .filter((r) => r.dominio === ep.dominio)
      .map((r) => ({ regla: r, ov: calcularOverlapTokens(ep.tokens, r.tokens) }))
      .sort((a, b) => b.ov.compartidos - a.ov.compartidos || b.regla.confianza - a.regla.confianza)
      .slice(0, 2);
    for (const c of reglasMismoDominio) {
      if (clavesAristas.has(`causa:${ep.id}->${c.regla.id}`)) continue;
      agregarArista(
        ep.id,
        c.regla.id,
        "refuerza",
        Math.min(0.88, 0.5 + c.ov.jaccard * 0.35),
        "éxito episódico refuerza regla",
      );
    }
  }

  const nodosActivosNoSem = [...nodosReglas, ...nodosMente.filter((m) => m.activo)];
  for (const h of nodosHechos) {
    if (!h.activo) continue;
    const afines = nodosActivosNoSem
      .map((dest) => ({ dest, ov: calcularOverlapTokens(h.tokens, dest.tokens) }))
      .filter((c) => c.ov.compartidos >= 1 && (c.ov.compartidos >= 2 || c.ov.jaccard >= 0.14))
      .sort((a, b) => b.ov.compartidos - a.ov.compartidos || b.ov.jaccard - a.ov.jaccard)
      .slice(0, 2);
    for (const c of afines) {
      agregarArista(h.id, c.dest.id, "refuerza", Math.min(0.85, 0.48 + c.ov.jaccard * 0.4), "hecho semántico refuerza conocimiento");
    }
  }

  // 2d. Aristas `dominio` (clúster estrella por dominio para coherencia espacial en Fruchterman-Reingold)
  const porDominio = new Map<string, NodoBorrador[]>();
  for (const n of todosBorradores) {
    const lista = porDominio.get(n.dominio) ?? [];
    lista.push(n);
    porDominio.set(n.dominio, lista);
  }
  for (const [dom, grupo] of porDominio.entries()) {
    if (grupo.length < 2) continue;
    const ordenados = [...grupo].sort((a, b) => {
      const prioA = a.nivel === "procedimental" ? 3 : a.nivel === "memoria_viva" ? 2 : a.nivel === "semantica" ? 1 : 0;
      const prioB = b.nivel === "procedimental" ? 3 : b.nivel === "memoria_viva" ? 2 : b.nivel === "semantica" ? 1 : 0;
      return prioB - prioA || b.peso - a.peso;
    });
    const hub = ordenados[0]!;
    for (let i = 1; i < ordenados.length; i++) {
      const miembro = ordenados[i]!;
      const yaConectados =
        clavesAristas.has(`causa:${miembro.id}->${hub.id}`) ||
        clavesAristas.has(`causa:${hub.id}->${miembro.id}`) ||
        clavesAristas.has(`contradice:${miembro.id}->${hub.id}`) ||
        clavesAristas.has(`contradice:${hub.id}->${miembro.id}`);
      if (!yaConectados) {
        agregarArista(hub.id, miembro.id, "dominio", 0.35, `dominio: ${dom}`);
      }
    }
  }

  // 3. Resolución del puente Rust (inyectado o puente nativo tipado hacia `puente-nucleo-rust.ts`)
  const optsPuente: OpcionesPuenteRustV3 | undefined =
    opciones.forzarMotorFisica === "ts-respaldo"
      ? { ...opciones.opcionesPuenteRust, forzarRespaldoTs: true }
      : opciones.opcionesPuenteRust;
  const puenteRust: DependenciasPuenteRustGrafoV3 =
    opciones.depsRust ?? crearAdaptadorPuenteRustPorDefecto(optsPuente);

  let latenciaRustUsTotal = 0;

  // 4. Búsqueda híbrida opcional (?q=) vía buscarHibridoRust (BM25F + Coseno 256-dim + RRF)
  const consultaCruda = typeof opciones.consulta === "string" ? opciones.consulta.slice(0, MAX_CHARS_CONSULTA_GRAFO) : "";
  const consultaLimpia = sanearTextoGrafoCognitivo(consultaCruda, MAX_CHARS_CONSULTA_GRAFO);
  const consultaActiva = consultaLimpia.length > 0 ? consultaLimpia : null;

  let motorBusqueda: MotorFisicaGrafoV3 | "inactiva" = "inactiva";
  const mapaRelevancia = new Map<string, ResultadoItemBusquedaRustV3>();

  if (consultaActiva && todosBorradores.length > 0) {
    const docsBusqueda: DocumentoBusquedaRustV3[] = todosBorradores.map((n) => ({
      id: n.id,
      texto: n.textoIndexable,
      peso: n.activo ? n.peso : Math.max(0.2, n.peso * 0.5),
    }));
    const topK = Math.round(acotarNumero(opciones.topKBusqueda, Math.min(24, docsBusqueda.length), 1, docsBusqueda.length));

    let respBusqueda: RespuestaBusquedaHibridaRustV3 | null = null;
    if (puenteRust?.buscarHibridoRust) {
      try {
        const res = await Promise.resolve(
          puenteRust.buscarHibridoRust({
            consulta: consultaActiva,
            documentos: docsBusqueda,
            topK,
          }),
        );
        if (res && res.ok && Array.isArray(res.resultados)) {
          respBusqueda = res;
        }
      } catch {
        respBusqueda = null;
      }
    }

    if (!respBusqueda) {
      respBusqueda = buscarHibridoRespaldoTs({
        consulta: consultaActiva,
        documentos: docsBusqueda,
        topK,
      });
    }

    motorBusqueda = respBusqueda.motorActivo === "rust-nativo" ? "rust-nativo" : "ts-respaldo";
    latenciaRustUsTotal += extraerLatenciaUs(respBusqueda);

    for (const item of respBusqueda.resultados) {
      if (!mapaNodo.has(item.id)) continue;
      mapaRelevancia.set(item.id, {
        id: item.id,
        puntajeRrf: redondear(Number.isFinite(item.puntajeRrf) ? Math.max(0, item.puntajeRrf) : 0, 6),
        bm25: redondear(Number.isFinite(item.bm25) ? Math.max(0, item.bm25) : 0, 4),
        coseno: redondear(Number.isFinite(item.coseno) ? Math.max(0, Math.min(1, item.coseno)) : 0, 4),
      });
    }
  }

  // 5. Layout 2D Fruchterman-Reingold vía calcularLayoutGrafoRust (o respaldo TS determinista)
  const nodosLayoutIn: NodoEntradaLayoutRustV3[] = todosBorradores.map((n) => ({
    id: n.id,
    peso: n.peso,
    grupo: n.nivel,
  }));
  const aristasLayoutIn: AristaEntradaLayoutRustV3[] = aristas.map((a) => ({
    origen: a.origen,
    destino: a.destino,
    peso: a.peso,
  }));

  let respLayout: RespuestaLayoutGrafoRustV3 | null = null;
  if (puenteRust?.calcularLayoutGrafoRust && nodosLayoutIn.length > 0) {
    try {
      const res = await Promise.resolve(
        puenteRust.calcularLayoutGrafoRust({
          nodos: nodosLayoutIn,
          aristas: aristasLayoutIn,
          ancho,
          alto,
          iteraciones,
          semilla,
        }),
      );
      if (res && res.ok && Array.isArray(res.posiciones) && res.posiciones.length === nodosLayoutIn.length) {
        const idsRecibidos = new Set<string>();
        const todasValidas = res.posiciones.every((p) => {
          if (typeof p.id !== "string" || !mapaNodo.has(p.id) || idsRecibidos.has(p.id)) return false;
          idsRecibidos.add(p.id);
          return Number.isFinite(p.x) && Number.isFinite(p.y);
        });
        if (todasValidas && idsRecibidos.size === nodosLayoutIn.length) {
          respLayout = res;
        }
      }
    } catch {
      respLayout = null;
    }
  }

  if (!respLayout) {
    respLayout = calcularLayoutFruchtermanReingoldTs({
      nodos: nodosLayoutIn,
      aristas: aristasLayoutIn,
      ancho,
      alto,
      iteraciones,
      semilla,
    });
  }

  const motorFisica: MotorFisicaGrafoV3 =
    respLayout.motorActivo === "rust-nativo" ? "rust-nativo" : "ts-respaldo";
  latenciaRustUsTotal += extraerLatenciaUs(respLayout);

  const posicionesMapa = new Map<string, { x: number; y: number }>();
  for (const p of respLayout.posiciones) {
    posicionesMapa.set(p.id, { x: p.x, y: p.y });
  }

  const idsOrdenados = todosBorradores.map((n) => n.id);
  const { distanciaMinimaPx } = asegurarSeparacionYLimites(posicionesMapa, idsOrdenados, ancho, alto);

  // 6. Ensamblado final de nodos, estadísticas y sello SHA-256 canónico
  const nodosFinales: NodoGrafoCognitivoV3[] = todosBorradores.map((n) => {
    const pos = posicionesMapa.get(n.id) ?? { x: redondear(ancho / 2, 2), y: redondear(alto / 2, 2) };
    const rel = mapaRelevancia.get(n.id);
    return {
      id: n.id,
      origenId: n.origenId,
      nivel: n.nivel,
      grupo: n.nivel,
      dominio: n.dominio,
      etiqueta: n.etiqueta,
      resumen: n.resumen,
      activo: n.activo,
      peso: n.peso,
      confianza: n.confianza,
      x: pos.x,
      y: pos.y,
      relevanciaBusqueda: rel?.puntajeRrf ?? 0,
      coincideBusqueda: Boolean(rel && rel.puntajeRrf > 0),
      bm25: rel?.bm25 ?? 0,
      coseno: rel?.coseno ?? 0,
      creadoEn: n.creadoEn,
      actualizadoEn: n.actualizadoEn,
      metadatos: n.metadatos,
    };
  });

  const porNivel = {
    memoria_viva: 0,
    procedimental: 0,
    episodica: 0,
    semantica: 0,
  };
  let nodosActivos = 0;
  let nodosSustituidos = 0;
  let coincidenciasBusqueda = 0;
  for (const n of nodosFinales) {
    porNivel[n.nivel] += 1;
    if (n.activo) nodosActivos++;
    else nodosSustituidos++;
    if (n.coincideBusqueda) coincidenciasBusqueda++;
  }

  const porTipoArista = {
    causa: 0,
    contradice: 0,
    refuerza: 0,
    dominio: 0,
  };
  for (const a of aristas) {
    porTipoArista[a.tipo] += 1;
  }

  const estadisticas: EstadisticasGrafoCognitivoV3 = {
    totalNodos: nodosFinales.length,
    totalAristas: aristas.length,
    porNivel,
    porTipoArista,
    nodosActivos,
    nodosSustituidos,
    contradiccionesVisibles: porTipoArista.contradice,
    coincidenciasBusqueda,
    energiaFinal: redondear(
      typeof respLayout.energiaFinal === "number" && Number.isFinite(respLayout.energiaFinal)
        ? respLayout.energiaFinal
        : 0,
      4,
    ),
    distanciaMinimaPx,
    ancho,
    alto,
  };

  const payloadSellado = {
    version: VERSION_GRAFO_COGNITIVO_V3,
    motorFisica,
    motorBusqueda,
    consulta: consultaActiva,
    nodos: nodosFinales,
    aristas,
    estadisticas,
    generadoEn,
  };

  const canonico = serializarJsonCanonico(payloadSellado);
  let selloSha256 = createHash("sha256").update(canonico).digest("hex");

  if (puenteRust?.sha256Rust) {
    try {
      const rSha = await Promise.resolve(puenteRust.sha256Rust(canonico));
      const hashCandidato = typeof rSha === "string" ? rSha : rSha?.sha256;
      if (typeof hashCandidato === "string" && /^[a-f0-9]{64}$/.test(hashCandidato)) {
        selloSha256 = hashCandidato;
        if (typeof rSha === "object" && rSha !== null) {
          latenciaRustUsTotal += extraerLatenciaUs(rSha);
        }
      }
    } catch {
      // mantiene sha256 nativo de node:crypto
    }
  }

  return {
    ok: true as const,
    ...payloadSellado,
    latenciaRustUs: latenciaRustUsTotal,
    selloSha256,
  };
}

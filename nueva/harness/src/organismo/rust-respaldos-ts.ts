// Ronda 35 (v3.35.0) — Tipos compartidos e implementaciones deterministas de respaldo en TypeScript
// (100 % paridad con las 14 capacidades de `esme-nucleo-rs`, 0 importaciones locales -> 0 ciclos AST).

import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

export const MAX_NODOS_GRAFO_RUST = 400;
export const MAX_ARCHIVOS_GRAFO_CODIGO_RUST = 250;
export const MAX_BYTES_ARCHIVO_GRAFO_RUST = 128 * 1024;
export const MAX_ARCHIVOS_PARCHE_RUST = 32;
export const MAX_PARES_TELEMETRIA_UI_RUST = 64;
export const MAX_TAREAS_DAG_RUST = 128;
export const MAX_ARCHIVOS_COMPRESOR_RUST = 64;
export const MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST = 128;
export const MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST = 64_000;
export const MAX_MODELOS_ESFUERZO_RUST = 64;
export const MIN_TOKENS_ENTRADA_ESFUERZO_RUST = 1;
export const MAX_TOKENS_ENTRADA_ESFUERZO_RUST = 2_000_000;
export const MAX_PRESUPUESTO_USD_ESFUERZO_RUST = 500;

export type MotorActivoNucleoV3 = "rust-nativo" | "ts-respaldo";
export type ModoConexionNucleoV3 = "daemon-persistente" | "one-shot" | "ts-respaldo";

export interface OpcionesPuenteRustV3 {
  readonly rutaBinario?: string;
  readonly timeoutMs?: number;
  readonly forzarRespaldoTs?: boolean;
  readonly forzarRefresco?: boolean;
  readonly usarDaemon?: boolean;
}

export interface EstadoDaemonNucleoRustV3 {
  readonly activo: boolean;
  readonly pid: number | null;
  readonly rutaBinario: string | null;
  readonly solicitudesAtendidas: number;
  readonly reconexiones: number;
  readonly enCola: number;
}

export interface EstadoNucleoRustV3 {
  readonly ok: true;
  readonly version: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly disponibleRust: boolean;
  readonly binario: string | null;
  readonly capacidades: readonly string[];
  readonly sha256Prueba: string;
  readonly latenciaRustUs: number;
  readonly motivoFallback?: string;
}

export interface ResultadoSha256RustV3 {
  readonly ok: true;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface DocumentoBusquedaRustV3 {
  readonly id: string;
  readonly texto: string;
  readonly peso?: number;
}

export interface SolicitudBusquedaHibridaRustV3 {
  readonly consulta: string;
  readonly documentos: readonly DocumentoBusquedaRustV3[];
  readonly topK?: number;
}

export interface ItemBusquedaHibridaRustV3 {
  readonly id: string;
  readonly puntajeRrf: number;
  readonly bm25: number;
  readonly coseno: number;
}

export interface ResultadoBusquedaHibridaRustV3 {
  readonly ok: true;
  readonly resultados: readonly ItemBusquedaHibridaRustV3[];
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface NodoMctsEntradaRustV3 {
  readonly id: string;
  readonly padreId: string | null;
  readonly generacion: number;
  readonly visitas: number;
  readonly recompensa: number;
  readonly robustez: number;
  readonly latenciaMs: number;
  readonly costeUsd: number;
}

export interface SolicitudMctsParetoRustV3 {
  readonly nodos: readonly NodoMctsEntradaRustV3[];
  readonly constanteExploracion?: number;
  readonly topK?: number;
}

export interface ItemRankingMctsRustV3 {
  readonly id: string;
  readonly ucb1: number;
  readonly fitnessPareto: number;
  readonly dominado: boolean;
  readonly seleccionarParaMutar: boolean;
}

export interface ResultadoMctsParetoRustV3 {
  readonly ok: true;
  readonly fronteraPareto: readonly string[];
  readonly ranking: readonly ItemRankingMctsRustV3[];
  readonly mejorId: string | null;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface NodoGrafoEntradaRustV3 {
  readonly id: string;
  readonly peso?: number;
  readonly grupo?: string;
}

export interface AristaGrafoEntradaRustV3 {
  readonly origen: string;
  readonly destino: string;
  readonly peso?: number;
}

export interface SolicitudLayoutGrafoRustV3 {
  readonly nodos: readonly NodoGrafoEntradaRustV3[];
  readonly aristas: readonly AristaGrafoEntradaRustV3[];
  readonly ancho?: number;
  readonly alto?: number;
  readonly iteraciones?: number;
  readonly semilla?: number;
}

export interface PosicionNodoGrafoRustV3 {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface ResultadoLayoutGrafoRustV3 {
  readonly ok: true;
  readonly posiciones: readonly PosicionNodoGrafoRustV3[];
  readonly energiaFinal: number;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface SolicitudAuditoriaCodigoRustV3 {
  readonly codigo: string;
  readonly lenguaje?: string;
}

export interface HallazgoAuditoriaRustV3 {
  readonly severidad: "critica" | "alta" | "media" | "baja";
  readonly regla: string;
  readonly detalle: string;
}

export interface ResultadoAuditoriaCodigoRustV3 {
  readonly ok: true;
  readonly seguro: boolean;
  readonly hallazgos: readonly HallazgoAuditoriaRustV3[];
  readonly entropiaMaxima: number;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

// ── Contratos R29 (`v3.29.0`) ────────────────────────────────────────────────

export interface ArchivoCodigoEntradaRustV3 {
  readonly ruta: string;
  readonly contenido: string;
}

export interface SolicitudAnalizarGrafoCodigoRustV3 {
  readonly archivos: readonly ArchivoCodigoEntradaRustV3[];
}

export interface ArchivoAnalizadoGrafoRustV3 {
  readonly ruta: string;
  readonly lenguaje: string;
  readonly lineas: number;
  readonly simbolos: readonly string[];
  readonly imports: readonly string[];
  readonly complejidadCiclomatica: number;
}

export interface AristaGrafoCodigoRustV3 {
  readonly origen: string;
  readonly destino: string;
}

export interface HotspotCodigoRustV3 {
  readonly ruta: string;
  readonly puntajeRiesgo: number;
  readonly motivo: string;
}

export interface ResultadoAnalizarGrafoCodigoRustV3 {
  readonly ok: true;
  readonly archivos: readonly ArchivoAnalizadoGrafoRustV3[];
  readonly aristas: readonly AristaGrafoCodigoRustV3[];
  readonly ciclos: readonly (readonly string[])[];
  readonly hotspots: readonly HotspotCodigoRustV3[];
  readonly impacto: Readonly<Record<string, readonly string[]>>;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface ArchivoParcheEntradaRustV3 {
  readonly ruta: string;
  readonly contenidoOriginal: string;
  readonly contenidoNuevo: string;
}

export interface SolicitudParcheRustV3 {
  readonly archivos: readonly ArchivoParcheEntradaRustV3[];
}

export interface ArchivoParcheVerificadoRustV3 {
  readonly ruta: string;
  readonly lineasAgregadas: number;
  readonly lineasEliminadas: number;
  readonly sha256Antes: string;
  readonly sha256Despues: string;
  readonly diffUnificado: string;
}

export interface ResultadoParcheRustV3 {
  readonly ok: boolean;
  readonly seguro: boolean;
  readonly hallazgosSeguridad: readonly HallazgoAuditoriaRustV3[];
  readonly archivos: readonly ArchivoParcheVerificadoRustV3[];
  readonly totalAgregadas: number;
  readonly totalEliminadas: number;
  readonly manifiestoSha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

export interface ParticipanteTorneoEntradaRustV3 {
  readonly id: string;
  readonly casa: string;
  readonly pruebasPasadas: number;
  readonly pruebasTotales: number;
  readonly calidad: number;
  readonly latenciaMs: number;
  readonly costeUsd: number;
  readonly seguro: boolean;
}

export interface ComparacionTorneoEntradaRustV3 {
  readonly ganadorId: string;
  readonly perdedorId: string;
  readonly peso?: number;
}

export interface SolicitudTorneoVerificadoRustV3 {
  readonly participantes: readonly ParticipanteTorneoEntradaRustV3[];
  readonly comparaciones?: readonly ComparacionTorneoEntradaRustV3[];
}

export interface RankingTorneoRustV3 {
  readonly id: string;
  readonly casa: string;
  readonly elo: number;
  readonly wilsonInferior: number;
  readonly puntajePareto: number;
  readonly enFronteraPareto: boolean;
  readonly descalificado: boolean;
}

export interface ResultadoTorneoVerificadoRustV3 {
  readonly ok: true;
  readonly ganadorId: string | null;
  readonly ranking: readonly RankingTorneoRustV3[];
  readonly consensoPct: number;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
}

// ── Contrato R30 (`v3.30.0`): Auditor Perceptual WCAG 2.1 + APCA-W3 ─────────

export interface ParContrasteUiEntradaRustV3 {
  readonly id: string;
  readonly frente: string;
  readonly fondo: string;
  readonly esGrande?: boolean;
}

export interface SolicitudContrasteUiRustV3 {
  readonly pares: readonly ParContrasteUiEntradaRustV3[];
}

export interface ResultadoParContrasteUiRustV3 {
  readonly id: string;
  readonly frente: string;
  readonly fondo: string;
  readonly esGrande: boolean;
  readonly valido: boolean;
  readonly luminanciaFrente: number;
  readonly luminanciaFondo: number;
  readonly ratioWcag: number;
  readonly apcaLc: number;
  readonly apcaLcConSigno: number;
  readonly polaridad: "texto-claro-sobre-oscuro" | "texto-oscuro-sobre-claro" | "neutra";
  readonly aprobadoAa: boolean;
  readonly aprobadoAaa: boolean;
  readonly aprobadoApca: boolean;
  readonly sugerenciaFrente: string | null;
  readonly sugerencia: string | null;
  readonly error?: string;
}

export interface ResultadoContrasteUiRustV3 {
  readonly ok: boolean;
  readonly pares: readonly ResultadoParContrasteUiRustV3[];
  readonly resultados: readonly ResultadoParContrasteUiRustV3[];
  readonly totalPares: number;
  readonly totalEvaluados: number;
  readonly totalAprobados: number;
  readonly aprobadosAa: number;
  readonly aprobadosAaa: number;
  readonly aprobadosApca: number;
  readonly tasaAprobacionPct: number;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
  readonly error?: string;
}

// ── Contratos R31 (`v3.31.0`): Planificador DAG Paralelo + Compresor AST ────

export interface TareaDagEntradaRustV3 {
  readonly id: string;
  readonly nombre?: string;
  readonly dependencias?: readonly string[];
  readonly archivosEscritura?: readonly string[];
  readonly duracionEstimadaMs?: number;
  readonly casa?: string;
}

export interface SolicitudPlanificarDagRustV3 {
  readonly tareas: readonly TareaDagEntradaRustV3[];
  readonly permitirAutoSerializarConflictos?: boolean;
}

export interface NodoDagPlanificadoRustV3 {
  readonly id: string;
  readonly oleada: number;
  readonly inicioTempranoMs: number;
  readonly finTempranoMs: number;
  readonly holguraMs: number;
  readonly enRutaCritica: boolean;
}

export interface ConflictoEscrituraDagRustV3 {
  readonly oleada: number;
  readonly tareaA: string;
  readonly tareaB: string;
  readonly rutaConflicto: string;
}

export interface ResultadoPlanificarDagRustV3 {
  readonly ok: boolean;
  readonly oleadas: readonly (readonly string[])[];
  readonly ordenTopologico: readonly string[];
  readonly nodos: readonly NodoDagPlanificadoRustV3[];
  readonly rutaCritica: readonly string[];
  readonly duracionCriticaMs: number;
  readonly duracionSecuencialMs: number;
  readonly factorAceleracion: number;
  readonly conflictosEscritura: readonly ConflictoEscrituraDagRustV3[];
  readonly conflictosResueltos: readonly ConflictoEscrituraDagRustV3[];
  readonly nodosEnCiclo?: readonly string[];
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
  readonly error?: string;
}

export interface SolicitudComprimirContextoRustV3 {
  readonly consulta: string;
  readonly presupuestoTokens: number;
  readonly archivos: readonly ArchivoCodigoEntradaRustV3[];
}

export interface ArchivoComprimidoContextoRustV3 {
  readonly ruta: string;
  readonly relevancia: number;
  readonly modo: "completo" | "esqueleto";
  readonly tokensAntes: number;
  readonly tokensDespues: number;
  readonly simbolosPreservados: readonly string[];
}

export interface ResultadoComprimirContextoRustV3 {
  readonly ok: boolean;
  readonly contextoComprimido: string;
  readonly tokensAntes: number;
  readonly tokensDespues: number;
  readonly ahorroTokensPct: number;
  readonly archivosIncluidos: readonly ArchivoComprimidoContextoRustV3[];
  readonly simbolosTotalesPreservados: number;
  readonly sha256: string;
  readonly motorActivo: MotorActivoNucleoV3;
  readonly modoConexion: ModoConexionNucleoV3;
  readonly latenciaRustUs: number;
  readonly error?: string;
}

// ============================================================================
// UTILIDADES COMPARTIDAS DE VALIDACIÓN Y SANEAMIENTO DE RUTAS
// ============================================================================

export const RE_HEX_COLOR_ESTRICTO = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
export const RE_CONTROL_CONTRASTE = /[\x00-\x1f\x7f]/;

export function sanearRutaBinarioPrivada(ruta: string | null): string | null {
  if (!ruta) return null;
  const home = os.homedir();
  let limpia = ruta;
  if (home && (limpia === home || limpia.startsWith(`${home}${path.sep}`))) {
    limpia = `~${limpia.slice(home.length)}`;
  }
  return limpia.replace(/(?:\/home|\/Users)\/[^/]+(?=\/|$)/g, "~");
}

export function esRutaParcheProhibida(ruta: string): string | null {
  if (!ruta || ruta.length > 260 || /[\x00-\x1f\x7f\\]/.test(ruta)) {
    return "Ruta de parche vacía, excesiva o con caracteres prohibidos.";
  }
  if (ruta.startsWith("/") || ruta.startsWith("~") || /^[A-Za-z]:/.test(ruta)) {
    return "Rutas absolutas prohibidas en parches verificados.";
  }
  if (ruta.toLowerCase().includes(".config/esme/mente")) {
    return "Ruta protegida de mente local bloqueada.";
  }
  const segmentos = ruta.split("/");
  for (const seg of segmentos) {
    if (!seg || seg === "." || seg === "..") {
      return `Recorrido de ruta no permitido ('${seg || "/"}').`;
    }
    const lower = seg.toLowerCase();
    const sinPuntosFin = lower.replace(/\.+$/, "");
    if (
      sinPuntosFin === ".git" ||
      sinPuntosFin === ".env" ||
      lower.startsWith(".env.") ||
      lower.endsWith(".env") ||
      sinPuntosFin === ".ssh" ||
      sinPuntosFin === ".npmrc" ||
      sinPuntosFin === ".netrc" ||
      sinPuntosFin === "mente_v2" ||
      sinPuntosFin === "mem.db" ||
      sinPuntosFin === "rea" ||
      sinPuntosFin === "id_rsa" ||
      sinPuntosFin === "id_ed25519" ||
      sinPuntosFin === "id_ecdsa" ||
      sinPuntosFin === "id_dsa" ||
      sinPuntosFin === "authorized_keys" ||
      sinPuntosFin === "known_hosts"
    ) {
      return `Ruta sensible protegida por política fail-closed ('${seg}').`;
    }
  }
  return null;
}

// ============================================================================
// RESPALDOS DETERMINISTAS R28 (`buscar_hibrido`, `mcts`, `grafo`, `auditar`)
// ============================================================================

function normalizarTextoBusq(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function tokenizarBusq(texto: string): string[] {
  return normalizarTextoBusq(texto).match(/[a-z0-9]{2,}/g) ?? [];
}

function hashFnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function vectorizar256(texto: string): Float64Array {
  const vec = new Float64Array(256);
  const norm = normalizarTextoBusq(texto).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const tokens = norm.match(/[a-z0-9]{2,}/g) ?? [];

  for (const tok of tokens) {
    const h = hashFnv1a32(`t:${tok}`);
    const idx = h & 255;
    const signo = (h & 256) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + signo * 1.5;
  }

  for (let i = 0; i + 3 <= norm.length && i < 1200; i++) {
    const tri = norm.slice(i, i + 3);
    if (tri.trim().length < 2) continue;
    const h = hashFnv1a32(`g:${tri}`);
    const idx = h & 255;
    const signo = (h & 256) === 0 ? 1 : -1;
    vec[idx] = (vec[idx] ?? 0) + signo;
  }

  let sumaCuad = 0;
  for (let i = 0; i < 256; i++) {
    const v = vec[i] ?? 0;
    sumaCuad += v * v;
  }
  const norma = Math.sqrt(sumaCuad);
  if (norma > 0) {
    for (let i = 0; i < 256; i++) {
      vec[i] = (vec[i] ?? 0) / norma;
    }
  }
  return vec;
}

function similitudCoseno256(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < 256; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return Math.max(0, Math.min(1, dot));
}

export function buscarHibridoRespaldoTs(
  entrada: SolicitudBusquedaHibridaRustV3,
): readonly ItemBusquedaHibridaRustV3[] {
  const docs = entrada.documentos.slice(0, 1000);
  const topK = Math.max(1, Math.min(docs.length || 1, Math.floor(entrada.topK ?? 10)));
  if (docs.length === 0) return [];

  const qTokens = tokenizarBusq(entrada.consulta);
  const qVec = vectorizar256(entrada.consulta);
  const docTokens = docs.map((d) => tokenizarBusq(d.texto));
  const avgdl =
    docTokens.reduce((acc, t) => acc + t.length, 0) / Math.max(1, docTokens.length);

  const df = new Map<string, number>();
  for (const toks of docTokens) {
    const unicos = new Set(toks);
    for (const u of unicos) {
      df.set(u, (df.get(u) ?? 0) + 1);
    }
  }

  const k1 = 1.5;
  const b = 0.75;
  const nDocs = docs.length;

  const puntuados = docs.map((doc, idx) => {
    const toks = docTokens[idx]!;
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    const dl = toks.length;
    const peso = typeof doc.peso === "number" && Number.isFinite(doc.peso) && doc.peso > 0 ? doc.peso : 1;

    let bm25 = 0;
    for (const qt of qTokens) {
      const f = tf.get(qt) ?? 0;
      if (f === 0) continue;
      const nq = df.get(qt) ?? 0;
      const idf = Math.log(1 + (nDocs - nq + 0.5) / (nq + 0.5));
      const num = f * (k1 + 1);
      const den = f + k1 * (1 - b + b * (dl / Math.max(1, avgdl)));
      bm25 += idf * (num / den);
    }
    bm25 = Math.round(bm25 * peso * 10_000) / 10_000;

    const coseno =
      Math.round(similitudCoseno256(qVec, vectorizar256(doc.texto)) * 10_000) / 10_000;

    return { id: doc.id, bm25, coseno, peso };
  });

  const ordenBm25 = [...puntuados].sort((a, b) => b.bm25 - a.bm25 || a.id.localeCompare(b.id));
  const ordenCos = [...puntuados].sort((a, b) => b.coseno - a.coseno || a.id.localeCompare(b.id));
  const rankBm25 = new Map(ordenBm25.map((x, i) => [x.id, i + 1]));
  const rankCos = new Map(ordenCos.map((x, i) => [x.id, i + 1]));

  const kRrf = 60;
  return puntuados
    .map((p) => {
      const r1 = rankBm25.get(p.id) ?? nDocs;
      const r2 = rankCos.get(p.id) ?? nDocs;
      const rrf = (1 / (kRrf + r1) + 1 / (kRrf + r2)) * (0.85 + 0.15 * Math.min(2, p.peso));
      return {
        id: p.id,
        puntajeRrf: Math.round(rrf * 1_000_000) / 1_000_000,
        bm25: p.bm25,
        coseno: p.coseno,
      };
    })
    .sort((a, b) => b.puntajeRrf - a.puntajeRrf || b.bm25 - a.bm25 || a.id.localeCompare(b.id))
    .slice(0, topK);
}

export function evaluarMctsParetoRespaldoTs(entrada: SolicitudMctsParetoRustV3): {
  readonly fronteraPareto: readonly string[];
  readonly ranking: readonly ItemRankingMctsRustV3[];
  readonly mejorId: string | null;
} {
  const nodos = entrada.nodos.slice(0, 512);
  if (nodos.length === 0) {
    return { fronteraPareto: [], ranking: [], mejorId: null };
  }

  const cExp =
    typeof entrada.constanteExploracion === "number" &&
    Number.isFinite(entrada.constanteExploracion) &&
    entrada.constanteExploracion >= 0
      ? entrada.constanteExploracion
      : Math.SQRT2;
  const topK = Math.max(1, Math.min(nodos.length, Math.floor(entrada.topK ?? 3)));

  const totalVisitas = Math.max(
    1,
    nodos.reduce((acc, n) => acc + Math.max(1, n.visitas), 0),
  );
  const maxLat = Math.max(1, ...nodos.map((n) => Math.max(0.01, n.latenciaMs)));
  const maxCoste = Math.max(0.000001, ...nodos.map((n) => Math.max(0, n.costeUsd)));

  const dominados = new Set<string>();
  for (let i = 0; i < nodos.length; i++) {
    const b = nodos[i]!;
    for (let j = 0; j < nodos.length; j++) {
      if (i === j) continue;
      const a = nodos[j]!;
      const noPeor =
        a.recompensa >= b.recompensa &&
        a.robustez >= b.robustez &&
        a.latenciaMs <= b.latenciaMs &&
        a.costeUsd <= b.costeUsd;
      const estricto =
        a.recompensa > b.recompensa ||
        a.robustez > b.robustez ||
        a.latenciaMs < b.latenciaMs ||
        a.costeUsd < b.costeUsd;
      if (noPeor && estricto) {
        dominados.add(b.id);
        break;
      }
    }
  }

  const evaluados = nodos.map((n) => {
    const visitas = Math.max(1, n.visitas);
    const qMedio = n.recompensa;
    const exploracion = cExp * Math.sqrt(Math.log(totalVisitas + 1) / visitas);
    const ucb1 = Math.round((qMedio + exploracion) * 10_000) / 10_000;

    const normLat = 1 - Math.min(1, Math.max(0, n.latenciaMs) / maxLat);
    const normCoste = 1 - Math.min(1, Math.max(0, n.costeUsd) / maxCoste);
    const dominado = dominados.has(n.id);
    const fitnessBruto =
      0.55 * n.recompensa +
      0.25 * n.robustez +
      0.12 * normLat +
      0.08 * normCoste +
      (dominado ? 0 : 0.05);
    const fitnessPareto = Math.round(Math.max(0, Math.min(1.05, fitnessBruto)) * 10_000) / 10_000;

    return { id: n.id, ucb1, fitnessPareto, dominado };
  });

  evaluados.sort(
    (a, b) =>
      Number(a.dominado) - Number(b.dominado) ||
      b.fitnessPareto - a.fitnessPareto ||
      b.ucb1 - a.ucb1 ||
      a.id.localeCompare(b.id),
  );

  const porUcb = [...evaluados]
    .sort(
      (a, b) =>
        Number(a.dominado) - Number(b.dominado) ||
        b.ucb1 - a.ucb1 ||
        b.fitnessPareto - a.fitnessPareto,
    )
    .slice(0, topK);
  const paraMutar = new Set(porUcb.map((x) => x.id));

  const ranking: ItemRankingMctsRustV3[] = evaluados.map((e) => ({
    id: e.id,
    ucb1: e.ucb1,
    fitnessPareto: e.fitnessPareto,
    dominado: e.dominado,
    seleccionarParaMutar: paraMutar.has(e.id),
  }));

  const fronteraPareto = ranking.filter((r) => !r.dominado).map((r) => r.id);
  const mejorId = ranking[0]?.id ?? null;

  return { fronteraPareto, ranking, mejorId };
}

export function calcularLayoutGrafoRespaldoTs(entrada: SolicitudLayoutGrafoRustV3): {
  readonly posiciones: readonly PosicionNodoGrafoRustV3[];
  readonly energiaFinal: number;
} {
  const nodos = entrada.nodos.slice(0, MAX_NODOS_GRAFO_RUST);
  const n = nodos.length;
  const ancho = Math.max(120, Math.min(4000, Math.floor(entrada.ancho ?? 800)));
  const alto = Math.max(120, Math.min(4000, Math.floor(entrada.alto ?? 520)));
  const iteraciones = Math.max(10, Math.min(200, Math.floor(entrada.iteraciones ?? 80)));

  if (n === 0) return { posiciones: [], energiaFinal: 0 };
  if (n === 1) {
    return {
      posiciones: [{ id: nodos[0]!.id, x: Math.round(ancho / 2), y: Math.round(alto / 2) }],
      energiaFinal: 0,
    };
  }

  let estadoRng = (Math.floor(entrada.semilla ?? 42) >>> 0) || 1;
  const rand = (): number => {
    estadoRng = (estadoRng + 0x6d2b79f5) >>> 0;
    let t = Math.imul(estadoRng ^ (estadoRng >>> 15), 1 | estadoRng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };

  const margen = Math.min(48, Math.floor(Math.min(ancho, alto) * 0.08));
  const cx = ancho / 2;
  const cy = alto / 2;
  const radioInicial = Math.min(ancho, alto) * 0.32;

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const idxPorId = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    idxPorId.set(nodos[i]!.id, i);
    const angulo = (2 * Math.PI * i) / n + (rand() - 0.5) * 0.15;
    const r = radioInicial * (0.65 + 0.35 * rand());
    xs[i] = cx + Math.cos(angulo) * r;
    ys[i] = cy + Math.sin(angulo) * r;
  }

  const aristasIdx: { readonly u: number; readonly v: number; readonly peso: number }[] = [];
  for (const ar of entrada.aristas) {
    const u = idxPorId.get(ar.origen);
    const v = idxPorId.get(ar.destino);
    if (u === undefined || v === undefined || u === v) continue;
    const peso = typeof ar.peso === "number" && Number.isFinite(ar.peso) && ar.peso > 0 ? ar.peso : 1;
    aristasIdx.push({ u, v, peso: Math.min(5, peso) });
  }

  const area = (ancho - 2 * margen) * (alto - 2 * margen);
  const k = Math.sqrt(area / n);
  const sepMin = Math.max(18, Math.min(44, k * 0.32));
  let temperatura = Math.min(ancho, alto) * 0.12;
  const enfriamiento = temperatura / (iteraciones + 1);
  let energiaFinal = 0;

  for (let iter = 0; iter < iteraciones; iter++) {
    dx.fill(0);
    dy.fill(0);

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i]! - xs[j]!;
        let vy = ys[i]! - ys[j]!;
        let dist = Math.hypot(vx, vy);
        if (dist < 0.01) {
          vx = (rand() - 0.5) * 2;
          vy = (rand() - 0.5) * 2;
          dist = Math.hypot(vx, vy) || 1;
        }
        const fuerzaRep = Math.min(k * 6, (k * k) / dist);
        const empujeExtra = dist < sepMin ? (sepMin - dist) * 1.4 : 0;
        const ux = vx / dist;
        const uy = vy / dist;
        const fx = ux * (fuerzaRep + empujeExtra);
        const fy = uy * (fuerzaRep + empujeExtra);
        dx[i] = dx[i]! + fx;
        dy[i] = dy[i]! + fy;
        dx[j] = dx[j]! - fx;
        dy[j] = dy[j]! - fy;
      }
    }

    for (const ar of aristasIdx) {
      const vx = xs[ar.u]! - xs[ar.v]!;
      const vy = ys[ar.u]! - ys[ar.v]!;
      const dist = Math.hypot(vx, vy) || 0.01;
      const fuerzaAtr = ((dist * dist) / Math.max(1, k)) * (0.4 + 0.25 * ar.peso);
      const fx = (vx / dist) * fuerzaAtr;
      const fy = (vy / dist) * fuerzaAtr;
      dx[ar.u] = dx[ar.u]! - fx;
      dy[ar.u] = dy[ar.u]! - fy;
      dx[ar.v] = dx[ar.v]! + fx;
      dy[ar.v] = dy[ar.v]! + fy;
    }

    let energiaIter = 0;
    for (let i = 0; i < n; i++) {
      const gx = (cx - xs[i]!) * 0.08;
      const gy = (cy - ys[i]!) * 0.08;
      const fx = dx[i]! + gx;
      const fy = dy[i]! + gy;
      const mag = Math.hypot(fx, fy) || 1;
      const paso = Math.min(mag, temperatura);
      energiaIter += paso;
      xs[i] = Math.max(margen, Math.min(ancho - margen, xs[i]! + (fx / mag) * paso));
      ys[i] = Math.max(margen, Math.min(alto - margen, ys[i]! + (fy / mag) * paso));
    }
    energiaFinal = energiaIter / n;
    temperatura = Math.max(0.5, temperatura - enfriamiento);
  }

  for (let paso = 0; paso < 6; paso++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i]! - xs[j]!;
        let vy = ys[i]! - ys[j]!;
        let dist = Math.hypot(vx, vy);
        if (dist < sepMin) {
          if (dist < 0.01) {
            vx = 1;
            vy = 0.5;
            dist = Math.hypot(vx, vy);
          }
          const delta = (sepMin - dist) * 0.52;
          const ox = (vx / dist) * delta;
          const oy = (vy / dist) * delta;
          xs[i] = Math.max(margen, Math.min(ancho - margen, xs[i]! + ox));
          ys[i] = Math.max(margen, Math.min(alto - margen, ys[i]! + oy));
          xs[j] = Math.max(margen, Math.min(ancho - margen, xs[j]! - ox));
          ys[j] = Math.max(margen, Math.min(alto - margen, ys[j]! - oy));
        }
      }
    }
  }

  return {
    posiciones: nodos.map((nodo, i) => ({
      id: nodo.id,
      x: Math.round((xs[i] ?? cx) * 100) / 100,
      y: Math.round((ys[i] ?? cy) * 100) / 100,
    })),
    energiaFinal: Math.round(energiaFinal * 1000) / 1000,
  };
}

function entropiaShannon(token: string): number {
  if (token.length === 0) return 0;
  const freq = new Map<string, number>();
  for (const ch of token) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const count of freq.values()) {
    const p = count / token.length;
    h -= p * Math.log2(p);
  }
  return h;
}

export function auditarCodigoRespaldoTs(entrada: SolicitudAuditoriaCodigoRustV3): {
  readonly seguro: boolean;
  readonly hallazgos: readonly HallazgoAuditoriaRustV3[];
  readonly entropiaMaxima: number;
  readonly sha256: string;
} {
  const codigo = String(entrada.codigo ?? "");
  const sha256 = createHash("sha256").update(codigo, "utf8").digest("hex");
  const hallazgos: HallazgoAuditoriaRustV3[] = [];

  let entropiaMaxima = 0;
  const tokens = codigo.match(/[A-Za-z0-9+/=_-]{20,}/g) ?? [];
  let alertaEntropia = false;
  for (const tok of tokens.slice(0, 200)) {
    const tieneMezcla = /[A-Z]/.test(tok) && /[a-z]/.test(tok) && /\d/.test(tok);
    const h = entropiaShannon(tok);
    if (h > entropiaMaxima) entropiaMaxima = h;
    if (h > 4.2 && tieneMezcla && !alertaEntropia) {
      alertaEntropia = true;
      hallazgos.push({
        severidad: "alta",
        regla: "secreto-alta-entropia",
        detalle: `Token de alta entropía detectado (H=${h.toFixed(2)} > 4.20; valor redactado).`,
      });
    }
  }

  const patronesSecretos: readonly { readonly regla: string; readonly re: RegExp; readonly detalle: string }[] = [
    {
      regla: "secreto-clave-privada",
      re: /BEGIN [A-Z0-9 ]*PRIVATE KEY/i,
      detalle: "Bloque de clave privada incrustado en código.",
    },
    {
      regla: "secreto-prefijo-api",
      re: /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9_]{12,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,})\b/,
      detalle: "Credencial API/token oficial incrustada en código (redactada).",
    },
  ];
  for (const p of patronesSecretos) {
    if (p.re.test(codigo)) {
      hallazgos.push({ severidad: "critica", regla: p.regla, detalle: p.detalle });
    }
  }

  const sumideros: readonly { readonly regla: string; readonly re: RegExp; readonly detalle: string }[] = [
    { regla: "sumidero-eval-exec", re: /\b(?:eval|exec)\s*\(/, detalle: "Uso de eval()/exec() bloqueado." },
    {
      regla: "sumidero-sistema",
      re: /\b(?:os\.system|os\.popen|subprocess|child_process|__import__)\b/,
      detalle: "Invocación peligrosa de sistema/subproceso o importación dinámica bloqueada.",
    },
    {
      regla: "sumidero-socket-red",
      re: /\b(?:import\s+socket|from\s+socket\s+import)\b/,
      detalle: "Importación directa de socket de red bloqueada.",
    },
    {
      regla: "sumidero-sql-attach",
      re: /\bATTACH\s+(?:DATABASE\s+)?['"`]/i,
      detalle: "Sentencia SQL ATTACH prohibida en sandbox en memoria.",
    },
    {
      regla: "bomba-exponencial",
      re: /\*\*\s*\(?\s*\d{6,}/,
      detalle: "Exponente masivo detectado (posible DoS exponencial).",
    },
  ];
  for (const s of sumideros) {
    if (s.re.test(codigo)) {
      hallazgos.push({ severidad: "alta", regla: s.regla, detalle: s.detalle });
    }
  }

  const reSsrf =
    /(?:https?:\/\/(?:127\.\d+\.\d+\.\d+|localhost|169\.254\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+|\[::1\]|\[(?:fc|fd)[0-9a-f]{2}:|\[fe80:)|::ffff:(?:169\.254\.|127\.|10\.|192\.168\.)|\b169\.254\.169\.254\b|(?:\.nip\.io|\.localtest\.me|\.sslip\.io|\.xip\.io)\b)/i;
  if (reSsrf.test(codigo)) {
    hallazgos.push({
      severidad: "alta",
      regla: "ssrf-destino-interno",
      detalle: "URL o destino interno/loopback/RFC1918/CGNAT/wildcard-DNS detectado en código.",
    });
  }

  if (/open\s*\(\s*['"]\/(?:etc\/(?:passwd|shadow|hosts)|proc\/self\/environ)/i.test(codigo)) {
    hallazgos.push({
      severidad: "critica",
      regla: "acceso-archivo-sensible",
      detalle: "Intento de lectura de archivo sensible del host bloqueado.",
    });
  }

  return {
    seguro: hallazgos.length === 0,
    hallazgos,
    entropiaMaxima: Math.round(entropiaMaxima * 1000) / 1000,
    sha256,
  };
}

// ============================================================================
// RESPALDOS DETERMINISTAS R29 (`grafo_codigo`, `parche`, `torneo`)
// ============================================================================

function detectarLenguajePorRuta(ruta: string): string {
  const lower = ruta.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".jsx")) return "javascript";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".rs")) return "rust";
  if (lower.endsWith(".sql")) return "sql";
  return "texto";
}

function extraerSimbolosYImports(
  ruta: string,
  contenido: string,
  lenguaje: string,
): {
  readonly simbolos: readonly string[];
  readonly imports: readonly string[];
  readonly complejidadCiclomatica: number;
} {
  const simbolos = new Set<string>();
  const imports = new Set<string>();

  if (lenguaje === "typescript" || lenguaje === "javascript") {
    for (const m of contenido.matchAll(
      /\b(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_]\w*)/g,
    )) {
      if (m[1]) simbolos.add(m[1]);
    }
    for (const m of contenido.matchAll(/\bexport\s+(?:const|let)\s+([A-Za-z_]\w*)/g)) {
      if (m[1]) simbolos.add(m[1]);
    }
    for (const m of contenido.matchAll(/(?:import|export)\s+[^'"]*?\s+from\s+['"]([^'"]+)['"]/g)) {
      if (m[1]) imports.add(m[1]);
    }
    for (const m of contenido.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (m[1]) imports.add(m[1]);
    }
  } else if (lenguaje === "python") {
    for (const m of contenido.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/gm)) {
      if (m[1]) simbolos.add(m[1]);
    }
    for (const m of contenido.matchAll(/^\s*from\s+([.\w]+)\s+import\b/gm)) {
      if (m[1]) imports.add(m[1]);
    }
    for (const m of contenido.matchAll(/^\s*import\s+([A-Za-z_][\w.]*)/gm)) {
      if (m[1]) imports.add(m[1]);
    }
  } else if (lenguaje === "rust") {
    for (const m of contenido.matchAll(
      /\b(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z_]\w*)/g,
    )) {
      if (m[1]) simbolos.add(m[1]);
    }
    for (const m of contenido.matchAll(/^\s*(?:pub\s+)?mod\s+([A-Za-z_]\w*)\s*;/gm)) {
      if (m[1]) imports.add(`./${m[1]}.rs`);
    }
    for (const m of contenido.matchAll(/\buse\s+(?:crate|super)::([A-Za-z_]\w*)/g)) {
      if (m[1]) imports.add(`./${m[1]}.rs`);
    }
  }

  const ramas =
    (contenido.match(/\b(?:if|elif|else\s+if|for|while|case|catch|match)\b|&&|\|\|/g) ?? []).length;
  const complejidadCiclomatica = Math.max(1, 1 + ramas);

  void ruta;

  return {
    simbolos: [...simbolos].slice(0, 64),
    imports: [...imports].slice(0, 64),
    complejidadCiclomatica,
  };
}

function resolverImportARutaArchivo(
  origen: string,
  especificador: string,
  conjuntoRutas: Set<string>,
): string | null {
  const dirOrigen = path.posix.dirname(origen.replace(/\\/g, "/"));
  const limpio = especificador.trim();
  const candidatos: string[] = [];

  if (limpio.startsWith(".")) {
    const base = path.posix.normalize(path.posix.join(dirOrigen, limpio));
    const sinJs = base.replace(/\.(?:m?js|cjs|ts|tsx|py|rs)$/, "");
    candidatos.push(
      base,
      `${sinJs}.ts`,
      `${sinJs}.tsx`,
      `${sinJs}.js`,
      `${sinJs}.mjs`,
      `${sinJs}.py`,
      `${sinJs}.rs`,
      `${sinJs}/index.ts`,
      `${sinJs}/index.js`,
    );
  } else {
    const relPy = limpio.replace(/^\.+/, "").replace(/\./g, "/");
    if (relPy) {
      candidatos.push(
        `${relPy}.py`,
        path.posix.normalize(path.posix.join(dirOrigen, `${relPy}.py`)),
        `${relPy}/__init__.py`,
        `${relPy}.rs`,
        path.posix.normalize(path.posix.join(dirOrigen, `${relPy}.rs`)),
      );
    }
  }

  for (const cand of candidatos) {
    const norm = cand.replace(/^\.\//, "");
    if (conjuntoRutas.has(norm) && norm !== origen) {
      return norm;
    }
  }
  return null;
}

export function analizarGrafoCodigoRespaldoTs(
  archivosInput: readonly ArchivoCodigoEntradaRustV3[],
): Omit<ResultadoAnalizarGrafoCodigoRustV3, "ok" | "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  const normRutas = archivosInput.map((a) => ({
    ruta: a.ruta.replace(/\\/g, "/").replace(/^\.\//, ""),
    contenido: a.contenido,
  }));
  const conjuntoRutas = new Set(normRutas.map((a) => a.ruta));

  const archivos: ArchivoAnalizadoGrafoRustV3[] = [];
  const aristas: AristaGrafoCodigoRustV3[] = [];
  const adyacencia = new Map<string, Set<string>>();
  const inversa = new Map<string, Set<string>>();

  for (const a of normRutas) {
    adyacencia.set(a.ruta, new Set());
    inversa.set(a.ruta, new Set());
  }

  for (const a of normRutas) {
    const lenguaje = detectarLenguajePorRuta(a.ruta);
    const lineas = a.contenido.length === 0 ? 0 : a.contenido.split(/\r?\n/).length;
    const ext = extraerSimbolosYImports(a.ruta, a.contenido, lenguaje);
    archivos.push({
      ruta: a.ruta,
      lenguaje,
      lineas,
      simbolos: ext.simbolos,
      imports: ext.imports,
      complejidadCiclomatica: ext.complejidadCiclomatica,
    });

    for (const imp of ext.imports) {
      const dest = resolverImportARutaArchivo(a.ruta, imp, conjuntoRutas);
      if (dest && !adyacencia.get(a.ruta)!.has(dest)) {
        adyacencia.get(a.ruta)!.add(dest);
        inversa.get(dest)!.add(a.ruta);
        aristas.push({ origen: a.ruta, destino: dest });
      }
    }
  }

  const ciclos: string[][] = [];
  const ciclosClaves = new Set<string>();
  const estado = new Map<string, 0 | 1 | 2>();
  const pila: string[] = [];

  const dfs = (u: string): void => {
    estado.set(u, 1);
    pila.push(u);
    for (const v of [...(adyacencia.get(u) ?? [])].sort()) {
      const st = estado.get(v) ?? 0;
      if (st === 0) {
        dfs(v);
      } else if (st === 1) {
        const idx = pila.indexOf(v);
        if (idx >= 0) {
          const ciclo = pila.slice(idx);
          const minElem = [...ciclo].sort()[0]!;
          const rotIdx = ciclo.indexOf(minElem);
          const canon = [...ciclo.slice(rotIdx), ...ciclo.slice(0, rotIdx)];
          const clave = canon.join("->");
          if (!ciclosClaves.has(clave) && ciclos.length < 32) {
            ciclosClaves.add(clave);
            ciclos.push(canon);
          }
        }
      }
    }
    pila.pop();
    estado.set(u, 2);
  };

  for (const a of archivos) {
    if ((estado.get(a.ruta) ?? 0) === 0) {
      dfs(a.ruta);
    }
  }

  const impacto: Record<string, readonly string[]> = {};
  for (const a of archivos) {
    const visitados = new Set<string>();
    const colaBfs = [...(inversa.get(a.ruta) ?? [])];
    while (colaBfs.length > 0) {
      const cur = colaBfs.shift()!;
      if (visitados.has(cur) || cur === a.ruta) continue;
      visitados.add(cur);
      for (const sig of inversa.get(cur) ?? []) {
        if (!visitados.has(sig)) colaBfs.push(sig);
      }
    }
    impacto[a.ruta] = [...visitados].sort();
  }

  const nodosEnCiclo = new Set<string>(ciclos.flat());
  const hotspots: HotspotCodigoRustV3[] = archivos
    .map((a) => {
      const dependientes = impacto[a.ruta]?.length ?? 0;
      const enCiclo = nodosEnCiclo.has(a.ruta);
      const riesgo =
        Math.round(
          (a.complejidadCiclomatica * 1.8 + dependientes * 8 + a.lineas / 60 + (enCiclo ? 25 : 0)) *
            100,
        ) / 100;
      const motivos: string[] = [];
      if (enCiclo) motivos.push("participa en ciclo de dependencias");
      if (a.complejidadCiclomatica >= 10) motivos.push(`complejidad ciclomática ${a.complejidadCiclomatica}`);
      if (dependientes > 0) motivos.push(`radio de impacto ${dependientes} archivo(s)`);
      if (motivos.length === 0) motivos.push(`${a.lineas} líneas · ${a.simbolos.length} símbolo(s)`);
      return {
        ruta: a.ruta,
        puntajeRiesgo: riesgo,
        motivo: motivos.join("; "),
      };
    })
    .sort((a, b) => b.puntajeRiesgo - a.puntajeRiesgo || a.ruta.localeCompare(b.ruta));

  const sha256 = createHash("sha256")
    .update(
      JSON.stringify({
        archivos: archivos.map((a) => ({
          ruta: a.ruta,
          lineas: a.lineas,
          complejidad: a.complejidadCiclomatica,
        })),
        aristas,
        ciclos,
      }),
      "utf8",
    )
    .digest("hex");

  return { archivos, aristas, ciclos, hotspots, impacto, sha256 };
}

function calcularDiffUnificadoAcotado(
  ruta: string,
  original: string,
  nuevo: string,
): {
  readonly lineasAgregadas: number;
  readonly lineasEliminadas: number;
  readonly diffUnificado: string;
} {
  const a = original === "" ? [] : original.split(/\r?\n/);
  const b = nuevo === "" ? [] : nuevo.split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  const ops: { readonly tipo: " " | "-" | "+"; readonly texto: string }[] = [];

  if (n * m <= 250_000) {
    const ancho = m + 1;
    const dp = new Int32Array((n + 1) * ancho);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i * ancho + j] = (dp[(i + 1) * ancho + (j + 1)] ?? 0) + 1;
        } else {
          const abajo = dp[(i + 1) * ancho + j] ?? 0;
          const der = dp[i * ancho + (j + 1)] ?? 0;
          dp[i * ancho + j] = abajo >= der ? abajo : der;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        ops.push({ tipo: " ", texto: a[i]! });
        i++;
        j++;
      } else if ((dp[(i + 1) * ancho + j] ?? 0) >= (dp[i * ancho + (j + 1)] ?? 0)) {
        ops.push({ tipo: "-", texto: a[i]! });
        i++;
      } else {
        ops.push({ tipo: "+", texto: b[j]! });
        j++;
      }
    }
    while (i < n) {
      ops.push({ tipo: "-", texto: a[i]! });
      i++;
    }
    while (j < m) {
      ops.push({ tipo: "+", texto: b[j]! });
      j++;
    }
  } else {
    let pref = 0;
    while (pref < n && pref < m && a[pref] === b[pref]) {
      ops.push({ tipo: " ", texto: a[pref]! });
      pref++;
    }
    let suf = 0;
    while (suf < n - pref && suf < m - pref && a[n - 1 - suf] === b[m - 1 - suf]) {
      suf++;
    }
    for (let i = pref; i < n - suf; i++) ops.push({ tipo: "-", texto: a[i]! });
    for (let j = pref; j < m - suf; j++) ops.push({ tipo: "+", texto: b[j]! });
    for (let i = n - suf; i < n; i++) ops.push({ tipo: " ", texto: a[i]! });
  }

  let agregadas = 0;
  let eliminadas = 0;
  for (const op of ops) {
    if (op.tipo === "+") agregadas++;
    else if (op.tipo === "-") eliminadas++;
  }

  const cabecera = [
    `--- a/${ruta}`,
    `+++ b/${ruta}`,
    `@@ -1,${n} +1,${m} @@`,
    ...ops.slice(0, 400).map((op) => `${op.tipo}${op.texto}`),
  ].join("\n");

  return {
    lineasAgregadas: agregadas,
    lineasEliminadas: eliminadas,
    diffUnificado: cabecera,
  };
}

export function aplicarYVerificarParcheRespaldoTs(
  archivosInput: readonly ArchivoParcheEntradaRustV3[],
): Omit<ResultadoParcheRustV3, "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  const hallazgosSeguridad: HallazgoAuditoriaRustV3[] = [];
  const archivosOut: ArchivoParcheVerificadoRustV3[] = [];
  let totalAgregadas = 0;
  let totalEliminadas = 0;

  for (const arch of archivosInput) {
    const motivoRuta = esRutaParcheProhibida(arch.ruta);
    if (motivoRuta) {
      hallazgosSeguridad.push({
        severidad: "critica",
        regla: "ruta-prohibida-parche",
        detalle: `${motivoRuta} (${sanearRutaBinarioPrivada(arch.ruta) ?? "ruta"})`,
      });
      continue;
    }

    const audit = auditarCodigoRespaldoTs({
      codigo: arch.contenidoNuevo,
      lenguaje: detectarLenguajePorRuta(arch.ruta),
    });
    for (const h of audit.hallazgos) {
      hallazgosSeguridad.push({
        severidad: h.severidad,
        regla: h.regla,
        detalle: `${arch.ruta}: ${h.detalle}`,
      });
    }

    const sha256Antes = createHash("sha256").update(arch.contenidoOriginal, "utf8").digest("hex");
    const sha256Despues = audit.sha256;
    const contieneSecreto = audit.hallazgos.some((h) => h.regla.startsWith("secreto-"));
    const diff = calcularDiffUnificadoAcotado(arch.ruta, arch.contenidoOriginal, arch.contenidoNuevo);
    totalAgregadas += diff.lineasAgregadas;
    totalEliminadas += diff.lineasEliminadas;

    archivosOut.push({
      ruta: arch.ruta,
      lineasAgregadas: diff.lineasAgregadas,
      lineasEliminadas: diff.lineasEliminadas,
      sha256Antes,
      sha256Despues,
      diffUnificado: contieneSecreto
        ? "[diff omitido por seguridad: secreto detectado]"
        : diff.diffUnificado,
    });
  }

  const seguro = hallazgosSeguridad.length === 0;
  const manifiestoSha256 = createHash("sha256")
    .update(
      JSON.stringify({
        seguro,
        archivos: archivosOut.map((a) => ({
          ruta: a.ruta,
          sha256Antes: a.sha256Antes,
          sha256Despues: a.sha256Despues,
        })),
        hallazgos: hallazgosSeguridad.map((h) => h.regla),
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok: seguro,
    seguro,
    hallazgosSeguridad,
    archivos: archivosOut,
    totalAgregadas,
    totalEliminadas,
    manifiestoSha256,
  };
}

function wilsonInferior95(exitos: number, total: number): number {
  if (total <= 0) return 0;
  const p = Math.max(0, Math.min(1, exitos / total));
  const z = 1.96;
  const z2 = z * z;
  const den = 1 + z2 / total;
  const centro = p + z2 / (2 * total);
  const margen = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, Math.min(1, (centro - margen) / den));
}

export function evaluarTorneoVerificadoRespaldoTs(
  participantes: readonly ParticipanteTorneoEntradaRustV3[],
  comparaciones: readonly ComparacionTorneoEntradaRustV3[],
): Omit<ResultadoTorneoVerificadoRustV3, "ok" | "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  if (participantes.length === 0) {
    const sha256 = createHash("sha256").update("torneo-vacio", "utf8").digest("hex");
    return { ganadorId: null, ranking: [], consensoPct: 0, sha256 };
  }

  const idsInseguros = new Set<string>(participantes.filter((p) => !p.seguro).map((p) => p.id));
  const esSeguroEfectivo = (p: ParticipanteTorneoEntradaRustV3): boolean =>
    p.seguro && !idsInseguros.has(p.id);
  const seguros = participantes.filter(esSeguroEfectivo);
  const elos = new Map<string, number>();
  for (const p of participantes) {
    elos.set(p.id, esSeguroEfectivo(p) ? 1500.0 : 900.0);
  }

  const compsEfectivas: { readonly ganadorId: string; readonly perdedorId: string; readonly peso: number }[] = [];
  const setSeguros = new Set(seguros.map((p) => p.id));
  for (const c of comparaciones) {
    if (c.peso !== undefined && (typeof c.peso !== "number" || !Number.isFinite(c.peso) || c.peso <= 0)) {
      continue;
    }
    if (c.ganadorId !== c.perdedorId && setSeguros.has(c.ganadorId) && setSeguros.has(c.perdedorId)) {
      const peso = typeof c.peso === "number" ? Math.min(5, c.peso) : 1;
      compsEfectivas.push({ ganadorId: c.ganadorId, perdedorId: c.perdedorId, peso });
    }
  }
  if (compsEfectivas.length === 0 && seguros.length >= 2) {
    for (let i = 0; i < seguros.length; i++) {
      for (let j = i + 1; j < seguros.length; j++) {
        const a = seguros[i]!;
        const b = seguros[j]!;
        const sA = a.calidad * 0.6 + (a.pruebasTotales > 0 ? a.pruebasPasadas / a.pruebasTotales : 0) * 0.4;
        const sB = b.calidad * 0.6 + (b.pruebasTotales > 0 ? b.pruebasPasadas / b.pruebasTotales : 0) * 0.4;
        if (Math.abs(sA - sB) > 1e-6) {
          compsEfectivas.push({
            ganadorId: sA > sB ? a.id : b.id,
            perdedorId: sA > sB ? b.id : a.id,
            peso: 1,
          });
        }
      }
    }
  }

  for (let ronda = 0; ronda < 6; ronda++) {
    const kFactor = 24 / (1 + ronda * 0.25);
    for (const c of compsEfectivas) {
      const rA = elos.get(c.ganadorId) ?? 1500;
      const rB = elos.get(c.perdedorId) ?? 1500;
      const espA = 1 / (1 + Math.pow(10, (rB - rA) / 400));
      const delta = kFactor * c.peso * (1 - espA);
      elos.set(c.ganadorId, rA + delta);
      elos.set(c.perdedorId, rB - delta);
    }
  }

  const dominados = new Set<string>();
  for (let i = 0; i < seguros.length; i++) {
    const b = seguros[i]!;
    for (let j = 0; j < seguros.length; j++) {
      if (i === j) continue;
      const a = seguros[j]!;
      const noPeor = a.calidad >= b.calidad && a.costeUsd <= b.costeUsd && a.latenciaMs <= b.latenciaMs;
      const estricto = a.calidad > b.calidad || a.costeUsd < b.costeUsd || a.latenciaMs < b.latenciaMs;
      if (noPeor && estricto) {
        dominados.add(b.id);
        break;
      }
    }
  }

  const maxLat = Math.max(1, ...seguros.map((p) => Math.max(0.01, p.latenciaMs)));
  const maxCoste = Math.max(0.000001, ...seguros.map((p) => Math.max(0, p.costeUsd)));

  const ranking: RankingTorneoRustV3[] = participantes.map((p) => {
    if (!esSeguroEfectivo(p)) {
      return {
        id: p.id,
        casa: p.casa,
        elo: 900.0,
        wilsonInferior: 0,
        puntajePareto: 0,
        enFronteraPareto: false,
        descalificado: true,
      };
    }
    const wilson = Math.round(wilsonInferior95(p.pruebasPasadas, p.pruebasTotales) * 10_000) / 10_000;
    const normLat = 1 - Math.min(1, Math.max(0, p.latenciaMs) / maxLat);
    const normCoste = 1 - Math.min(1, Math.max(0, p.costeUsd) / maxCoste);
    const enPareto = !dominados.has(p.id);
    const bono = enPareto ? 0.05 : 0;
    const puntajePareto =
      Math.round(
        Math.max(
          0,
          Math.min(
            1,
            0.45 * Math.max(0, Math.min(1, p.calidad)) +
              0.25 * wilson +
              0.15 * normLat +
              0.1 * normCoste +
              bono,
          ),
        ) * 10_000,
      ) / 10_000;
    return {
      id: p.id,
      casa: p.casa,
      elo: Math.round((elos.get(p.id) ?? 1500) * 100) / 100,
      wilsonInferior: wilson,
      puntajePareto,
      enFronteraPareto: enPareto,
      descalificado: false,
    };
  });

  const compuesto = (r: RankingTorneoRustV3): number => {
    const eloNorm = Math.max(0, Math.min(1, (r.elo - 1100) / 800));
    return 0.55 * eloNorm + 0.45 * r.puntajePareto;
  };

  ranking.sort(
    (a, b) =>
      Number(a.descalificado) - Number(b.descalificado) ||
      compuesto(b) - compuesto(a) ||
      b.elo - a.elo ||
      b.puntajePareto - a.puntajePareto ||
      b.wilsonInferior - a.wilsonInferior ||
      a.id.localeCompare(b.id),
  );

  const elegibles = ranking.filter((r) => !r.descalificado);
  const ganadorId = elegibles[0]?.id ?? null;

  let consensoPct = 0;
  if (elegibles.length === 1) {
    consensoPct = 100;
  } else if (elegibles.length >= 2 && ganadorId) {
    const liderElo = [...elegibles].sort((a, b) => b.elo - a.elo)[0]?.id;
    const liderWilson = [...elegibles].sort((a, b) => b.wilsonInferior - a.wilsonInferior)[0]?.id;
    const liderPareto = [...elegibles].sort((a, b) => b.puntajePareto - a.puntajePareto)[0]?.id;
    const votos = [liderElo, liderWilson, liderPareto].filter((id) => id === ganadorId).length;
    consensoPct = Math.round((votos / 3) * 1000) / 10;
  }

  const sha256 = createHash("sha256")
    .update(JSON.stringify({ ganadorId, ranking, consensoPct }), "utf8")
    .digest("hex");

  return { ganadorId, ranking, consensoPct, sha256 };
}

// ============================================================================
// RESPALDO DETERMINISTA R30 (`calcular_telemetria_ui`: WCAG 2.1 + APCA-W3)
// ============================================================================

export function parsearHexColorSeguro(
  raw: string,
): { readonly r: number; readonly g: number; readonly b: number; readonly canon: string } | null {
  if (typeof raw !== "string" || RE_CONTROL_CONTRASTE.test(raw) || !RE_HEX_COLOR_ESTRICTO.test(raw)) {
    return null;
  }
  const m3 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(raw);
  if (m3?.[1] && m3[2] && m3[3]) {
    const r = Number.parseInt(m3[1] + m3[1], 16);
    const g = Number.parseInt(m3[2] + m3[2], 16);
    const b = Number.parseInt(m3[3] + m3[3], 16);
    const canon = `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toUpperCase();
    return { r, g, b, canon };
  }
  const m6 = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(raw);
  if (m6?.[1] && m6[2] && m6[3]) {
    const r = Number.parseInt(m6[1], 16);
    const g = Number.parseInt(m6[2], 16);
    const b = Number.parseInt(m6[3], 16);
    return { r, g, b, canon: `#${m6[1]}${m6[2]}${m6[3]}`.toUpperCase() };
  }
  return null;
}

function luminanciaRelativaWcag(r: number, g: number, b: number): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function calcularApcaW3Detalle(
  fr: { readonly r: number; readonly g: number; readonly b: number },
  bg: { readonly r: number; readonly g: number; readonly b: number },
): {
  readonly apcaLc: number;
  readonly apcaLcConSigno: number;
  readonly polaridad: "texto-claro-sobre-oscuro" | "texto-oscuro-sobre-claro" | "neutra";
} {
  const yTxtRaw =
    Math.pow(fr.r / 255, 2.4) * 0.2126729 +
    Math.pow(fr.g / 255, 2.4) * 0.7151522 +
    Math.pow(fr.b / 255, 2.4) * 0.072175;
  const yBgRaw =
    Math.pow(bg.r / 255, 2.4) * 0.2126729 +
    Math.pow(bg.g / 255, 2.4) * 0.7151522 +
    Math.pow(bg.b / 255, 2.4) * 0.072175;

  const yTxt = yTxtRaw > 0.022 ? yTxtRaw : yTxtRaw + Math.pow(0.022 - yTxtRaw, 1.414);
  const yBg = yBgRaw > 0.022 ? yBgRaw : yBgRaw + Math.pow(0.022 - yBgRaw, 1.414);

  if (Math.abs(yBg - yTxt) < 0.0005) {
    return { apcaLc: 0, apcaLcConSigno: 0, polaridad: "neutra" };
  }

  let lc: number;
  let polaridad: "texto-claro-sobre-oscuro" | "texto-oscuro-sobre-claro";
  if (yBg > yTxt) {
    polaridad = "texto-oscuro-sobre-claro";
    const sapc = (Math.pow(yBg, 0.56) - Math.pow(yTxt, 0.57)) * 1.14;
    lc = sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  } else {
    polaridad = "texto-claro-sobre-oscuro";
    const sapc = (Math.pow(yBg, 0.65) - Math.pow(yTxt, 0.62)) * 1.14;
    lc = sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
  }
  const acotado = Math.max(-108, Math.min(108, lc));
  return {
    apcaLc: Math.round(Math.abs(acotado) * 100) / 100,
    apcaLcConSigno: Math.round(acotado * 100) / 100,
    polaridad,
  };
}

function sugerirColorLegible(
  bg: { readonly r: number; readonly g: number; readonly b: number },
  esGrande: boolean,
): string {
  const lBg = luminanciaRelativaWcag(bg.r, bg.g, bg.b);
  const candidatos =
    lBg < 0.18
      ? ["#F6F1EA", "#FFFFFF", "#F8C39D", "#E6DFD6"]
      : ["#120F0D", "#000000", "#1E1916", "#2B221D"];
  const minWcag = esGrande ? 4.5 : 7.0;
  const minApca = esGrande ? 45 : 60;
  for (const hex of candidatos) {
    const c = parsearHexColorSeguro(hex)!;
    const lF = luminanciaRelativaWcag(c.r, c.g, c.b);
    const ratio = (Math.max(lF, lBg) + 0.05) / (Math.min(lF, lBg) + 0.05);
    const { apcaLc } = calcularApcaW3Detalle(c, bg);
    if (ratio >= minWcag && apcaLc >= minApca) return hex;
  }
  return lBg < 0.18 ? "#FFFFFF" : "#000000";
}

export function auditarContrasteUiRespaldoTs(
  paresInput: readonly ParContrasteUiEntradaRustV3[],
): Omit<ResultadoContrasteUiRustV3, "ok" | "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  const paresOut: ResultadoParContrasteUiRustV3[] = [];
  let aprobados = 0;
  let aprobadosAa = 0;
  let aprobadosAaa = 0;
  let aprobadosApca = 0;

  for (const p of paresInput) {
    const esGrande = Boolean(p.esGrande);
    const fr = parsearHexColorSeguro(p.frente);
    const bg = parsearHexColorSeguro(p.fondo);
    if (!fr || !bg) {
      paresOut.push({
        id: p.id,
        frente: p.frente,
        fondo: p.fondo,
        esGrande,
        valido: false,
        luminanciaFrente: 0,
        luminanciaFondo: 0,
        ratioWcag: 1.0,
        apcaLc: 0.0,
        apcaLcConSigno: 0.0,
        polaridad: "neutra",
        aprobadoAa: false,
        aprobadoAaa: false,
        aprobadoApca: false,
        sugerenciaFrente: null,
        sugerencia: null,
        error: "Formato de color hexadecimal inválido (se exige #RGB o #RRGGBB).",
      });
      continue;
    }

    const lF = luminanciaRelativaWcag(fr.r, fr.g, fr.b);
    const lB = luminanciaRelativaWcag(bg.r, bg.g, bg.b);
    const ratioWcag =
      Math.round(((Math.max(lF, lB) + 0.05) / (Math.min(lF, lB) + 0.05)) * 100) / 100;
    const apca = calcularApcaW3Detalle(fr, bg);
    const aprobadoAa = esGrande ? ratioWcag >= 3.0 : ratioWcag >= 4.5;
    const aprobadoAaa = esGrande ? ratioWcag >= 4.5 : ratioWcag >= 7.0;
    const aprobadoApca = esGrande ? apca.apcaLc >= 45 : apca.apcaLc >= 60;
    const pasa = aprobadoAa && aprobadoApca;
    if (aprobadoAa) aprobadosAa += 1;
    if (aprobadoAaa) aprobadosAaa += 1;
    if (aprobadoApca) aprobadosApca += 1;
    if (pasa) aprobados += 1;
    const sug = pasa ? null : sugerirColorLegible(bg, esGrande);

    paresOut.push({
      id: p.id,
      frente: fr.canon,
      fondo: bg.canon,
      esGrande,
      valido: true,
      luminanciaFrente: Math.round(lF * 10_000) / 10_000,
      luminanciaFondo: Math.round(lB * 10_000) / 10_000,
      ratioWcag,
      apcaLc: apca.apcaLc,
      apcaLcConSigno: apca.apcaLcConSigno,
      polaridad: apca.polaridad,
      aprobadoAa,
      aprobadoAaa,
      aprobadoApca,
      sugerenciaFrente: sug,
      sugerencia: sug,
    });
  }

  const totalEvaluados = paresOut.length;
  const tasaAprobacionPct =
    totalEvaluados > 0 ? Math.round((aprobados / totalEvaluados) * 1000) / 10 : 100;
  const sha256 = createHash("sha256")
    .update(JSON.stringify({ pares: paresOut, tasaAprobacionPct }), "utf8")
    .digest("hex");

  return {
    pares: paresOut,
    resultados: paresOut,
    totalPares: totalEvaluados,
    totalEvaluados,
    totalAprobados: aprobados,
    aprobadosAa,
    aprobadosAaa,
    aprobadosApca,
    tasaAprobacionPct,
    sha256,
  };
}

// ============================================================================
// RESPALDOS DETERMINISTAS R31 (`planificar_dag_paralelo`, `comprimir_contexto_codigo`)
// ============================================================================

function normalizarRutaConflictoDag(raw: string): string {
  const posix = raw.replace(/\\/g, "/").trim();
  if (!posix) return "";
  const sinPrefijo = posix.replace(/^(?:\.\/)+/, "").replace(/\/+/g, "/").replace(/\/+$/, "");
  return sinPrefijo || ".";
}

function detectarColisionRutasDag(
  rutasA: readonly string[],
  rutasB: readonly string[],
): string | null {
  for (const a of rutasA) {
    for (const b of rutasB) {
      if (!a || !b) continue;
      if (a === b) return a;
      if (a === "." || b === ".") return ".";
      if (b.startsWith(`${a}/`)) return a;
      if (a.startsWith(`${b}/`)) return b;
    }
  }
  return null;
}

export function planificarDagParaleloRespaldoTs(
  entrada: SolicitudPlanificarDagRustV3,
): Omit<ResultadoPlanificarDagRustV3, "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  const errorBase = (
    error: string,
    extras?: {
      readonly conflictosEscritura?: readonly ConflictoEscrituraDagRustV3[];
      readonly nodosEnCiclo?: readonly string[];
    },
  ): Omit<ResultadoPlanificarDagRustV3, "motorActivo" | "modoConexion" | "latenciaRustUs"> => ({
    ok: false,
    oleadas: [],
    ordenTopologico: [],
    nodos: [],
    rutaCritica: [],
    duracionCriticaMs: 0,
    duracionSecuencialMs: 0,
    factorAceleracion: 1,
    conflictosEscritura: extras?.conflictosEscritura ?? [],
    conflictosResueltos: [],
    ...(extras?.nodosEnCiclo && extras.nodosEnCiclo.length > 0
      ? { nodosEnCiclo: extras.nodosEnCiclo }
      : {}),
    sha256: createHash("sha256")
      .update(
        JSON.stringify({
          error,
          conflictosEscritura: extras?.conflictosEscritura ?? [],
          nodosEnCiclo: extras?.nodosEnCiclo ?? [],
        }),
        "utf8",
      )
      .digest("hex"),
    error,
  });

  if (!entrada || !Array.isArray(entrada.tareas) || entrada.tareas.length === 0) {
    return errorBase("Debes proporcionar entre 1 y 128 tareas en `tareas`.");
  }
  if (entrada.tareas.length > MAX_TAREAS_DAG_RUST) {
    return errorBase(
      `Número de tareas (${entrada.tareas.length}) excede el máximo permitido (${MAX_TAREAS_DAG_RUST}).`,
    );
  }

  interface TareaNorm {
    readonly id: string;
    readonly dependencias: readonly string[];
    readonly archivosEscritura: readonly string[];
    readonly duracionMs: number;
  }

  const porId = new Map<string, TareaNorm>();
  const ordenEntrada: string[] = [];

  for (let i = 0; i < entrada.tareas.length; i++) {
    const t = entrada.tareas[i];
    if (!t || typeof t !== "object" || Array.isArray(t) || typeof t.id !== "string") {
      return errorBase(`Tarea en índice ${i} malformada (requiere id string).`);
    }
    if (t.id.length === 0 || t.id.length > 80 || /[\s\x00-\x1f\x7f]/.test(t.id)) {
      return errorBase(
        `Identificador de tarea inválido en índice ${i} (vacío, >80 chars, espacios o caracteres de control).`,
      );
    }
    if (porId.has(t.id)) {
      return errorBase(`Identificador de tarea duplicado: '${t.id}'.`);
    }

    const deps: string[] = [];
    const depsVistas = new Set<string>();
    if (t.dependencias !== undefined) {
      if (!Array.isArray(t.dependencias)) {
        return errorBase(`\`dependencias\` debe ser un arreglo en la tarea '${t.id}'.`);
      }
      for (const d of t.dependencias) {
        if (typeof d !== "string" || d.length === 0 || /[\s\x00-\x1f\x7f]/.test(d)) {
          return errorBase(`Dependencia inválida en tarea '${t.id}'.`);
        }
        if (d === t.id) {
          return errorBase(`Auto-dependencia prohibida en tarea '${t.id}'.`, {
            nodosEnCiclo: [t.id],
          });
        }
        if (!depsVistas.has(d)) {
          depsVistas.add(d);
          deps.push(d);
        }
      }
    }

    const archivos: string[] = [];
    const archivosVistos = new Set<string>();
    if (t.archivosEscritura !== undefined) {
      if (!Array.isArray(t.archivosEscritura)) {
        return errorBase(`\`archivosEscritura\` debe ser un arreglo en la tarea '${t.id}'.`);
      }
      for (const r of t.archivosEscritura) {
        if (typeof r !== "string" || RE_CONTROL_CONTRASTE.test(r) || r.trim().length === 0 || r.length > 260) {
          return errorBase(`Ruta en \`archivosEscritura\` inválida en tarea '${t.id}'.`);
        }
        const norm = normalizarRutaConflictoDag(r);
        if (norm && !archivosVistos.has(norm)) {
          archivosVistos.add(norm);
          archivos.push(norm);
        }
      }
    }

    const durRaw =
      typeof t.duracionEstimadaMs === "number" && Number.isFinite(t.duracionEstimadaMs)
        ? t.duracionEstimadaMs
        : 100;
    const duracionMs = Math.max(1, Math.min(3_600_000, Math.round(durRaw * 100) / 100));

    porId.set(t.id, {
      id: t.id,
      dependencias: deps,
      archivosEscritura: archivos,
      duracionMs,
    });
    ordenEntrada.push(t.id);
  }

  // Verificar existencia de dependencias y construir adyacencia
  const sucesores = new Map<string, string[]>();
  const gradoEntrada = new Map<string, number>();
  for (const id of ordenEntrada) {
    sucesores.set(id, []);
    gradoEntrada.set(id, 0);
  }
  for (const id of ordenEntrada) {
    const t = porId.get(id)!;
    for (const dep of t.dependencias) {
      if (!porId.has(dep)) {
        return errorBase(`Dependencia inexistente '${dep}' referenciada por tarea '${id}'.`);
      }
      sucesores.get(dep)!.push(id);
      gradoEntrada.set(id, (gradoEntrada.get(id) ?? 0) + 1);
    }
  }

  // Ordenación topológica Kahn por oleadas iniciales
  let frenteActual = ordenEntrada.filter((id) => (gradoEntrada.get(id) ?? 0) === 0).sort();
  const oleadasBase: string[][] = [];
  const procesados = new Set<string>();

  while (frenteActual.length > 0) {
    oleadasBase.push(frenteActual);
    const siguiente: string[] = [];
    for (const u of frenteActual) {
      procesados.add(u);
      for (const v of sucesores.get(u) ?? []) {
        const g = (gradoEntrada.get(v) ?? 0) - 1;
        gradoEntrada.set(v, g);
        if (g === 0) siguiente.push(v);
      }
    }
    frenteActual = siguiente.sort();
  }

  if (procesados.size < ordenEntrada.length) {
    const nodosEnCiclo = ordenEntrada.filter((id) => !procesados.has(id)).sort();
    return errorBase(
      `Ciclo detectado en el grafo DAG (${nodosEnCiclo.length} nodo(s) irreducibles: ${nodosEnCiclo.join(", ")}).`,
      { nodosEnCiclo },
    );
  }

  // Detección de colisiones de escritura (exactas o prefijo de directorio) dentro de cada oleada
  const conflictosIniciales: ConflictoEscrituraDagRustV3[] = [];
  for (let w = 0; w < oleadasBase.length; w++) {
    const oleada = oleadasBase[w]!;
    for (let i = 0; i < oleada.length; i++) {
      for (let j = i + 1; j < oleada.length; j++) {
        const idA = oleada[i]!;
        const idB = oleada[j]!;
        const rutaConflicto = detectarColisionRutasDag(
          porId.get(idA)!.archivosEscritura,
          porId.get(idB)!.archivosEscritura,
        );
        if (rutaConflicto) {
          conflictosIniciales.push({ oleada: w, tareaA: idA, tareaB: idB, rutaConflicto });
        }
      }
    }
  }

  const permitirAutoSerializar = entrada.permitirAutoSerializarConflictos === true;
  if (conflictosIniciales.length > 0 && !permitirAutoSerializar) {
    return errorBase(
      `Colisión de escritura detectada en oleada paralela (${conflictosIniciales.length} conflicto(s)); activa permitirAutoSerializarConflictos o separa los archivos.`,
      { conflictosEscritura: conflictosIniciales },
    );
  }

  // Construcción final de oleadas (con auto-serialización opcional manteniendo invariante dep -> u)
  const depsEfectivas = new Map<string, Set<string>>();
  for (const id of ordenEntrada) {
    depsEfectivas.set(id, new Set(porId.get(id)!.dependencias));
  }

  const conflictosResueltos: ConflictoEscrituraDagRustV3[] = [];
  const oleadaDe = new Map<string, number>();
  for (let w = 0; w < oleadasBase.length; w++) {
    for (const id of oleadasBase[w]!) oleadaDe.set(id, w);
  }

  if (conflictosIniciales.length > 0 && permitirAutoSerializar) {
    const pendientes = new Set<string>(ordenEntrada);
    const terminados = new Set<string>();
    const nuevasOleadas: string[][] = [];
    let numOleada = 0;

    while (pendientes.size > 0 && numOleada <= MAX_TAREAS_DAG_RUST + 2) {
      const listos = [...pendientes]
        .filter((id) => {
          for (const dep of porId.get(id)!.dependencias) {
            if (!terminados.has(dep)) return false;
          }
          return true;
        })
        .sort();
      const aceptados: string[] = [];
      for (const cand of listos) {
        let colisionCon: { readonly idA: string; readonly ruta: string } | null = null;
        for (const ya of aceptados) {
          const ruta = detectarColisionRutasDag(
            porId.get(ya)!.archivosEscritura,
            porId.get(cand)!.archivosEscritura,
          );
          if (ruta) {
            colisionCon = { idA: ya, ruta };
            break;
          }
        }
        if (colisionCon) {
          conflictosResueltos.push({
            oleada: numOleada,
            tareaA: colisionCon.idA,
            tareaB: cand,
            rutaConflicto: colisionCon.ruta,
          });
          depsEfectivas.get(cand)!.add(colisionCon.idA);
        } else {
          aceptados.push(cand);
        }
      }
      if (aceptados.length === 0) break;
      nuevasOleadas.push(aceptados);
      for (const id of aceptados) {
        pendientes.delete(id);
        terminados.add(id);
        oleadaDe.set(id, numOleada);
      }
      numOleada += 1;
    }

    oleadasBase.length = 0;
    for (const ol of nuevasOleadas) oleadasBase.push(ol);
  }

  const oleadas: readonly (readonly string[])[] = oleadasBase.map((o) => [...o]);
  const ordenTopologico = oleadas.flat();

  // CPM (Critical Path Method) sobre el grafo efectivo
  const sucesoresEfectivos = new Map<string, string[]>();
  for (const id of ordenTopologico) sucesoresEfectivos.set(id, []);
  for (const id of ordenTopologico) {
    for (const dep of depsEfectivas.get(id) ?? []) {
      sucesoresEfectivos.get(dep)!.push(id);
    }
  }

  const inicioTemprano = new Map<string, number>();
  const finTemprano = new Map<string, number>();
  for (const id of ordenTopologico) {
    let es = 0;
    for (const dep of depsEfectivas.get(id) ?? []) {
      const fDep = finTemprano.get(dep) ?? 0;
      if (fDep > es) es = fDep;
    }
    const dur = porId.get(id)!.duracionMs;
    inicioTemprano.set(id, Math.round(es * 100) / 100);
    finTemprano.set(id, Math.round((es + dur) * 100) / 100);
  }

  let duracionCriticaMs = 0;
  let duracionSecuencialMs = 0;
  for (const id of ordenTopologico) {
    const ef = finTemprano.get(id) ?? 0;
    if (ef > duracionCriticaMs) duracionCriticaMs = ef;
    duracionSecuencialMs += porId.get(id)!.duracionMs;
  }
  duracionCriticaMs = Math.round(duracionCriticaMs * 100) / 100;
  duracionSecuencialMs = Math.round(duracionSecuencialMs * 100) / 100;

  const inicioTardio = new Map<string, number>();
  const finTardio = new Map<string, number>();
  for (let i = ordenTopologico.length - 1; i >= 0; i--) {
    const id = ordenTopologico[i]!;
    const succs = sucesoresEfectivos.get(id) ?? [];
    let lf = duracionCriticaMs;
    if (succs.length > 0) {
      lf = Math.min(...succs.map((v) => inicioTardio.get(v) ?? duracionCriticaMs));
    }
    const dur = porId.get(id)!.duracionMs;
    finTardio.set(id, Math.round(lf * 100) / 100);
    inicioTardio.set(id, Math.round((lf - dur) * 100) / 100);
  }

  const nodos: NodoDagPlanificadoRustV3[] = ordenTopologico.map((id) => {
    const es = inicioTemprano.get(id) ?? 0;
    const ef = finTemprano.get(id) ?? 0;
    const ls = inicioTardio.get(id) ?? es;
    const holguraMs = Math.max(0, Math.round((ls - es) * 100) / 100);
    return {
      id,
      oleada: oleadaDe.get(id) ?? 0,
      inicioTempranoMs: es,
      finTempranoMs: ef,
      holguraMs,
      enRutaCritica: holguraMs <= 0.001,
    };
  });

  // Reconstruir cadena crítica determinista (de inicio=0 hasta fin=duracionCriticaMs)
  const criticosSet = new Set(nodos.filter((n) => n.enRutaCritica).map((n) => n.id));
  const rutaCritica: string[] = [];
  const raicesCriticas = ordenTopologico.filter(
    (id) => criticosSet.has(id) && (inicioTemprano.get(id) ?? 0) <= 0.001,
  );
  let actual = raicesCriticas[0];
  while (actual) {
    rutaCritica.push(actual);
    const efActual = finTemprano.get(actual) ?? 0;
    if (Math.abs(efActual - duracionCriticaMs) <= 0.001) break;
    const sigs = (sucesoresEfectivos.get(actual) ?? [])
      .filter(
        (v) =>
          criticosSet.has(v) && Math.abs((inicioTemprano.get(v) ?? -1) - efActual) <= 0.001,
      )
      .sort();
    actual = sigs[0];
  }

  const factorAceleracion =
    Math.round((duracionSecuencialMs / Math.max(0.001, duracionCriticaMs)) * 10_000) / 10_000;

  const sha256 = createHash("sha256")
    .update(
      JSON.stringify({
        oleadas,
        ordenTopologico,
        rutaCritica,
        duracionCriticaMs,
        conflictosResueltos,
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok: true,
    oleadas,
    ordenTopologico,
    nodos,
    rutaCritica,
    duracionCriticaMs,
    duracionSecuencialMs,
    factorAceleracion,
    conflictosEscritura: [],
    conflictosResueltos,
    sha256,
  };
}

function estimarTokensCompresor(texto: string): number {
  if (!texto) return 0;
  return Math.max(1, Math.ceil(texto.length / 4));
}

function esLineaFirmaImportante(linea: string, lenguaje: string): boolean {
  const tr = linea.trim();
  if (!tr) return false;
  if (lenguaje === "typescript" || lenguaje === "javascript") {
    return /^(?:export\s+|import\s+|interface\s+|type\s+|class\s+|enum\s+|(?:async\s+)?function\s+|const\s+[A-Z0-9_]+\s*=)/.test(
      tr,
    );
  }
  if (lenguaje === "python") {
    return /^(?:from\s+|import\s+|class\s+|(?:async\s+)?def\s+|@\w+)/.test(tr);
  }
  if (lenguaje === "rust") {
    return /^(?:use\s+|mod\s+|pub(?:\([^)]*\))?\s+|(?:async\s+)?fn\s+|struct\s+|enum\s+|trait\s+|impl\b|type\s+|const\s+|#\[)/.test(
      tr,
    );
  }
  return /^(?:CREATE|SELECT|WITH|ALTER|INSERT|UPDATE)\b/i.test(tr);
}

function construirEsqueletoAstArchivo(
  ruta: string,
  contenido: string,
  tokensConsulta: readonly string[],
): { readonly texto: string; readonly simbolosPreservados: readonly string[] } {
  const lenguaje = detectarLenguajePorRuta(ruta);
  const { simbolos } = extraerSimbolosYImports(ruta, contenido, lenguaje);
  const lineas = contenido.split(/\r?\n/);
  const salida: string[] = [];
  const consultaSet = new Set(tokensConsulta);
  let omitidas = 0;

  const vaciarOmitidas = (): void => {
    if (omitidas > 0) {
      salida.push(`/* ... ${omitidas} lineas omitidas */`);
      omitidas = 0;
    }
  };

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i]!;
    const esFirma = esLineaFirmaImportante(linea, lenguaje);
    const tokensLinea = tokenizarBusq(linea);
    const coincideConsulta =
      consultaSet.size > 0 && tokensLinea.some((tok) => consultaSet.has(tok));

    if (esFirma || (coincideConsulta && linea.trim().length > 0 && linea.trim().length <= 160)) {
      vaciarOmitidas();
      salida.push(linea);
    } else {
      omitidas += 1;
    }
  }
  vaciarOmitidas();

  if (salida.length === 0 && lineas.length > 0) {
    const cabecera = lineas.slice(0, Math.min(8, lineas.length));
    salida.push(...cabecera);
    if (lineas.length > cabecera.length) {
      salida.push(`/* ... ${lineas.length - cabecera.length} lineas omitidas */`);
    }
  }

  return {
    texto: salida.join("\n"),
    simbolosPreservados: simbolos,
  };
}

export function validarRutaRelativaPosixCompresor(ruta: string): string | null {
  if (typeof ruta !== "string" || RE_CONTROL_CONTRASTE.test(ruta)) {
    return "Ruta con caracteres de control prohibidos.";
  }
  if (ruta.trim().length === 0 || ruta !== ruta.trim() || ruta.length > 260) {
    return "Ruta vacía, con espacios en bordes o >260 chars.";
  }
  if (ruta.includes("\\")) {
    return "Separador '\\' prohibido en ruta relativa POSIX.";
  }
  if (ruta.startsWith("/") || ruta.startsWith("~") || /^[A-Za-z]:/.test(ruta)) {
    return "Ruta absoluta, '~' o unidad Windows prohibida.";
  }
  if (ruta.includes("/home/") || ruta.includes("/Users/")) {
    return "Ruta privada '/home/' o '/Users/' prohibida.";
  }
  const errParche = esRutaParcheProhibida(ruta);
  if (errParche) {
    return errParche;
  }
  return null;
}

export function comprimirContextoCodigoRespaldoTs(
  entrada: SolicitudComprimirContextoRustV3,
): Omit<ResultadoComprimirContextoRustV3, "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  const errorBase = (
    error: string,
  ): Omit<ResultadoComprimirContextoRustV3, "motorActivo" | "modoConexion" | "latenciaRustUs"> => ({
    ok: false,
    contextoComprimido: "",
    tokensAntes: 0,
    tokensDespues: 0,
    ahorroTokensPct: 0,
    archivosIncluidos: [],
    simbolosTotalesPreservados: 0,
    sha256: createHash("sha256").update(`error-compresor:${error}`, "utf8").digest("hex"),
    error,
  });

  if (!entrada || !Array.isArray(entrada.archivos) || entrada.archivos.length === 0) {
    return errorBase("Debes enviar entre 1 y 64 archivos en `archivos`.");
  }
  if (entrada.archivos.length > MAX_ARCHIVOS_COMPRESOR_RUST) {
    return errorBase(
      `Número de archivos (${entrada.archivos.length}) excede el máximo permitido (${MAX_ARCHIVOS_COMPRESOR_RUST}).`,
    );
  }
  if (
    typeof entrada.presupuestoTokens !== "number" ||
    !Number.isFinite(entrada.presupuestoTokens) ||
    entrada.presupuestoTokens < MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST ||
    entrada.presupuestoTokens > MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST
  ) {
    return errorBase(
      `\`presupuestoTokens\` debe estar entre ${MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST} y ${MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST}.`,
    );
  }
  const presupuesto = Math.floor(entrada.presupuestoTokens);
  const consulta = typeof entrada.consulta === "string" ? entrada.consulta : "";

  for (let i = 0; i < entrada.archivos.length; i++) {
    const a = entrada.archivos[i];
    if (!a || typeof a.ruta !== "string" || typeof a.contenido !== "string") {
      return errorBase(`Archivo en índice ${i} malformado (requiere ruta y contenido).`);
    }
    const errRuta = validarRutaRelativaPosixCompresor(a.ruta);
    if (errRuta) {
      return errorBase(`Ruta inválida en archivo índice ${i}: ${errRuta}`);
    }
    if (Buffer.byteLength(a.contenido, "utf8") > MAX_BYTES_ARCHIVO_GRAFO_RUST) {
      return errorBase(`Archivo '${a.ruta}' supera el límite de 128 KiB.`);
    }
  }

  const tokensConsulta = tokenizarBusq(consulta);
  const docsBusq: DocumentoBusquedaRustV3[] = entrada.archivos.map((a) => ({
    id: a.ruta,
    texto: `${a.ruta}\n${a.contenido}`,
    peso: 1,
  }));
  const ranking = buscarHibridoRespaldoTs({
    consulta: consulta || entrada.archivos[0]!.ruta,
    documentos: docsBusq,
    topK: entrada.archivos.length,
  });
  const relevanciaPorRuta = new Map<string, number>();
  for (const item of ranking) {
    relevanciaPorRuta.set(item.id, Math.round((item.puntajeRrf * 20 + item.bm25 * 0.1 + item.coseno) * 1000) / 1000);
  }

  interface CandidatoArchivo {
    readonly ruta: string;
    readonly contenido: string;
    readonly relevancia: number;
    readonly tokensAntes: number;
    readonly esqueleto: string;
    readonly tokensEsqueleto: number;
    readonly simbolosPreservados: readonly string[];
  }

  const candidatos: CandidatoArchivo[] = entrada.archivos
    .map((a) => {
      const esq = construirEsqueletoAstArchivo(a.ruta, a.contenido, tokensConsulta);
      return {
        ruta: a.ruta,
        contenido: a.contenido,
        relevancia: relevanciaPorRuta.get(a.ruta) ?? 0.01,
        tokensAntes: estimarTokensCompresor(a.contenido),
        esqueleto: esq.texto,
        tokensEsqueleto: estimarTokensCompresor(esq.texto),
        simbolosPreservados: esq.simbolosPreservados,
      };
    })
    .sort((a, b) => b.relevancia - a.relevancia || a.ruta.localeCompare(b.ruta));

  const tokensAntes = candidatos.reduce((acc, c) => acc + c.tokensAntes, 0);

  const formatearBloque = (ruta: string, modo: "completo" | "esqueleto", cuerpo: string): string =>
    `// === ${ruta} (${modo}) ===\n${cuerpo}`;

  // Fase 1: incluir esqueletos de mayor relevancia dentro del presupuesto estricto
  interface Seleccionado {
    readonly cand: CandidatoArchivo;
    modo: "completo" | "esqueleto";
    cuerpo: string;
  }

  const seleccionados: Seleccionado[] = [];
  const renderizarTodos = (items: readonly Seleccionado[]): string =>
    items.map((it) => formatearBloque(it.cand.ruta, it.modo, it.cuerpo)).join("\n\n");

  for (const cand of candidatos) {
    const prueba: Seleccionado = { cand, modo: "esqueleto", cuerpo: cand.esqueleto };
    const textoPrueba = renderizarTodos([...seleccionados, prueba]);
    if (estimarTokensCompresor(textoPrueba) <= presupuesto) {
      seleccionados.push(prueba);
    }
  }

  // Si ni siquiera el primer esqueleto completo cupo, recortar por líneas respetando presupuestoTokens
  if (seleccionados.length === 0 && candidatos.length > 0) {
    const top = candidatos[0]!;
    const cabecera = `// === ${top.ruta} (esqueleto) ===\n`;
    const maxChars = Math.max(32, presupuesto * 4 - cabecera.length - 40);
    const lineas = top.esqueleto.split("\n");
    const aceptadas: string[] = [];
    let usado = 0;
    for (const ln of lineas) {
      if (usado + ln.length + 1 > maxChars) break;
      aceptadas.push(ln);
      usado += ln.length + 1;
    }
    const omitidas = Math.max(0, top.contenido.split(/\r?\n/).length - aceptadas.length);
    const cuerpoRecortado =
      omitidas > 0
        ? [...aceptadas, `/* ... ${omitidas} lineas omitidas */`].join("\n")
        : aceptadas.join("\n");
    seleccionados.push({ cand: top, modo: "esqueleto", cuerpo: cuerpoRecortado });
  }

  // Fase 2: expandir de "esqueleto" -> "completo" a los archivos más relevantes mientras quepan
  for (const sel of seleccionados) {
    const previoModo = sel.modo;
    const previoCuerpo = sel.cuerpo;
    sel.modo = "completo";
    sel.cuerpo = sel.cand.contenido;
    const total = estimarTokensCompresor(renderizarTodos(seleccionados));
    if (total > presupuesto) {
      sel.modo = previoModo;
      sel.cuerpo = previoCuerpo;
    }
  }

  let contextoComprimido = renderizarTodos(seleccionados);
  let tokensDespues = estimarTokensCompresor(contextoComprimido);
  if (tokensDespues > presupuesto) {
    const limiteChars = Math.max(0, presupuesto * 4 - 32);
    contextoComprimido = `${contextoComprimido.slice(0, limiteChars)}\n/* ... 1 lineas omitidas */`;
    tokensDespues = Math.min(presupuesto, estimarTokensCompresor(contextoComprimido));
  }

  const ahorroTokensPct =
    tokensAntes > 0
      ? Math.round(Math.max(0, (1 - tokensDespues / tokensAntes) * 100) * 100) / 100
      : 0;

  const archivosIncluidos: ArchivoComprimidoContextoRustV3[] = seleccionados.map((sel) => ({
    ruta: sel.cand.ruta,
    relevancia: sel.cand.relevancia,
    modo: sel.modo,
    tokensAntes: sel.cand.tokensAntes,
    tokensDespues: estimarTokensCompresor(sel.cuerpo),
    simbolosPreservados: sel.cand.simbolosPreservados,
  }));

  const simbolosTotalesPreservados = archivosIncluidos.reduce(
    (acc, a) => acc + a.simbolosPreservados.length,
    0,
  );

  const sha256 = createHash("sha256")
    .update(
      JSON.stringify({
        contextoComprimido,
        tokensAntes,
        tokensDespues,
        archivosIncluidos: archivosIncluidos.map((a) => ({ ruta: a.ruta, modo: a.modo })),
      }),
      "utf8",
    )
    .digest("hex");

  return {
    ok: true,
    contextoComprimido,
    tokensAntes,
    tokensDespues,
    ahorroTokensPct,
    archivosIncluidos,
    simbolosTotalesPreservados,
    sha256,
  };
}

// ============================================================================
// Ronda 32 (v3.32.0) — Capacidad #12: «Esfuerzo Total» + Pareto 3D Nube
// (100 % paridad matematica, fail-closed y SHA-256 con `src/esfuerzo.rs`)
// ============================================================================

export type NivelEsfuerzoTotal = "rapido" | "equilibrado" | "profundo" | "sin_limite";

export interface PerfilModeloNubeRust {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly endpointBase: string;
  readonly costoEntradaPor1M: number;
  readonly costoSalidaPor1M: number;
  readonly costoPensamientoPor1M: number;
  readonly contextoMax: number;
  readonly salidaMax: number;
  readonly calidadBase: number;
  readonly latenciaBaseMs: number;
  readonly soportaRazonamiento: boolean;
  readonly soportaHerramientas: boolean;
  readonly soportaCodigo: boolean;
  readonly esLocal?: boolean;
}

export interface EntradaEsfuerzoParetoRust {
  readonly nivelEsfuerzo: NivelEsfuerzoTotal;
  readonly tokensEntrada: number;
  readonly complejidad?: number;
  readonly presupuestoMaxUsd?: number;
  readonly requiereHerramientas?: boolean;
  readonly requiereRazonamiento?: boolean;
  readonly requiereCodigo?: boolean;
  readonly soloNube?: boolean;
  readonly modelos: readonly PerfilModeloNubeRust[];
}

export interface ParametrosRazonamientoRust {
  readonly reasoningEffort: "low" | "medium" | "high" | "xhigh";
  readonly thinkingBudgetTokens: number;
  readonly maxOutputTokens: number;
  readonly temperature: number;
  readonly topP: number;
  readonly paralelismoOleadas: number;
  readonly rondasVerificacion: number;
}

export interface EvaluacionModeloParetoRust {
  readonly id: string;
  readonly nombre: string;
  readonly proveedor: string;
  readonly calidadEsperada: number;
  readonly costoEstimadoUsd: number;
  readonly latenciaEstimadaMs: number;
  readonly tokensSalidaEstimados: number;
  readonly tokensPensamientoEstimados: number;
  readonly puntuacionCompuesta: number;
  readonly enFronteraPareto: boolean;
  readonly cumplePresupuesto: boolean;
  readonly razonSeleccion: string;
}

export interface ModeloDescartadoParetoRust {
  readonly id: string;
  readonly motivo: string;
}

export interface ResultadoEsfuerzoParetoRust {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly sinGpuLocal: true;
  readonly nivelEsfuerzo: NivelEsfuerzoTotal;
  readonly parametrosRazonamiento: ParametrosRazonamientoRust;
  readonly ganador: EvaluacionModeloParetoRust | null;
  readonly fallbacks: readonly EvaluacionModeloParetoRust[];
  readonly fronteraPareto: readonly EvaluacionModeloParetoRust[];
  readonly evaluaciones: readonly EvaluacionModeloParetoRust[];
  readonly descartados: readonly ModeloDescartadoParetoRust[];
  readonly sha256: string;
  readonly duracionUs: number;
}

const MAX_COSTO_POR_1M_ESFUERZO = 10_000;
const MAX_CONTEXTO_ESFUERZO = 20_000_000;
const MAX_SALIDA_ESFUERZO = 1_000_000;
const MAX_LATENCIA_BASE_ESFUERZO_MS = 600_000;
const PARETO_EPS_ESFUERZO = 1e-12;

const PROVEEDORES_LOCALES_PROHIBIDOS_ESFUERZO = new Set<string>([
  "ollama",
  "vllm",
  "llama",
  "llamacpp",
  "llama.cpp",
  "llama-cpp",
  "llama_cpp",
  "lmstudio",
  "lm-studio",
  "lm_studio",
  "local",
  "localai",
  "local-ai",
  "local_ai",
  "local-openai",
  "local_openai",
  "localhost",
  "mlx",
  "gguf",
  "exo",
  "jan",
  "kobold",
  "koboldcpp",
  "textgen",
  "text-generation-webui",
]);

const ETIQUETAS_DNS_LOCALES_PROHIBIDAS_ESFUERZO = new Set<string>([
  "ollama",
  "llamacpp",
  "llama-cpp",
  "lmstudio",
  "lm-studio",
  "vllm",
  "localai",
  "local-ai",
  "localhost",
]);

const RE_BIDI_O_ZWSP_ESFUERZO = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

function tieneBidiOZwspEsfuerzo(s: string): boolean {
  return RE_BIDI_O_ZWSP_ESFUERZO.test(s);
}

function tieneControlOEspacioEsfuerzo(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return tieneBidiOZwspEsfuerzo(s);
}

function tieneControlEsfuerzo(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return tieneBidiOZwspEsfuerzo(s);
}

function esNivelEsfuerzoValido(v: unknown): v is NivelEsfuerzoTotal {
  return v === "rapido" || v === "equilibrado" || v === "profundo" || v === "sin_limite";
}

function complejidadDefectoEsfuerzo(nivel: NivelEsfuerzoTotal): number {
  switch (nivel) {
    case "rapido":
      return 0.25;
    case "equilibrado":
      return 0.5;
    case "profundo":
      return 0.8;
    case "sin_limite":
      return 1.0;
  }
}

function pesosParetoEsfuerzo(nivel: NivelEsfuerzoTotal): readonly [number, number, number] {
  switch (nivel) {
    case "rapido":
      return [0.25, 0.35, 0.4];
    case "equilibrado":
      return [0.45, 0.3, 0.25];
    case "profundo":
      return [0.7, 0.15, 0.15];
    case "sin_limite":
      return [0.9, 0.05, 0.05];
  }
}

function traducirParametrosRazonamientoTs(
  nivel: NivelEsfuerzoTotal,
  complejidad: number,
  requiereRazonamiento: boolean,
): ParametrosRazonamientoRust {
  switch (nivel) {
    case "rapido":
      return {
        reasoningEffort: "low",
        thinkingBudgetTokens: requiereRazonamiento ? 1024 : 0,
        maxOutputTokens: 1024 + Math.round(complejidad * 512),
        temperature: 0.2,
        topP: 0.9,
        paralelismoOleadas: 1,
        rondasVerificacion: 1,
      };
    case "equilibrado":
      return {
        reasoningEffort: "medium",
        thinkingBudgetTokens: 2048 + Math.round(complejidad * 2048),
        maxOutputTokens: 3072 + Math.round(complejidad * 1024),
        temperature: 0.3,
        topP: 0.92,
        paralelismoOleadas: 2,
        rondasVerificacion: 2,
      };
    case "profundo":
      return {
        reasoningEffort: "high",
        thinkingBudgetTokens: 8192 + Math.round(complejidad * 8192),
        maxOutputTokens: 6144 + Math.round(complejidad * 2048),
        temperature: 0.25,
        topP: 0.95,
        paralelismoOleadas: 3,
        rondasVerificacion: 3,
      };
    case "sin_limite":
      return {
        reasoningEffort: "xhigh",
        thinkingBudgetTokens: 24_576 + Math.round(complejidad * 8192),
        maxOutputTokens: 12_288 + Math.round(complejidad * 4096),
        temperature: 0.2,
        topP: 0.95,
        paralelismoOleadas: 4,
        rondasVerificacion: 4,
      };
  }
}

function esProveedorLocalProhibidoEsfuerzo(proveedor: string): boolean {
  const low = proveedor.toLowerCase();
  if (PROVEEDORES_LOCALES_PROHIBIDOS_ESFUERZO.has(low)) return true;
  const tokens = low.split(/[^a-z0-9]+/);
  for (const tk of tokens) {
    if (tk.length > 0 && PROVEEDORES_LOCALES_PROHIBIDOS_ESFUERZO.has(tk)) return true;
  }
  return false;
}

function esIpv6PrivadaOLocalEsfuerzo(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === "::1" ||
    h === "::" ||
    h === "0:0:0:0:0:0:0:1" ||
    h.startsWith("::ffff:") ||
    h.startsWith("fc") ||
    h.startsWith("fd") ||
    h.startsWith("fe8") ||
    h.startsWith("fe9") ||
    h.startsWith("fea") ||
    h.startsWith("feb")
  );
}

function esIpIpv4ONumericaEsfuerzo(host: string): boolean {
  if (/^[0-9]+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  const partes = host.split(".");
  if (
    partes.length >= 2 &&
    partes.length <= 4 &&
    partes.every((p) => p.length > 0 && (/^[0-9]+$/.test(p) || /^0x[0-9a-f]+$/i.test(p)))
  ) {
    return true;
  }
  return false;
}

export function validarEndpointHttpsNubeEsfuerzo(url: string): string | null {
  if (typeof url !== "string" || url.length === 0 || url.length > 512 || tieneControlOEspacioEsfuerzo(url)) {
    return "URL vacia, demasiado larga o con espacios/caracteres de control/bidi";
  }
  if (url.includes("?") || url.includes("#")) {
    return "query (?...) o fragmento (#...) prohibidos en endpointBase nube";
  }
  if (!url.startsWith("https://")) {
    return "endpointBase debe usar esquema estricto https://";
  }
  const resto = url.slice("https://".length);
  const idxSlash = resto.indexOf("/");
  const autoridad = idxSlash >= 0 ? resto.slice(0, idxSlash) : resto;
  if (autoridad.length === 0) {
    return "endpointBase sin host valido";
  }
  if (autoridad.includes("@")) {
    return "credenciales embebidas en endpointBase prohibidas";
  }

  let hostRaw = "";
  if (autoridad.startsWith("[")) {
    const close = autoridad.indexOf("]");
    if (close < 0) return "IPv6 malformado en endpointBase";
    hostRaw = autoridad.slice(1, close);
  } else {
    const colon = autoridad.indexOf(":");
    if (colon >= 0) {
      const puertoStr = autoridad.slice(colon + 1);
      if (puertoStr !== "443") {
        return "solo se permite puerto 443 en endpointBase nube";
      }
      hostRaw = autoridad.slice(0, colon);
    } else {
      hostRaw = autoridad;
    }
  }

  if (hostRaw.length === 0) {
    return "host vacio en endpointBase";
  }
  if (hostRaw.endsWith(".")) {
    return "trailing dot en host prohibido en endpointBase nube";
  }

  const host = hostRaw.toLowerCase();

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".nip.io") ||
    host.endsWith(".localtest.me") ||
    host.endsWith(".sslip.io") ||
    host.endsWith(".lvh.me")
  ) {
    return `host local/privado '${host}' bloqueado por sinGpuLocal`;
  }

  if (host.includes(":")) {
    if (esIpv6PrivadaOLocalEsfuerzo(host)) {
      return `direccion IPv6 no publica '${host}' bloqueada`;
    }
    return "direcciones IPv6 literales no autorizadas en endpointBase nube";
  }

  if (esIpIpv4ONumericaEsfuerzo(host)) {
    return `host IP literal/numerico '${host}' bloqueado en endpointBase nube`;
  }

  if (
    !host.includes(".") ||
    host.startsWith(".") ||
    host.includes("..") ||
    !/^[a-z0-9.-]+$/.test(host)
  ) {
    return `host DNS invalido '${host}' en endpointBase`;
  }

  for (const etiqueta of host.split(".")) {
    if (
      etiqueta.length === 0 ||
      etiqueta.startsWith("-") ||
      etiqueta.endsWith("-") ||
      ETIQUETAS_DNS_LOCALES_PROHIBIDAS_ESFUERZO.has(etiqueta)
    ) {
      return `etiqueta DNS local o invalida '${etiqueta}' bloqueada por sinGpuLocal`;
    }
  }

  return null;
}

export function validarDestinoCasaNubeSinGpuLocal(valor: unknown, campo: string): string | null {
  if (valor === undefined) return null;
  if (typeof valor !== "string") {
    return `\`${campo}\` debe ser una cadena de texto válida.`;
  }
  if (tieneControlEsfuerzo(valor)) {
    return `\`${campo}\` contiene caracteres de control o bidi prohibidos.`;
  }
  const limpio = valor.trim();
  if (limpio.length === 0) return null;
  if (limpio.length > 160) {
    return `\`${campo}\` excede la longitud máxima permitida.`;
  }
  if (limpio.includes("://")) {
    const errUrl = validarEndpointHttpsNubeEsfuerzo(limpio);
    if (errUrl) return `${campo} bloqueado por politica sinGpuLocal: ${errUrl}`;
    return null;
  }
  if (esProveedorLocalProhibidoEsfuerzo(limpio)) {
    return `Destino local '${limpio}' en \`${campo}\` bloqueado por politica sinGpuLocal.`;
  }
  const low = limpio.toLowerCase();
  const hostCand =
    low.startsWith("[") && low.includes("]")
      ? low.slice(1, low.indexOf("]"))
      : (low.split(":")[0] ?? low).replace(/\.+$/, "");
  if (
    esProveedorLocalProhibidoEsfuerzo(hostCand) ||
    esIpIpv4ONumericaEsfuerzo(hostCand) ||
    esIpv6PrivadaOLocalEsfuerzo(hostCand) ||
    hostCand.endsWith(".local") ||
    hostCand.endsWith(".localhost") ||
    hostCand.endsWith(".internal") ||
    hostCand.endsWith(".lan") ||
    hostCand.endsWith(".home") ||
    hostCand.endsWith(".home.arpa") ||
    hostCand.endsWith(".nip.io") ||
    hostCand.endsWith(".localtest.me") ||
    hostCand.endsWith(".sslip.io") ||
    hostCand.endsWith(".lvh.me") ||
    hostCand.split(".").some((et) => ETIQUETAS_DNS_LOCALES_PROHIBIDAS_ESFUERZO.has(et)) ||
    (low.includes(":") && !low.startsWith("https://"))
  ) {
    return `Destino local/privado '${limpio}' en \`${campo}\` bloqueado por politica sinGpuLocal.`;
  }
  return null;
}

export interface EntradaEsfuerzoNormalizadaTs {
  readonly nivel: NivelEsfuerzoTotal;
  readonly tokensEntrada: number;
  readonly complejidad: number;
  readonly presupuestoMaxUsd: number | undefined;
  readonly requiereHerramientas: boolean;
  readonly requiereRazonamiento: boolean;
  readonly requiereCodigo: boolean;
  readonly modelos: readonly PerfilModeloNubeRust[];
}

export function validarEntradaEsfuerzoParetoNube(
  entrada: EntradaEsfuerzoParetoRust,
): { readonly ok: true; readonly datos: EntradaEsfuerzoNormalizadaTs } | { readonly ok: false; readonly error: string } {
  if (!entrada || typeof entrada !== "object") {
    return { ok: false, error: "entrada de esfuerzo Pareto requerida" };
  }
  if (entrada.soloNube !== undefined && typeof entrada.soloNube !== "boolean") {
    return { ok: false, error: "soloNube debe ser booleano" };
  }
  if (entrada.soloNube === false) {
    return { ok: false, error: "politica sinGpuLocal: true bloquea solicitudes con soloNube=false" };
  }

  if (typeof entrada.nivelEsfuerzo !== "string") {
    return { ok: false, error: "nivelEsfuerzo requerido (rapido, equilibrado, profundo, sin_limite)" };
  }
  if (tieneControlOEspacioEsfuerzo(entrada.nivelEsfuerzo)) {
    return { ok: false, error: "nivelEsfuerzo contiene espacios o caracteres de control prohibidos" };
  }
  if (!esNivelEsfuerzoValido(entrada.nivelEsfuerzo)) {
    return {
      ok: false,
      error: "nivelEsfuerzo invalido (valores validos: rapido, equilibrado, profundo, sin_limite)",
    };
  }
  const nivel: NivelEsfuerzoTotal = entrada.nivelEsfuerzo;

  if (
    typeof entrada.tokensEntrada !== "number" ||
    !Number.isInteger(entrada.tokensEntrada) ||
    entrada.tokensEntrada < MIN_TOKENS_ENTRADA_ESFUERZO_RUST ||
    entrada.tokensEntrada > MAX_TOKENS_ENTRADA_ESFUERZO_RUST
  ) {
    return {
      ok: false,
      error: `tokensEntrada (${String(entrada.tokensEntrada)}) fuera de rango permitido (${MIN_TOKENS_ENTRADA_ESFUERZO_RUST}..=${MAX_TOKENS_ENTRADA_ESFUERZO_RUST})`,
    };
  }

  let complejidad = complejidadDefectoEsfuerzo(nivel);
  if (entrada.complejidad !== undefined) {
    if (
      typeof entrada.complejidad !== "number" ||
      !Number.isFinite(entrada.complejidad) ||
      entrada.complejidad < 0 ||
      entrada.complejidad > 1
    ) {
      return { ok: false, error: "complejidad debe ser un numero finito en [0.0, 1.0]" };
    }
    complejidad = entrada.complejidad;
  }

  let presupuestoMaxUsd: number | undefined;
  if (entrada.presupuestoMaxUsd !== undefined) {
    if (
      typeof entrada.presupuestoMaxUsd !== "number" ||
      !Number.isFinite(entrada.presupuestoMaxUsd) ||
      entrada.presupuestoMaxUsd <= 0 ||
      entrada.presupuestoMaxUsd > MAX_PRESUPUESTO_USD_ESFUERZO_RUST
    ) {
      return {
        ok: false,
        error: `presupuestoMaxUsd debe ser finito en (0, ${MAX_PRESUPUESTO_USD_ESFUERZO_RUST}]`,
      };
    }
    presupuestoMaxUsd = entrada.presupuestoMaxUsd;
  }

  if (
    !Array.isArray(entrada.modelos) ||
    entrada.modelos.length === 0 ||
    entrada.modelos.length > MAX_MODELOS_ESFUERZO_RUST
  ) {
    return {
      ok: false,
      error: `modelos debe contener entre 1 y ${MAX_MODELOS_ESFUERZO_RUST} perfiles nube`,
    };
  }

  const idsVistos = new Set<string>();
  const modelosLimpios: PerfilModeloNubeRust[] = [];
  for (const m of entrada.modelos) {
    if (!m || typeof m !== "object") {
      return { ok: false, error: "perfil de modelo invalido en modelos" };
    }
    if (
      typeof m.id !== "string" ||
      m.id.length === 0 ||
      Buffer.byteLength(m.id, "utf8") > 128 ||
      tieneControlOEspacioEsfuerzo(m.id)
    ) {
      return {
        ok: false,
        error: "id de modelo vacio, >128 bytes o contiene espacios/caracteres de control",
      };
    }
    if (idsVistos.has(m.id)) {
      return { ok: false, error: `id de modelo duplicado: '${m.id}'` };
    }
    idsVistos.add(m.id);

    if (
      typeof m.nombre !== "string" ||
      m.nombre.trim().length === 0 ||
      Buffer.byteLength(m.nombre, "utf8") > 160 ||
      tieneControlEsfuerzo(m.nombre)
    ) {
      return { ok: false, error: `nombre invalido en modelo '${m.id}'` };
    }
    if (
      typeof m.proveedor !== "string" ||
      m.proveedor.trim().length === 0 ||
      Buffer.byteLength(m.proveedor, "utf8") > 64 ||
      tieneControlOEspacioEsfuerzo(m.proveedor)
    ) {
      return { ok: false, error: `proveedor invalido en modelo '${m.id}'` };
    }
    if (m.esLocal !== undefined && typeof m.esLocal !== "boolean") {
      return { ok: false, error: `esLocal debe ser booleano en modelo '${m.id}'` };
    }
    if (m.esLocal === true) {
      return {
        ok: false,
        error: `modelo '${m.id}' marcado esLocal=true bloqueado por politica sinGpuLocal`,
      };
    }
    if (esProveedorLocalProhibidoEsfuerzo(m.proveedor)) {
      return {
        ok: false,
        error: `proveedor local '${m.proveedor}' en modelo '${m.id}' bloqueado por politica sinGpuLocal`,
      };
    }
    const errEndpoint = validarEndpointHttpsNubeEsfuerzo(m.endpointBase);
    if (errEndpoint) {
      return { ok: false, error: `endpointBase en modelo '${m.id}': ${errEndpoint}` };
    }

    const costoPensamiento =
      m.costoPensamientoPor1M === undefined ? m.costoSalidaPor1M : m.costoPensamientoPor1M;
    const costos: readonly [string, number][] = [
      ["costoEntradaPor1M", m.costoEntradaPor1M],
      ["costoSalidaPor1M", m.costoSalidaPor1M],
      ["costoPensamientoPor1M", costoPensamiento],
    ];
    for (const [etiqueta, costo] of costos) {
      if (typeof costo !== "number" || !Number.isFinite(costo) || costo < 0 || costo > MAX_COSTO_POR_1M_ESFUERZO) {
        return {
          ok: false,
          error: `${etiqueta} invalido (negativo, NaN, Inf o fuera de rango) en modelo '${m.id}'`,
        };
      }
    }

    if (
      typeof m.contextoMax !== "number" ||
      !Number.isInteger(m.contextoMax) ||
      m.contextoMax < 1024 ||
      m.contextoMax > MAX_CONTEXTO_ESFUERZO
    ) {
      return { ok: false, error: `contextoMax fuera de rango en modelo '${m.id}'` };
    }
    if (
      typeof m.salidaMax !== "number" ||
      !Number.isInteger(m.salidaMax) ||
      m.salidaMax < 64 ||
      m.salidaMax > MAX_SALIDA_ESFUERZO
    ) {
      return { ok: false, error: `salidaMax fuera de rango en modelo '${m.id}'` };
    }
    if (
      typeof m.calidadBase !== "number" ||
      !Number.isFinite(m.calidadBase) ||
      m.calidadBase < 0 ||
      m.calidadBase > 1
    ) {
      return { ok: false, error: `calidadBase debe estar en [0.0, 1.0] en modelo '${m.id}'` };
    }
    if (
      typeof m.latenciaBaseMs !== "number" ||
      !Number.isFinite(m.latenciaBaseMs) ||
      m.latenciaBaseMs <= 0 ||
      m.latenciaBaseMs > MAX_LATENCIA_BASE_ESFUERZO_MS
    ) {
      return {
        ok: false,
        error: `latenciaBaseMs debe ser finito en (0, ${MAX_LATENCIA_BASE_ESFUERZO_MS}] en modelo '${m.id}'`,
      };
    }

    modelosLimpios.push({
      id: m.id,
      nombre: m.nombre,
      proveedor: m.proveedor,
      endpointBase: m.endpointBase,
      costoEntradaPor1M: m.costoEntradaPor1M,
      costoSalidaPor1M: m.costoSalidaPor1M,
      costoPensamientoPor1M: costoPensamiento,
      contextoMax: m.contextoMax,
      salidaMax: m.salidaMax,
      calidadBase: m.calidadBase,
      latenciaBaseMs: m.latenciaBaseMs,
      soportaRazonamiento: Boolean(m.soportaRazonamiento),
      soportaHerramientas: Boolean(m.soportaHerramientas),
      soportaCodigo: Boolean(m.soportaCodigo),
      esLocal: false,
    });
  }

  return {
    ok: true,
    datos: {
      nivel,
      tokensEntrada: entrada.tokensEntrada,
      complejidad,
      presupuestoMaxUsd,
      requiereHerramientas: Boolean(entrada.requiereHerramientas),
      requiereRazonamiento: Boolean(entrada.requiereRazonamiento),
      requiereCodigo: Boolean(entrada.requiereCodigo),
      modelos: modelosLimpios,
    },
  };
}

export function construirErrorEsfuerzoParetoRust(
  error: string,
  motor: "rust-nativo" | "respaldo-ts",
  nivelCrudo: unknown,
  duracionUs: number,
): ResultadoEsfuerzoParetoRust {
  const nivel: NivelEsfuerzoTotal = esNivelEsfuerzoValido(nivelCrudo) ? nivelCrudo : "equilibrado";
  return {
    ok: false,
    error,
    motor,
    sinGpuLocal: true,
    nivelEsfuerzo: nivel,
    parametrosRazonamiento: traducirParametrosRazonamientoTs(nivel, complejidadDefectoEsfuerzo(nivel), false),
    ganador: null,
    fallbacks: [],
    fronteraPareto: [],
    evaluaciones: [],
    descartados: [],
    sha256: "",
    duracionUs: Math.max(0, Math.round(duracionUs)),
  };
}

function redondearDecimalesEsfuerzo(v: number, factor: number): number {
  return Number.isFinite(v) ? Math.round(v * factor) / factor : 0;
}

function cmpStrCanonico(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function dominaPareto3dTs(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): boolean {
  const [calA, cosA, latA] = a;
  const [calB, cosB, latB] = b;
  const noPeor =
    calA + PARETO_EPS_ESFUERZO >= calB &&
    cosA <= cosB + PARETO_EPS_ESFUERZO &&
    latA <= latB + PARETO_EPS_ESFUERZO;
  if (!noPeor) return false;
  return (
    calA > calB + PARETO_EPS_ESFUERZO ||
    cosA + PARETO_EPS_ESFUERZO < cosB ||
    latA + PARETO_EPS_ESFUERZO < latB
  );
}

export function calcularEsfuerzoParetoNubeTs(
  entrada: EntradaEsfuerzoParetoRust,
): ResultadoEsfuerzoParetoRust {
  const t0 = Number(process.hrtime.bigint() / 1_000n);
  const validacion = validarEntradaEsfuerzoParetoNube(entrada);
  if (!validacion.ok) {
    const durUs = Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0);
    return construirErrorEsfuerzoParetoRust(validacion.error, "respaldo-ts", entrada?.nivelEsfuerzo, durUs);
  }

  const {
    nivel,
    tokensEntrada,
    complejidad,
    presupuestoMaxUsd,
    requiereHerramientas,
    requiereRazonamiento,
    requiereCodigo,
    modelos,
  } = validacion.datos;

  const params = traducirParametrosRazonamientoTs(nivel, complejidad, requiereRazonamiento);
  const descartados: ModeloDescartadoParetoRust[] = [];

  interface CandidatoBruto {
    readonly modelo: PerfilModeloNubeRust;
    readonly calidadEsperada: number;
    readonly costoEstimadoUsd: number;
    readonly latenciaEstimadaMs: number;
    readonly tokensSalidaEstimados: number;
    readonly tokensPensamientoEstimados: number;
    readonly cumplePresupuesto: boolean;
  }

  const candidatos: CandidatoBruto[] = [];

  for (const m of modelos) {
    if (tokensEntrada > m.contextoMax) {
      descartados.push({
        id: m.id,
        motivo: `contextoMax (${m.contextoMax}) insuficiente para tokensEntrada (${tokensEntrada})`,
      });
      continue;
    }
    if (requiereHerramientas && !m.soportaHerramientas) {
      descartados.push({ id: m.id, motivo: "no soporta herramientas requeridas" });
      continue;
    }
    if (requiereRazonamiento && !m.soportaRazonamiento) {
      descartados.push({ id: m.id, motivo: "no soporta razonamiento requerido" });
      continue;
    }
    if (requiereCodigo && !m.soportaCodigo) {
      descartados.push({ id: m.id, motivo: "no soporta generacion de codigo requerida" });
      continue;
    }

    const headroom = Math.max(0, m.contextoMax - tokensEntrada);
    const salidaObj = Math.max(64, Math.round(params.maxOutputTokens * (0.45 + 0.35 * complejidad)));
    const tokensSalida = Math.min(salidaObj, m.salidaMax, Math.max(64, headroom));

    let tokensPensamiento = 0;
    if (m.soportaRazonamiento && params.thinkingBudgetTokens > 0) {
      const pensObj = Math.max(0, Math.round(params.thinkingBudgetTokens * (0.6 + 0.4 * complejidad)));
      const headroomPens = Math.max(0, headroom - tokensSalida);
      tokensPensamiento = Math.min(pensObj, m.salidaMax, headroomPens);
    }

    const costoRaw =
      (tokensEntrada * m.costoEntradaPor1M +
        tokensSalida * m.costoSalidaPor1M +
        tokensPensamiento * m.costoPensamientoPor1M) /
      1_000_000;
    const costoEstimadoUsd = redondearDecimalesEsfuerzo(Math.max(0, costoRaw), 1_000_000);

    const factorModelo = Math.min(2.5, Math.max(0.75, 0.65 + m.latenciaBaseMs / 800));
    const decodeMs = (tokensSalida * 0.45 + tokensPensamiento * 0.22) * factorModelo;
    const prefillMs = (tokensEntrada / 1000) * 4 * factorModelo;
    const latenciaRaw = m.latenciaBaseMs + decodeMs + prefillMs;
    const latenciaEstimadaMs = redondearDecimalesEsfuerzo(Math.max(1, latenciaRaw), 100);

    let cal = m.calidadBase;
    if (m.soportaRazonamiento && tokensPensamiento > 0) {
      const factorPens = Math.sqrt(Math.min(1, Math.max(0, tokensPensamiento / 32_768)));
      cal += (1 - cal) * 0.45 * factorPens;
    }
    if (requiereCodigo && m.soportaCodigo) {
      cal += (1 - cal) * 0.12;
    }
    if (requiereHerramientas && m.soportaHerramientas) {
      cal += (1 - cal) * 0.08;
    }
    if (complejidad > 0.65 && !m.soportaRazonamiento) {
      cal -= 0.08 * (complejidad - 0.65);
    }
    const calidadEsperada = redondearDecimalesEsfuerzo(Math.min(1, Math.max(0, cal)), 10_000);

    const cumplePresupuesto =
      presupuestoMaxUsd === undefined ? true : costoEstimadoUsd <= presupuestoMaxUsd + 1e-9;
    if (!cumplePresupuesto) {
      descartados.push({
        id: m.id,
        motivo: `costo estimado ($${costoEstimadoUsd.toFixed(6)}) excede presupuestoMaxUsd`,
      });
    }

    candidatos.push({
      modelo: m,
      calidadEsperada,
      costoEstimadoUsd,
      latenciaEstimadaMs,
      tokensSalidaEstimados: tokensSalida,
      tokensPensamientoEstimados: tokensPensamiento,
      cumplePresupuesto,
    });
  }

  const nc = candidatos.length;
  const dominado = new Array<boolean>(nc).fill(false);
  for (let i = 0; i < nc; i += 1) {
    const ci = candidatos[i]!;
    if (!ci.cumplePresupuesto) {
      dominado[i] = true;
      continue;
    }
    for (let j = 0; j < nc; j += 1) {
      if (i === j) continue;
      const cj = candidatos[j]!;
      if (!cj.cumplePresupuesto) continue;
      if (
        dominaPareto3dTs(
          [cj.calidadEsperada, cj.costoEstimadoUsd, cj.latenciaEstimadaMs],
          [ci.calidadEsperada, ci.costoEstimadoUsd, ci.latenciaEstimadaMs],
        )
      ) {
        dominado[i] = true;
        break;
      }
    }
  }

  let minCal = Number.POSITIVE_INFINITY;
  let maxCal = Number.NEGATIVE_INFINITY;
  let minCos = Number.POSITIVE_INFINITY;
  let maxCos = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const c of candidatos) {
    if (!c.cumplePresupuesto) continue;
    if (c.calidadEsperada < minCal) minCal = c.calidadEsperada;
    if (c.calidadEsperada > maxCal) maxCal = c.calidadEsperada;
    if (c.costoEstimadoUsd < minCos) minCos = c.costoEstimadoUsd;
    if (c.costoEstimadoUsd > maxCos) maxCos = c.costoEstimadoUsd;
    if (c.latenciaEstimadaMs < minLat) minLat = c.latenciaEstimadaMs;
    if (c.latenciaEstimadaMs > maxLat) maxLat = c.latenciaEstimadaMs;
  }
  const spanCal = Number.isFinite(maxCal) && Number.isFinite(minCal) ? Math.max(0, maxCal - minCal) : 0;
  const spanCos = Number.isFinite(maxCos) && Number.isFinite(minCos) ? Math.max(0, maxCos - minCos) : 0;
  const spanLat = Number.isFinite(maxLat) && Number.isFinite(minLat) ? Math.max(0, maxLat - minLat) : 0;
  const [wCal, wCos, wLat] = pesosParetoEsfuerzo(nivel);

  const evaluaciones: EvaluacionModeloParetoRust[] = candidatos.map((c, i) => {
    const enPareto = c.cumplePresupuesto && !dominado[i];
    const normCal =
      spanCal > PARETO_EPS_ESFUERZO
        ? Math.min(1, Math.max(0, (c.calidadEsperada - minCal) / spanCal))
        : c.calidadEsperada;
    const calEfectiva = 0.5 * c.calidadEsperada + 0.5 * normCal;
    const normCos =
      spanCos > PARETO_EPS_ESFUERZO
        ? Math.min(1, Math.max(0, 1 - (c.costoEstimadoUsd - minCos) / spanCos))
        : 1;
    const normLat =
      spanLat > PARETO_EPS_ESFUERZO
        ? Math.min(1, Math.max(0, 1 - (c.latenciaEstimadaMs - minLat) / spanLat))
        : 1;
    const bono = enPareto ? 0.05 : 0;
    const comp = c.cumplePresupuesto
      ? redondearDecimalesEsfuerzo(
          Math.min(1, Math.max(0, wCal * calEfectiva + wCos * normCos + wLat * normLat + bono)),
          10_000,
        )
      : 0;
    const razonSeleccion = !c.cumplePresupuesto
      ? "fuera de presupuestoMaxUsd"
      : enPareto
        ? `frontera Pareto 3D en nivel '${nivel}' (calidad ${c.calidadEsperada.toFixed(2)}, costo $${c.costoEstimadoUsd.toFixed(5)}, latencia ${Math.round(c.latenciaEstimadaMs)}ms)`
        : `dominado en Pareto 3D en nivel '${nivel}' (puntaje ${comp.toFixed(4)})`;

    return {
      id: c.modelo.id,
      nombre: c.modelo.nombre,
      proveedor: c.modelo.proveedor,
      calidadEsperada: c.calidadEsperada,
      costoEstimadoUsd: c.costoEstimadoUsd,
      latenciaEstimadaMs: c.latenciaEstimadaMs,
      tokensSalidaEstimados: c.tokensSalidaEstimados,
      tokensPensamientoEstimados: c.tokensPensamientoEstimados,
      puntuacionCompuesta: comp,
      enFronteraPareto: enPareto,
      cumplePresupuesto: c.cumplePresupuesto,
      razonSeleccion,
    };
  });

  evaluaciones.sort((a, b) => {
    if (a.cumplePresupuesto !== b.cumplePresupuesto) return a.cumplePresupuesto ? -1 : 1;
    if (a.enFronteraPareto !== b.enFronteraPareto) return a.enFronteraPareto ? -1 : 1;
    if (a.puntuacionCompuesta !== b.puntuacionCompuesta) {
      return b.puntuacionCompuesta - a.puntuacionCompuesta;
    }
    if (a.calidadEsperada !== b.calidadEsperada) return b.calidadEsperada - a.calidadEsperada;
    if (a.costoEstimadoUsd !== b.costoEstimadoUsd) return a.costoEstimadoUsd - b.costoEstimadoUsd;
    if (a.latenciaEstimadaMs !== b.latenciaEstimadaMs) {
      return a.latenciaEstimadaMs - b.latenciaEstimadaMs;
    }
    return cmpStrCanonico(a.id, b.id);
  });

  const fronteraPareto = evaluaciones.filter((e) => e.enFronteraPareto);
  const primero = evaluaciones[0];
  const ganador = primero && primero.cumplePresupuesto ? primero : null;

  const fallbacks: EvaluacionModeloParetoRust[] = [];
  if (ganador) {
    const proveedoresUsados = new Set<string>([ganador.proveedor.toLowerCase()]);
    for (let i = 1; i < evaluaciones.length && fallbacks.length < 2; i += 1) {
      const cand = evaluaciones[i]!;
      if (!cand.cumplePresupuesto) continue;
      const provLow = cand.proveedor.toLowerCase();
      if (!proveedoresUsados.has(provLow)) {
        proveedoresUsados.add(provLow);
        fallbacks.push(cand);
      }
    }
    if (fallbacks.length < 2) {
      const idsFb = new Set<string>([ganador.id, ...fallbacks.map((f) => f.id)]);
      for (let i = 1; i < evaluaciones.length && fallbacks.length < 2; i += 1) {
        const cand = evaluaciones[i]!;
        if (!cand.cumplePresupuesto || idsFb.has(cand.id)) continue;
        idsFb.add(cand.id);
        fallbacks.push(cand);
      }
    }
  }

  descartados.sort((a, b) => cmpStrCanonico(a.id, b.id) || cmpStrCanonico(a.motivo, b.motivo));

  const lineasFirma: string[] = [
    "esme-esfuerzo-pareto-v3.32.0",
    `nivel=${nivel}|effort=${params.reasoningEffort}|think=${params.thinkingBudgetTokens}|out=${params.maxOutputTokens}|waves=${params.paralelismoOleadas}|verif=${params.rondasVerificacion}|ganador=${ganador ? ganador.id : "-"}`,
  ];
  for (const e of evaluaciones) {
    lineasFirma.push(
      `eval|${e.id}|${e.proveedor}|${e.calidadEsperada.toFixed(4)}|${e.costoEstimadoUsd.toFixed(6)}|${e.latenciaEstimadaMs.toFixed(2)}|${e.puntuacionCompuesta.toFixed(4)}|${e.enFronteraPareto ? 1 : 0}|${e.cumplePresupuesto ? 1 : 0}`,
    );
  }
  for (const fb of fallbacks) {
    lineasFirma.push(`fb|${fb.id}|${fb.proveedor}`);
  }
  for (const d of descartados) {
    lineasFirma.push(`desc|${d.id}|${d.motivo}`);
  }
  const sha256 = createHash("sha256")
    .update(`${lineasFirma.join("\n")}\n`, "utf8")
    .digest("hex");

  const duracionUs = Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0);
  return {
    ok: true,
    motor: "respaldo-ts",
    sinGpuLocal: true,
    nivelEsfuerzo: nivel,
    parametrosRazonamiento: params,
    ganador,
    fallbacks,
    fronteraPareto,
    evaluaciones,
    descartados,
    sha256,
    duracionUs,
  };
}

function parsearEvaluacionParetoRust(raw: unknown): EvaluacionModeloParetoRust | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || o.id.length === 0) return null;
  return {
    id: o.id,
    nombre: String(o.nombre ?? o.id),
    proveedor: String(o.proveedor ?? ""),
    calidadEsperada: Number.isFinite(Number(o.calidadEsperada)) ? Number(o.calidadEsperada) : 0,
    costoEstimadoUsd: Number.isFinite(Number(o.costoEstimadoUsd)) ? Number(o.costoEstimadoUsd) : 0,
    latenciaEstimadaMs: Number.isFinite(Number(o.latenciaEstimadaMs))
      ? Number(o.latenciaEstimadaMs)
      : 0,
    tokensSalidaEstimados: Number.isFinite(Number(o.tokensSalidaEstimados))
      ? Math.max(0, Math.floor(Number(o.tokensSalidaEstimados)))
      : 0,
    tokensPensamientoEstimados: Number.isFinite(Number(o.tokensPensamientoEstimados))
      ? Math.max(0, Math.floor(Number(o.tokensPensamientoEstimados)))
      : 0,
    puntuacionCompuesta: Number.isFinite(Number(o.puntuacionCompuesta))
      ? Number(o.puntuacionCompuesta)
      : 0,
    enFronteraPareto: Boolean(o.enFronteraPareto),
    cumplePresupuesto: Boolean(o.cumplePresupuesto),
    razonSeleccion: String(o.razonSeleccion ?? ""),
  };
}

export function parsearRespuestaEsfuerzoParetoRust(
  resp: Record<string, unknown>,
  duracionFallbackUs: number,
): ResultadoEsfuerzoParetoRust | null {
  if (
    resp.ok !== true ||
    resp.sinGpuLocal !== true ||
    !esNivelEsfuerzoValido(resp.nivelEsfuerzo) ||
    typeof resp.sha256 !== "string" ||
    !resp.parametrosRazonamiento ||
    typeof resp.parametrosRazonamiento !== "object"
  ) {
    return null;
  }
  const pr = resp.parametrosRazonamiento as Record<string, unknown>;
  const effort = pr.reasoningEffort;
  if (effort !== "low" && effort !== "medium" && effort !== "high" && effort !== "xhigh") {
    return null;
  }
  const mapLista = (v: unknown): EvaluacionModeloParetoRust[] =>
    Array.isArray(v)
      ? v.map(parsearEvaluacionParetoRust).filter((x): x is EvaluacionModeloParetoRust => x !== null)
      : [];
  const descartados: ModeloDescartadoParetoRust[] = Array.isArray(resp.descartados)
    ? resp.descartados
        .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
        .map((d) => ({ id: String(d.id ?? ""), motivo: String(d.motivo ?? "") }))
        .filter((d) => d.id.length > 0)
    : [];
  const durRaw = typeof resp.duracionUs === "number" ? resp.duracionUs : resp.latenciaUs;
  const duracionUs =
    typeof durRaw === "number" && Number.isFinite(durRaw)
      ? Math.max(0, Math.round(durRaw))
      : Math.max(1, Math.round(duracionFallbackUs));

  return {
    ok: true,
    motor: "rust-nativo",
    sinGpuLocal: true,
    nivelEsfuerzo: resp.nivelEsfuerzo,
    parametrosRazonamiento: {
      reasoningEffort: effort,
      thinkingBudgetTokens: Math.max(0, Math.floor(Number(pr.thinkingBudgetTokens) || 0)),
      maxOutputTokens: Math.max(0, Math.floor(Number(pr.maxOutputTokens) || 0)),
      temperature: Number.isFinite(Number(pr.temperature)) ? Number(pr.temperature) : 0.2,
      topP: Number.isFinite(Number(pr.topP)) ? Number(pr.topP) : 0.95,
      paralelismoOleadas: Math.max(1, Math.floor(Number(pr.paralelismoOleadas) || 1)),
      rondasVerificacion: Math.max(1, Math.floor(Number(pr.rondasVerificacion) || 1)),
    },
    ganador: resp.ganador ? parsearEvaluacionParetoRust(resp.ganador) : null,
    fallbacks: mapLista(resp.fallbacks),
    fronteraPareto: mapLista(resp.fronteraPareto),
    evaluaciones: mapLista(resp.evaluaciones),
    descartados,
    sha256: resp.sha256,
    duracionUs,
  };
}

// ============================================================================
// Ronda 33 (v3.33.0) — Capacidad #13: Cadena SHA-256 de Recibos y Presupuesto
// (100 % paridad matematica, fail-closed y SHA-256 con `src/recibos.rs`)
// ============================================================================

export const HASH_GENESIS_CADENA_RECIBOS =
  "0000000000000000000000000000000000000000000000000000000000000000" as const;
export const MAX_RECIBOS_CADENA_RUST = 256;
export const MAX_PRESUPUESTO_CADENA_USD_RUST = 10_000;
const MAX_COSTO_RECIBO_USD_RUST = 10_000;
const MAX_TOKENS_RECIBO_RUST = 100_000_000;

export type TipoReciboCadena =
  | "mision"
  | "aprobacion"
  | "migracion"
  | "desaprendizaje"
  | "centinela"
  | "checkpoint";

export interface ReciboCadenaRust {
  readonly id: string;
  readonly tipo: TipoReciboCadena;
  readonly resumen: string;
  readonly costoUsd: number;
  readonly tokens: number;
  readonly enIso: string;
  readonly entidadAfectada?: string;
  readonly hashPrevio?: string;
  readonly hashActual?: string;
}

export type ReciboCadenaSelladoRust = ReciboCadenaRust & {
  readonly hashPrevio: string;
  readonly hashActual: string;
};

export interface EntradaCadenaRecibosRust {
  readonly modo: "verificar" | "sellar";
  readonly presupuestoMaxUsd?: number;
  readonly hashPrevioBase?: string;
  readonly recibos: readonly ReciboCadenaRust[];
}

export interface ResultadoCadenaRecibosRust {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly modo: "verificar" | "sellar";
  readonly cadenaIntacta: boolean;
  readonly totalRecibos: number;
  readonly indiceRotura: number | null;
  readonly motivoRotura: string | null;
  readonly costoTotalUsd: number;
  readonly tokensTotales: number;
  readonly presupuestoMaxUsd: number | null;
  readonly superaPresupuesto: boolean;
  readonly pausaRequerida: boolean;
  readonly margenRestanteUsd: number | null;
  readonly certificadosDesaprendizaje: number;
  readonly hashRaizCadena: string;
  readonly recibosSellados: readonly ReciboCadenaSelladoRust[];
  readonly duracionUs: number;
}

const TIPOS_RECIBO_CADENA_SET = new Set<string>([
  "mision",
  "aprobacion",
  "migracion",
  "desaprendizaje",
  "centinela",
  "checkpoint",
]);

function esTipoReciboCadenaValido(v: unknown): v is TipoReciboCadena {
  return typeof v === "string" && TIPOS_RECIBO_CADENA_SET.has(v);
}

function contieneRutaPrivadaRecibo(s: string): boolean {
  const low = s.toLowerCase();
  return (
    low.includes("/home/") ||
    low.includes("/users/") ||
    low.includes("\\users\\") ||
    low.includes("/root/") ||
    low.includes("~/") ||
    low.includes("~\\")
  );
}

function esHashSha256HexMinuscula(h: string): boolean {
  return h.length === 64 && !tieneControlOEspacioEsfuerzo(h) && /^[0-9a-f]{64}$/.test(h);
}

function normalizarCeroPositivoRecibo(c: number): number {
  return Object.is(c, -0) || c === 0 ? 0 : c;
}

export function calcularHashReciboCanonicoTs(
  hashPrevio: string,
  recibo: {
    readonly id: string;
    readonly tipo: TipoReciboCadena;
    readonly resumen: string;
    readonly costoUsd: number;
    readonly tokens: number;
    readonly enIso: string;
    readonly entidadAfectada?: string;
  },
): string {
  const entidad = recibo.entidadAfectada ?? "";
  const costoNorm = normalizarCeroPositivoRecibo(recibo.costoUsd);
  const carga = `${hashPrevio}\0${Buffer.byteLength(recibo.id, "utf8")}:${recibo.id}\0${recibo.tipo}\0${Buffer.byteLength(recibo.resumen, "utf8")}:${recibo.resumen}\0${costoNorm.toFixed(6)}\0${recibo.tokens}\0${recibo.enIso}\0${Buffer.byteLength(entidad, "utf8")}:${entidad}`;
  return createHash("sha256").update(carga, "utf8").digest("hex");
}

export interface EntradaCadenaRecibosNormalizadaTs {
  readonly modo: "verificar" | "sellar";
  readonly presupuestoMaxUsd: number | undefined;
  readonly hashPrevioBase: string;
  readonly recibos: readonly ReciboCadenaRust[];
}

export function validarEntradaCadenaRecibos(
  entrada: EntradaCadenaRecibosRust,
):
  | { readonly ok: true; readonly datos: EntradaCadenaRecibosNormalizadaTs }
  | { readonly ok: false; readonly error: string } {
  if (!entrada || typeof entrada !== "object") {
    return { ok: false, error: "entrada de cadena de recibos requerida" };
  }
  if (
    typeof entrada.modo !== "string" ||
    tieneControlOEspacioEsfuerzo(entrada.modo) ||
    (entrada.modo !== "verificar" && entrada.modo !== "sellar")
  ) {
    return { ok: false, error: "modo invalido (valores validos: verificar, sellar)" };
  }
  const modo: "verificar" | "sellar" = entrada.modo;

  let presupuestoMaxUsd: number | undefined;
  if (entrada.presupuestoMaxUsd !== undefined) {
    if (
      typeof entrada.presupuestoMaxUsd !== "number" ||
      !Number.isFinite(entrada.presupuestoMaxUsd) ||
      entrada.presupuestoMaxUsd <= 0 ||
      entrada.presupuestoMaxUsd > MAX_PRESUPUESTO_CADENA_USD_RUST
    ) {
      return {
        ok: false,
        error: `presupuestoMaxUsd debe ser finito en (0, ${MAX_PRESUPUESTO_CADENA_USD_RUST}]`,
      };
    }
    presupuestoMaxUsd = redondearDecimalesEsfuerzo(entrada.presupuestoMaxUsd, 1_000_000);
  }

  let hashPrevioBase: string = HASH_GENESIS_CADENA_RECIBOS;
  if (entrada.hashPrevioBase !== undefined) {
    if (typeof entrada.hashPrevioBase !== "string" || !esHashSha256HexMinuscula(entrada.hashPrevioBase)) {
      return { ok: false, error: "hashPrevioBase debe ser SHA-256 hex minuscula de 64 chars" };
    }
    hashPrevioBase = entrada.hashPrevioBase;
  }

  if (!Array.isArray(entrada.recibos) || entrada.recibos.length > MAX_RECIBOS_CADENA_RUST) {
    return {
      ok: false,
      error: `recibos debe ser un arreglo de hasta ${MAX_RECIBOS_CADENA_RUST} elementos`,
    };
  }

  const idsVistos = new Set<string>();
  const recibosLimpios: ReciboCadenaRust[] = [];
  for (const r of entrada.recibos) {
    if (!r || typeof r !== "object") {
      return { ok: false, error: "recibo invalido en recibos" };
    }
    if (
      typeof r.id !== "string" ||
      r.id.length === 0 ||
      Buffer.byteLength(r.id, "utf8") > 128 ||
      tieneControlOEspacioEsfuerzo(r.id)
    ) {
      return { ok: false, error: "id de recibo vacio, >128 bytes o contiene espacios/control/bidi" };
    }
    if (contieneRutaPrivadaRecibo(r.id)) {
      return { ok: false, error: "ruta privada prohibida en id de recibo" };
    }
    if (idsVistos.has(r.id)) {
      return { ok: false, error: `id de recibo duplicado: '${r.id}'` };
    }
    idsVistos.add(r.id);

    if (
      typeof r.tipo !== "string" ||
      tieneControlOEspacioEsfuerzo(r.tipo) ||
      !esTipoReciboCadenaValido(r.tipo)
    ) {
      return { ok: false, error: `tipo de recibo invalido en '${r.id}'` };
    }
    if (
      typeof r.resumen !== "string" ||
      r.resumen.trim().length === 0 ||
      Buffer.byteLength(r.resumen, "utf8") > 512 ||
      tieneControlEsfuerzo(r.resumen)
    ) {
      return { ok: false, error: `resumen invalido o con control/bidi en recibo '${r.id}'` };
    }
    if (contieneRutaPrivadaRecibo(r.resumen)) {
      return { ok: false, error: `ruta privada prohibida en resumen de recibo '${r.id}'` };
    }
    if (
      typeof r.costoUsd !== "number" ||
      !Number.isFinite(r.costoUsd) ||
      r.costoUsd < 0 ||
      r.costoUsd > MAX_COSTO_RECIBO_USD_RUST
    ) {
      return { ok: false, error: `costoUsd invalido en recibo '${r.id}'` };
    }
    if (
      typeof r.tokens !== "number" ||
      !Number.isInteger(r.tokens) ||
      r.tokens < 0 ||
      r.tokens > MAX_TOKENS_RECIBO_RUST
    ) {
      return { ok: false, error: `tokens invalido en recibo '${r.id}'` };
    }
    if (
      typeof r.enIso !== "string" ||
      r.enIso.length < 10 ||
      r.enIso.length > 64 ||
      tieneControlOEspacioEsfuerzo(r.enIso) ||
      !/^[\x21-\x7e]+$/.test(r.enIso) ||
      contieneRutaPrivadaRecibo(r.enIso)
    ) {
      return { ok: false, error: `enIso invalido en recibo '${r.id}'` };
    }

    let entidadAfectada: string | undefined;
    if (r.entidadAfectada !== undefined) {
      if (
        typeof r.entidadAfectada !== "string" ||
        Buffer.byteLength(r.entidadAfectada, "utf8") > 256 ||
        tieneControlEsfuerzo(r.entidadAfectada) ||
        contieneRutaPrivadaRecibo(r.entidadAfectada)
      ) {
        return { ok: false, error: `entidadAfectada invalida o privada en recibo '${r.id}'` };
      }
      if (r.entidadAfectada.length > 0) entidadAfectada = r.entidadAfectada;
    }

    for (const [campo, val] of [
      ["hashPrevio", r.hashPrevio],
      ["hashActual", r.hashActual],
    ] as const) {
      if (val !== undefined) {
        if (
          typeof val !== "string" ||
          val.length > 128 ||
          tieneControlOEspacioEsfuerzo(val) ||
          contieneRutaPrivadaRecibo(val)
        ) {
          return { ok: false, error: `${campo} invalido o inseguro en recibo '${r.id}'` };
        }
      }
    }

    recibosLimpios.push({
      id: r.id,
      tipo: r.tipo,
      resumen: r.resumen,
      costoUsd: normalizarCeroPositivoRecibo(r.costoUsd),
      tokens: r.tokens,
      enIso: r.enIso,
      ...(entidadAfectada !== undefined ? { entidadAfectada } : {}),
      ...(r.hashPrevio !== undefined ? { hashPrevio: r.hashPrevio } : {}),
      ...(r.hashActual !== undefined ? { hashActual: r.hashActual } : {}),
    });
  }

  return { ok: true, datos: { modo, presupuestoMaxUsd, hashPrevioBase, recibos: recibosLimpios } };
}

export function construirErrorCadenaRecibosRust(
  error: string,
  motor: "rust-nativo" | "respaldo-ts",
  modoCrudo: unknown,
  duracionUs: number,
): ResultadoCadenaRecibosRust {
  const modo: "verificar" | "sellar" = modoCrudo === "sellar" ? "sellar" : "verificar";
  return {
    ok: false,
    error,
    motor,
    modo,
    cadenaIntacta: false,
    totalRecibos: 0,
    indiceRotura: null,
    motivoRotura: null,
    costoTotalUsd: 0,
    tokensTotales: 0,
    presupuestoMaxUsd: null,
    superaPresupuesto: false,
    pausaRequerida: false,
    margenRestanteUsd: null,
    certificadosDesaprendizaje: 0,
    hashRaizCadena: HASH_GENESIS_CADENA_RECIBOS,
    recibosSellados: [],
    duracionUs: Math.max(0, Math.round(duracionUs)),
  };
}

export function verificarCadenaRecibosYPresupuestoTs(
  entrada: EntradaCadenaRecibosRust,
): ResultadoCadenaRecibosRust {
  const t0 = Number(process.hrtime.bigint() / 1_000n);
  const valid = validarEntradaCadenaRecibos(entrada);
  if (!valid.ok) {
    const durUs = Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0);
    return construirErrorCadenaRecibosRust(valid.error, "respaldo-ts", entrada?.modo, durUs);
  }

  const { modo, presupuestoMaxUsd, hashPrevioBase, recibos } = valid.datos;
  let hashEsperadoPrev = hashPrevioBase;
  let cadenaIntacta = true;
  let indiceRotura: number | null = null;
  let motivoRotura: string | null = null;
  let costoTotalRaw = 0;
  let tokensTotales = 0;
  let certificadosDesaprendizaje = 0;
  const recibosSellados: ReciboCadenaSelladoRust[] = [];

  for (let idx = 0; idx < recibos.length; idx += 1) {
    const r = recibos[idx]!;
    const hashEsperadoActual = calcularHashReciboCanonicoTs(hashEsperadoPrev, r);
    let hashPrevioOut = hashEsperadoPrev;
    let hashActualOut = hashEsperadoActual;

    if (modo === "verificar") {
      const prevRec = r.hashPrevio ?? "";
      const actRec = r.hashActual ?? "";
      if (cadenaIntacta && prevRec !== hashEsperadoPrev) {
        cadenaIntacta = false;
        indiceRotura = idx;
        motivoRotura = `hashPrevio no coincide con el eslabon anterior en recibo '${r.id}'`;
      } else if (cadenaIntacta && actRec !== hashEsperadoActual) {
        cadenaIntacta = false;
        indiceRotura = idx;
        motivoRotura = `hashActual alterado o ausente en recibo '${r.id}'`;
      }
      if (prevRec.length > 0) hashPrevioOut = prevRec;
      if (actRec.length > 0) hashActualOut = actRec;
    }

    costoTotalRaw += r.costoUsd;
    tokensTotales += r.tokens;
    if (r.tipo === "desaprendizaje") certificadosDesaprendizaje += 1;

    recibosSellados.push({
      id: r.id,
      tipo: r.tipo,
      resumen: r.resumen,
      costoUsd: r.costoUsd,
      tokens: r.tokens,
      enIso: r.enIso,
      ...(r.entidadAfectada !== undefined ? { entidadAfectada: r.entidadAfectada } : {}),
      hashPrevio: hashPrevioOut,
      hashActual: hashActualOut,
    });
    hashEsperadoPrev = hashEsperadoActual;
  }

  const costoTotalUsd = normalizarCeroPositivoRecibo(
    redondearDecimalesEsfuerzo(Math.max(0, costoTotalRaw), 1_000_000),
  );
  const superaPresupuesto =
    presupuestoMaxUsd !== undefined ? costoTotalUsd > presupuestoMaxUsd + 1e-9 : false;
  const margenRestanteUsd =
    presupuestoMaxUsd !== undefined
      ? normalizarCeroPositivoRecibo(
          redondearDecimalesEsfuerzo(Math.max(0, presupuestoMaxUsd - costoTotalUsd), 1_000_000),
        )
      : null;
  const ultimo = recibosSellados[recibosSellados.length - 1];
  const hashRaizCadena = ultimo ? ultimo.hashActual : hashPrevioBase;
  const duracionUs = Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0);

  return {
    ok: true,
    motor: "respaldo-ts",
    modo,
    cadenaIntacta,
    totalRecibos: recibosSellados.length,
    indiceRotura,
    motivoRotura,
    costoTotalUsd,
    tokensTotales,
    presupuestoMaxUsd: presupuestoMaxUsd ?? null,
    superaPresupuesto,
    pausaRequerida: superaPresupuesto,
    margenRestanteUsd,
    certificadosDesaprendizaje,
    hashRaizCadena,
    recibosSellados,
    duracionUs,
  };
}

export function parsearRespuestaCadenaRecibosRust(
  resp: Record<string, unknown>,
  duracionFallbackUs: number,
): ResultadoCadenaRecibosRust | null {
  if (
    resp.ok !== true ||
    (resp.modo !== "verificar" && resp.modo !== "sellar") ||
    typeof resp.cadenaIntacta !== "boolean" ||
    typeof resp.hashRaizCadena !== "string" ||
    !Array.isArray(resp.recibosSellados)
  ) {
    return null;
  }
  const recibosSellados: ReciboCadenaSelladoRust[] = [];
  for (const raw of resp.recibosSellados) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    if (
      typeof o.id !== "string" ||
      !esTipoReciboCadenaValido(o.tipo) ||
      typeof o.hashPrevio !== "string" ||
      typeof o.hashActual !== "string"
    ) {
      continue;
    }
    recibosSellados.push({
      id: o.id,
      tipo: o.tipo,
      resumen: String(o.resumen ?? ""),
      costoUsd: Number.isFinite(Number(o.costoUsd)) ? Number(o.costoUsd) : 0,
      tokens: Number.isFinite(Number(o.tokens)) ? Math.max(0, Math.floor(Number(o.tokens))) : 0,
      enIso: String(o.enIso ?? ""),
      ...(typeof o.entidadAfectada === "string" && o.entidadAfectada.length > 0
        ? { entidadAfectada: o.entidadAfectada }
        : {}),
      hashPrevio: o.hashPrevio,
      hashActual: o.hashActual,
    });
  }
  const durRaw = typeof resp.duracionUs === "number" ? resp.duracionUs : resp.latenciaUs;
  const duracionUs =
    typeof durRaw === "number" && Number.isFinite(durRaw)
      ? Math.max(0, Math.round(durRaw))
      : Math.max(1, Math.round(duracionFallbackUs));

  return {
    ok: true,
    motor: "rust-nativo",
    modo: resp.modo,
    cadenaIntacta: resp.cadenaIntacta,
    totalRecibos: Number.isFinite(Number(resp.totalRecibos))
      ? Math.max(0, Math.floor(Number(resp.totalRecibos)))
      : recibosSellados.length,
    indiceRotura:
      typeof resp.indiceRotura === "number" && Number.isFinite(resp.indiceRotura)
        ? Math.max(0, Math.floor(resp.indiceRotura))
        : null,
    motivoRotura: typeof resp.motivoRotura === "string" ? resp.motivoRotura : null,
    costoTotalUsd: Number.isFinite(Number(resp.costoTotalUsd)) ? Number(resp.costoTotalUsd) : 0,
    tokensTotales: Number.isFinite(Number(resp.tokensTotales))
      ? Math.max(0, Math.floor(Number(resp.tokensTotales)))
      : 0,
    presupuestoMaxUsd:
      typeof resp.presupuestoMaxUsd === "number" && Number.isFinite(resp.presupuestoMaxUsd)
        ? resp.presupuestoMaxUsd
        : null,
    superaPresupuesto: Boolean(resp.superaPresupuesto),
    pausaRequerida: Boolean(resp.pausaRequerida),
    margenRestanteUsd:
      typeof resp.margenRestanteUsd === "number" && Number.isFinite(resp.margenRestanteUsd)
        ? resp.margenRestanteUsd
        : null,
    certificadosDesaprendizaje: Number.isFinite(Number(resp.certificadosDesaprendizaje))
      ? Math.max(0, Math.floor(Number(resp.certificadosDesaprendizaje)))
      : 0,
    hashRaizCadena: resp.hashRaizCadena,
    recibosSellados,
    duracionUs,
  };
}

// ============================================================================
// Ronda 35 (v3.35.0) — Capacidad #14: Purificacion de Intencion de Voz ES/EN
// (100 % paridad matematica, fail-closed y SHA-256 con `src/voz_intencion.rs`)
// ============================================================================

export const MAX_BYTES_VOZ_RUST = 16_384;

export type IdiomaVozEntradaRust = "es" | "en" | "auto";
export type IdiomaVozDetectadoRust = "es" | "en";
export type IntencionVozRust =
  | "crear-artefacto"
  | "editar-artefacto"
  | "ramificar"
  | "cambiar-modelo"
  | "automatizar"
  | "resumir"
  | "consulta";

export interface EntradaPurificarVozRust {
  readonly transcripcionCruda: string;
  readonly idioma?: IdiomaVozEntradaRust;
}

export interface ResultadoPurificarVozRust {
  readonly ok: boolean;
  readonly error?: string;
  readonly motor: "rust-nativo" | "respaldo-ts";
  readonly idiomaDetectado: IdiomaVozDetectadoRust;
  readonly textoLimpio: string;
  readonly muletillasEliminadas: number;
  readonly autocorreccionesAplicadas: number;
  readonly segmentosDescartados: readonly string[];
  readonly intencion: IntencionVozRust;
  readonly accionIrreversibleDetectada: boolean;
  readonly requiereConfirmacionHumana: boolean;
  readonly motivoSeguridad: string | null;
  readonly sha256: string;
  readonly duracionUs: number;
}

const MULETILLAS_PARES_VOZ = new Set<string>([
  "o|sea", "bueno|pues", "este|pues", "pues|nada", "en|plan",
  "you|know", "i|guess", "kind|of", "sort|of",
]);
const MULETILLAS_SIMPLES_VOZ = new Set<string>([
  "eh", "em", "er", "um", "uh", "ah", "hm", "mm", "mmm", "hmm", "ehh", "umm", "uhh", "err", "emm", "ahh",
]);
const MARCADORES_RESET_VOZ = new Set<string>([
  "scratch|that", "start|over", "olvida|eso", "borra|eso", "cancela|eso", "deja|eso",
]);
const MARCADORES_CORR_VOZ = new Set<string>([
  "no|espera", "espera|no", "mejor|dicho", "no|mejor", "o|mejor",
  "wait|no", "no|wait", "actually|no", "i|mean",
]);
const VERBOS_REINICIO_VOZ = new Set<string>([
  "haz", "hazme", "crea", "creame", "crear", "genera", "generame", "resume", "resumir",
  "cambia", "cambiar", "edita", "editar", "ramifica", "ramificar", "automatiza", "automatizar",
  "borra", "borrar", "elimina", "eliminar", "envia", "enviar", "create", "make", "build",
  "generate", "summarize", "switch", "edit", "branch", "automate", "delete", "send",
]);
const ES_PALABRAS_VOZ = new Set<string>([
  "el", "la", "los", "las", "una", "uno", "de", "del", "que", "por", "para", "haz", "hazme",
  "crea", "creame", "tabla", "espera", "mejor", "perdon", "digo", "borrar", "eliminar",
  "enviar", "resumen", "resume", "modelo", "columnas", "azul", "verde", "correo", "dinero",
]);
const EN_PALABRAS_VOZ = new Set<string>([
  "the", "and", "for", "with", "create", "make", "build", "table", "dashboard", "wait",
  "actually", "scratch", "delete", "drop", "send", "summarize", "branch", "switch", "model",
  "columns", "blue", "green", "money", "email", "production",
]);
const INTENCIONES_VOZ_SET = new Set<string>([
  "crear-artefacto", "editar-artefacto", "ramificar", "cambiar-modelo", "automatizar", "resumir", "consulta",
]);
const RE_CTRL_ESTRICTO_VOZ = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

function plegarCharEsVoz(ch: string): string {
  switch (ch) {
    case "Á": case "á": case "À": case "à": case "Ä": case "ä": return "a";
    case "É": case "é": case "È": case "è": case "Ë": case "ë": return "e";
    case "Í": case "í": case "Ì": case "ì": case "Ï": case "ï": return "i";
    case "Ó": case "ó": case "Ò": case "ò": case "Ö": case "ö": return "o";
    case "Ú": case "ú": case "Ù": case "ù": case "Ü": case "ü": return "u";
    case "Ñ": case "ñ": return "n";
    default: {
      const code = ch.charCodeAt(0);
      return ch.length === 1 && code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : ch;
    }
  }
}

function tieneRutaEnLimiteVoz(low: string, prefijo: string): boolean {
  let off = 0;
  while (off < low.length) {
    const idx = low.indexOf(prefijo, off);
    if (idx < 0) return false;
    const fin = idx + prefijo.length;
    const sig = fin < low.length ? low.charCodeAt(fin) : -1;
    const esAlnumOGuion =
      (sig >= 48 && sig <= 57) || (sig >= 97 && sig <= 122) || sig === 45 || sig === 95;
    if (!esAlnumOGuion) return true;
    off = fin;
  }
  return false;
}

function contieneRutaPrivadaVoz(s: string): boolean {
  let low = "";
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    low += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s[i]!;
  }
  return (
    low.includes("/home/") ||
    low.includes("/users/") ||
    low.includes("\\users\\") ||
    low.includes("/root/") ||
    low.includes("~/") ||
    low.includes("~\\") ||
    tieneRutaEnLimiteVoz(low, "/home") ||
    tieneRutaEnLimiteVoz(low, "/root")
  );
}

function limpiarPuntuacionBordeVoz(s: string): string {
  return s.replace(/^[,.;:!?¡¿"']+|[,.;:!?¡¿"']+$/g, "");
}

function normPalabraVoz(s: string): string {
  const limpio = limpiarPuntuacionBordeVoz(s);
  let out = "";
  for (const ch of limpio) out += plegarCharEsVoz(ch);
  return out;
}

function normalizarFraseVoz(s: string): string {
  let out = "";
  for (const ch of s) {
    out += /[\p{L}\p{N}-]/u.test(ch) ? plegarCharEsVoz(ch) : " ";
  }
  return out.trim().replace(/\s+/g, " ");
}

function esMuletillaVocalVoz(w: string): boolean {
  if (w.length < 2) return false;
  return /^(m+|e+h+|u+m+|u+h+|a+h+|h+m+)$/.test(w);
}

function detectarMarcadorVoz(tokens: readonly string[], i: number): { readonly reset: boolean; readonly salto: number } | null {
  const w1 = normPalabraVoz(tokens[i]!);
  if (
    i + 2 < tokens.length &&
    w1 === "empecemos" &&
    normPalabraVoz(tokens[i + 1]!) === "de" &&
    normPalabraVoz(tokens[i + 2]!) === "nuevo"
  ) {
    return { reset: true, salto: 3 };
  }
  if (i + 1 < tokens.length) {
    const par = `${w1}|${normPalabraVoz(tokens[i + 1]!)}`;
    if (MARCADORES_RESET_VOZ.has(par)) return { reset: true, salto: 2 };
    if (MARCADORES_CORR_VOZ.has(par)) return { reset: false, salto: 2 };
  }
  const delimitado = i > 0 && (tokens[i]!.endsWith(",") || tokens[i - 1]!.endsWith(","));
  if (delimitado && (w1 === "perdon" || w1 === "digo" || w1 === "sorry")) {
    return { reset: false, salto: 1 };
  }
  return null;
}

function colapsarTartamudeosVoz(
  tokens: readonly string[],
  estado: { muletillas: number; descartados: string[] },
): string[] {
  const out: string[] = [];
  for (const tk of tokens) {
    const w = normPalabraVoz(tk);
    if (w.length > 0 && /[\p{L}\p{N}]/u.test(tk) && out.length > 0) {
      const prev = out[out.length - 1]!;
      if (!prev.endsWith(",") && !prev.endsWith(".") && normPalabraVoz(prev) === w) {
        estado.muletillas += 1;
        estado.descartados.push(limpiarPuntuacionBordeVoz(tk));
        continue;
      }
    }
    out.push(tk);
  }
  return out;
}

export function validarEntradaPurificarVoz(
  entrada: EntradaPurificarVozRust,
):
  | { readonly ok: true; readonly datos: { readonly transcripcionCruda: string; readonly idioma: IdiomaVozEntradaRust } }
  | { readonly ok: false; readonly error: string } {
  if (!entrada || typeof entrada !== "object" || typeof entrada.transcripcionCruda !== "string") {
    return { ok: false, error: "transcripcionCruda requerido (string)" };
  }
  if (Buffer.byteLength(entrada.transcripcionCruda, "utf8") > MAX_BYTES_VOZ_RUST) {
    return { ok: false, error: `transcripcionCruda excede limite de ${MAX_BYTES_VOZ_RUST} bytes` };
  }
  if (RE_CTRL_ESTRICTO_VOZ.test(entrada.transcripcionCruda)) {
    return { ok: false, error: "transcripcionCruda contiene bytes de control o bidi/ZWSP prohibidos" };
  }
  if (contieneRutaPrivadaVoz(entrada.transcripcionCruda)) {
    return { ok: false, error: "ruta privada prohibida en transcripcionCruda" };
  }
  if (entrada.transcripcionCruda.trim().length === 0) {
    return { ok: false, error: "transcripcionCruda vacia o solo espacios" };
  }
  let idioma: IdiomaVozEntradaRust = "auto";
  if (entrada.idioma !== undefined) {
    if (
      typeof entrada.idioma !== "string" ||
      tieneControlOEspacioEsfuerzo(entrada.idioma) ||
      (entrada.idioma !== "es" && entrada.idioma !== "en" && entrada.idioma !== "auto")
    ) {
      return { ok: false, error: "idioma invalido (valores validos: es, en, auto)" };
    }
    idioma = entrada.idioma;
  }
  return { ok: true, datos: { transcripcionCruda: entrada.transcripcionCruda, idioma } };
}

export function construirErrorPurificarVozRust(
  error: string,
  motor: "rust-nativo" | "respaldo-ts",
  duracionUs: number,
): ResultadoPurificarVozRust {
  return {
    ok: false,
    error,
    motor,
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
    duracionUs: Math.max(0, Math.round(duracionUs)),
  };
}

export function purificarIntencionVozTs(entrada: EntradaPurificarVozRust): ResultadoPurificarVozRust {
  const t0 = Number(process.hrtime.bigint() / 1_000n);
  const valid = validarEntradaPurificarVoz(entrada);
  if (!valid.ok) {
    return construirErrorPurificarVozRust(
      valid.error,
      "respaldo-ts",
      Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0),
    );
  }
  const { transcripcionCruda, idioma } = valid.datos;
  const crudos = transcripcionCruda.trim().split(/\s+/);

  let idiomaDetectado: IdiomaVozDetectadoRust = idioma === "en" ? "en" : "es";
  if (idioma === "auto") {
    let es = /[áéíóúñÁÉÍÓÚÑ¿¡]/.test(transcripcionCruda) ? 1 : 0;
    let en = 0;
    for (const tk of crudos) {
      const w = normPalabraVoz(tk);
      if (ES_PALABRAS_VOZ.has(w)) es += 1;
      if (EN_PALABRAS_VOZ.has(w)) en += 1;
    }
    idiomaDetectado = en > es ? "en" : "es";
  }

  const estado = { muletillas: 0, descartados: [] as string[] };
  const sinMulRaw: string[] = [];
  for (let i = 0; i < crudos.length; ) {
    const w1 = normPalabraVoz(crudos[i]!);
    if (i + 1 < crudos.length && MULETILLAS_PARES_VOZ.has(`${w1}|${normPalabraVoz(crudos[i + 1]!)}`)) {
      estado.muletillas += 1;
      estado.descartados.push(`${limpiarPuntuacionBordeVoz(crudos[i]!)} ${limpiarPuntuacionBordeVoz(crudos[i + 1]!)}`);
      i += 2;
      continue;
    }
    const comaOIni =
      i === 0 || crudos[i]!.endsWith(",") || crudos[i]!.endsWith("...") || (i > 0 && crudos[i - 1]!.endsWith(","));
    const mulCtx = (w1 === "este" || w1 === "digamos" || w1 === "like") && comaOIni;
    if (esMuletillaVocalVoz(w1) || MULETILLAS_SIMPLES_VOZ.has(w1) || mulCtx) {
      estado.muletillas += 1;
      estado.descartados.push(limpiarPuntuacionBordeVoz(crudos[i]!));
      i += 1;
      continue;
    }
    sinMulRaw.push(crudos[i]!);
    i += 1;
  }
  const sinMul = colapsarTartamudeosVoz(sinMulRaw, estado);

  let autocorrecciones = 0;
  const acc: string[] = [];
  for (let i = 0; i < sinMul.length; ) {
    const m = detectarMarcadorVoz(sinMul, i);
    if (!m) {
      acc.push(sinMul[i]!);
      i += 1;
      continue;
    }
    const inicioCorr = i + m.salto;
    let finCorr = inicioCorr;
    while (finCorr < sinMul.length && detectarMarcadorVoz(sinMul, finCorr) === null) finCorr += 1;
    const corr = sinMul.slice(inicioCorr, finCorr);
    if (corr.length >= 2) {
      const c0 = normPalabraVoz(corr[0]!);
      if (c0 === "mejor" || c0 === "actually" || c0 === "rather") corr.shift();
    }
    if (corr.length === 0) {
      i = finCorr;
      continue;
    }
    autocorrecciones += 1;
    if (acc.length > 0) acc[acc.length - 1] = acc[acc.length - 1]!.replace(/[,;]+$/, "");
    if (m.reset || acc.length === 0) {
      if (acc.length > 0) {
        estado.descartados.push(acc.join(" "));
        acc.length = 0;
      }
      acc.push(...corr);
    } else {
      const primera = normPalabraVoz(corr[0]!);
      const ultima = normPalabraVoz(corr[corr.length - 1]!);
      const buscarUlt = (pred: (t: string) => boolean): number => {
        for (let k = acc.length - 1; k >= 0; k -= 1) if (pred(acc[k]!)) return k;
        return -1;
      };
      if (VERBOS_REINICIO_VOZ.has(primera)) {
        estado.descartados.push(acc.join(" "));
        acc.length = 0;
        acc.push(...corr);
      } else {
        const posAncla = buscarUlt((t) => normPalabraVoz(t) === primera);
        const posCola = corr.length >= 2 ? buscarUlt((t) => normPalabraVoz(t) === ultima) : -1;
        const posNum = /^[0-9]+$/.test(primera) ? buscarUlt((t) => /^[0-9]+$/.test(normPalabraVoz(t))) : -1;
        if (posAncla >= 0) {
          estado.descartados.push(acc.slice(posAncla).join(" "));
          acc.length = posAncla;
          acc.push(...corr);
        } else if (posCola >= 0) {
          const corte = Math.max(0, posCola + 1 - corr.length);
          estado.descartados.push(acc.slice(corte).join(" "));
          acc.length = corte;
          acc.push(...corr);
        } else if (posNum >= 0) {
          estado.descartados.push(acc.slice(posNum).join(" "));
          acc.length = posNum;
          acc.push(...corr);
        } else {
          const borrado = acc.pop();
          if (borrado !== undefined) estado.descartados.push(limpiarPuntuacionBordeVoz(borrado));
          acc.push(...corr);
        }
      }
    }
    i = finCorr;
  }

  const finales = colapsarTartamudeosVoz(acc, estado);
  const limpios: string[] = [];
  for (const tk of finales) {
    const t = tk.trim();
    if (t.length === 0 || t === "," || t === ";") continue;
    const s = limpios.length === 0 ? t.replace(/^[,;:]+/, "") : t;
    if (s.length > 0) limpios.push(s);
  }
  if (limpios.length === 0) {
    return construirErrorPurificarVozRust(
      "transcripcion solo contiene muletillas sin intencion util",
      "respaldo-ts",
      Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0),
    );
  }
  limpios[limpios.length - 1] = limpios[limpios.length - 1]!.replace(/[,;]+$/, "");
  const unido = limpios.join(" ");
  let cap = false;
  let textoLimpio = "";
  for (const ch of unido) {
    if (!cap && /\p{L}/u.test(ch)) {
      textoLimpio += ch.toUpperCase();
      cap = true;
    } else {
      textoLimpio += ch;
    }
  }
  textoLimpio = textoLimpio.trimEnd();
  if (!/[.?!]$/.test(textoLimpio)) textoLimpio += ".";

  const normFinal = normalizarFraseVoz(textoLimpio);
  const pad = ` ${normFinal} `;
  const tiene = (pats: readonly string[]): boolean => pats.some((p) => pad.includes(p));

  let intencion: IntencionVozRust = "consulta";
  if (tiene([" ramifica", " bifurca", " branch", " fork "])) {
    intencion = "ramificar";
  } else if (
    tiene([
      " cambiar modelo ", " cambia modelo ", " cambiar de modelo ", " cambia a claude",
      " cambia a gemini", " cambia a gpt", " cambia a opus", " cambia a sonnet", " cambia a o3",
      " cambia a grok", " cambia a deepseek", " usa claude", " usa gemini", " usa gpt",
      " switch model", " switch to ", " use claude", " use gemini", " use gpt",
    ])
  ) {
    intencion = "cambiar-modelo";
  } else if (
    tiene([
      " automatiza", " programar tarea", " programa una tarea", " cada dia ", " cada lunes",
      " todos los dias", " cron ", " rutina ", " automate", " schedule ", " every day", " workflow ",
    ])
  ) {
    intencion = "automatizar";
  } else if (
    tiene([
      " edita ", " editar ", " modifica ", " modificar ", " cambia el color", " actualiza el ",
      " actualiza la ", " agrega una columna", " anade una columna", " edit the ", " update the ",
      " modify the ", " change the color", " editar artefacto", " edit artifact",
    ])
  ) {
    intencion = "editar-artefacto";
  } else if (
    (tiene([
      " crea ", " creame ", " crear ", " haz ", " hazme ", " genera ", " generame ", " disena ",
      " construye ", " dibuja ", " create ", " make ", " build ", " generate ", " design ", " draw ",
    ]) &&
      tiene([
        " tabla", " dashboard", " panel", " calculadora", " simulador", " grafico", " diagrama",
        " svg", " app", " aplicacion", " pagina", " html", " componente", " codigo", " informe",
        " reporte", " documento", " artefacto", " chart", " table", " calculator", " simulator",
        " diagram", " artifact", " report", " page", " widget",
      ])) ||
    tiene([" artefacto", " calculadora", " diagrama svg"])
  ) {
    intencion = "crear-artefacto";
  } else if (tiene([" resume ", " resumir ", " resumen ", " sintetiza", " summarize", " summary", " tldr"])) {
    intencion = "resumir";
  }

  let motivoSeguridad: string | null = null;
  const reglasIrrev: readonly [string, readonly string[]][] = [
    [
      "borrado-destructivo",
      [
        " borrar produccion", " borra produccion", " borrar la produccion", " borra la produccion",
        " elimina produccion", " eliminar produccion", " elimina la produccion", " eliminar la produccion",
        " borrar base de datos", " borra base de datos", " borra la base de datos",
        " eliminar base de datos", " elimina la base de datos", " drop table ", " drop database",
        " truncate table ", " rm -rf", " rm -fr", " delete production", " delete database", " wipe database",
        " destroy production", " borrar todos los datos", " borra todos los datos",
        " elimina todos los datos", " eliminar todos los datos", " eliminar todos los registros",
      ],
    ],
    [
      "operacion-financiera",
      [
        " pagar ", " paga la ", " paga la factura", " realizar pago", " efectuar pago",
        " transferir dinero", " transfiere dinero", " hacer transferencia", " haz una transferencia",
        " transferencia bancaria", " transfer money", " wire transfer", " send payment",
        " pay invoice", " charge card", " cobrar tarjeta",
      ],
    ],
    [
      "envio-o-despliegue-masivo",
      [
        " correo masivo", " correos masivos", " mass email", " email all customers",
        " enviar a todos los clientes", " publicar en produccion", " deploy to production",
        " desplegar a produccion", " push --force", " git push -f ", " push -f ", " force push",
      ],
    ],
  ];
  for (const [regla, pats] of reglasIrrev) {
    if (tiene(pats)) {
      motivoSeguridad = `Accion irreversible detectada (${regla}): requiere confirmacion humana explicita antes de ejecutar`;
      break;
    }
  }

  const accionIrreversible = motivoSeguridad !== null;
  const motivoStr = motivoSeguridad ?? "";
  let cargaSha = `esme-voz-r35\0${idiomaDetectado}\0${Buffer.byteLength(textoLimpio, "utf8")}:${textoLimpio}\0${estado.muletillas}\0${autocorrecciones}\0${intencion}\0${accionIrreversible ? 1 : 0}\0${accionIrreversible ? 1 : 0}\0${Buffer.byteLength(motivoStr, "utf8")}:${motivoStr}\0${estado.descartados.length}`;
  for (const seg of estado.descartados) {
    cargaSha += `\0${Buffer.byteLength(seg, "utf8")}:${seg}`;
  }
  const sha256 = createHash("sha256").update(cargaSha, "utf8").digest("hex");

  return {
    ok: true,
    motor: "respaldo-ts",
    idiomaDetectado,
    textoLimpio,
    muletillasEliminadas: estado.muletillas,
    autocorreccionesAplicadas: autocorrecciones,
    segmentosDescartados: estado.descartados,
    intencion,
    accionIrreversibleDetectada: accionIrreversible,
    requiereConfirmacionHumana: accionIrreversible,
    motivoSeguridad,
    sha256,
    duracionUs: Math.max(1, Number(process.hrtime.bigint() / 1_000n) - t0),
  };
}

export function parsearRespuestaPurificarVozRust(
  resp: Record<string, unknown>,
  duracionFallbackUs: number,
): ResultadoPurificarVozRust | null {
  if (
    resp.ok !== true ||
    (resp.idiomaDetectado !== "es" && resp.idiomaDetectado !== "en") ||
    typeof resp.textoLimpio !== "string" ||
    typeof resp.intencion !== "string" ||
    !INTENCIONES_VOZ_SET.has(resp.intencion) ||
    typeof resp.sha256 !== "string"
  ) {
    return null;
  }
  const durRaw = typeof resp.duracionUs === "number" ? resp.duracionUs : resp.latenciaUs;
  const duracionUs =
    typeof durRaw === "number" && Number.isFinite(durRaw)
      ? Math.max(0, Math.round(durRaw))
      : Math.max(1, Math.round(duracionFallbackUs));
  return {
    ok: true,
    motor: "rust-nativo",
    idiomaDetectado: resp.idiomaDetectado,
    textoLimpio: resp.textoLimpio,
    muletillasEliminadas: Math.max(0, Math.floor(Number(resp.muletillasEliminadas) || 0)),
    autocorreccionesAplicadas: Math.max(0, Math.floor(Number(resp.autocorreccionesAplicadas) || 0)),
    segmentosDescartados: Array.isArray(resp.segmentosDescartados)
      ? resp.segmentosDescartados.filter((s): s is string => typeof s === "string")
      : [],
    intencion: resp.intencion as IntencionVozRust,
    accionIrreversibleDetectada: Boolean(resp.accionIrreversibleDetectada),
    requiereConfirmacionHumana: Boolean(resp.requiereConfirmacionHumana),
    motivoSeguridad: typeof resp.motivoSeguridad === "string" ? resp.motivoSeguridad : null,
    sha256: resp.sha256,
    duracionUs,
  };
}

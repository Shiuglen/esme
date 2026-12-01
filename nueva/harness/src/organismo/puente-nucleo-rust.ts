// Ronda 28 (v3.28.0) — Puente Nativo Node -> Rust (`esme-nucleo-rs`) con Respaldo Determinista TS.
// Garantías fail-closed:
//  - Invoca el binario `nueva/nucleo-rust/target/release/esme-nucleo-rs` vía `execFile` con `shell: false`,
//    entorno mínimo limpio (cero variables secretas heredadas), `timeout <= 2500 ms` y `maxBuffer <= 2 MiB`.
//  - Valida la ruta canónica del binario: rechaza symlinks, directorios temporales (`/tmp`, `/var/tmp`, `/dev/shm`),
//    permisos world-writable y propietarios no fiables; sanea cualquier ruta de usuario local -> `~`.
//  - Verifica vector NIST SHA-256 (`"abc"`) en `ping` antes de declarar `motorActivo: "rust-nativo"`.
//  - Si el binario aún no está compilado o falla/expira, degrada de forma 100 % transparente y determinista
//    a implementaciones equivalentes en TypeScript puro (`motorActivo: "ts-respaldo"`).

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sanearSalidaSinSecretos } from "./adaptador-openai-local.js";

export const VERSION_PUENTE_RUST_V3 = "3.28.0" as const;
export const SHA256_VECTOR_NIST_ABC =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" as const;
export const TIMEOUT_MIN_RUST_MS = 100;
export const TIMEOUT_DEFECTO_RUST_MS = 1_500;
export const TIMEOUT_MAX_RUST_MS = 2_500;
export const MAX_BUFFER_RUST_BYTES = 2 * 1024 * 1024;
export const MAX_NODOS_GRAFO_RUST = 400;

export type MotorActivoNucleoV3 = "rust-nativo" | "ts-respaldo";

export interface OpcionesPuenteRustV3 {
  readonly rutaBinario?: string;
  readonly timeoutMs?: number;
  readonly forzarRespaldoTs?: boolean;
  readonly forzarRefresco?: boolean;
}

export interface EstadoNucleoRustV3 {
  readonly ok: true;
  readonly version: string;
  readonly motorActivo: MotorActivoNucleoV3;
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
  readonly latenciaRustUs: number;
}

const CAPACIDADES_NUCLEO: readonly string[] = [
  "sha256",
  "buscar_hibrido",
  "mcts_evolucionar",
  "grafo_fuerzas",
  "auditar_codigo",
];

const DIR_MODULO_ACTUAL = path.dirname(fileURLToPath(import.meta.url));
const RUTA_BINARIO_DEFECTO = path.resolve(
  DIR_MODULO_ACTUAL,
  "../../../nucleo-rust/target/release/esme-nucleo-rs",
);

interface EntradaCacheDisponibilidad {
  readonly claveRuta: string;
  readonly expiraEnMs: number;
  readonly rutaReal: string | null;
  readonly estado: EstadoNucleoRustV3;
}

let cacheDisponibilidad: EntradaCacheDisponibilidad | null = null;
const TTL_CACHE_RUST_OK_MS = 15_000;
const TTL_CACHE_RUST_FALLBACK_MS = 2_500;

export function limpiarCacheNucleoRust(): void {
  cacheDisponibilidad = null;
}

function ahoraUs(): number {
  return Number(process.hrtime.bigint() / 1_000n);
}

function acotarTimeoutMs(valor: number | undefined): number {
  const base =
    typeof valor === "number" && Number.isFinite(valor) ? valor : TIMEOUT_DEFECTO_RUST_MS;
  return Math.max(TIMEOUT_MIN_RUST_MS, Math.min(TIMEOUT_MAX_RUST_MS, Math.floor(base)));
}

function sanearRutaBinarioPrivada(ruta: string | null): string | null {
  if (!ruta) return null;
  const home = os.homedir();
  let limpia = ruta;
  if (home && (limpia === home || limpia.startsWith(`${home}${path.sep}`))) {
    limpia = `~${limpia.slice(home.length)}`;
  }
  return limpia.replace(/(?:\/home|\/Users)\/[^/]+(?=\/|$)/g, "~");
}

function esRutaTemporalInsegura(ruta: string): boolean {
  const tmpSistema = path.resolve(os.tmpdir());
  return (
    ruta === "/tmp" ||
    ruta.startsWith("/tmp/") ||
    ruta === "/var/tmp" ||
    ruta.startsWith("/var/tmp/") ||
    ruta === "/dev/shm" ||
    ruta.startsWith("/dev/shm/") ||
    ruta === tmpSistema ||
    ruta.startsWith(`${tmpSistema}${path.sep}`)
  );
}

function validarRutaBinarioRustSegura(
  rutaCandidata: string,
): { readonly ok: true; readonly rutaReal: string } | { readonly ok: false; readonly motivo: string } {
  if (typeof rutaCandidata !== "string" || rutaCandidata.trim().length === 0) {
    return { ok: false, motivo: "Ruta de binario Rust vacía." };
  }
  if (/[\x00-\x1f\x7f]/.test(rutaCandidata)) {
    return { ok: false, motivo: "Ruta de binario Rust bloqueada por caracteres de control." };
  }
  const resuelta = path.resolve(rutaCandidata);
  if (path.basename(resuelta) !== "esme-nucleo-rs") {
    return { ok: false, motivo: "Nombre de binario Rust no autorizado (se exige 'esme-nucleo-rs')." };
  }
  if (esRutaTemporalInsegura(resuelta)) {
    return { ok: false, motivo: "Ruta de binario Rust bloqueada en directorio temporal inseguro." };
  }

  try {
    const lstatBin = lstatSync(resuelta);
    if (lstatBin.isSymbolicLink()) {
      return { ok: false, motivo: "Binario Rust rechazado por ser symlink." };
    }
    if (!lstatBin.isFile()) {
      return { ok: false, motivo: "El binario Rust no es un archivo regular." };
    }
    if ((lstatBin.mode & 0o111) === 0) {
      return { ok: false, motivo: "El binario Rust no tiene permisos de ejecución." };
    }
    if ((lstatBin.mode & 0o002) !== 0) {
      return { ok: false, motivo: "Binario Rust rechazado por permisos world-writable." };
    }
    if (typeof process.getuid === "function") {
      const uid = process.getuid();
      if (lstatBin.uid !== 0 && lstatBin.uid !== uid) {
        return { ok: false, motivo: "Propietario no fiable en el binario Rust." };
      }
    }

    // Verificar toda la cadena de ancestros hasta la raíz contra symlinks y permisos world-writable
    let cursor = path.dirname(resuelta);
    for (let nivel = 0; nivel < 64; nivel++) {
      const padre = path.dirname(cursor);
      const stDir = lstatSync(cursor);
      if (stDir.isSymbolicLink()) {
        return { ok: false, motivo: "Directorio ancestro del binario Rust es un symlink bloqueado." };
      }
      if ((stDir.mode & 0o002) !== 0) {
        return { ok: false, motivo: "Directorio ancestro del binario Rust es world-writable." };
      }
      if (padre === cursor) break;
      cursor = padre;
    }

    const real = realpathSync(resuelta);
    if (esRutaTemporalInsegura(real)) {
      return { ok: false, motivo: "Ruta real del binario Rust apunta a directorio temporal inseguro." };
    }
    return { ok: true, rutaReal: real };
  } catch {
    return { ok: false, motivo: "Binario esme-nucleo-rs no compilado o ausente en disco." };
  }
}

async function invocarComandoBinarioRust(
  rutaReal: string,
  cmd: string,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<Record<string, unknown> | null> {
  const linea = JSON.stringify({ cmd, payload });
  if (Buffer.byteLength(linea, "utf8") >= MAX_BUFFER_RUST_BYTES - 64) {
    return null;
  }

  return await new Promise<Record<string, unknown> | null>((resolve) => {
    let finalizado = false;
    const cerrar = (valor: Record<string, unknown> | null) => {
      if (finalizado) return;
      finalizado = true;
      resolve(valor);
    };

    try {
      const hijo = execFile(
        rutaReal,
        [],
        {
          timeout: timeoutMs,
          maxBuffer: MAX_BUFFER_RUST_BYTES,
          encoding: "utf8",
          windowsHide: true,
          env: {
            PATH: "/usr/bin:/bin",
            LANG: "C.UTF-8",
          },
        },
        (err, stdout) => {
          if (err) {
            cerrar(null);
            return;
          }
          const primeraLinea = String(stdout ?? "")
            .trim()
            .split(/\r?\n/)[0]
            ?.trim();
          if (!primeraLinea) {
            cerrar(null);
            return;
          }
          try {
            const parsed = JSON.parse(primeraLinea) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              const obj = parsed as Record<string, unknown>;
              cerrar(obj.ok === true ? obj : null);
              return;
            }
          } catch {
            // salida JSON inválida -> fallback TS
          }
          cerrar(null);
        },
      );

      hijo.on("error", () => cerrar(null));
      if (hijo.stdin) {
        hijo.stdin.on("error", () => {
          // evitar EPIPE no capturado si el proceso cierra pronto
        });
        hijo.stdin.end(`${linea}\n`, "utf8");
      } else {
        cerrar(null);
      }
    } catch {
      cerrar(null);
    }
  });
}

async function resolverRutaRustLista(
  opts: OpcionesPuenteRustV3,
): Promise<{ readonly rutaReal: string | null; readonly estado: EstadoNucleoRustV3 }> {
  const rutaObjetivo = opts.rutaBinario ? path.resolve(opts.rutaBinario) : RUTA_BINARIO_DEFECTO;
  const ahoraMs = Date.now();

  if (opts.forzarRespaldoTs) {
    return {
      rutaReal: null,
      estado: {
        ok: true,
        version: VERSION_PUENTE_RUST_V3,
        motorActivo: "ts-respaldo",
        disponibleRust: false,
        binario: null,
        capacidades: CAPACIDADES_NUCLEO,
        sha256Prueba: SHA256_VECTOR_NIST_ABC,
        latenciaRustUs: 0,
        motivoFallback: "Respaldo determinista TS forzado explícitamente.",
      },
    };
  }

  if (
    !opts.forzarRefresco &&
    cacheDisponibilidad &&
    cacheDisponibilidad.claveRuta === rutaObjetivo &&
    cacheDisponibilidad.expiraEnMs > ahoraMs
  ) {
    return {
      rutaReal: cacheDisponibilidad.rutaReal,
      estado: cacheDisponibilidad.estado,
    };
  }

  const val = validarRutaBinarioRustSegura(rutaObjetivo);
  if (!val.ok) {
    const estadoFallback: EstadoNucleoRustV3 = {
      ok: true,
      version: VERSION_PUENTE_RUST_V3,
      motorActivo: "ts-respaldo",
      disponibleRust: false,
      binario: null,
      capacidades: CAPACIDADES_NUCLEO,
      sha256Prueba: SHA256_VECTOR_NIST_ABC,
      latenciaRustUs: 0,
      motivoFallback: val.motivo,
    };
    cacheDisponibilidad = {
      claveRuta: rutaObjetivo,
      expiraEnMs: ahoraMs + TTL_CACHE_RUST_FALLBACK_MS,
      rutaReal: null,
      estado: estadoFallback,
    };
    return { rutaReal: null, estado: estadoFallback };
  }

  const t0 = ahoraUs();
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const respPing = await invocarComandoBinarioRust(val.rutaReal, "ping", {}, timeoutMs);
  const latMedida = Math.max(1, ahoraUs() - t0);

  if (
    respPing &&
    respPing.ok === true &&
    respPing.motor === "esme-nucleo-rs" &&
    respPing.sha256Prueba === SHA256_VECTOR_NIST_ABC
  ) {
    const latUs =
      typeof respPing.latenciaUs === "number" && Number.isFinite(respPing.latenciaUs)
        ? Math.max(0, Math.round(respPing.latenciaUs))
        : latMedida;
    const capacidades = Array.isArray(respPing.capacidades)
      ? respPing.capacidades.filter((c): c is string => typeof c === "string")
      : CAPACIDADES_NUCLEO;
    const estadoOk: EstadoNucleoRustV3 = {
      ok: true,
      version: typeof respPing.version === "string" ? respPing.version : VERSION_PUENTE_RUST_V3,
      motorActivo: "rust-nativo",
      disponibleRust: true,
      binario: sanearRutaBinarioPrivada(val.rutaReal),
      capacidades,
      sha256Prueba: SHA256_VECTOR_NIST_ABC,
      latenciaRustUs: latUs,
    };
    cacheDisponibilidad = {
      claveRuta: rutaObjetivo,
      expiraEnMs: ahoraMs + TTL_CACHE_RUST_OK_MS,
      rutaReal: val.rutaReal,
      estado: estadoOk,
    };
    return { rutaReal: val.rutaReal, estado: estadoOk };
  }

  const estadoFallido: EstadoNucleoRustV3 = {
    ok: true,
    version: VERSION_PUENTE_RUST_V3,
    motorActivo: "ts-respaldo",
    disponibleRust: false,
    binario: null,
    capacidades: CAPACIDADES_NUCLEO,
    sha256Prueba: SHA256_VECTOR_NIST_ABC,
    latenciaRustUs: 0,
    motivoFallback: "El binario esme-nucleo-rs no respondió ping NIST válido; usando respaldo TS.",
  };
  cacheDisponibilidad = {
    claveRuta: rutaObjetivo,
    expiraEnMs: ahoraMs + TTL_CACHE_RUST_FALLBACK_MS,
    rutaReal: null,
    estado: estadoFallido,
  };
  return { rutaReal: null, estado: estadoFallido };
}

// ============================================================================
// IMPLEMENTACIONES DETERMINISTAS DE RESPALDO EN TYPESCRIPT (PARIDAD CON RUST)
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

function buscarHibridoRespaldoTs(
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

  // Document frequency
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

  // RRF (k = 60)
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

function evaluarMctsParetoRespaldoTs(entrada: SolicitudMctsParetoRustV3): {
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

  // Dominancia Pareto multiobjetivo:
  // A domina a B si A es >= en recompensa y robustez, <= en latenciaMs y costeUsd, y estrictamente mejor en al menos uno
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

  // Seleccionar para mutar los topK por UCB1 (priorizando frontera Pareto)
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

function calcularLayoutGrafoRespaldoTs(entrada: SolicitudLayoutGrafoRustV3): {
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

  // PRNG determinista Mulberry32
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

    // Repulsión acotada entre pares + separación mínima anti-solapamiento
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

    // Atracción por aristas ponderadas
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

    // Gravedad suave al centro y desplazamiento acotado por temperatura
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

  // Pasada final anti-solapamiento determinista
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

function auditarCodigoRespaldoTs(entrada: SolicitudAuditoriaCodigoRustV3): {
  readonly seguro: boolean;
  readonly hallazgos: readonly HallazgoAuditoriaRustV3[];
  readonly entropiaMaxima: number;
  readonly sha256: string;
} {
  const codigo = String(entrada.codigo ?? "");
  const sha256 = createHash("sha256").update(codigo, "utf8").digest("hex");
  const hallazgos: HallazgoAuditoriaRustV3[] = [];

  // 1. Entropía de Shannon para secretos (H > 4.2 en tokens >= 20 chars)
  let entropiaMaxima = 0;
  const tokens = codigo.match(/[A-Za-z0-9+/=_-]{20,}/g) ?? [];
  let alertaEntropia = false;
  for (const tok of tokens.slice(0, 200)) {
    // Evitar falsos positivos en identificadores snake_case normales sin mezcla de dígitos/mayúsculas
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

  // 2. Patrones conocidos de secretos (sin exponer jamás el valor encontrado)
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

  // 3. Sumideros peligrosos de ejecución / escape de sandbox
  const sumideros: readonly { readonly regla: string; readonly re: RegExp; readonly detalle: string }[] = [
    { regla: "sumidero-eval-exec", re: /\b(?:eval|exec)\s*\(/, detalle: "Uso de eval()/exec() bloqueado." },
    {
      regla: "sumidero-sistema",
      re: /\b(?:os\.system|os\.popen|subprocess|child_process|__import__)\b/,
      detalle: "Invocación peligrosa de sistema/subproceso o importación dinámica bloqueada.",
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

  // 4. SSRF (loopback / RFC1918 / link-local / DNS wildcard / IPv6 interno / IPv4-mapped)
  const reSsrf =
    /(?:https?:\/\/(?:127\.\d+\.\d+\.\d+|localhost|169\.254\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+|\[::1\]|\[(?:fc|fd)[0-9a-f]{2}:|\[fe80:)|::ffff:(?:169\.254\.|127\.|10\.|192\.168\.)|\b169\.254\.169\.254\b|(?:\.nip\.io|\.localtest\.me|\.sslip\.io|\.xip\.io)\b)/i;
  if (reSsrf.test(codigo)) {
    hallazgos.push({
      severidad: "alta",
      regla: "ssrf-destino-interno",
      detalle: "URL o destino interno/loopback/RFC1918/wildcard-DNS detectado en código.",
    });
  }

  // 5. Lectura directa de ficheros sensibles del host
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
// API PÚBLICA EXPORTADA DEL PUENTE RUST + RESPALDO DETERMINISTA TS
// ============================================================================

export async function verificarNucleoRust(
  opts: OpcionesPuenteRustV3 = {},
): Promise<EstadoNucleoRustV3> {
  const { estado } = await resolverRutaRustLista(opts);
  return estado;
}

export async function sha256Rust(
  texto: string,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoSha256RustV3> {
  const entradaStr = String(texto ?? "");
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal) {
    const t0 = ahoraUs();
    const resp = await invocarComandoBinarioRust(
      rutaReal,
      "sha256",
      { texto: entradaStr },
      timeoutMs,
    );
    if (resp && typeof resp.sha256 === "string" && /^[a-f0-9]{64}$/.test(resp.sha256)) {
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const hash = createHash("sha256").update(entradaStr, "utf8").digest("hex");
  return {
    ok: true,
    sha256: hash,
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function buscarHibridoRust(
  entrada: SolicitudBusquedaHibridaRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoBusquedaHibridaRustV3> {
  const consulta = String(entrada.consulta ?? "").slice(0, 2048);
  const docsLimpios = Array.isArray(entrada.documentos)
    ? entrada.documentos
        .filter((d): d is DocumentoBusquedaRustV3 => Boolean(d && typeof d.id === "string" && typeof d.texto === "string"))
        .slice(0, 1000)
        .map((d) => ({
          id: d.id,
          texto: d.texto.slice(0, 4096),
          peso: typeof d.peso === "number" && Number.isFinite(d.peso) && d.peso > 0 ? d.peso : 1.0,
        }))
    : [];
  const topK = Math.max(1, Math.min(100, Math.floor(entrada.topK ?? 10)));
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && docsLimpios.length > 0) {
    const t0 = ahoraUs();
    const resp = await invocarComandoBinarioRust(
      rutaReal,
      "buscar_hibrido",
      { consulta, documentos: docsLimpios, topK },
      timeoutMs,
    );
    if (resp && Array.isArray(resp.resultados)) {
      const resultados: ItemBusquedaHibridaRustV3[] = resp.resultados
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map((r) => ({
          id: String(r.id ?? ""),
          puntajeRrf: Number.isFinite(Number(r.puntajeRrf)) ? Number(r.puntajeRrf) : 0,
          bm25: Number.isFinite(Number(r.bm25)) ? Number(r.bm25) : 0,
          coseno: Number.isFinite(Number(r.coseno)) ? Number(r.coseno) : 0,
        }))
        .filter((r) => r.id.length > 0);
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        resultados,
        motorActivo: "rust-nativo",
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const resultados = buscarHibridoRespaldoTs({ consulta, documentos: docsLimpios, topK });
  return {
    ok: true,
    resultados,
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function evaluarMctsParetoRust(
  entrada: SolicitudMctsParetoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoMctsParetoRustV3> {
  const nodosLimpios = Array.isArray(entrada.nodos)
    ? entrada.nodos
        .filter((n): n is NodoMctsEntradaRustV3 => Boolean(n && typeof n.id === "string"))
        .slice(0, 512)
        .map((n) => ({
          id: n.id,
          padreId: typeof n.padreId === "string" ? n.padreId : null,
          generacion: Number.isFinite(n.generacion) ? Math.max(0, Math.floor(n.generacion)) : 0,
          visitas: Number.isFinite(n.visitas) ? Math.max(1, Math.floor(n.visitas)) : 1,
          recompensa: Number.isFinite(n.recompensa) ? n.recompensa : 0,
          robustez: Number.isFinite(n.robustez) ? n.robustez : 0,
          latenciaMs: Number.isFinite(n.latenciaMs) ? Math.max(0, n.latenciaMs) : 1,
          costeUsd: Number.isFinite(n.costeUsd) ? Math.max(0, n.costeUsd) : 0,
        }))
    : [];
  const constanteExploracion =
    typeof entrada.constanteExploracion === "number" &&
    Number.isFinite(entrada.constanteExploracion) &&
    entrada.constanteExploracion >= 0
      ? entrada.constanteExploracion
      : Math.SQRT2;
  const topK = Math.max(1, Math.min(64, Math.floor(entrada.topK ?? 3)));
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && nodosLimpios.length > 0) {
    const t0 = ahoraUs();
    const resp = await invocarComandoBinarioRust(
      rutaReal,
      "mcts_evolucionar",
      { nodos: nodosLimpios, constanteExploracion, topK },
      timeoutMs,
    );
    if (resp && Array.isArray(resp.ranking)) {
      const ranking: ItemRankingMctsRustV3[] = resp.ranking
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map((r) => ({
          id: String(r.id ?? ""),
          ucb1: Number.isFinite(Number(r.ucb1)) ? Number(r.ucb1) : 0,
          fitnessPareto: Number.isFinite(Number(r.fitnessPareto)) ? Number(r.fitnessPareto) : 0,
          dominado: Boolean(r.dominado),
          seleccionarParaMutar: Boolean(r.seleccionarParaMutar),
        }))
        .filter((r) => r.id.length > 0);
      const fronteraPareto: string[] = Array.isArray(resp.fronteraPareto)
        ? resp.fronteraPareto
            .map((item) =>
              typeof item === "string"
                ? item
                : item && typeof item === "object" && typeof (item as Record<string, unknown>).id === "string"
                  ? ((item as Record<string, unknown>).id as string)
                  : "",
            )
            .filter(Boolean)
        : ranking.filter((r) => !r.dominado).map((r) => r.id);
      const mejorId =
        typeof resp.mejorId === "string" && resp.mejorId.length > 0
          ? resp.mejorId
          : ranking[0]?.id ?? null;
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        fronteraPareto,
        ranking,
        mejorId,
        motorActivo: "rust-nativo",
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = evaluarMctsParetoRespaldoTs({
    nodos: nodosLimpios,
    constanteExploracion,
    topK,
  });
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function calcularLayoutGrafoRust(
  entrada: SolicitudLayoutGrafoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoLayoutGrafoRustV3> {
  const nodosLimpios = Array.isArray(entrada.nodos)
    ? entrada.nodos
        .filter((n): n is NodoGrafoEntradaRustV3 => Boolean(n && typeof n.id === "string"))
        .slice(0, MAX_NODOS_GRAFO_RUST)
        .map((n) => ({
          id: n.id,
          peso: typeof n.peso === "number" && Number.isFinite(n.peso) && n.peso > 0 ? n.peso : 1,
          grupo: typeof n.grupo === "string" ? n.grupo.slice(0, 64) : "general",
        }))
    : [];
  const aristasLimpias = Array.isArray(entrada.aristas)
    ? entrada.aristas
        .filter(
          (a): a is AristaGrafoEntradaRustV3 =>
            Boolean(a && typeof a.origen === "string" && typeof a.destino === "string"),
        )
        .slice(0, 2000)
        .map((a) => ({
          origen: a.origen,
          destino: a.destino,
          peso: typeof a.peso === "number" && Number.isFinite(a.peso) && a.peso > 0 ? a.peso : 1,
        }))
    : [];
  const ancho = Math.max(120, Math.min(4000, Math.floor(entrada.ancho ?? 800)));
  const alto = Math.max(120, Math.min(4000, Math.floor(entrada.alto ?? 520)));
  const iteraciones = Math.max(10, Math.min(200, Math.floor(entrada.iteraciones ?? 80)));
  const semilla = Number.isFinite(entrada.semilla) ? Math.floor(entrada.semilla!) : 42;
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && nodosLimpios.length > 0) {
    const t0 = ahoraUs();
    const resp = await invocarComandoBinarioRust(
      rutaReal,
      "grafo_fuerzas",
      {
        nodos: nodosLimpios,
        aristas: aristasLimpias,
        ancho,
        alto,
        iteraciones,
        semilla,
      },
      timeoutMs,
    );
    if (resp && Array.isArray(resp.posiciones)) {
      const posiciones: PosicionNodoGrafoRustV3[] = resp.posiciones
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
        .map((p) => ({
          id: String(p.id ?? ""),
          x: Number.isFinite(Number(p.x)) ? Number(p.x) : ancho / 2,
          y: Number.isFinite(Number(p.y)) ? Number(p.y) : alto / 2,
        }))
        .filter((p) => p.id.length > 0);
      if (posiciones.length === nodosLimpios.length) {
        const latUs =
          typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
            ? Math.max(0, Math.round(resp.latenciaUs))
            : Math.max(1, ahoraUs() - t0);
        return {
          ok: true,
          posiciones,
          energiaFinal: Number.isFinite(Number(resp.energiaFinal)) ? Number(resp.energiaFinal) : 0,
          motorActivo: "rust-nativo",
          latenciaRustUs: latUs,
        };
      }
    }
  }

  const t0 = ahoraUs();
  const res = calcularLayoutGrafoRespaldoTs({
    nodos: nodosLimpios,
    aristas: aristasLimpias,
    ancho,
    alto,
    iteraciones,
    semilla,
  });
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function auditarCodigoRust(
  entrada: SolicitudAuditoriaCodigoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoAuditoriaCodigoRustV3> {
  const codigo = String(entrada.codigo ?? "").slice(0, 128 * 1024);
  const lenguaje = typeof entrada.lenguaje === "string" ? entrada.lenguaje.slice(0, 32) : "python";
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal) {
    const t0 = ahoraUs();
    const resp = await invocarComandoBinarioRust(
      rutaReal,
      "auditar_codigo",
      { codigo, lenguaje },
      timeoutMs,
    );
    if (
      resp &&
      typeof resp.seguro === "boolean" &&
      Array.isArray(resp.hallazgos) &&
      typeof resp.sha256 === "string"
    ) {
      const hallazgos: HallazgoAuditoriaRustV3[] = resp.hallazgos
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
        .map((h) => {
          const sev = String(h.severidad ?? "alta").toLowerCase();
          const severidad: HallazgoAuditoriaRustV3["severidad"] =
            sev === "critica" || sev === "alta" || sev === "media" || sev === "baja"
              ? sev
              : "alta";
          return {
            severidad,
            regla: String(h.regla ?? "regla-rust").slice(0, 80),
            detalle: sanearSalidaSinSecretos(String(h.detalle ?? "").slice(0, 240)),
          };
        });
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        seguro: resp.seguro,
        hallazgos,
        entropiaMaxima: Number.isFinite(Number(resp.entropiaMaxima))
          ? Number(resp.entropiaMaxima)
          : 0,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = auditarCodigoRespaldoTs({ codigo, lenguaje });
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

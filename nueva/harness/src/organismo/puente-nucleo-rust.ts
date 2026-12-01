// Ronda 28-29 (v3.29.0) — Puente Nativo Node -> Rust (`esme-nucleo-rs`) con Daemon Persistente `--servidor`
// y Respaldo Determinista TS.
// Garantías fail-closed:
//  - Soporta modo daemon persistente `--servidor` (NDJSON sobre pipe con cola secuencial acotada <= 64,
//    reconexión automática ante caída, timeout estricto <= 2500 ms, `maxBuffer <= 2 MiB` y `cerrarDaemonNucleoRust()`),
//    con degradación transparente a one-shot `execFile` (`shell: false`, entorno mínimo sin secretos) y a
//    implementaciones deterministas en TypeScript puro (`motorActivo: "ts-respaldo"`).
//  - Valida toda la cadena canónica del binario: exige nombre `esme-nucleo-rs`, rechaza symlinks en binario o
//    cualquier ancestro hasta la raíz, rechaza directorios temporales (`/tmp`, `/var/tmp`, `/dev/shm`, `os.tmpdir()`),
//    world-writable y propietarios no fiables; sanea cualquier ruta de usuario local -> `~`.
//  - Verifica vector NIST SHA-256 (`"abc"`) y `motor === "esme-nucleo-rs"` en `ping` antes de declarar `"rust-nativo"`.

import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { sanearSalidaSinSecretos } from "./adaptador-openai-local.js";

export const VERSION_PUENTE_RUST_V3 = "3.30.0" as const;
export const SHA256_VECTOR_NIST_ABC =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" as const;
export const TIMEOUT_MIN_RUST_MS = 100;
export const TIMEOUT_DEFECTO_RUST_MS = 1_500;
export const TIMEOUT_MAX_RUST_MS = 2_500;
export const MAX_BUFFER_RUST_BYTES = 2 * 1024 * 1024;
export const MAX_NODOS_GRAFO_RUST = 400;
export const MAX_COLA_DAEMON_RUST = 64;
export const MAX_ARCHIVOS_GRAFO_CODIGO_RUST = 250;
export const MAX_BYTES_ARCHIVO_GRAFO_RUST = 128 * 1024;
export const MAX_ARCHIVOS_PARCHE_RUST = 32;
export const MAX_PARES_TELEMETRIA_UI_RUST = 64;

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

// ── Nuevos contratos R29 (`v3.29.0`) ─────────────────────────────────────────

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

// ── Nuevo contrato R30 (`v3.30.0`): Auditor Perceptual WCAG 2.1 + APCA-W3 ────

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

const CAPACIDADES_NUCLEO: readonly string[] = [
  "sha256",
  "buscar_hibrido",
  "mcts_evolucionar",
  "grafo_fuerzas",
  "auditar_codigo",
  "analizar_grafo_codigo",
  "aplicar_y_verificar_parche",
  "torneo_verificado",
  "calcular_telemetria_ui",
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
const TTL_INACTIVIDAD_DAEMON_MS = 20_000;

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

// ============================================================================
// DAEMON PERSISTENTE `--servidor` CON COLA ACOTADA, TIMEOUT Y RECONEXIÓN
// ============================================================================

interface SolicitudPendienteDaemon {
  readonly linea: string;
  readonly timeoutMs: number;
  readonly resolve: (valor: Record<string, unknown> | null) => void;
}

class GestorDaemonNucleoRust {
  private proceso: ChildProcess | null = null;
  private rutaActiva: string | null = null;
  private decoder = new StringDecoder("utf8");
  private bufferSalida = "";
  private bytesAcumulados = 0;
  private cola: SolicitudPendienteDaemon[] = [];
  private enVuelo: {
    readonly req: SolicitudPendienteDaemon;
    readonly timer: NodeJS.Timeout;
  } | null = null;
  private timerInactividad: NodeJS.Timeout | null = null;
  private solicitudesAtendidas = 0;
  private reconexiones = 0;
  private haIniciadoAntes = false;
  private hookSalidaRegistrado = false;

  private ajustarRefProceso(mantenerVivo: boolean): void {
    const p = this.proceso;
    if (!p) return;
    const refStream = (s: unknown) => {
      if (!s || typeof s !== "object") return;
      const fn = mantenerVivo
        ? (s as { ref?: () => void }).ref
        : (s as { unref?: () => void }).unref;
      if (typeof fn === "function") {
        try {
          fn.call(s);
        } catch {
          // ignorar
        }
      }
    };
    if (mantenerVivo) {
      try {
        p.ref();
      } catch {
        // ignorar
      }
    } else {
      try {
        p.unref();
      } catch {
        // ignorar
      }
    }
    refStream(p.stdin);
    refStream(p.stdout);
  }

  private programarApagadoPorInactividad(): void {
    if (this.timerInactividad) {
      clearTimeout(this.timerInactividad);
      this.timerInactividad = null;
    }
    if (!this.proceso || this.enVuelo || this.cola.length > 0) return;
    this.ajustarRefProceso(false);
    this.timerInactividad = setTimeout(() => {
      if (!this.enVuelo && this.cola.length === 0) {
        this.cerrar();
      }
    }, TTL_INACTIVIDAD_DAEMON_MS);
    this.timerInactividad.unref();
  }

  private cancelarApagadoPorInactividad(): void {
    if (this.timerInactividad) {
      clearTimeout(this.timerInactividad);
      this.timerInactividad = null;
    }
  }

  private arrancar(rutaReal: string): boolean {
    if (this.proceso && this.rutaActiva === rutaReal && this.proceso.exitCode === null && !this.proceso.killed) {
      return true;
    }
    if (this.proceso) {
      this.cerrarInterno(false);
    }
    if (this.haIniciadoAntes) {
      this.reconexiones += 1;
    }
    this.haIniciadoAntes = true;

    try {
      const hijo = spawn(rutaReal, ["--servidor"], {
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "C.UTF-8",
        },
      });
      if (!hijo.stdin || !hijo.stdout || typeof hijo.pid !== "number") {
        try {
          hijo.kill("SIGKILL");
        } catch {
          // ignorar
        }
        return false;
      }

      this.proceso = hijo;
      this.rutaActiva = rutaReal;
      this.decoder = new StringDecoder("utf8");
      this.bufferSalida = "";
      this.bytesAcumulados = 0;

      if (!this.hookSalidaRegistrado) {
        this.hookSalidaRegistrado = true;
        process.once("exit", () => {
          this.cerrar();
        });
      }

      hijo.stdin.on("error", () => {
        if (this.proceso === hijo) {
          this.manejarCaidaProceso(hijo);
        }
      });

      hijo.stdout.on("error", () => {
        if (this.proceso === hijo) {
          this.manejarCaidaProceso(hijo);
        }
      });

      hijo.stdout.on("data", (chunk: Buffer) => {
        if (this.proceso !== hijo) return;
        this.bytesAcumulados += chunk.byteLength;
        if (this.bytesAcumulados > MAX_BUFFER_RUST_BYTES) {
          this.manejarCaidaProceso(hijo);
          return;
        }
        this.bufferSalida += this.decoder.write(chunk);
        this.procesarLineasSalida();
      });

      hijo.on("error", () => {
        if (this.proceso === hijo) {
          this.manejarCaidaProceso(hijo);
        }
      });

      hijo.on("exit", () => {
        if (this.proceso === hijo) {
          this.manejarCaidaProceso(hijo);
        }
      });

      return true;
    } catch {
      this.proceso = null;
      this.rutaActiva = null;
      return false;
    }
  }

  private manejarCaidaProceso(hijoCaido: ChildProcess): void {
    if (this.proceso === hijoCaido) {
      this.proceso = null;
      this.rutaActiva = null;
    }
    try {
      hijoCaido.stdout?.removeAllListeners();
      hijoCaido.stdin?.removeAllListeners();
      hijoCaido.removeAllListeners();
    } catch {
      // ignorar
    }
    try {
      if (hijoCaido.exitCode === null && !hijoCaido.killed) {
        hijoCaido.kill("SIGKILL");
      }
    } catch {
      // ignorar
    }
    this.cancelarApagadoPorInactividad();
    this.bufferSalida = "";
    this.bytesAcumulados = 0;

    if (this.enVuelo) {
      const actual = this.enVuelo;
      this.enVuelo = null;
      clearTimeout(actual.timer);
      actual.req.resolve(null);
    }

    // Drenar solicitudes pendientes para que puedan reconectar/reintentar sin colgarse jamás
    if (this.cola.length > 0) {
      const pendientes = this.cola.splice(0, this.cola.length);
      for (const req of pendientes) {
        req.resolve(null);
      }
    }
  }

  private procesarLineasSalida(): void {
    let idxNl = this.bufferSalida.indexOf("\n");
    while (idxNl !== -1) {
      const linea = this.bufferSalida.slice(0, idxNl).trim();
      this.bufferSalida = this.bufferSalida.slice(idxNl + 1);
      this.bytesAcumulados = Buffer.byteLength(this.bufferSalida, "utf8");

      if (!this.enVuelo) {
        // Salida no solicitada mientras está ocioso: desincronización de protocolo -> reiniciar daemon
        if (linea.length > 0 && this.proceso) {
          this.manejarCaidaProceso(this.proceso);
          return;
        }
        idxNl = this.bufferSalida.indexOf("\n");
        continue;
      }

      if (linea.length === 0) {
        idxNl = this.bufferSalida.indexOf("\n");
        continue;
      }

      let parsedObj: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(linea) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          parsedObj = parsed as Record<string, unknown>;
        }
      } catch {
        parsedObj = null;
      }

      if (!parsedObj) {
        // Línea corrupta en NDJSON: cortar y reiniciar daemon para evitar desfase entre solicitudes
        if (this.proceso) {
          this.manejarCaidaProceso(this.proceso);
        } else {
          const actual = this.enVuelo;
          this.enVuelo = null;
          clearTimeout(actual.timer);
          actual.req.resolve(null);
        }
        return;
      }

      const actual = this.enVuelo;
      this.enVuelo = null;
      clearTimeout(actual.timer);
      this.solicitudesAtendidas += 1;
      actual.req.resolve(parsedObj);
      this.despacharSiguiente();
      idxNl = this.bufferSalida.indexOf("\n");
    }
  }

  private despacharSiguiente(): void {
    if (this.enVuelo) return;
    const siguiente = this.cola.shift();
    if (!siguiente) {
      this.programarApagadoPorInactividad();
      return;
    }

    const p = this.proceso;
    if (!p || !p.stdin || p.exitCode !== null || p.killed) {
      siguiente.resolve(null);
      this.despacharSiguiente();
      return;
    }

    this.cancelarApagadoPorInactividad();
    this.ajustarRefProceso(true);

    const timer = setTimeout(() => {
      if (this.enVuelo && this.enVuelo.req === siguiente) {
        if (this.proceso) {
          this.manejarCaidaProceso(this.proceso);
        }
      }
    }, siguiente.timeoutMs);

    this.enVuelo = { req: siguiente, timer };

    try {
      p.stdin.write(`${siguiente.linea}\n`, "utf8", (err) => {
        if (err && this.proceso === p) {
          this.manejarCaidaProceso(p);
        }
      });
    } catch {
      if (this.proceso === p) {
        this.manejarCaidaProceso(p);
      }
    }
  }

  private enviarUnaVez(
    rutaReal: string,
    linea: string,
    timeoutMs: number,
  ): Promise<Record<string, unknown> | null> {
    if (this.cola.length >= MAX_COLA_DAEMON_RUST) {
      return Promise.resolve(null);
    }
    if (!this.arrancar(rutaReal)) {
      return Promise.resolve(null);
    }
    return new Promise<Record<string, unknown> | null>((resolve) => {
      this.cola.push({ linea, timeoutMs, resolve });
      this.despacharSiguiente();
    });
  }

  async enviarConReconexion(
    rutaReal: string,
    cmd: string,
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown> | null> {
    const linea = JSON.stringify({ cmd, payload });
    if (Buffer.byteLength(linea, "utf8") >= MAX_BUFFER_RUST_BYTES - 64) {
      return null;
    }
    const primero = await this.enviarUnaVez(rutaReal, linea, timeoutMs);
    if (primero !== null) {
      return primero;
    }
    // Reconexión automática ante caída inesperada del proceso persistente
    const segundo = await this.enviarUnaVez(rutaReal, linea, timeoutMs);
    return segundo;
  }

  obtenerEstado(): EstadoDaemonNucleoRustV3 {
    const vivo = Boolean(
      this.proceso && this.proceso.exitCode === null && !this.proceso.killed,
    );
    return {
      activo: vivo,
      pid: vivo && typeof this.proceso?.pid === "number" ? this.proceso.pid : null,
      rutaBinario: sanearRutaBinarioPrivada(this.rutaActiva),
      solicitudesAtendidas: this.solicitudesAtendidas,
      reconexiones: this.reconexiones,
      enCola: this.cola.length + (this.enVuelo ? 1 : 0),
    };
  }

  private cerrarInterno(resetMetricas: boolean): void {
    this.cancelarApagadoPorInactividad();
    const p = this.proceso;
    this.proceso = null;
    this.rutaActiva = null;
    this.bufferSalida = "";
    this.bytesAcumulados = 0;

    if (this.enVuelo) {
      const actual = this.enVuelo;
      this.enVuelo = null;
      clearTimeout(actual.timer);
      actual.req.resolve(null);
    }
    if (this.cola.length > 0) {
      const pendientes = this.cola.splice(0, this.cola.length);
      for (const req of pendientes) {
        req.resolve(null);
      }
    }
    if (p) {
      try {
        p.stdout?.removeAllListeners();
        p.stdin?.removeAllListeners();
        p.removeAllListeners();
      } catch {
        // ignorar
      }
      try {
        p.stdin?.end();
      } catch {
        // ignorar
      }
      try {
        if (p.exitCode === null && !p.killed) {
          p.kill("SIGKILL");
        }
      } catch {
        // ignorar
      }
    }
    if (resetMetricas) {
      this.haIniciadoAntes = false;
    }
  }

  cerrar(): void {
    this.cerrarInterno(false);
  }
}

const daemonGlobalRust = new GestorDaemonNucleoRust();

export function cerrarDaemonNucleoRust(): void {
  daemonGlobalRust.cerrar();
}

export function obtenerEstadoDaemonNucleoRust(): EstadoDaemonNucleoRustV3 {
  return daemonGlobalRust.obtenerEstado();
}

async function invocarComandoOneShotRust(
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
              cerrar(parsed as Record<string, unknown>);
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

async function invocarComandoRust(
  rutaReal: string,
  cmd: string,
  payload: Record<string, unknown>,
  timeoutMs: number,
  usarDaemon = true,
): Promise<{ readonly resp: Record<string, unknown> | null; readonly modoConexion: ModoConexionNucleoV3 }> {
  if (usarDaemon) {
    const respDaemon = await daemonGlobalRust.enviarConReconexion(rutaReal, cmd, payload, timeoutMs);
    if (respDaemon !== null) {
      return { resp: respDaemon, modoConexion: "daemon-persistente" };
    }
  }
  const respOneShot = await invocarComandoOneShotRust(rutaReal, cmd, payload, timeoutMs);
  if (respOneShot !== null) {
    return { resp: respOneShot, modoConexion: "one-shot" };
  }
  return { resp: null, modoConexion: "ts-respaldo" };
}

async function resolverRutaRustLista(
  opts: OpcionesPuenteRustV3,
): Promise<{ readonly rutaReal: string | null; readonly estado: EstadoNucleoRustV3 }> {
  const rutaObjetivo = opts.rutaBinario ? path.resolve(opts.rutaBinario) : RUTA_BINARIO_DEFECTO;
  const ahoraMs = Date.now();
  const usarDaemon = opts.usarDaemon !== false;

  if (opts.forzarRespaldoTs) {
    return {
      rutaReal: null,
      estado: {
        ok: true,
        version: VERSION_PUENTE_RUST_V3,
        motorActivo: "ts-respaldo",
        modoConexion: "ts-respaldo",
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
      modoConexion: "ts-respaldo",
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
  const { resp: respPing, modoConexion } = await invocarComandoRust(
    val.rutaReal,
    "ping",
    {},
    timeoutMs,
    usarDaemon,
  );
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
      modoConexion,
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
    modoConexion: "ts-respaldo",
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

function auditarCodigoRespaldoTs(entrada: SolicitudAuditoriaCodigoRustV3): {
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

// ── Respaldos TS deterministas R29 (`v3.29.0`) ───────────────────────────────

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

  // Evitar variable sin usar si ruta influye en futuro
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
    // Módulos Python o Rust locales (`from utilidades import ...` -> `utilidades.py` o `dir/utilidades.py`)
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

function analizarGrafoCodigoRespaldoTs(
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

  // Detección determinista de ciclos vía DFS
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

  // Mapa de impacto transitivo (dependientes directos e indirectos de cada archivo)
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

function esRutaParcheProhibida(ruta: string): string | null {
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
    // LCS exacto acotado en memoria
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
    // Fallback O(N+M) por prefijo/sufijo común para archivos grandes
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

function aplicarYVerificarParcheRespaldoTs(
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

function evaluarTorneoVerificadoRespaldoTs(
  participantes: readonly ParticipanteTorneoEntradaRustV3[],
  comparaciones: readonly ComparacionTorneoEntradaRustV3[],
): Omit<ResultadoTorneoVerificadoRustV3, "ok" | "motorActivo" | "modoConexion" | "latenciaRustUs"> {
  if (participantes.length === 0) {
    const sha256 = createHash("sha256").update("torneo-vacio", "utf8").digest("hex");
    return { ganadorId: null, ranking: [], consensoPct: 0, sha256 };
  }

  // Fail-closed ante IDs duplicados: si cualquier copia es insegura, descalifica el ID completo
  const idsInseguros = new Set<string>(participantes.filter((p) => !p.seguro).map((p) => p.id));
  const esSeguroEfectivo = (p: ParticipanteTorneoEntradaRustV3): boolean =>
    p.seguro && !idsInseguros.has(p.id);
  const seguros = participantes.filter(esSeguroEfectivo);
  const elos = new Map<string, number>();
  for (const p of participantes) {
    elos.set(p.id, esSeguroEfectivo(p) ? 1500.0 : 900.0);
  }

  // Comparaciones efectivas: ignorar pesos negativos/cero/NaN; si no vienen explícitas, derivar por calidad + pruebas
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

  // Bradley-Terry / Elo iterativo convergente (6 rondas con K decreciente)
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

  // Frontera Pareto 3D (calidad ↑, costeUsd ↓, latenciaMs ↓) solo entre participantes seguros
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
// API PÚBLICA EXPORTADA DEL PUENTE RUST + DAEMON + RESPALDO DETERMINISTA TS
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
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "sha256",
      { texto: entradaStr },
      timeoutMs,
      usarDaemon,
    );
    if (
      resp &&
      resp.ok === true &&
      typeof resp.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(resp.sha256)
    ) {
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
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
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function buscarHibridoRust(
  entrada: SolicitudBusquedaHibridaRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoBusquedaHibridaRustV3> {
  const consulta = String(entrada?.consulta ?? "").slice(0, 2048);
  const docsLimpios = Array.isArray(entrada?.documentos)
    ? entrada.documentos
        .filter(
          (d): d is DocumentoBusquedaRustV3 =>
            Boolean(d && typeof d.id === "string" && typeof d.texto === "string"),
        )
        .slice(0, 1000)
        .map((d) => ({
          id: d.id,
          texto: d.texto.slice(0, 4096),
          peso: typeof d.peso === "number" && Number.isFinite(d.peso) && d.peso > 0 ? d.peso : 1.0,
        }))
    : [];
  const topK = Math.max(1, Math.min(100, Math.floor(entrada?.topK ?? 10)));
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && docsLimpios.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "buscar_hibrido",
      { consulta, documentos: docsLimpios, topK },
      timeoutMs,
      usarDaemon,
    );
    if (resp && resp.ok === true && Array.isArray(resp.resultados)) {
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
        modoConexion,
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
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function evaluarMctsParetoRust(
  entrada: SolicitudMctsParetoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoMctsParetoRustV3> {
  const nodosLimpios = Array.isArray(entrada?.nodos)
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
    typeof entrada?.constanteExploracion === "number" &&
    Number.isFinite(entrada.constanteExploracion) &&
    entrada.constanteExploracion >= 0
      ? entrada.constanteExploracion
      : Math.SQRT2;
  const topK = Math.max(1, Math.min(64, Math.floor(entrada?.topK ?? 3)));
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && nodosLimpios.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "mcts_evolucionar",
      { nodos: nodosLimpios, constanteExploracion, topK },
      timeoutMs,
      usarDaemon,
    );
    if (resp && resp.ok === true && Array.isArray(resp.ranking)) {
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
                : item &&
                    typeof item === "object" &&
                    typeof (item as Record<string, unknown>).id === "string"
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
        modoConexion,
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
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function calcularLayoutGrafoRust(
  entrada: SolicitudLayoutGrafoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoLayoutGrafoRustV3> {
  const nodosLimpios = Array.isArray(entrada?.nodos)
    ? entrada.nodos
        .filter((n): n is NodoGrafoEntradaRustV3 => Boolean(n && typeof n.id === "string"))
        .slice(0, MAX_NODOS_GRAFO_RUST)
        .map((n) => ({
          id: n.id,
          peso: typeof n.peso === "number" && Number.isFinite(n.peso) && n.peso > 0 ? n.peso : 1,
          grupo: typeof n.grupo === "string" ? n.grupo.slice(0, 64) : "general",
        }))
    : [];
  const aristasLimpias = Array.isArray(entrada?.aristas)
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
  const ancho = Math.max(120, Math.min(4000, Math.floor(entrada?.ancho ?? 800)));
  const alto = Math.max(120, Math.min(4000, Math.floor(entrada?.alto ?? 520)));
  const iteraciones = Math.max(10, Math.min(200, Math.floor(entrada?.iteraciones ?? 80)));
  const semilla = Number.isFinite(entrada?.semilla) ? Math.floor(entrada!.semilla!) : 42;
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && nodosLimpios.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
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
      usarDaemon,
    );
    if (resp && resp.ok === true && Array.isArray(resp.posiciones)) {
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
          modoConexion,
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
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function auditarCodigoRust(
  entrada: SolicitudAuditoriaCodigoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoAuditoriaCodigoRustV3> {
  const codigo = String(entrada?.codigo ?? "").slice(0, 128 * 1024);
  const lenguaje = typeof entrada?.lenguaje === "string" ? entrada.lenguaje.slice(0, 32) : "python";
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "auditar_codigo",
      { codigo, lenguaje },
      timeoutMs,
      usarDaemon,
    );
    if (
      resp &&
      resp.ok === true &&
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
        modoConexion,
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
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

// ── Nuevos Wrappers R29 (`v3.29.0`) ──────────────────────────────────────────

export async function analizarGrafoCodigoRust(
  entrada: SolicitudAnalizarGrafoCodigoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoAnalizarGrafoCodigoRustV3> {
  const archivosLimpios = Array.isArray(entrada?.archivos)
    ? entrada.archivos
        .filter(
          (a): a is ArchivoCodigoEntradaRustV3 =>
            Boolean(a && typeof a.ruta === "string" && typeof a.contenido === "string" && a.ruta.trim().length > 0),
        )
        .slice(0, MAX_ARCHIVOS_GRAFO_CODIGO_RUST)
        .map((a) => ({
          ruta: a.ruta.trim().slice(0, 260),
          contenido: a.contenido.slice(0, MAX_BYTES_ARCHIVO_GRAFO_RUST),
        }))
    : [];

  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && archivosLimpios.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "analizar_grafo_codigo",
      { archivos: archivosLimpios },
      timeoutMs,
      usarDaemon,
    );
    if (
      resp &&
      resp.ok === true &&
      Array.isArray(resp.archivos) &&
      Array.isArray(resp.aristas) &&
      Array.isArray(resp.hotspots) &&
      typeof resp.sha256 === "string"
    ) {
      const archivos: ArchivoAnalizadoGrafoRustV3[] = resp.archivos
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
        .map((a) => ({
          ruta: String(a.ruta ?? ""),
          lenguaje: String(a.lenguaje ?? "texto"),
          lineas: Number.isFinite(Number(a.lineas)) ? Math.max(0, Math.floor(Number(a.lineas))) : 0,
          simbolos: Array.isArray(a.simbolos)
            ? a.simbolos.filter((s): s is string => typeof s === "string").slice(0, 128)
            : [],
          imports: Array.isArray(a.imports)
            ? a.imports.filter((s): s is string => typeof s === "string").slice(0, 128)
            : [],
          complejidadCiclomatica: Number.isFinite(Number(a.complejidadCiclomatica))
            ? Math.max(1, Math.floor(Number(a.complejidadCiclomatica)))
            : 1,
        }))
        .filter((a) => a.ruta.length > 0);

      const aristas: AristaGrafoCodigoRustV3[] = resp.aristas
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((e) => ({ origen: String(e.origen ?? ""), destino: String(e.destino ?? "") }))
        .filter((e) => e.origen.length > 0 && e.destino.length > 0);

      const ciclos: (readonly string[])[] = Array.isArray(resp.ciclos)
        ? resp.ciclos
            .filter((c): c is unknown[] => Array.isArray(c))
            .map((c) => c.filter((s): s is string => typeof s === "string"))
            .filter((c) => c.length > 0)
        : [];

      const hotspots: HotspotCodigoRustV3[] = resp.hotspots
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
        .map((h) => ({
          ruta: String(h.ruta ?? ""),
          puntajeRiesgo: Number.isFinite(Number(h.puntajeRiesgo)) ? Number(h.puntajeRiesgo) : 0,
          motivo: sanearSalidaSinSecretos(String(h.motivo ?? "").slice(0, 220)),
        }))
        .filter((h) => h.ruta.length > 0);

      const impacto: Record<string, readonly string[]> = {};
      if (resp.impacto && typeof resp.impacto === "object" && !Array.isArray(resp.impacto)) {
        for (const [k, v] of Object.entries(resp.impacto as Record<string, unknown>)) {
          if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
          if (Array.isArray(v)) {
            impacto[k] = v.filter((s): s is string => typeof s === "string");
          }
        }
      }

      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);

      return {
        ok: true,
        archivos,
        aristas,
        ciclos,
        hotspots,
        impacto,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = analizarGrafoCodigoRespaldoTs(archivosLimpios);
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function aplicarYVerificarParcheRust(
  entrada: SolicitudParcheRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoParcheRustV3> {
  const archivosLimpios = Array.isArray(entrada?.archivos)
    ? entrada.archivos
        .filter(
          (a): a is ArchivoParcheEntradaRustV3 =>
            Boolean(
              a &&
                typeof a.ruta === "string" &&
                typeof a.contenidoOriginal === "string" &&
                typeof a.contenidoNuevo === "string",
            ),
        )
        .slice(0, MAX_ARCHIVOS_PARCHE_RUST)
        .map((a) => ({
          ruta: /[\x00-\x1f\x7f]/.test(a.ruta) ? a.ruta.slice(0, 260) : a.ruta.trim().slice(0, 260),
          contenidoOriginal: a.contenidoOriginal.slice(0, MAX_BYTES_ARCHIVO_GRAFO_RUST),
          contenidoNuevo: a.contenidoNuevo.slice(0, MAX_BYTES_ARCHIVO_GRAFO_RUST),
        }))
    : [];

  // Pre-guardia local de rutas prohibidas (fail-closed incluso antes de invocar Rust)
  for (const a of archivosLimpios) {
    if (esRutaParcheProhibida(a.ruta)) {
      const t0 = ahoraUs();
      const res = aplicarYVerificarParcheRespaldoTs(archivosLimpios);
      return {
        ...res,
        motorActivo: "ts-respaldo",
        modoConexion: "ts-respaldo",
        latenciaRustUs: Math.max(1, ahoraUs() - t0),
      };
    }
  }

  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && archivosLimpios.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "aplicar_y_verificar_parche",
      { archivos: archivosLimpios },
      timeoutMs,
      usarDaemon,
    );
    if (
      resp &&
      typeof resp.seguro === "boolean" &&
      Array.isArray(resp.archivos) &&
      typeof resp.manifiestoSha256 === "string"
    ) {
      const hallazgosSeguridad: HallazgoAuditoriaRustV3[] = Array.isArray(resp.hallazgosSeguridad)
        ? resp.hallazgosSeguridad
            .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
            .map((h) => {
              const sev = String(h.severidad ?? "alta").toLowerCase();
              const severidad: HallazgoAuditoriaRustV3["severidad"] =
                sev === "critica" || sev === "alta" || sev === "media" || sev === "baja"
                  ? sev
                  : "alta";
              return {
                severidad,
                regla: String(h.regla ?? "regla-parche").slice(0, 80),
                detalle: sanearSalidaSinSecretos(String(h.detalle ?? "").slice(0, 240)),
              };
            })
        : [];
      const archivos: ArchivoParcheVerificadoRustV3[] = resp.archivos
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
        .map((a) => ({
          ruta: String(a.ruta ?? ""),
          lineasAgregadas: Number.isFinite(Number(a.lineasAgregadas))
            ? Math.max(0, Math.floor(Number(a.lineasAgregadas)))
            : 0,
          lineasEliminadas: Number.isFinite(Number(a.lineasEliminadas))
            ? Math.max(0, Math.floor(Number(a.lineasEliminadas)))
            : 0,
          sha256Antes: String(a.sha256Antes ?? ""),
          sha256Despues: String(a.sha256Despues ?? ""),
          diffUnificado: sanearSalidaSinSecretos(String(a.diffUnificado ?? "")),
        }))
        .filter((a) => a.ruta.length > 0);
      const seguro = resp.seguro === true && hallazgosSeguridad.length === 0;
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: resp.ok === true && seguro,
        seguro,
        hallazgosSeguridad,
        archivos,
        totalAgregadas: Number.isFinite(Number(resp.totalAgregadas))
          ? Math.max(0, Math.floor(Number(resp.totalAgregadas)))
          : archivos.reduce((acc, a) => acc + a.lineasAgregadas, 0),
        totalEliminadas: Number.isFinite(Number(resp.totalEliminadas))
          ? Math.max(0, Math.floor(Number(resp.totalEliminadas)))
          : archivos.reduce((acc, a) => acc + a.lineasEliminadas, 0),
        manifiestoSha256: resp.manifiestoSha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = aplicarYVerificarParcheRespaldoTs(archivosLimpios);
  return {
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function evaluarTorneoVerificadoRust(
  entrada: SolicitudTorneoVerificadoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoTorneoVerificadoRustV3> {
  const participantes = Array.isArray(entrada?.participantes)
    ? entrada.participantes
        .filter(
          (p): p is ParticipanteTorneoEntradaRustV3 =>
            Boolean(p && typeof p.id === "string" && typeof p.casa === "string"),
        )
        .slice(0, 64)
        .map((p) => ({
          id: p.id.trim().slice(0, 80),
          casa: p.casa.trim().slice(0, 80),
          pruebasPasadas: Number.isFinite(p.pruebasPasadas) ? Math.max(0, Math.floor(p.pruebasPasadas)) : 0,
          pruebasTotales: Number.isFinite(p.pruebasTotales) ? Math.max(0, Math.floor(p.pruebasTotales)) : 0,
          calidad: Number.isFinite(p.calidad) ? Math.max(0, Math.min(1, p.calidad)) : 0,
          latenciaMs: Number.isFinite(p.latenciaMs) ? Math.max(0, p.latenciaMs) : 1,
          costeUsd: Number.isFinite(p.costeUsd) ? Math.max(0, p.costeUsd) : 0,
          seguro: Boolean(p.seguro),
        }))
        .filter((p) => p.id.length > 0)
    : [];

  const comparaciones = Array.isArray(entrada?.comparaciones)
    ? entrada.comparaciones
        .filter(
          (c): c is ComparacionTorneoEntradaRustV3 =>
            Boolean(
              c &&
                typeof c.ganadorId === "string" &&
                typeof c.perdedorId === "string" &&
                (c.peso === undefined ||
                  (typeof c.peso === "number" && Number.isFinite(c.peso) && c.peso > 0)),
            ),
        )
        .slice(0, 512)
        .map((c) => ({
          ganadorId: c.ganadorId.trim().slice(0, 80),
          perdedorId: c.perdedorId.trim().slice(0, 80),
          peso: typeof c.peso === "number" ? Math.min(5, c.peso) : 1,
        }))
    : [];

  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal } = await resolverRutaRustLista(opts);

  if (rutaReal && participantes.length > 0) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "torneo_verificado",
      { participantes, comparaciones },
      timeoutMs,
      usarDaemon,
    );
    if (resp && resp.ok === true && Array.isArray(resp.ranking) && typeof resp.sha256 === "string") {
      const ranking: RankingTorneoRustV3[] = resp.ranking
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map((r) => ({
          id: String(r.id ?? ""),
          casa: String(r.casa ?? ""),
          elo: Number.isFinite(Number(r.elo)) ? Number(r.elo) : 1500,
          wilsonInferior: Number.isFinite(Number(r.wilsonInferior)) ? Number(r.wilsonInferior) : 0,
          puntajePareto: Number.isFinite(Number(r.puntajePareto)) ? Number(r.puntajePareto) : 0,
          enFronteraPareto: Boolean(r.enFronteraPareto),
          descalificado: Boolean(r.descalificado),
        }))
        .filter((r) => r.id.length > 0);
      const ganadorId =
        typeof resp.ganadorId === "string" && resp.ganadorId.length > 0
          ? resp.ganadorId
          : ranking.find((r) => !r.descalificado)?.id ?? null;
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        ganadorId,
        ranking,
        consensoPct: Number.isFinite(Number(resp.consensoPct)) ? Number(resp.consensoPct) : 0,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = evaluarTorneoVerificadoRespaldoTs(participantes, comparaciones);
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

// ── Respaldo TS determinista + Wrapper R30: Auditor Perceptual WCAG 2.1 + APCA ─

const RE_HEX_COLOR_ESTRICTO = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const RE_CONTROL_CONTRASTE = /[\x00-\x1f\x7f]/;

function parsearHexColorSeguro(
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

function auditarContrasteUiRespaldoTs(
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

export async function auditarContrasteUiRust(
  entrada: SolicitudContrasteUiRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoContrasteUiRustV3> {
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal, estado } = await resolverRutaRustLista(opts);

  const construirErrorValidacion = (
    motivo: string,
    motor: MotorActivoNucleoV3 = estado.motorActivo,
    modo: ModoConexionNucleoV3 = estado.modoConexion,
    latUs = 1,
  ): ResultadoContrasteUiRustV3 => ({
    ok: false,
    pares: [],
    resultados: [],
    totalPares: 0,
    totalEvaluados: 0,
    totalAprobados: 0,
    aprobadosAa: 0,
    aprobadosAaa: 0,
    aprobadosApca: 0,
    tasaAprobacionPct: 0,
    sha256: createHash("sha256").update(`error-validacion:${motivo}`, "utf8").digest("hex"),
    motorActivo: motor,
    modoConexion: modo,
    latenciaRustUs: Math.max(1, latUs),
    error: sanearSalidaSinSecretos(motivo),
  });

  if (!entrada || !Array.isArray(entrada.pares) || entrada.pares.length === 0) {
    return construirErrorValidacion("Debes enviar entre 1 y 64 pares de contraste en `pares`.");
  }
  if (entrada.pares.length > MAX_PARES_TELEMETRIA_UI_RUST) {
    return construirErrorValidacion(
      `Número de pares (${entrada.pares.length}) excede el máximo permitido (${MAX_PARES_TELEMETRIA_UI_RUST}).`,
    );
  }

  // Validación estricta fail-closed SIN `.trim()` sobre `frente`/`fondo` para jamás enmascarar `\r\n`, `\t` o `\u0000`
  const paresLimpios: ParContrasteUiEntradaRustV3[] = [];
  for (let i = 0; i < entrada.pares.length; i++) {
    const p = entrada.pares[i];
    if (
      !p ||
      typeof p !== "object" ||
      Array.isArray(p) ||
      typeof p.id !== "string" ||
      typeof p.frente !== "string" ||
      typeof p.fondo !== "string"
    ) {
      return construirErrorValidacion(`Par en índice ${i} malformado (requiere id, frente y fondo).`);
    }
    if (RE_CONTROL_CONTRASTE.test(p.id) || p.id.trim().length === 0 || p.id.length > 80) {
      return construirErrorValidacion(
        `Identificador inválido en par ${i} (vacío, solo espacios, >80 chars o caracteres de control).`,
      );
    }
    if (RE_CONTROL_CONTRASTE.test(p.frente) || RE_CONTROL_CONTRASTE.test(p.fondo)) {
      return construirErrorValidacion(
        `Caracteres de control prohibidos en colores del par '${p.id.trim()}'.`,
      );
    }
    if (!RE_HEX_COLOR_ESTRICTO.test(p.frente) || !RE_HEX_COLOR_ESTRICTO.test(p.fondo)) {
      return construirErrorValidacion(
        `Formato de color hexadecimal inválido en par '${p.id.trim()}' (se exige estrictamente #RGB o #RRGGBB).`,
      );
    }
    paresLimpios.push({
      id: p.id.trim(),
      frente: p.frente,
      fondo: p.fondo,
      esGrande: Boolean(p.esGrande),
    });
  }

  if (rutaReal) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "calcular_telemetria_ui",
      { pares: paresLimpios },
      timeoutMs,
      usarDaemon,
    );
    // Si Rust rechazó explícitamente por validación (`ok === false`), devolver error SIN degradar a TS
    if (resp && resp.ok === false) {
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return construirErrorValidacion(
        typeof resp.error === "string" && resp.error.trim().length > 0
          ? resp.error.trim().slice(0, 220)
          : "Solicitud de contraste rechazada por núcleo Rust.",
        "rust-nativo",
        modoConexion,
        latUs,
      );
    }

    const listaCruda =
      resp && resp.ok === true
        ? Array.isArray(resp.resultados)
          ? resp.resultados
          : Array.isArray(resp.pares)
            ? resp.pares
            : null
        : null;
    if (resp && listaCruda && typeof resp.sha256 === "string") {
      const pares: ResultadoParContrasteUiRustV3[] = listaCruda
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
        .map((item) => {
          const apcaRaw =
            typeof item.apcaLc === "number"
              ? item.apcaLc
              : typeof item.puntajeApca === "number"
                ? item.puntajeApca
                : typeof item.lc === "number"
                  ? item.lc
                  : 0;
          const apcaConSignoRaw =
            typeof item.apcaLcConSigno === "number" && Number.isFinite(item.apcaLcConSigno)
              ? item.apcaLcConSigno
              : apcaRaw;
          const polRaw = String(item.polaridad ?? "");
          const polaridad: ResultadoParContrasteUiRustV3["polaridad"] =
            polRaw === "texto-claro-sobre-oscuro" || polRaw === "texto-oscuro-sobre-claro"
              ? polRaw
              : "neutra";
          const sugRaw =
            typeof item.sugerenciaFrente === "string" && item.sugerenciaFrente.trim().length > 0
              ? item.sugerenciaFrente.trim()
              : typeof item.sugerencia === "string" && item.sugerencia.trim().length > 0
                ? item.sugerencia.trim()
                : typeof item.colorSugerido === "string" && item.colorSugerido.trim().length > 0
                  ? item.colorSugerido.trim()
                  : null;
          const errRaw =
            typeof item.error === "string" && item.error.trim().length > 0
              ? item.error.trim().slice(0, 160)
              : undefined;
          const valido =
            typeof item.valido === "boolean" ? item.valido : errRaw === undefined;
          return {
            id: String(item.id ?? ""),
            frente: String(item.frente ?? ""),
            fondo: String(item.fondo ?? ""),
            esGrande: Boolean(item.esGrande),
            valido,
            luminanciaFrente: Number.isFinite(Number(item.luminanciaFrente))
              ? Number(item.luminanciaFrente)
              : 0,
            luminanciaFondo: Number.isFinite(Number(item.luminanciaFondo))
              ? Number(item.luminanciaFondo)
              : 0,
            ratioWcag: Number.isFinite(Number(item.ratioWcag)) ? Number(item.ratioWcag) : 1,
            apcaLc: Number.isFinite(apcaRaw) ? Math.round(Math.abs(apcaRaw) * 100) / 100 : 0,
            apcaLcConSigno: Number.isFinite(apcaConSignoRaw)
              ? Math.round(apcaConSignoRaw * 100) / 100
              : 0,
            polaridad,
            aprobadoAa: Boolean(item.aprobadoAa),
            aprobadoAaa: Boolean(item.aprobadoAaa),
            aprobadoApca: Boolean(item.aprobadoApca),
            sugerenciaFrente: sugRaw,
            sugerencia: sugRaw,
            ...(errRaw ? { error: errRaw } : {}),
          };
        })
        .filter((p) => p.id.length > 0);

      const totalEvaluados = pares.length;
      const aprobadosAa = Number.isFinite(Number(resp.aprobadosAa))
        ? Math.floor(Number(resp.aprobadosAa))
        : pares.filter((p) => p.valido && p.aprobadoAa).length;
      const aprobadosAaa = Number.isFinite(Number(resp.aprobadosAaa))
        ? Math.floor(Number(resp.aprobadosAaa))
        : pares.filter((p) => p.valido && p.aprobadoAaa).length;
      const aprobadosApca = Number.isFinite(Number(resp.aprobadosApca))
        ? Math.floor(Number(resp.aprobadosApca))
        : pares.filter((p) => p.valido && p.aprobadoApca).length;
      const totalAprobados = pares.filter((p) => p.valido && p.aprobadoAa && p.aprobadoApca).length;
      const tasaAprobacionPct = Number.isFinite(Number(resp.tasaAprobacionPct))
        ? Number(resp.tasaAprobacionPct)
        : totalEvaluados > 0
          ? Math.round((totalAprobados / totalEvaluados) * 1000) / 10
          : 100;
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return {
        ok: true,
        pares,
        resultados: pares,
        totalPares: totalEvaluados,
        totalEvaluados,
        totalAprobados,
        aprobadosAa,
        aprobadosAaa,
        aprobadosApca,
        tasaAprobacionPct,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = auditarContrasteUiRespaldoTs(paresLimpios);
  return {
    ok: true,
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

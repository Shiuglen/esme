// Ronda 28-31 (v3.31.0) — Puente Nativo Node -> Rust (`esme-nucleo-rs`) con Daemon Persistente `--servidor`
// y Respaldos Deterministas TS delegados a `rust-respaldos-ts.ts` (0 ciclos AST).
// Garantías fail-closed:
//  - Soporta modo daemon persistente `--servidor` (NDJSON sobre pipe con cola secuencial acotada <= 64,
//    reconexión automática ante caída, timeout estricto <= 2500 ms, `maxBuffer <= 2 MiB` y `cerrarDaemonNucleoRust()`),
//    con degradación transparente a one-shot `execFile` (`shell: false`, entorno mínimo sin secretos) y a
//    implementaciones deterministas en `rust-respaldos-ts.ts` (`motorActivo: "ts-respaldo"`).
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
import {
  analizarGrafoCodigoRespaldoTs, aplicarYVerificarParcheRespaldoTs, auditarCodigoRespaldoTs,
  auditarContrasteUiRespaldoTs, buscarHibridoRespaldoTs, calcularEsfuerzoParetoNubeTs,
  calcularLayoutGrafoRespaldoTs, comprimirContextoCodigoRespaldoTs, construirErrorCadenaRecibosRust,
  construirErrorEsfuerzoParetoRust, construirErrorPurificarVozRust, esRutaParcheProhibida,
  evaluarMctsParetoRespaldoTs, evaluarTorneoVerificadoRespaldoTs, HASH_GENESIS_CADENA_RECIBOS,
  MAX_ARCHIVOS_COMPRESOR_RUST, MAX_ARCHIVOS_GRAFO_CODIGO_RUST, MAX_ARCHIVOS_PARCHE_RUST,
  MAX_BYTES_ARCHIVO_GRAFO_RUST, MAX_BYTES_VOZ_RUST, MAX_MODELOS_ESFUERZO_RUST, MAX_NODOS_GRAFO_RUST,
  MAX_PARES_TELEMETRIA_UI_RUST, MAX_PRESUPUESTO_CADENA_USD_RUST, MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST,
  MAX_PRESUPUESTO_USD_ESFUERZO_RUST, MAX_RECIBOS_CADENA_RUST, MAX_TAREAS_DAG_RUST,
  MAX_TOKENS_ENTRADA_ESFUERZO_RUST, MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST,
  MIN_TOKENS_ENTRADA_ESFUERZO_RUST, parsearRespuestaCadenaRecibosRust, parsearRespuestaEsfuerzoParetoRust,
  parsearRespuestaPurificarVozRust, planificarDagParaleloRespaldoTs, purificarIntencionVozTs,
  RE_CONTROL_CONTRASTE, RE_HEX_COLOR_ESTRICTO, sanearRutaBinarioPrivada, validarDestinoCasaNubeSinGpuLocal,
  validarEndpointHttpsNubeEsfuerzo, validarEntradaCadenaRecibos, validarEntradaEsfuerzoParetoNube,
  validarEntradaPurificarVoz, validarRutaRelativaPosixCompresor, verificarCadenaRecibosYPresupuestoTs,
  type ArchivoAnalizadoGrafoRustV3, type ArchivoCodigoEntradaRustV3, type ArchivoComprimidoContextoRustV3,
  type ArchivoParcheEntradaRustV3, type ArchivoParcheVerificadoRustV3, type AristaGrafoCodigoRustV3,
  type AristaGrafoEntradaRustV3, type ComparacionTorneoEntradaRustV3, type ConflictoEscrituraDagRustV3,
  type DocumentoBusquedaRustV3, type EntradaCadenaRecibosRust, type EntradaEsfuerzoParetoRust,
  type EntradaPurificarVozRust, type EstadoDaemonNucleoRustV3, type EstadoNucleoRustV3,
  type HallazgoAuditoriaRustV3, type HotspotCodigoRustV3, type ItemBusquedaHibridaRustV3,
  type ItemRankingMctsRustV3, type ModoConexionNucleoV3, type MotorActivoNucleoV3,
  type NodoDagPlanificadoRustV3, type NodoGrafoEntradaRustV3, type NodoMctsEntradaRustV3,
  type OpcionesPuenteRustV3, type ParContrasteUiEntradaRustV3, type ParticipanteTorneoEntradaRustV3,
  type PosicionNodoGrafoRustV3, type RankingTorneoRustV3, type ReciboCadenaRust,
  type ResultadoAnalizarGrafoCodigoRustV3, type ResultadoAuditoriaCodigoRustV3,
  type ResultadoBusquedaHibridaRustV3, type ResultadoCadenaRecibosRust, type ResultadoComprimirContextoRustV3,
  type ResultadoContrasteUiRustV3, type ResultadoEsfuerzoParetoRust, type ResultadoLayoutGrafoRustV3,
  type ResultadoMctsParetoRustV3, type ResultadoParcheRustV3, type ResultadoParContrasteUiRustV3,
  type ResultadoPlanificarDagRustV3, type ResultadoPurificarVozRust, type ResultadoSha256RustV3,
  type ResultadoTorneoVerificadoRustV3, type SolicitudAnalizarGrafoCodigoRustV3,
  type SolicitudAuditoriaCodigoRustV3, type SolicitudBusquedaHibridaRustV3,
  type SolicitudComprimirContextoRustV3, type SolicitudContrasteUiRustV3, type SolicitudLayoutGrafoRustV3,
  type SolicitudMctsParetoRustV3, type SolicitudParcheRustV3, type SolicitudPlanificarDagRustV3,
  type SolicitudTorneoVerificadoRustV3, type TareaDagEntradaRustV3,
} from "./rust-respaldos-ts.js";

export {
  calcularEsfuerzoParetoNubeTs, HASH_GENESIS_CADENA_RECIBOS, MAX_ARCHIVOS_COMPRESOR_RUST,
  MAX_ARCHIVOS_GRAFO_CODIGO_RUST, MAX_ARCHIVOS_PARCHE_RUST, MAX_BYTES_ARCHIVO_GRAFO_RUST,
  MAX_BYTES_VOZ_RUST, MAX_MODELOS_ESFUERZO_RUST, MAX_NODOS_GRAFO_RUST, MAX_PARES_TELEMETRIA_UI_RUST,
  MAX_PRESUPUESTO_CADENA_USD_RUST, MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST, MAX_PRESUPUESTO_USD_ESFUERZO_RUST,
  MAX_RECIBOS_CADENA_RUST, MAX_TAREAS_DAG_RUST, MAX_TOKENS_ENTRADA_ESFUERZO_RUST,
  MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST, MIN_TOKENS_ENTRADA_ESFUERZO_RUST, purificarIntencionVozTs,
  validarEndpointHttpsNubeEsfuerzo, verificarCadenaRecibosYPresupuestoTs,
};

export type {
  ArchivoAnalizadoGrafoRustV3, ArchivoCodigoEntradaRustV3, ArchivoComprimidoContextoRustV3,
  ArchivoParcheEntradaRustV3, ArchivoParcheVerificadoRustV3, AristaGrafoCodigoRustV3,
  AristaGrafoEntradaRustV3, ComparacionTorneoEntradaRustV3, ConflictoEscrituraDagRustV3,
  DocumentoBusquedaRustV3, EntradaCadenaRecibosRust, EntradaEsfuerzoParetoRust,
  EntradaPurificarVozRust, EstadoDaemonNucleoRustV3, EstadoNucleoRustV3,
  EvaluacionModeloParetoRust, HallazgoAuditoriaRustV3, HotspotCodigoRustV3,
  IdiomaVozDetectadoRust, IdiomaVozEntradaRust, IntencionVozRust, ItemBusquedaHibridaRustV3,
  ItemRankingMctsRustV3, ModeloDescartadoParetoRust, ModoConexionNucleoV3, MotorActivoNucleoV3,
  NivelEsfuerzoTotal, NodoDagPlanificadoRustV3, NodoGrafoEntradaRustV3, NodoMctsEntradaRustV3,
  OpcionesPuenteRustV3, ParametrosRazonamientoRust, ParContrasteUiEntradaRustV3,
  ParticipanteTorneoEntradaRustV3, PerfilModeloNubeRust, PosicionNodoGrafoRustV3,
  RankingTorneoRustV3, ReciboCadenaRust, ReciboCadenaSelladoRust, ResultadoAnalizarGrafoCodigoRustV3,
  ResultadoAuditoriaCodigoRustV3, ResultadoBusquedaHibridaRustV3, ResultadoCadenaRecibosRust,
  ResultadoComprimirContextoRustV3, ResultadoContrasteUiRustV3, ResultadoEsfuerzoParetoRust,
  ResultadoLayoutGrafoRustV3, ResultadoMctsParetoRustV3, ResultadoParcheRustV3,
  ResultadoParContrasteUiRustV3, ResultadoPlanificarDagRustV3, ResultadoPurificarVozRust,
  ResultadoSha256RustV3, ResultadoTorneoVerificadoRustV3, SolicitudAnalizarGrafoCodigoRustV3,
  SolicitudAuditoriaCodigoRustV3, SolicitudBusquedaHibridaRustV3, SolicitudComprimirContextoRustV3,
  SolicitudContrasteUiRustV3, SolicitudLayoutGrafoRustV3, SolicitudMctsParetoRustV3,
  SolicitudParcheRustV3, SolicitudPlanificarDagRustV3, SolicitudTorneoVerificadoRustV3,
  TareaDagEntradaRustV3, TipoReciboCadena,
} from "./rust-respaldos-ts.js";

export const VERSION_PUENTE_RUST_V3 = "3.35.0" as const;
export const SHA256_VECTOR_NIST_ABC =
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" as const;
export const TIMEOUT_MIN_RUST_MS = 100;
export const TIMEOUT_DEFECTO_RUST_MS = 1_500;
export const TIMEOUT_MAX_RUST_MS = 2_500;
export const MAX_BUFFER_RUST_BYTES = 2 * 1024 * 1024;
export const MAX_COLA_DAEMON_RUST = 64;

export const CAPACIDADES_NUCLEO_RUST: readonly string[] = [
  "sha256",
  "buscar_hibrido",
  "mcts_evolucionar",
  "grafo_fuerzas",
  "auditar_codigo",
  "analizar_grafo_codigo",
  "aplicar_y_verificar_parche",
  "torneo_verificado",
  "calcular_telemetria_ui",
  "planificar_dag_paralelo",
  "comprimir_contexto_codigo",
  "calcular_esfuerzo_pareto_nube",
  "verificar_cadena_recibos_y_presupuesto",
  "purificar_intencion_voz",
];
const CAPACIDADES_NUCLEO = CAPACIDADES_NUCLEO_RUST;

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

// ── Wrapper R30 (`v3.30.0`): Auditor Perceptual WCAG 2.1 + APCA-W3 ──────────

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

// ── Wrappers R31 (`v3.31.0`): Planificador DAG Paralelo + Compresor AST ──────

function parsearConflictosDagRust(raw: unknown): readonly ConflictoEscrituraDagRustV3[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      oleada: Number.isFinite(Number(item.oleada)) ? Math.max(0, Math.floor(Number(item.oleada))) : 0,
      tareaA: String(item.tareaA ?? ""),
      tareaB: String(item.tareaB ?? ""),
      rutaConflicto: sanearSalidaSinSecretos(String(item.rutaConflicto ?? "").slice(0, 260)),
    }))
    .filter((c) => c.tareaA.length > 0 && c.tareaB.length > 0);
}

export async function planificarDagParaleloRust(
  entrada: SolicitudPlanificarDagRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoPlanificarDagRustV3> {
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal, estado } = await resolverRutaRustLista(opts);

  const construirErrorDag = (
    motivo: string,
    extras?: {
      readonly motor?: MotorActivoNucleoV3;
      readonly modo?: ModoConexionNucleoV3;
      readonly latUs?: number;
      readonly conflictosEscritura?: readonly ConflictoEscrituraDagRustV3[];
      readonly nodosEnCiclo?: readonly string[];
      readonly sha256?: string;
    },
  ): ResultadoPlanificarDagRustV3 => {
    const errLimpio = sanearSalidaSinSecretos(motivo);
    const conflictos = extras?.conflictosEscritura ?? [];
    const ciclo = extras?.nodosEnCiclo;
    return {
      ok: false,
      oleadas: [],
      ordenTopologico: [],
      nodos: [],
      rutaCritica: [],
      duracionCriticaMs: 0,
      duracionSecuencialMs: 0,
      factorAceleracion: 1,
      conflictosEscritura: conflictos,
      conflictosResueltos: [],
      ...(ciclo && ciclo.length > 0 ? { nodosEnCiclo: ciclo } : {}),
      sha256:
        extras?.sha256 ??
        createHash("sha256")
          .update(JSON.stringify({ error: errLimpio, conflictos, ciclo: ciclo ?? [] }), "utf8")
          .digest("hex"),
      motorActivo: extras?.motor ?? estado.motorActivo,
      modoConexion: extras?.modo ?? estado.modoConexion,
      latenciaRustUs: Math.max(1, extras?.latUs ?? 1),
      error: errLimpio,
    };
  };

  if (!entrada || !Array.isArray(entrada.tareas) || entrada.tareas.length === 0) {
    return construirErrorDag("Debes enviar entre 1 y 128 tareas en `tareas`.");
  }
  if (entrada.tareas.length > MAX_TAREAS_DAG_RUST) {
    return construirErrorDag(
      `Número de tareas (${entrada.tareas.length}) excede el máximo permitido (${MAX_TAREAS_DAG_RUST}).`,
    );
  }

  // Validación estricta fail-closed SIN `.trim()` sobre `id` ni `archivosEscritura`
  const idsVistos = new Set<string>();
  const tareasLimpias: TareaDagEntradaRustV3[] = [];
  for (let i = 0; i < entrada.tareas.length; i++) {
    const t = entrada.tareas[i];
    if (!t || typeof t !== "object" || Array.isArray(t) || typeof t.id !== "string") {
      return construirErrorDag(`Tarea en índice ${i} malformada (requiere id string).`);
    }
    if (t.id.length === 0 || t.id.length > 80 || /[\s\x00-\x1f\x7f]/.test(t.id)) {
      return construirErrorDag(
        `Identificador de tarea inválido en índice ${i} (vacío, >80 chars, espacios o caracteres de control).`,
      );
    }
    if (idsVistos.has(t.id)) {
      return construirErrorDag(`Identificador de tarea duplicado: '${t.id}'.`);
    }
    idsVistos.add(t.id);

    const deps: string[] = [];
    if (t.dependencias !== undefined) {
      if (!Array.isArray(t.dependencias)) {
        return construirErrorDag(`\`dependencias\` debe ser un arreglo en tarea '${t.id}'.`);
      }
      for (const dep of t.dependencias) {
        if (typeof dep !== "string" || dep.length === 0 || /[\s\x00-\x1f\x7f]/.test(dep)) {
          return construirErrorDag(`Dependencia inválida en tarea '${t.id}'.`);
        }
        deps.push(dep);
      }
    }

    const archivosEscritura: string[] = [];
    if (t.archivosEscritura !== undefined) {
      if (!Array.isArray(t.archivosEscritura)) {
        return construirErrorDag(`\`archivosEscritura\` debe ser un arreglo en tarea '${t.id}'.`);
      }
      for (const ruta of t.archivosEscritura) {
        if (
          typeof ruta !== "string" ||
          RE_CONTROL_CONTRASTE.test(ruta) ||
          ruta.trim().length === 0 ||
          ruta.length > 260
        ) {
          return construirErrorDag(`Ruta de escritura inválida en tarea '${t.id}'.`);
        }
        archivosEscritura.push(ruta);
      }
    }

    if (
      t.duracionEstimadaMs !== undefined &&
      (typeof t.duracionEstimadaMs !== "number" ||
        !Number.isFinite(t.duracionEstimadaMs) ||
        t.duracionEstimadaMs <= 0)
    ) {
      return construirErrorDag(`\`duracionEstimadaMs\` inválida en tarea '${t.id}' (debe ser > 0).`);
    }
    const duracionEstimadaMs =
      typeof t.duracionEstimadaMs === "number"
        ? Math.max(1, Math.min(3_600_000, Math.round(t.duracionEstimadaMs * 100) / 100))
        : 100;

    const errCasa = validarDestinoCasaNubeSinGpuLocal(t.casa, `tarea '${t.id}'.casa`);
    if (errCasa) return construirErrorDag(errCasa);
    const provOpt = "proveedor" in t ? (t as { readonly proveedor?: unknown }).proveedor : undefined;
    const errProv = validarDestinoCasaNubeSinGpuLocal(provOpt, `tarea '${t.id}'.proveedor`);
    if (errProv) return construirErrorDag(errProv);

    tareasLimpias.push({
      id: t.id,
      nombre: typeof t.nombre === "string" ? t.nombre.slice(0, 120) : t.id,
      dependencias: deps,
      archivosEscritura,
      duracionEstimadaMs,
      ...(typeof t.casa === "string" && t.casa.trim().length > 0 ? { casa: t.casa.trim().slice(0, 60) } : {}),
    });
  }

  const payloadLimpio: SolicitudPlanificarDagRustV3 = {
    tareas: tareasLimpias,
    permitirAutoSerializarConflictos: entrada.permitirAutoSerializarConflictos === true,
  };

  if (rutaReal && estado.capacidades.includes("planificar_dag_paralelo")) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "planificar_dag_paralelo",
      {
        tareas: payloadLimpio.tareas,
        permitirAutoSerializarConflictos: payloadLimpio.permitirAutoSerializarConflictos === true,
      },
      timeoutMs,
      usarDaemon,
    );
    // Si Rust rechazó explícitamente (`ok === false`: ciclo, conflicto, validación), devolver sin degradar a TS
    if (resp && resp.ok === false) {
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      const nodosEnCiclo = Array.isArray(resp.nodosEnCiclo)
        ? resp.nodosEnCiclo.filter((s): s is string => typeof s === "string")
        : undefined;
      return construirErrorDag(
        typeof resp.error === "string" && resp.error.trim().length > 0
          ? resp.error.trim().slice(0, 260)
          : "Plan DAG rechazado por núcleo Rust.",
        {
          motor: "rust-nativo",
          modo: modoConexion,
          latUs,
          conflictosEscritura: parsearConflictosDagRust(resp.conflictosEscritura),
          nodosEnCiclo,
          sha256: typeof resp.sha256 === "string" ? resp.sha256 : undefined,
        },
      );
    }

    if (
      resp &&
      resp.ok === true &&
      Array.isArray(resp.oleadas) &&
      Array.isArray(resp.ordenTopologico) &&
      Array.isArray(resp.nodos) &&
      typeof resp.sha256 === "string"
    ) {
      const oleadas: (readonly string[])[] = resp.oleadas
        .filter((o): o is unknown[] => Array.isArray(o))
        .map((o) => o.filter((id): id is string => typeof id === "string"));
      const ordenTopologico = resp.ordenTopologico.filter((id): id is string => typeof id === "string");
      const nodos: NodoDagPlanificadoRustV3[] = resp.nodos
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
        .map((n) => ({
          id: String(n.id ?? ""),
          oleada: Number.isFinite(Number(n.oleada)) ? Math.max(0, Math.floor(Number(n.oleada))) : 0,
          inicioTempranoMs: Number.isFinite(Number(n.inicioTempranoMs))
            ? Number(n.inicioTempranoMs)
            : 0,
          finTempranoMs: Number.isFinite(Number(n.finTempranoMs)) ? Number(n.finTempranoMs) : 0,
          holguraMs: Number.isFinite(Number(n.holguraMs)) ? Math.max(0, Number(n.holguraMs)) : 0,
          enRutaCritica: Boolean(n.enRutaCritica),
        }))
        .filter((n) => n.id.length > 0);
      const rutaCritica = Array.isArray(resp.rutaCritica)
        ? resp.rutaCritica.filter((id): id is string => typeof id === "string")
        : nodos.filter((n) => n.enRutaCritica).map((n) => n.id);
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);

      return {
        ok: true,
        oleadas,
        ordenTopologico,
        nodos,
        rutaCritica,
        duracionCriticaMs: Number.isFinite(Number(resp.duracionCriticaMs))
          ? Number(resp.duracionCriticaMs)
          : 0,
        duracionSecuencialMs: Number.isFinite(Number(resp.duracionSecuencialMs))
          ? Number(resp.duracionSecuencialMs)
          : 0,
        factorAceleracion: Number.isFinite(Number(resp.factorAceleracion))
          ? Number(resp.factorAceleracion)
          : 1,
        conflictosEscritura: parsearConflictosDagRust(resp.conflictosEscritura),
        conflictosResueltos: parsearConflictosDagRust(resp.conflictosResueltos),
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = planificarDagParaleloRespaldoTs(payloadLimpio);
  return {
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

export async function comprimirContextoCodigoRust(
  entrada: SolicitudComprimirContextoRustV3,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoComprimirContextoRustV3> {
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal, estado } = await resolverRutaRustLista(opts);

  const construirErrorCompresor = (
    motivo: string,
    motor: MotorActivoNucleoV3 = estado.motorActivo,
    modo: ModoConexionNucleoV3 = estado.modoConexion,
    latUs = 1,
  ): ResultadoComprimirContextoRustV3 => {
    const errLimpio = sanearSalidaSinSecretos(motivo);
    return {
      ok: false,
      contextoComprimido: "",
      tokensAntes: 0,
      tokensDespues: 0,
      ahorroTokensPct: 0,
      archivosIncluidos: [],
      simbolosTotalesPreservados: 0,
      sha256: createHash("sha256").update(`error-compresor:${errLimpio}`, "utf8").digest("hex"),
      motorActivo: motor,
      modoConexion: modo,
      latenciaRustUs: Math.max(1, latUs),
      error: errLimpio,
    };
  };

  if (!entrada || !Array.isArray(entrada.archivos) || entrada.archivos.length === 0) {
    return construirErrorCompresor("Debes enviar entre 1 y 64 archivos en `archivos`.");
  }
  if (entrada.archivos.length > MAX_ARCHIVOS_COMPRESOR_RUST) {
    return construirErrorCompresor(
      `Número de archivos (${entrada.archivos.length}) excede el máximo permitido (${MAX_ARCHIVOS_COMPRESOR_RUST}).`,
    );
  }
  if (
    typeof entrada.presupuestoTokens !== "number" ||
    !Number.isFinite(entrada.presupuestoTokens) ||
    entrada.presupuestoTokens < MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST ||
    entrada.presupuestoTokens > MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST
  ) {
    return construirErrorCompresor(
      `\`presupuestoTokens\` fuera de rango (${MIN_PRESUPUESTO_TOKENS_COMPRESOR_RUST}..=${MAX_PRESUPUESTO_TOKENS_COMPRESOR_RUST}).`,
    );
  }
  const presupuestoTokens = Math.floor(entrada.presupuestoTokens);

  const archivosLimpios: ArchivoCodigoEntradaRustV3[] = [];
  for (let i = 0; i < entrada.archivos.length; i++) {
    const a = entrada.archivos[i];
    if (!a || typeof a.ruta !== "string" || typeof a.contenido !== "string") {
      return construirErrorCompresor(`Archivo en índice ${i} malformado (requiere ruta y contenido).`);
    }
    const errRuta = validarRutaRelativaPosixCompresor(a.ruta);
    if (errRuta) {
      return construirErrorCompresor(`Ruta inválida en archivo índice ${i}: ${errRuta}`);
    }
    if (Buffer.byteLength(a.contenido, "utf8") > MAX_BYTES_ARCHIVO_GRAFO_RUST) {
      return construirErrorCompresor(`Archivo '${a.ruta}' supera el límite de 128 KiB.`);
    }
    archivosLimpios.push({ ruta: a.ruta, contenido: a.contenido });
  }

  const consulta = typeof entrada.consulta === "string" ? entrada.consulta.slice(0, 2_000) : "";
  const payloadLimpio: SolicitudComprimirContextoRustV3 = {
    consulta,
    presupuestoTokens,
    archivos: archivosLimpios,
  };

  if (rutaReal && estado.capacidades.includes("comprimir_contexto_codigo")) {
    const t0 = ahoraUs();
    const { resp, modoConexion } = await invocarComandoRust(
      rutaReal,
      "comprimir_contexto_codigo",
      {
        consulta: payloadLimpio.consulta,
        presupuestoTokens: payloadLimpio.presupuestoTokens,
        archivos: payloadLimpio.archivos,
      },
      timeoutMs,
      usarDaemon,
    );
    // Si Rust rechazó explícitamente (`ok === false`), devolver error SIN degradar a TS
    if (resp && resp.ok === false) {
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);
      return construirErrorCompresor(
        typeof resp.error === "string" && resp.error.trim().length > 0
          ? resp.error.trim().slice(0, 260)
          : "Compresión de contexto rechazada por núcleo Rust.",
        "rust-nativo",
        modoConexion,
        latUs,
      );
    }

    if (
      resp &&
      resp.ok === true &&
      typeof resp.contextoComprimido === "string" &&
      typeof resp.sha256 === "string"
    ) {
      const archivosIncluidos: ArchivoComprimidoContextoRustV3[] = Array.isArray(resp.archivosIncluidos)
        ? resp.archivosIncluidos
            .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"))
            .map((it) => ({
              ruta: String(it.ruta ?? ""),
              relevancia: Number.isFinite(Number(it.relevancia)) ? Number(it.relevancia) : 0,
              modo: it.modo === "completo" ? ("completo" as const) : ("esqueleto" as const),
              tokensAntes: Number.isFinite(Number(it.tokensAntes))
                ? Math.max(0, Math.floor(Number(it.tokensAntes)))
                : 0,
              tokensDespues: Number.isFinite(Number(it.tokensDespues))
                ? Math.max(0, Math.floor(Number(it.tokensDespues)))
                : 0,
              simbolosPreservados: Array.isArray(it.simbolosPreservados)
                ? it.simbolosPreservados.filter((s): s is string => typeof s === "string").slice(0, 128)
                : [],
            }))
            .filter((it) => it.ruta.length > 0)
        : [];
      const tokensAntes = Number.isFinite(Number(resp.tokensAntes))
        ? Math.max(0, Math.floor(Number(resp.tokensAntes)))
        : 0;
      const tokensDespues = Number.isFinite(Number(resp.tokensDespues))
        ? Math.max(0, Math.floor(Number(resp.tokensDespues)))
        : 0;
      const ahorroTokensPct = Number.isFinite(Number(resp.ahorroTokensPct))
        ? Number(resp.ahorroTokensPct)
        : tokensAntes > 0
          ? Math.round(Math.max(0, (1 - tokensDespues / tokensAntes) * 100) * 100) / 100
          : 0;
      const simbolosTotalesPreservados = Number.isFinite(Number(resp.simbolosTotalesPreservados))
        ? Math.max(0, Math.floor(Number(resp.simbolosTotalesPreservados)))
        : archivosIncluidos.reduce((acc, a) => acc + a.simbolosPreservados.length, 0);
      const latUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - t0);

      return {
        ok: true,
        contextoComprimido: resp.contextoComprimido,
        tokensAntes,
        tokensDespues,
        ahorroTokensPct,
        archivosIncluidos,
        simbolosTotalesPreservados,
        sha256: resp.sha256,
        motorActivo: "rust-nativo",
        modoConexion,
        latenciaRustUs: latUs,
      };
    }
  }

  const t0 = ahoraUs();
  const res = comprimirContextoCodigoRespaldoTs(payloadLimpio);
  return {
    ...res,
    motorActivo: "ts-respaldo",
    modoConexion: "ts-respaldo",
    latenciaRustUs: Math.max(1, ahoraUs() - t0),
  };
}

async function ejecutarComandoParitarioRust<T>(
  comando: string,
  payload: Record<string, unknown>,
  opts: OpcionesPuenteRustV3,
  mensajeRechazo: string,
  parsear: (resp: Record<string, unknown>, durFallbackUs: number) => T | null,
  construirError: (msg: string, motor: "rust-nativo" | "respaldo-ts", durUs: number) => T,
  respaldoTs: () => T,
): Promise<T> {
  const timeoutMs = acotarTimeoutMs(opts.timeoutMs);
  const usarDaemon = opts.usarDaemon !== false;
  const { rutaReal, estado } = await resolverRutaRustLista(opts);
  if (rutaReal && estado.capacidades.includes(comando)) {
    const tRust = ahoraUs();
    const { resp } = await invocarComandoRust(rutaReal, comando, payload, timeoutMs, usarDaemon);
    if (resp && resp.ok === false) {
      const durUs =
        typeof resp.latenciaUs === "number" && Number.isFinite(resp.latenciaUs)
          ? Math.max(0, Math.round(resp.latenciaUs))
          : Math.max(1, ahoraUs() - tRust);
      const msg =
        typeof resp.error === "string" && resp.error.trim().length > 0
          ? resp.error.trim().slice(0, 260)
          : mensajeRechazo;
      return construirError(sanearSalidaSinSecretos(msg), "rust-nativo", durUs);
    }
    if (resp && resp.ok === true) {
      const parseado = parsear(resp, Math.max(1, ahoraUs() - tRust));
      if (parseado) return parseado;
    }
  }
  return respaldoTs();
}

/** Capacidad Rust #12 (R32): «Esfuerzo Total» + Pareto 3D nube fail-closed (`sinGpuLocal: true`). */
export async function calcularEsfuerzoParetoNubeRust(
  entrada: EntradaEsfuerzoParetoRust,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoEsfuerzoParetoRust> {
  const t0 = ahoraUs();
  const valid = validarEntradaEsfuerzoParetoNube(entrada);
  if (!valid.ok) {
    const { estado } = await resolverRutaRustLista(opts);
    const motor = estado.motorActivo === "rust-nativo" ? "rust-nativo" : "respaldo-ts";
    return construirErrorEsfuerzoParetoRust(sanearSalidaSinSecretos(valid.error), motor, entrada?.nivelEsfuerzo, Math.max(1, ahoraUs() - t0));
  }
  return ejecutarComandoParitarioRust(
    "calcular_esfuerzo_pareto_nube",
    { ...valid.datos, nivelEsfuerzo: valid.datos.nivel, soloNube: true },
    opts,
    "Cálculo de esfuerzo Pareto rechazado por núcleo Rust.",
    parsearRespuestaEsfuerzoParetoRust,
    (msg, motor, durUs) => construirErrorEsfuerzoParetoRust(msg, motor, valid.datos.nivel, durUs),
    () => calcularEsfuerzoParetoNubeTs(entrada),
  );
}

/** Capacidad Rust #13 (R33): cadena SHA-256 de recibos, desaprendizaje y presupuesto USD. */
export async function auditarCadenaRecibosRust(
  entrada: EntradaCadenaRecibosRust,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoCadenaRecibosRust> {
  const t0 = ahoraUs();
  const valid = validarEntradaCadenaRecibos(entrada);
  if (!valid.ok) {
    const { estado } = await resolverRutaRustLista(opts);
    const motor = estado.motorActivo === "rust-nativo" ? "rust-nativo" : "respaldo-ts";
    return construirErrorCadenaRecibosRust(sanearSalidaSinSecretos(valid.error), motor, entrada?.modo, Math.max(1, ahoraUs() - t0));
  }
  return ejecutarComandoParitarioRust(
    "verificar_cadena_recibos_y_presupuesto",
    {
      modo: valid.datos.modo,
      hashPrevioBase: valid.datos.hashPrevioBase,
      ...(valid.datos.presupuestoMaxUsd !== undefined ? { presupuestoMaxUsd: valid.datos.presupuestoMaxUsd } : {}),
      recibos: valid.datos.recibos,
    },
    opts,
    "Cadena de recibos rechazada por núcleo Rust.",
    parsearRespuestaCadenaRecibosRust,
    (msg, motor, durUs) => construirErrorCadenaRecibosRust(msg, motor, valid.datos.modo, durUs),
    () => verificarCadenaRecibosYPresupuestoTs(entrada),
  );
}

export interface OpcionesSellarReciboRust extends OpcionesPuenteRustV3 {
  readonly hashPrevioBase?: string;
  readonly presupuestoMaxUsd?: number;
}

/** Sella 1 recibo encadenado sobre `hashPrevioBase` (por defecto génesis) usando capacidad Rust #13. */
export async function sellarReciboEncadenadoRust(
  recibo: ReciboCadenaRust,
  opts: OpcionesSellarReciboRust = {},
): Promise<ResultadoCadenaRecibosRust> {
  return auditarCadenaRecibosRust(
    {
      modo: "sellar",
      hashPrevioBase: opts.hashPrevioBase ?? HASH_GENESIS_CADENA_RECIBOS,
      ...(opts.presupuestoMaxUsd !== undefined ? { presupuestoMaxUsd: opts.presupuestoMaxUsd } : {}),
      recibos: [recibo],
    },
    opts,
  );
}

/** Capacidad Rust #14 (R35): purificación de intención de voz ES/EN, autocorrecciones y guardia irreversible. */
export async function purificarIntencionVozRust(
  entrada: EntradaPurificarVozRust,
  opts: OpcionesPuenteRustV3 = {},
): Promise<ResultadoPurificarVozRust> {
  const t0 = ahoraUs();
  const valid = validarEntradaPurificarVoz(entrada);
  if (!valid.ok) {
    const { estado } = await resolverRutaRustLista(opts);
    const motor = estado.motorActivo === "rust-nativo" ? "rust-nativo" : "respaldo-ts";
    return construirErrorPurificarVozRust(sanearSalidaSinSecretos(valid.error), motor, Math.max(1, ahoraUs() - t0));
  }
  return ejecutarComandoParitarioRust(
    "purificar_intencion_voz",
    { transcripcionCruda: valid.datos.transcripcionCruda, idioma: valid.datos.idioma },
    opts,
    "Purificación de voz rechazada por núcleo Rust.",
    parsearRespuestaPurificarVozRust,
    construirErrorPurificarVozRust,
    () => purificarIntencionVozTs(entrada),
  );
}

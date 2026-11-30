// Ronda 18 — Pulso Real del Espacio y Motores IA + Checkpoints Reversibles SHA-256 (0 deps npm).
// Garantías fail-closed:
//  - `diagnosticarSaludEspacio`: ejecuta `git` únicamente con `execFile("git", [...], { timeout: 3000,
//    windowsHide: true, shell: false })` y entorno mínimo saneado (sin secretos ni `shell: true`),
//    fallback limpio si `raizEspacio` no es un repositorio git; detecta CLIs reales vía
//    `detectarClisCasasReales`; consulta activos verificados Ed25519 y versión `"3.18.0"`.
//  - `GestorCheckpointsEspacio`: persistencia atómica JSON (`O_NOFOLLOW`, `0600`, `fsync` + `rename`)
//    con sello SHA-256 canónico en `path.join(dirDatos, "checkpoints")`.
//    JAMÁS ejecuta `git reset --hard`, bloquea traversal, symlinks (incluidos ancestros),
//    claves prototipo y rutas prohibidas.
import { execFile } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  detectarClisCasasReales,
  type CasaCliReal,
  type InfoCliDetectado,
  type NombreCliReal,
} from "./puente-casas-reales.js";
import {
  canonicalJsonEd25519,
  cargarRegistroOficialTienda,
} from "../tienda/registro-oficial.js";

const execFileAsync = promisify(execFile);

export const VERSION_SALUD_ESPACIO_V3 = "3.18.0" as const;
export const TIMEOUT_GIT_DIAGNOSTICO_MS = 3_000;
export const MAX_BYTES_SNAPSHOT_CHECKPOINT = 2 * 1024 * 1024; // 2 MiB
export const MAX_CHARS_ETIQUETA_CHECKPOINT = 160;
const MAX_BYTES_ARCHIVO_MENTE_SALUD = 8 * 1024 * 1024; // 8 MiB

const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const RE_CHECKPOINT_ID = /^chk-[a-z0-9]{4,24}-[0-9a-f]{8}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

const RUTAS_SISTEMA_PROHIBIDAS = new Set([
  "/",
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/bin",
  "/sbin",
  "/usr",
  "/boot",
  "/root",
]);

export class ErrorCheckpointEspacio extends Error {
  readonly codigo:
    | "RUTA_PROHIBIDA"
    | "ID_INVALIDO"
    | "ETIQUETA_INVALIDA"
    | "SNAPSHOT_INVALIDO"
    | "NO_ENCONTRADO"
    | "INTEGRIDAD_SHA256"
    | "ENLACE_SIMBOLICO"
    | "LIMITE_TAMANO";

  constructor(codigo: ErrorCheckpointEspacio["codigo"], mensaje: string) {
    super(mensaje);
    this.name = "ErrorCheckpointEspacio";
    this.codigo = codigo;
  }
}

export interface EstadoGitEspacioV3 {
  readonly disponible: boolean;
  readonly rama: string;
  readonly commitCorto: string;
  readonly headCorto: string;
  readonly limpio: boolean;
  readonly cambiosPendientes: number;
  readonly esWorktree: boolean;
}

export interface EstadoCliSaludV3 {
  readonly nombre: NombreCliReal;
  readonly casa: CasaCliReal;
  readonly instalado: boolean;
  readonly disponible: boolean;
  readonly ruta: string | null;
  readonly version: string;
}

export interface EstadoMenteSaludV3 {
  readonly nodosActivos: number;
  readonly estado: "sano" | "activo" | "degradado";
  readonly almacenamientoMb: number;
}

export interface EstadoSistemaSaludV3 {
  readonly rssBytes: number;
  readonly rssMb: number;
  readonly ramUsadaMb: number;
  readonly ramTotalMb: number;
  readonly uptimeSegundos: number;
}

export interface SaludEspacioV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_SALUD_ESPACIO_V3;
  readonly generadoEn: string;
  readonly raizEspacio: string;
  readonly git: EstadoGitEspacioV3;
  readonly clis: readonly EstadoCliSaludV3[];
  readonly menteViva: EstadoMenteSaludV3;
  readonly sistema: EstadoSistemaSaludV3;
  readonly totalActivosTienda: number;
  readonly tiendaEd25519Valida: boolean;
}

export interface OpcionesDiagnosticoSaludV3 {
  /** Carpeta aislada de datos de Mente Viva (opcional; jamás rutas personales prohibidas). */
  readonly dirDatosMente?: string;
  /** Conteo precalculado de nodos Mente Viva (cuando lo inyecta el servidor vivo). */
  readonly nodosMenteViva?: number;
  /** Ruta opcional al registro oficial de La Tienda Ed25519. */
  readonly rutaTiendaOficial?: string;
  /** Inyección determinista de detector de CLIs para pruebas. */
  readonly detectarClis?: () => readonly InfoCliDetectado[];
  /** Timeout para comandos git (acotado entre 200 ms y 3000 ms). */
  readonly timeoutGitMs?: number;
}

export interface ResumenCheckpointEspacioV3 {
  readonly id: string;
  readonly etiqueta: string;
  readonly fechaIso: string;
  readonly sha256: string;
  readonly totalArchivos: number;
  readonly tamanoBytes: number;
  readonly integro: boolean;
}

export interface RegistroCheckpointDiscoV3<T = Record<string, unknown>> {
  readonly version: 1;
  readonly id: string;
  readonly etiqueta: string;
  readonly fechaIso: string;
  readonly sha256: string;
  readonly totalArchivos: number;
  readonly tamanoBytes: number;
  readonly snapshot: T;
}

export interface ResultadoRestauracionCheckpointV3<T = Record<string, unknown>> {
  readonly ok: true;
  readonly id: string;
  readonly etiqueta: string;
  readonly fechaIso: string;
  readonly sha256: string;
  readonly totalArchivos: number;
  readonly tamanoBytes: number;
  readonly verificadoSha256: true;
  readonly snapshot: T;
}

// ============================================================================
// VALIDACIÓN DE RUTAS, ANCESTROS SIN SYMLINK, ANTI-PROTOTYPE Y GIT SEGURO
// ============================================================================

function entornoMinimoGit(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: os.homedir(),
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function esRutaProhibida(rutaCruda: string): boolean {
  if (!rutaCruda || typeof rutaCruda !== "string" || RE_CONTROLES.test(rutaCruda)) return true;
  const norm = path.resolve(rutaCruda);
  const home = path.resolve(os.homedir());
  if (RUTAS_SISTEMA_PROHIBIDAS.has(norm)) return true;
  for (const sys of RUTAS_SISTEMA_PROHIBIDAS) {
    if (sys !== "/" && norm.startsWith(`${sys}${path.sep}`)) return true;
  }
  const prohibidasHome = [
    path.join(home, ".config", "Esme", "mente"),
    path.join(home, "rea"),
    path.join(home, ".ssh"),
    path.join(home, ".gnupg"),
    path.join(home, ".aws"),
    path.join(home, ".claude"),
  ];
  for (const p of prohibidasHome) {
    if (norm === p || norm.startsWith(`${p}${path.sep}`)) return true;
  }
  const lower = norm.toLowerCase();
  if (
    lower.includes(`${path.sep}data${path.sep}mente_v2`) ||
    lower.endsWith(`${path.sep}data${path.sep}mente_v2`)
  ) {
    return true;
  }
  return false;
}

function validarDirectorioSinSymlink(ruta: string): string {
  if (esRutaProhibida(ruta)) {
    throw new ErrorCheckpointEspacio("RUTA_PROHIBIDA", `Directorio prohibido para datos operativos: ${ruta}`);
  }
  const resuelto = path.resolve(ruta);

  // Recorrer hasta el ancestro existente más cercano y verificar TODOS los ancestros hasta la raíz
  let actual = resuelto;
  let verificadoExistente = false;
  while (true) {
    if (existsSync(actual)) {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new ErrorCheckpointEspacio(
          "ENLACE_SIMBOLICO",
          `Enlace simbólico prohibido en ruta de checkpoints: ${actual}`,
        );
      }
      if (actual === resuelto && !st.isDirectory()) {
        throw new ErrorCheckpointEspacio("RUTA_PROHIBIDA", "La ruta de datos no es un directorio.");
      }
      let ancestro = path.dirname(actual);
      while (true) {
        const stAnc = lstatSync(ancestro);
        if (stAnc.isSymbolicLink()) {
          throw new ErrorCheckpointEspacio(
            "ENLACE_SIMBOLICO",
            `Enlace simbólico prohibido en ancestro de checkpoints: ${ancestro}`,
          );
        }
        const sig = path.dirname(ancestro);
        if (sig === ancestro) break;
        ancestro = sig;
      }
      const real = realpathSync(actual);
      if (esRutaProhibida(real)) {
        throw new ErrorCheckpointEspacio("RUTA_PROHIBIDA", "La ruta real apunta a un directorio prohibido.");
      }
      verificadoExistente = true;
      break;
    }
    const padre = path.dirname(actual);
    if (padre === actual) break;
    actual = padre;
  }

  if (!verificadoExistente) {
    throw new ErrorCheckpointEspacio("RUTA_PROHIBIDA", "No se pudo validar el ancestro de la ruta de datos.");
  }
  return resuelto;
}

function contieneClavePrototipoProfundo(
  valor: unknown,
  visitados = new WeakSet<object>(),
  profundidad = 0,
): boolean {
  if (profundidad > 32 || valor === null || typeof valor !== "object") return false;
  if (visitados.has(valor)) {
    throw new ErrorCheckpointEspacio("SNAPSHOT_INVALIDO", "El snapshot contiene referencias circulares.");
  }
  visitados.add(valor);
  if (Array.isArray(valor)) {
    return valor.some((item) => contieneClavePrototipoProfundo(item, visitados, profundidad + 1));
  }
  const obj = valor as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipoProfundo(obj[k], visitados, profundidad + 1)) return true;
  }
  return false;
}

function ejecutarGitSeguro(
  raizEspacio: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<string | null> {
  return execFileAsync("git", [...args], {
    cwd: raizEspacio,
    timeout: timeoutMs,
    windowsHide: true,
    shell: false,
    maxBuffer: 256 * 1024,
    env: entornoMinimoGit(),
  })
    .then((res) => res.stdout.trim())
    .catch(() => null);
}

async function inspeccionarGitEspacio(
  raizEspacio: string,
  timeoutMs: number,
): Promise<EstadoGitEspacioV3> {
  const fallback: EstadoGitEspacioV3 = {
    disponible: false,
    rama: "sin-git",
    commitCorto: "ninguno",
    headCorto: "ninguno",
    limpio: true,
    cambiosPendientes: 0,
    esWorktree: false,
  };

  if (!raizEspacio || RE_CONTROLES.test(raizEspacio) || !existsSync(raizEspacio)) {
    return fallback;
  }
  let esDir = false;
  try {
    esDir = lstatSync(raizEspacio).isDirectory();
  } catch {
    return fallback;
  }
  if (!esDir) return fallback;

  const inside = await ejecutarGitSeguro(raizEspacio, ["rev-parse", "--is-inside-work-tree"], timeoutMs);
  if (inside !== "true") {
    return fallback;
  }

  const [ramaCruda, headCrudo, statusCrudo, gitDirCrudo] = await Promise.all([
    ejecutarGitSeguro(raizEspacio, ["rev-parse", "--abbrev-ref", "HEAD"], timeoutMs),
    ejecutarGitSeguro(raizEspacio, ["rev-parse", "--short", "HEAD"], timeoutMs),
    ejecutarGitSeguro(raizEspacio, ["status", "--porcelain=v1"], timeoutMs),
    ejecutarGitSeguro(raizEspacio, ["rev-parse", "--git-dir"], timeoutMs),
  ]);

  const rama = ramaCruda && ramaCruda.length > 0 ? ramaCruda : "detached";
  const headCorto = headCrudo && headCrudo.length > 0 ? headCrudo : "sin-commits";
  const cambiosPendientes =
    statusCrudo === null || statusCrudo === ""
      ? 0
      : statusCrudo.split(/\r?\n/).filter((l) => l.trim().length > 0).length;

  let esWorktree = false;
  if (gitDirCrudo && gitDirCrudo.includes(`${path.sep}worktrees${path.sep}`)) {
    esWorktree = true;
  } else {
    try {
      const puntoGit = path.join(raizEspacio, ".git");
      if (existsSync(puntoGit) && lstatSync(puntoGit).isFile()) {
        esWorktree = true;
      }
    } catch {
      esWorktree = false;
    }
  }

  return {
    disponible: true,
    rama,
    commitCorto: headCorto,
    headCorto,
    limpio: cambiosPendientes === 0,
    cambiosPendientes,
    esWorktree,
  };
}

function contarMenteVivaAislada(opciones?: OpcionesDiagnosticoSaludV3): EstadoMenteSaludV3 {
  if (typeof opciones?.nodosMenteViva === "number" && Number.isFinite(opciones.nodosMenteViva)) {
    const n = Math.max(0, Math.floor(opciones.nodosMenteViva));
    return {
      nodosActivos: n,
      estado: n > 0 ? "activo" : "sano",
      almacenamientoMb: 0,
    };
  }
  const dirMente = opciones?.dirDatosMente;
  if (!dirMente) {
    return { nodosActivos: 0, estado: "sano", almacenamientoMb: 0 };
  }
  let dirValidado: string;
  try {
    dirValidado = validarDirectorioSinSymlink(dirMente);
  } catch {
    return { nodosActivos: 0, estado: "degradado", almacenamientoMb: 0 };
  }
  const archivoNodos = path.join(dirValidado, "mente-bitemporal.jsonl");
  if (!existsSync(archivoNodos)) {
    return { nodosActivos: 0, estado: "sano", almacenamientoMb: 0 };
  }
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    const fd = openSync(archivoNodos, flags);
    try {
      const st = fstatSync(fd);
      if (!st.isFile() || st.size > MAX_BYTES_ARCHIVO_MENTE_SALUD) {
        return { nodosActivos: 0, estado: "degradado", almacenamientoMb: 0 };
      }
      const contenido = readFileSync(fd, "utf8");
      const lineas = contenido.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const almacenamientoMb = Math.round((st.size / (1024 * 1024)) * 100) / 100;
      return {
        nodosActivos: lineas.length,
        estado: lineas.length > 0 ? "activo" : "sano",
        almacenamientoMb,
      };
    } finally {
      closeSync(fd);
    }
  } catch {
    return { nodosActivos: 0, estado: "degradado", almacenamientoMb: 0 };
  }
}

/**
 * Diagnóstico operativo real del espacio de trabajo:
 * - Estado Git (`rama`, `headCorto`/`commitCorto`, `cambiosPendientes`, `limpio`, `esWorktree`)
 *   con `execFile("git", ..., { timeout: 3000, windowsHide: true, shell: false })` y fallback seguro.
 * - CLIs IA reales detectados (`claude`, `gemini`, `qwen`, `opencode`).
 * - Nodos de Mente Viva aislada, RSS / RAM / uptime del proceso.
 * - Total de activos verificados Ed25519 en La Tienda oficial y versión `"3.18.0"`.
 */
export async function diagnosticarSaludEspacio(
  raizEspacio: string,
  opciones?: OpcionesDiagnosticoSaludV3,
): Promise<SaludEspacioV3> {
  const timeoutGitMs = Math.max(
    200,
    Math.min(TIMEOUT_GIT_DIAGNOSTICO_MS, opciones?.timeoutGitMs ?? TIMEOUT_GIT_DIAGNOSTICO_MS),
  );
  const raizResuelta =
    typeof raizEspacio === "string" && raizEspacio.trim() && !RE_CONTROLES.test(raizEspacio)
      ? path.resolve(raizEspacio)
      : process.cwd();

  const [git, registroTienda] = await Promise.all([
    inspeccionarGitEspacio(raizResuelta, timeoutGitMs),
    cargarRegistroOficialTienda(opciones?.rutaTiendaOficial),
  ]);

  const clisDetectados = (opciones?.detectarClis ?? detectarClisCasasReales)();
  const clis: readonly EstadoCliSaludV3[] = clisDetectados.map((c) => ({
    nombre: c.nombre,
    casa: c.casa,
    instalado: c.disponible,
    disponible: c.disponible,
    ruta: c.ruta,
    version: c.disponible ? "instalado" : "no-instalado",
  }));

  const menteViva = contarMenteVivaAislada(opciones);
  const mem = process.memoryUsage();
  const rssBytes = mem.rss;
  const rssMb = Math.round((rssBytes / (1024 * 1024)) * 10) / 10;
  const ramUsadaMb = Math.round(rssBytes / (1024 * 1024));
  const ramTotalMb = Math.round(os.totalmem() / (1024 * 1024));
  const uptimeSegundos = Math.floor(process.uptime());

  return {
    ok: true,
    version: VERSION_SALUD_ESPACIO_V3,
    generadoEn: new Date().toISOString(),
    raizEspacio: raizResuelta,
    git,
    clis,
    menteViva,
    sistema: {
      rssBytes,
      rssMb,
      ramUsadaMb,
      ramTotalMb,
      uptimeSegundos,
    },
    totalActivosTienda: registroTienda.firmaEd25519Valida ? registroTienda.totalActivos : 0,
    tiendaEd25519Valida: registroTienda.firmaEd25519Valida,
  };
}

// ============================================================================
// GESTOR DE CHECKPOINTS REVERSIBLES SHA-256 (PERSISTENCIA ATÓMICA JSON)
// ============================================================================

function calcularSha256Checkpoint(core: {
  readonly version: 1;
  readonly id: string;
  readonly etiqueta: string;
  readonly fechaIso: string;
  readonly totalArchivos: number;
  readonly snapshot: unknown;
}): string {
  return createHash("sha256").update(canonicalJsonEd25519(core), "utf8").digest("hex");
}

function compararSha256Constante(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function inferirTotalArchivos(snapshot: unknown): number {
  if (!snapshot || typeof snapshot !== "object") return 1;
  if (Array.isArray(snapshot)) return snapshot.length;
  const obj = snapshot as Record<string, unknown>;
  if (typeof obj.totalArchivos === "number" && Number.isFinite(obj.totalArchivos) && obj.totalArchivos >= 0) {
    return Math.floor(obj.totalArchivos);
  }
  if (Array.isArray(obj.archivos)) return obj.archivos.length;
  if (obj.archivos && typeof obj.archivos === "object") {
    return Object.keys(obj.archivos as Record<string, unknown>).length;
  }
  return Object.keys(obj).length;
}

function escribirAtomicoSeguro(rutaDestino: string, contenidoUtf8: string): void {
  const dir = path.dirname(rutaDestino);
  const nombreTmp = `.tmp-${path.basename(rutaDestino)}-${randomBytes(6).toString("hex")}`;
  const rutaTmp = path.join(dir, nombreTmp);
  const flags =
    fsConstants.O_WRONLY |
    fsConstants.O_CREAT |
    fsConstants.O_EXCL |
    (fsConstants.O_NOFOLLOW ?? 0);

  let fd: number | null = null;
  try {
    fd = openSync(rutaTmp, flags, 0o600);
    const bytes = Buffer.from(contenidoUtf8, "utf8");
    writeSync(fd, bytes, 0, bytes.length, 0);
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(rutaTmp, rutaDestino);
  } catch (err) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // ignorar error al cerrar descriptor en limpieza
      }
    }
    try {
      if (existsSync(rutaTmp)) unlinkSync(rutaTmp);
    } catch {
      // ignorar error al borrar temporal en limpieza
    }
    throw err;
  }
}

function leerCheckpointArchivo<T>(
  rutaArchivo: string,
  idEsperado: string,
): { readonly registro: RegistroCheckpointDiscoV3<T>; readonly integro: boolean } {
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  let fd: number;
  try {
    fd = openSync(rutaArchivo, flags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      throw new ErrorCheckpointEspacio("NO_ENCONTRADO", `Checkpoint no encontrado: ${idEsperado}`);
    }
    if (code === "ELOOP") {
      throw new ErrorCheckpointEspacio("ENLACE_SIMBOLICO", `Checkpoint rechazado por enlace simbólico: ${idEsperado}`);
    }
    throw err;
  }

  let raw: string;
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new ErrorCheckpointEspacio("INTEGRIDAD_SHA256", "El archivo de checkpoint no es un fichero regular.");
    }
    if (st.size > MAX_BYTES_SNAPSHOT_CHECKPOINT + 64 * 1024) {
      throw new ErrorCheckpointEspacio("LIMITE_TAMANO", "El archivo de checkpoint excede el límite seguro.");
    }
    raw = readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ErrorCheckpointEspacio("INTEGRIDAD_SHA256", `JSON corrupto en checkpoint ${idEsperado}.`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ErrorCheckpointEspacio("INTEGRIDAD_SHA256", `Estructura inválida en checkpoint ${idEsperado}.`);
  }
  if (contieneClavePrototipoProfundo(parsed)) {
    throw new ErrorCheckpointEspacio("INTEGRIDAD_SHA256", `Clave de prototipo prohibida en checkpoint ${idEsperado}.`);
  }

  const rec = parsed as Partial<RegistroCheckpointDiscoV3<T>>;
  if (
    rec.version !== 1 ||
    rec.id !== idEsperado ||
    typeof rec.etiqueta !== "string" ||
    typeof rec.fechaIso !== "string" ||
    typeof rec.sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(rec.sha256) ||
    typeof rec.totalArchivos !== "number" ||
    typeof rec.tamanoBytes !== "number" ||
    rec.tamanoBytes < 0 ||
    rec.snapshot === undefined
  ) {
    throw new ErrorCheckpointEspacio(
      "INTEGRIDAD_SHA256",
      `Metadatos alterados o incompletos en checkpoint ${idEsperado}.`,
    );
  }

  const shaCalculado = calcularSha256Checkpoint({
    version: 1,
    id: rec.id,
    etiqueta: rec.etiqueta,
    fechaIso: rec.fechaIso,
    totalArchivos: rec.totalArchivos,
    snapshot: rec.snapshot,
  });

  const integro = compararSha256Constante(shaCalculado, rec.sha256);
  return {
    registro: rec as RegistroCheckpointDiscoV3<T>,
    integro,
  };
}

/**
 * Gestor reversible de Checkpoints SHA-256 sobre `path.join(dirDatos, "checkpoints")`.
 * Persistencia atómica JSON + verificación criptográfica SHA-256 en lectura y restauración.
 * NUNCA toca git ni ejecuta `git reset --hard`.
 */
export class GestorCheckpointsEspacio {
  readonly dirDatos: string;
  readonly dirCheckpoints: string;

  constructor(dirDatos: string) {
    this.dirDatos = validarDirectorioSinSymlink(dirDatos);
    this.dirCheckpoints = path.join(this.dirDatos, "checkpoints");
    this.asegurarCarpetaCheckpoints();
  }

  private asegurarCarpetaCheckpoints(): void {
    validarDirectorioSinSymlink(this.dirDatos);
    if (!existsSync(this.dirDatos)) {
      mkdirSync(this.dirDatos, { recursive: true, mode: 0o700 });
    }
    validarDirectorioSinSymlink(this.dirDatos);
    if (!existsSync(this.dirCheckpoints)) {
      mkdirSync(this.dirCheckpoints, { recursive: true, mode: 0o700 });
    }
    const st = lstatSync(this.dirCheckpoints);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new ErrorCheckpointEspacio(
        "ENLACE_SIMBOLICO",
        "La carpeta checkpoints no puede ser un enlace simbólico.",
      );
    }
  }

  /**
   * Crea un checkpoint reversible atómico con sello SHA-256 canónico.
   */
  async crearCheckpoint<T = Record<string, unknown>>(
    etiqueta: string,
    snapshot: T,
  ): Promise<ResumenCheckpointEspacioV3> {
    this.asegurarCarpetaCheckpoints();
    if (typeof etiqueta !== "string") {
      throw new ErrorCheckpointEspacio("ETIQUETA_INVALIDA", "La etiqueta debe ser una cadena de texto.");
    }
    const etiquetaLimpia = etiqueta.replace(RE_CONTROLES, "").trim();
    if (!etiquetaLimpia || etiquetaLimpia.length > MAX_CHARS_ETIQUETA_CHECKPOINT) {
      throw new ErrorCheckpointEspacio(
        "ETIQUETA_INVALIDA",
        `La etiqueta debe tener entre 1 y ${MAX_CHARS_ETIQUETA_CHECKPOINT} caracteres.`,
      );
    }
    if (snapshot === undefined || typeof snapshot === "function" || typeof snapshot === "symbol") {
      throw new ErrorCheckpointEspacio("SNAPSHOT_INVALIDO", "El snapshot debe ser serializable a JSON.");
    }
    if (contieneClavePrototipoProfundo(snapshot)) {
      throw new ErrorCheckpointEspacio("SNAPSHOT_INVALIDO", "El snapshot contiene claves de prototipo prohibidas.");
    }

    let snapshotClonado: T;
    let bytesSnapshot: number;
    try {
      const jsonSnap = JSON.stringify(snapshot);
      if (jsonSnap === undefined) {
        throw new Error("Snapshot no serializable.");
      }
      bytesSnapshot = Buffer.byteLength(jsonSnap, "utf8");
      if (bytesSnapshot > MAX_BYTES_SNAPSHOT_CHECKPOINT) {
        throw new ErrorCheckpointEspacio(
          "LIMITE_TAMANO",
          `El snapshot excede el tamaño máximo (${bytesSnapshot} > ${MAX_BYTES_SNAPSHOT_CHECKPOINT} bytes).`,
        );
      }
      snapshotClonado = JSON.parse(jsonSnap) as T;
    } catch (err) {
      if (err instanceof ErrorCheckpointEspacio) throw err;
      throw new ErrorCheckpointEspacio("SNAPSHOT_INVALIDO", "No se pudo serializar el snapshot a JSON.");
    }

    const ahora = new Date();
    const id = `chk-${ahora.getTime().toString(36)}-${randomBytes(4).toString("hex")}`;
    const fechaIso = ahora.toISOString();
    const totalArchivos = inferirTotalArchivos(snapshotClonado);
    const sha256 = calcularSha256Checkpoint({
      version: 1,
      id,
      etiqueta: etiquetaLimpia,
      fechaIso,
      totalArchivos,
      snapshot: snapshotClonado,
    });

    const registro: RegistroCheckpointDiscoV3<T> = {
      version: 1,
      id,
      etiqueta: etiquetaLimpia,
      fechaIso,
      sha256,
      totalArchivos,
      tamanoBytes: bytesSnapshot,
      snapshot: snapshotClonado,
    };

    const rutaDestino = path.join(this.dirCheckpoints, `${id}.json`);
    escribirAtomicoSeguro(rutaDestino, `${JSON.stringify(registro, null, 2)}\n`);

    return {
      id,
      etiqueta: etiquetaLimpia,
      fechaIso,
      sha256,
      totalArchivos,
      tamanoBytes: bytesSnapshot,
      integro: true,
    };
  }

  /**
   * Lista todos los checkpoints almacenados ordenados del más reciente al más antiguo,
   * verificando la integridad SHA-256 de cada registro sin seguir enlaces simbólicos.
   */
  async listarCheckpoints(): Promise<readonly ResumenCheckpointEspacioV3[]> {
    this.asegurarCarpetaCheckpoints();
    const entradas = readdirSync(this.dirCheckpoints);
    const lista: ResumenCheckpointEspacioV3[] = [];

    for (const nombre of entradas) {
      if (!nombre.endsWith(".json") || nombre.startsWith(".")) continue;
      const id = nombre.slice(0, -5);
      if (!RE_CHECKPOINT_ID.test(id)) continue;
      const ruta = path.join(this.dirCheckpoints, nombre);
      try {
        const st = lstatSync(ruta);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        const { registro, integro } = leerCheckpointArchivo<unknown>(ruta, id);
        lista.push({
          id: registro.id,
          etiqueta: registro.etiqueta,
          fechaIso: registro.fechaIso,
          sha256: registro.sha256,
          totalArchivos: registro.totalArchivos,
          tamanoBytes: registro.tamanoBytes,
          integro,
        });
      } catch {
        lista.push({
          id,
          etiqueta: "(checkpoint corrupto)",
          fechaIso: "",
          sha256: "",
          totalArchivos: 0,
          tamanoBytes: 0,
          integro: false,
        });
      }
    }

    return lista.sort((a, b) => {
      const cmpFecha = b.fechaIso.localeCompare(a.fechaIso);
      return cmpFecha !== 0 ? cmpFecha : b.id.localeCompare(a.id);
    });
  }

  /**
   * Restaura un checkpoint por `id` validando estrictamente formato de ID, ausencia de symlinks
   * e integridad criptográfica SHA-256 (fail-closed: lanza `ErrorCheckpointEspacio` si está manipulado).
   */
  async restaurarCheckpoint<T = Record<string, unknown>>(
    id: string,
  ): Promise<ResultadoRestauracionCheckpointV3<T>> {
    this.asegurarCarpetaCheckpoints();
    if (typeof id !== "string" || !RE_CHECKPOINT_ID.test(id)) {
      throw new ErrorCheckpointEspacio("ID_INVALIDO", `Identificador de checkpoint inválido: ${String(id)}`);
    }

    const ruta = path.join(this.dirCheckpoints, `${id}.json`);
    const { registro, integro } = leerCheckpointArchivo<T>(ruta, id);
    if (!integro) {
      throw new ErrorCheckpointEspacio(
        "INTEGRIDAD_SHA256",
        `Integridad SHA-256 inválida al restaurar checkpoint ${id}: el snapshot fue alterado.`,
      );
    }

    return {
      ok: true,
      id: registro.id,
      etiqueta: registro.etiqueta,
      fechaIso: registro.fechaIso,
      sha256: registro.sha256,
      totalArchivos: registro.totalArchivos,
      tamanoBytes: registro.tamanoBytes,
      verificadoSha256: true,
      snapshot: JSON.parse(JSON.stringify(registro.snapshot)) as T,
    };
  }
}

export function crearGestorCheckpointsEspacio(dirDatos: string): GestorCheckpointsEspacio {
  return new GestorCheckpointsEspacio(dirDatos);
}

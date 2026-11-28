// Pool multi-nodo heterogéneo con sondeo de seguridad inicial, ponderación por núcleos/RAM,
// cola dinámica con robo de trabajo (work-stealing) y circuit-breaker con cuarentena temporal.
// Combina trabajadores locales (`AislamientoBwrap` sobre copias efímeras) y nodos SSH remotos (`EjecutorRemoto`)
// garantizando orden determinista de resultados e integridad SHA-256 intacta de la carpeta local.
import { execFile, spawn } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, freemem, tmpdir } from "node:os";
import path from "node:path";
import type { PerfilAislamiento } from "../contratos/index.js";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import { diferenciaIntegridad, huellaIntegridad, type HuellaIntegridad } from "../dirigir/integridad.js";
import { diagnosticarNodo, type DiagnosticoNodo, type OpcionesDoctorNodo } from "./doctor-nodo.js";
import {
  EXCLUSIONES_SYNC_OBLIGATORIAS,
  type EjecutorRemoto,
  type IntegridadLocalRemota,
  type ResultadoOrdenRemota,
} from "./ejecutor-remoto.js";
import { construirEntornoSsh, ErrorSeguridadSsh, filtrarEntornoRemoto } from "./transporte-ssh.js";

export type DefinicionNodoRemoto = {
  readonly id: string;
  readonly tipo: "remoto";
  readonly ejecutor: EjecutorRemoto;
  readonly opcionesDoctor?: OpcionesDoctorNodo;
  /** Tope superior opcional de concurrencia simultánea en este nodo (entero >= 1). */
  readonly maxConcurrencia?: number;
  /** Sobrescritura opcional de núcleos efectivos para pruebas/cuotas (entero >= 1). */
  readonly nucleosEfectivos?: number;
  /** Sobrescritura opcional de RAM disponible efectiva en MB para pruebas/cuotas (> 0). */
  readonly ramDisponibleMbEfectiva?: number;
};

export type DefinicionNodoLocal = {
  readonly id: string;
  readonly tipo: "local";
  /** Aislamiento local (por defecto `new AislamientoBwrap()`). */
  readonly aislamiento?: Aislamiento;
  /** Carpeta base temporal para copias efímeras locales (nunca muta la carpeta de trabajo real). */
  readonly baseLocalCopias?: string;
  readonly maxConcurrencia?: number;
  readonly nucleosEfectivos?: number;
  readonly ramDisponibleMbEfectiva?: number;
  readonly binarioTar?: string;
};

export type DefinicionNodoPool = DefinicionNodoRemoto | DefinicionNodoLocal;

export type OpcionesPoolNodos = {
  readonly nodos: readonly DefinicionNodoPool[];
  /** Si `true` (por defecto), descarta nodos remotos con `SSHD_PASSWORD_AUTH_ACTIVO` o `SSHD_KBD_INTERACTIVE_ACTIVO`. */
  readonly exigirSshEndurecido?: boolean;
  /** Si `true` (por defecto), descarta nodos remotos cuyo usuario pertenezca a grupos privilegiados (`sudo`, `docker`, etc.). */
  readonly exigirUsuarioSinPrivilegios?: boolean;
  /** RAM estimada por tarea simultánea para ponderar la concurrencia de cada nodo (por defecto `512` MB). */
  readonly ramPorTareaMb?: number;
  /** Tope global de concurrencia por nodo (por defecto `16`). */
  readonly topeConcurrenciaPorNodo?: number;
  /** Fallos de infraestructura consecutivos para abrir el circuit-breaker y cuarentenar el nodo (por defecto `1`). */
  readonly umbralCircuitBreaker?: number;
  /** Duración de la cuarentena temporal de un nodo caído en ms (por defecto `30_000` ms). */
  readonly duracionCuarentenaMs?: number;
  /** Reintentos máximos por tarea ante caída/timeout de nodo (por defecto `2`). */
  readonly maxReintentosPorTarea?: number;
  /** Tiempo máximo de espera si TODOS los nodos quedan en cuarentena simultáneamente (por defecto `5_000` ms). */
  readonly plazoEsperaCuarentenaMs?: number;
  /** Reloj inyectable (para pruebas deterministas). */
  readonly ahora?: () => number;
};

export type TareaPool = {
  readonly id: string;
  readonly orden: string;
  readonly carpeta: string;
  readonly perfil?: PerfilAislamiento;
  readonly red?: boolean;
  readonly plazoMs?: number;
  readonly topeSalida?: number;
  readonly entorno?: NodeJS.ProcessEnv;
  readonly entornoExtra?: Readonly<Record<string, string>>;
  readonly entrada?: string;
};

export type OpcionesLotePool = {
  readonly senal?: AbortSignal;
};

export type EstadoNodoPool = "sano" | "cuarentena" | "descartado";

export type TelemetriaNodoPool = {
  readonly id: string;
  readonly tipo: "remoto" | "local";
  readonly estado: EstadoNodoPool;
  readonly motivoDescarte?: string;
  readonly concurrenciaAsignada: number;
  readonly nucleosDetectados: number | null;
  readonly ramDisponibleMb: number | null;
  readonly tareasCompletadas: number;
  readonly tareasFallidas: number;
  readonly tareasRobadas: number;
  readonly fallosInfraestructura: number;
  readonly fallosRecuperados: number;
  readonly vecesEnCuarentena: number;
  readonly cuarentenaHastaMs: number | null;
  readonly msTotal: number;
  readonly msMedios: number;
  readonly diagnostico?: DiagnosticoNodo;
};

export type ResultadoTareaPool = {
  readonly tareaId: string;
  readonly nodoId: string;
  readonly intentos: number;
  readonly robada: boolean;
  readonly recuperadaDeFallos: number;
  readonly nodosFallidos: readonly string[];
  readonly resultado: ResultadoOrdenRemota;
};

export type ResultadoLotePool = {
  readonly ok: boolean;
  readonly totalTareas: number;
  readonly tareasCompletadas: number;
  readonly tareasFallidas: number;
  readonly fallosRecuperados: number;
  readonly tareasRobadas: number;
  readonly msTotal: number;
  readonly resultados: readonly ResultadoTareaPool[];
  readonly telemetriaNodos: readonly TelemetriaNodoPool[];
  readonly integridadLocal: Readonly<Record<string, IntegridadLocalRemota>>;
  readonly integridadLocalIntacta: boolean;
};

type EstadoCircuito = "cerrado" | "abierto" | "semi-abierto";

type NodoInterno = {
  readonly def: DefinicionNodoPool;
  readonly ordenRegistro: number;
  readonly aislamientoLocal?: Aislamiento;
  descartado: boolean;
  motivoDescarte?: string;
  diagnostico?: DiagnosticoNodo;
  nucleosDetectados: number | null;
  ramDisponibleMb: number | null;
  concurrenciaAsignada: number;
  circuito: EstadoCircuito;
  fallosConsecutivos: number;
  cuarentenaHastaMs: number | null;
  sondaEnCurso: boolean;
  vecesEnCuarentenaTotal: number;
};

type ContadoresNodoLote = {
  tareasCompletadas: number;
  tareasFallidas: number;
  tareasRobadas: number;
  fallosInfraestructura: number;
  fallosRecuperados: number;
  vecesEnCuarentena: number;
  msTotal: number;
};

type TrabajoEnCola = {
  readonly indice: number;
  readonly tarea: TareaPool;
  intentos: number;
  readonly nodosFallidos: Set<string>;
  readonly historialFallidos: string[];
  origenNodoId?: string;
  ultimoResultado?: ResultadoOrdenRemota;
  ultimoNodoId?: string;
};

const ID_NODO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CODIGOS_CRITICOS_SSH = new Set(["SSHD_PASSWORD_AUTH_ACTIVO", "SSHD_KBD_INTERACTIVE_ACTIVO"]);
const GIT_ENV_NEUTRAL = {
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const GIT_FLAGS_NEUTRAL = [
  "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false",
  "-c", "core.attributesFile=/dev/null",
  "-c", "core.excludesFile=/dev/null",
  "-c", "core.autocrlf=false",
  "-c", "diff.external=",
] as const;

function validarEnteroPositivo(valor: number, campo: string, minimo = 1): number {
  if (!Number.isFinite(valor) || !Number.isInteger(valor) || valor < minimo) {
    throw new Error(`${campo} debe ser un entero >= ${minimo} (recibido: ${String(valor)})`);
  }
  return valor;
}

function validarNumeroPositivo(valor: number, campo: string, minimo = 0): number {
  if (!Number.isFinite(valor) || valor < minimo) {
    throw new Error(`${campo} debe ser un número finito >= ${minimo} (recibido: ${String(valor)})`);
  }
  return valor;
}

/** Pondera la concurrencia de un nodo según núcleos disponibles, RAM libre y tope configurado. */
export function calcularConcurrenciaNodo(p: {
  readonly nucleos: number | null;
  readonly ramDisponibleMb: number | null;
  readonly ramPorTareaMb: number;
  readonly topeGlobal: number;
  readonly maxConcurrencia?: number;
}): number {
  const ramPorTarea = validarNumeroPositivo(p.ramPorTareaMb, "ramPorTareaMb", 1);
  const topeGlobal = validarEnteroPositivo(p.topeGlobal, "topeConcurrenciaPorNodo", 1);
  const porNucleos = p.nucleos !== null && Number.isFinite(p.nucleos) && p.nucleos >= 1 ? Math.floor(p.nucleos) : 1;
  const porRam =
    p.ramDisponibleMb !== null && Number.isFinite(p.ramDisponibleMb) && p.ramDisponibleMb >= 0
      ? Math.max(1, Math.floor(p.ramDisponibleMb / ramPorTarea))
      : porNucleos;
  let calculada = Math.max(1, Math.min(porNucleos, porRam, topeGlobal));
  if (p.maxConcurrencia !== undefined) {
    const cap = validarEnteroPositivo(p.maxConcurrencia, "maxConcurrencia", 1);
    calculada = Math.min(calculada, cap);
  }
  return calculada;
}

/** Evalúa si un diagnóstico de nodo remoto cumple la política de seguridad y aislamiento del pool. */
export function evaluarSeguridadNodoRemoto(
  diag: DiagnosticoNodo,
  politica: { readonly exigirSshEndurecido: boolean; readonly exigirUsuarioSinPrivilegios: boolean },
): { readonly apto: boolean; readonly motivo?: string } {
  if (!diag.autenticacionLlave.ok || diag.estado === "inalcanzable") {
    return { apto: false, motivo: `nodo inalcanzable o fallo de llave: ${diag.autenticacionLlave.detalle ?? diag.estado}` };
  }
  const codigos = new Set(diag.hallazgos.map((h) => h.codigo));
  if (diag.aislamientoUsuario.esRoot || codigos.has("USUARIO_REMOTO_ROOT")) {
    return { apto: false, motivo: "USUARIO_REMOTO_ROOT: prohibido ejecutar tareas como root" };
  }
  if (politica.exigirSshEndurecido) {
    for (const c of CODIGOS_CRITICOS_SSH) {
      if (codigos.has(c)) {
        return { apto: false, motivo: `${c}: el servidor sshd permite autenticación por contraseña o interactiva` };
      }
    }
    if (diag.sshd.passwordAuthentication === "yes") {
      return { apto: false, motivo: "SSHD_PASSWORD_AUTH_ACTIVO: PasswordAuthentication activo en sshd" };
    }
    if (diag.sshd.kbdInteractiveAuthentication === "yes") {
      return { apto: false, motivo: "SSHD_KBD_INTERACTIVE_ACTIVO: KbdInteractiveAuthentication activo en sshd" };
    }
  }
  if (politica.exigirUsuarioSinPrivilegios && (diag.aislamientoUsuario.gruposPrivilegiados.length > 0 || codigos.has("GRUPOS_PRIVILEGIADOS"))) {
    return {
      apto: false,
      motivo: `GRUPOS_PRIVILEGIADOS: usuario pertenece a ${diag.aislamientoUsuario.gruposPrivilegiados.join(", ")}`,
    };
  }
  if (!diag.aislamientoUsuario.bwrapFuncional && !diag.aislamientoUsuario.podmanRootless) {
    return { apto: false, motivo: "SIN_AISLAMIENTO_REMOTO: falta bwrap funcional o podman rootless" };
  }
  if (!diag.herramientas.tar.presente) {
    return { apto: false, motivo: "FALTA_TAR: falta tar para sincronizar copias efímeras" };
  }
  if (codigos.has("DISCO_INSUFICIENTE")) {
    return { apto: false, motivo: `DISCO_INSUFICIENTE: ${String(diag.recursos.discoLibreMb)} MB libres` };
  }
  if (codigos.has("RAM_INSUFICIENTE")) {
    return { apto: false, motivo: `RAM_INSUFICIENTE: ${String(diag.recursos.ramDisponibleMb)} MB disponibles` };
  }
  return { apto: true };
}

/** Determina si el resultado de una orden refleja un fallo de infraestructura/nodo (candidato a cuarentena y reintento). */
function esFalloInfraestructura(res: ResultadoOrdenRemota): boolean {
  if (res.abortado) return false;
  if (!res.integridadLocal.intacta) return false;
  if (res.noEjecutada !== undefined) return true;
  if (res.vencio) return true;
  if (res.codigo === 255) return true;
  return false;
}

function ejecutarGitLocal(args: readonly string[], envExtra: Record<string, string>): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      [...GIT_FLAGS_NEUTRAL, ...args],
      {
        env: { ...construirEntornoSsh(process.env), ...GIT_ENV_NEUTRAL, ...envExtra },
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
        timeout: 30_000,
      },
      (err, stdout, stderr) => resolve({ ok: !err, stdout, stderr }),
    );
  });
}

async function copiarLocalConTar(origenReal: string, destinoTrabajo: string, binarioTar: string): Promise<void> {
  const argsOrigen = [
    "-cf",
    "-",
    ...EXCLUSIONES_SYNC_OBLIGATORIAS.map((e) => `--exclude=${e}`),
    "-C",
    origenReal,
    ".",
  ];
  const argsDestino = ["-xf", "-", "--no-same-owner", "-C", destinoTrabajo];
  const env = construirEntornoSsh(process.env);
  const tarOut = spawn(binarioTar, argsOrigen, { env, stdio: ["ignore", "pipe", "pipe"] });
  const tarIn = spawn(binarioTar, argsDestino, { env, stdio: ["pipe", "ignore", "pipe"] });

  const errOut: Buffer[] = [];
  const errIn: Buffer[] = [];
  tarOut.stderr?.on("data", (b: Buffer) => errOut.push(b));
  tarIn.stderr?.on("data", (b: Buffer) => errIn.push(b));
  tarIn.stdin?.on("error", () => undefined);
  tarOut.stdout?.pipe(tarIn.stdin!);

  const [c1, c2] = await Promise.all([
    new Promise<number | null>((res, rej) => {
      tarOut.once("error", (err) => {
        try { tarIn.kill("SIGKILL"); } catch { /* ya cerró */ }
        rej(err);
      });
      tarOut.once("close", (codigo) => {
        if (codigo !== 0 && tarIn.exitCode === null) {
          try { tarIn.kill("SIGKILL"); } catch { /* ya cerró */ }
        }
        res(codigo);
      });
    }),
    new Promise<number | null>((res, rej) => {
      tarIn.once("error", (err) => {
        try { tarOut.kill("SIGKILL"); } catch { /* ya cerró */ }
        rej(err);
      });
      tarIn.once("close", (codigo) => {
        if (codigo !== 0 && tarOut.exitCode === null) {
          try { tarOut.kill("SIGKILL"); } catch { /* ya cerró */ }
        }
        res(codigo);
      });
    }),
  ]);
  if (c1 !== 0 || c2 !== 0) {
    throw new Error(
      `copia efímera local falló (tar ${String(c1)}/${String(c2)}): ${Buffer.concat([...errOut, ...errIn]).toString("utf8").trim()}`,
    );
  }
}

function estaDentro(padre: string, hijo: string): boolean {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function validarYPrepararBaseLocal(baseLocal: string, realLocal: string, uid: number): Promise<string> {
  if (!baseLocal || baseLocal.includes("..") || /[\x00-\x1f\x7f]/.test(baseLocal)) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_INVALIDA", `baseLocalCopias no es una ruta segura: ${baseLocal}`);
  }
  const absBase = path.resolve(baseLocal);
  if (estaDentro(realLocal, absBase)) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_DENTRO_CARPETA", `baseLocalCopias no puede estar dentro de la carpeta local: ${baseLocal}`);
  }

  // Valida el ancestro existente más profundo ANTES de ejecutar cualquier mkdir/chmod.
  const segmentosPendientes: string[] = [];
  let ancestro = absBase;
  let stAncestro = await lstat(ancestro).catch(() => null);
  while (!stAncestro) {
    segmentosPendientes.push(path.basename(ancestro));
    const padre = path.dirname(ancestro);
    if (padre === ancestro) break;
    ancestro = padre;
    stAncestro = await lstat(ancestro).catch(() => null);
  }
  if (!stAncestro) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_INVALIDA", `no existe ningún ancestro válido para baseLocalCopias: ${baseLocal}`);
  }

  const realAncestro = await realpath(ancestro).catch(() => null);
  if (!realAncestro) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_ENLACE", `no se pudo resolver ancestro de baseLocalCopias: ${baseLocal}`);
  }
  const rutaProyectada = path.join(realAncestro, ...segmentosPendientes.slice().reverse());
  if (estaDentro(realLocal, rutaProyectada)) {
    throw new ErrorSeguridadSsh(
      "BASE_LOCAL_DENTRO_CARPETA",
      `baseLocalCopias resuelve dentro de la carpeta local (posible symlink padre): ${baseLocal}`,
    );
  }
  if (stAncestro.isSymbolicLink() || !stAncestro.isDirectory()) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_ENLACE", `baseLocalCopias o su ancestro es un enlace simbólico o no es directorio: ${baseLocal}`);
  }
  const esDirStickySistema = ancestro !== absBase && (stAncestro.mode & 0o1000) !== 0;
  if (process.getuid && stAncestro.uid !== uid && !esDirStickySistema) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_DUENO", `el ancestro de baseLocalCopias pertenece a otro usuario: ${ancestro}`);
  }

  await mkdir(absBase, { recursive: true, mode: 0o700 });
  const stBaseDespues = await lstat(absBase);
  if (stBaseDespues.isSymbolicLink() || !stBaseDespues.isDirectory()) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_ENLACE", `baseLocalCopias no es un directorio seguro: ${baseLocal}`);
  }
  if (process.getuid && stBaseDespues.uid !== uid) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_DUENO", `baseLocalCopias pertenece a otro usuario: ${baseLocal}`);
  }
  await chmod(absBase, 0o700);
  const realBaseLocal = await realpath(absBase);
  if (estaDentro(realLocal, realBaseLocal)) {
    throw new ErrorSeguridadSsh("BASE_LOCAL_DENTRO_CARPETA", `baseLocalCopias no puede estar dentro de la carpeta local: ${baseLocal}`);
  }
  return realBaseLocal;
}

/** Ejecuta una tarea en un nodo local `bwrap` sobre una copia efímera aislada, devolviendo `cambioDiff` y dejando la carpeta original intacta. */
async function ejecutarEnNodoLocal(
  nodo: NodoInterno,
  tarea: TareaPool,
  senal?: AbortSignal,
): Promise<ResultadoOrdenRemota> {
  if (nodo.def.tipo !== "local" || !nodo.aislamientoLocal) {
    throw new Error(`nodo ${nodo.def.id} no es un nodo local válido`);
  }
  const inicio = Date.now();
  const realLocal = await realpath(tarea.carpeta);
  const perfil: PerfilAislamiento = tarea.perfil ?? "escritura-en-copia";

  // Valida entornoExtra con las mismas reglas estrictas que el ejecutor remoto (jamás secretos ni PATH/HOME).
  const entornoExtraSeguro = tarea.entornoExtra ? filtrarEntornoRemoto({}, tarea.entornoExtra) : undefined;
  const huellaAntes = await huellaIntegridad(realLocal);

  if (perfil === "completo") {
    const huellaDespues = await huellaIntegridad(realLocal);
    const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
    return {
      codigo: null,
      senal: null,
      salida: "",
      vencio: false,
      abortado: false,
      truncada: false,
      ms: Date.now() - inicio,
      aislado: false,
      perfil,
      noEjecutada: "el perfil «completo» sin aislamiento está deshabilitado en el pool de nodos",
      cambioDiff: "",
      integridadLocal: {
        intacta: huellaAntes.sha256 === huellaDespues.sha256 && difs.length === 0,
        sha256Antes: huellaAntes.sha256,
        sha256Despues: huellaDespues.sha256,
        diferencias: difs,
      },
      motorAislamiento: "ninguno",
      copiaRemotaLimpiada: true,
    };
  }

  const uid = process.getuid?.() ?? 0;
  const baseLocal = nodo.def.baseLocalCopias ?? path.join(tmpdir(), `esme-pool-local-${uid}`);
  const baseLocalSegura = await validarYPrepararBaseLocal(baseLocal, realLocal, uid);

  const raiz = await mkdtemp(path.join(baseLocalSegura, "esme-local-"));
  const trabajo = path.join(raiz, "trabajo");
  const gitDir = path.join(raiz, "git");
  let cambioDiff = "";
  let limpia = false;

  try {
    await chmod(raiz, 0o700);
    await mkdir(trabajo, { mode: 0o700 });
    await copiarLocalConTar(realLocal, trabajo, nodo.def.binarioTar ?? "tar");

    const gitEnv = { GIT_DIR: gitDir, GIT_WORK_TREE: trabajo };
    let baseTree = "";
    const initRes = await ejecutarGitLocal(["init", "-q", "--bare", gitDir], {});
    if (initRes.ok) {
      await mkdir(path.join(gitDir, "info"), { recursive: true });
      await writeFile(path.join(gitDir, "info", "attributes"), "* -text -filter -ident -eol\n", { mode: 0o600 });
      await ejecutarGitLocal(["add", "-A", "-f"], gitEnv);
      const wt = await ejecutarGitLocal(["write-tree"], gitEnv);
      if (wt.ok) baseTree = wt.stdout.trim();
    }

    const r = await nodo.aislamientoLocal.ejecutar(tarea.orden, perfil, {
      carpeta: trabajo,
      red: tarea.red === true,
      senal,
      plazoMs: tarea.plazoMs,
      topeSalida: tarea.topeSalida,
      entorno: tarea.entorno,
      entornoExtra: entornoExtraSeguro,
      entrada: tarea.entrada,
    });

    if (perfil !== "solo-lectura" && baseTree) {
      await ejecutarGitLocal(["add", "-A", "-f"], gitEnv);
      const diffRes = await ejecutarGitLocal(
        ["diff", "--cached", "--no-ext-diff", "--no-textconv", "--no-renames", "--binary", baseTree],
        gitEnv,
      );
      if (diffRes.ok) cambioDiff = diffRes.stdout;
    }

    await rm(raiz, { recursive: true, force: true });
    limpia = true;

    const huellaDespues = await huellaIntegridad(realLocal);
    const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
    const intacta = huellaAntes.sha256 === huellaDespues.sha256 && difs.length === 0;

    return {
      ...r,
      ms: Date.now() - inicio,
      ...(!intacta ? { noEjecutada: `violación de integridad local: ${difs.join(", ")}` } : {}),
      cambioDiff,
      integridadLocal: {
        intacta,
        sha256Antes: huellaAntes.sha256,
        sha256Despues: huellaDespues.sha256,
        diferencias: difs,
      },
      motorAislamiento: r.aislado ? "bwrap" : "ninguno",
      copiaRemotaLimpiada: limpia,
    };
  } finally {
    if (!limpia) {
      await rm(raiz, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

export class PoolNodosEjecucion {
  private readonly nodos: NodoInterno[];
  private readonly exigirSshEndurecido: boolean;
  private readonly exigirUsuarioSinPrivilegios: boolean;
  private readonly ramPorTareaMb: number;
  private readonly topeConcurrenciaPorNodo: number;
  private readonly umbralCircuitBreaker: number;
  private readonly duracionCuarentenaMs: number;
  private readonly maxReintentosPorTarea: number;
  private readonly plazoEsperaCuarentenaMs: number;
  private readonly ahora: () => number;
  private sondeado = false;
  private sondeoEnCurso: Promise<readonly TelemetriaNodoPool[]> | undefined;

  constructor(opciones: OpcionesPoolNodos) {
    if (!opciones || !Array.isArray(opciones.nodos) || opciones.nodos.length === 0) {
      throw new Error("PoolNodosEjecucion requiere al menos un nodo");
    }

    this.exigirSshEndurecido = opciones.exigirSshEndurecido !== false;
    this.exigirUsuarioSinPrivilegios = opciones.exigirUsuarioSinPrivilegios !== false;
    this.ramPorTareaMb = validarNumeroPositivo(opciones.ramPorTareaMb ?? 512, "ramPorTareaMb", 1);
    this.topeConcurrenciaPorNodo = validarEnteroPositivo(opciones.topeConcurrenciaPorNodo ?? 16, "topeConcurrenciaPorNodo", 1);
    this.umbralCircuitBreaker = validarEnteroPositivo(opciones.umbralCircuitBreaker ?? 1, "umbralCircuitBreaker", 1);
    this.duracionCuarentenaMs = validarNumeroPositivo(opciones.duracionCuarentenaMs ?? 30_000, "duracionCuarentenaMs", 10);
    this.maxReintentosPorTarea = validarEnteroPositivo(opciones.maxReintentosPorTarea ?? 2, "maxReintentosPorTarea", 0);
    this.plazoEsperaCuarentenaMs = validarNumeroPositivo(opciones.plazoEsperaCuarentenaMs ?? 5_000, "plazoEsperaCuarentenaMs", 0);
    this.ahora = opciones.ahora ?? (() => Date.now());

    const idsVistos = new Set<string>();
    this.nodos = opciones.nodos.map((def, idx) => {
      if (!def.id || !ID_NODO_VALIDO.test(def.id)) {
        throw new Error(`id de nodo no válido: ${String(def.id)}`);
      }
      if (idsVistos.has(def.id)) {
        throw new Error(`id de nodo duplicado en el pool: ${def.id}`);
      }
      idsVistos.add(def.id);
      if (def.maxConcurrencia !== undefined) validarEnteroPositivo(def.maxConcurrencia, `maxConcurrencia(${def.id})`, 1);
      if (def.nucleosEfectivos !== undefined) validarEnteroPositivo(def.nucleosEfectivos, `nucleosEfectivos(${def.id})`, 1);
      if (def.ramDisponibleMbEfectiva !== undefined) {
        validarNumeroPositivo(def.ramDisponibleMbEfectiva, `ramDisponibleMbEfectiva(${def.id})`, 1);
      }
      if (def.tipo === "local" && def.binarioTar !== undefined) {
        if (!def.binarioTar || def.binarioTar.startsWith("-") || /[;&|`$<>()'"\\*\s\x00-\x1f\x7f]/.test(def.binarioTar)) {
          throw new ErrorSeguridadSsh("BINARIO_TAR_INVALIDO", `binario tar no válido en nodo ${def.id}: ${def.binarioTar}`);
        }
      }

      return {
        def,
        ordenRegistro: idx,
        aislamientoLocal: def.tipo === "local" ? (def.aislamiento ?? new AislamientoBwrap()) : undefined,
        descartado: false,
        nucleosDetectados: null,
        ramDisponibleMb: null,
        concurrenciaAsignada: 0,
        circuito: "cerrado",
        fallosConsecutivos: 0,
        cuarentenaHastaMs: null,
        sondaEnCurso: false,
        vecesEnCuarentenaTotal: 0,
      };
    });
  }

  /** Sondea todos los nodos en paralelo con `diagnosticarNodo` (remotos) / `disponible` (locales), descarta inseguros y pondera concurrencia. */
  async sondearNodos(senal?: AbortSignal): Promise<readonly TelemetriaNodoPool[]> {
    if (this.sondeoEnCurso) return this.sondeoEnCurso;

    this.sondeoEnCurso = (async () => {
      await Promise.all(
        this.nodos.map(async (nodo) => {
          nodo.descartado = false;
          nodo.motivoDescarte = undefined;
          nodo.diagnostico = undefined;
          nodo.circuito = "cerrado";
          nodo.fallosConsecutivos = 0;
          nodo.cuarentenaHastaMs = null;
          nodo.sondaEnCurso = false;

          if (nodo.def.tipo === "remoto") {
            const diag = await diagnosticarNodo(nodo.def.ejecutor.transporte, {
              baseRemota: nodo.def.ejecutor.baseRemota,
              ...nodo.def.opcionesDoctor,
              senal,
            });
            nodo.diagnostico = diag;
            const nucleos = nodo.def.nucleosEfectivos ?? diag.recursos.nucleos ?? null;
            const ramMb = nodo.def.ramDisponibleMbEfectiva ?? diag.recursos.ramDisponibleMb ?? null;
            nodo.nucleosDetectados = nucleos;
            nodo.ramDisponibleMb = ramMb;

            const evalSeg = evaluarSeguridadNodoRemoto(diag, {
              exigirSshEndurecido: this.exigirSshEndurecido,
              exigirUsuarioSinPrivilegios: this.exigirUsuarioSinPrivilegios,
            });
            if (!evalSeg.apto) {
              nodo.descartado = true;
              nodo.motivoDescarte = evalSeg.motivo;
              nodo.concurrenciaAsignada = 0;
              return;
            }
            nodo.concurrenciaAsignada = calcularConcurrenciaNodo({
              nucleos,
              ramDisponibleMb: ramMb,
              ramPorTareaMb: this.ramPorTareaMb,
              topeGlobal: this.topeConcurrenciaPorNodo,
              maxConcurrencia: nodo.def.maxConcurrencia,
            });
          } else {
            const estado = await nodo.aislamientoLocal!.disponible();
            const nucleosLocal = nodo.def.nucleosEfectivos ?? (typeof availableParallelism === "function" ? availableParallelism() : cpus().length);
            const ramLocalMb = nodo.def.ramDisponibleMbEfectiva ?? Math.floor(freemem() / (1024 * 1024));
            nodo.nucleosDetectados = nucleosLocal;
            nodo.ramDisponibleMb = ramLocalMb;

            if (!estado.disponible) {
              nodo.descartado = true;
              nodo.motivoDescarte = `SIN_AISLAMIENTO_LOCAL: ${estado.motivo ?? "no disponible"}`;
              nodo.concurrenciaAsignada = 0;
              return;
            }
            nodo.concurrenciaAsignada = calcularConcurrenciaNodo({
              nucleos: nucleosLocal,
              ramDisponibleMb: ramLocalMb,
              ramPorTareaMb: this.ramPorTareaMb,
              topeGlobal: this.topeConcurrenciaPorNodo,
              maxConcurrencia: nodo.def.maxConcurrencia,
            });
          }
        }),
      );

      this.sondeado = true;
      return this.estadoNodos();
    })();

    try {
      return await this.sondeoEnCurso;
    } finally {
      this.sondeoEnCurso = undefined;
    }
  }

  private estadoVisibleNodo(nodo: NodoInterno, ahoraMs: number): EstadoNodoPool {
    if (nodo.descartado) return "descartado";
    if (nodo.circuito === "abierto" && (nodo.cuarentenaHastaMs === null || ahoraMs < nodo.cuarentenaHastaMs)) {
      return "cuarentena";
    }
    return "sano";
  }

  /** Instantánea actual del estado de todos los nodos del pool. */
  estadoNodos(): readonly TelemetriaNodoPool[] {
    const t = this.ahora();
    return this.nodos.map((n) => ({
      id: n.def.id,
      tipo: n.def.tipo,
      estado: this.estadoVisibleNodo(n, t),
      ...(n.motivoDescarte ? { motivoDescarte: n.motivoDescarte } : {}),
      concurrenciaAsignada: n.concurrenciaAsignada,
      nucleosDetectados: n.nucleosDetectados,
      ramDisponibleMb: n.ramDisponibleMb,
      tareasCompletadas: 0,
      tareasFallidas: 0,
      tareasRobadas: 0,
      fallosInfraestructura: 0,
      fallosRecuperados: 0,
      vecesEnCuarentena: n.vecesEnCuarentenaTotal,
      cuarentenaHastaMs: n.circuito === "abierto" ? n.cuarentenaHastaMs : null,
      msTotal: 0,
      msMedios: 0,
      ...(n.diagnostico ? { diagnostico: n.diagnostico } : {}),
    }));
  }

  /** Ejecuta un lote de tareas con cola work-stealing, circuit-breaker, cuarentena, orden determinista e integridad SHA-256 local. */
  async ejecutarLote(tareas: readonly TareaPool[], opcionesLote: OpcionesLotePool = {}): Promise<ResultadoLotePool> {
    const inicioLote = this.ahora();
    const idsTareas = new Set<string>();
    for (const t of tareas) {
      if (!t.id || t.id.trim() === "") throw new Error("toda tarea del pool debe tener un id no vacío");
      if (idsTareas.has(t.id)) throw new Error(`id de tarea duplicado en el lote: ${t.id}`);
      idsTareas.add(t.id);
      if (t.entornoExtra) {
        filtrarEntornoRemoto({}, t.entornoExtra);
      }
    }

    if (!this.sondeado) {
      await this.sondearNodos(opcionesLote.senal);
    }

    // Valida carpetas únicas y calcula huella SHA-256 local ANTES del lote
    const carpetasUnicas = new Map<string, HuellaIntegridad>();
    const rutaRealPorTarea = new Map<string, string>();
    for (const t of tareas) {
      const realDir = await realpath(t.carpeta);
      if (!(await stat(realDir)).isDirectory()) {
        throw new Error(`la carpeta de trabajo no es un directorio: ${t.carpeta}`);
      }
      rutaRealPorTarea.set(t.id, realDir);
      if (!carpetasUnicas.has(realDir)) {
        carpetasUnicas.set(realDir, await huellaIntegridad(realDir));
      }
    }

    const contadores = new Map<string, ContadoresNodoLote>();
    for (const n of this.nodos) {
      contadores.set(n.def.id, {
        tareasCompletadas: 0,
        tareasFallidas: 0,
        tareasRobadas: 0,
        fallosInfraestructura: 0,
        fallosRecuperados: 0,
        vecesEnCuarentena: 0,
        msTotal: 0,
      });
    }

    const construirIntegridadFinal = async (): Promise<{
      readonly mapa: Readonly<Record<string, IntegridadLocalRemota>>;
      readonly intacta: boolean;
    }> => {
      const mapa: Record<string, IntegridadLocalRemota> = {};
      let intacta = true;
      for (const [dir, antes] of carpetasUnicas) {
        const despues = await huellaIntegridad(dir);
        const difs = diferenciaIntegridad(antes, despues);
        const ok = antes.sha256 === despues.sha256 && difs.length === 0;
        if (!ok) intacta = false;
        mapa[dir] = { intacta: ok, sha256Antes: antes.sha256, sha256Despues: despues.sha256, diferencias: difs };
      }
      return { mapa, intacta };
    };

    const construirTelemetria = (): readonly TelemetriaNodoPool[] => {
      const tAhora = this.ahora();
      return this.nodos.map((n) => {
        const c = contadores.get(n.def.id)!;
        const totalEjec = c.tareasCompletadas + c.tareasFallidas;
        return {
          id: n.def.id,
          tipo: n.def.tipo,
          estado: this.estadoVisibleNodo(n, tAhora),
          ...(n.motivoDescarte ? { motivoDescarte: n.motivoDescarte } : {}),
          concurrenciaAsignada: n.concurrenciaAsignada,
          nucleosDetectados: n.nucleosDetectados,
          ramDisponibleMb: n.ramDisponibleMb,
          tareasCompletadas: c.tareasCompletadas,
          tareasFallidas: c.tareasFallidas,
          tareasRobadas: c.tareasRobadas,
          fallosInfraestructura: c.fallosInfraestructura,
          fallosRecuperados: c.fallosRecuperados,
          vecesEnCuarentena: c.vecesEnCuarentena,
          cuarentenaHastaMs: n.circuito === "abierto" ? n.cuarentenaHastaMs : null,
          msTotal: c.msTotal,
          msMedios: totalEjec > 0 ? Math.round(c.msTotal / totalEjec) : 0,
          ...(n.diagnostico ? { diagnostico: n.diagnostico } : {}),
        };
      });
    };

    if (tareas.length === 0) {
      const integ = await construirIntegridadFinal();
      return {
        ok: true,
        totalTareas: 0,
        tareasCompletadas: 0,
        tareasFallidas: 0,
        fallosRecuperados: 0,
        tareasRobadas: 0,
        msTotal: this.ahora() - inicioLote,
        resultados: [],
        telemetriaNodos: construirTelemetria(),
        integridadLocal: integ.mapa,
        integridadLocalIntacta: integ.intacta,
      };
    }

    const nodosHabilitados = this.nodos.filter((n) => !n.descartado && n.concurrenciaAsignada > 0);
    if (nodosHabilitados.length === 0) {
      const motivos = this.nodos.map((n) => `${n.def.id}: ${n.motivoDescarte ?? "sin capacidad"}`).join("; ");
      throw new Error(`no hay nodos sanos disponibles en el pool (${motivos})`);
    }

    // Colas locales por nodo (sembradas proporcionalmente a `concurrenciaAsignada`) + cola global prioritaria de reencolado
    const colasLocales = new Map<string, TrabajoEnCola[]>();
    for (const n of nodosHabilitados) colasLocales.set(n.def.id, []);
    const colaGlobal: TrabajoEnCola[] = [];

    // Secuencia ponderada determinista para reparto inicial proporcional a `concurrenciaAsignada`
    const secuenciaPonderada: NodoInterno[] = [];
    const maxPeso = Math.max(...nodosHabilitados.map((n) => n.concurrenciaAsignada));
    for (let capa = 0; capa < maxPeso; capa++) {
      for (const n of nodosHabilitados) {
        if (capa < n.concurrenciaAsignada) secuenciaPonderada.push(n);
      }
    }

    const trabajos: TrabajoEnCola[] = tareas.map((tarea, indice) => ({
      indice,
      tarea,
      intentos: 0,
      nodosFallidos: new Set<string>(),
      historialFallidos: [],
    }));

    for (let i = 0; i < trabajos.length; i++) {
      const t = trabajos[i]!;
      const nodoDestino = secuenciaPonderada[i % secuenciaPonderada.length]!;
      t.origenNodoId = nodoDestino.def.id;
      const tAhora = this.ahora();
      if (nodoDestino.circuito === "abierto" && nodoDestino.cuarentenaHastaMs !== null && tAhora < nodoDestino.cuarentenaHastaMs) {
        colaGlobal.push(t);
      } else {
        colasLocales.get(nodoDestino.def.id)!.push(t);
      }
    }

    const resultadosPorIndice = new Array<ResultadoTareaPool | undefined>(tareas.length);
    let pendientes = tareas.length;
    let enCurso = 0;
    let errorFatal: unknown = undefined;

    const acInterno = new AbortController();
    const alAbortarExterno = () => acInterno.abort(opcionesLote.senal?.reason);
    if (opcionesLote.senal?.aborted) {
      acInterno.abort(opcionesLote.senal.reason);
    } else {
      opcionesLote.senal?.addEventListener("abort", alAbortarExterno, { once: true });
    }

    const esperadores = new Set<() => void>();
    const despertar = () => {
      for (const fn of esperadores) fn();
      esperadores.clear();
    };

    const esperarEvento = (maxMs: number): Promise<void> =>
      new Promise<void>((resolve) => {
        let resuelto = false;
        const fin = () => {
          if (resuelto) return;
          resuelto = true;
          clearTimeout(timer);
          esperadores.delete(fin);
          acInterno.signal.removeEventListener("abort", fin);
          resolve();
        };
        const timer = setTimeout(fin, Math.max(5, maxMs));
        timer.unref();
        esperadores.add(fin);
        acInterno.signal.addEventListener("abort", fin, { once: true });
      });

    const hayTrabajoEnColas = (): boolean => {
      if (colaGlobal.length > 0) return true;
      for (const q of colasLocales.values()) if (q.length > 0) return true;
      return false;
    };

    const evacuarColaDeNodo = (nodo: NodoInterno): void => {
      const q = colasLocales.get(nodo.def.id);
      if (!q || q.length === 0) return;
      while (q.length > 0) {
        const item = q.shift()!;
        colaGlobal.push(item);
      }
    };

    const tomarTrabajoPara = (nodo: NodoInterno): { readonly trabajo: TrabajoEnCola; readonly robada: boolean } | undefined => {
      // 1. Prioridad: cola global (tareas reencoladas por cuarentena/fallo), prefiriendo tareas que NO hayan fallado en este nodo
      if (colaGlobal.length > 0) {
        const idxPreferido = colaGlobal.findIndex((w) => !w.nodosFallidos.has(nodo.def.id));
        if (idxPreferido >= 0) {
          const [trabajo] = colaGlobal.splice(idxPreferido, 1);
          return { trabajo: trabajo!, robada: trabajo!.origenNodoId !== nodo.def.id || trabajo!.nodosFallidos.size > 0 };
        }
        // Si ningún otro nodo sano queda sin haber fallado esa tarea, permitir reintento aquí (evita bloqueo con umbral >= 2)
        const existeOtroSanoSinFallar = (w: TrabajoEnCola) =>
          nodosHabilitados.some(
            (o) => o.def.id !== nodo.def.id && !w.nodosFallidos.has(o.def.id) && this.estadoVisibleNodo(o, this.ahora()) === "sano",
          );
        const idxFallback = colaGlobal.findIndex((w) => !existeOtroSanoSinFallar(w));
        if (idxFallback >= 0) {
          const [trabajo] = colaGlobal.splice(idxFallback, 1);
          return { trabajo: trabajo!, robada: trabajo!.origenNodoId !== nodo.def.id || trabajo!.nodosFallidos.size > 0 };
        }
      }

      // 2. Cola local propia (cabeza FIFO)
      const propia = colasLocales.get(nodo.def.id)!;
      if (propia.length > 0) {
        return { trabajo: propia.shift()!, robada: false };
      }

      // 3. Work-stealing: roba de la cola más cargada de otro nodo (desde la cola/tail para minimizar contención)
      let victima: NodoInterno | undefined;
      let maxTam = 0;
      for (const candidato of nodosHabilitados) {
        if (candidato.def.id === nodo.def.id) continue;
        const q = colasLocales.get(candidato.def.id)!;
        if (q.length > maxTam) {
          maxTam = q.length;
          victima = candidato;
        }
      }
      if (victima && maxTam > 0) {
        const qVictima = colasLocales.get(victima.def.id)!;
        const robado = qVictima.pop()!;
        return { trabajo: robado, robada: true };
      }

      return undefined;
    };

    const registrarFalloNodo = (nodo: NodoInterno, cnt: ContadoresNodoLote): void => {
      cnt.fallosInfraestructura++;
      nodo.fallosConsecutivos++;
      if (nodo.circuito === "semi-abierto" || nodo.fallosConsecutivos >= this.umbralCircuitBreaker) {
        const yaEnCuarentena = nodo.circuito === "abierto" && nodo.cuarentenaHastaMs !== null && this.ahora() < nodo.cuarentenaHastaMs;
        nodo.circuito = "abierto";
        nodo.sondaEnCurso = false;
        nodo.cuarentenaHastaMs = this.ahora() + this.duracionCuarentenaMs;
        if (!yaEnCuarentena) {
          nodo.vecesEnCuarentenaTotal++;
          cnt.vecesEnCuarentena++;
        }
        evacuarColaDeNodo(nodo);
      }
    };

    const registrarExitoNodo = (nodo: NodoInterno, esSondaSemiAbierta: boolean): void => {
      if (nodo.circuito === "abierto") {
        // Un slot lanzado antes de la caída terminó bien: NO borrar la cuarentena recién abierta.
        return;
      }
      if (nodo.circuito === "semi-abierto") {
        if (!esSondaSemiAbierta) return;
        nodo.fallosConsecutivos = 0;
        nodo.circuito = "cerrado";
        nodo.cuarentenaHastaMs = null;
        nodo.sondaEnCurso = false;
        return;
      }
      nodo.fallosConsecutivos = 0;
    };

    const cerrarTrabajo = (
      trabajo: TrabajoEnCola,
      nodoId: string,
      robada: boolean,
      resultado: ResultadoOrdenRemota,
      contabilizarEnNodo = true,
    ): void => {
      const cnt = contadores.get(nodoId);
      const exito = !resultado.noEjecutada && !resultado.vencio && !resultado.abortado && resultado.codigo === 0;
      const recuperadaDeFallos = exito ? trabajo.historialFallidos.length : 0;
      if (cnt && contabilizarEnNodo) {
        cnt.msTotal += resultado.ms;
        if (exito) {
          cnt.tareasCompletadas++;
          if (recuperadaDeFallos > 0) cnt.fallosRecuperados++;
        } else {
          cnt.tareasFallidas++;
        }
        if (robada) cnt.tareasRobadas++;
      }
      resultadosPorIndice[trabajo.indice] = {
        tareaId: trabajo.tarea.id,
        nodoId,
        intentos: Math.max(1, trabajo.intentos),
        robada,
        recuperadaDeFallos,
        nodosFallidos: [...trabajo.historialFallidos],
        resultado,
      };
      pendientes--;
    };

    const abortarPendientes = async (motivo: string): Promise<void> => {
      const pendientesCola: TrabajoEnCola[] = [];
      while (colaGlobal.length > 0) pendientesCola.push(colaGlobal.shift()!);
      for (const q of colasLocales.values()) {
        while (q.length > 0) pendientesCola.push(q.shift()!);
      }
      for (const w of pendientesCola) {
        if (resultadosPorIndice[w.indice] !== undefined) continue;
        const realDir = rutaRealPorTarea.get(w.tarea.id)!;
        const antes = carpetasUnicas.get(realDir)!;
        const despues = await huellaIntegridad(realDir);
        const difs = diferenciaIntegridad(antes, despues);
        const fallbackRes: ResultadoOrdenRemota = w.ultimoResultado ?? {
          codigo: null,
          senal: null,
          salida: "",
          vencio: false,
          abortado: opcionesLote.senal?.aborted === true,
          truncada: false,
          ms: 0,
          aislado: false,
          perfil: w.tarea.perfil ?? "escritura-en-copia",
          noEjecutada: motivo,
          cambioDiff: "",
          integridadLocal: {
            intacta: antes.sha256 === despues.sha256 && difs.length === 0,
            sha256Antes: antes.sha256,
            sha256Despues: despues.sha256,
            diferencias: difs,
          },
          motorAislamiento: "ninguno",
          copiaRemotaLimpiada: true,
        };
        cerrarTrabajo(w, w.ultimoNodoId ?? nodosHabilitados[0]!.def.id, false, fallbackRes, false);
      }
    };

    const bucleSlot = async (nodo: NodoInterno): Promise<void> => {
      const cnt = contadores.get(nodo.def.id)!;
      while (pendientes > 0 && errorFatal === undefined) {
        if (opcionesLote.senal?.aborted) {
          await abortarPendientes("lote abortado");
          despertar();
          return;
        }

        const tAhora = this.ahora();
        let esSondaSemiAbierta = false;

        if (nodo.circuito === "abierto") {
          const hasta = nodo.cuarentenaHastaMs ?? tAhora + this.duracionCuarentenaMs;
          if (tAhora < hasta) {
            // Verifica si TODOS los nodos habilitados están en cuarentena y nadie está ejecutando
            const hayOtroSano = nodosHabilitados.some(
              (o) => o.def.id !== nodo.def.id && this.estadoVisibleNodo(o, tAhora) === "sano",
            );
            if (!hayOtroSano && enCurso === 0 && hayTrabajoEnColas()) {
              const minHasta = Math.min(
                ...nodosHabilitados.map((o) => o.cuarentenaHastaMs ?? Number.POSITIVE_INFINITY),
              );
              const faltaMs = minHasta - tAhora;
              if (faltaMs > this.plazoEsperaCuarentenaMs) {
                await abortarPendientes("todos los nodos quedaron en cuarentena");
                despertar();
                return;
              }
              await esperarEvento(Math.min(faltaMs, 50));
              continue;
            }
            if (!hayTrabajoEnColas() && enCurso === 0) return;
            await esperarEvento(Math.min(hasta - tAhora, 50));
            continue;
          }
          // Cuarentena vencida: exactamente UN slot pasa a semi-abierto para sondear
          if (nodo.sondaEnCurso) {
            await esperarEvento(50);
            continue;
          }
          nodo.circuito = "semi-abierto";
          nodo.sondaEnCurso = true;
          esSondaSemiAbierta = true;
        } else if (nodo.circuito === "semi-abierto") {
          // Otro slot ya está sondando el nodo en semi-abierto
          await esperarEvento(50);
          continue;
        }

        const seleccion = tomarTrabajoPara(nodo);
        if (!seleccion) {
          if (esSondaSemiAbierta) {
            nodo.circuito = "abierto";
            nodo.sondaEnCurso = false;
          }
          if (pendientes === 0 || (!hayTrabajoEnColas() && enCurso === 0)) {
            despertar();
            return;
          }
          // Si quedan tareas en colas pero ningún otro nodo sano existe y nadie corre, aborta sin bloqueo
          const hayOtroSanoDisponible = nodosHabilitados.some(
            (o) => o.def.id !== nodo.def.id && this.estadoVisibleNodo(o, this.ahora()) === "sano",
          );
          if (enCurso === 0 && !hayOtroSanoDisponible) {
            await abortarPendientes("sin nodos elegibles para tareas restantes");
            despertar();
            return;
          }
          await esperarEvento(50);
          continue;
        }

        const { trabajo, robada } = seleccion;
        trabajo.intentos++;
        enCurso++;

        try {
          const perfil: PerfilAislamiento = trabajo.tarea.perfil ?? "escritura-en-copia";
          const res =
            nodo.def.tipo === "remoto"
              ? await nodo.def.ejecutor.ejecutar(trabajo.tarea.orden, perfil, {
                  carpeta: trabajo.tarea.carpeta,
                  red: trabajo.tarea.red,
                  plazoMs: trabajo.tarea.plazoMs,
                  topeSalida: trabajo.tarea.topeSalida,
                  entorno: trabajo.tarea.entorno,
                  entornoExtra: trabajo.tarea.entornoExtra,
                  entrada: trabajo.tarea.entrada,
                  senal: acInterno.signal,
                })
              : await ejecutarEnNodoLocal(nodo, trabajo.tarea, acInterno.signal);

          if (res.abortado || errorFatal !== undefined) {
            if (esSondaSemiAbierta) {
              nodo.circuito = "abierto";
              nodo.sondaEnCurso = false;
            }
            if (errorFatal === undefined) {
              cerrarTrabajo(trabajo, nodo.def.id, robada, res);
            }
          } else if (esFalloInfraestructura(res)) {
            trabajo.nodosFallidos.add(nodo.def.id);
            trabajo.historialFallidos.push(nodo.def.id);
            trabajo.ultimoResultado = res;
            trabajo.ultimoNodoId = nodo.def.id;
            registrarFalloNodo(nodo, cnt);

            const puedeReintentar = trabajo.intentos <= this.maxReintentosPorTarea && !acInterno.signal.aborted;
            if (puedeReintentar) {
              colaGlobal.push(trabajo);
            } else {
              cerrarTrabajo(trabajo, nodo.def.id, robada, res);
            }
          } else {
            if (res.integridadLocal.intacta) {
              registrarExitoNodo(nodo, esSondaSemiAbierta);
            } else if (esSondaSemiAbierta) {
              nodo.circuito = "abierto";
              nodo.sondaEnCurso = false;
            }
            cerrarTrabajo(trabajo, nodo.def.id, robada, res);
          }
        } catch (err) {
          if (err instanceof ErrorSeguridadSsh) {
            // Error de política/seguridad del llamador: no culpar al nodo y cancelar hermanas en vuelo inmediatamente
            if (esSondaSemiAbierta) {
              nodo.circuito = "abierto";
              nodo.sondaEnCurso = false;
            }
            if (errorFatal === undefined) {
              errorFatal = err;
              acInterno.abort(err);
            }
            despertar();
            return;
          }
          trabajo.nodosFallidos.add(nodo.def.id);
          trabajo.historialFallidos.push(nodo.def.id);
          trabajo.ultimoNodoId = nodo.def.id;
          registrarFalloNodo(nodo, cnt);
          const realDir = rutaRealPorTarea.get(trabajo.tarea.id)!;
          const antes = carpetasUnicas.get(realDir)!;
          const despues = await huellaIntegridad(realDir);
          const difs = diferenciaIntegridad(antes, despues);
          const resError: ResultadoOrdenRemota = {
            codigo: null,
            senal: null,
            salida: "",
            vencio: false,
            abortado: opcionesLote.senal?.aborted === true,
            truncada: false,
            ms: 0,
            aislado: false,
            perfil: trabajo.tarea.perfil ?? "escritura-en-copia",
            noEjecutada: `excepción en nodo ${nodo.def.id}: ${(err as Error).message}`,
            cambioDiff: "",
            integridadLocal: {
              intacta: antes.sha256 === despues.sha256 && difs.length === 0,
              sha256Antes: antes.sha256,
              sha256Despues: despues.sha256,
              diferencias: difs,
            },
            motorAislamiento: "ninguno",
            copiaRemotaLimpiada: true,
          };
          trabajo.ultimoResultado = resError;
          if (trabajo.intentos <= this.maxReintentosPorTarea && !acInterno.signal.aborted) {
            colaGlobal.push(trabajo);
          } else {
            cerrarTrabajo(trabajo, nodo.def.id, robada, resError);
          }
        } finally {
          enCurso--;
          despertar();
        }
      }
    };

    const slots: Promise<void>[] = [];
    for (const nodo of nodosHabilitados) {
      for (let s = 0; s < nodo.concurrenciaAsignada; s++) {
        slots.push(bucleSlot(nodo));
      }
    }
    try {
      await Promise.all(slots);
    } finally {
      opcionesLote.senal?.removeEventListener("abort", alAbortarExterno);
    }

    if (errorFatal !== undefined) {
      throw errorFatal;
    }

    const resultados = resultadosPorIndice.map((r, i) => {
      if (!r) throw new Error(`invariante roto: falta resultado para tarea ${tareas[i]!.id}`);
      return r;
    });

    const integridad = await construirIntegridadFinal();
    const telemetriaNodos = construirTelemetria();
    const tareasCompletadas = resultados.filter(
      (r) => !r.resultado.noEjecutada && !r.resultado.vencio && !r.resultado.abortado && r.resultado.codigo === 0,
    ).length;
    const tareasFallidas = resultados.length - tareasCompletadas;
    const fallosRecuperados = resultados.filter((r) => r.recuperadaDeFallos > 0).length;
    const tareasRobadas = resultados.filter((r) => r.robada).length;

    return {
      ok: tareasFallidas === 0 && integridad.intacta,
      totalTareas: tareas.length,
      tareasCompletadas,
      tareasFallidas,
      fallosRecuperados,
      tareasRobadas,
      msTotal: this.ahora() - inicioLote,
      resultados,
      telemetriaNodos,
      integridadLocal: integridad.mapa,
      integridadLocalIntacta: integridad.intacta,
    };
  }
}

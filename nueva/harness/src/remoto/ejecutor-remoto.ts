// Ejecutor y copia aislada remota por usuario (`bwrap` sin red o contenedor rootless `podman`).
// Implementa `Aislamiento` y ofrece un `Lanzador` compatible con `nueva/harness`.
// Flujo seguro por cada tarea:
//  1. Calcula huella SHA-256 de la carpeta local ANTES de empezar (`huellaIntegridad`).
//  2. Sincroniza la carpeta local hacia una copia efímera remota por `tar` sobre `stdio` (excluyendo `node_modules` y `.git`).
//  3. Guarda la línea base en un `GIT_DIR` fuera de `trabajo` (para que la tarea no pueda alterar `.git` ni ganchos).
//  4. Ejecuta la orden dentro de `bwrap` remoto sin red o `podman run --rm --network=none --read-only`.
//  5. Recupera `cambio.diff` al terminar y borra SIEMPRE la copia efímera remota.
//  6. Verifica la huella SHA-256 local DESPUÉS para garantizar carpeta local 100 % intacta.
import { spawn } from "node:child_process";
import { lstat, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PerfilAislamiento } from "../contratos/index.js";
import {
  PLAZO_MAXIMO_MS,
  PLAZO_POR_DEFECTO_MS,
  TOPE_SALIDA_POR_DEFECTO,
  type Aislamiento,
  type EstadoAislamiento,
  type OpcionesOrden,
  type ResultadoOrden,
} from "../aislamiento/index.js";
import { diferenciaIntegridad, huellaIntegridad } from "../dirigir/integridad.js";
import type { Lanzador, PeticionLanzamiento, ProcesoMotor } from "../motores/aislar-motor.js";
import {
  citarShellPosix,
  construirEntornoSsh,
  ErrorSeguridadSsh,
  filtrarEntornoRemoto,
  type TransporteSsh,
} from "./transporte-ssh.js";

export type MotorAislamientoRemoto = "auto" | "bwrap" | "podman";

export type IntegridadLocalRemota = {
  readonly intacta: boolean;
  readonly sha256Antes: string;
  readonly sha256Despues: string;
  readonly diferencias: readonly string[];
};

export type ResultadoOrdenRemota = ResultadoOrden & {
  readonly cambioDiff: string;
  readonly integridadLocal: IntegridadLocalRemota;
  readonly motorAislamiento: "bwrap" | "podman" | "ninguno";
  readonly copiaRemotaLimpiada: boolean;
  readonly rutaCambioDiffGuardada?: string;
};

export type OpcionesEjecutorRemoto = {
  readonly transporte: TransporteSsh;
  /** Motor de aislamiento remoto: `"auto"` (prefiere bwrap, luego podman), `"bwrap"` o `"podman"`. */
  readonly motor?: MotorAislamientoRemoto;
  /** Imagen OCI rootless cuando se usa `podman` (por defecto `"docker.io/library/node:22-alpine"`). */
  readonly imagenPodman?: string;
  /** Carpeta base en el nodo remoto para copias efímeras (por defecto `/tmp/esme-remoto-<usuario>`). */
  readonly baseRemota?: string;
  /** Exclusiones adicionales para `tar` (siempre se excluyen `node_modules` y `.git`). */
  readonly excluir?: readonly string[];
  /** Ruta local opcional donde escribir `cambio.diff` (siempre debe estar fuera de la carpeta de trabajo). */
  readonly rutaCambioDiff?: string;
  /** Permite el perfil `"completo"` sin sandbox en el nodo remoto (por defecto `false`). */
  readonly permitirCompleto?: boolean;
  /** Binario local `tar` (por defecto `"tar"`). */
  readonly binarioTar?: string;
};

export type ProcesoMotorRemoto = ProcesoMotor & {
  /** Recupera el `cambio.diff` de la copia efímera remota antes de cerrarla. */
  recuperarDiff(): Promise<string>;
  /** Verifica la huella SHA-256 local antes/después del lanzamiento. */
  verificarIntegridadLocal(): Promise<IntegridadLocalRemota>;
};

export const EXCLUSIONES_SYNC_OBLIGATORIAS = ["node_modules", ".git", "./node_modules", "./.git"] as const;

const SECRETOS_HOME_REMOTO = [
  ".ssh",
  ".gnupg",
  ".aws",
  ".config/gcloud",
  ".config/gh",
  ".config/Esme",
  ".netrc",
  ".npmrc",
  ".docker/config.json",
  ".kube",
  ".claude",
  ".claude.json",
  ".git-credentials",
  ".bash_history",
  ".zsh_history",
  ".python_history",
  ".pgpass",
  ".vault-token",
  "rea",
] as const;

const BASE_REMOTA_VALIDA = /^\/[A-Za-z0-9._/@-]+$/;
const IMAGEN_PODMAN_VALIDA = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,200}$/;
const MARCA_RAIZ = "__ESME_RAIZ__=";

type CapacidadRemota = {
  readonly disponible: boolean;
  readonly motor?: "bwrap" | "podman";
  readonly version?: string;
  readonly disableUserns?: boolean;
  readonly motivo?: string;
};

function validarBaseRemota(base: string): string {
  if (!BASE_REMOTA_VALIDA.test(base) || base === "/" || base.includes("..")) {
    throw new ErrorSeguridadSsh("BASE_REMOTA_INVALIDA", `baseRemota no es una ruta segura: ${base}`);
  }
  return base.replace(/\/+$/, "");
}

function validarImagenPodman(imagen: string): string {
  if (!IMAGEN_PODMAN_VALIDA.test(imagen) || imagen.startsWith("-")) {
    throw new ErrorSeguridadSsh("IMAGEN_PODMAN_INVALIDA", `imagen podman no válida: ${imagen}`);
  }
  return imagen;
}

function estaDentro(padre: string, hijo: string): boolean {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Construye el script POSIX que ejecuta una orden dentro de `bwrap` remoto con secretos tapados y sin red por defecto. */
export function construirOrdenBwrapRemoto(p: {
  readonly raizRemota: string;
  readonly orden: string;
  readonly perfil: Exclude<PerfilAislamiento, "completo">;
  readonly red: boolean;
  readonly disableUserns: boolean;
  readonly entorno: Readonly<Record<string, string>>;
}): string {
  const trabajo = `${p.raizRemota}/trabajo`;
  const gitDir = `${p.raizRemota}/git`;
  const baseDir = `${p.raizRemota}/base`;
  const flagBind = p.perfil === "solo-lectura" ? "--ro-bind" : "--bind";
  const secretosLista = SECRETOS_HOME_REMOTO.map(citarShellPosix).join(" ");

  const envArgs: string[] = [
    "--clearenv",
    "--setenv", "TMPDIR", "/tmp",
    "--setenv", "LC_MESSAGES", "C",
  ];
  for (const [k, v] of Object.entries(p.entorno)) {
    if (k === "TMPDIR" || k === "LC_MESSAGES") continue;
    envArgs.push("--setenv", k, v);
  }

  return [
    "set -eu",
    `TRABAJO=${citarShellPosix(trabajo)}`,
    `GITDIR=${citarShellPosix(gitDir)}`,
    `BASEDIR=${citarShellPosix(baseDir)}`,
    "SHELL_BIN=/bin/sh",
    "if [ -x /bin/bash ]; then SHELL_BIN=/bin/bash; fi",
    'SAFE_PATH="${PATH:-/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin}"',
    'SAFE_HOME="${HOME:-/tmp}"',
    "set -- --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp",
    `set -- "$@" --unshare-user ${p.disableUserns ? "--disable-userns " : ""}--unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup-try`,
    ...(p.red ? [] : ['set -- "$@" --unshare-net']),
    'set -- "$@" --hostname esme-remoto --die-with-parent --new-session --cap-drop ALL',
    `for S in ${secretosLista}; do`,
    '  P="$SAFE_HOME/$S"',
    '  if [ -d "$P" ]; then set -- "$@" --tmpfs "$P"; elif [ -e "$P" ]; then set -- "$@" --ro-bind /dev/null "$P"; fi',
    "done",
    'RUN_UID="/run/user/$(id -u)"',
    'if [ -d "$RUN_UID" ]; then set -- "$@" --tmpfs "$RUN_UID"; fi',
    'for SOCK in /run/dbus /run/docker.sock /run/docker /run/podman /run/containerd; do',
    '  if [ -d "$SOCK" ]; then set -- "$@" --tmpfs "$SOCK"; elif [ -e "$SOCK" ]; then set -- "$@" --ro-bind /dev/null "$SOCK"; fi',
    "done",
    'if [ -d "$GITDIR" ]; then case "$GITDIR" in /tmp/*) ;; *) set -- "$@" --tmpfs "$GITDIR" ;; esac; fi',
    'if [ -d "$BASEDIR" ]; then case "$BASEDIR" in /tmp/*) ;; *) set -- "$@" --tmpfs "$BASEDIR" ;; esac; fi',
    `set -- "$@" ${flagBind} "$TRABAJO" "$TRABAJO"`,
    `set -- "$@" ${envArgs.map(citarShellPosix).join(" ")} --setenv PATH "$SAFE_PATH" --setenv HOME "$SAFE_HOME"`,
    `exec bwrap "$@" --chdir "$TRABAJO" -- "$SHELL_BIN" -c ${citarShellPosix(p.orden)}`,
  ].join("\n");
}

/** Construye la orden `podman run` rootless endurecida (`--rm --network=none --read-only`). */
export function construirOrdenPodmanRemoto(p: {
  readonly raizRemota: string;
  readonly imagen: string;
  readonly orden: string;
  readonly perfil: Exclude<PerfilAislamiento, "completo">;
  readonly red: boolean;
  readonly entorno: Readonly<Record<string, string>>;
  readonly interactivo?: boolean;
}): string {
  const imagen = validarImagenPodman(p.imagen);
  const trabajo = `${p.raizRemota}/trabajo`;
  const modoMontaje = p.perfil === "solo-lectura" ? "ro" : "rw";
  const args: string[] = [
    "podman",
    "run",
    "--rm",
    ...(p.interactivo ? ["-i"] : []),
    ...(p.red ? [] : ["--network=none"]),
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--pids-limit=256",
    "--tmpfs", "/tmp:rw,nosuid,nodev",
    "-v", `${trabajo}:/trabajo:${modoMontaje}`,
    "-w", "/trabajo",
    "-e", "TMPDIR=/tmp",
    "-e", "LC_MESSAGES=C",
  ];
  for (const [k, v] of Object.entries(p.entorno)) {
    if (k === "TMPDIR" || k === "LC_MESSAGES") continue;
    args.push("-e", `${k}=${v}`);
  }
  args.push(imagen, "/bin/sh", "-c", p.orden);
  return `exec ${args.map(citarShellPosix).join(" ")}`;
}

function construirOrdenSinAislamientoRemoto(p: {
  readonly raizRemota: string;
  readonly orden: string;
  readonly entorno: Readonly<Record<string, string>>;
}): string {
  const trabajo = `${p.raizRemota}/trabajo`;
  const asignaciones = Object.entries(p.entorno)
    .map(([k, v]) => `${k}=${citarShellPosix(v)}`)
    .join(" ");
  return [
    "set -eu",
    `cd ${citarShellPosix(trabajo)}`,
    `exec env -i PATH="\${PATH:-/usr/local/bin:/usr/bin:/bin}" HOME="\${HOME:-/tmp}" TMPDIR=/tmp LC_MESSAGES=C ${asignaciones} /bin/sh -c ${citarShellPosix(p.orden)}`,
  ].join("\n");
}

const GIT_NEUTRAL_FLAGS =
  "-c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.attributesFile=/dev/null -c core.excludesFile=/dev/null -c core.autocrlf=false -c diff.external=";

function construirScriptCrearYSincronizar(baseRemota: string): string {
  return [
    "set -eu",
    "umask 077",
    `BASE=${citarShellPosix(baseRemota)}`,
    'if [ -L "$BASE" ]; then echo "baseRemota no puede ser un enlace simbólico" >&2; exit 1; fi',
    'mkdir -p -m 0700 "$BASE"',
    'if [ -L "$BASE" ] || [ ! -d "$BASE" ]; then echo "baseRemota inválida" >&2; exit 1; fi',
    'chmod 0700 "$BASE"',
    'RAIZ=""',
    'trap \'if [ -n "${RAIZ:-}" ]; then rm -rf -- "$RAIZ"; fi\' EXIT',
    'RAIZ=$(mktemp -d "$BASE/esme-XXXXXX")',
    'chmod 0700 "$RAIZ"',
    'mkdir -m 0700 "$RAIZ/trabajo"',
    'tar -xf - --no-same-owner -C "$RAIZ/trabajo"',
    "if command -v git >/dev/null 2>&1; then",
    '  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null',
    `  git ${GIT_NEUTRAL_FLAGS} init -q --bare "$RAIZ/git"`,
    '  mkdir -p "$RAIZ/git/info"',
    '  printf "* -text -filter -ident -eol\\n" > "$RAIZ/git/info/attributes"',
    `  GIT_DIR="$RAIZ/git" GIT_WORK_TREE="$RAIZ/trabajo" git ${GIT_NEUTRAL_FLAGS} add -A -f`,
    `  GIT_DIR="$RAIZ/git" GIT_WORK_TREE="$RAIZ/trabajo" git ${GIT_NEUTRAL_FLAGS} write-tree > "$RAIZ/base_tree"`,
    "else",
    '  cp -a "$RAIZ/trabajo" "$RAIZ/base"',
    "fi",
    "trap - EXIT",
    `printf '%s%s\\n' ${citarShellPosix(MARCA_RAIZ)} "$RAIZ"`,
  ].join("\n");
}

function construirScriptRecuperarDiff(raizRemota: string): string {
  return [
    "set -eu",
    `RAIZ=${citarShellPosix(raizRemota)}`,
    'if [ -f "$RAIZ/base_tree" ] && [ -d "$RAIZ/git" ]; then',
    '  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null',
    '  BASE_TREE=$(cat "$RAIZ/base_tree")',
    `  GIT_DIR="$RAIZ/git" GIT_WORK_TREE="$RAIZ/trabajo" git ${GIT_NEUTRAL_FLAGS} add -A -f`,
    `  GIT_DIR="$RAIZ/git" GIT_WORK_TREE="$RAIZ/trabajo" git ${GIT_NEUTRAL_FLAGS} diff --cached --no-ext-diff --no-textconv --no-renames --binary "$BASE_TREE"`,
    'elif [ -d "$RAIZ/base" ]; then',
    '  diff -ruN "$RAIZ/base" "$RAIZ/trabajo" || true',
    "fi",
  ].join("\n");
}

function construirScriptLimpiarCopia(raizRemota: string, baseRemota: string): string {
  if (!raizRemota.startsWith(`${baseRemota}/esme-`) || raizRemota.includes("..")) {
    throw new ErrorSeguridadSsh("RAIZ_REMOTA_INVALIDA", `ruta remota inesperada al limpiar: ${raizRemota}`);
  }
  return `rm -rf -- ${citarShellPosix(raizRemota)}`;
}

function construirScriptSondaCapacidad(motor: MotorAislamientoRemoto): string {
  return [
    "set -u",
    "HAS_TAR=0; command -v tar >/dev/null 2>&1 && HAS_TAR=1",
    "HAS_BWRAP=0; BWRAP_VER=''; BWRAP_DU=0",
    "if command -v bwrap >/dev/null 2>&1; then",
    "  BWRAP_VER=$(bwrap --version 2>&1 | head -n 1 || true)",
    "  if bwrap --unshare-user --disable-userns --unshare-pid --unshare-ipc --unshare-uts --unshare-net --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --cap-drop ALL --die-with-parent --new-session -- /bin/sh -c 'exit 0' >/dev/null 2>&1; then",
    "    HAS_BWRAP=1; BWRAP_DU=1",
    "  elif bwrap --unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-net --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --cap-drop ALL --die-with-parent --new-session -- /bin/sh -c 'exit 0' >/dev/null 2>&1; then",
    "    HAS_BWRAP=1; BWRAP_DU=0",
    "  fi",
    "fi",
    "HAS_PODMAN=0; PODMAN_VER=''",
    "if command -v podman >/dev/null 2>&1; then",
    "  PODMAN_VER=$(podman --version 2>&1 | head -n 1 || true)",
    "  if podman info --format '{{.Host.Security.Rootless}}' 2>/dev/null | grep -qi true; then HAS_PODMAN=1; fi",
    "fi",
    `printf 'MOTOR_PEDIDO=%s\\nTAR=%s\\nBWRAP=%s\\nBWRAP_DU=%s\\nBWRAP_VER=%s\\nPODMAN=%s\\nPODMAN_VER=%s\\n' ${citarShellPosix(motor)} "$HAS_TAR" "$HAS_BWRAP" "$BWRAP_DU" "$BWRAP_VER" "$HAS_PODMAN" "$PODMAN_VER"`,
  ].join("\n");
}

function parsearMapaSalida(texto: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const linea of texto.split(/\r?\n/)) {
    const idx = linea.indexOf("=");
    if (idx > 0) mapa.set(linea.slice(0, idx).trim(), linea.slice(idx + 1).trim());
  }
  return mapa;
}

export class EjecutorRemoto implements Aislamiento {
  readonly nombre: string;
  readonly transporte: TransporteSsh;
  readonly motorSolicitado: MotorAislamientoRemoto;
  readonly imagenPodman: string;
  readonly baseRemota: string;
  private readonly excluir: readonly string[];
  private readonly rutaCambioDiff?: string;
  private readonly permitirCompleto: boolean;
  private readonly binarioTar: string;
  private capacidadCache: Promise<CapacidadRemota> | undefined;

  constructor(opciones: OpcionesEjecutorRemoto) {
    this.transporte = opciones.transporte;
    this.motorSolicitado = opciones.motor ?? "auto";
    this.imagenPodman = validarImagenPodman(opciones.imagenPodman ?? "docker.io/library/node:22-alpine");
    this.baseRemota = validarBaseRemota(opciones.baseRemota ?? `/tmp/esme-remoto-${this.transporte.config.usuario}`);
    this.excluir = [...EXCLUSIONES_SYNC_OBLIGATORIAS, ...(opciones.excluir ?? [])];
    for (const patron of this.excluir) {
      if (!patron || /[\x00-\x1f\x7f]/.test(patron)) {
        throw new ErrorSeguridadSsh("EXCLUSION_INVALIDA", `patrón de exclusión tar no válido: ${String(patron)}`);
      }
    }
    this.rutaCambioDiff = opciones.rutaCambioDiff;
    this.permitirCompleto = opciones.permitirCompleto === true;
    this.binarioTar = opciones.binarioTar ?? "tar";
    if (!this.binarioTar || this.binarioTar.startsWith("-") || /[;&|`$<>()'"\\*\s\x00-\x1f\x7f]/.test(this.binarioTar)) {
      throw new ErrorSeguridadSsh("BINARIO_TAR_INVALIDO", `binario tar no válido: ${this.binarioTar}`);
    }
    this.nombre = this.motorSolicitado === "auto" ? "remoto" : `remoto-${this.motorSolicitado}`;
  }

  /** Capacidad sondeada del nodo remoto (incluyendo motor elegido y soporte `--disable-userns`). */
  async capacidad(): Promise<CapacidadRemota> {
    this.capacidadCache ??= this.sondearCapacidad();
    const cap = await this.capacidadCache;
    if (!cap.disponible) {
      this.capacidadCache = undefined;
    }
    return cap;
  }

  private async sondearCapacidad(): Promise<CapacidadRemota> {
    const r = await this.transporte.ejecutar(construirScriptSondaCapacidad(this.motorSolicitado), { plazoMs: 20_000 });
    if (r.errorAlLanzar || r.codigo !== 0 || r.vencio || r.abortado) {
      return {
        disponible: false,
        motivo: `no se pudo contactar al nodo remoto ${this.transporte.destino}: ${r.errorAlLanzar ?? (r.stderr.trim() || `código ${String(r.codigo)}`)}`,
      };
    }
    const m = parsearMapaSalida(r.stdout);
    if (m.get("TAR") !== "1") {
      return { disponible: false, motivo: "falta `tar` en el nodo remoto para sincronizar copias efímeras" };
    }
    const hayBwrap = m.get("BWRAP") === "1";
    const hayPodman = m.get("PODMAN") === "1";
    if (this.motorSolicitado === "bwrap" || (this.motorSolicitado === "auto" && hayBwrap)) {
      if (hayBwrap) {
        return {
          disponible: true,
          motor: "bwrap",
          disableUserns: m.get("BWRAP_DU") === "1",
          version: m.get("BWRAP_VER") || undefined,
        };
      }
      if (this.motorSolicitado === "bwrap") {
        return { disponible: false, motivo: "bwrap no está disponible o no puede crear namespaces en el nodo remoto" };
      }
    }
    if (this.motorSolicitado === "podman" || (this.motorSolicitado === "auto" && hayPodman)) {
      if (hayPodman) {
        return {
          disponible: true,
          motor: "podman",
          version: m.get("PODMAN_VER") || undefined,
        };
      }
      return { disponible: false, motivo: "podman rootless no está disponible en el nodo remoto" };
    }
    return { disponible: false, motivo: "el nodo remoto no tiene ni bwrap funcional ni podman rootless" };
  }

  async disponible(): Promise<EstadoAislamiento> {
    this.capacidadCache ??= this.sondearCapacidad();
    const cap = await this.capacidadCache;
    if (!cap.disponible) {
      this.capacidadCache = undefined;
    }
    return {
      disponible: cap.disponible,
      nombre: cap.motor ? `remoto-${cap.motor}` : this.nombre,
      ...(cap.version ? { version: cap.version } : {}),
      ...(cap.motivo ? { motivo: cap.motivo } : {}),
    };
  }

  /** Sincroniza una carpeta local hacia una copia efímera remota vía `tar` sobre `stdio` (excluyendo `node_modules` y `.git`). */
  async sincronizarCopiaRemota(carpetaLocal: string, senal?: AbortSignal): Promise<string> {
    const realLocal = await realpath(carpetaLocal);
    if (!(await stat(realLocal)).isDirectory()) {
      throw new Error(`la carpeta local no es un directorio: ${carpetaLocal}`);
    }

    const canal = await this.transporte.abrirCanal(construirScriptCrearYSincronizar(this.baseRemota), { senal });
    const argsTar = [
      "-cf",
      "-",
      ...this.excluir.map((patron) => `--exclude=${patron}`),
      "-C",
      realLocal,
      ".",
    ];
    const tar = spawn(this.binarioTar, argsTar, {
      env: construirEntornoSsh(process.env),
      stdio: ["ignore", "pipe", "pipe"],
    });

    const outChunks: Buffer[] = [];
    const errSshChunks: Buffer[] = [];
    const errTarChunks: Buffer[] = [];

    canal.hijo.stdout?.on("data", (b: Buffer) => outChunks.push(b));
    canal.hijo.stderr?.on("data", (b: Buffer) => errSshChunks.push(b));
    tar.stderr?.on("data", (b: Buffer) => errTarChunks.push(b));
    canal.hijo.stdin?.on("error", () => undefined);

    tar.stdout?.pipe(canal.hijo.stdin!);

    const finTar = new Promise<number | null>((resolve, reject) => {
      tar.once("error", (err) => {
        void canal.cerrar();
        reject(err);
      });
      tar.once("close", (codigo) => resolve(codigo));
    });
    const finSsh = new Promise<number | null>((resolve, reject) => {
      canal.hijo.once("error", (err) => {
        try { tar.kill("SIGKILL"); } catch { /* ya cerró */ }
        reject(err);
      });
      canal.hijo.once("close", (codigo) => {
        if (codigo !== 0 && tar.exitCode === null) {
          try { tar.kill("SIGKILL"); } catch { /* ya cerró */ }
        }
        resolve(codigo);
      });
    });

    let codTar: number | null;
    let codSsh: number | null;
    try {
      [codTar, codSsh] = await Promise.all([finTar, finSsh]);
    } catch (err) {
      await canal.cerrar();
      throw err;
    }
    if (codTar !== 0) {
      throw new Error(`tar local falló (código ${String(codTar)}): ${Buffer.concat(errTarChunks).toString("utf8").trim()}`);
    }
    if (codSsh !== 0) {
      throw new Error(`sincronización remota por SSH falló (código ${String(codSsh)}): ${Buffer.concat(errSshChunks).toString("utf8").trim()}`);
    }

    const stdout = Buffer.concat(outChunks).toString("utf8");
    const lineaRaiz = stdout
      .split(/\r?\n/)
      .find((l) => l.startsWith(MARCA_RAIZ));
    const raizRemota = lineaRaiz?.slice(MARCA_RAIZ.length).trim();
    if (!raizRemota || !raizRemota.startsWith(`${this.baseRemota}/esme-`) || raizRemota.includes("..")) {
      throw new Error(`respuesta inválida al crear copia efímera remota: ${stdout.slice(0, 300)}`);
    }
    return raizRemota;
  }

  /** Recupera el `cambio.diff` unificado desde la copia efímera remota. */
  async recuperarCambioDiff(raizRemota: string, senal?: AbortSignal): Promise<string> {
    const r = await this.transporte.ejecutar(construirScriptRecuperarDiff(raizRemota), {
      plazoMs: 60_000,
      topeSalida: 8 * 1024 * 1024,
      senal,
    });
    if (r.codigo !== 0) {
      throw new Error(`no se pudo recuperar cambio.diff remoto (código ${String(r.codigo)}): ${r.stderr.trim()}`);
    }
    return r.stdout;
  }

  /** Elimina la copia efímera remota. Devuelve `true` si se limpió sin error. */
  async limpiarCopiaRemota(raizRemota: string): Promise<boolean> {
    try {
      const r = await this.transporte.ejecutar(construirScriptLimpiarCopia(raizRemota, this.baseRemota), {
        plazoMs: 15_000,
      });
      return r.codigo === 0;
    } catch {
      return false;
    }
  }

  async ejecutar(
    ordenShell: string,
    perfil: PerfilAislamiento,
    o: OpcionesOrden & { readonly rutaCambioDiff?: string },
  ): Promise<ResultadoOrdenRemota> {
    const inicio = Date.now();
    const realLocal = await realpath(o.carpeta);
    const rutaDiffDestino = o.rutaCambioDiff ?? this.rutaCambioDiff;
    if (rutaDiffDestino) {
      const absDiff = path.resolve(rutaDiffDestino);
      const stDiff = await lstat(absDiff).catch(() => null);
      if (stDiff?.isSymbolicLink()) {
        throw new ErrorSeguridadSsh(
          "DIFF_ENLACE_SIMBOLICO",
          `rutaCambioDiff no puede ser un enlace simbólico: ${rutaDiffDestino}`,
        );
      }
      const dirPadreReal = await realpath(path.dirname(absDiff)).catch(() => path.dirname(absDiff));
      const destinoReal = path.join(dirPadreReal, path.basename(absDiff));
      if (estaDentro(realLocal, absDiff) || estaDentro(realLocal, destinoReal)) {
        throw new ErrorSeguridadSsh(
          "DIFF_DENTRO_DE_CARPETA",
          `rutaCambioDiff no puede estar dentro de la carpeta local de trabajo (ni por enlace simbólico): ${rutaDiffDestino}`,
        );
      }
    }

    // Validación explícita de entornoExtra (rechaza secretos explícitos) y filtrado estricto del entorno base.
    const entornoRemoto = filtrarEntornoRemoto(o.entorno ?? process.env, o.entornoExtra);

    const huellaAntes = await huellaIntegridad(realLocal);
    const integridadBase = (sha256Despues: string, diferencias: readonly string[]): IntegridadLocalRemota => ({
      intacta: huellaAntes.sha256 === sha256Despues && diferencias.length === 0,
      sha256Antes: huellaAntes.sha256,
      sha256Despues,
      diferencias,
    });
    const noEjecutada = async (motivo: string): Promise<ResultadoOrdenRemota> => {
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
        noEjecutada: motivo,
        cambioDiff: "",
        integridadLocal: integridadBase(huellaDespues.sha256, difs),
        motorAislamiento: "ninguno",
        copiaRemotaLimpiada: true,
      };
    };

    if (o.senal?.aborted) {
      const huellaDespues = await huellaIntegridad(realLocal);
      const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
      return {
        codigo: null,
        senal: null,
        salida: "",
        vencio: false,
        abortado: true,
        truncada: false,
        ms: Date.now() - inicio,
        aislado: false,
        perfil,
        cambioDiff: "",
        integridadLocal: integridadBase(huellaDespues.sha256, difs),
        motorAislamiento: "ninguno",
        copiaRemotaLimpiada: true,
      };
    }

    if (perfil === "completo" && !this.permitirCompleto) {
      return noEjecutada("el perfil «completo» sin aislamiento está deshabilitado en el ejecutor remoto");
    }

    let motorElegido: "bwrap" | "podman" | "ninguno" = "ninguno";
    let disableUserns = false;
    if (perfil !== "completo") {
      this.capacidadCache ??= this.sondearCapacidad();
      const cap = await this.capacidadCache;
      if (!cap.disponible || !cap.motor) {
        this.capacidadCache = undefined;
        return noEjecutada(`no hay aislamiento remoto disponible: ${cap.motivo ?? "desconocido"}`);
      }
      motorElegido = cap.motor;
      disableUserns = cap.disableUserns === true;
    }

    let raizRemota: string | undefined;
    let cambioDiff = "";
    let copiaRemotaLimpiada = true;

    try {
      raizRemota = await this.sincronizarCopiaRemota(realLocal, o.senal);
      copiaRemotaLimpiada = false;

      let ordenRemota: string;
      if (perfil === "completo") {
        ordenRemota = construirOrdenSinAislamientoRemoto({
          raizRemota,
          orden: ordenShell,
          entorno: entornoRemoto,
        });
      } else if (motorElegido === "bwrap") {
        ordenRemota = construirOrdenBwrapRemoto({
          raizRemota,
          orden: ordenShell,
          perfil,
          red: o.red === true,
          disableUserns,
          entorno: entornoRemoto,
        });
      } else {
        ordenRemota = construirOrdenPodmanRemoto({
          raizRemota,
          imagen: this.imagenPodman,
          orden: ordenShell,
          perfil,
          red: o.red === true,
          entorno: entornoRemoto,
        });
      }

      const plazoMs = Math.min(o.plazoMs ?? PLAZO_POR_DEFECTO_MS, PLAZO_MAXIMO_MS);
      const topeSalida = o.topeSalida ?? TOPE_SALIDA_POR_DEFECTO;
      const res = await this.transporte.ejecutar(ordenRemota, {
        entrada: o.entrada,
        plazoMs,
        topeSalida,
        senal: o.senal,
        alDato: o.alDato,
      });

      if (perfil !== "solo-lectura") {
        try {
          cambioDiff = await this.recuperarCambioDiff(raizRemota);
        } catch {
          cambioDiff = "";
        }
      }

      copiaRemotaLimpiada = await this.limpiarCopiaRemota(raizRemota);
      raizRemota = undefined;

      const huellaDespues = await huellaIntegridad(realLocal);
      const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
      const integridadLocal = integridadBase(huellaDespues.sha256, difs);

      let rutaCambioDiffGuardada: string | undefined;
      if (rutaDiffDestino) {
        await writeFile(rutaDiffDestino, cambioDiff, { mode: 0o600 });
        rutaCambioDiffGuardada = rutaDiffDestino;
      }

      return {
        codigo: res.codigo,
        senal: res.senal,
        salida: res.salida,
        vencio: res.vencio,
        abortado: res.abortado,
        truncada: res.truncada,
        ms: Date.now() - inicio,
        aislado: perfil !== "completo",
        perfil,
        ...(res.errorAlLanzar ? { noEjecutada: res.errorAlLanzar } : {}),
        ...(!integridadLocal.intacta
          ? { noEjecutada: `violación de integridad local: ${integridadLocal.diferencias.join(", ")}` }
          : {}),
        cambioDiff,
        integridadLocal,
        motorAislamiento: motorElegido,
        copiaRemotaLimpiada,
        ...(rutaCambioDiffGuardada ? { rutaCambioDiffGuardada } : {}),
      };
    } catch (err) {
      if (raizRemota) {
        copiaRemotaLimpiada = await this.limpiarCopiaRemota(raizRemota);
        raizRemota = undefined;
      }
      if (err instanceof ErrorSeguridadSsh) throw err;
      const huellaDespues = await huellaIntegridad(realLocal);
      const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
      return {
        codigo: null,
        senal: null,
        salida: "",
        vencio: false,
        abortado: o.senal?.aborted === true,
        truncada: false,
        ms: Date.now() - inicio,
        aislado: false,
        perfil,
        noEjecutada: `fallo en ejecución remota: ${(err as Error).message}`,
        cambioDiff,
        integridadLocal: integridadBase(huellaDespues.sha256, difs),
        motorAislamiento: motorElegido,
        copiaRemotaLimpiada,
      };
    } finally {
      if (raizRemota) {
        await this.limpiarCopiaRemota(raizRemota);
      }
    }
  }
}

export type OpcionesLanzadorRemoto = {
  /** Permitir red dentro del aislamiento remoto del motor (por defecto `false`). */
  readonly red?: boolean;
};

export interface LanzadorRemoto extends Lanzador {
  readonly aislado: true;
  lanzar(p: PeticionLanzamiento): Promise<ProcesoMotorRemoto>;
}

/** Crea un `Lanzador` compatible con `nueva/harness` que ejecuta un proceso interactivo aislado en el nodo remoto. */
export function crearLanzadorRemoto(
  ejecutor: EjecutorRemoto,
  opciones: OpcionesLanzadorRemoto = {},
): LanzadorRemoto {
  return {
    aislado: true,
    async lanzar(p: PeticionLanzamiento): Promise<ProcesoMotorRemoto> {
      const [prog, ...resto] = p.argv;
      if (!prog) throw new Error("falta el ejecutable para el lanzador remoto");

      const cap = await ejecutor.capacidad();
      if (!cap.disponible || !cap.motor) {
        throw new Error(`no hay aislamiento remoto disponible: ${cap.motivo ?? "desconocido"}`);
      }

      // Valida que no se pasen variables secretas explícitas en el entorno del motor.
      const entornoSeguro = filtrarEntornoRemoto({}, p.entorno);
      const realLocal = await realpath(p.copia);
      const huellaAntes = await huellaIntegridad(realLocal);
      const raizRemota = await ejecutor.sincronizarCopiaRemota(realLocal);

      const ordenEjec = ["exec", ...[prog, ...resto].map(citarShellPosix)].join(" ");
      const esPodman = cap.motor === "podman";
      const ordenRemota = esPodman
        ? construirOrdenPodmanRemoto({
            raizRemota,
            imagen: ejecutor.imagenPodman,
            orden: ordenEjec,
            perfil: "escritura-en-copia",
            red: opciones.red === true,
            entorno: entornoSeguro,
            interactivo: true,
          })
        : construirOrdenBwrapRemoto({
            raizRemota,
            orden: ordenEjec,
            perfil: "escritura-en-copia",
            red: opciones.red === true,
            disableUserns: cap.disableUserns === true,
            entorno: entornoSeguro,
          });

      let canal: Awaited<ReturnType<TransporteSsh["abrirCanal"]>>;
      try {
        canal = await ejecutor.transporte.abrirCanal(ordenRemota);
      } catch (err) {
        await ejecutor.limpiarCopiaRemota(raizRemota);
        throw err;
      }

      const hijo = canal.hijo;
      let errBuf = "";
      hijo.stderr?.on("data", (b: Buffer) => {
        errBuf += b.toString("utf8");
        if (errBuf.length > 20_000) errBuf = errBuf.slice(-20_000);
      });
      hijo.on("error", () => undefined);

      const fin = new Promise<{ readonly codigo: number | null; readonly senal: string | null }>((resolve) => {
        if (hijo.exitCode !== null || hijo.signalCode !== null) {
          resolve({ codigo: hijo.exitCode, senal: hijo.signalCode });
          return;
        }
        hijo.once("close", (codigo, senal) => resolve({ codigo, senal }));
        hijo.once("error", () => resolve({ codigo: null, senal: null }));
      });

      let limpiado = false;
      const asegurarLimpieza = async () => {
        if (limpiado) return;
        limpiado = true;
        await ejecutor.limpiarCopiaRemota(raizRemota);
      };

      let diffCache: string | undefined;
      let terminando: Promise<void> | undefined;

      return {
        stdin: hijo.stdin!,
        stdout: hijo.stdout!,
        pid: hijo.pid,
        aislado: true,
        stderr: () => errBuf,
        fin,
        async recuperarDiff(): Promise<string> {
          if (diffCache !== undefined) return diffCache;
          if (limpiado) return "";
          diffCache = await ejecutor.recuperarCambioDiff(raizRemota);
          return diffCache;
        },
        async verificarIntegridadLocal(): Promise<IntegridadLocalRemota> {
          const huellaDespues = await huellaIntegridad(realLocal);
          const difs = diferenciaIntegridad(huellaAntes, huellaDespues);
          return {
            intacta: huellaAntes.sha256 === huellaDespues.sha256 && difs.length === 0,
            sha256Antes: huellaAntes.sha256,
            sha256Despues: huellaDespues.sha256,
            diferencias: difs,
          };
        },
        terminar(graciaMs = 2000): Promise<void> {
          terminando ??= (async () => {
            try {
              hijo.stdin?.end();
            } catch {
              /* ya cerrado */
            }
            const vencido = new Promise<"plazo">((r) => setTimeout(() => r("plazo"), graciaMs).unref());
            await Promise.race([fin, vencido]);
            await canal.cerrar();
            await asegurarLimpieza();
          })();
          return terminando;
        },
      };
    },
  };
}

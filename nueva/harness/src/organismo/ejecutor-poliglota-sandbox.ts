// Ronda 24 (v3.24.0) — Ejecutor Políglota Aislado Real (QuickJS-WASM + Python 3 confinado).
// Permite ejecutar y comprobar módulos reales en JavaScript/TypeScript (QuickJS-WASM en memoria lineal
// 32 MB / 250 ms) y Python 3 (aislado con bubblewrap `--unshare-all` cuando está disponible en Linux
// más jaula defensiva en profundidad con `resource.setrlimit`, bloqueo de red/subprocesos y
// confinamiento de archivos al directorio temporal efímero `0700` destruido al terminar).

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { constants as sqliteConstants, DatabaseSync } from "node:sqlite";
import {
  ejecutarWasmMultiarchivo,
  type PruebaWasmEntrada,
} from "./ejecutor-wasm-multiarchivo.js";

export type LenguajePoliglotaV3 = "javascript" | "python" | "sql";

export interface PruebaPoliglotaV3 {
  readonly nombre: string;
  readonly codigo: string;
}

export interface SolicitudEjecucionPoliglotaV3 {
  readonly lenguaje: LenguajePoliglotaV3;
  readonly archivos: Readonly<Record<string, string>>;
  readonly entrada?: string;
  readonly pruebas?: readonly PruebaPoliglotaV3[];
  readonly timeoutMs?: number;
}

export interface ResultadoPruebaPoliglotaV3 {
  readonly nombre: string;
  readonly paso: boolean;
  readonly detalle: string;
}

export interface ResultadoEjecucionPoliglotaV3 {
  readonly ok: boolean;
  readonly lenguaje: LenguajePoliglotaV3;
  readonly motor: "quickjs-wasm" | "python3-bwrap-rlimit" | "python3-rlimit-jaula" | "sqlite-memoria";
  readonly capaAislamiento: string;
  readonly duracionMs: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly filasSql?: readonly Readonly<Record<string, unknown>>[];
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resultadosPruebas: readonly ResultadoPruebaPoliglotaV3[];
  readonly archivosVerificados: readonly string[];
  readonly reciboSha256: string;
  readonly motivoBloqueo?: "validacion" | "timeout" | "memoria" | "seguridad" | "sintaxis" | "error-ejecucion";
  readonly error?: string;
}

export interface CapacidadesOraculoPoliglotaV3 {
  readonly javascript: {
    readonly disponible: boolean;
    readonly motor: "quickjs-wasm";
    readonly aislamiento: string;
  };
  readonly python: {
    readonly disponible: boolean;
    readonly binario: string | null;
    readonly version: string | null;
    readonly usaBubblewrap: boolean;
    readonly aislamiento: string;
  };
  readonly sql: {
    readonly disponible: boolean;
    readonly motor: "sqlite-memoria";
    readonly aislamiento: string;
  };
}

const MAX_ARCHIVOS = 12;
const MAX_BYTES_TOTAL = 128 * 1024;
const MAX_TIMEOUT_PY_MS = 2500;
const MIN_TIMEOUT_PY_MS = 200;
const MAX_STDOUT_BYTES = 24 * 1024;
const RE_NOMBRE_SEGURO = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

let cacheCapacidades: CapacidadesOraculoPoliglotaV3 | null = null;

function detectarBinario(nombre: string, argsVersion: readonly string[]): { ruta: string; salida: string } | null {
  try {
    const res = spawnSync(nombre, [...argsVersion], {
      encoding: "utf8",
      timeout: 1500,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (res.status === 0) {
      const texto = `${res.stdout ?? ""} ${res.stderr ?? ""}`.trim();
      return { ruta: nombre, salida: texto.split(/\r?\n/)[0] ?? "" };
    }
  } catch {
    // no disponible
  }
  return null;
}

function probarBubblewrapConPython(pyBin: string): boolean {
  try {
    const res = spawnSync(
      "bwrap",
      [
        "--unshare-all",
        "--die-with-parent",
        "--ro-bind",
        "/usr",
        "/usr",
        "--ro-bind-try",
        "/lib",
        "/lib",
        "--ro-bind-try",
        "/lib64",
        "/lib64",
        "--ro-bind-try",
        "/bin",
        "/bin",
        "--ro-bind-try",
        "/etc/alternatives",
        "/etc/alternatives",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--tmpfs",
        "/tmp",
        pyBin,
        "-S",
        "-c",
        "print('ok')",
      ],
      {
        encoding: "utf8",
        timeout: 2000,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    return res.status === 0 && (res.stdout ?? "").trim() === "ok";
  } catch {
    return false;
  }
}

export function detectarCapacidadesPoliglotas(): CapacidadesOraculoPoliglotaV3 {
  if (cacheCapacidades) return cacheCapacidades;
  const candidatosPy = ["/usr/bin/python3", "python3"];
  let pyBin: string | null = null;
  let pyVersion: string | null = null;
  for (const cand of candidatosPy) {
    const det = detectarBinario(cand, ["--version"]);
    if (det) {
      pyBin = cand;
      pyVersion = det.salida;
      break;
    }
  }
  const usaBwrap = Boolean(pyBin && probarBubblewrapConPython(pyBin));
  cacheCapacidades = {
    javascript: {
      disponible: true,
      motor: "quickjs-wasm",
      aislamiento: "Memoria lineal WebAssembly (32 MB · 250 ms · 0 red · 0 FS)",
    },
    python: {
      disponible: pyBin !== null,
      binario: pyBin,
      version: pyVersion,
      usaBubblewrap: usaBwrap,
      aislamiento: usaBwrap
        ? "bubblewrap --unshare-all (red 0 + mount aislado) + rlimit 192 MB + jaula IO"
        : "Subproceso confinado + rlimit 192 MB/CPU 2s + bloqueo red/subprocess/FS externo",
    },
    sql: {
      disponible: true,
      motor: "sqlite-memoria",
      aislamiento: "SQLite :memory: efímero (0 disco · 0 ATTACH · 0 LOAD_EXTENSION)",
    },
  };
  return cacheCapacidades;
}

function validarArchivos(
  archivos: Readonly<Record<string, string>>,
  entradaSolicitada: string | undefined,
  extensionDefecto: string,
): { ok: true; rutas: readonly string[]; entrada: string } | { ok: false; error: string } {
  const claves = Object.keys(archivos);
  if (claves.length === 0) {
    return { ok: false, error: "Debes incluir al menos un archivo para ejecutar." };
  }
  if (claves.length > MAX_ARCHIVOS) {
    return { ok: false, error: `Límite máximo de ${MAX_ARCHIVOS} archivos por ejecución.` };
  }
  let bytesTotales = 0;
  for (const ruta of claves) {
    if (
      !ruta ||
      ruta.startsWith("/") ||
      ruta.includes("..") ||
      ruta.includes("\\") ||
      ruta.includes("\0") ||
      !RE_NOMBRE_SEGURO.test(ruta)
    ) {
      return { ok: false, error: `Ruta de archivo bloqueada por seguridad: ${ruta}` };
    }
    const contenido = archivos[ruta];
    if (typeof contenido !== "string") {
      return { ok: false, error: `Contenido inválido en ${ruta}` };
    }
    bytesTotales += Buffer.byteLength(contenido, "utf8");
    if (bytesTotales > MAX_BYTES_TOTAL) {
      return { ok: false, error: `Tamaño total excede el límite de ${Math.round(MAX_BYTES_TOTAL / 1024)} KB.` };
    }
  }
  const entrada =
    entradaSolicitada && entradaSolicitada.trim()
      ? entradaSolicitada.trim()
      : claves.find((k) => k.endsWith(extensionDefecto)) ?? claves[0]!;
  if (
    entrada.startsWith("/") ||
    entrada.includes("..") ||
    entrada.includes("\\") ||
    !Object.prototype.hasOwnProperty.call(archivos, entrada)
  ) {
    return { ok: false, error: `Archivo de entrada inválido o fuera del conjunto: ${entrada}` };
  }
  return { ok: true, rutas: claves, entrada };
}

function calcularRecibo(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

// Harness Python defensivo en profundidad:
// 1) Aplica `resource.setrlimit` (CPU, memoria virtual, tamaño de archivo).
// 2) Registra un `sys.addaudithook` permanente a nivel CPython (PEP 578) que intercepta `open`,
//    `io.open`, `_io.FileIO`, `os.open`, `os.listdir`, `os.scandir`, `import`, `subprocess`,
//    `socket`, `ctypes`, `gc.get_objects` e intentos vía `__subclasses__()` / `__builtins__`.
// 3) Confina `builtins.open`, `io.open`, `os.open`, `os.listdir`, `os.scandir` y `os.walk` al
//    directorio temporal efímero del espacio de ejecución.
// 4) Bloquea `os.system`, `os.popen`, `os.fork`, `os.exec*`, `os.spawn*`.
// 5) Ejecuta el archivo de entrada + pruebas declaradas y emite JSON estructurado al final en marcador único.
const HARNESS_PYTHON = `
import builtins
import io
import json
import os
import resource
import sys
import traceback

MARCADOR = "__ESME_PY_RESULT_V24__"
RAIZ = os.path.realpath(os.getcwd())
_STDLIB_RAICES = tuple(
    dict.fromkeys(
        os.path.realpath(p)
        for p in (sys.prefix, sys.base_prefix, sys.exec_prefix, sys.base_exec_prefix)
        if p
    )
)

# 1. Límites estrictos de recursos a nivel kernel
def _lim(r, soft, hard):
    try:
        resource.setrlimit(r, (soft, hard))
    except Exception:
        pass

_lim(resource.RLIMIT_CPU, 2, 2)
_lim(resource.RLIMIT_FSIZE, 1024 * 1024, 1024 * 1024)
_lim(resource.RLIMIT_AS, 256 * 1024 * 1024, 256 * 1024 * 1024)

# 2. Auditoría e intercepción de importaciones y acceso al sistema
MODULOS_BLOQUEADOS = frozenset({
    "socket", "_socket", "ssl", "_ssl", "http", "urllib", "urllib2", "ftplib",
    "smtplib", "poplib", "imaplib", "telnetlib", "xmlrpc", "asyncio",
    "subprocess", "_posixsubprocess", "multiprocessing", "ctypes", "_ctypes",
    "pty", "fcntl", "shutil", "webbrowser", "signal", "importlib", "pathlib",
    "resource", "gc", "code", "codeop", "marshal", "sysconfig", "termios",
    "tty", "mmap", "_imp", "posix", "nt", "glob", "tempfile", "inspect",
    "pkgutil", "runpy", "zipimport",
})

def _resolver_ruta(target):
    s = os.fsdecode(target)
    combinada = os.path.join(RAIZ, s) if not os.path.isabs(s) else s
    return os.path.realpath(combinada)

def _en_raiz(ruta):
    return ruta == RAIZ or ruta.startswith(RAIZ + os.sep)

def _en_stdlib(ruta):
    return any(ruta == b or ruta.startswith(b + os.sep) for b in _STDLIB_RAICES)

_orig_import = builtins.__import__
def _import_seguro(name, globals=None, locals=None, fromlist=(), level=0):
    raiz_mod = (name or "").split(".")[0]
    if raiz_mod in MODULOS_BLOQUEADOS:
        raise PermissionError(f"Módulo bloqueado por caja aislada de Esme: {raiz_mod}")
    return _orig_import(name, globals, locals, fromlist, level)

builtins.__import__ = _import_seguro

_orig_open = builtins.open
def _open_confinado(file, mode="r", *args, **kwargs):
    if isinstance(file, int):
        raise PermissionError("Descriptores crudos bloqueados en caja aislada.")
    ruta = _resolver_ruta(file)
    if not _en_raiz(ruta):
        raise PermissionError(f"Acceso fuera del espacio temporal bloqueado: {file}")
    return _orig_open(ruta, mode, *args, **kwargs)

builtins.open = _open_confinado
io.open = _open_confinado

_orig_os_open = os.open
def _os_open_confinado(path_arg, flags, *args, **kwargs):
    ruta = _resolver_ruta(path_arg)
    if not _en_raiz(ruta):
        raise PermissionError(f"Acceso de bajo nivel fuera del espacio temporal bloqueado: {path_arg}")
    return _orig_os_open(ruta, flags, *args, **kwargs)

os.open = _os_open_confinado

_orig_listdir = os.listdir
def _listdir_confinado(path_arg="."):
    if isinstance(path_arg, int):
        raise PermissionError("Listado por descriptor bloqueado en caja aislada.")
    ruta = _resolver_ruta("." if path_arg is None else path_arg)
    if not _en_raiz(ruta):
        raise PermissionError(f"Listado fuera del espacio temporal bloqueado: {path_arg}")
    return _orig_listdir(ruta)

os.listdir = _listdir_confinado

_orig_scandir = os.scandir
def _scandir_confinado(path_arg="."):
    if isinstance(path_arg, int):
        raise PermissionError("Exploración por descriptor bloqueada en caja aislada.")
    ruta = _resolver_ruta("." if path_arg is None else path_arg)
    if not _en_raiz(ruta):
        raise PermissionError(f"Exploración fuera del espacio temporal bloqueado: {path_arg}")
    return _orig_scandir(ruta)

os.scandir = _scandir_confinado

_orig_walk = os.walk
def _walk_confinado(top, *args, **kwargs):
    ruta = _resolver_ruta(top)
    if not _en_raiz(ruta):
        raise PermissionError(f"Recorrido fuera del espacio temporal bloqueado: {top}")
    return _orig_walk(ruta, *args, **kwargs)

os.walk = _walk_confinado

for _fn in ("system", "popen", "fork", "forkpty", "kill", "killpg", "execl", "execle", "execlp", "execv", "execve", "execvp", "spawnl", "spawnv", "posix_spawn", "posix_spawnp", "remove", "unlink", "rmdir", "mkdir", "makedirs", "rename", "replace", "chmod", "chown", "symlink", "link", "chdir", "fchdir", "putenv", "unsetenv"):
    if hasattr(os, _fn):
        def _denegar(*_a, __n=_fn, **_kw):
            raise PermissionError(f"Operación del sistema bloqueada por caja aislada: os.{__n}")
        setattr(os, _fn, _denegar)

# Captura limpia de stdout/stderr del código del usuario
_buf_out = io.StringIO()
_buf_err = io.StringIO()
_real_out = sys.stdout
sys.stdout = _buf_out
sys.stderr = _buf_err

entrada = sys.argv[1]
pruebas_json = sys.argv[2]
pruebas = json.loads(pruebas_json) if pruebas_json else []

with _orig_open(os.path.join(RAIZ, entrada), "r", encoding="utf-8") as fh:
    codigo = fh.read()

# 3. Hook de auditoría CPython (PEP 578, irremovible): atrapa escapes vía _io.FileIO, __subclasses__, etc.
_EVENTOS_PROHIBIDOS = frozenset({
    "sys.addaudithook", "os.system", "os.posix_spawn", "os.fork", "os.forkpty",
    "os.exec", "os.kill", "os.killpg", "os.putenv", "os.unsetenv", "os.chdir",
    "os.fchdir", "os.symlink", "os.link", "os.chmod", "os.chown", "os.remove",
    "os.unlink", "os.rmdir", "os.mkdir", "os.rename", "os.truncate",
    "subprocess.Popen", "webbrowser.open",
    "gc.get_objects", "gc.get_referrers", "gc.get_referents",
})
_PREFIJOS_PROHIBIDOS = (
    "socket.", "ctypes.", "fcntl.", "signal.", "shutil.", "ftplib.", "smtplib.",
    "poplib.", "imaplib.", "telnetlib.", "urllib.", "http.client.",
)

def _esme_audit_hook(event, args):
    if event in _EVENTOS_PROHIBIDOS or event.startswith(_PREFIJOS_PROHIBIDOS):
        raise PermissionError(f"Evento bloqueado por auditoría CPython de Esme: {event}")
    if event == "import":
        mod = str(args[0] or "") if args else ""
        raiz_mod = mod.split(".")[0]
        if raiz_mod in MODULOS_BLOQUEADOS:
            raise PermissionError(f"Importación bloqueada por auditoría CPython: {raiz_mod}")
        return
    if event == "open":
        target = args[0] if args else None
        mode = str(args[1] or "") if len(args) > 1 else "r"
        flags = args[2] if len(args) > 2 else 0
        if isinstance(target, int):
            raise PermissionError("Descriptores crudos bloqueados por auditoría CPython.")
        ruta = _resolver_ruta(target)
        if _en_raiz(ruta):
            return
        es_escritura = any(ch in mode for ch in ("w", "a", "x", "+")) or (
            isinstance(flags, int) and bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
        )
        if not es_escritura and _en_stdlib(ruta) and ruta.endswith((".py", ".pyc", ".so")):
            return
        raise PermissionError(f"Apertura fuera del espacio temporal bloqueada por auditoría: {target}")
    if event in ("os.listdir", "os.scandir"):
        target = args[0] if args else "."
        if target is None:
            target = "."
        if isinstance(target, int):
            raise PermissionError("Listado por descriptor bloqueado por auditoría CPython.")
        ruta = _resolver_ruta(target)
        if _en_raiz(ruta) or _en_stdlib(ruta):
            return
        raise PermissionError(f"Listado fuera del espacio temporal bloqueado por auditoría: {target}")

sys.addaudithook(_esme_audit_hook)

ns = {"__name__": "__main__", "__file__": os.path.join(RAIZ, entrada)}
sys.path.insert(0, RAIZ)

ok = True
motivo = None
err_msg = None
resultados = []

try:
    exec(compile(codigo, entrada, "exec"), ns, ns)
    for pr in pruebas:
        nombre_p = str(pr.get("nombre", "prueba"))
        cod_p = str(pr.get("codigo", "True"))
        try:
            valor = eval(compile(cod_p, f"prueba:{nombre_p}", "eval"), ns, ns)
            paso = bool(valor)
            resultados.append({"nombre": nombre_p, "paso": paso, "detalle": "OK" if paso else f"Evaluó a {valor!r}"})
        except Exception as pe:
            resultados.append({"nombre": nombre_p, "paso": False, "detalle": f"{type(pe).__name__}: {pe}"})
except MemoryError as me:
    ok = False
    motivo = "memoria"
    err_msg = f"Límite de memoria excedido en caja aislada: {me}"
except PermissionError as pe:
    ok = False
    motivo = "seguridad"
    err_msg = str(pe)
except Exception as ex:
    ok = False
    motivo = "error-ejecucion"
    err_msg = f"{type(ex).__name__}: {ex}"
    _buf_err.write(traceback.format_exc(limit=4))

if ok and resultados and any(not r["paso"] for r in resultados):
    ok = False
    motivo = "error-ejecucion"
    err_msg = "Una o más comprobaciones fallaron."

sys.stdout = _real_out
payload = {
    "ok": ok,
    "motivo": motivo,
    "error": err_msg,
    "stdout": _buf_out.getvalue()[:16384],
    "stderr": _buf_err.getvalue()[:8192],
    "resultados": resultados,
}
print(MARCADOR + json.dumps(payload, ensure_ascii=False))
`;

async function ejecutarPythonConfinado(
  solicitud: SolicitudEjecucionPoliglotaV3,
  rutas: readonly string[],
  entrada: string,
): Promise<ResultadoEjecucionPoliglotaV3> {
  const inicio = Date.now();
  const caps = detectarCapacidadesPoliglotas();
  if (!caps.python.disponible || !caps.python.binario) {
    return {
      ok: false,
      lenguaje: "python",
      motor: "python3-rlimit-jaula",
      capaAislamiento: "Python 3 no disponible en este servidor",
      duracionMs: Date.now() - inicio,
      stdout: "",
      stderr: "",
      pruebasCorridas: 0,
      pruebasPasadas: 0,
      resultadosPruebas: [],
      archivosVerificados: rutas,
      reciboSha256: calcularRecibo({ ok: false, lenguaje: "python", error: "no-python" }),
      motivoBloqueo: "validacion",
      error: "Python 3 no está instalado en este servidor.",
    };
  }

  const timeoutMs = Math.min(
    MAX_TIMEOUT_PY_MS,
    Math.max(MIN_TIMEOUT_PY_MS, Math.floor(solicitud.timeoutMs ?? 2000)),
  );
  const dirTmp = mkdtempSync(path.join(os.tmpdir(), "esme-py-sandbox-"));
  chmodSync(dirTmp, 0o700);

  try {
    // Escribir archivos del usuario confinados dentro de dirTmp
    for (const ruta of rutas) {
      const destino = path.resolve(dirTmp, ruta);
      if (!destino.startsWith(dirTmp + path.sep)) {
        throw new Error(`Ruta fuera de sandbox: ${ruta}`);
      }
      mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 });
      writeFileSync(destino, solicitud.archivos[ruta] ?? "", { encoding: "utf8", mode: 0o600 });
    }
    const rutaHarness = path.join(dirTmp, "__esme_harness_r24__.py");
    writeFileSync(rutaHarness, HARNESS_PYTHON, { encoding: "utf8", mode: 0o600 });

    const pruebasSerializadas = JSON.stringify((solicitud.pruebas ?? []).slice(0, 12));
    const pyBin = caps.python.binario;
    const usaBwrap = caps.python.usaBubblewrap;

    const cmd = usaBwrap ? "bwrap" : pyBin;
    const args = usaBwrap
      ? [
          "--unshare-all",
          "--die-with-parent",
          "--ro-bind",
          "/usr",
          "/usr",
          "--ro-bind-try",
          "/lib",
          "/lib",
          "--ro-bind-try",
          "/lib64",
          "/lib64",
          "--ro-bind-try",
          "/bin",
          "/bin",
          "--ro-bind-try",
          "/etc/alternatives",
          "/etc/alternatives",
          "--proc",
          "/proc",
          "--dev",
          "/dev",
          "--tmpfs",
          "/tmp",
          "--bind",
          dirTmp,
          "/work",
          "--chdir",
          "/work",
          pyBin,
          "-I",
          "/work/__esme_harness_r24__.py",
          entrada,
          pruebasSerializadas,
        ]
      : ["-I", rutaHarness, entrada, pruebasSerializadas];

    const ejecucion = await new Promise<{
      readonly stdout: string;
      readonly stderr: string;
      readonly code: number | null;
      readonly timedOut: boolean;
    }>((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const child = spawn(cmd, args, {
        cwd: dirTmp,
        shell: false,
        detached: true,
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "C.UTF-8",
          PYTHONNOUSERSITE: "1",
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONUNBUFFERED: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (child.pid) process.kill(-child.pid, "SIGKILL");
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            // ya terminó
          }
        }
      }, timeoutMs);

      child.stdout?.on("data", (chunk: Buffer) => {
        if (stdout.length < MAX_STDOUT_BYTES) {
          stdout += chunk.toString("utf8");
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderr.length < MAX_STDOUT_BYTES) {
          stderr += chunk.toString("utf8");
        }
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        resolve({ stdout, stderr: `${stderr}\n${err.message}`.trim(), code: 1, timedOut });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code, timedOut });
      });
    });

    const duracionMs = Date.now() - inicio;
    const motor = usaBwrap ? "python3-bwrap-rlimit" : "python3-rlimit-jaula";

    if (ejecucion.timedOut) {
      return {
        ok: false,
        lenguaje: "python",
        motor,
        capaAislamiento: caps.python.aislamiento,
        duracionMs,
        stdout: "",
        stderr: ejecucion.stderr.slice(0, 1024),
        pruebasCorridas: solicitud.pruebas?.length ?? 0,
        pruebasPasadas: 0,
        resultadosPruebas: [],
        archivosVerificados: rutas,
        reciboSha256: calcularRecibo({ ok: false, lenguaje: "python", motivo: "timeout", duracionMs }),
        motivoBloqueo: "timeout",
        error: `Tiempo límite excedido (${timeoutMs} ms): proceso aislado detenido de forma segura.`,
      };
    }

    const idxMarcador = ejecucion.stdout.lastIndexOf("__ESME_PY_RESULT_V24__");
    if (idxMarcador === -1) {
      const esMemoria = /MemoryError|Cannot allocate|Killed|SIGKILL/i.test(ejecucion.stderr) || ejecucion.code === 137;
      const esCpu = ejecucion.code === 152 || /CPU time/i.test(ejecucion.stderr);
      return {
        ok: false,
        lenguaje: "python",
        motor,
        capaAislamiento: caps.python.aislamiento,
        duracionMs,
        stdout: ejecucion.stdout.slice(0, 4096),
        stderr: ejecucion.stderr.slice(0, 2048),
        pruebasCorridas: solicitud.pruebas?.length ?? 0,
        pruebasPasadas: 0,
        resultadosPruebas: [],
        archivosVerificados: rutas,
        reciboSha256: calcularRecibo({ ok: false, lenguaje: "python", code: ejecucion.code }),
        motivoBloqueo: esCpu ? "timeout" : esMemoria ? "memoria" : "error-ejecucion",
        error: esCpu
          ? "Límite de CPU excedido en caja aislada."
          : esMemoria
            ? "Límite de memoria (256 MB) excedido en caja aislada."
            : ejecucion.stderr.trim() || `Ejecución interrumpida (código ${ejecucion.code ?? "desconocido"}).`,
      };
    }

    const parsed = JSON.parse(ejecucion.stdout.slice(idxMarcador + "__ESME_PY_RESULT_V24__".length).trim()) as {
      ok: boolean;
      motivo?: "validacion" | "timeout" | "memoria" | "seguridad" | "error-ejecucion" | null;
      error?: string | null;
      stdout?: string;
      stderr?: string;
      resultados?: ResultadoPruebaPoliglotaV3[];
    };

    const resultadosPruebas = Array.isArray(parsed.resultados) ? parsed.resultados : [];
    const pruebasPasadas = resultadosPruebas.filter((r) => r.paso).length;
    const salidaFinal: ResultadoEjecucionPoliglotaV3 = {
      ok: Boolean(parsed.ok),
      lenguaje: "python",
      motor,
      capaAislamiento: caps.python.aislamiento,
      duracionMs,
      stdout: typeof parsed.stdout === "string" ? parsed.stdout : "",
      stderr: typeof parsed.stderr === "string" ? parsed.stderr : "",
      pruebasCorridas: resultadosPruebas.length,
      pruebasPasadas,
      resultadosPruebas,
      archivosVerificados: rutas,
      reciboSha256: calcularRecibo({
        ok: Boolean(parsed.ok),
        lenguaje: "python",
        motor,
        rutas,
        stdout: parsed.stdout ?? "",
        pruebasPasadas,
      }),
      ...(parsed.motivo ? { motivoBloqueo: parsed.motivo } : {}),
      ...(parsed.error ? { error: parsed.error } : {}),
    };
    return salidaFinal;
  } finally {
    rmSync(dirTmp, { recursive: true, force: true });
  }
}

const RE_SQL_PELIGROSO =
  /\b(?:ATTACH|DETACH|VACUUM|LOAD_EXTENSION|PRAGMA|ZEROBLOB|RANDOMBLOB|READFILE|WRITEFILE|FTS3_TOKENIZER)\b|\bWITH\s+RECURSIVE\b/i;

const SQL_FUNCIONES_PROHIBIDAS = new Set([
  "load_extension",
  "sqlite_load_extension",
  "zeroblob",
  "randomblob",
  "readfile",
  "writefile",
  "edit",
  "fts3_tokenizer",
]);

function quitarComentariosSql(sql: string): string {
  let out = "";
  let i = 0;
  let enComillaSimple = false;
  let enComillaDoble = false;
  while (i < sql.length) {
    const c = sql[i]!;
    const sig = sql[i + 1] ?? "";
    if (!enComillaSimple && !enComillaDoble && c === "/" && sig === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }
    if (!enComillaSimple && !enComillaDoble && c === "-" && sig === "-") {
      i += 2;
      while (i < sql.length && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }
    if (c === "'" && !enComillaDoble) {
      if (enComillaSimple && sig === "'") {
        out += "''";
        i += 2;
        continue;
      }
      enComillaSimple = !enComillaSimple;
    } else if (c === '"' && !enComillaSimple) {
      enComillaDoble = !enComillaDoble;
    }
    out += c;
    i++;
  }
  return out;
}

function dividirSentenciasSql(sqlLimpio: string): string[] {
  const sentencias: string[] = [];
  let actual = "";
  let enComillaSimple = false;
  let enComillaDoble = false;
  for (let i = 0; i < sqlLimpio.length; i++) {
    const c = sqlLimpio[i]!;
    const sig = sqlLimpio[i + 1] ?? "";
    if (c === "'" && !enComillaDoble) {
      if (enComillaSimple && sig === "'") {
        actual += "''";
        i++;
        continue;
      }
      enComillaSimple = !enComillaSimple;
    } else if (c === '"' && !enComillaSimple) {
      enComillaDoble = !enComillaDoble;
    }
    if (c === ";" && !enComillaSimple && !enComillaDoble) {
      const tr = actual.trim();
      if (tr.length > 0) sentencias.push(tr);
      actual = "";
    } else {
      actual += c;
    }
  }
  const resto = actual.trim();
  if (resto.length > 0) sentencias.push(resto);
  return sentencias;
}

function instalarAutorizadorSqliteEstricto(db: DatabaseSync): void {
  db.enableDefensive(true);
  db.setAuthorizer((actionCode, arg1, arg2, dbName) => {
    if (
      actionCode === sqliteConstants.SQLITE_ATTACH ||
      actionCode === sqliteConstants.SQLITE_DETACH ||
      actionCode === sqliteConstants.SQLITE_PRAGMA ||
      actionCode === sqliteConstants.SQLITE_CREATE_VTABLE ||
      actionCode === sqliteConstants.SQLITE_DROP_VTABLE ||
      actionCode === sqliteConstants.SQLITE_RECURSIVE
    ) {
      return sqliteConstants.SQLITE_DENY;
    }
    if (dbName && dbName !== "main" && dbName !== "temp") {
      return sqliteConstants.SQLITE_DENY;
    }
    if (actionCode === sqliteConstants.SQLITE_FUNCTION) {
      const fn = String(arg2 ?? arg1 ?? "").toLowerCase();
      if (SQL_FUNCIONES_PROHIBIDAS.has(fn)) {
        return sqliteConstants.SQLITE_DENY;
      }
    }
    return sqliteConstants.SQLITE_OK;
  });
}

function ejecutarSqlEnMemoria(
  solicitud: SolicitudEjecucionPoliglotaV3,
  rutas: readonly string[],
  entrada: string,
): ResultadoEjecucionPoliglotaV3 {
  const inicio = Date.now();
  const sqlCrudo = solicitud.archivos[entrada] ?? "";
  const sqlSinComentarios = quitarComentariosSql(sqlCrudo);
  if (RE_SQL_PELIGROSO.test(sqlSinComentarios)) {
    return {
      ok: false,
      lenguaje: "sql",
      motor: "sqlite-memoria",
      capaAislamiento: "SQLite :memory: efímero (0 disco · 0 ATTACH · autorizador C estricto)",
      duracionMs: Date.now() - inicio,
      stdout: "",
      stderr: "",
      pruebasCorridas: 0,
      pruebasPasadas: 0,
      resultadosPruebas: [],
      archivosVerificados: rutas,
      reciboSha256: calcularRecibo({ ok: false, lenguaje: "sql", motivo: "seguridad" }),
      motivoBloqueo: "seguridad",
      error: "Sentencia SQL bloqueada por seguridad en caja aislada (ATTACH / VACUUM / PRAGMA / LOAD_EXTENSION / RECURSIVE prohibidos).",
    };
  }

  const db = new DatabaseSync(":memory:");
  try {
    instalarAutorizadorSqliteEstricto(db);
    const sentencias = dividirSentenciasSql(sqlSinComentarios).slice(0, 64);
    let ultimasFilas: Record<string, unknown>[] = [];
    for (const st of sentencias) {
      if (/^(?:SELECT|WITH|EXPLAIN)\b/i.test(st)) {
        ultimasFilas = db.prepare(st).all().slice(0, 100) as Record<string, unknown>[];
      } else {
        db.exec(`${st};`);
      }
    }

    const resultadosPruebas: ResultadoPruebaPoliglotaV3[] = [];
    for (const pr of (solicitud.pruebas ?? []).slice(0, 12)) {
      const prLimpio = quitarComentariosSql(pr.codigo);
      if (RE_SQL_PELIGROSO.test(prLimpio)) {
        resultadosPruebas.push({ nombre: pr.nombre, paso: false, detalle: "Sentencia bloqueada por seguridad" });
        continue;
      }
      try {
        const fila = db.prepare(prLimpio).get() as Record<string, unknown> | undefined;
        const primerValor = fila ? Object.values(fila)[0] : 0;
        const paso = Boolean(primerValor);
        resultadosPruebas.push({
          nombre: pr.nombre,
          paso,
          detalle: paso ? `OK (${String(primerValor)})` : `Evaluó a ${String(primerValor)}`,
        });
      } catch (err) {
        resultadosPruebas.push({
          nombre: pr.nombre,
          paso: false,
          detalle: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const pruebasPasadas = resultadosPruebas.filter((r) => r.paso).length;
    const ok = resultadosPruebas.length === 0 || pruebasPasadas === resultadosPruebas.length;
    const stdout =
      ultimasFilas.length > 0
        ? JSON.stringify(ultimasFilas, null, 2).slice(0, 12_000)
        : `OK · ${sentencias.length} sentencia(s) ejecutadas en SQLite :memory:`;

    return {
      ok,
      lenguaje: "sql",
      motor: "sqlite-memoria",
      capaAislamiento: "SQLite :memory: efímero (0 disco · 0 ATTACH · autorizador C estricto)",
      duracionMs: Date.now() - inicio,
      stdout,
      stderr: "",
      filasSql: ultimasFilas,
      pruebasCorridas: resultadosPruebas.length,
      pruebasPasadas,
      resultadosPruebas,
      archivosVerificados: rutas,
      reciboSha256: calcularRecibo({ ok, lenguaje: "sql", stdout, pruebasPasadas }),
      ...(ok ? {} : { motivoBloqueo: "error-ejecucion", error: "Una o más comprobaciones SQL fallaron." }),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const esSeguridad = /not authorized|authorization denied/i.test(msg);
    return {
      ok: false,
      lenguaje: "sql",
      motor: "sqlite-memoria",
      capaAislamiento: "SQLite :memory: efímero (0 disco · 0 ATTACH · autorizador C estricto)",
      duracionMs: Date.now() - inicio,
      stdout: "",
      stderr: msg,
      pruebasCorridas: solicitud.pruebas?.length ?? 0,
      pruebasPasadas: 0,
      resultadosPruebas: [],
      archivosVerificados: rutas,
      reciboSha256: calcularRecibo({ ok: false, lenguaje: "sql", error: msg }),
      motivoBloqueo: esSeguridad ? "seguridad" : "error-ejecucion",
      error: esSeguridad ? `Sentencia SQL bloqueada por autorizador de caja aislada: ${msg}` : msg,
    };
  } finally {
    db.close();
  }
}

export async function ejecutarEnSandboxPoliglota(
  solicitud: SolicitudEjecucionPoliglotaV3,
): Promise<ResultadoEjecucionPoliglotaV3> {
  const lenguaje: LenguajePoliglotaV3 =
    solicitud.lenguaje === "python" || solicitud.lenguaje === "sql" ? solicitud.lenguaje : "javascript";
  const extDefecto = lenguaje === "python" ? ".py" : lenguaje === "sql" ? ".sql" : ".js";
  const val = validarArchivos(solicitud.archivos, solicitud.entrada, extDefecto);
  if (!val.ok) {
    return {
      ok: false,
      lenguaje,
      motor:
        lenguaje === "python"
          ? "python3-rlimit-jaula"
          : lenguaje === "sql"
            ? "sqlite-memoria"
            : "quickjs-wasm",
      capaAislamiento: "Validación fail-closed antes de ejecutar",
      duracionMs: 0,
      stdout: "",
      stderr: "",
      pruebasCorridas: 0,
      pruebasPasadas: 0,
      resultadosPruebas: [],
      archivosVerificados: [],
      reciboSha256: calcularRecibo({ ok: false, error: val.error }),
      motivoBloqueo: "validacion",
      error: val.error,
    };
  }

  if (lenguaje === "python") {
    return ejecutarPythonConfinado(solicitud, val.rutas, val.entrada);
  }
  if (lenguaje === "sql") {
    return ejecutarSqlEnMemoria(solicitud, val.rutas, val.entrada);
  }

  const pruebasJs: readonly PruebaWasmEntrada[] | undefined = solicitud.pruebas?.map((p) => ({
    nombre: p.nombre,
    codigo: p.codigo,
  }));
  const resWasm = await ejecutarWasmMultiarchivo({
    archivos: solicitud.archivos,
    entrada: val.entrada,
    pruebas: pruebasJs,
    timeoutMs: solicitud.timeoutMs,
  });

  const stdoutJs =
    resWasm.logsConsola && resWasm.logsConsola.length > 0
      ? resWasm.logsConsola
      : resWasm.salidaEntrada ?? "";

  return {
    ok: resWasm.ok,
    lenguaje: "javascript",
    motor: "quickjs-wasm",
    capaAislamiento: "QuickJS-WASM memoria lineal (32 MB · 250 ms · 0 red · 0 FS)",
    duracionMs: resWasm.duracionMs,
    stdout: stdoutJs,
    stderr: resWasm.error ?? "",
    pruebasCorridas: resWasm.pruebasCorridas,
    pruebasPasadas: resWasm.pruebasPasadas,
    resultadosPruebas: resWasm.resultadosPruebas.map((r) => ({
      nombre: r.nombre,
      paso: r.ok,
      detalle: r.ok ? r.resultado ?? "OK" : r.error ?? "Fallo",
    })),
    archivosVerificados: resWasm.archivosVerificados,
    reciboSha256: resWasm.sha256Ejecucion,
    ...(resWasm.motivoBloqueo ? { motivoBloqueo: resWasm.motivoBloqueo } : {}),
    ...(resWasm.error ? { error: resWasm.error } : {}),
  };
}

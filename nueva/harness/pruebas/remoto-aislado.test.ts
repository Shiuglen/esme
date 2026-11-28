import { execFile } from "node:child_process";
import { chmod, lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Aislamiento } from "../src/aislamiento/index.js";
import { huellaIntegridad } from "../src/dirigir/integridad.js";
import type { Lanzador } from "../src/motores/aislar-motor.js";
import {
  construirArgumentosSsh,
  construirEntornoSsh,
  construirOrdenPodmanRemoto,
  crearLanzadorRemoto,
  diagnosticarNodo,
  EjecutorRemoto,
  ErrorSeguridadSsh,
  filtrarEntornoRemoto,
  parsearConfigSshd,
  parsearSondaDoctor,
  prepararDirectorioControl,
  rutaSocketControl,
  TransporteSsh,
  validarArgumentosSsh,
  validarConfigNodoSsh,
} from "../src/remoto/index.js";

const RAIZ_TMP = "/tmp/esme-swarm-remoto";
const DIR_BIN = path.join(RAIZ_TMP, "bin");
const BIN_SSH_SIMULADO = path.join(DIR_BIN, "ssh-simulado");
const BIN_SSH_RECHAZA = path.join(DIR_BIN, "ssh-rechaza");
const LOG_SSH = path.join(RAIZ_TMP, "ssh-invocaciones.jsonl");
const DIR_CONTROL = path.join(RAIZ_TMP, "control-ssh");
const BASE_REMOTA = path.join(RAIZ_TMP, "nodo-remoto-copias");
const HOME_REMOTO_SIMULADO = path.join(RAIZ_TMP, "home-remoto");

const ejecutarProceso = (cmd: string, args: string[], cwd?: string): Promise<{ ok: boolean; stdout: string; stderr: string }> =>
  new Promise((resolve) =>
    execFile(cmd, args, { cwd, encoding: "utf8", timeout: 15_000 }, (err, stdout, stderr) =>
      resolve({ ok: !err, stdout, stderr }),
    ),
  );

/** Script ejecutable `ssh` simulado que registra argumentos y entorno recibidos y ejecuta localmente la orden remota de verdad. */
function scriptSshSimulado(logPath: string, fakeHome: string): string {
  return `#!/usr/bin/env bash
set -u
LOG_FILE=${JSON.stringify(logPath)}
FAKE_HOME=${JSON.stringify(fakeHome)}

# Registra los argumentos exactos y las claves del entorno recibidas por ssh (para auditar seguridad).
ARGS_JOINED=$(printf '%s\\0' "$@" | tr '\\0' '|')
ENV_KEYS=$(env | cut -d= -f1 | sort | paste -sd, -)
printf 'ARGS=%s\\nENV=%s\\n---\\n' "$ARGS_JOINED" "$ENV_KEYS" >> "$LOG_FILE"

# Parseo realista de banderas SSH hasta encontrar destino y orden remota.
SALIDA_CONTROL=0
while [ $# -gt 0 ]; do
  case "$1" in
    -T|-N|-n|-q|-v)
      shift
      ;;
    -O)
      if [ "\${2:-}" = "exit" ]; then SALIDA_CONTROL=1; fi
      shift 2
      ;;
    -o|-p|-i|-S|-F|-l)
      shift 2
      ;;
    --)
      shift
      break
      ;;
    -*)
      shift
      ;;
    *)
      break
      ;;
  esac
done

if [ "$SALIDA_CONTROL" = "1" ]; then
  exit 0
fi

DESTINO="\${1:-}"
shift || true
ORDEN="$*"

if [ -z "$DESTINO" ]; then
  echo "ssh-simulado: falta destino" >&2
  exit 255
fi

if [ -z "$ORDEN" ]; then
  exit 0
fi

export HOME="$FAKE_HOME"
exec /bin/sh -c "$ORDEN"
`;
}

function scriptSshRechazaLlave(): string {
  return `#!/bin/sh
echo "Permission denied (publickey)." >&2
exit 255
`;
}

async function leerLogSsh(): Promise<Array<{ args: string[]; envKeys: string[] }>> {
  const texto = await readFile(LOG_SSH, "utf8").catch(() => "");
  const bloques = texto.split("\n---\n").filter((b) => b.trim().length > 0);
  return bloques.map((b) => {
    const lineas = b.split("\n");
    const argsRaw = (lineas.find((l) => l.startsWith("ARGS=")) ?? "ARGS=").slice(5);
    const envRaw = (lineas.find((l) => l.startsWith("ENV=")) ?? "ENV=").slice(4);
    const args = argsRaw.endsWith("|") ? argsRaw.slice(0, -1).split("|") : argsRaw ? argsRaw.split("|") : [];
    const envKeys = envRaw ? envRaw.split(",").filter(Boolean) : [];
    return { args, envKeys };
  });
}

async function limpiarLogSsh(): Promise<void> {
  await writeFile(LOG_SSH, "", "utf8");
}

function crearTransportePrueba(extra: Partial<ConstructorParameters<typeof TransporteSsh>[0]> = {}): TransporteSsh {
  return new TransporteSsh({
    host: "nodo-133.interno.test",
    usuario: "esme_usuario",
    puerto: 2222,
    llavePrivada: path.join(RAIZ_TMP, "llave_ed25519_falsa"),
    knownHosts: path.join(RAIZ_TMP, "known_hosts_falso"),
    directorioControl: DIR_CONTROL,
    binarioSsh: BIN_SSH_SIMULADO,
    ...extra,
  });
}

beforeAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
  await mkdir(DIR_BIN, { recursive: true, mode: 0o700 });
  await mkdir(path.join(HOME_REMOTO_SIMULADO, ".ssh"), { recursive: true, mode: 0o700 });
  await chmod(HOME_REMOTO_SIMULADO, 0o700);
  await writeFile(path.join(HOME_REMOTO_SIMULADO, ".ssh", "id_ed25519"), "LLAVE-REMOTA-SECRETA-SIMULADA\n", { mode: 0o600 });
  await writeFile(path.join(RAIZ_TMP, "llave_ed25519_falsa"), "LLAVE-LOCAL-SIMULADA\n", { mode: 0o600 });
  await writeFile(path.join(RAIZ_TMP, "known_hosts_falso"), "nodo-133.interno.test ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA\n", { mode: 0o600 });

  await writeFile(BIN_SSH_SIMULADO, scriptSshSimulado(LOG_SSH, HOME_REMOTO_SIMULADO), { mode: 0o700 });
  await chmod(BIN_SSH_SIMULADO, 0o700);

  await writeFile(BIN_SSH_RECHAZA, scriptSshRechazaLlave(), { mode: 0o700 });
  await chmod(BIN_SSH_RECHAZA, 0o700);
});

afterAll(async () => {
  await rm(RAIZ_TMP, { recursive: true, force: true });
});

describe("1. Transporte SSH endurecido solo por llave (transporte-ssh.ts)", () => {
  it("genera argumentos SSH obligatorios con StrictHostKeyChecking=yes por defecto y ControlMaster en dir 0700", async () => {
    const transporte = crearTransportePrueba();
    const args = await transporte.argumentosPara("echo hola");

    expect(args).toContain("BatchMode=yes");
    expect(args).toContain("PasswordAuthentication=no");
    expect(args).toContain("KbdInteractiveAuthentication=no");
    expect(args).toContain("ChallengeResponseAuthentication=no");
    expect(args).toContain("PreferredAuthentications=publickey");
    expect(args).toContain("StrictHostKeyChecking=yes");
    expect(args).toContain("ForwardAgent=no");
    expect(args).toContain("ForwardX11=no");
    expect(args).toContain("ClearAllForwardings=yes");
    expect(args).toContain("PermitLocalCommand=no");
    expect(args).toContain("ProxyCommand=none");
    expect(args).toContain("ProxyJump=none");
    expect(args).toContain("ControlMaster=auto");
    expect(args).toContain("IdentitiesOnly=yes");
    expect(args).toContain("-F");
    expect(args[args.indexOf("-F") + 1]).toBe("/dev/null");
    expect(args).toContain("--");
    expect(args).toContain("esme_usuario@nodo-133.interno.test");

    const optControl = args.find((a) => a.startsWith("ControlPath="));
    expect(optControl).toBeDefined();
    const dirSocket = path.dirname(optControl!.slice("ControlPath=".length));
    const st = await lstat(dirSocket);
    expect(st.isDirectory()).toBe(true);
    expect(st.isSymbolicLink()).toBe(false);
    expect(st.mode & 0o777).toBe(0o700);
  });

  it("acepta StrictHostKeyChecking=accept-new solo cuando se declara explícitamente y rechaza 'no'", () => {
    const cfgAcceptNew = validarConfigNodoSsh({
      host: "vps.ejemplo.test",
      usuario: "esme",
      politicaHostKey: "accept-new",
      directorioControl: DIR_CONTROL,
    });
    const args = construirArgumentosSsh(cfgAcceptNew, "true", path.join(DIR_CONTROL, "cm.sock"));
    expect(args).toContain("StrictHostKeyChecking=accept-new");

    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "esme",
        politicaHostKey: "no" as unknown as "yes",
      }),
    ).toThrow(ErrorSeguridadSsh);
  });

  it("rechaza estáticamente contraseñas, sshpass, inyección de opciones SSH y enlaces simbólicos en ControlPath", async () => {
    // Intento de pasar contraseña en el objeto de configuración
    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "esme",
        ...({ password: "secreto" } as Record<string, unknown>),
      }),
    ).toThrow(/contraseña prohibida/i);

    // Intento de usar sshpass o expect como binario
    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "esme",
        binarioSsh: "/usr/bin/sshpass",
      }),
    ).toThrow(ErrorSeguridadSsh);

    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "esme",
        binarioSsh: "expect",
      }),
    ).toThrow(ErrorSeguridadSsh);

    // Inyección de opciones SSH por host o usuario empezando con '-'
    expect(() =>
      validarConfigNodoSsh({
        host: "-oProxyCommand=id",
        usuario: "esme",
      }),
    ).toThrow(ErrorSeguridadSsh);

    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "-oForwardAgent=yes",
      }),
    ).toThrow(ErrorSeguridadSsh);

    // knownHosts apuntando a /dev/null
    expect(() =>
      validarConfigNodoSsh({
        host: "vps.ejemplo.test",
        usuario: "esme",
        knownHosts: "/dev/null",
      }),
    ).toThrow(ErrorSeguridadSsh);

    // Validación estática directa sobre argv manipulados
    expect(() =>
      validarArgumentosSsh("ssh", [
        "-o", "BatchMode=yes",
        "-o", "PasswordAuthentication=yes",
        "-o", "KbdInteractiveAuthentication=no",
        "-o", "StrictHostKeyChecking=yes",
        "-o", "ControlMaster=auto",
        "-o", "ControlPath=/tmp/a.sock",
      ]),
    ).toThrow(ErrorSeguridadSsh);

    expect(() =>
      validarArgumentosSsh("ssh", [
        "-A",
        "-o", "BatchMode=yes",
        "-o", "PasswordAuthentication=no",
        "-o", "KbdInteractiveAuthentication=no",
        "-o", "StrictHostKeyChecking=yes",
        "-o", "ControlMaster=auto",
        "-o", "ControlPath=/tmp/a.sock",
      ]),
    ).toThrow(ErrorSeguridadSsh);

    expect(() =>
      validarArgumentosSsh("sshpass", ["-p", "1234", "ssh", "u@h"]),
    ).toThrow(ErrorSeguridadSsh);

    // Intento de colar PasswordAuthentication=yes duplicado después de PasswordAuthentication=no
    expect(() =>
      validarArgumentosSsh("ssh", [
        "-o", "BatchMode=yes",
        "-o", "PasswordAuthentication=no",
        "-o", "PasswordAuthentication=yes",
        "-o", "KbdInteractiveAuthentication=no",
        "-o", "StrictHostKeyChecking=yes",
        "-o", "ControlMaster=auto",
        "-o", "ControlPath=/tmp/a.sock",
      ]),
    ).toThrow(ErrorSeguridadSsh);

    // Intento de ProxyCommand arbitrario y otras banderas/opciones peligrosas de OpenSSH
    const baseArgsValidos = [
      "-F", "/dev/null",
      "-o", "BatchMode=yes",
      "-o", "PasswordAuthentication=no",
      "-o", "KbdInteractiveAuthentication=no",
      "-o", "StrictHostKeyChecking=yes",
      "-o", "ControlMaster=auto",
      "-o", "ControlPath=/tmp/a.sock",
    ];
    for (const extraPeligroso of [
      ["-o", "ProxyCommand=sh -c id"],
      ["-o", "ProxyJump=atacante.test"],
      ["-o", "KnownHostsCommand=/bin/sh"],
      ["-o", "PKCS11Provider=/tmp/evil.so"],
      ["-o", "SecurityKeyProvider=/tmp/evil.so"],
      ["-o", "RemoteCommand=id"],
      ["-o", "Include=/tmp/evil_ssh_config"],
      ["-o", "GlobalKnownHostsFile=/dev/null"],
      ["-F", "/tmp/evil_config"],
      ["-J", "atacante.test"],
      ["-W", "127.0.0.1:22"],
      ["-w", "0:0"],
      ["-ToProxyCommand=id"],
    ]) {
      expect(() => validarArgumentosSsh("ssh", [...baseArgsValidos, ...extraPeligroso]), extraPeligroso.join(" ")).toThrow(
        ErrorSeguridadSsh,
      );
    }

    // knownHosts con variantes de /dev/null, NONE o espacios, y ControlPath > 104 bytes (AF_UNIX)
    for (const kh of ["NONE", "None", "/dev//null", "/dev/./null", "/tmp/known hosts"]) {
      expect(() =>
        validarConfigNodoSsh({ host: "vps.ejemplo.test", usuario: "esme", knownHosts: kh }),
        kh,
      ).toThrow(ErrorSeguridadSsh);
    }
    expect(() =>
      validarConfigNodoSsh({ host: "vps.ejemplo.test", usuario: "esme", directorioControl: "/tmp/dir con espacio" }),
    ).toThrow(ErrorSeguridadSsh);
    expect(() =>
      rutaSocketControl(`/tmp/${"a".repeat(95)}`, { usuario: "esme", host: "vps.test", puerto: 22 }),
    ).toThrow(ErrorSeguridadSsh);

    // Enlace simbólico en directorioControl debe rechazarse
    const dirReal = path.join(RAIZ_TMP, "control-real");
    const dirLink = path.join(RAIZ_TMP, "control-link");
    await mkdir(dirReal, { recursive: true, mode: 0o700 });
    await symlink(dirReal, dirLink);
    await expect(prepararDirectorioControl(dirLink)).rejects.toThrow(ErrorSeguridadSsh);

    // Directorio con permisos demasiado abiertos (0755) se corrige automáticamente a 0700
    const dirAbierto = path.join(RAIZ_TMP, "control-abierto");
    await mkdir(dirAbierto, { recursive: true, mode: 0o755 });
    await chmod(dirAbierto, 0o755);
    const corregido = await prepararDirectorioControl(dirAbierto);
    expect((await lstat(corregido)).mode & 0o777).toBe(0o700);
  });

  it("aplica lista blanca estricta de entorno y bloquea ANTHROPIC_*, OPENROUTER_* y SSH_AUTH_SOCK", () => {
    const entornoSucio: NodeJS.ProcessEnv = {
      PATH: "/usr/bin:/bin",
      HOME: "/home/test",
      LANG: "C.UTF-8",
      LC_TIME: "C",
      ANTHROPIC_API_KEY: "sk-ant-secreto-real",
      OPENROUTER_API_KEY: "sk-or-secreto-real",
      SSH_AUTH_SOCK: "/run/user/1000/ssh-agent.sock",
      OPENAI_API_KEY: "sk-openai-secreto",
      GITHUB_TOKEN: "ghp_secreto",
      SSHPASS: "contrasena123",
    };

    const limpio = construirEntornoSsh(entornoSucio);
    expect(limpio.PATH).toBe("/usr/bin:/bin");
    expect(limpio.LANG).toBe("C.UTF-8");
    expect(limpio.LC_TIME).toBe("C");
    expect(limpio.ANTHROPIC_API_KEY).toBeUndefined();
    expect(limpio.OPENROUTER_API_KEY).toBeUndefined();
    expect(limpio.SSH_AUTH_SOCK).toBeUndefined();
    expect(limpio.OPENAI_API_KEY).toBeUndefined();
    expect(limpio.GITHUB_TOKEN).toBeUndefined();
    expect(limpio.SSHPASS).toBeUndefined();

    // Intento explícito de inyectar variables secretas en entornoExtra falla estáticamente
    expect(() => construirEntornoSsh(entornoSucio, { ANTHROPIC_API_KEY: "sk-ant" })).toThrow(ErrorSeguridadSsh);
    expect(() => construirEntornoSsh(entornoSucio, { OPENROUTER_API_KEY: "sk-or" })).toThrow(ErrorSeguridadSsh);
    expect(() => construirEntornoSsh(entornoSucio, { SSH_AUTH_SOCK: "/tmp/agent" })).toThrow(ErrorSeguridadSsh);

    // filtrarEntornoRemoto también rechaza sobrescribir variables reservadas del nodo remoto (PATH, HOME, etc.)
    expect(() => filtrarEntornoRemoto({}, { PATH: "/evil" })).toThrow(ErrorSeguridadSsh);
    expect(() => filtrarEntornoRemoto({}, { HOME: "/root" })).toThrow(ErrorSeguridadSsh);
    expect(() => filtrarEntornoRemoto({}, { TMPDIR: "/var/tmp" })).toThrow(ErrorSeguridadSsh);
    expect(filtrarEntornoRemoto({ PATH: "/local", HOME: "/local-home", LANG: "C.UTF-8" }, { TERM: "xterm" })).toEqual({
      LANG: "C.UTF-8",
      LC_MESSAGES: "C",
      TERM: "xterm",
    });
  });

  it("no mata el daemon ControlMaster del mismo PGID al salir normalmente, pero sí mata el grupo en timeout", async () => {
    const pidFile = path.join(RAIZ_TMP, "control-master-simulado.pid");
    const transporte = crearTransportePrueba();
    // Simula un proceso hijo persistente (como OpenSSH ControlPersist) en el mismo PGID que cierra sus FDs
    const resNormal = await transporte.ejecutar(
      `(sleep 30 </dev/null >/dev/null 2>&1 & echo $! > ${JSON.stringify(pidFile)})`,
      { plazoMs: 5_000 },
    );
    expect(resNormal.codigo).toBe(0);
    const pidMaster = Number.parseInt((await readFile(pidFile, "utf8")).trim(), 10);
    expect(Number.isInteger(pidMaster)).toBe(true);
    // Verifica que el proceso persistente sobrevivió a la terminación normal de ejecutar()
    let vivo = true;
    try {
      process.kill(pidMaster, 0);
    } catch {
      vivo = false;
    }
    try {
      expect(vivo).toBe(true);
    } finally {
      try {
        process.kill(pidMaster, "SIGKILL");
      } catch {
        /* ya terminó */
      }
    }
  });
});

describe("2. Ejecutor remoto aislado por usuario (ejecutor-remoto.ts)", () => {
  it("flujo E2E con ssh simulado + tar real + bwrap real: excluye node_modules/.git, aísla red/FS, recupera cambio.diff y deja carpeta local 100 % intacta", async () => {
    await limpiarLogSsh();
    const proyectoLocal = path.join(RAIZ_TMP, "proyecto-e2e");
    await mkdir(path.join(proyectoLocal, "src"), { recursive: true });
    await mkdir(path.join(proyectoLocal, "node_modules", "dep-pesada"), { recursive: true });
    await mkdir(path.join(proyectoLocal, ".git", "refs", "heads"), { recursive: true });

    await writeFile(path.join(proyectoLocal, "src", "saludo.ts"), "export const saludo = () => 'hola';\n");
    await writeFile(path.join(proyectoLocal, "obsoleto.txt"), "borrar esto\n");
    await writeFile(path.join(proyectoLocal, "node_modules", "dep-pesada", "index.js"), "NO DEBE VIAJAR\n");
    await writeFile(path.join(proyectoLocal, ".git", "HEAD"), "ref: refs/heads/main\n");

    const huellaInicial = await huellaIntegridad(proyectoLocal);
    const rutaDiffSalida = path.join(RAIZ_TMP, "cambio-e2e.diff");

    const transporte = crearTransportePrueba({
      entornoLocal: {
        ...process.env,
        ANTHROPIC_API_KEY: "sk-ant-no-debe-salir",
        OPENROUTER_API_KEY: "sk-or-no-debe-salir",
        SSH_AUTH_SOCK: "/tmp/fake-agent.sock",
      },
    });

    const ejecutor = new EjecutorRemoto({
      transporte,
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
      rutaCambioDiff: rutaDiffSalida,
    });

    // Verifica compatibilidad estricta con interfaz Aislamiento
    const comoAislamiento: Aislamiento = ejecutor;
    const estado = await comoAislamiento.disponible();
    expect(estado.disponible).toBe(true);
    expect(estado.nombre).toBe("remoto-bwrap");

    // Orden ejecutada DENTRO de bwrap remoto:
    //  1) comprueba que node_modules y .git NO viajaron por tar
    //  2) comprueba aislamiento de red (solo interfaz `lo`)
    //  3) comprueba que escribir fuera de la copia falla (EROFS)
    //  4) comprueba que secretos del entorno y de $HOME/.ssh no existen
    //  5) modifica src/saludo.ts, crea src/nuevo.ts y borra obsoleto.txt
    const ordenRemota = [
      "set -eu",
      "test ! -e node_modules",
      "test ! -e .git",
      "IFACES=$(cut -d: -f1 /proc/net/dev | tail -n +3 | tr -d ' ' | paste -sd, -)",
      'echo "IFACES=$IFACES"',
      'if echo fugado > /etc/esme-escape-test 2>/dev/null; then echo "ESCAPE_FAIL"; exit 9; else echo "FS_RO_OK"; fi',
      'if cat "$HOME/.ssh/id_ed25519" 2>/dev/null | grep -q LLAVE-REMOTA; then echo "SECRET_LEAK"; exit 8; else echo "HOME_SSH_OCULTO"; fi',
      'echo "ENV_ANTHROPIC=${ANTHROPIC_API_KEY:-AUSENTE}"',
      'echo "ENV_OPENROUTER=${OPENROUTER_API_KEY:-AUSENTE}"',
      'echo "ENV_SSH_SOCK=${SSH_AUTH_SOCK:-AUSENTE}"',
      "printf \"export const saludo = () => 'hola remoto';\\n\" > src/saludo.ts",
      "printf \"export const nuevo = 42;\\n\" > src/nuevo.ts",
      "rm -f obsoleto.txt",
    ].join("\n");

    const res = await ejecutor.ejecutar(ordenRemota, "escritura-en-copia", {
      carpeta: proyectoLocal,
      entorno: {
        ...process.env,
        ANTHROPIC_API_KEY: "sk-ant-no-debe-salir",
        OPENROUTER_API_KEY: "sk-or-no-debe-salir",
        SSH_AUTH_SOCK: "/tmp/fake-agent.sock",
      },
    });

    expect(res.noEjecutada).toBeUndefined();
    expect(res.codigo).toBe(0);
    expect(res.aislado).toBe(true);
    expect(res.motorAislamiento).toBe("bwrap");
    expect(res.copiaRemotaLimpiada).toBe(true);

    // Comportamiento real verificado dentro de bwrap
    expect(res.salida).toContain("IFACES=lo");
    expect(res.salida).toContain("FS_RO_OK");
    expect(res.salida).toContain("HOME_SSH_OCULTO");
    expect(res.salida).toContain("ENV_ANTHROPIC=AUSENTE");
    expect(res.salida).toContain("ENV_OPENROUTER=AUSENTE");
    expect(res.salida).toContain("ENV_SSH_SOCK=AUSENTE");

    // Verifica que cambio.diff refleja exactamente la modificación, alta y baja
    expect(res.cambioDiff).toContain("a/src/saludo.ts");
    expect(res.cambioDiff).toContain("-export const saludo = () => 'hola';");
    expect(res.cambioDiff).toContain("+export const saludo = () => 'hola remoto';");
    expect(res.cambioDiff).toContain("b/src/nuevo.ts");
    expect(res.cambioDiff).toContain("+export const nuevo = 42;");
    expect(res.cambioDiff).toContain("deleted file mode");
    expect(res.cambioDiff).toContain("a/obsoleto.txt");

    // El archivo cambio.diff guardado coincide y se aplica limpiamente con `git apply --check`
    expect(res.rutaCambioDiffGuardada).toBe(rutaDiffSalida);
    expect(await readFile(rutaDiffSalida, "utf8")).toBe(res.cambioDiff);

    const copiaVerificacion = path.join(RAIZ_TMP, "copia-aplicar-diff");
    await mkdir(path.join(copiaVerificacion, "src"), { recursive: true });
    await writeFile(path.join(copiaVerificacion, "src", "saludo.ts"), "export const saludo = () => 'hola';\n");
    await writeFile(path.join(copiaVerificacion, "obsoleto.txt"), "borrar esto\n");
    const chk = await ejecutarProceso("git", ["apply", "--check", rutaDiffSalida], copiaVerificacion);
    expect(chk.ok, chk.stderr).toBe(true);

    // Integridad SHA-256 local 100 % intacta antes y después
    expect(res.integridadLocal.intacta).toBe(true);
    expect(res.integridadLocal.sha256Antes).toBe(huellaInicial.sha256);
    expect(res.integridadLocal.sha256Despues).toBe(huellaInicial.sha256);
    expect(res.integridadLocal.diferencias).toEqual([]);
    expect(await readFile(path.join(proyectoLocal, "src", "saludo.ts"), "utf8")).toBe("export const saludo = () => 'hola';\n");
    expect(await readFile(path.join(proyectoLocal, "obsoleto.txt"), "utf8")).toBe("borrar esto\n");

    // Copia efímera remota borrada completamente
    const remanentes = await readdir(BASE_REMOTA).catch(() => []);
    expect(remanentes).toEqual([]);

    // Auditoría del log de invocaciones SSH: ninguna invocación recibió secretos en env y todas llevaron banderas endurecidas
    const invocaciones = await leerLogSsh();
    expect(invocaciones.length).toBeGreaterThanOrEqual(3);
    for (const inv of invocaciones) {
      expect(inv.args).toContain("BatchMode=yes");
      expect(inv.args).toContain("PasswordAuthentication=no");
      expect(inv.args).toContain("KbdInteractiveAuthentication=no");
      expect(inv.args).toContain("StrictHostKeyChecking=yes");
      expect(inv.args).toContain("ControlMaster=auto");
      expect(inv.envKeys).not.toContain("ANTHROPIC_API_KEY");
      expect(inv.envKeys).not.toContain("OPENROUTER_API_KEY");
      expect(inv.envKeys).not.toContain("SSH_AUTH_SOCK");
    }
  });

  it("en perfil solo-lectura bloquea escrituras dentro de la copia remota y devuelve cambioDiff vacío", async () => {
    const proyecto = path.join(RAIZ_TMP, "proyecto-ro");
    await mkdir(proyecto, { recursive: true });
    await writeFile(path.join(proyecto, "datos.txt"), "original\n");

    const ejecutor = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
    });

    const res = await ejecutor.ejecutar("cat datos.txt && echo mutado > datos.txt", "solo-lectura", {
      carpeta: proyecto,
    });

    expect(res.aislado).toBe(true);
    expect(res.codigo).not.toBe(0);
    expect(res.salida).toContain("original");
    expect(res.salida).toMatch(/Read-only file system/);
    expect(res.cambioDiff).toBe("");
    expect(res.integridadLocal.intacta).toBe(true);
    expect(res.copiaRemotaLimpiada).toBe(true);
  });

  it("rechaza secretos explícitos en entornoExtra y rechaza rutaCambioDiff dentro de la carpeta local", async () => {
    const proyecto = path.join(RAIZ_TMP, "proyecto-rechazos");
    await mkdir(proyecto, { recursive: true });
    await writeFile(path.join(proyecto, "a.txt"), "hola\n");

    const ejecutor = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
    });

    await expect(
      ejecutor.ejecutar("echo x", "escritura-en-copia", {
        carpeta: proyecto,
        entornoExtra: { ANTHROPIC_API_KEY: "sk-ant-bloqueada" },
      }),
    ).rejects.toThrow(ErrorSeguridadSsh);

    await expect(
      ejecutor.ejecutar("echo x", "escritura-en-copia", {
        carpeta: proyecto,
        rutaCambioDiff: path.join(proyecto, "cambio.diff"),
      }),
    ).rejects.toThrow(ErrorSeguridadSsh);

    // También rechaza rutaCambioDiff que apunta dentro de la carpeta local mediante un enlace simbólico
    const enlaceHaciaProyecto = path.join(RAIZ_TMP, "enlace-a-proyecto");
    await symlink(proyecto, enlaceHaciaProyecto);
    await expect(
      ejecutor.ejecutar("echo x", "escritura-en-copia", {
        carpeta: proyecto,
        rutaCambioDiff: path.join(enlaceHaciaProyecto, "cambio.diff"),
      }),
    ).rejects.toThrow(ErrorSeguridadSsh);
  });

  it("neutraliza .gitignore/.gitattributes escritos por la tarea remota y rechaza baseRemota si es symlink", async () => {
    const proyecto = path.join(RAIZ_TMP, "proyecto-gitignore-hostil");
    await mkdir(proyecto, { recursive: true });
    await writeFile(path.join(proyecto, "base.txt"), "inicial\n");

    const ejecutor = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
    });

    // La tarea intenta ocultar cambios escribiendo un .gitignore que ignora todo y .gitattributes con filtro
    const res = await ejecutor.ejecutar(
      "printf '*\\n' > .gitignore && printf '* filter=malicioso\\n' > .gitattributes && echo secreto > oculto.txt",
      "escritura-en-copia",
      { carpeta: proyecto },
    );
    expect(res.codigo).toBe(0);
    expect(res.cambioDiff).toContain("b/oculto.txt");
    expect(res.cambioDiff).toContain("+secreto");
    expect(res.cambioDiff).toContain("b/.gitignore");
    expect(res.integridadLocal.intacta).toBe(true);
    expect(res.copiaRemotaLimpiada).toBe(true);

    // baseRemota como enlace simbólico se rechaza en el nodo remoto
    const destinoBase = path.join(RAIZ_TMP, "base-real-symlink");
    const baseSymlink = path.join(RAIZ_TMP, "base-es-symlink");
    await mkdir(destinoBase, { recursive: true, mode: 0o700 });
    await symlink(destinoBase, baseSymlink);
    const ejecutorSymlink = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: baseSymlink,
    });
    const resSymlink = await ejecutorSymlink.ejecutar("echo hola", "escritura-en-copia", { carpeta: proyecto });
    expect(resSymlink.noEjecutada).toContain("enlace simbólico");
    expect(await readdir(destinoBase)).toEqual([]);
  });

  it("limpia la copia efímera remota incluso cuando la orden remota vence por timeout o falla", async () => {
    const proyecto = path.join(RAIZ_TMP, "proyecto-timeout");
    await mkdir(proyecto, { recursive: true });
    await writeFile(path.join(proyecto, "a.txt"), "hola\n");

    const ejecutor = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
    });

    const res = await ejecutor.ejecutar("sleep 10", "escritura-en-copia", {
      carpeta: proyecto,
      plazoMs: 300,
    });

    expect(res.vencio).toBe(true);
    expect(res.copiaRemotaLimpiada).toBe(true);
    expect(res.integridadLocal.intacta).toBe(true);
    expect(await readdir(BASE_REMOTA).catch(() => [])).toEqual([]);
  });

  it("construye órdenes rootless de podman con --rm --network=none --read-only y sin privilegios", () => {
    const cmdRw = construirOrdenPodmanRemoto({
      raizRemota: "/tmp/esme-remoto-u/esme-abc123",
      imagen: "docker.io/library/node:22-alpine",
      orden: "npm test",
      perfil: "escritura-en-copia",
      red: false,
      entorno: { LC_MESSAGES: "C", TERM: "xterm" },
    });
    expect(cmdRw).toContain("'podman' 'run' '--rm' '--network=none' '--read-only'");
    expect(cmdRw).toContain("'--cap-drop=ALL'");
    expect(cmdRw).toContain("'--security-opt=no-new-privileges'");
    expect(cmdRw).toContain("'/tmp/esme-remoto-u/esme-abc123/trabajo:/trabajo:rw'");
    expect(cmdRw).toContain("'docker.io/library/node:22-alpine'");

    const cmdRo = construirOrdenPodmanRemoto({
      raizRemota: "/tmp/esme-remoto-u/esme-abc123",
      imagen: "docker.io/library/node:22-alpine",
      orden: "ls",
      perfil: "solo-lectura",
      red: false,
      entorno: {},
    });
    expect(cmdRo).toContain("'/tmp/esme-remoto-u/esme-abc123/trabajo:/trabajo:ro'");
  });

  it("crearLanzadorRemoto implementa Lanzador interactivo sobre SSH + bwrap, recupera diff y mantiene carpeta local intacta", async () => {
    const proyecto = path.join(RAIZ_TMP, "proyecto-lanzador");
    await mkdir(proyecto, { recursive: true });
    await writeFile(path.join(proyecto, "nota.txt"), "antes\n");

    const ejecutor = new EjecutorRemoto({
      transporte: crearTransportePrueba(),
      motor: "bwrap",
      baseRemota: BASE_REMOTA,
    });
    const lanzador = crearLanzadorRemoto(ejecutor);
    const comoLanzador: Lanzador = lanzador;
    expect(comoLanzador.aislado).toBe(true);

    const proc = await lanzador.lanzar({
      argv: ["/bin/sh", "-c", "read LINEA; echo \"$LINEA\" >> nota.txt; echo \"ECO:$LINEA\""],
      copia: proyecto,
      entorno: { LANG: "C" },
    });

    const salidaPromesa = new Promise<string>((resolve) => {
      let acc = "";
      proc.stdout.on("data", (b: Buffer) => {
        acc += b.toString("utf8");
      });
      proc.stdout.on("end", () => resolve(acc));
    });

    proc.stdin.write("hola-por-stdio\n");
    proc.stdin.end();

    const [fin, salida] = await Promise.all([proc.fin, salidaPromesa]);
    expect(fin.codigo).toBe(0);
    expect(salida.trim()).toBe("ECO:hola-por-stdio");

    const diff = await proc.recuperarDiff();
    expect(diff).toContain("+hola-por-stdio");

    await proc.terminar();
    const integridad = await proc.verificarIntegridadLocal();
    expect(integridad.intacta).toBe(true);
    expect(await readFile(path.join(proyecto, "nota.txt"), "utf8")).toBe("antes\n");
    expect(await readdir(BASE_REMOTA).catch(() => [])).toEqual([]);
  });
});

describe("3. Doctor y auditor de nodo remoto en un solo viaje (doctor-nodo.ts)", () => {
  it("audita en UN SOLO viaje SSH con sshd_config seguro: detecta bwrap funcional, node, git, tar, disco y RAM", async () => {
    await limpiarLogSsh();
    const sshdSeguro = path.join(RAIZ_TMP, "sshd_config_seguro");
    await writeFile(
      sshdSeguro,
      [
        "# Configuración endurecida",
        "PubkeyAuthentication yes",
        "PasswordAuthentication no",
        "KbdInteractiveAuthentication no",
        "PermitRootLogin no",
      ].join("\n"),
    );

    const transporte = crearTransportePrueba();
    const diag = await diagnosticarNodo(transporte, {
      baseRemota: BASE_REMOTA,
      rutaSshdConfig: sshdSeguro,
      usarSshdT: false,
    });

    // Garantía de UN SOLO viaje SSH real
    const invocaciones = await leerLogSsh();
    expect(invocaciones).toHaveLength(1);
    expect(diag.viajesSsh).toBe(1);

    expect(diag.autenticacionLlave.ok).toBe(true);
    expect(diag.sshd.fuente).toBe("sshd_config");
    expect(diag.sshd.passwordAuthentication).toBe("no");
    expect(diag.sshd.kbdInteractiveAuthentication).toBe("no");
    expect(diag.sshd.permitRootLogin).toBe("no");
    expect(diag.hallazgos.some((h) => h.codigo === "SSHD_PASSWORD_AUTH_ACTIVO")).toBe(false);

    // Herramientas reales presentes en este host
    expect(diag.herramientas.bwrap.presente).toBe(true);
    expect(diag.herramientas.bwrap.funcional).toBe(true);
    expect(diag.herramientas.git.presente).toBe(true);
    expect(diag.herramientas.tar.presente).toBe(true);
    expect(diag.aislamientoUsuario.bwrapFuncional).toBe(true);
    expect(diag.aislamientoUsuario.esRoot).toBe(false);

    // Recursos reales positivos
    expect(diag.recursos.discoLibreMb).toBeGreaterThan(0);
    expect(diag.recursos.ramTotalMb).toBeGreaterThan(0);
    expect(diag.recursos.ramDisponibleMb).toBeGreaterThan(0);
  });

  it("emite alerta CRÍTICA cuando PasswordAuthentication sigue activo o implícito en sshd_config", async () => {
    await limpiarLogSsh();
    const sshdInseguro = path.join(RAIZ_TMP, "sshd_config_inseguro");
    await writeFile(
      sshdInseguro,
      [
        "PubkeyAuthentication yes",
        "PasswordAuthentication yes",
        "PermitRootLogin yes",
      ].join("\n"),
    );

    const transporte = crearTransportePrueba();
    const diag = await diagnosticarNodo(transporte, {
      baseRemota: BASE_REMOTA,
      rutaSshdConfig: sshdInseguro,
      usarSshdT: false,
    });

    expect(await leerLogSsh()).toHaveLength(1);
    expect(diag.ok).toBe(false);
    expect(diag.estado).toBe("critico");
    expect(diag.sshd.passwordAuthentication).toBe("yes");
    const criticaPwd = diag.hallazgos.find((h) => h.codigo === "SSHD_PASSWORD_AUTH_ACTIVO");
    expect(criticaPwd?.severidad).toBe("critica");
    expect(diag.hallazgos.some((h) => h.codigo === "SSHD_ROOT_LOGIN_ACTIVO")).toBe(true);

    // También cuando PasswordAuthentication se omite (por defecto OpenSSH lo activa)
    const sshdImplicito = parsearConfigSshd("PubkeyAuthentication yes\n", "sshd_config");
    expect(sshdImplicito.passwordAuthentication).toBe("yes");

    // Primera coincidencia gana (semántica real de OpenSSH): drop-in fija `no` antes del `yes` posterior
    const sshdDropIn = parsearConfigSshd("PasswordAuthentication no\nPasswordAuthentication yes\n", "sshd_config");
    expect(sshdDropIn.passwordAuthentication).toBe("no");

    // Un bloque Match en sshd_config.d/*.conf NO debe cortar el parseo del sshd_config principal posterior
    const dirDropInCfg = path.join(RAIZ_TMP, "sshd_con_match");
    await mkdir(`${dirDropInCfg}.d`, { recursive: true });
    await writeFile(
      path.join(`${dirDropInCfg}.d`, "10-match.conf"),
      ["Match User operador", "  AllowTcpForwarding no"].join("\n"),
    );
    await writeFile(
      dirDropInCfg,
      ["PubkeyAuthentication yes", "PasswordAuthentication no", "KbdInteractiveAuthentication no"].join("\n"),
    );
    const diagMatch = await diagnosticarNodo(transporte, {
      baseRemota: BASE_REMOTA,
      rutaSshdConfig: dirDropInCfg,
      usarSshdT: false,
    });
    expect(diagMatch.sshd.passwordAuthentication).toBe("no");
    expect(diagMatch.hallazgos.some((h) => h.codigo === "SSHD_PASSWORD_AUTH_ACTIVO")).toBe(false);
  });

  it("marca el nodo como inalcanzable cuando la sonda del doctor llega truncada sin marca de fin", async () => {
    const binTruncado = path.join(DIR_BIN, "ssh-truncado");
    await writeFile(
      binTruncado,
      "#!/bin/sh\nprintf '__ESME_DOCTOR_INICIO__\\nUID=1000\\nUSER=esme\\n'\nexit 0\n",
      { mode: 0o700 },
    );
    await chmod(binTruncado, 0o700);
    const diag = await diagnosticarNodo(crearTransportePrueba({ binarioSsh: binTruncado }));
    expect(diag.ok).toBe(false);
    expect(diag.estado).toBe("inalcanzable");
    expect(diag.autenticacionLlave.detalle).toContain("truncada o incompleta");
  });

  it("reporta estado inalcanzable y hallazgo crítico cuando falla la autenticación por llave", async () => {
    const transporteFallido = crearTransportePrueba({ binarioSsh: BIN_SSH_RECHAZA });
    const diag = await diagnosticarNodo(transporteFallido);

    expect(diag.ok).toBe(false);
    expect(diag.estado).toBe("inalcanzable");
    expect(diag.autenticacionLlave.ok).toBe(false);
    expect(diag.autenticacionLlave.detalle).toContain("Permission denied (publickey)");
    expect(diag.hallazgos.some((h) => h.codigo === "AUTH_LLAVE_FALLO" && h.severidad === "critica")).toBe(true);
  });

  it("detecta violaciones de aislamiento entre usuarios (root, grupo docker/sudo, homes legibles, sin bwrap/podman, disco/RAM bajos)", () => {
    const salidaHostil = [
      "__ESME_DOCTOR_INICIO__",
      "UID=0",
      "USER=root",
      "GROUPS=root docker sudo",
      "HOME=/root",
      "UMASK=0022",
      "HOME_MODE=755",
      "OTROS_HOMES_LEGIBLES=3",
      "HIDEPID=",
      "DISCO_LIBRE_KB=102400",
      "RAM_TOTAL_KB=524288",
      "RAM_DISP_KB=65536",
      "BWRAP_RUTA=",
      "BWRAP_VER=",
      "BWRAP_OK=0",
      "PODMAN_RUTA=",
      "PODMAN_VER=",
      "PODMAN_ROOTLESS=0",
      "NODE_RUTA=",
      "NODE_VER=",
      "GIT_RUTA=",
      "GIT_VER=",
      "TAR_RUTA=",
      "TAR_VER=",
      "SSHD_FUENTE=sshd-T",
      "__ESME_DOCTOR_SSHD_INICIO__",
      "passwordauthentication yes",
      "kbdinteractiveauthentication yes",
      "pubkeyauthentication yes",
      "permitrootlogin yes",
      "__ESME_DOCTOR_SSHD_FIN__",
      "__ESME_DOCTOR_FIN__",
    ].join("\n");

    const diag = parsearSondaDoctor(salidaHostil, { destino: "root@nodo-roto", latenciaMs: 42 });
    const codigosCriticos = diag.hallazgos.filter((h) => h.severidad === "critica").map((h) => h.codigo);

    expect(diag.ok).toBe(false);
    expect(diag.estado).toBe("critico");
    expect(codigosCriticos).toContain("USUARIO_REMOTO_ROOT");
    expect(codigosCriticos).toContain("GRUPOS_PRIVILEGIADOS");
    expect(codigosCriticos).toContain("SSHD_PASSWORD_AUTH_ACTIVO");
    expect(codigosCriticos).toContain("SSHD_KBD_INTERACTIVE_ACTIVO");
    expect(codigosCriticos).toContain("SIN_AISLAMIENTO_REMOTO");
    expect(codigosCriticos).toContain("FALTA_TAR");
    expect(codigosCriticos).toContain("DISCO_INSUFICIENTE");
    expect(codigosCriticos).toContain("RAM_INSUFICIENTE");
    expect(diag.aislamientoUsuario.otrosHomesLegibles).toBe(3);
    expect(diag.aislamientoUsuario.homeRestringido).toBe(false);
    expect(diag.hallazgos.some((h) => h.codigo === "OTROS_HOMES_LEGIBLES")).toBe(true);
    expect(diag.hallazgos.some((h) => h.codigo === "HOME_PERMISOS_ABIERTOS")).toBe(true);
  });

  it("califica como 'sano' (ok=true, sin hallazgos críticos ni avisos) a un nodo correctamente endurecido", () => {
    const salidaSana = [
      "__ESME_DOCTOR_INICIO__",
      "UID=1042",
      "USER=esme_u1",
      "GROUPS=esme_u1",
      "HOME=/home/esme_u1",
      "UMASK=0077",
      "HOME_MODE=700",
      "OTROS_HOMES_LEGIBLES=0",
      "HIDEPID=hidepid=2",
      "DISCO_LIBRE_KB=20971520",
      "RAM_TOTAL_KB=16777216",
      "RAM_DISP_KB=8388608",
      "BWRAP_RUTA=/usr/bin/bwrap",
      "BWRAP_VER=bubblewrap 0.11.1",
      "BWRAP_OK=1",
      "PODMAN_RUTA=/usr/bin/podman",
      "PODMAN_VER=podman version 5.0.0",
      "PODMAN_ROOTLESS=1",
      "NODE_RUTA=/usr/bin/node",
      "NODE_VER=v22.12.0",
      "GIT_RUTA=/usr/bin/git",
      "GIT_VER=git version 2.47.0",
      "TAR_RUTA=/usr/bin/tar",
      "TAR_VER=tar (GNU tar) 1.35",
      "SSHD_FUENTE=sshd-T",
      "__ESME_DOCTOR_SSHD_INICIO__",
      "passwordauthentication no",
      "kbdinteractiveauthentication no",
      "pubkeyauthentication yes",
      "permitrootlogin no",
      "__ESME_DOCTOR_SSHD_FIN__",
      "__ESME_DOCTOR_FIN__",
    ].join("\n");

    const diag = parsearSondaDoctor(salidaSana, { destino: "esme_u1@nodo-133", latenciaMs: 18 });
    expect(diag.ok).toBe(true);
    expect(diag.estado).toBe("sano");
    expect(diag.hallazgos).toEqual([]);
    expect(diag.aislamientoUsuario.esRoot).toBe(false);
    expect(diag.aislamientoUsuario.homeRestringido).toBe(true);
    expect(diag.aislamientoUsuario.otrosHomesLegibles).toBe(0);
    expect(diag.aislamientoUsuario.bwrapFuncional).toBe(true);
    expect(diag.aislamientoUsuario.podmanRootless).toBe(true);
    expect(diag.aislamientoUsuario.hidepid).toBe("hidepid=2");
  });
});

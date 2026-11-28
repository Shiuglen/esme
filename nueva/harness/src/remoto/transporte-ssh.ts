// Transporte SSH endurecido solo por llave para nodos remotos dedicados/VPS.
// Garantiza:
//  - Jamás usa contraseñas, sshpass, ni autenticación interactiva (BatchMode=yes, PasswordAuthentication=no,
//    KbdInteractiveAuthentication=no, PreferredAuthentications=publickey).
//  - StrictHostKeyChecking=yes por defecto; `accept-new` solo si la política del nodo lo declara explícitamente.
//  - ControlMaster=auto con socket en carpeta privada verificada con permisos 0700 (sin enlaces simbólicos).
//  - Lista blanca estricta de variables de entorno: jamás reenvía ANTHROPIC_*, OPENROUTER_*, SSH_AUTH_SOCK ni credenciales.
//  - Validación estática de configuración y argumentos contra inyección de opciones SSH o contraseñas.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PLAZO_MAXIMO_MS, PLAZO_POR_DEFECTO_MS, TOPE_SALIDA_POR_DEFECTO } from "../aislamiento/index.js";

export type PoliticaHostKey = "yes" | "accept-new";

export type ConfigNodoSsh = {
  readonly host: string;
  readonly usuario: string;
  readonly puerto?: number;
  readonly llavePrivada?: string;
  readonly knownHosts?: string;
  /** Por defecto `"yes"`. `"accept-new"` solo si el usuario lo declara explícitamente. Jamás `"no"`. */
  readonly politicaHostKey?: PoliticaHostKey;
  /** Carpeta local privada (0700) para sockets ControlMaster. */
  readonly directorioControl?: string;
  /** Segundos de persistencia de ControlMaster (`0` para no persistir). Por defecto `60`. */
  readonly persistenciaControlSeg?: number;
  /** Tiempo máximo de conexión TCP/SSH en segundos. Por defecto `15`. */
  readonly timeoutConexionSeg?: number;
  /** Binario ssh (por defecto `"ssh"`). Rechaza `sshpass`, `expect`, etc. */
  readonly binarioSsh?: string;
  /** Entorno base local a filtrar por lista blanca (por defecto `process.env`). */
  readonly entornoLocal?: NodeJS.ProcessEnv;
  /** Variables adicionales explícitas (deben pasar la lista blanca estricta; jamás secretos). */
  readonly entornoExtra?: Readonly<Record<string, string>>;
};

export type ConfigNodoSshNormalizada = {
  readonly host: string;
  readonly usuario: string;
  readonly puerto: number;
  readonly llavePrivada?: string;
  readonly knownHosts?: string;
  readonly politicaHostKey: PoliticaHostKey;
  readonly directorioControl: string;
  readonly persistenciaControlSeg: number;
  readonly timeoutConexionSeg: number;
  readonly binarioSsh: string;
  readonly entornoLocal?: NodeJS.ProcessEnv;
  readonly entornoExtra: Readonly<Record<string, string>>;
};

export type OpcionesEjecucionSsh = {
  readonly entrada?: string | Buffer;
  readonly plazoMs?: number;
  readonly topeSalida?: number;
  readonly senal?: AbortSignal;
  readonly alDato?: (trozo: Buffer) => void;
};

export type ResultadoSsh = {
  readonly codigo: number | null;
  readonly senal: string | null;
  readonly salida: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly vencio: boolean;
  readonly abortado: boolean;
  readonly truncada: boolean;
  readonly ms: number;
  readonly errorAlLanzar?: string;
};

export type CanalSsh = {
  readonly hijo: ChildProcess;
  cerrar(): Promise<void>;
};

export class ErrorSeguridadSsh extends Error {
  constructor(readonly codigo: string, mensaje: string) {
    super(mensaje);
    this.name = "ErrorSeguridadSsh";
  }
}

const VARIABLES_PERMITIDAS = new Set([
  "PATH",
  "HOME",
  "LANG",
  "LANGUAGE",
  "LOGNAME",
  "SHELL",
  "TERM",
  "TZ",
  "USER",
  "TMPDIR",
]);

const PATH_POR_DEFECTO = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

/** Variables prohibidas de forma absoluta: jamás salen hacia SSH ni hacia el nodo remoto. */
const PATRONES_ENTORNO_PROHIBIDOS: readonly RegExp[] = [
  /^ANTHROPIC_/i,
  /^OPENROUTER_/i,
  /^OPENAI_/i,
  /^GEMINI_/i,
  /^GOOGLE_/i,
  /^DEEPSEEK_/i,
  /^MISTRAL_/i,
  /^XAI_/i,
  /^AWS_/i,
  /^AZURE_/i,
  /^GCP_/i,
  /^GITHUB_/i,
  /^GH_/i,
  /^GITLAB_/i,
  /^NPM_/i,
  /^SSH_AUTH_SOCK$/i,
  /^SSH_AGENT_PID$/i,
  /^SSH_ASKPASS/i,
  /^SSHPASS$/i,
  /^DISPLAY$/i,
  /^XAUTHORITY$/i,
  /^GPG_AGENT_INFO$/i,
  /^DBUS_SESSION_BUS_ADDRESS$/i,
  /(^|_)(PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|API_KEY|APIKEY|PRIVATE_KEY|CREDENTIAL|AUTH_SOCK|AUTH)($|_)/i,
];

const CLAVES_CONFIG_PROHIBIDAS = new Set([
  "password",
  "passwd",
  "passphrase",
  "contrasena",
  "contraseña",
  "clave",
  "sshpass",
  "secret",
  "secreto",
  "token",
]);

const BINARIOS_PROHIBIDOS = /(^|[\\/])(sshpass|expect|plink|askpass|ssh-askpass)$/i;
const USUARIO_VALIDO = /^[A-Za-z_][A-Za-z0-9._-]{0,63}$/;
const HOSTNAME_VALIDO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const IPV6_VALIDA = /^[0-9a-fA-F:]{2,45}$/;
const CARACTERES_CONTROL = /[\x00-\x1f\x7f]/;
const METACARACTERES_SHELL = /[;&|`$<>()'"\\*?[\]{}\s]/;

export function esVariableEntornoSegura(nombre: string): boolean {
  if (!nombre || CARACTERES_CONTROL.test(nombre)) return false;
  if (PATRONES_ENTORNO_PROHIBIDOS.some((re) => re.test(nombre))) return false;
  return VARIABLES_PERMITIDAS.has(nombre) || /^LC_[A-Z0-9_]+$/.test(nombre);
}

/** Valida explícitamente variables adicionales: cualquier variable fuera de lista blanca o secreta lanza ErrorSeguridadSsh. */
export function validarVariablesEntornoPermitidas(extra: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const resultado: Record<string, string> = {};
  if (!extra) return resultado;
  for (const [k, v] of Object.entries(extra)) {
    if (PATRONES_ENTORNO_PROHIBIDOS.some((re) => re.test(k))) {
      throw new ErrorSeguridadSsh("ENTORNO_SECRETO_PROHIBIDO", `variable de entorno secreta prohibida en transporte SSH: ${k}`);
    }
    if (!esVariableEntornoSegura(k)) {
      throw new ErrorSeguridadSsh("ENTORNO_NO_PERMITIDO", `variable de entorno fuera de la lista blanca SSH: ${k}`);
    }
    if (typeof v !== "string" || v.includes("\0")) {
      throw new ErrorSeguridadSsh("ENTORNO_VALOR_INVALIDO", `valor de entorno no válido para ${k}`);
    }
    resultado[k] = v;
  }
  return resultado;
}

/** Filtra un entorno de proceso (como `process.env`) dejando únicamente la lista blanca estricta. */
export function construirEntornoSsh(
  origen: NodeJS.ProcessEnv = process.env,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  const validado = validarVariablesEntornoPermitidas(extra);
  const salida: Record<string, string> = {};
  for (const [k, v] of Object.entries(origen)) {
    if (v !== undefined && !v.includes("\0") && esVariableEntornoSegura(k)) {
      salida[k] = v;
    }
  }
  if (!salida.PATH) salida.PATH = PATH_POR_DEFECTO;
  return { ...salida, ...validado };
}

const VARIABLES_SISTEMA_REMOTO_RESERVADAS = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
]);

/** Filtra variables de entorno que viajarán al comando dentro del aislamiento remoto (sin secretos ni locales de agente). */
export function filtrarEntornoRemoto(
  origen: NodeJS.ProcessEnv | undefined,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  if (extra) {
    for (const k of Object.keys(extra)) {
      if (VARIABLES_SISTEMA_REMOTO_RESERVADAS.has(k)) {
        throw new ErrorSeguridadSsh(
          "ENTORNO_REMOTO_RESERVADO",
          `variable de sistema reservada no sobrescribible en entorno remoto: ${k}`,
        );
      }
    }
  }
  const validado = validarVariablesEntornoPermitidas(extra);
  const salida: Record<string, string> = {};
  for (const [k, v] of Object.entries(origen ?? {})) {
    // PATH y HOME locales no se reenvían tal cual al nodo remoto (el nodo remoto usa los suyos propios)
    if (VARIABLES_SISTEMA_REMOTO_RESERVADAS.has(k)) continue;
    if (v !== undefined && !v.includes("\0") && esVariableEntornoSegura(k)) {
      salida[k] = v;
    }
  }
  delete salida.LC_ALL;
  salida.LC_MESSAGES = "C";
  return { ...salida, ...validado };
}

/** Comilla segura POSIX para pasar un argumento arbitrario a `/bin/sh -c`. Rechaza bytes NUL. */
export function citarShellPosix(valor: string): string {
  if (valor.includes("\0")) {
    throw new ErrorSeguridadSsh("NUL_EN_ORDEN", "no se permiten bytes NUL en argumentos de shell remoto");
  }
  return `'${valor.replace(/'/g, `'\\''`)}'`;
}

function esRutaNulaSsh(valor: string): boolean {
  const lower = valor.trim().toLowerCase();
  if (lower === "none") return true;
  return path.posix.normalize(valor.trim()) === "/dev/null";
}

function validarRutaSimple(valor: string, nombreCampo: string): string {
  if (
    !valor ||
    valor.trim() === "" ||
    CARACTERES_CONTROL.test(valor) ||
    /\s/.test(valor) ||
    valor.startsWith("-") ||
    (nombreCampo === "directorioControl" && valor.includes("%"))
  ) {
    throw new ErrorSeguridadSsh("RUTA_INVALIDA", `${nombreCampo} no es una ruta válida (sin espacios, guion inicial ni control): ${valor}`);
  }
  return valor;
}

/** Valida estáticamente la configuración del nodo SSH antes de construir argumentos o abrir conexión. */
export function validarConfigNodoSsh(config: ConfigNodoSsh): ConfigNodoSshNormalizada {
  if (!config || typeof config !== "object") {
    throw new ErrorSeguridadSsh("CONFIG_INVALIDA", "la configuración SSH es obligatoria");
  }
  for (const clave of Object.keys(config as Record<string, unknown>)) {
    const lower = clave.toLowerCase();
    if (CLAVES_CONFIG_PROHIBIDAS.has(lower) || /password|passwd|sshpass|contrasena|contraseña/i.test(lower)) {
      throw new ErrorSeguridadSsh("CONTRASENA_PROHIBIDA", `autenticación por contraseña prohibida (campo «${clave}»)`);
    }
  }

  const binarioSsh = config.binarioSsh ?? "ssh";
  if (
    !binarioSsh ||
    CARACTERES_CONTROL.test(binarioSsh) ||
    METACARACTERES_SHELL.test(binarioSsh) ||
    binarioSsh.startsWith("-") ||
    BINARIOS_PROHIBIDOS.test(binarioSsh) ||
    /sshpass/i.test(binarioSsh)
  ) {
    throw new ErrorSeguridadSsh("BINARIO_SSH_PROHIBIDO", `binario SSH no permitido: ${binarioSsh}`);
  }

  if (!config.usuario || !USUARIO_VALIDO.test(config.usuario)) {
    throw new ErrorSeguridadSsh("USUARIO_INVALIDO", `usuario SSH no válido (posible inyección): ${String(config.usuario)}`);
  }

  const host = config.host?.trim() ?? "";
  const esIpv6 = host.includes(":") && IPV6_VALIDA.test(host);
  if (!host || host.startsWith("-") || CARACTERES_CONTROL.test(host) || (!esIpv6 && !HOSTNAME_VALIDO.test(host))) {
    throw new ErrorSeguridadSsh("HOST_INVALIDO", `host SSH no válido (posible inyección): ${String(config.host)}`);
  }

  const puerto = config.puerto ?? 22;
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new ErrorSeguridadSsh("PUERTO_INVALIDO", `puerto SSH fuera de rango (1-65535): ${String(config.puerto)}`);
  }

  const politicaHostKey = config.politicaHostKey ?? "yes";
  if (politicaHostKey !== "yes" && politicaHostKey !== "accept-new") {
    throw new ErrorSeguridadSsh(
      "HOST_KEY_INSEGURO",
      `politicaHostKey inválida («${String(politicaHostKey)}»): solo se permite "yes" o "accept-new" explícito`,
    );
  }

  const llavePrivada = config.llavePrivada !== undefined ? validarRutaSimple(config.llavePrivada, "llavePrivada") : undefined;
  const knownHosts = config.knownHosts !== undefined ? validarRutaSimple(config.knownHosts, "knownHosts") : undefined;
  if (knownHosts && esRutaNulaSsh(knownHosts)) {
    throw new ErrorSeguridadSsh("KNOWN_HOSTS_INSEGURO", "UserKnownHostsFile no puede apuntar a /dev/null ni none");
  }

  const persistenciaControlSeg = config.persistenciaControlSeg ?? 60;
  if (!Number.isInteger(persistenciaControlSeg) || persistenciaControlSeg < 0 || persistenciaControlSeg > 3600) {
    throw new ErrorSeguridadSsh("PERSISTENCIA_INVALIDA", `persistenciaControlSeg inválida: ${String(config.persistenciaControlSeg)}`);
  }

  const timeoutConexionSeg = config.timeoutConexionSeg ?? 15;
  if (!Number.isInteger(timeoutConexionSeg) || timeoutConexionSeg < 1 || timeoutConexionSeg > 120) {
    throw new ErrorSeguridadSsh("TIMEOUT_INVALIDO", `timeoutConexionSeg inválido: ${String(config.timeoutConexionSeg)}`);
  }

  const uid = process.getuid?.() ?? 0;
  const directorioControl = validarRutaSimple(
    config.directorioControl ?? path.join(tmpdir(), `esme-ssh-control-${uid}`),
    "directorioControl",
  );

  const entornoExtra = validarVariablesEntornoPermitidas(config.entornoExtra);

  return {
    host,
    usuario: config.usuario,
    puerto,
    ...(llavePrivada ? { llavePrivada } : {}),
    ...(knownHosts ? { knownHosts } : {}),
    politicaHostKey,
    directorioControl,
    persistenciaControlSeg,
    timeoutConexionSeg,
    binarioSsh,
    ...(config.entornoLocal ? { entornoLocal: config.entornoLocal } : {}),
    entornoExtra,
  };
}

const OPCIONES_SSH_SIEMPRE_PROHIBIDAS = new Set([
  "localcommand",
  "localforward",
  "remoteforward",
  "dynamicforward",
  "permitopen",
  "knownhostscommand",
  "pkcs11provider",
  "securitykeyprovider",
  "remotecommand",
  "include",
  "globalknownhostsfile",
]);

const MAX_BYTES_CONTROL_PATH = 104;

/** Validación estática sobre cualquier vector de argumentos SSH antes de lanzar el proceso. */
export function validarArgumentosSsh(binario: string, args: readonly string[]): void {
  if (BINARIOS_PROHIBIDOS.test(binario) || /sshpass/i.test(binario)) {
    throw new ErrorSeguridadSsh("BINARIO_SSH_PROHIBIDO", `no se permite usar ${binario} para conexiones SSH`);
  }

  const opciones = new Map<string, string>();
  let despuesDobleGuion = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.includes("\0")) {
      throw new ErrorSeguridadSsh("NUL_EN_ARGUMENTO", "byte NUL prohibido en argumentos SSH");
    }
    if (!despuesDobleGuion && arg === "--") {
      despuesDobleGuion = true;
      continue;
    }
    if (despuesDobleGuion) continue;

    if (/sshpass/i.test(arg)) {
      throw new ErrorSeguridadSsh("SSHPASS_PROHIBIDO", `sshpass está prohibido en argumentos SSH: ${arg}`);
    }

    let optTexto: string | undefined;
    if (arg === "-T") {
      continue;
    } else if (arg === "-p" || arg === "-i") {
      const val = args[i + 1];
      if (!val || val.includes("\0") || val.startsWith("-")) {
        throw new ErrorSeguridadSsh("BANDERA_SSH_INVALIDA", `valor inválido para ${arg}: ${String(val)}`);
      }
      i++;
      continue;
    } else if (arg === "-F") {
      const val = args[i + 1];
      if (!val || path.posix.normalize(val) !== "/dev/null") {
        throw new ErrorSeguridadSsh("CONFIG_SSH_PROHIBIDA", `solo se permite -F /dev/null (recibido: -F ${String(val)})`);
      }
      i++;
      continue;
    } else if (arg === "-O") {
      const val = args[i + 1];
      if (val !== "exit") {
        throw new ErrorSeguridadSsh("BANDERA_SSH_PROHIBIDA", `solo se permite -O exit (recibido: -O ${String(val)})`);
      }
      i++;
      continue;
    } else if (arg === "-o") {
      optTexto = args[i + 1];
      i++;
    } else if (arg.startsWith("-o") && arg.length > 2) {
      optTexto = arg.slice(2);
    } else if (arg.startsWith("-")) {
      throw new ErrorSeguridadSsh("BANDERA_SSH_PROHIBIDA", `bandera SSH no permitida (posible agrupamiento o reenvío inseguro): ${arg}`);
    }

    if (optTexto !== undefined) {
      const m = /^([A-Za-z0-9]+)\s*[=\s]\s*(.+)$/.exec(optTexto.trim());
      if (!m) {
        throw new ErrorSeguridadSsh("OPCION_SSH_INVALIDA", `opción -o mal formada: ${optTexto}`);
      }
      const clave = m[1]!.toLowerCase();
      const valor = m[2]!.trim();

      if (/sshpass/i.test(valor)) {
        throw new ErrorSeguridadSsh("SSHPASS_PROHIBIDO", `sshpass prohibido en opción SSH: ${optTexto}`);
      }
      if (OPCIONES_SSH_SIEMPRE_PROHIBIDAS.has(clave)) {
        throw new ErrorSeguridadSsh("OPCION_SSH_PROHIBIDA", `opción SSH prohibida por política endurecida: ${optTexto}`);
      }
      if ((clave === "proxycommand" || clave === "proxyjump") && valor.toLowerCase() !== "none") {
        throw new ErrorSeguridadSsh("OPCION_SSH_PROHIBIDA", `${clave} debe ser none (recibido: ${optTexto})`);
      }
      if (clave === "permitlocalcommand" && valor.toLowerCase() !== "no") {
        throw new ErrorSeguridadSsh("LOCAL_COMMAND_PROHIBIDO", `PermitLocalCommand debe ser no: ${optTexto}`);
      }
      if (clave === "sendenv" || clave === "setenv") {
        const nombres = valor.split(/[\s,=]+/).filter(Boolean);
        for (const n of nombres) {
          if (PATRONES_ENTORNO_PROHIBIDOS.some((re) => re.test(n)) || !esVariableEntornoSegura(n)) {
            throw new ErrorSeguridadSsh("ENV_REENVIADO_PROHIBIDO", `no se permite reenviar variable por SSH: ${n}`);
          }
        }
      }
      if (clave === "userknownhostsfile" && esRutaNulaSsh(valor)) {
        throw new ErrorSeguridadSsh("KNOWN_HOSTS_INSEGURO", "UserKnownHostsFile=/dev/null o none está prohibido");
      }
      if (clave === "forwardagent" && valor.toLowerCase() !== "no") {
        throw new ErrorSeguridadSsh("FORWARD_AGENT_PROHIBIDO", "ForwardAgent debe ser no");
      }
      if (clave === "forwardx11" && valor.toLowerCase() !== "no") {
        throw new ErrorSeguridadSsh("FORWARD_X11_PROHIBIDO", "ForwardX11 debe ser no");
      }
      if (clave === "passwordauthentication" && valor.toLowerCase() !== "no") {
        throw new ErrorSeguridadSsh("PASSWORD_AUTH_NO_DESACTIVADO", `PasswordAuthentication debe ser no (recibido: ${optTexto})`);
      }
      if ((clave === "kbdinteractiveauthentication" || clave === "challengeresponseauthentication") && valor.toLowerCase() !== "no") {
        throw new ErrorSeguridadSsh("KBD_INTERACTIVE_NO_DESACTIVADO", `${clave} debe ser no (recibido: ${optTexto})`);
      }
      if (clave === "batchmode" && valor.toLowerCase() !== "yes") {
        throw new ErrorSeguridadSsh("FALTA_BATCHMODE", `BatchMode debe ser yes (recibido: ${optTexto})`);
      }
      if (clave === "stricthostkeychecking" && valor.toLowerCase() !== "yes" && valor.toLowerCase() !== "accept-new") {
        throw new ErrorSeguridadSsh("STRICT_HOST_KEY_INVALIDO", `StrictHostKeyChecking inseguro: ${optTexto}`);
      }
      if (!opciones.has(clave)) {
        opciones.set(clave, valor);
      }
    }
  }

  if (opciones.get("batchmode")?.toLowerCase() !== "yes") {
    throw new ErrorSeguridadSsh("FALTA_BATCHMODE", "argumentos SSH deben incluir BatchMode=yes");
  }
  if (opciones.get("passwordauthentication")?.toLowerCase() !== "no") {
    throw new ErrorSeguridadSsh("PASSWORD_AUTH_NO_DESACTIVADO", "argumentos SSH deben incluir PasswordAuthentication=no");
  }
  if (opciones.get("kbdinteractiveauthentication")?.toLowerCase() !== "no") {
    throw new ErrorSeguridadSsh("KBD_INTERACTIVE_NO_DESACTIVADO", "argumentos SSH deben incluir KbdInteractiveAuthentication=no");
  }
  const hostKey = opciones.get("stricthostkeychecking")?.toLowerCase();
  if (hostKey !== "yes" && hostKey !== "accept-new") {
    throw new ErrorSeguridadSsh("STRICT_HOST_KEY_INVALIDO", `StrictHostKeyChecking debe ser yes o accept-new (recibido: ${String(hostKey)})`);
  }
  if (opciones.get("controlmaster")?.toLowerCase() !== "auto") {
    throw new ErrorSeguridadSsh("FALTA_CONTROLMASTER", "argumentos SSH deben incluir ControlMaster=auto");
  }
  const controlPath = opciones.get("controlpath");
  if (!controlPath || controlPath.toLowerCase() === "none") {
    throw new ErrorSeguridadSsh("FALTA_CONTROLPATH", "argumentos SSH deben incluir ControlPath en directorio privado 0700");
  }
  if (Buffer.byteLength(controlPath, "utf8") > MAX_BYTES_CONTROL_PATH) {
    throw new ErrorSeguridadSsh("CONTROL_PATH_MUY_LARGO", `ControlPath supera el límite AF_UNIX (${MAX_BYTES_CONTROL_PATH} bytes): ${controlPath}`);
  }
}

/** Asegura que el directorio de sockets ControlMaster exista, no sea enlace simbólico, sea del usuario actual y tenga modo 0700. */
export async function prepararDirectorioControl(directorio: string): Promise<string> {
  validarRutaSimple(directorio, "directorioControl");
  await mkdir(directorio, { recursive: true, mode: 0o700 });
  const infoEnlace = await lstat(directorio);
  if (infoEnlace.isSymbolicLink() || !infoEnlace.isDirectory()) {
    throw new ErrorSeguridadSsh("CONTROL_DIR_ENLACE", `directorioControl no puede ser enlace simbólico ni fichero: ${directorio}`);
  }
  const uid = process.getuid?.();
  if (uid !== undefined && infoEnlace.uid !== uid) {
    throw new ErrorSeguridadSsh("CONTROL_DIR_DUENO", `directorioControl pertenece a otro usuario (uid ${infoEnlace.uid}): ${directorio}`);
  }
  if ((infoEnlace.mode & 0o777) !== 0o700) {
    await chmod(directorio, 0o700);
    const recheck = await lstat(directorio);
    if ((recheck.mode & 0o777) !== 0o700) {
      throw new ErrorSeguridadSsh(
        "CONTROL_DIR_PERMISOS",
        `no se pudo fijar permiso 0700 en directorioControl (${(recheck.mode & 0o777).toString(8)}): ${directorio}`,
      );
    }
  }
  return realpath(directorio);
}

/** Calcula una ruta corta y determinista para el socket ControlMaster (evita el límite de 104 bytes de AF_UNIX). */
export function rutaSocketControl(directorioControlReal: string, config: Pick<ConfigNodoSshNormalizada, "usuario" | "host" | "puerto">): string {
  const huella = createHash("sha256")
    .update(`${config.usuario}@${config.host}:${config.puerto}`)
    .digest("hex")
    .slice(0, 16);
  const ruta = path.join(directorioControlReal, `cm-${huella}.sock`);
  if (Buffer.byteLength(ruta, "utf8") > MAX_BYTES_CONTROL_PATH) {
    throw new ErrorSeguridadSsh(
      "CONTROL_PATH_MUY_LARGO",
      `ControlPath supera el límite AF_UNIX (${MAX_BYTES_CONTROL_PATH} bytes): ${ruta}`,
    );
  }
  return ruta;
}

/** Construye y valida el vector de argumentos SSH endurecidos para ejecutar `ordenRemota`. */
export function construirArgumentosSsh(
  config: ConfigNodoSshNormalizada,
  ordenRemota: string,
  rutaControl: string,
): string[] {
  if (ordenRemota.includes("\0")) {
    throw new ErrorSeguridadSsh("NUL_EN_ORDEN", "la orden remota no puede contener bytes NUL");
  }
  const args: string[] = [
    "-F", "/dev/null",
    "-T",
    "-o", "BatchMode=yes",
    "-o", "PasswordAuthentication=no",
    "-o", "KbdInteractiveAuthentication=no",
    "-o", "ChallengeResponseAuthentication=no",
    "-o", "PubkeyAuthentication=yes",
    "-o", "PreferredAuthentications=publickey",
    "-o", `StrictHostKeyChecking=${config.politicaHostKey}`,
    "-o", "ForwardAgent=no",
    "-o", "ForwardX11=no",
    "-o", "ClearAllForwardings=yes",
    "-o", "PermitLocalCommand=no",
    "-o", "ProxyCommand=none",
    "-o", "ProxyJump=none",
    "-o", `ConnectTimeout=${config.timeoutConexionSeg}`,
    "-o", "ServerAliveInterval=30",
    "-o", "ServerAliveCountMax=3",
    "-o", "ControlMaster=auto",
    "-o", `ControlPersist=${config.persistenciaControlSeg}`,
    "-o", `ControlPath=${rutaControl}`,
    "-p", String(config.puerto),
  ];

  if (config.llavePrivada) {
    args.push("-o", "IdentitiesOnly=yes", "-i", config.llavePrivada);
  }
  if (config.knownHosts) {
    args.push("-o", `UserKnownHostsFile=${config.knownHosts}`);
  }

  args.push("--", `${config.usuario}@${config.host}`, ordenRemota);
  validarArgumentosSsh(config.binarioSsh, args);
  return args;
}

function matarGrupo(hijo: ChildProcess): void {
  const pid = hijo.pid;
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      hijo.kill("SIGKILL");
    } catch {
      /* ya no existe */
    }
  }
}

export class TransporteSsh {
  readonly config: ConfigNodoSshNormalizada;
  private rutaControlCache: Promise<string> | undefined;

  constructor(config: ConfigNodoSsh) {
    this.config = validarConfigNodoSsh(config);
  }

  get destino(): string {
    return `${this.config.usuario}@${this.config.host}`;
  }

  /** Prepara el directorio de control (0700) y devuelve la ruta del socket ControlPath. */
  async prepararControl(): Promise<string> {
    this.rutaControlCache ??= prepararDirectorioControl(this.config.directorioControl).then((realDir) =>
      rutaSocketControl(realDir, this.config),
    );
    try {
      return await this.rutaControlCache;
    } catch (err) {
      this.rutaControlCache = undefined;
      throw err;
    }
  }

  /** Construye y valida los argumentos SSH para una orden remota concreta. */
  async argumentosPara(ordenRemota: string): Promise<string[]> {
    const rutaControl = await this.prepararControl();
    return construirArgumentosSsh(this.config, ordenRemota, rutaControl);
  }

  /** Entorno local estrictamente filtrado para el subproceso SSH. */
  entornoProceso(): Record<string, string> {
    return construirEntornoSsh(this.config.entornoLocal ?? process.env, this.config.entornoExtra);
  }

  /** Abre un canal SSH interactivo por stdio (útil para streaming tar y Lanzador). */
  async abrirCanal(ordenRemota: string, opciones: { readonly senal?: AbortSignal } = {}): Promise<CanalSsh> {
    if (opciones.senal?.aborted) {
      throw new Error("canal SSH abortado antes de iniciar");
    }
    const args = await this.argumentosPara(ordenRemota);
    const env = this.entornoProceso();
    const hijo = spawn(this.config.binarioSsh, args, {
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    const alAbortar = () => matarGrupo(hijo);
    opciones.senal?.addEventListener("abort", alAbortar, { once: true });
    hijo.once("close", () => opciones.senal?.removeEventListener("abort", alAbortar));

    return {
      hijo,
      cerrar: () =>
        new Promise<void>((resolve) => {
          opciones.senal?.removeEventListener("abort", alAbortar);
          if (hijo.exitCode !== null || hijo.signalCode !== null) {
            matarGrupo(hijo);
            resolve();
            return;
          }
          hijo.once("close", () => resolve());
          matarGrupo(hijo);
        }),
    };
  }

  /** Ejecuta una orden remota de un solo disparo con plazo, tope de salida y limpieza del árbol de procesos. */
  async ejecutar(ordenRemota: string, opciones: OpcionesEjecucionSsh = {}): Promise<ResultadoSsh> {
    const inicio = Date.now();
    const vacio = (extra: Partial<ResultadoSsh>): ResultadoSsh => ({
      codigo: null,
      senal: null,
      salida: "",
      stdout: "",
      stderr: "",
      vencio: false,
      abortado: false,
      truncada: false,
      ms: Date.now() - inicio,
      ...extra,
    });
    if (opciones.senal?.aborted) return vacio({ abortado: true });

    const args = await this.argumentosPara(ordenRemota);
    const env = this.entornoProceso();
    const plazoMs = Math.min(opciones.plazoMs ?? PLAZO_POR_DEFECTO_MS, PLAZO_MAXIMO_MS);
    const topeSalida = opciones.topeSalida ?? TOPE_SALIDA_POR_DEFECTO;

    return new Promise<ResultadoSsh>((resolve) => {
      let hijo: ChildProcess;
      try {
        hijo = spawn(this.config.binarioSsh, args, {
          env,
          stdio: [opciones.entrada !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
          detached: true,
        });
        if (opciones.entrada !== undefined) {
          hijo.stdin?.on("error", () => undefined);
          hijo.stdin?.end(opciones.entrada);
        }
      } catch (e) {
        resolve(vacio({ errorAlLanzar: (e as Error).message }));
        return;
      }

      let motivo: "plazo" | "abortado" | "tope" | null = null;
      const trozosMix: Buffer[] = [];
      const trozosOut: Buffer[] = [];
      const trozosErr: Buffer[] = [];
      let total = 0;
      let terminado = false;
      let errorAlLanzar: string | undefined;

      const recibir = (b: Buffer, destino: Buffer[]) => {
        if (motivo === "tope") return;
        const resto = topeSalida - total;
        if (b.length > resto) {
          if (resto > 0) {
            const recorte = b.subarray(0, resto);
            trozosMix.push(recorte);
            destino.push(recorte);
          }
          total = topeSalida;
          motivo = "tope";
          matarGrupo(hijo);
        } else {
          trozosMix.push(b);
          destino.push(b);
          total += b.length;
        }
        opciones.alDato?.(b);
      };

      hijo.stdout?.on("data", (b: Buffer) => recibir(b, trozosOut));
      hijo.stderr?.on("data", (b: Buffer) => recibir(b, trozosErr));

      const timer = setTimeout(() => {
        if (!motivo) {
          motivo = "plazo";
          matarGrupo(hijo);
        }
      }, plazoMs);

      const alAbortar = () => {
        if (!motivo) {
          motivo = "abortado";
          matarGrupo(hijo);
        }
      };
      opciones.senal?.addEventListener("abort", alAbortar, { once: true });

      const terminar = (codigo: number | null, senal: NodeJS.Signals | null) => {
        if (terminado) return;
        terminado = true;
        clearTimeout(timer);
        opciones.senal?.removeEventListener("abort", alAbortar);
        resolve({
          codigo,
          senal,
          salida: Buffer.concat(trozosMix).toString("utf8"),
          stdout: Buffer.concat(trozosOut).toString("utf8"),
          stderr: Buffer.concat(trozosErr).toString("utf8"),
          vencio: motivo === "plazo",
          abortado: motivo === "abortado",
          truncada: motivo === "tope",
          ms: Date.now() - inicio,
          ...(errorAlLanzar ? { errorAlLanzar } : {}),
        });
      };

      hijo.on("error", (e) => {
        errorAlLanzar = e.message;
        terminar(null, null);
      });
      // En terminación normal (motivo === null) NO matamos el PGID para preservar el daemon ControlMaster (ControlPersist).
      // Solo matamos el grupo de procesos si hubo timeout, aborto o tope de salida.
      hijo.on("exit", (codigo, senal) => {
        setTimeout(() => {
          if (motivo !== null) matarGrupo(hijo);
          hijo.stdout?.destroy();
          hijo.stderr?.destroy();
        }, 150).unref();
        setTimeout(() => terminar(codigo, senal), 400).unref();
      });
      hijo.on("close", (codigo, senal) => {
        if (motivo !== null) matarGrupo(hijo);
        terminar(codigo, senal);
      });
    });
  }

  /** Cierra la conexión multiplexada ControlMaster si sigue abierta (sin error si no existe). */
  async cerrarControl(): Promise<void> {
    if (!this.rutaControlCache) return;
    let rutaControl: string;
    try {
      rutaControl = await this.rutaControlCache;
    } catch {
      return;
    }
    const args = [
      "-F", "/dev/null",
      "-o", "BatchMode=yes",
      "-o", "PasswordAuthentication=no",
      "-o", "KbdInteractiveAuthentication=no",
      "-o", `StrictHostKeyChecking=${this.config.politicaHostKey}`,
      "-o", "ProxyCommand=none",
      "-o", "ProxyJump=none",
      "-o", "ControlMaster=auto",
      "-o", `ControlPath=${rutaControl}`,
      "-O", "exit",
      "-p", String(this.config.puerto),
      "--",
      this.destino,
    ];
    validarArgumentosSsh(this.config.binarioSsh, args);
    await new Promise<void>((resolve) => {
      const hijo = spawn(this.config.binarioSsh, args, {
        env: this.entornoProceso(),
        stdio: "ignore",
        detached: true,
      });
      const t = setTimeout(() => {
        matarGrupo(hijo);
        resolve();
      }, 3000);
      t.unref();
      hijo.once("close", () => {
        clearTimeout(t);
        resolve();
      });
      hijo.once("error", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

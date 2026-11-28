// Doctor y auditor de seguridad de un nodo remoto en UN SOLO viaje SSH.
// Verifica de una vez:
//  1. Autenticación exclusivamente por llave (via TransporteSsh endurecido).
//  2. Configuración segura de sshd (alerta crítica si PasswordAuthentication sigue activo o implícito).
//  3. Espacio libre en disco y RAM disponible.
//  4. Presencia y operatividad de bwrap, podman, node, git y tar.
//  5. Aislamiento efectivo entre usuarios (no root, grupos no privilegiados, permisos de HOME, visibilidad de otros homes, hidepid).
import { citarShellPosix, ErrorSeguridadSsh, type TransporteSsh } from "./transporte-ssh.js";

export type SeveridadHallazgo = "critica" | "aviso" | "info";

export type HallazgoDoctor = {
  readonly codigo: string;
  readonly severidad: SeveridadHallazgo;
  readonly mensaje: string;
  readonly remediacion?: string;
};

export type EstadoHerramientaRemota = {
  readonly presente: boolean;
  readonly ruta?: string;
  readonly version?: string;
  readonly funcional?: boolean;
};

export type ConfigSshdAuditada = {
  readonly fuente: "sshd-T" | "sshd_config" | "no-legible";
  readonly passwordAuthentication: "yes" | "no" | "desconocido";
  readonly kbdInteractiveAuthentication: "yes" | "no" | "desconocido";
  readonly pubkeyAuthentication: "yes" | "no" | "desconocido";
  readonly permitRootLogin: string;
};

export type DiagnosticoNodo = {
  readonly ok: boolean;
  readonly estado: "sano" | "con-avisos" | "critico" | "inalcanzable";
  readonly destino: string;
  readonly viajesSsh: 1;
  readonly latenciaMs: number;
  readonly autenticacionLlave: { readonly ok: boolean; readonly detalle?: string };
  readonly usuarioRemoto?: {
    readonly uid: number;
    readonly nombre: string;
    readonly grupos: readonly string[];
    readonly home: string;
    readonly permisosHome?: string;
    readonly umask?: string;
  };
  readonly sshd: ConfigSshdAuditada;
  readonly recursos: {
    readonly discoLibreMb: number | null;
    readonly ramTotalMb: number | null;
    readonly ramDisponibleMb: number | null;
    readonly nucleos?: number | null;
  };
  readonly herramientas: {
    readonly bwrap: EstadoHerramientaRemota;
    readonly podman: EstadoHerramientaRemota;
    readonly node: EstadoHerramientaRemota;
    readonly git: EstadoHerramientaRemota;
    readonly tar: EstadoHerramientaRemota;
  };
  readonly aislamientoUsuario: {
    readonly esRoot: boolean;
    readonly gruposPrivilegiados: readonly string[];
    readonly homeRestringido: boolean;
    readonly otrosHomesLegibles: number;
    readonly bwrapFuncional: boolean;
    readonly podmanRootless: boolean;
    readonly hidepid: string | null;
  };
  readonly hallazgos: readonly HallazgoDoctor[];
};

export type OpcionesDoctorNodo = {
  readonly plazoMs?: number;
  readonly senal?: AbortSignal;
  /** Carpeta remota cuyo espacio en disco se consulta (por defecto `/tmp`). */
  readonly baseRemota?: string;
  /** Ruta a `sshd_config` para auditar (por defecto `/etc/ssh/sshd_config`). */
  readonly rutaSshdConfig?: string;
  /** Si `false`, omite `sshd -T` y lee directamente `rutaSshdConfig` (útil en pruebas deterministas). */
  readonly usarSshdT?: boolean;
  readonly minDiscoMb?: number;
  readonly minRamMb?: number;
};

const MARCA_INICIO = "__ESME_DOCTOR_INICIO__";
const MARCA_SSHD_INICIO = "__ESME_DOCTOR_SSHD_INICIO__";
const MARCA_SSHD_ARCHIVO = "__ESME_DOCTOR_SSHD_ARCHIVO__";
const MARCA_SSHD_FIN = "__ESME_DOCTOR_SSHD_FIN__";
const MARCA_FIN = "__ESME_DOCTOR_FIN__";

const GRUPOS_PELIGROSOS = new Set(["root", "sudo", "wheel", "docker", "lxd", "libvirt", "disk", "shadow", "adm"]);
const RUTA_SEGURA = /^\/[A-Za-z0-9._/@-]+$/;

function validarRutaRemota(ruta: string, campo: string): string {
  if (!RUTA_SEGURA.test(ruta) || ruta.includes("..")) {
    throw new ErrorSeguridadSsh("RUTA_DOCTOR_INVALIDA", `${campo} no es una ruta segura: ${ruta}`);
  }
  return ruta;
}

/** Construye el script único POSIX que recolecta toda la telemetría del nodo en un solo viaje SSH. */
export function construirScriptDoctorNodo(opciones: OpcionesDoctorNodo = {}): string {
  const baseRemota = validarRutaRemota(opciones.baseRemota ?? "/tmp", "baseRemota");
  const rutaSshd = validarRutaRemota(opciones.rutaSshdConfig ?? "/etc/ssh/sshd_config", "rutaSshdConfig");
  const dirSshdD = `${rutaSshd}.d`;
  const usarSshdT = opciones.usarSshdT !== false;

  return [
    "set -u",
    `printf '%s\\n' ${citarShellPosix(MARCA_INICIO)}`,
    'printf "UID=%s\\n" "$(id -u)"',
    'printf "USER=%s\\n" "$(id -un)"',
    'printf "GROUPS=%s\\n" "$(id -Gn 2>/dev/null || true)"',
    'printf "HOME=%s\\n" "${HOME:-}"',
    'printf "UMASK=%s\\n" "$(umask)"',
    'HOME_MODE=""',
    'if [ -n "${HOME:-}" ] && [ -d "$HOME" ]; then',
    '  HOME_MODE=$(stat -c "%a" "$HOME" 2>/dev/null || stat -f "%Lp" "$HOME" 2>/dev/null || true)',
    "fi",
    'printf "HOME_MODE=%s\\n" "$HOME_MODE"',
    'OTROS=0',
    'HOME_NORM="${HOME:-}"',
    'while [ -n "$HOME_NORM" ] && [ "$HOME_NORM" != "/" ] && [ "${HOME_NORM%/}" != "$HOME_NORM" ]; do HOME_NORM="${HOME_NORM%/}"; done',
    'if [ -d /home ]; then',
    '  for D in /home/*; do',
    '    [ -d "$D" ] || continue',
    '    D_NORM="${D%/}"',
    '    if [ "$D_NORM" != "$HOME_NORM" ] && [ -r "$D_NORM" ] && [ -x "$D_NORM" ]; then',
    '      OTROS=$((OTROS + 1))',
    "    fi",
    "  done",
    "fi",
    'printf "OTROS_HOMES_LEGIBLES=%s\\n" "$OTROS"',
    'HIDEPID=$(awk \'$2 == "/proc" { print $4; exit }\' /proc/mounts 2>/dev/null | tr "," "\\n" | grep "^hidepid=" | head -n 1 || true)',
    'printf "HIDEPID=%s\\n" "$HIDEPID"',
    `BASE_CHK=${citarShellPosix(baseRemota)}`,
    'if [ ! -d "$BASE_CHK" ]; then BASE_CHK=/tmp; fi',
    'DISCO_KB=$(df -Pk "$BASE_CHK" 2>/dev/null | awk "NR==2 { print \\$4 }" || true)',
    'printf "DISCO_LIBRE_KB=%s\\n" "$DISCO_KB"',
    'RAM_TOTAL_KB=$(awk \'/^MemTotal:/ { print $2; exit }\' /proc/meminfo 2>/dev/null || true)',
    'RAM_DISP_KB=$(awk \'/^MemAvailable:/ { print $2; exit }\' /proc/meminfo 2>/dev/null || true)',
    'NUCLEOS=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || awk \'/^processor/ { n++ } END { if (n > 0) print n }\' /proc/cpuinfo 2>/dev/null || true)',
    'printf "RAM_TOTAL_KB=%s\\n" "$RAM_TOTAL_KB"',
    'printf "RAM_DISP_KB=%s\\n" "$RAM_DISP_KB"',
    'printf "NUCLEOS=%s\\n" "$NUCLEOS"',
    // Herramientas: bwrap, podman, node, git, tar
    'BWRAP_RUTA=$(command -v bwrap 2>/dev/null || true)',
    'BWRAP_VER=""; BWRAP_OK=0',
    'if [ -n "$BWRAP_RUTA" ]; then',
    '  BWRAP_VER=$("$BWRAP_RUTA" --version 2>&1 | head -n 1 || true)',
    '  if "$BWRAP_RUTA" --unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-net --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --cap-drop ALL --die-with-parent --new-session -- /bin/sh -c "exit 0" >/dev/null 2>&1; then BWRAP_OK=1; fi',
    "fi",
    'printf "BWRAP_RUTA=%s\\nBWRAP_VER=%s\\nBWRAP_OK=%s\\n" "$BWRAP_RUTA" "$BWRAP_VER" "$BWRAP_OK"',
    'PODMAN_RUTA=$(command -v podman 2>/dev/null || true)',
    'PODMAN_VER=""; PODMAN_ROOTLESS=0',
    'if [ -n "$PODMAN_RUTA" ]; then',
    '  PODMAN_VER=$("$PODMAN_RUTA" --version 2>&1 | head -n 1 || true)',
    '  if "$PODMAN_RUTA" info --format "{{.Host.Security.Rootless}}" 2>/dev/null | grep -qi true; then PODMAN_ROOTLESS=1; fi',
    "fi",
    'printf "PODMAN_RUTA=%s\\nPODMAN_VER=%s\\nPODMAN_ROOTLESS=%s\\n" "$PODMAN_RUTA" "$PODMAN_VER" "$PODMAN_ROOTLESS"',
    'NODE_RUTA=$(command -v node 2>/dev/null || true)',
    'NODE_VER=""',
    'if [ -n "$NODE_RUTA" ]; then NODE_VER=$("$NODE_RUTA" --version 2>&1 | head -n 1 || true); fi',
    'printf "NODE_RUTA=%s\\nNODE_VER=%s\\n" "$NODE_RUTA" "$NODE_VER"',
    'GIT_RUTA=$(command -v git 2>/dev/null || true)',
    'GIT_VER=""',
    'if [ -n "$GIT_RUTA" ]; then GIT_VER=$("$GIT_RUTA" --version 2>&1 | head -n 1 || true); fi',
    'printf "GIT_RUTA=%s\\nGIT_VER=%s\\n" "$GIT_RUTA" "$GIT_VER"',
    'TAR_RUTA=$(command -v tar 2>/dev/null || true)',
    'TAR_VER=""',
    'if [ -n "$TAR_RUTA" ]; then TAR_VER=$("$TAR_RUTA" --version 2>&1 | head -n 1 || true); fi',
    'printf "TAR_RUTA=%s\\nTAR_VER=%s\\n" "$TAR_RUTA" "$TAR_VER"',
    // Auditoría sshd: prefiere sshd -T si está permitido, si no lee sshd_config.d/*.conf + sshd_config
    'SSHD_FUENTE="no-legible"',
    'SSHD_T=""',
    ...(usarSshdT
      ? [
          'SSHD_BIN=$(command -v sshd 2>/dev/null || ([ -x /usr/sbin/sshd ] && echo /usr/sbin/sshd) || true)',
          'if [ -n "$SSHD_BIN" ]; then',
          '  SSHD_T=$("$SSHD_BIN" -T 2>/dev/null || true)',
          '  if [ -n "$SSHD_T" ]; then SSHD_FUENTE="sshd-T"; fi',
          "fi",
        ]
      : []),
    `SSHD_CFG=${citarShellPosix(rutaSshd)}`,
    `SSHD_D=${citarShellPosix(dirSshdD)}`,
    'if [ "$SSHD_FUENTE" = "no-legible" ] && [ -r "$SSHD_CFG" ]; then',
    '  SSHD_FUENTE="sshd_config"',
    "fi",
    'printf "SSHD_FUENTE=%s\\n" "$SSHD_FUENTE"',
    `printf '%s\\n' ${citarShellPosix(MARCA_SSHD_INICIO)}`,
    'if [ "$SSHD_FUENTE" = "sshd-T" ]; then',
    '  printf "%s\\n" "$SSHD_T"',
    'elif [ "$SSHD_FUENTE" = "sshd_config" ]; then',
    '  if [ -d "$SSHD_D" ]; then',
    '    for F in "$SSHD_D"/*.conf; do',
    `      if [ -r "$F" ]; then printf '%s\\n' ${citarShellPosix(MARCA_SSHD_ARCHIVO)}; cat "$F"; printf "\\n"; fi`,
    "    done",
    "  fi",
    `  printf '%s\\n' ${citarShellPosix(MARCA_SSHD_ARCHIVO)}`,
    '  cat "$SSHD_CFG"; printf "\\n"',
    "fi",
    `printf '%s\\n' ${citarShellPosix(MARCA_SSHD_FIN)}`,
    `printf '%s\\n' ${citarShellPosix(MARCA_FIN)}`,
  ].join("\n");
}

function normalizarSiNo(v: string | undefined): "yes" | "no" | "desconocido" {
  const lower = v?.trim().toLowerCase();
  if (lower === "yes" || lower === "true" || lower === "1") return "yes";
  if (lower === "no" || lower === "false" || lower === "0") return "no";
  return "desconocido";
}

/** Parsea salida de `sshd -T` o `sshd_config` aplicando semántica de primera coincidencia de OpenSSH. */
export function parsearConfigSshd(
  texto: string,
  fuente: "sshd-T" | "sshd_config" | "no-legible",
): ConfigSshdAuditada {
  if (fuente === "no-legible") {
    return {
      fuente,
      passwordAuthentication: "desconocido",
      kbdInteractiveAuthentication: "desconocido",
      pubkeyAuthentication: "desconocido",
      permitRootLogin: "desconocido",
    };
  }
  const directivas = new Map<string, string>();
  let enBloqueMatch = false;
  for (const lineaCruda of texto.split(/\r?\n/)) {
    if (lineaCruda.trim() === MARCA_SSHD_ARCHIVO) {
      // Cada fichero incluido (.d/*.conf o sshd_config principal) arranca en ámbito global.
      enBloqueMatch = false;
      continue;
    }
    const sinComentario = lineaCruda.replace(/#.*$/, "").trim();
    if (!sinComentario) continue;
    const m = /^([A-Za-z0-9]+)\s*[=\s]\s*(.+)$/.exec(sinComentario);
    if (!m) continue;
    const clave = m[1]!.toLowerCase();
    const valor = m[2]!.trim().replace(/^["']|["']$/g, "");
    if (clave === "match") {
      enBloqueMatch = true;
      continue;
    }
    if (enBloqueMatch) continue;
    if (!directivas.has(clave)) {
      directivas.set(clave, valor);
    }
  }

  // En OpenSSH, si `PasswordAuthentication` no se fija explícitamente a `no`, su valor por defecto es `yes`.
  const pwdRaw = directivas.get("passwordauthentication");
  const kbdRaw = directivas.get("kbdinteractiveauthentication") ?? directivas.get("challengeresponseauthentication");
  const pubRaw = directivas.get("pubkeyauthentication");
  const rootRaw = directivas.get("permitrootlogin");

  const passwordAuthentication = pwdRaw !== undefined ? normalizarSiNo(pwdRaw) : fuente === "sshd_config" ? "yes" : "desconocido";
  const kbdInteractiveAuthentication = kbdRaw !== undefined ? normalizarSiNo(kbdRaw) : "desconocido";
  const pubkeyAuthentication = pubRaw !== undefined ? normalizarSiNo(pubRaw) : fuente === "sshd_config" ? "yes" : "desconocido";

  return {
    fuente,
    passwordAuthentication,
    kbdInteractiveAuthentication,
    pubkeyAuthentication,
    permitRootLogin: rootRaw?.toLowerCase() ?? "desconocido",
  };
}

function enteroOpcional(v: string | undefined): number | null {
  if (!v || !/^\d+$/.test(v.trim())) return null;
  return Number.parseInt(v.trim(), 10);
}

function parsearPermisosHome(permisos: string | undefined): boolean {
  if (!permisos || !/^[0-7]{3,4}$/.test(permisos.trim())) return false;
  const octal = Number.parseInt(permisos.trim(), 8);
  // Restringido si "others" no tiene permisos (r/w/x = 0) y grupo no tiene escritura
  return (octal & 0o007) === 0 && (octal & 0o020) === 0;
}

/** Parsea y audita la salida del script único de sonda remota. Exportado para pruebas directas de casos borde. */
export function parsearSondaDoctor(
  salida: string,
  meta: {
    readonly destino: string;
    readonly latenciaMs: number;
    readonly minDiscoMb?: number;
    readonly minRamMb?: number;
  },
): DiagnosticoNodo {
  const minDiscoMb = meta.minDiscoMb ?? 512;
  const minRamMb = meta.minRamMb ?? 256;

  const idxIni = salida.indexOf(MARCA_INICIO);
  const idxFin = salida.indexOf(MARCA_FIN);
  const cuerpo = idxIni >= 0 && idxFin > idxIni ? salida.slice(idxIni + MARCA_INICIO.length, idxFin) : salida;

  const idxSshdIni = cuerpo.indexOf(MARCA_SSHD_INICIO);
  const idxSshdFin = cuerpo.indexOf(MARCA_SSHD_FIN);
  const textoSshd =
    idxSshdIni >= 0 && idxSshdFin > idxSshdIni
      ? cuerpo.slice(idxSshdIni + MARCA_SSHD_INICIO.length, idxSshdFin)
      : "";
  const parteKv = idxSshdIni >= 0 ? cuerpo.slice(0, idxSshdIni) : cuerpo;

  const kv = new Map<string, string>();
  for (const linea of parteKv.split(/\r?\n/)) {
    const eq = linea.indexOf("=");
    if (eq > 0) kv.set(linea.slice(0, eq).trim(), linea.slice(eq + 1).trim());
  }

  const uid = enteroOpcional(kv.get("UID")) ?? -1;
  const nombreUsuario = kv.get("USER") ?? "";
  const grupos = (kv.get("GROUPS") ?? "").split(/\s+/).filter(Boolean);
  const home = kv.get("HOME") ?? "";
  const permisosHome = kv.get("HOME_MODE") || undefined;
  const umask = kv.get("UMASK") || undefined;

  const fuenteRaw = kv.get("SSHD_FUENTE");
  const fuente: ConfigSshdAuditada["fuente"] =
    fuenteRaw === "sshd-T" || fuenteRaw === "sshd_config" ? fuenteRaw : "no-legible";
  const sshd = parsearConfigSshd(textoSshd, fuente);

  const discoKb = enteroOpcional(kv.get("DISCO_LIBRE_KB"));
  const ramTotalKb = enteroOpcional(kv.get("RAM_TOTAL_KB"));
  const ramDispKb = enteroOpcional(kv.get("RAM_DISP_KB"));
  const nucleosRaw = enteroOpcional(kv.get("NUCLEOS"));
  const discoLibreMb = discoKb !== null ? Math.floor(discoKb / 1024) : null;
  const ramTotalMb = ramTotalKb !== null ? Math.floor(ramTotalKb / 1024) : null;
  const ramDisponibleMb = ramDispKb !== null ? Math.floor(ramDispKb / 1024) : null;
  const nucleos = nucleosRaw !== null && nucleosRaw > 0 ? nucleosRaw : null;

  const bwrapRuta = kv.get("BWRAP_RUTA") || undefined;
  const bwrapFuncional = kv.get("BWRAP_OK") === "1";
  const podmanRuta = kv.get("PODMAN_RUTA") || undefined;
  const podmanRootless = kv.get("PODMAN_ROOTLESS") === "1";
  const nodeRuta = kv.get("NODE_RUTA") || undefined;
  const gitRuta = kv.get("GIT_RUTA") || undefined;
  const tarRuta = kv.get("TAR_RUTA") || undefined;

  const herramientas = {
    bwrap: {
      presente: Boolean(bwrapRuta),
      ...(bwrapRuta ? { ruta: bwrapRuta } : {}),
      ...(kv.get("BWRAP_VER") ? { version: kv.get("BWRAP_VER") } : {}),
      funcional: bwrapFuncional,
    },
    podman: {
      presente: Boolean(podmanRuta),
      ...(podmanRuta ? { ruta: podmanRuta } : {}),
      ...(kv.get("PODMAN_VER") ? { version: kv.get("PODMAN_VER") } : {}),
      funcional: podmanRootless,
    },
    node: {
      presente: Boolean(nodeRuta),
      ...(nodeRuta ? { ruta: nodeRuta } : {}),
      ...(kv.get("NODE_VER") ? { version: kv.get("NODE_VER") } : {}),
    },
    git: {
      presente: Boolean(gitRuta),
      ...(gitRuta ? { ruta: gitRuta } : {}),
      ...(kv.get("GIT_VER") ? { version: kv.get("GIT_VER") } : {}),
    },
    tar: {
      presente: Boolean(tarRuta),
      ...(tarRuta ? { ruta: tarRuta } : {}),
      ...(kv.get("TAR_VER") ? { version: kv.get("TAR_VER") } : {}),
    },
  } as const;

  const esRoot = uid === 0;
  const gruposPrivilegiados = grupos.filter((g) => GRUPOS_PELIGROSOS.has(g));
  const homeRestringido = parsearPermisosHome(permisosHome);
  const otrosHomesLegibles = enteroOpcional(kv.get("OTROS_HOMES_LEGIBLES")) ?? 0;
  const hidepid = kv.get("HIDEPID") || null;

  const hallazgos: HallazgoDoctor[] = [];

  // 1. Auditoría de sshd
  if (sshd.passwordAuthentication === "yes") {
    hallazgos.push({
      codigo: "SSHD_PASSWORD_AUTH_ACTIVO",
      severidad: "critica",
      mensaje: "sshd permite PasswordAuthentication (activo o por defecto sin deshabilitar)",
      remediacion: "Configura `PasswordAuthentication no` y `KbdInteractiveAuthentication no` en /etc/ssh/sshd_config y recarga sshd.",
    });
  } else if (sshd.fuente === "no-legible") {
    hallazgos.push({
      codigo: "SSHD_CONFIG_NO_LEGIBLE",
      severidad: "aviso",
      mensaje: "No se pudo leer sshd -T ni /etc/ssh/sshd_config con los permisos del usuario remoto.",
      remediacion: "Verifica manualmente en el servidor que `PasswordAuthentication no` esté activo.",
    });
  }
  if (sshd.kbdInteractiveAuthentication === "yes") {
    hallazgos.push({
      codigo: "SSHD_KBD_INTERACTIVE_ACTIVO",
      severidad: "critica",
      mensaje: "sshd tiene KbdInteractiveAuthentication / ChallengeResponseAuthentication activo.",
      remediacion: "Fija `KbdInteractiveAuthentication no` en sshd_config.",
    });
  }
  if (sshd.permitRootLogin === "yes") {
    hallazgos.push({
      codigo: "SSHD_ROOT_LOGIN_ACTIVO",
      severidad: "aviso",
      mensaje: "sshd permite acceso directo de root (`PermitRootLogin yes`).",
      remediacion: "Fija `PermitRootLogin no` en sshd_config.",
    });
  }

  // 2. Aislamiento por usuario
  if (esRoot) {
    hallazgos.push({
      codigo: "USUARIO_REMOTO_ROOT",
      severidad: "critica",
      mensaje: "El usuario remoto es root (uid 0): viola el aislamiento por usuario dedicado.",
      remediacion: "Crea una cuenta UNIX sin privilegios dedicada para cada usuario de Esme.",
    });
  }
  if (gruposPrivilegiados.length > 0) {
    hallazgos.push({
      codigo: "GRUPOS_PRIVILEGIADOS",
      severidad: "critica",
      mensaje: `El usuario remoto pertenece a grupos privilegiados: ${gruposPrivilegiados.join(", ")}`,
      remediacion: "Retira al usuario de grupos con escalada (sudo, docker, wheel, lxd, root).",
    });
  }
  if (permisosHome && !homeRestringido) {
    hallazgos.push({
      codigo: "HOME_PERMISOS_ABIERTOS",
      severidad: "aviso",
      mensaje: `El directorio HOME (${home}) tiene permisos demasiado abiertos (${permisosHome}).`,
      remediacion: `Ejecuta \`chmod 0700 ${home}\` para aislar los archivos del usuario.`,
    });
  }
  if (otrosHomesLegibles > 0) {
    hallazgos.push({
      codigo: "OTROS_HOMES_LEGIBLES",
      severidad: "aviso",
      mensaje: `El usuario remoto puede leer ${otrosHomesLegibles} directorio(s) bajo /home de otros usuarios.`,
      remediacion: "Aplica `chmod 0700 /home/*` en el nodo para garantizar aislamiento lateral entre usuarios.",
    });
  }

  // 3. Herramientas de aislamiento y sincronización
  if (!bwrapFuncional && !podmanRootless) {
    hallazgos.push({
      codigo: "SIN_AISLAMIENTO_REMOTO",
      severidad: "critica",
      mensaje: "No hay ni `bwrap` funcional ni `podman` rootless en el nodo remoto.",
      remediacion: "Instala `bubblewrap` (con user namespaces habilitados) o `podman` rootless.",
    });
  }
  if (!herramientas.tar.presente) {
    hallazgos.push({
      codigo: "FALTA_TAR",
      severidad: "critica",
      mensaje: "No se encontró `tar` en el nodo remoto (necesario para sincronizar copias efímeras).",
    });
  }
  if (!herramientas.git.presente) {
    hallazgos.push({
      codigo: "FALTA_GIT",
      severidad: "aviso",
      mensaje: "No se encontró `git` en el nodo remoto; los diffs usarán fallback `diff -ruN`.",
    });
  }
  if (!herramientas.node.presente) {
    hallazgos.push({
      codigo: "FALTA_NODE",
      severidad: "aviso",
      mensaje: "No se encontró `node` en el PATH del nodo remoto.",
    });
  }

  // 4. Recursos (disco y RAM)
  if (discoLibreMb !== null && discoLibreMb < minDiscoMb) {
    hallazgos.push({
      codigo: "DISCO_INSUFICIENTE",
      severidad: "critica",
      mensaje: `Espacio libre en disco insuficiente: ${discoLibreMb} MB (mínimo requerido: ${minDiscoMb} MB).`,
    });
  }
  if (ramDisponibleMb !== null && ramDisponibleMb < minRamMb) {
    hallazgos.push({
      codigo: "RAM_INSUFICIENTE",
      severidad: "critica",
      mensaje: `RAM disponible insuficiente: ${ramDisponibleMb} MB (mínimo requerido: ${minRamMb} MB).`,
    });
  }

  if (!hidepid) {
    hallazgos.push({
      codigo: "PROC_SIN_HIDEPID",
      severidad: "info",
      mensaje: "/proc no muestra opción `hidepid`; se recomienda `hidepid=2` para ocultar procesos de otros usuarios.",
    });
  }

  const hayCritica = hallazgos.some((h) => h.severidad === "critica");
  const hayAviso = hallazgos.some((h) => h.severidad === "aviso");

  return {
    ok: !hayCritica,
    estado: hayCritica ? "critico" : hayAviso ? "con-avisos" : "sano",
    destino: meta.destino,
    viajesSsh: 1,
    latenciaMs: meta.latenciaMs,
    autenticacionLlave: { ok: true },
    ...(uid >= 0
      ? {
          usuarioRemoto: {
            uid,
            nombre: nombreUsuario,
            grupos,
            home,
            ...(permisosHome ? { permisosHome } : {}),
            ...(umask ? { umask } : {}),
          },
        }
      : {}),
    sshd,
    recursos: { discoLibreMb, ramTotalMb, ramDisponibleMb, nucleos },
    herramientas,
    aislamientoUsuario: {
      esRoot,
      gruposPrivilegiados,
      homeRestringido,
      otrosHomesLegibles,
      bwrapFuncional,
      podmanRootless,
      hidepid,
    },
    hallazgos,
  };
}

/** Audita un nodo remoto completo en UN SOLO viaje SSH. */
export async function diagnosticarNodo(
  transporte: TransporteSsh,
  opciones: OpcionesDoctorNodo = {},
): Promise<DiagnosticoNodo> {
  const script = construirScriptDoctorNodo(opciones);
  const res = await transporte.ejecutar(script, {
    plazoMs: opciones.plazoMs ?? 25_000,
    senal: opciones.senal,
  });

  if (
    res.errorAlLanzar ||
    res.vencio ||
    res.abortado ||
    res.truncada ||
    res.codigo !== 0 ||
    !res.stdout.includes(MARCA_INICIO) ||
    !res.stdout.includes(MARCA_FIN)
  ) {
    const detalle =
      res.errorAlLanzar ??
      (res.vencio
        ? `tiempo de espera agotado (${res.ms} ms)`
        : res.abortado
          ? "diagnóstico abortado"
          : res.codigo !== 0
            ? res.stderr.trim() || `SSH terminó con código ${String(res.codigo)}`
            : "salida de diagnóstico truncada o incompleta");
    return {
      ok: false,
      estado: "inalcanzable",
      destino: transporte.destino,
      viajesSsh: 1,
      latenciaMs: res.ms,
      autenticacionLlave: { ok: false, detalle },
      sshd: {
        fuente: "no-legible",
        passwordAuthentication: "desconocido",
        kbdInteractiveAuthentication: "desconocido",
        pubkeyAuthentication: "desconocido",
        permitRootLogin: "desconocido",
      },
      recursos: { discoLibreMb: null, ramTotalMb: null, ramDisponibleMb: null, nucleos: null },
      herramientas: {
        bwrap: { presente: false, funcional: false },
        podman: { presente: false, funcional: false },
        node: { presente: false },
        git: { presente: false },
        tar: { presente: false },
      },
      aislamientoUsuario: {
        esRoot: false,
        gruposPrivilegiados: [],
        homeRestringido: false,
        otrosHomesLegibles: 0,
        bwrapFuncional: false,
        podmanRootless: false,
        hidepid: null,
      },
      hallazgos: [
        {
          codigo: "AUTH_LLAVE_FALLO",
          severidad: "critica",
          mensaje: `No se pudo autenticar por llave en ${transporte.destino}: ${detalle}`,
          remediacion: "Verifica llave pública en authorized_keys, host conocido en known_hosts y conectividad SSH.",
        },
      ],
    };
  }

  return parsearSondaDoctor(res.stdout, {
    destino: transporte.destino,
    latenciaMs: res.ms,
    minDiscoMb: opciones.minDiscoMb,
    minRamMb: opciones.minRamMb,
  });
}

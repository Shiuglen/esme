// Generador Faro 24/7 1-Clic (`Palanca P14`) para VPS / homelab propio o máquina `133`:
// Genera un paquete determinista y auditado listo para desplegar:
// 1. `esme-faro.service` (`systemd` endurecido: `ProtectSystem=strict`, `NoNewPrivileges=true`,
//    `PrivateTmp=true`, `ProtectHome=true`, `PrivateDevices=true`, `MemoryMax=1500M`, solo `127.0.0.1`).
// 2. `Caddyfile` (reverse proxy EXCLUSIVAMENTE hacia `127.0.0.1:<puerto>`, cabeceras de seguridad).
// 3. `backup-cifrado-faro.sh` (backup cifrado AES-256-CBC PBKDF2 con verificación SHA-256 y `0600`;
//    lee clave únicamente desde variable de entorno/fichero en tiempo de ejecución — 0 contraseñas hardcodeadas).
// 4. `relevo-proveedores.json` (relevo automático ante saturación/cuota `429/502/503/529`, sin gasto automático).
// Validación estricta anti-inyección en dominio, puerto, usuario y rutas + auto-auditoría SHA-256.
import { createHash } from "node:crypto";
import { contieneSecretoTexto } from "../ecosistema/validador-pi-schema.js";

const RE_DOMINIO_RFC =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const RE_HOST_LOCAL_O_LAN =
  /^(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/i;
const RE_USUARIO_POSIX = /^[a-z_][a-z0-9_-]{0,31}$/;
const RE_RUTA_POSIX_SEGURA = /^\/[A-Za-z0-9._/-]{1,200}$/;
const RE_PROVEEDOR_ID = /^[a-z0-9][a-z0-9._:/-]{1,80}$/i;
const RE_RUTA_PROHIBIDA_FARO =
  /(?:^|\/)(?:etc|root|proc|sys|dev|boot|mente_v2|\.ssh|\.aws|\.gnupg|\.claude|\.config\/esme|\.env(?:\.|$)|\.envrc|claves\.env|rea)(?:\/|$)/i;

const RE_CONTRASEÑA_HARDCODEADA =
  /(?:pass(?:word|wd|phrase)?|secret|token|api[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{4,}/i;

export interface OpcionesPaqueteFaro {
  /** Dominio HTTPS (`faro.miempresa.com`) o host LAN/loopback (`localhost`, `192.168.1.20`). */
  readonly dominio: string;
  /** Puerto local en `127.0.0.1` (`1024..65535`, por defecto `8787`). */
  readonly puerto?: number;
  /** Usuario POSIX no-root que ejecuta el servicio (p. ej. `esme`). */
  readonly usuarioSistema: string;
  /** Carpeta del binario/harness en el servidor (ruta POSIX absoluta sin espacios ni `..`). */
  readonly carpetaTrabajo: string;
  /** Carpeta de datos persistentes del Faro (ruta POSIX absoluta distinta de `mente_v2`). */
  readonly carpetaDatos: string;
  /** Carpeta destino de backups cifrados. */
  readonly carpetaBackup?: string;
  /** Límite duro de memoria `MemoryMax` en MB (`256..4096`, por defecto `1500`). */
  readonly memoriaMaxMB?: number;
  /** Escalera de proveedores para relevo automático ante 429/502/503/529 (sin claves!). */
  readonly proveedoresRelevo?: readonly string[];
  /** Ruta al binario node (por defecto `/usr/bin/node`). */
  readonly binarioNode?: string;
  /** Ruta relativa del punto de entrada dentro de `carpetaTrabajo`. */
  readonly entradaServidorRelativa?: string;
}

export interface PaqueteFaro24x7 {
  readonly version: 1;
  readonly dominio: string;
  readonly puerto: number;
  readonly usuarioSistema: string;
  readonly memoriaMaxMB: number;
  readonly archivos: {
    readonly "esme-faro.service": string;
    readonly Caddyfile: string;
    readonly "backup-cifrado-faro.sh": string;
    readonly "relevo-proveedores.json": string;
  };
  readonly huellaPaqueteSha256: string;
}

export interface ResultadoAuditoriaFaro {
  readonly valido: boolean;
  readonly errores: readonly string[];
}

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function validarOctetosIpv4(host: string): boolean {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
  return host.split(".").every((o) => {
    const n = Number.parseInt(o, 10);
    return n >= 0 && n <= 255;
  });
}

export function validarDominioFaro(dominio: string): string {
  if (typeof dominio !== "string") throw new Error("dominio debe ser texto");
  const limpio = dominio.trim().toLowerCase();
  if (!limpio || limpio.length > 253 || /[\x00-\x20\x7f{}();"'`$\\/#]/.test(limpio)) {
    throw new Error("dominio inválido o contiene caracteres de inyección prohibidos");
  }
  if (RE_HOST_LOCAL_O_LAN.test(limpio) && validarOctetosIpv4(limpio)) {
    return limpio;
  }
  if (RE_DOMINIO_RFC.test(limpio)) {
    return limpio;
  }
  throw new Error(`dominio no válido para Faro/Caddyfile: «${limpio}»`);
}

export function validarUsuarioFaro(usuario: string): string {
  if (typeof usuario !== "string") throw new Error("usuarioSistema debe ser texto");
  const limpio = usuario.trim();
  if (!RE_USUARIO_POSIX.test(limpio)) {
    throw new Error(`usuarioSistema POSIX inválido: «${limpio}»`);
  }
  if (limpio === "root") {
    throw new Error("usuarioSistema «root» está prohibido en el servicio Faro 24/7");
  }
  return limpio;
}

export function validarRutaFaro(ruta: string, etiqueta: string): string {
  if (typeof ruta !== "string") throw new Error(`${etiqueta} debe ser texto`);
  const limpio = ruta.trim();
  if (!RE_RUTA_POSIX_SEGURA.test(limpio) || limpio.includes("..") || limpio.includes("//")) {
    throw new Error(`${etiqueta} contiene caracteres inválidos o traversal: «${limpio}»`);
  }
  const norm = limpio.length > 1 ? limpio.replace(/\/+$/, "") : limpio;
  if (norm === "/" || RE_RUTA_PROHIBIDA_FARO.test(norm)) {
    throw new Error(`${etiqueta} apunta a una ruta protegida prohibida: «${norm}»`);
  }
  return norm;
}

/** Parsea directivas efectivas dentro de `[Service]` de una unidad systemd (ignora comentarios y aplica la última línea). */
function parsearDirectivasServiceSystemd(svc: string): Map<string, string> {
  const mapa = new Map<string, string>();
  let seccion = "";
  for (const lineaCruda of svc.split(/\r?\n/)) {
    const linea = lineaCruda.trim();
    if (!linea || linea.startsWith("#") || linea.startsWith(";")) continue;
    if (linea.startsWith("[") && linea.endsWith("]")) {
      seccion = linea.slice(1, -1).trim();
      continue;
    }
    if (seccion !== "Service") continue;
    const eq = linea.indexOf("=");
    if (eq <= 0) continue;
    const clave = linea.slice(0, eq).trim();
    const valor = linea.slice(eq + 1).trim();
    mapa.set(clave, valor);
  }
  return mapa;
}

/** Audita todas las directivas `reverse_proxy` de un Caddyfile (ignora comentarios, exige único destino `127.0.0.1:<puerto>`). */
function auditarReverseProxyCaddyfile(caddy: string, puerto: number): string[] {
  const errores: string[] = [];
  const destinoEsperado = `127.0.0.1:${puerto}`;
  let encontradosValidos = 0;
  let dentroDeReverseProxy = false;
  let profundidadBloqueRp = 0;

  for (const lineaCruda of caddy.split(/\r?\n/)) {
    // Quitar comentarios `# ...`
    const sinCom = lineaCruda.replace(/#.*$/, "").trim();
    if (!sinCom) continue;

    if (dentroDeReverseProxy) {
      // Rechazar cualquier directiva `to ...` dentro de un bloque reverse_proxy que añada otro upstream
      const mTo = /^to\s+(.+)$/i.exec(sinCom);
      if (mTo) {
        const objetivos = mTo[1]!.trim().split(/\s+/).filter(Boolean);
        if (objetivos.some((o) => o !== destinoEsperado)) {
          errores.push(`Caddyfile contiene upstream no permitido dentro de reverse_proxy { to ... }: ${mTo[1]}`);
        }
      }
      for (const ch of sinCom) {
        if (ch === "{") profundidadBloqueRp += 1;
        else if (ch === "}") profundidadBloqueRp -= 1;
      }
      if (profundidadBloqueRp <= 0) {
        dentroDeReverseProxy = false;
        profundidadBloqueRp = 0;
      }
      continue;
    }

    const mRp = /(?:^|[\s{])reverse_proxy\b(.*)$/i.exec(sinCom);
    if (!mRp) continue;
    const resto = mRp[1]!.trim();
    const abreBloque = resto.endsWith("{");
    const cuerpo = abreBloque ? resto.slice(0, -1).trim() : resto;
    const tokens = cuerpo.split(/\s+/).filter(Boolean);

    // Exigir exactamente un único destino `127.0.0.1:<puerto>` (jamás 2 upstreams ni bloque sin destino loopback)
    if (tokens.length !== 1 || tokens[0] !== destinoEsperado) {
      errores.push(`Caddyfile contiene reverse_proxy inválido o fuera de ${destinoEsperado}: «${sinCom}»`);
    } else {
      encontradosValidos += 1;
    }

    if (abreBloque) {
      dentroDeReverseProxy = true;
      profundidadBloqueRp = 1;
    }
  }

  if (encontradosValidos === 0) {
    errores.push(`Caddyfile carece de directiva efectiva reverse_proxy ${destinoEsperado}`);
  }
  return errores;
}

/** Audita un paquete Faro 24/7 generado verificando directivas efectivas systemd, Caddyfile loopback y 0 contraseñas hardcodeadas. */
export function auditarPaqueteFaro(paquete: PaqueteFaro24x7): ResultadoAuditoriaFaro {
  const errores: string[] = [];
  const svc = paquete.archivos["esme-faro.service"];
  const caddy = paquete.archivos.Caddyfile;
  const backup = paquete.archivos["backup-cifrado-faro.sh"];
  const relevo = paquete.archivos["relevo-proveedores.json"];

  // 1. Verificar directivas EFECTIVAS dentro de `[Service]` (inmune a comentarios y sobreescrituras posteriores)
  const dirSvc = parsearDirectivasServiceSystemd(svc);
  const requeridas: ReadonlyArray<readonly [string, string]> = [
    ["ProtectSystem", "strict"],
    ["NoNewPrivileges", "true"],
    ["PrivateTmp", "true"],
    ["ProtectHome", "true"],
    ["PrivateDevices", "true"],
    ["MemoryMax", `${paquete.memoriaMaxMB}M`],
    ["User", paquete.usuarioSistema],
  ];
  for (const [k, esperado] of requeridas) {
    if (dirSvc.get(k) !== esperado) {
      errores.push(`esme-faro.service directiva efectiva ${k}=${String(dirSvc.get(k))} != ${esperado}`);
    }
  }
  const userEff = (dirSvc.get("User") ?? "").toLowerCase();
  const groupEff = (dirSvc.get("Group") ?? "").toLowerCase();
  if (userEff === "root" || userEff === "0" || groupEff === "root" || groupEff === "0") {
    errores.push("esme-faro.service jamás puede correr como root o uid/gid 0");
  }
  const execStart = dirSvc.get("ExecStart") ?? "";
  if (!execStart.includes(`--host 127.0.0.1 --port ${paquete.puerto}`)) {
    errores.push(`esme-faro.service ExecStart debe vincular exclusivamente --host 127.0.0.1 --port ${paquete.puerto}`);
  }

  // 2. Verificar Caddyfile línea a línea (único upstream exacto 127.0.0.1:<puerto>, sin upstreams extra ni `to` externos)
  errores.push(...auditarReverseProxyCaddyfile(caddy, paquete.puerto));

  // 3. Verificar script de backup sin contraseñas hardcodeadas y con exclusión anti-recursión + escritura atómica
  if (!backup.includes("set -euo pipefail") || !backup.includes("umask 077")) {
    errores.push("backup-cifrado-faro.sh debe usar set -euo pipefail y umask 077");
  }
  if (!backup.includes("mv -f") || !backup.includes("TAR_EXCLUDES")) {
    errores.push("backup-cifrado-faro.sh debe excluir destino interno y escribir atómicamente");
  }
  if (/\b-k\s+["']?[^\s$]/i.test(backup) || /\b-pass\s+pass:/i.test(backup)) {
    errores.push("backup-cifrado-faro.sh contiene una contraseña hardcodeada prohibida");
  }

  // 4. Verificar 0 secretos / contraseñas hardcodeadas en los 4 artefactos
  for (const [nombre, contenido] of Object.entries(paquete.archivos)) {
    if (contieneSecretoTexto(contenido) || RE_CONTRASEÑA_HARDCODEADA.test(contenido)) {
      errores.push(`${nombre} contiene un patrón de secreto o contraseña hardcodeada`);
    }
  }

  // 5. Verificar relevo JSON válido y sin gasto automático + huella SHA-256 intacta
  try {
    const parsed = JSON.parse(relevo) as Record<string, unknown>;
    if (parsed["permitirGastoAutomatico"] !== false) {
      errores.push("relevo-proveedores.json debe fijar permitirGastoAutomatico: false");
    }
  } catch {
    errores.push("relevo-proveedores.json no es JSON válido");
  }
  if (sha256(JSON.stringify(paquete.archivos)) !== paquete.huellaPaqueteSha256) {
    errores.push("huellaPaqueteSha256 no coincide con los archivos del paquete");
  }

  return { valido: errores.length === 0, errores };
}

/**
 * Genera el paquete completo Faro 24/7 1-Clic listo para VPS / homelab / máquina `133`
 * con validación anti-inyección estricta y 0 contraseñas hardcodeadas.
 */
export function generarPaqueteFaro24x7(opciones: OpcionesPaqueteFaro): PaqueteFaro24x7 {
  const dominio = validarDominioFaro(opciones.dominio);
  const puerto = opciones.puerto ?? 8787;
  if (!Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
    throw new Error(`puerto debe ser entero entre 1024 y 65535 (recibido: ${String(puerto)})`);
  }
  const usuario = validarUsuarioFaro(opciones.usuarioSistema);
  const carpetaTrabajo = validarRutaFaro(opciones.carpetaTrabajo, "carpetaTrabajo");
  const carpetaDatos = validarRutaFaro(opciones.carpetaDatos, "carpetaDatos");
  const carpetaBackup = validarRutaFaro(opciones.carpetaBackup ?? `${carpetaDatos}/backups`, "carpetaBackup");
  const binarioNode = validarRutaFaro(opciones.binarioNode ?? "/usr/bin/node", "binarioNode");

  const entradaRel = (opciones.entradaServidorRelativa ?? "dist/cli/esme-servidor.js").trim();
  if (!/^[A-Za-z0-9._/-]{1,120}$/.test(entradaRel) || entradaRel.startsWith("/") || entradaRel.includes("..")) {
    throw new Error(`entradaServidorRelativa inválida: «${entradaRel}»`);
  }

  const memoriaMaxMB = opciones.memoriaMaxMB ?? 1500;
  if (!Number.isInteger(memoriaMaxMB) || memoriaMaxMB < 256 || memoriaMaxMB > 4096) {
    throw new Error(`memoriaMaxMB debe ser entero entre 256 y 4096 (recibido: ${String(memoriaMaxMB)})`);
  }

  const proveedores = (
    opciones.proveedoresRelevo ?? [
      "claude-code/sonnet",
      "gemini-cli/gemini-2.5-pro",
      "opencode-cli/deepseek-v4.1-flash-free",
      "qwen-code/qwen3-coder",
    ]
  ).map((p) => {
    const limpio = String(p).trim();
    if (!RE_PROVEEDOR_ID.test(limpio) || contieneSecretoTexto(limpio)) {
      throw new Error(`identificador de proveedor inválido en proveedoresRelevo: «${limpio}»`);
    }
    return limpio;
  });
  if (proveedores.length === 0) {
    throw new Error("proveedoresRelevo debe declarar al menos un proveedor");
  }

  const serviceUnit = `[Unit]
Description=Esme Faro 24/7 (Nodo local/VPS endurecido)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${usuario}
Group=${usuario}
WorkingDirectory=${carpetaTrabajo}
Environment=NODE_ENV=production
Environment=ESME_DATOS=${carpetaDatos}
EnvironmentFile=-${carpetaDatos}/esme-faro.env
ExecStart=${binarioNode} ${carpetaTrabajo}/${entradaRel} --host 127.0.0.1 --port ${puerto} --datos ${carpetaDatos}
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryMax=${memoriaMaxMB}M
TasksMax=128
ReadWritePaths=${carpetaDatos} ${carpetaBackup}

[Install]
WantedBy=multi-user.target
`;

  const esLocal = RE_HOST_LOCAL_O_LAN.test(dominio);
  const bloqueSite = esLocal ? `http://${dominio}` : dominio;
  const hstsLinea = esLocal
    ? ""
    : '\n    Strict-Transport-Security "max-age=31536000; includeSubDomains"';

  const caddyfile = `# Caddyfile Faro 24/7 Esme — proxy EXCLUSIVO hacia loopback 127.0.0.1:${puerto}
${bloqueSite} {
  encode zstd gzip
  header {
    X-Content-Type-Options "nosniff"
    X-Frame-Options "DENY"
    Referrer-Policy "no-referrer"
    Permissions-Policy "geolocation=(), microphone=(), camera=()"${hstsLinea}
  }
  reverse_proxy 127.0.0.1:${puerto} {
    header_up Host 127.0.0.1:${puerto}
    header_up -X-Forwarded-Host
  }
}
`;

  const backupScript = `#!/usr/bin/env bash
set -euo pipefail
umask 077

# Backup cifrado del Faro 24/7 de Esme (0 contraseñas hardcodeadas).
# Exige ESME_BACKUP_KEY_FILE apuntando a un fichero regular con permisos 0600.
KEY_FILE="\${ESME_BACKUP_KEY_FILE:?Define ESME_BACKUP_KEY_FILE con ruta a fichero 0600 de clave de respaldo}"
ORIGEN="${carpetaDatos}"
DESTINO="${carpetaBackup}"
RETENCION_DIAS="\${ESME_BACKUP_RETENCION_DIAS:-14}"
if [[ ! "$RETENCION_DIAS" =~ ^[0-9]+$ ]]; then
  echo "ERROR: ESME_BACKUP_RETENCION_DIAS debe ser entero positivo" >&2
  exit 1
fi

if [[ -L "$KEY_FILE" || ! -f "$KEY_FILE" ]]; then
  echo "ERROR: ESME_BACKUP_KEY_FILE debe ser un archivo regular (no enlace simbólico)" >&2
  exit 1
fi
if [[ -L "$ORIGEN" || ! -d "$ORIGEN" ]]; then
  echo "ERROR: ORIGEN debe ser un directorio real (no enlace simbólico)" >&2
  exit 1
fi
if [[ -L "$DESTINO" ]]; then
  echo "ERROR: DESTINO no puede ser un enlace simbólico" >&2
  exit 1
fi
MODO="$(stat -c '%a' "$KEY_FILE")"
if [[ "$MODO" != "600" && "$MODO" != "400" ]]; then
  echo "ERROR: ESME_BACKUP_KEY_FILE requiere permisos 600 o 400 (actual: $MODO)" >&2
  exit 1
fi

mkdir -p "$DESTINO"
if [[ -L "$DESTINO" ]]; then
  echo "ERROR: DESTINO no puede ser un enlace simbólico" >&2
  exit 1
fi

REAL_ORIG="$(realpath "$ORIGEN")"
REAL_DEST="$(realpath "$DESTINO")"
TAR_EXCLUDES=(--exclude='.cerebro.lock' --exclude='*.sock')
# Evitar bomba recursiva si DESTINO reside dentro de ORIGEN
if [[ "$REAL_DEST" == "$REAL_ORIG" ]]; then
  echo "ERROR: DESTINO no puede ser igual a ORIGEN" >&2
  exit 1
elif [[ "$REAL_DEST" == "$REAL_ORIG/"* ]]; then
  REL_DEST="\${REAL_DEST#"$REAL_ORIG/"}"
  TAR_EXCLUDES+=(--exclude="./$REL_DEST" --exclude="$REL_DEST")
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SALIDA="$DESTINO/esme-faro-$STAMP.tar.gz.enc"
TMP_SALIDA="$DESTINO/.esme-faro-$STAMP.$$.tmp"
TMP_SHA="$DESTINO/.esme-faro-$STAMP.$$.sha256.tmp"
trap 'rm -f "$TMP_SALIDA" "$TMP_SHA"' EXIT

tar "\${TAR_EXCLUDES[@]}" -C "$ORIGEN" -czf - . \\
  | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$KEY_FILE" -out "$TMP_SALIDA"

chmod 600 "$TMP_SALIDA"
sha256sum "$TMP_SALIDA" | sed "s|$TMP_SALIDA|$SALIDA|" > "$TMP_SHA"
chmod 600 "$TMP_SHA"
mv -f "$TMP_SALIDA" "$SALIDA"
mv -f "$TMP_SHA" "$SALIDA.sha256"
trap - EXIT

# Rotación segura acotada a archivos de respaldo propios
find "$DESTINO" -maxdepth 1 -type f \\( -name 'esme-faro-*.tar.gz.enc' -o -name 'esme-faro-*.tar.gz.enc.sha256' \\) -mtime "+$RETENCION_DIAS" -delete
echo "OK: respaldo cifrado creado en $SALIDA"
`;

  const relevoJson = `${JSON.stringify(
    {
      version: 1,
      estrategia: "enfriamiento-exponencial-con-relevo",
      permitirGastoAutomatico: false,
      codigosSaturacion: [429, 502, 503, 529],
      enfriamientoBaseMs: 15_000,
      enfriamientoMaxMs: 300_000,
      timeoutPeticionMs: 60_000,
      reintentarPrimarioAlRecuperar: true,
      escaleraProveedores: proveedores,
    },
    null,
    2,
  )}\n`;

  const archivos = {
    "esme-faro.service": serviceUnit,
    Caddyfile: caddyfile,
    "backup-cifrado-faro.sh": backupScript,
    "relevo-proveedores.json": relevoJson,
  } as const;

  const huellaPaqueteSha256 = sha256(JSON.stringify(archivos));
  const paquete: PaqueteFaro24x7 = {
    version: 1,
    dominio,
    puerto,
    usuarioSistema: usuario,
    memoriaMaxMB,
    archivos,
    huellaPaqueteSha256,
  };

  const aud = auditarPaqueteFaro(paquete);
  if (!aud.valido) {
    throw new Error(`paquete Faro rechazado por auto-auditoría de seguridad: ${aud.errores.join("; ")}`);
  }
  return paquete;
}

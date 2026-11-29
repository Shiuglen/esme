#!/usr/bin/env node
// CLI criptográfico soberano para generar llaves Ed25519 y publicar releases firmados de Esme (`esme-publicar-release`).
// Garantías fail-closed (0 deps npm externas):
//  - `--generar-llaves <dir>`: crea par Ed25519 con `clave-privada.pem` (0600) y `clave-publica.pem` (0644) vía O_NOFOLLOW + fsync + rename.
//  - `--origen <dir|tarball> --version <semver> --notas <texto> --llave-privada <pem> --salida-dir <dir>`:
//      empaqueta con `tar` sin shell (o copia tarball regular), firma `manifiesto.json` con `firmarManifiestoRelease`
//      de `src/equipo/canal-actualizaciones.ts`, auto-verifica con `verificarManifiestoRelease` y emite
//      `paquete.tar.gz`, `manifiesto.json` y `clave-publica.pem` 100 % verificables por `bin/esme-actualizar.mjs`.
//  - Jamás imprime llaves privadas ni secretos en stdout/stderr; bloquea `mente_v2`, `~/rea`, `.ssh`, symlinks y rutas de sistema.
import { execFileSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { register } from "tsx/esm/api";

register();

const {
  FORMATO_MANIFIESTO_RELEASE,
  MAX_BYTES_PAQUETE_RELEASE,
  firmarManifiestoRelease,
  generarParLlavesReleaseEd25519,
  verificarManifiestoRelease,
} = await import("../src/equipo/canal-actualizaciones.ts");

const AYUDA = `Uso: esme-publicar-release.mjs [opciones]
  --generar-llaves <dir>  Genera un par Ed25519 (clave-privada.pem 0600 + clave-publica.pem 0644) en <dir>.
  --origen <ruta>         Directorio fuente a empaquetar en tar.gz o archivo tarball existente.
  --version <semver>      Versión semver estricta del release (ej. 3.16.0).
  --notas <texto>         Notas legibles del release (2..1000 caracteres sin controles).
  --canal <canal>         Canal de publicación: "empresa-estable" (defecto) o "frontera".
  --llave-privada <pem>   Archivo PEM PKCS#8 Ed25519 para firmar el manifiesto.
  --key-id <id>           Identificador opcional de llave (por defecto: rel-<sha256(pub)[0..12]>).
  --salida-dir <dir>      Directorio destino donde se emiten paquete.tar.gz, manifiesto.json y clave-publica.pem.
  --ayuda                 Muestra esta ayuda.`;

const SEGMENTOS_PROHIBIDOS = new Set([
  "mente_v2",
  ".ssh",
  ".gnupg",
  ".aws",
  ".git",
  ".claude",
  ".kube",
  ".docker",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  "rea",
  "claves.env",
  "credentials.json",
  "id_rsa",
  "id_ed25519",
]);

const RAICES_SISTEMA = new Set([
  "/",
  "/etc",
  "/usr",
  "/var",
  "/var/tmp",
  "/bin",
  "/sbin",
  "/lib",
  "/lib64",
  "/proc",
  "/sys",
  "/dev",
  "/boot",
  "/root",
  "/run",
  "/opt",
  "/srv",
  "/home",
  "/tmp",
]);

const PREFIJOS_SISTEMA_PROHIBIDOS = [
  "/etc/",
  "/usr/",
  "/proc/",
  "/sys/",
  "/dev/",
  "/boot/",
  "/root/",
  "/bin/",
  "/sbin/",
  "/lib/",
  "/lib64/",
  "/run/",
  "/opt/",
  "/srv/",
  "/var/lib/",
  "/var/log/",
  "/var/run/",
];

const RE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RE_KEY_ID = /^[a-z0-9][a-z0-9._:-]{1,63}$/i;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const RE_ARCHIVO_SECRETO_ORIGEN =
  /^(?:\.env(?:\.[^/]+)?|[^/]+\.env|[^/]+\.(?:pem|key|p12|pfx|secret)|\.credentials[^/]*|.*secrets.*\.json|sesion\.json)$/i;

function sha256Hex(datos) {
  return createHash("sha256").update(datos).digest("hex");
}

function redactarMensajeError(texto) {
  return String(texto ?? "error")
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, "[CLAVE_PRIVADA_REDACTADA]")
    .replace(/\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g, "[SECRETO_REDACTADO]")
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_-]{8,}\b/g, "[SECRETO_REDACTADO]")
    .replace(/\bya29\.[A-Za-z0-9._-]{16,}\b/g, "[SECRETO_REDACTADO]")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, "[SECRETO_REDACTADO]");
}

function validarRutaSegura(rutaCruda, etiqueta) {
  if (typeof rutaCruda !== "string" || !rutaCruda.trim() || RE_CONTROL.test(rutaCruda)) {
    throw new Error(`${etiqueta} inválido`);
  }
  const cruda = rutaCruda.trim();
  const segmentosCrudos = cruda.split(/[\\/]+/);
  if (segmentosCrudos.includes("..")) {
    throw new Error(`${etiqueta} contiene recorrido de directorios (..): prohibido`);
  }
  const abs = path.resolve(cruda);
  const absLower = abs.toLowerCase();
  const homeUsuario = path.resolve(os.homedir());
  if (RAICES_SISTEMA.has(abs) || abs === homeUsuario) {
    throw new Error(`${etiqueta} apunta a directorio de sistema o raíz prohibido: ${abs}`);
  }
  for (const pref of PREFIJOS_SISTEMA_PROHIBIDOS) {
    if (absLower.startsWith(pref)) {
      throw new Error(`${etiqueta} apunta a subruta de sistema prohibida (${pref}): ${abs}`);
    }
  }
  // Bloqueo explícito de ~/.config/Esme/mente (y cualquier variante .config/esme/mente)
  const menteConfigHome = path.resolve(homeUsuario, ".config", "Esme", "mente").toLowerCase();
  if (
    absLower === menteConfigHome ||
    absLower.startsWith(`${menteConfigHome}/`) ||
    /(?:^|\/)\.config\/esme\/mente(?:\/|$)/.test(absLower)
  ) {
    throw new Error(`${etiqueta} apunta al almacén protegido de Mente Viva (.config/Esme/mente): ${abs}`);
  }
  for (const seg of abs.split(path.sep).filter(Boolean).map((s) => s.toLowerCase())) {
    if (SEGMENTOS_PROHIBIDOS.has(seg)) {
      throw new Error(`${etiqueta} apunta a ruta protegida (${seg}): ${abs}`);
    }
  }
  if (etiqueta === "--origen" && RE_ARCHIVO_SECRETO_ORIGEN.test(path.basename(abs))) {
    throw new Error(`${etiqueta} apunta a un archivo sensible/secreto prohibido: ${abs}`);
  }
  // Comprueba que ningún componente existente en la ruta sea symlink
  const partes = abs.split(path.sep).filter(Boolean);
  let cursor = path.sep;
  for (const parte of partes) {
    cursor = path.join(cursor, parte);
    try {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) {
        throw new Error(`${etiqueta} atraviesa un enlace simbólico prohibido: ${cursor}`);
      }
    } catch (err) {
      if (err && typeof err === "object" && err.code === "ENOENT") {
        break;
      }
      throw err;
    }
  }
  return abs;
}

function asegurarDirectorioSeguro(rutaCruda, etiqueta, modo = 0o700) {
  const abs = validarRutaSegura(rutaCruda, etiqueta);
  mkdirSync(abs, { recursive: true, mode: modo });
  const real = realpathSync(abs);
  if (real !== abs) {
    throw new Error(`${etiqueta} resolvió a una ruta inesperada (posible symlink): ${abs}`);
  }
  const st = lstatSync(real);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`${etiqueta} no es un directorio regular: ${real}`);
  }
  return real;
}

function leerArchivoSeguroNoFollow(rutaCruda, maxBytes, etiqueta) {
  const abs = validarRutaSegura(rutaCruda, etiqueta);
  const fd = openSync(abs, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new Error(`${etiqueta} no es un archivo regular: ${abs}`);
    }
    if (st.size < 1) {
      throw new Error(`${etiqueta} está vacío: ${abs}`);
    }
    if (st.size > maxBytes) {
      throw new Error(`${etiqueta} excede el límite de ${maxBytes} bytes: ${abs}`);
    }
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function escribirAtomicoNoFollow(rutaFinal, datos, modo) {
  const dir = path.dirname(rutaFinal);
  const dirReal = asegurarDirectorioSeguro(dir, "directorio destino", 0o700);
  const destino = path.join(dirReal, path.basename(rutaFinal));
  try {
    const st = lstatSync(destino);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`destino es symlink o no regular: ${destino}`);
    }
  } catch (err) {
    if (!err || typeof err !== "object" || err.code !== "ENOENT") {
      throw err;
    }
  }

  const tmp = path.join(dirReal, `.esme-rel-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  const buf = typeof datos === "string" ? Buffer.from(datos, "utf8") : Buffer.from(datos);
  let fd;
  try {
    fd = openSync(tmp, flags, modo);
    fchmodSync(fd, modo);
    writeSync(fd, buf, 0, buf.byteLength);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, destino);
    return destino;
  } catch (err) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignorar */
      }
    }
    try {
      unlinkSync(tmp);
    } catch {
      /* ignorar */
    }
    throw err;
  }
}

function empaquetarOrigenTarGz(origenAbs, salidaDirReal) {
  const st = lstatSync(origenAbs);
  if (st.isSymbolicLink()) {
    throw new Error(`--origen no puede ser un enlace simbólico: ${origenAbs}`);
  }
  if (st.isFile()) {
    const bytes = leerArchivoSeguroNoFollow(origenAbs, MAX_BYTES_PAQUETE_RELEASE, "--origen");
    const rutaFinal = escribirAtomicoNoFollow(path.join(salidaDirReal, "paquete.tar.gz"), bytes, 0o644);
    return { rutaPaquete: rutaFinal, paqueteBytes: bytes, empaquetadoDesde: "archivo" };
  }
  if (!st.isDirectory()) {
    throw new Error(`--origen debe ser un directorio o archivo regular: ${origenAbs}`);
  }
  const origenReal = realpathSync(origenAbs);
  if (origenReal !== origenAbs) {
    throw new Error(`--origen resolvió fuera de la ruta esperada: ${origenAbs}`);
  }

  const tmpTar = path.join(salidaDirReal, `.esme-pkg-${process.pid}-${randomBytes(6).toString("hex")}.tar.gz`);
  try {
    // Ejecución directa de `tar` sin shell (`execFileSync`), sin seguir symlinks y excluyendo
    // estrictamente cualquier secreto/credencial/almacén privado (preservando `src/aislamiento/secretos.ts`).
    execFileSync(
      "tar",
      [
        "-czf",
        tmpTar,
        "--exclude=.git",
        "--exclude=node_modules",
        "--exclude=*.pem",
        "--exclude=*.key",
        "--exclude=*.p12",
        "--exclude=*.pfx",
        "--exclude=*.secret",
        "--exclude=claves.env",
        "--exclude=.env",
        "--exclude=.env.*",
        "--exclude=*.env",
        "--exclude=*secrets*.json",
        "--exclude=.credentials*",
        "--exclude=credentials.json",
        "--exclude=sesion.json",
        "--exclude=mente_v2",
        "--exclude=id_rsa",
        "--exclude=id_ed25519",
        "--exclude=.ssh",
        "--exclude=.gnupg",
        "--exclude=.aws",
        "--exclude=.npmrc",
        "--exclude=.netrc",
        "--exclude=.git-credentials",
        "--owner=0",
        "--group=0",
        "--numeric-owner",
        "-C",
        origenReal,
        ".",
      ],
      { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 4 * 1024 * 1024 },
    );
    const bytes = leerArchivoSeguroNoFollow(tmpTar, MAX_BYTES_PAQUETE_RELEASE, "paquete.tar.gz generado");
    const rutaFinal = escribirAtomicoNoFollow(path.join(salidaDirReal, "paquete.tar.gz"), bytes, 0o644);
    return { rutaPaquete: rutaFinal, paqueteBytes: bytes, empaquetadoDesde: "directorio" };
  } finally {
    try {
      unlinkSync(tmpTar);
    } catch {
      /* ignorar */
    }
  }
}

function cargarParLlavesDesdePrivada(rutaPrivada, keyIdSolicitado) {
  const pemPrivada = leerArchivoSeguroNoFollow(rutaPrivada, 16 * 1024, "--llave-privada").toString("utf8");
  const privKey = createPrivateKey(pemPrivada);
  if (privKey.asymmetricKeyType !== "ed25519") {
    throw new Error(`la llave privada debe ser Ed25519 (detectado: ${String(privKey.asymmetricKeyType)})`);
  }
  const clavePublicaPem = createPublicKey(privKey).export({ type: "spki", format: "pem" }).toString();
  const keyIdDerivado = `rel-${sha256Hex(clavePublicaPem).slice(0, 12)}`;
  const keyId = keyIdSolicitado ? keyIdSolicitado.trim() : keyIdDerivado;
  if (!RE_KEY_ID.test(keyId)) {
    throw new Error(`--key-id inválido: ${keyId}`);
  }
  return {
    keyId,
    clavePublicaPem,
    clavePrivadaPem: pemPrivada,
  };
}

async function ejecutar(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      "generar-llaves": { type: "string" },
      origen: { type: "string" },
      version: { type: "string" },
      notas: { type: "string" },
      canal: { type: "string" },
      "llave-privada": { type: "string" },
      "key-id": { type: "string" },
      "salida-dir": { type: "string" },
      ayuda: { type: "boolean", default: false },
    },
  });

  if (values.ayuda) {
    process.stdout.write(`${AYUDA}\n`);
    return 0;
  }

  let parGenerado = null;
  let infoLlavesGeneradas = null;

  if (values["generar-llaves"]) {
    const dirLlaves = asegurarDirectorioSeguro(values["generar-llaves"], "--generar-llaves", 0o700);
    parGenerado = generarParLlavesReleaseEd25519();
    const rutaClavePrivada = escribirAtomicoNoFollow(path.join(dirLlaves, "clave-privada.pem"), parGenerado.clavePrivadaPem, 0o600);
    const rutaClavePublica = escribirAtomicoNoFollow(path.join(dirLlaves, "clave-publica.pem"), parGenerado.clavePublicaPem, 0o644);
    escribirAtomicoNoFollow(path.join(dirLlaves, "key-id.txt"), `${parGenerado.keyId}\n`, 0o644);
    infoLlavesGeneradas = {
      keyId: parGenerado.keyId,
      rutaClavePrivada,
      rutaClavePublica,
      sha256ClavePublica: sha256Hex(parGenerado.clavePublicaPem),
    };
    if (!values.origen && !values["salida-dir"]) {
      process.stdout.write(
        `${JSON.stringify({ ok: true, accion: "generar-llaves", ...infoLlavesGeneradas }, null, 2)}\n`,
      );
      return 0;
    }
  }

  if (!values.origen || !values.version || !values.notas || !values["salida-dir"]) {
    process.stderr.write(
      "[esme-publicar-release] error: para publicar exige --origen, --version, --notas, --salida-dir y --llave-privada (o --generar-llaves).\n",
    );
    return 2;
  }

  const version = values.version.trim();
  if (!RE_SEMVER.test(version)) {
    process.stderr.write(`[esme-publicar-release] error: --version semver inválida: ${version}\n`);
    return 2;
  }
  const notas = redactarMensajeError(values.notas.trim());
  if (notas.length < 2 || notas.length > 1000 || RE_CONTROL.test(notas)) {
    process.stderr.write("[esme-publicar-release] error: --notas debe tener entre 2 y 1000 caracteres sin controles.\n");
    return 2;
  }
  const canal =
    values.canal === undefined
      ? "empresa-estable"
      : values.canal === "empresa-estable" || values.canal === "frontera"
        ? values.canal
        : null;
  if (!canal) {
    process.stderr.write('[esme-publicar-release] error: --canal debe ser "empresa-estable" o "frontera".\n');
    return 2;
  }

  let parLlaves;
  if (values["llave-privada"]) {
    parLlaves = cargarParLlavesDesdePrivada(values["llave-privada"], values["key-id"]);
  } else if (parGenerado) {
    parLlaves = parGenerado;
  } else {
    process.stderr.write("[esme-publicar-release] error: indica --llave-privada <pem> o --generar-llaves <dir>.\n");
    return 2;
  }

  const origenAbs = validarRutaSegura(values.origen, "--origen");
  const salidaDirReal = asegurarDirectorioSeguro(values["salida-dir"], "--salida-dir", 0o700);
  const { rutaPaquete, paqueteBytes, empaquetadoDesde } = empaquetarOrigenTarGz(origenAbs, salidaDirReal);
  const sha256Paquete = sha256Hex(paqueteBytes);

  const sinFirma = {
    formato: FORMATO_MANIFIESTO_RELEASE,
    version,
    canal,
    notas,
    sha256Paquete,
    tamanoBytes: paqueteBytes.byteLength,
    publicadoEn: new Date().toISOString(),
    keyId: parLlaves.keyId,
  };
  const manifiestoFirmado = firmarManifiestoRelease(sinFirma, parLlaves);

  // Auto-verificación criptográfica obligatoria antes de escribir artefactos de salida
  const verif = verificarManifiestoRelease(
    manifiestoFirmado,
    new Map([[parLlaves.keyId, parLlaves.clavePublicaPem]]),
  );
  if (!verif.valido) {
    throw new Error(`auto-verificación Ed25519 fallida: ${verif.motivo}`);
  }

  const rutaManifiesto = escribirAtomicoNoFollow(
    path.join(salidaDirReal, "manifiesto.json"),
    `${JSON.stringify(manifiestoFirmado, null, 2)}\n`,
    0o644,
  );
  const rutaClavePublica = escribirAtomicoNoFollow(
    path.join(salidaDirReal, "clave-publica.pem"),
    parLlaves.clavePublicaPem,
    0o644,
  );

  // Salida estrictamente pública (jamás imprime clave privada)
  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        accion: "publicar-release",
        version: manifiestoFirmado.version,
        canal: manifiestoFirmado.canal,
        keyId: manifiestoFirmado.keyId,
        empaquetadoDesde,
        tamanoBytes: manifiestoFirmado.tamanoBytes,
        sha256Paquete: manifiestoFirmado.sha256Paquete,
        rutaPaquete,
        rutaManifiesto,
        rutaClavePublica,
        ...(infoLlavesGeneradas ? { llavesGeneradas: infoLlavesGeneradas } : {}),
      },
      null,
      2,
    )}\n`,
  );
  return 0;
}

try {
  process.exitCode = await ejecutar(process.argv.slice(2));
} catch (err) {
  const msg = redactarMensajeError(err instanceof Error ? err.message : String(err));
  process.stderr.write(`[esme-publicar-release] error: ${msg}\n`);
  process.exitCode = 1;
}

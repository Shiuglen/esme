#!/usr/bin/env node
// Instalador seguro de servidores MCP propios de Esme (`esme-navegador` y `esme-mhs`) en formato `mcpServers`.
// Garantías fail-closed:
//  - Valida `--objetivo <archivo.json>` contra rutas de sistema, `mente_v2`, `.ssh`, `~/rea`, traversal y symlinks (`O_NOFOLLOW`).
//  - Protege contra prototype pollution (`__proto__`, `constructor`, `prototype`) al parsear JSON existente.
//  - Conserva intactas TODAS las entradas previas y JAMÁS modifica ni imprime campos `env` existentes (0 fuga de secretos).
//  - Crea respaldo atómico `.bak` (`0600`, `O_NOFOLLOW`) si el archivo existe y escribe el destino atómicamente (`0600` + `fsync` + `rename`).
import { randomBytes } from "node:crypto";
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
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const CONTROLES_RUTA = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const PREFIJOS_SISTEMA = ["/etc", "/usr", "/bin", "/sbin", "/lib", "/lib64", "/boot", "/proc", "/sys", "/dev", "/root", "/run"];
const SEGMENTOS_PROHIBIDOS = new Set(["mente_v2", ".ssh", ".gnupg", ".aws", ".git", "rea", "claves.env"]);
const MAX_BYTES_CONFIG = 2 * 1024 * 1024; // 2 MiB

const AYUDA = `Uso: esme-instalar-mcp.mjs --objetivo <archivo.json> [opciones]
  --objetivo <ruta.json>  Archivo JSON de configuración MCP donde registrar \`mcpServers\` (obligatorio).
  --incluir-mhs           Registra además el servidor MCP de hardware \`esme-mhs\` (\`bin/esme-mhs-mcp.mjs\`).
  --dry-run               Muestra el plan saneado (sin campos \`env\`) sin modificar archivos en disco.
  --ayuda                 Muestra esta ayuda.`;

function tienePrototipoProfundo(val, prof = 0, vistos = new WeakSet()) {
  if (prof > 32 || !val || typeof val !== "object") return false;
  if (vistos.has(val)) return false;
  vistos.add(val);
  try {
    if (Array.isArray(val)) return val.some((x) => tienePrototipoProfundo(x, prof + 1, vistos));
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) return true;
    for (const k of Object.getOwnPropertyNames(val)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
      if (tienePrototipoProfundo(val[k], prof + 1, vistos)) return true;
    }
    return false;
  } finally {
    vistos.delete(val);
  }
}

function validarRutaObjetivoSegura(rutaCruda) {
  if (typeof rutaCruda !== "string" || !rutaCruda.trim() || CONTROLES_RUTA.test(rutaCruda)) {
    throw new Error("ruta --objetivo vacía o con caracteres de control prohibidos");
  }
  if (rutaCruda.includes("..")) {
    throw new Error("ruta --objetivo no puede contener traversal (..)");
  }
  const home = path.resolve(homedir());
  const raw = rutaCruda.trim();
  const expandida = raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw;
  const absoluta = path.resolve(expandida);
  if (!absoluta.endsWith(".json")) {
    throw new Error("ruta --objetivo debe terminar en .json");
  }
  if (absoluta === "/" || absoluta === "/tmp" || absoluta === home) {
    throw new Error(`ruta --objetivo prohibida: ${absoluta}`);
  }
  for (const pref of PREFIJOS_SISTEMA) {
    if (absoluta === pref || absoluta.startsWith(`${pref}${path.sep}`)) {
      throw new Error(`ruta --objetivo en directorio de sistema prohibido: ${pref}`);
    }
  }
  const segs = absoluta.split(path.sep).filter(Boolean).map((s) => s.toLowerCase());
  for (const seg of segs) {
    if (SEGMENTOS_PROHIBIDOS.has(seg)) {
      throw new Error(`ruta --objetivo contiene segmento prohibido: ${seg}`);
    }
  }

  // Verificar ancestros existentes sin enlaces simbólicos
  const dirPadre = path.dirname(absoluta);
  const partes = dirPadre.split(path.sep).filter(Boolean);
  let cursor = path.sep;
  for (const parte of partes) {
    cursor = path.join(cursor, parte);
    try {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico prohibido en ancestro de --objetivo: ${cursor}`);
      }
      if (!st.isDirectory()) {
        throw new Error(`ancestro no es directorio: ${cursor}`);
      }
    } catch (err) {
      if (err && err.code === "ENOENT") break;
      throw err;
    }
  }

  // Verificar archivo destino (si existe) sin enlaces simbólicos
  try {
    const stDest = lstatSync(absoluta);
    if (stDest.isSymbolicLink() || !stDest.isFile()) {
      throw new Error(`destino --objetivo es symlink o no es archivo regular: ${absoluta}`);
    }
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }

  return absoluta;
}

function leerJsonSeguroNoFollow(ruta) {
  let fd;
  try {
    fd = openSync(ruta, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  } catch (err) {
    if (err && err.code === "ENOENT") return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`el archivo destino no es regular: ${ruta}`);
    if (st.size > MAX_BYTES_CONFIG) throw new Error(`el archivo destino excede ${MAX_BYTES_CONFIG} bytes`);
    const raw = readFileSync(fd, "utf8");
    if (!raw.trim()) return { parsed: {}, rawOriginal: raw };
    if (/"(?:__proto__|constructor|prototype)"\s*:/.test(raw)) {
      throw new Error("claves de prototipo prohibidas en configuración JSON existente");
    }
    let protoDetectado = false;
    const parsed = JSON.parse(raw, (k, v) => {
      if (CLAVES_PROTOTIPO.has(k)) protoDetectado = true;
      return v;
    });
    if (protoDetectado || !parsed || typeof parsed !== "object" || Array.isArray(parsed) || tienePrototipoProfundo(parsed)) {
      throw new Error("configuración JSON existente inválida o con prototipos prohibidos");
    }
    return { parsed, rawOriginal: raw };
  } finally {
    closeSync(fd);
  }
}

function escribirAtomico0600(rutaFinal, contenido) {
  const dir = path.dirname(rutaFinal);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirReal = realpathSync(dir);
  if (dirReal !== path.resolve(dir)) {
    throw new Error(`el directorio padre resolvió a una ruta inesperada (posible symlink): ${dir}`);
  }
  const tmp = path.join(dirReal, `.esme-mcp-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  let fd;
  try {
    fd = openSync(tmp, flags, 0o600);
    fchmodSync(fd, 0o600);
    writeSync(fd, contenido, 0, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, rutaFinal);
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignorar */ }
    }
    try { unlinkSync(tmp); } catch { /* ignorar */ }
    throw err;
  }
}

const CLAVES_SENSIBLES_RESUMEN = new Set([
  "env",
  "headers",
  "auth",
  "authorization",
  "credentials",
  "secrets",
  "tokens",
]);
const RE_SECRETOS_SALIDA_MCP = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
  /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/gi,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{8,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}\b/g,
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{6,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bnpm_[A-Za-z0-9_]{8,}\b/g,
  /\bhf_[A-Za-z0-9_]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g,
];
const RE_FLAG_SECRETO_ARG = /^(?:--?(?:api[-_]?key|token|secret|password|passwd|auth|bearer|key|credential|cookie))(?:=(.*))?$/i;

function redactarTextoSalidaMcp(texto) {
  let limpio = String(texto ?? "");
  for (const re of RE_SECRETOS_SALIDA_MCP) {
    limpio = limpio.replace(re, (_m, g1) =>
      typeof g1 === "string" && g1.includes("://") ? `${g1}[CRED_REDACTADA]@` : "[SECRETO_REDACTADO]",
    );
  }
  return limpio;
}

function redactarArgsSalidaMcp(args) {
  const out = [];
  let ocultarSiguiente = false;
  for (const item of args) {
    if (ocultarSiguiente) {
      out.push("[SECRETO_REDACTADO]");
      ocultarSiguiente = false;
      continue;
    }
    if (typeof item !== "string") {
      out.push(redactarValorSalidaMcp(item));
      continue;
    }
    const mFlag = RE_FLAG_SECRETO_ARG.exec(item.trim());
    if (mFlag) {
      if (mFlag[1] !== undefined) {
        const eqIdx = item.indexOf("=");
        out.push(`${item.slice(0, eqIdx + 1)}[SECRETO_REDACTADO]`);
      } else {
        out.push(item);
        ocultarSiguiente = true;
      }
      continue;
    }
    out.push(redactarTextoSalidaMcp(item));
  }
  return out;
}

function redactarValorSalidaMcp(valor, prof = 0) {
  if (prof > 16 || valor === null || valor === undefined) return valor;
  if (typeof valor === "string") return redactarTextoSalidaMcp(valor);
  if (typeof valor !== "object") return valor;
  if (Array.isArray(valor)) return valor.map((x) => redactarValorSalidaMcp(x, prof + 1));
  const out = {};
  for (const [k, v] of Object.entries(valor)) {
    if (CLAVES_SENSIBLES_RESUMEN.has(k.toLowerCase())) {
      out[k] = "[PRESERVADO_SIN_IMPRIMIR]";
    } else if (k === "args" && Array.isArray(v)) {
      out[k] = redactarArgsSalidaMcp(v);
    } else {
      out[k] = redactarValorSalidaMcp(v, prof + 1);
    }
  }
  return out;
}

function redactarResumenSinEnv(configObj) {
  const servers = configObj.mcpServers && typeof configObj.mcpServers === "object" ? configObj.mcpServers : {};
  const resumenServers = {};
  for (const [nombre, def] of Object.entries(servers)) {
    if (def && typeof def === "object" && !Array.isArray(def)) {
      resumenServers[nombre] = redactarValorSalidaMcp(def);
    } else {
      resumenServers[nombre] = redactarValorSalidaMcp(def);
    }
  }
  return {
    clavesRaiz: Object.keys(configObj),
    mcpServers: resumenServers,
  };
}

function ejecutar(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      objetivo: { type: "string" },
      "incluir-mhs": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      ayuda: { type: "boolean", default: false },
    },
  });

  if (values.ayuda) {
    process.stdout.write(`${AYUDA}\n`);
    return 0;
  }
  if (!values.objetivo) {
    process.stderr.write("[esme-instalar-mcp] error: --objetivo <archivo.json> es obligatorio.\n");
    return 2;
  }

  const rutaObjetivo = validarRutaObjetivoSegura(values.objetivo);
  const dirBin = path.dirname(fileURLToPath(import.meta.url));
  const binNavegador = path.resolve(dirBin, "esme-navegador-mcp.mjs");
  const binMhs = path.resolve(dirBin, "esme-mhs-mcp.mjs");

  const existente = leerJsonSeguroNoFollow(rutaObjetivo);
  const base = existente ? { ...existente.parsed } : {};
  const mcpPrevios =
    base.mcpServers && typeof base.mcpServers === "object" && !Array.isArray(base.mcpServers)
      ? { ...base.mcpServers }
      : {};

  // Preserva cualquier `env` previo si existía en la entrada, sin alterarlo ni imprimirlo
  const fusionarEntrada = (clave, binPath) => {
    const previa =
      mcpPrevios[clave] && typeof mcpPrevios[clave] === "object" && !Array.isArray(mcpPrevios[clave])
        ? mcpPrevios[clave]
        : {};
    const nueva = {
      ...previa,
      command: "node",
      args: [binPath],
    };
    return nueva;
  };

  mcpPrevios["esme-navegador"] = fusionarEntrada("esme-navegador", binNavegador);
  const registrados = ["esme-navegador"];
  if (values["incluir-mhs"]) {
    mcpPrevios["esme-mhs"] = fusionarEntrada("esme-mhs", binMhs);
    registrados.push("esme-mhs");
  }

  const resultante = { ...base, mcpServers: mcpPrevios };
  const jsonFinal = `${JSON.stringify(resultante, null, 2)}\n`;

  if (values["dry-run"]) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          dryRun: true,
          objetivo: rutaObjetivo,
          registrados,
          resumen: redactarResumenSinEnv(resultante),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  let rutaBackup = null;
  if (existente !== null) {
    // Reutiliza `rawOriginal` leído vía `O_NOFOLLOW` sin re-abrir `rutaObjetivo` (0 ventana TOCTOU)
    rutaBackup = `${rutaObjetivo}.bak`;
    // Verifica que .bak no sea symlink antes de reemplazarlo
    try {
      const stBak = lstatSync(rutaBackup);
      if (stBak.isSymbolicLink()) {
        throw new Error(`archivo de respaldo .bak es un symlink prohibido: ${rutaBackup}`);
      }
    } catch (err) {
      if (!err || err.code !== "ENOENT") throw err;
    }
    escribirAtomico0600(rutaBackup, existente.rawOriginal);
  }

  escribirAtomico0600(rutaObjetivo, jsonFinal);
  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        dryRun: false,
        objetivo: rutaObjetivo,
        backup: rutaBackup,
        permisos: "0600",
        registrados,
        resumen: redactarResumenSinEnv(resultante),
      },
      null,
      2,
    )}\n`,
  );
  return 0;
}

try {
  process.exitCode = ejecutar(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`[esme-instalar-mcp] error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}

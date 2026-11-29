// Invención I02 (Aeronáutica):
//  1. Caja Negra Forense FDR Inmutable (`CajaNegraVuelo` + `auditarIntegridadCajaNegra`):
//     append-only en disco (`O_NOFOLLOW`, `0600`, ancestros sin symlinks, tope de bytes), cadena SHA-256
//     (`hashAnterior` → `hashActual`), redacción estricta de secretos/PII en claves y valores.
//  2. Chequeo Pre-Vuelo (`ejecutarChequeoPreVuelo` + `verificarSelloPreVuelo`):
//     valida en <5 s copia aislada limpia, presupuesto finito positivo, ley de vuelo compatible,
//     vigencia criptográfica de mandatos Ed25519 (sin quemar nonce) y rollback disponible.
//  3. Votación Heterogénea *N-Version* 2-de-3 + Derecho de Veto CRM (`evaluarVotacionNVersionCRM`):
//     exige 3 asientos de 3 casas estrictamente distintas; cualquier violación de invariante reportada
//     por el verificador determinista o el asiento «copiloto» con evidencia anclada ejerce VETO DURO CRM
//     incluso frente a mayoría 2-a-1 de «capitanes».

import { createHash, timingSafeEqual } from "node:crypto";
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
  writeSync,
} from "node:fs";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  contieneClavePrototipo,
  redactarSecretosTextoEspacio,
  validarRutaSeguraEspacio,
} from "../espacio/proyectos.js";
import type {
  GestorMandatosEd25519,
  MandatoFirmadoEd25519,
  SolicitudConsumoMandato,
} from "../organismo/revisor-ciego-y-mandatos.js";
import type { LeyVueloAgentica } from "./leyes-vuelo.js";

const GENESIS_FDR = "0".repeat(64);
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const RE_INVISIBLES_AVIONICA = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const MAX_BYTES_FDR_DEFECTO = 5 * 1024 * 1024; // 5 MiB
const MIN_BYTES_FDR = 1024;
const PLAZO_MAX_PREVUELO_MS = 5_000;

const RE_CLAVE_SENSIBLE_FDR =
  /(?:pass(?:word|wd|phrase)?|secret(?:o)?|token|api[-_]?key|auth(?:orization)?|cookie|private[-_]?key|clave[-_]?privada|credencial(?:es)?|bearer|session[-_]?id|ssn|dni|nif|iban|tarjeta|cvv|pin[-_]?secreto)/i;

const RE_PII_EXTRA_FDR: readonly { readonly re: RegExp; readonly reemplazo: string }[] = [
  { re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, reemplazo: "[EMAIL-REDACTADO]" },
  { re: /\b(?:ES|DE|FR|GB|IT|NL|PT|BE|CH|AT|IE|SE|NO|DK|FI|PL|US)\d{2}[A-Z0-9]{10,30}\b/g, reemplazo: "[IBAN-REDACTADO]" },
  { re: /\b(?:\d{4}[\s-]){3}\d{1,7}\b/g, reemplazo: "[NUM-TARJETA-REDACTADO]" },
  { re: /(?:^|[\s:;,(])(\+\d{1,3}[\s.-]\d{2,4}[\s.-]\d{3,4}(?:[\s.-]\d{2,4})?)\b/g, reemplazo: " [TEL-REDACTADO]" },
  { re: /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, reemplazo: "$1[CRED-REDACTADA]@" },
];

const LEYES_VALIDAS_SET = new Set<string>(["normal-law", "alternate-law", "direct-law"]);
const ROLES_ASIENTO_SET = new Set<string>(["capitan", "copiloto", "auditor-independiente"]);
const CLAVES_PROTOTIPO_SET = new Set(["__proto__", "constructor", "prototype"]);
const RE_ISO_UTC_AVIONICA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

/** Inspecciona recursivamente propiedades propias (incluidas no enumerables) y símbolos para bloquear prototype pollution. */
export function tieneClavePrototipoEstricto(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): boolean {
  if (prof > 48 || valor === null || typeof valor !== "object") return false;
  if (contieneClavePrototipo(valor)) return true;
  if (vistos.has(valor)) return false;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.some((x) => tieneClavePrototipoEstricto(x, vistos, prof + 1));
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_SET.has(k)) return true;
      if (tieneClavePrototipoEstricto((valor as Record<string, unknown>)[k], vistos, prof + 1)) return true;
    }
    return false;
  } finally {
    vistos.delete(valor);
  }
}

const CLAVES_REGISTRO_FDR = new Set([
  "version",
  "seq",
  "en",
  "evento",
  "leyVuelo",
  "tareaId",
  "politicaActiva",
  "versionHerramientas",
  "hashesEntradasSalidas",
  "costeUSD",
  "detalles",
  "hashAnterior",
  "hashActual",
]);

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function compararShaTiempoConstante(a: string, b: string): boolean {
  if (!RE_SHA256_HEX.test(a) || !RE_SHA256_HEX.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Redacta secretos, credenciales y PII de una cadena tras limpiar invisibles/BiDi. */
export function redactarTextoFdr(texto: string): string {
  let out = redactarSecretosTextoEspacio(
    String(texto ?? "")
      .replace(RE_INVISIBLES_AVIONICA, "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " "),
  );
  for (const regla of RE_PII_EXTRA_FDR) {
    out = out.replace(regla.re, regla.reemplazo);
  }
  return out;
}

function contieneSecretoOPiiCrudo(texto: string): boolean {
  if (!texto) return false;
  const sinInv = texto.replace(RE_INVISIBLES_AVIONICA, "");
  if (redactarSecretosTextoEspacio(sinInv) !== sinInv) return true;
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(sinInv)) return true;
  if (/\b(?:ES|DE|FR|GB|IT|NL|PT|BE|CH|AT|IE|SE|NO|DK|FI|PL|US)\d{2}[A-Z0-9]{10,30}\b/.test(sinInv)) return true;
  if (/\b(?:\d{4}[\s-]){3}\d{1,7}\b/.test(sinInv)) return true;
  if (/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/i.test(sinInv)) return true;
  if (/BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY/i.test(sinInv)) return true;
  return false;
}

const PLACEHOLDERS_REDACTADOS_FDR = new Set([
  "[REDACTADO-FDR]",
  "[REDACTADO]",
  "[EMAIL-REDACTADO]",
  "[IBAN-REDACTADO]",
  "[NUM-TARJETA-REDACTADO]",
  "[TEL-REDACTADO]",
  "[CRED-REDACTADA]",
]);

function auditarSinSecretosEnObjetoFdr(valor: unknown, prof = 0): boolean {
  if (prof > 16 || valor === null || valor === undefined) return false;
  if (typeof valor === "string") {
    if (PLACEHOLDERS_REDACTADOS_FDR.has(valor)) return false;
    return contieneSecretoOPiiCrudo(valor);
  }
  if (typeof valor !== "object") return false;
  if (Array.isArray(valor)) {
    return valor.some((x) => auditarSinSecretosEnObjetoFdr(x, prof + 1));
  }
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    if (contieneSecretoOPiiCrudo(k)) return true;
    if (RE_CLAVE_SENSIBLE_FDR.test(k) && v !== "[REDACTADO-FDR]") return true;
    if (auditarSinSecretosEnObjetoFdr(v, prof + 1)) return true;
  }
  return false;
}
export function sanearParaFdr(valor: unknown, vistos: WeakSet<object> = new WeakSet(), profundidad = 0): unknown {
  if (profundidad > 12) return "[PROFUNDIDAD-MAX-FDR]";
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "boolean") return valor;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor === "string") return redactarTextoFdr(valor).slice(0, 1000);
  if (typeof valor !== "object") return redactarTextoFdr(String(valor)).slice(0, 200);
  if (vistos.has(valor)) return "[CICLO-FDR]";
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.slice(0, 64).map((x) => sanearParaFdr(x, vistos, profundidad + 1));
    }
    const obj = valor as Record<string, unknown>;
    const res: Record<string, unknown> = {};
    for (const k of Object.keys(obj).slice(0, 64)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const claveLimpia = redactarTextoFdr(k).slice(0, 120);
      if (RE_CLAVE_SENSIBLE_FDR.test(k) || RE_CLAVE_SENSIBLE_FDR.test(claveLimpia)) {
        res[claveLimpia] = "[REDACTADO-FDR]";
      } else {
        res[claveLimpia] = sanearParaFdr(obj[k], vistos, profundidad + 1);
      }
    }
    return res;
  } finally {
    vistos.delete(valor);
  }
}

function verificarAncestrosSinSymlinks(rutaAbs: string): void {
  const resuelta = path.resolve(rutaAbs);
  const { root } = path.parse(resuelta);
  const segs = resuelta.slice(root.length).split(path.sep).filter(Boolean);
  let actual = root;
  for (const seg of segs) {
    actual = path.join(actual, seg);
    let st;
    try {
      st = lstatSync(actual);
    } catch {
      break;
    }
    if (st.isSymbolicLink()) {
      throw new Error(`enlace simbólico prohibido en ruta o ancestro FDR: ${actual}`);
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Caja Negra Forense FDR Inmutable (`CajaNegraVuelo` + `auditarIntegridadCajaNegra`)
// ═════════════════════════════════════════════════════════════════════════════

export interface EntradaEventoFdr {
  readonly evento: string;
  readonly leyVuelo: LeyVueloAgentica;
  readonly tareaId: string;
  readonly politicaActiva: string;
  readonly versionHerramientas: Readonly<Record<string, string>>;
  readonly hashesEntradasSalidas: {
    readonly entradaSha256: string;
    readonly salidaSha256?: string;
  };
  readonly costeUSD: number;
  readonly detalles?: Readonly<Record<string, unknown>>;
}

export interface RegistroCajaNegraFdr {
  readonly version: 1;
  readonly seq: number;
  readonly en: string;
  readonly evento: string;
  readonly leyVuelo: LeyVueloAgentica;
  readonly tareaId: string;
  readonly politicaActiva: string;
  readonly versionHerramientas: Readonly<Record<string, string>>;
  readonly hashesEntradasSalidas: {
    readonly entradaSha256: string;
    readonly salidaSha256?: string;
  };
  readonly costeUSD: number;
  readonly detalles: Readonly<Record<string, unknown>>;
  readonly hashAnterior: string;
  readonly hashActual: string;
}

export interface OpcionesCajaNegraVuelo {
  readonly rutaArchivo: string;
  readonly maxBytesArchivo?: number;
  readonly home?: string;
  readonly ahora?: () => Date;
}

export interface ResultadoAuditoriaFdr {
  readonly integra: boolean;
  readonly totalRegistros: number;
  readonly ultimoSeq: number;
  readonly ultimoHash: string;
  readonly errores: readonly string[];
}

/** Audita en disco la cadena completa SHA-256 de una Caja Negra FDR (detecta manipulación de 1 bit, inserción, truncado, symlink, permisos o fuga de secretos). */
export function auditarIntegridadCajaNegra(
  rutaArchivo: string,
  opciones: {
    readonly home?: string;
    readonly seqEsperado?: number;
    readonly hashFinalEsperado?: string;
  } = {},
): ResultadoAuditoriaFdr {
  const errores: string[] = [];
  const vr = validarRutaSeguraEspacio(rutaArchivo, {
    ...(opciones.home ? { home: opciones.home } : {}),
    exigirSinSymlinks: true,
  });
  if (!vr.ok) {
    return { integra: false, totalRegistros: 0, ultimoSeq: 0, ultimoHash: GENESIS_FDR, errores: [vr.motivo] };
  }
  const rutaAbs = vr.rutaReal;
  try {
    verificarAncestrosSinSymlinks(rutaAbs);
  } catch (err) {
    return { integra: false, totalRegistros: 0, ultimoSeq: 0, ultimoHash: GENESIS_FDR, errores: [(err as Error).message] };
  }

  let contenido: string;
  let fd: number | null = null;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    fd = openSync(rutaAbs, flags);
    const st = fstatSync(fd);
    if (!st.isFile()) {
      return {
        integra: false,
        totalRegistros: 0,
        ultimoSeq: 0,
        ultimoHash: GENESIS_FDR,
        errores: ["la Caja Negra FDR no es un archivo regular"],
      };
    }
    if ((st.mode & 0o077) !== 0) {
      errores.push(`permisos inseguros en Caja Negra FDR: 0${(st.mode & 0o777).toString(8)} (exige 0600)`);
    }
    contenido = readFileSync(fd, "utf8");
  } catch (err) {
    return {
      integra: false,
      totalRegistros: 0,
      ultimoSeq: 0,
      ultimoHash: GENESIS_FDR,
      errores: [`error leyendo Caja Negra FDR: ${(err as Error).message}`],
    };
  } finally {
    if (fd !== null) closeSync(fd);
  }

  if (contenido.length === 0) {
    if (opciones.seqEsperado && opciones.seqEsperado > 0) {
      errores.push(`Caja Negra truncada: esperaba seq=${opciones.seqEsperado}, encontró archivo vacío`);
    }
    if (opciones.hashFinalEsperado && !compararShaTiempoConstante(GENESIS_FDR, opciones.hashFinalEsperado)) {
      errores.push("hashFinalEsperado no coincide con archivo FDR vacío");
    }
    return { integra: errores.length === 0, totalRegistros: 0, ultimoSeq: 0, ultimoHash: GENESIS_FDR, errores };
  }

  if (!contenido.endsWith("\n")) {
    errores.push("Caja Negra FDR truncada: falta salto de línea final (posible escritura parcial o recorte)");
  }

  const lineas = contenido.split("\n");
  if (lineas.at(-1) === "") lineas.pop();

  let hashEsperadoPrevio = GENESIS_FDR;
  let seqEsperado = 1;

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i]!;
    if (linea.trim().length === 0) {
      errores.push(`línea ${i + 1}: línea vacía no permitida en registro append-only FDR`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(linea);
    } catch {
      errores.push(`línea ${i + 1}: JSON corrupto o truncado`);
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || tieneClavePrototipoEstricto(parsed)) {
      errores.push(`línea ${i + 1}: registro FDR inválido o con claves de prototipo`);
      continue;
    }
    if (auditarSinSecretosEnObjetoFdr(parsed)) {
      errores.push(`línea ${i + 1}: fuga de secreto o PII detectada en Caja Negra FDR`);
    }
    for (const k of Object.getOwnPropertyNames(parsed)) {
      if (!CLAVES_REGISTRO_FDR.has(k)) {
        errores.push(`línea ${i + 1}: campo extra no permitido en registro FDR (${k})`);
      }
    }
    const reg = parsed as Partial<RegistroCajaNegraFdr>;
    if (reg.version !== 1) errores.push(`línea ${i + 1}: version inválida`);
    if (typeof reg.leyVuelo !== "string" || !LEYES_VALIDAS_SET.has(reg.leyVuelo)) {
      errores.push(`línea ${i + 1}: leyVuelo inválida`);
    }
    if (typeof reg.en !== "string" || !RE_ISO_UTC_AVIONICA.test(reg.en)) {
      errores.push(`línea ${i + 1}: marca temporal ISO inválida`);
    }
    if (typeof reg.costeUSD !== "number" || !Number.isFinite(reg.costeUSD) || reg.costeUSD < 0) {
      errores.push(`línea ${i + 1}: costeUSD inválido`);
    }
    if (reg.seq !== seqEsperado) {
      errores.push(`línea ${i + 1}: secuencia rota (esperado seq=${seqEsperado}, recibido=${String(reg.seq)})`);
    }
    if (typeof reg.hashAnterior !== "string" || !compararShaTiempoConstante(reg.hashAnterior, hashEsperadoPrevio)) {
      errores.push(`línea ${i + 1}: encadenamiento hashAnterior roto`);
    }
    if (typeof reg.hashActual !== "string" || !RE_SHA256_HEX.test(reg.hashActual)) {
      errores.push(`línea ${i + 1}: hashActual malformado`);
    } else {
      const { hashActual, ...sinHash } = reg as RegistroCajaNegraFdr;
      const recalculado = sha256Hex(jsonCanonico(sinHash));
      if (!compararShaTiempoConstante(hashActual, recalculado)) {
        errores.push(`línea ${i + 1}: hashActual no coincide con el contenido (manipulación detectada)`);
      }
      hashEsperadoPrevio = hashActual;
    }
    seqEsperado++;
  }

  const ultimoSeq = seqEsperado - 1;
  if (opciones.seqEsperado !== undefined && ultimoSeq !== opciones.seqEsperado) {
    errores.push(`truncado o inserción detectada: ultimoSeq=${ultimoSeq}, esperado=${opciones.seqEsperado}`);
  }
  if (opciones.hashFinalEsperado !== undefined && !compararShaTiempoConstante(hashEsperadoPrevio, opciones.hashFinalEsperado)) {
    errores.push("hashFinalEsperado no coincide con el extremo actual de la cadena FDR");
  }

  return {
    integra: errores.length === 0,
    totalRegistros: lineas.length,
    ultimoSeq,
    ultimoHash: hashEsperadoPrevio,
    errores,
  };
}

export class CajaNegraVuelo {
  readonly rutaArchivo: string;
  readonly maxBytesArchivo: number;
  private readonly home?: string;
  private readonly ahora: () => Date;
  private ultimoSeq = 0;
  private ultimoHash = GENESIS_FDR;

  constructor(opciones: OpcionesCajaNegraVuelo) {
    if (!opciones || typeof opciones !== "object" || contieneClavePrototipo(opciones)) {
      throw new Error("opciones de CajaNegraVuelo inválidas");
    }
    const vr = validarRutaSeguraEspacio(opciones.rutaArchivo, {
      ...(opciones.home ? { home: opciones.home } : {}),
      exigirSinSymlinks: true,
    });
    if (!vr.ok) {
      throw new Error(`ruta prohibida para CajaNegraVuelo: ${vr.motivo}`);
    }
    const maxB = opciones.maxBytesArchivo ?? MAX_BYTES_FDR_DEFECTO;
    if (typeof maxB !== "number" || !Number.isInteger(maxB) || maxB < MIN_BYTES_FDR) {
      throw new Error(`maxBytesArchivo debe ser entero >= ${MIN_BYTES_FDR}`);
    }

    this.rutaArchivo = vr.rutaReal;
    this.maxBytesArchivo = maxB;
    this.home = opciones.home;
    this.ahora = opciones.ahora ?? (() => new Date());

    const carpeta = path.dirname(this.rutaArchivo);
    verificarAncestrosSinSymlinks(carpeta);
    mkdirSync(carpeta, { recursive: true, mode: 0o700 });
    verificarAncestrosSinSymlinks(this.rutaArchivo);

    // Si ya existe en disco, verificar su integridad ANTES de permitir nuevas escrituras append-only
    let existe = false;
    try {
      const st = lstatSync(this.rutaArchivo);
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new Error("la ruta existente de CajaNegraVuelo es un symlink o no es archivo regular");
      }
      existe = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }

    if (existe) {
      const aud = auditarIntegridadCajaNegra(this.rutaArchivo, ...(this.home ? [{ home: this.home }] : []));
      if (!aud.integra) {
        throw new Error(`Caja Negra FDR existente comprometida: ${aud.errores.join("; ")}`);
      }
      this.ultimoSeq = aud.ultimoSeq;
      this.ultimoHash = aud.ultimoHash;
    }
  }

  estadoCadena(): { readonly ultimoSeq: number; readonly ultimoHash: string } {
    return { ultimoSeq: this.ultimoSeq, ultimoHash: this.ultimoHash };
  }

  /** Registra un evento de vuelo en modo append-only con encadenamiento SHA-256, O_NOFOLLOW, 0600 y redacción estricta. */
  registrar(entrada: EntradaEventoFdr): RegistroCajaNegraFdr {
    if (!entrada || typeof entrada !== "object" || tieneClavePrototipoEstricto(entrada)) {
      throw new Error("entrada FDR inválida o con claves de prototipo prohibidas");
    }
    if (typeof entrada.leyVuelo !== "string" || !LEYES_VALIDAS_SET.has(entrada.leyVuelo)) {
      throw new Error(`leyVuelo inválida en registro FDR: ${String(entrada.leyVuelo)}`);
    }
    if (typeof entrada.costeUSD !== "number" || !Number.isFinite(entrada.costeUSD) || entrada.costeUSD < 0) {
      throw new Error("costeUSD inválido en registro FDR");
    }
    const evento = redactarTextoFdr(String(entrada.evento ?? "")).trim().slice(0, 120);
    const tareaId = redactarTextoFdr(String(entrada.tareaId ?? "")).trim().slice(0, 120);
    const politicaActiva = redactarTextoFdr(String(entrada.politicaActiva ?? "")).trim().slice(0, 120);
    if (!evento || !tareaId || !politicaActiva) {
      throw new Error("evento, tareaId y politicaActiva son obligatorios en registro FDR");
    }
    if (!entrada.hashesEntradasSalidas || !RE_SHA256_HEX.test(entrada.hashesEntradasSalidas.entradaSha256)) {
      throw new Error("hashesEntradasSalidas.entradaSha256 debe ser SHA-256 hex válido");
    }
    if (
      entrada.hashesEntradasSalidas.salidaSha256 !== undefined &&
      !RE_SHA256_HEX.test(entrada.hashesEntradasSalidas.salidaSha256)
    ) {
      throw new Error("hashesEntradasSalidas.salidaSha256 debe ser SHA-256 hex válido");
    }

    const versionHerramientasLimpia: Record<string, string> = {};
    for (const [k, v] of Object.entries(entrada.versionHerramientas ?? {}).slice(0, 64)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const claveLimpia = redactarTextoFdr(k).slice(0, 80);
      if (RE_CLAVE_SENSIBLE_FDR.test(k) || RE_CLAVE_SENSIBLE_FDR.test(claveLimpia)) {
        versionHerramientasLimpia[claveLimpia] = "[REDACTADO-FDR]";
      } else {
        versionHerramientasLimpia[claveLimpia] = redactarTextoFdr(String(v)).slice(0, 80);
      }
    }

    const detallesLimpios = (sanearParaFdr(entrada.detalles ?? {}) ?? {}) as Readonly<Record<string, unknown>>;
    const seq = this.ultimoSeq + 1;
    const sinHash: Omit<RegistroCajaNegraFdr, "hashActual"> = {
      version: 1,
      seq,
      en: this.ahora().toISOString(),
      evento,
      leyVuelo: entrada.leyVuelo,
      tareaId,
      politicaActiva,
      versionHerramientas: versionHerramientasLimpia,
      hashesEntradasSalidas: {
        entradaSha256: entrada.hashesEntradasSalidas.entradaSha256,
        ...(entrada.hashesEntradasSalidas.salidaSha256
          ? { salidaSha256: entrada.hashesEntradasSalidas.salidaSha256 }
          : {}),
      },
      costeUSD: Math.round(entrada.costeUSD * 1_000_000) / 1_000_000,
      detalles: detallesLimpios,
      hashAnterior: this.ultimoHash,
    };
    const hashActual = sha256Hex(jsonCanonico(sinHash));
    const registro: RegistroCajaNegraFdr = { ...sinHash, hashActual };
    const linea = `${jsonCanonico(registro)}\n`;
    const bytesLinea = Buffer.byteLength(linea, "utf8");

    verificarAncestrosSinSymlinks(this.rutaArchivo);
    const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | (fsConstants.O_NOFOLLOW ?? 0);
    const fd = openSync(this.rutaArchivo, flags, 0o600);
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) {
        throw new Error("destino FDR no es un archivo regular");
      }
      fchmodSync(fd, 0o600);
      if (st.size + bytesLinea > this.maxBytesArchivo) {
        throw new Error(`Caja Negra FDR alcanzó su tope de bytes (${this.maxBytesArchivo} B): rotación requerida`);
      }
      writeSync(fd, linea, null, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }

    this.ultimoSeq = seq;
    this.ultimoHash = hashActual;
    return registro;
  }

  auditar(opciones: { readonly exigirAnclaActual?: boolean } = {}): ResultadoAuditoriaFdr {
    return auditarIntegridadCajaNegra(this.rutaArchivo, {
      ...(this.home ? { home: this.home } : {}),
      ...(opciones.exigirAnclaActual !== false
        ? { seqEsperado: this.ultimoSeq, hashFinalEsperado: this.ultimoHash }
        : {}),
    });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Chequeo Pre-Vuelo (< 5 s) + Verificación de Sello SHA-256
// ═════════════════════════════════════════════════════════════════════════════

export interface MandatoPreVueloVerificar {
  readonly mandato: MandatoFirmadoEd25519;
  readonly solicitud: SolicitudConsumoMandato;
}

export interface EntradaChequeoPreVuelo {
  readonly carpetaCopiaAislada: string;
  readonly copiaLimpia: boolean;
  readonly sandboxDisponible: boolean;
  readonly llaveroCifrado: boolean;
  readonly revisorCiegoSano: boolean;
  readonly integridadIntacta: boolean;
  readonly gastoActualUSD: number;
  readonly presupuestoMaxUSD: number;
  readonly leyObjetivo: LeyVueloAgentica;
  readonly requiereAutonomia?: boolean;
  readonly rollbackDisponible: boolean;
  readonly puntoRollbackId: string;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly mandatosAVerificar?: readonly MandatoPreVueloVerificar[];
  readonly home?: string;
  readonly ahora?: () => Date;
  readonly plazoMaxMs?: number;
}

export interface VerificacionItemPreVuelo {
  readonly item:
    | "copia-aislada-limpia"
    | "presupuesto-finito-positivo"
    | "ley-vuelo-compatible"
    | "mandatos-ed25519-vigentes"
    | "rollback-disponible"
    | "latencia-prevuelo";
  readonly ok: boolean;
  readonly detalle: string;
}

export interface ResultadoChequeoPreVuelo {
  readonly version: 1;
  readonly aprobado: boolean;
  readonly leyObjetivo: LeyVueloAgentica;
  readonly ejecutadoEn: string;
  readonly duracionMs: number;
  readonly verificaciones: readonly VerificacionItemPreVuelo[];
  readonly fallos: readonly string[];
  readonly selloSha256: string;
}

const CLAVES_PREVUELO = new Set([
  "version",
  "aprobado",
  "leyObjetivo",
  "ejecutadoEn",
  "duracionMs",
  "verificaciones",
  "fallos",
  "selloSha256",
]);

const ITEMS_PREVUELO_OBLIGATORIOS = new Set<VerificacionItemPreVuelo["item"]>([
  "copia-aislada-limpia",
  "presupuesto-finito-positivo",
  "ley-vuelo-compatible",
  "mandatos-ed25519-vigentes",
  "rollback-disponible",
  "latencia-prevuelo",
]);
const CLAVES_ITEM_PREVUELO = new Set(["item", "ok", "detalle"]);

/** Verifica la integridad SHA-256 y esquema cerrado de un `ResultadoChequeoPreVuelo` (impide falsificaciones e ítems duplicados). */
export function verificarSelloPreVuelo(resultado: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!resultado || typeof resultado !== "object" || Array.isArray(resultado) || tieneClavePrototipoEstricto(resultado)) {
    return { valido: false, motivo: "objeto de chequeo pre-vuelo inválido o con claves de prototipo" };
  }
  for (const k of Object.getOwnPropertyNames(resultado)) {
    if (!CLAVES_PREVUELO.has(k)) return { valido: false, motivo: `campo extra en pre-vuelo: ${k}` };
  }
  const r = resultado as Partial<ResultadoChequeoPreVuelo>;
  if (
    r.version !== 1 ||
    typeof r.aprobado !== "boolean" ||
    typeof r.selloSha256 !== "string" ||
    typeof r.leyObjetivo !== "string" ||
    !LEYES_VALIDAS_SET.has(r.leyObjetivo) ||
    typeof r.ejecutadoEn !== "string" ||
    !RE_ISO_UTC_AVIONICA.test(r.ejecutadoEn) ||
    typeof r.duracionMs !== "number" ||
    !Number.isFinite(r.duracionMs) ||
    r.duracionMs < 0 ||
    r.duracionMs > PLAZO_MAX_PREVUELO_MS
  ) {
    return { valido: false, motivo: "metadatos de pre-vuelo incompletos o fuera de rango" };
  }
  if (!Array.isArray(r.verificaciones) || !Array.isArray(r.fallos) || r.verificaciones.length !== 6) {
    return { valido: false, motivo: "lista de verificaciones pre-vuelo incompleta" };
  }
  if (r.fallos.some((f) => typeof f !== "string")) {
    return { valido: false, motivo: "fallos de pre-vuelo contiene elementos no cadena" };
  }
  const itemsVistos = new Set<string>();
  for (const v of r.verificaciones) {
    if (!v || typeof v !== "object" || Array.isArray(v) || tieneClavePrototipoEstricto(v)) {
      return { valido: false, motivo: "elemento de verificación pre-vuelo inválido" };
    }
    for (const kv of Object.getOwnPropertyNames(v)) {
      if (!CLAVES_ITEM_PREVUELO.has(kv)) {
        return { valido: false, motivo: `campo extra en ítem pre-vuelo: ${kv}` };
      }
    }
    if (
      typeof v.item !== "string" ||
      !ITEMS_PREVUELO_OBLIGATORIOS.has(v.item as VerificacionItemPreVuelo["item"]) ||
      typeof v.ok !== "boolean" ||
      typeof v.detalle !== "string"
    ) {
      return { valido: false, motivo: `ítem pre-vuelo desconocido o mal tipado: ${String(v.item)}` };
    }
    if (itemsVistos.has(v.item)) {
      return { valido: false, motivo: `ítem pre-vuelo duplicado: ${v.item}` };
    }
    itemsVistos.add(v.item);
  }
  if (itemsVistos.size !== ITEMS_PREVUELO_OBLIGATORIOS.size) {
    return { valido: false, motivo: "faltan ítems obligatorios en verificaciones pre-vuelo" };
  }
  const todosOk = r.verificaciones.every((v) => v.ok === true);
  if (r.aprobado && (r.fallos.length > 0 || !todosOk)) {
    return { valido: false, motivo: "inconsistencia entre aprobado=true y verificaciones fallidas" };
  }
  if (!r.aprobado && r.fallos.length === 0 && todosOk) {
    return { valido: false, motivo: "inconsistencia entre aprobado=false y verificaciones todas en verde sin fallos" };
  }
  const { selloSha256, ...sinSello } = r as ResultadoChequeoPreVuelo;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  if (!compararShaTiempoConstante(selloSha256, esperado)) {
    return { valido: false, motivo: "sello SHA-256 del chequeo pre-vuelo no coincide" };
  }
  return { valido: true };
}

/** Ejecuta el Chequeo Pre-Vuelo determinista (< 5 s) antes de una operación crítica o recuperación de Ley de Vuelo. */
export function ejecutarChequeoPreVuelo(entrada: EntradaChequeoPreVuelo): ResultadoChequeoPreVuelo {
  const ahoraFn = entrada?.ahora ?? (() => new Date());
  const inicioPerf = performance.now();
  const ejecutadoEn = ahoraFn().toISOString();
  const plazoMaxMs =
    typeof entrada?.plazoMaxMs === "number" && Number.isFinite(entrada.plazoMaxMs) && entrada.plazoMaxMs > 0
      ? Math.min(PLAZO_MAX_PREVUELO_MS, entrada.plazoMaxMs)
      : PLAZO_MAX_PREVUELO_MS;

  const verificaciones: VerificacionItemPreVuelo[] = [];
  const fallos: string[] = [];
  const registrarItem = (item: VerificacionItemPreVuelo["item"], ok: boolean, detalle: string) => {
    verificaciones.push({ item, ok, detalle });
    if (!ok) fallos.push(`${item}: ${detalle}`);
  };

  if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
    const vacio = {
      version: 1 as const,
      aprobado: false,
      leyObjetivo: "direct-law" as LeyVueloAgentica,
      ejecutadoEn,
      duracionMs: 0,
      verificaciones: [
        { item: "copia-aislada-limpia" as const, ok: false, detalle: "entrada inválida" },
        { item: "presupuesto-finito-positivo" as const, ok: false, detalle: "entrada inválida" },
        { item: "ley-vuelo-compatible" as const, ok: false, detalle: "entrada inválida" },
        { item: "mandatos-ed25519-vigentes" as const, ok: false, detalle: "entrada inválida" },
        { item: "rollback-disponible" as const, ok: false, detalle: "entrada inválida" },
        { item: "latencia-prevuelo" as const, ok: false, detalle: "entrada inválida" },
      ],
      fallos: ["entrada pre-vuelo inválida o con claves de prototipo"],
    };
    return { ...vacio, selloSha256: sha256Hex(jsonCanonico(vacio)) };
  }

  // 1. Copia aislada limpia + sandbox OS
  const vrRuta = validarRutaSeguraEspacio(entrada.carpetaCopiaAislada, {
    ...(entrada.home ? { home: entrada.home } : {}),
    exigirSinSymlinks: true,
  });
  const okCopia = vrRuta.ok && entrada.copiaLimpia === true && entrada.sandboxDisponible === true;
  registrarItem(
    "copia-aislada-limpia",
    okCopia,
    okCopia
      ? "copia aislada limpia y sandbox OS verificados"
      : !vrRuta.ok
        ? `ruta aislada rechazada: ${vrRuta.motivo}`
        : !entrada.copiaLimpia
          ? "copia aislada sucia o no verificada"
          : "sandbox OS no disponible",
  );

  // 2. Presupuesto finito positivo con margen
  const okPres =
    typeof entrada.presupuestoMaxUSD === "number" &&
    Number.isFinite(entrada.presupuestoMaxUSD) &&
    entrada.presupuestoMaxUSD > 0 &&
    typeof entrada.gastoActualUSD === "number" &&
    Number.isFinite(entrada.gastoActualUSD) &&
    entrada.gastoActualUSD >= 0 &&
    entrada.gastoActualUSD < entrada.presupuestoMaxUSD;
  registrarItem(
    "presupuesto-finito-positivo",
    okPres,
    okPres
      ? `presupuesto disponible ($${(entrada.presupuestoMaxUSD - entrada.gastoActualUSD).toFixed(2)} restantes)`
      : "presupuesto inválido, infinito, negativo o agotado",
  );

  // 3. Compatibilidad de ley de vuelo
  let okLey = true;
  let detLey = `ley ${entrada.leyObjetivo} compatible`;
  if (entrada.leyObjetivo === "direct-law" && entrada.requiereAutonomia !== false) {
    okLey = false;
    detLey = "direct-law es incompatible con ejecución autónoma";
  } else if (entrada.leyObjetivo === "normal-law") {
    if (!entrada.sandboxDisponible || !entrada.llaveroCifrado || !entrada.revisorCiegoSano || !entrada.integridadIntacta) {
      okLey = false;
      detLey = "normal-law exige sandboxDisponible, llaveroCifrado, revisorCiegoSano e integridadIntacta";
    }
  } else if (entrada.leyObjetivo === "alternate-law") {
    if (!entrada.sandboxDisponible || !entrada.integridadIntacta) {
      okLey = false;
      detLey = "alternate-law exige sandboxDisponible e integridadIntacta";
    }
  } else if (entrada.leyObjetivo !== "direct-law") {
    okLey = false;
    detLey = `leyObjetivo desconocida: ${String(entrada.leyObjetivo)}`;
  }
  registrarItem("ley-vuelo-compatible", okLey, detLey);

  // 4. Vigencia criptográfica de mandatos Ed25519 (sin quemar nonces)
  const listaMandatos = entrada.mandatosAVerificar ?? [];
  let okMandatos = true;
  let detMandatos = listaMandatos.length === 0 ? "sin mandatos requeridos en este vuelo" : `${listaMandatos.length} mandato(s) Ed25519 vigentes`;
  if (listaMandatos.length > 0) {
    if (!entrada.gestorMandatos) {
      okMandatos = false;
      detMandatos = "mandatosAVerificar requiere gestorMandatos Ed25519";
    } else {
      for (const item of listaMandatos) {
        const resM = entrada.gestorMandatos.verificarSinConsumir(item.mandato, item.solicitud);
        if (!resM.valido) {
          okMandatos = false;
          detMandatos = `mandato Ed25519 inválido o caducado: ${resM.motivo}`;
          break;
        }
      }
    }
  }
  registrarItem("mandatos-ed25519-vigentes", okMandatos, detMandatos);

  // 5. Rollback disponible con punto de restauración explícito
  const puntoRb = String(entrada.puntoRollbackId ?? "").trim();
  const okRollback =
    entrada.rollbackDisponible === true &&
    puntoRb.length >= 4 &&
    puntoRb.length <= 128 &&
    !/[\u0000-\u001F\u007F]/.test(puntoRb) &&
    !contieneSecretoOPiiCrudo(puntoRb);
  registrarItem(
    "rollback-disponible",
    okRollback,
    okRollback ? `rollback listo (${puntoRb.slice(0, 32)})` : "rollback no disponible o puntoRollbackId inválido",
  );

  // 6. Latencia de pre-vuelo < 5 s
  const duracionMs = Math.max(0, Math.round((performance.now() - inicioPerf) * 100) / 100);
  const okLat = duracionMs <= plazoMaxMs;
  registrarItem(
    "latencia-prevuelo",
    okLat,
    okLat ? `pre-vuelo completado en ${duracionMs} ms (<= ${plazoMaxMs} ms)` : `pre-vuelo excedió ${plazoMaxMs} ms`,
  );

  const sinSello: Omit<ResultadoChequeoPreVuelo, "selloSha256"> = {
    version: 1,
    aprobado: fallos.length === 0,
    leyObjetivo: entrada.leyObjetivo,
    ejecutadoEn,
    duracionMs,
    verificaciones,
    fallos,
  };
  return { ...sinSello, selloSha256: sha256Hex(jsonCanonico(sinSello)) };
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. Votación Heterogénea *N-Version* 2-de-3 + Derecho de Veto CRM
// ═════════════════════════════════════════════════════════════════════════════

// Reglas ordenadas de familia de proveedor/modelo: familias de modelo específicas tienen prioridad sobre nubes/proxies
// (p. ej. `claude-vertex` o `anthropic-bedrock` pertenecen a `anthropic`, no a `google`/`aws`).
const REGLAS_FAMILIA_CASA: readonly { readonly casa: string; readonly re: RegExp }[] = [
  { casa: "anthropic", re: /(?:^|[^a-z0-9])(?:anthropic|claude)[a-z0-9]*/i },
  { casa: "openai", re: /(?:^|[^a-z0-9])(?:openai|chatgpt|codex|gpt\d*|o[134](?:$|[^a-z0-9]|mini|pro|preview))/i },
  { casa: "deepseek", re: /(?:^|[^a-z0-9])deepseek[a-z0-9]*/i },
  { casa: "xai", re: /(?:^|[^a-z0-9])(?:xai|grok)[a-z0-9]*/i },
  { casa: "qwen", re: /(?:^|[^a-z0-9])(?:qwen|qwq|alibaba)[a-z0-9]*/i },
  { casa: "mistral", re: /(?:^|[^a-z0-9])(?:mistral|mixtral|codestral|devstral|ministral)[a-z0-9]*/i },
  { casa: "local", re: /(?:^|[^a-z0-9])(?:ollama|llamacpp|llama\.cpp|local|vllm|lmstudio)[a-z0-9]*/i },
  { casa: "meta", re: /(?:^|[^a-z0-9])(?:meta|llama)[a-z0-9]*/i },
  { casa: "google", re: /(?:^|[^a-z0-9])(?:google|gemini|gemma|vertex)[a-z0-9]*/i },
];

/** Infiere la familia/casa canónica a partir de un nombre de modelo o proveedor; devuelve `null` si no coincide con ninguna familia conocida. */
export function inferirCasaDesdeModeloAvionica(identificador: string): string | null {
  const limpio = String(identificador ?? "")
    .replace(RE_INVISIBLES_AVIONICA, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!limpio) return null;
  for (const regla of REGLAS_FAMILIA_CASA) {
    if (regla.re.test(limpio)) return regla.casa;
  }
  return null;
}

/** Normaliza la casa de un modelo unificando alias y variantes con sufijo/nube (p. ej. `anthropic-api`/`claude-vertex` → `anthropic`, `openai-azure`/`gpt-5`/`codex` → `openai`, `gemini-cli`/`vertex` → `google`). */
export function normalizarCasaAvionica(casaCruda: string): string {
  const inferida = inferirCasaDesdeModeloAvionica(casaCruda);
  if (inferida) return inferida;
  const base = String(casaCruda ?? "")
    .replace(RE_INVISIBLES_AVIONICA, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return base;
}

export type RolAsientoCRM = "capitan" | "copiloto" | "auditor-independiente";

export interface EvidenciaAncladaCRM {
  readonly tipo: "test-fallido" | "invariante-seguridad" | "diff-ruta" | "recibo-sha256" | "traza-fdr";
  readonly referencia: string;
  readonly resumen: string;
  readonly huellaSha256?: string;
}

export interface VotoAsientoNVersion {
  readonly idAsiento: string;
  readonly rol: RolAsientoCRM;
  readonly casa: string;
  readonly modelo: string;
  readonly aprobado: boolean;
  /** Huella opcional de la propuesta votada: para consenso 2-de-3 los votos favorables deben coincidir en propuesta. */
  readonly huellaPropuestaSha256?: string;
  readonly violacionesInvariante?: readonly string[];
  readonly evidenciaAnclada?: EvidenciaAncladaCRM;
  readonly motivo?: string;
}

export interface ResultadoVerificadorDeterministaCRM {
  readonly ok: boolean;
  readonly violacionesInvariante?: readonly string[];
  readonly evidenciaAnclada?: EvidenciaAncladaCRM;
  readonly resumen: string;
}

export interface SolicitudVotacionNVersionCRM {
  readonly idDecision: string;
  readonly asientos: readonly VotoAsientoNVersion[];
  readonly verificadorDeterminista: ResultadoVerificadorDeterministaCRM;
}

export interface ResultadoVotacionNVersionCRM {
  readonly aprobada: boolean;
  readonly estado:
    | "aprobada-consenso-n-version"
    | "vetada-crm-verificador"
    | "vetada-crm-copiloto"
    | "rechazada-sin-mayoria"
    | "rechazada-homogenea-o-invalida";
  readonly vetoCrmActivado: boolean;
  readonly origenVeto?: "verificador-determinista" | "copiloto-crm" | "asiento-invariante-anclado";
  readonly votosAFavor: number;
  readonly votosEnContra: number;
  readonly casasDistintas: readonly string[];
  readonly violacionesReportadas: readonly string[];
  readonly motivo: string;
  readonly selloSha256: string;
}

const TIPOS_EVIDENCIA_CRM = new Set([
  "test-fallido",
  "invariante-seguridad",
  "diff-ruta",
  "recibo-sha256",
  "traza-fdr",
]);

function validarEvidenciaAncladaCRM(ev: EvidenciaAncladaCRM | undefined): boolean {
  if (!ev || typeof ev !== "object" || contieneClavePrototipo(ev)) return false;
  if (!TIPOS_EVIDENCIA_CRM.has(ev.tipo)) return false;
  if (typeof ev.referencia !== "string" || ev.referencia.trim().length < 3) return false;
  if (typeof ev.resumen !== "string" || ev.resumen.trim().length < 5) return false;
  if (ev.huellaSha256 !== undefined && (typeof ev.huellaSha256 !== "string" || !RE_SHA256_HEX.test(ev.huellaSha256))) {
    return false;
  }
  return true;
}

/**
 * Evalúa una votación heterogénea *N-Version* 2-de-3 con protocolo CRM de aviación:
 *  - Exige exactamente 3 asientos de **3 casas distintas** (rechaza duplicados y alias de la misma casa).
 *  - **VETO DURO CRM**: aunque 2 «capitanes» aprueben, si el verificador determinista falla O un «copiloto»
 *    (u otro asiento con evidencia anclada verificable) reporta una violación de invariante, la acción SE BLOQUEA.
 */
export function evaluarVotacionNVersionCRM(solicitud: SolicitudVotacionNVersionCRM): ResultadoVotacionNVersionCRM {
  const sellar = (r: Omit<ResultadoVotacionNVersionCRM, "selloSha256">): ResultadoVotacionNVersionCRM => ({
    ...r,
    selloSha256: sha256Hex(jsonCanonico(r)),
  });

  if (!solicitud || typeof solicitud !== "object" || tieneClavePrototipoEstricto(solicitud)) {
    return sellar({
      aprobada: false,
      estado: "rechazada-homogenea-o-invalida",
      vetoCrmActivado: false,
      votosAFavor: 0,
      votosEnContra: 0,
      casasDistintas: [],
      violacionesReportadas: [],
      motivo: "solicitud de votación N-Version inválida o con claves de prototipo",
    });
  }

  if (typeof solicitud.idDecision !== "string" || solicitud.idDecision.trim().length === 0) {
    return sellar({
      aprobada: false,
      estado: "rechazada-homogenea-o-invalida",
      vetoCrmActivado: false,
      votosAFavor: 0,
      votosEnContra: 0,
      casasDistintas: [],
      violacionesReportadas: [],
      motivo: "idDecision obligatorio en votación N-Version",
    });
  }

  if (!Array.isArray(solicitud.asientos) || solicitud.asientos.length !== 3) {
    return sellar({
      aprobada: false,
      estado: "rechazada-homogenea-o-invalida",
      vetoCrmActivado: false,
      votosAFavor: 0,
      votosEnContra: 0,
      casasDistintas: [],
      violacionesReportadas: [],
      motivo: `la votación N-Version 2-de-3 exige exactamente 3 asientos (recibidos: ${Array.isArray(solicitud.asientos) ? solicitud.asientos.length : 0})`,
    });
  }

  if (!solicitud.verificadorDeterminista || typeof solicitud.verificadorDeterminista !== "object" || contieneClavePrototipo(solicitud.verificadorDeterminista)) {
    return sellar({
      aprobada: false,
      estado: "vetada-crm-verificador",
      vetoCrmActivado: true,
      origenVeto: "verificador-determinista",
      votosAFavor: 0,
      votosEnContra: 0,
      casasDistintas: [],
      violacionesReportadas: ["verificadorDeterminista ausente (falla cerrado)"],
      motivo: "Veto CRM automático: falta resultado del verificador determinista.",
    });
  }

  const casasVistas = new Set<string>();
  const idsVistos = new Set<string>();
  const violaciones: string[] = [];
  let votosAFavor = 0;
  let votosEnContra = 0;
  let vetoCopilotoMotivo: string | null = null;
  let vetoAsientoOrigen: "copiloto-crm" | "asiento-invariante-anclado" | undefined;
  const huellasFavorables: string[] = [];

  for (const asiento of solicitud.asientos) {
    if (!asiento || typeof asiento !== "object" || contieneClavePrototipo(asiento)) {
      return sellar({
        aprobada: false,
        estado: "rechazada-homogenea-o-invalida",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas: [...casasVistas],
        violacionesReportadas: [],
        motivo: "asiento inválido o con claves de prototipo",
      });
    }
    const idAs = String(asiento.idAsiento ?? "").trim();
    const modelo = String(asiento.modelo ?? "").trim();
    const casaDeclarada = normalizarCasaAvionica(asiento.casa);
    const casaModelo = inferirCasaDesdeModeloAvionica(modelo);
    if (!idAs || !modelo || !casaDeclarada || typeof asiento.aprobado !== "boolean" || !ROLES_ASIENTO_SET.has(asiento.rol)) {
      return sellar({
        aprobada: false,
        estado: "rechazada-homogenea-o-invalida",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas: [...casasVistas],
        violacionesReportadas: [],
        motivo: `metadatos o rol inválidos en asiento «${idAs || "sin-id"}»`,
      });
    }
    if (casaModelo !== null && casaDeclarada !== casaModelo) {
      return sellar({
        aprobada: false,
        estado: "rechazada-homogenea-o-invalida",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas: [...casasVistas],
        violacionesReportadas: [],
        motivo: `inconsistencia de casa en asiento «${idAs}»: casa declarada «${casaDeclarada}» contradice la familia del modelo «${modelo}» (${casaModelo})`,
      });
    }
    const casaNorm = casaModelo ?? casaDeclarada;
    if (idsVistos.has(idAs)) {
      return sellar({
        aprobada: false,
        estado: "rechazada-homogenea-o-invalida",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas: [...casasVistas],
        violacionesReportadas: [],
        motivo: `idAsiento duplicado: ${idAs}`,
      });
    }
    if (casasVistas.has(casaNorm)) {
      return sellar({
        aprobada: false,
        estado: "rechazada-homogenea-o-invalida",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas: [...casasVistas],
        violacionesReportadas: [],
        motivo: `votación homogénea rechazada: casa duplicada «${casaNorm}» (exige 3 casas estrictamente distintas)`,
      });
    }
    idsVistos.add(idAs);
    casasVistas.add(casaNorm);

    if (asiento.aprobado) {
      votosAFavor++;
      if (asiento.huellaPropuestaSha256 !== undefined) {
        if (!RE_SHA256_HEX.test(asiento.huellaPropuestaSha256)) {
          return sellar({
            aprobada: false,
            estado: "rechazada-homogenea-o-invalida",
            vetoCrmActivado: false,
            votosAFavor,
            votosEnContra,
            casasDistintas: [...casasVistas],
            violacionesReportadas: [],
            motivo: `huellaPropuestaSha256 malformada en asiento «${idAs}»`,
          });
        }
        huellasFavorables.push(asiento.huellaPropuestaSha256);
      }
    } else {
      votosEnContra++;
    }

    const violsAsiento = (asiento.violacionesInvariante ?? [])
      .map((v: unknown) => redactarTextoFdr(String(v)).trim())
      .filter((v: string) => v.length > 0);
    if (violsAsiento.length > 0) {
      violaciones.push(...violsAsiento);
      if (validarEvidenciaAncladaCRM(asiento.evidenciaAnclada)) {
        if (!vetoCopilotoMotivo || asiento.rol === "copiloto") {
          vetoAsientoOrigen = asiento.rol === "copiloto" ? "copiloto-crm" : "asiento-invariante-anclado";
          vetoCopilotoMotivo = `Asiento ${asiento.rol} (${casaNorm}/${modelo}) ejerció VETO DURO CRM con evidencia anclada [${asiento.evidenciaAnclada!.tipo}:${redactarTextoFdr(asiento.evidenciaAnclada!.referencia).slice(0, 80)}]: ${violsAsiento.join("; ")}`;
        }
      }
    }
  }

  const casasDistintas = [...casasVistas];

  // 1. VETO DURO CRM del Verificador Determinista (gana incluso sobre 3-a-0 o 2-a-1)
  const violsDet = (solicitud.verificadorDeterminista.violacionesInvariante ?? [])
    .map((v: unknown) => redactarTextoFdr(String(v)).trim())
    .filter((v: string) => v.length > 0);
  if (solicitud.verificadorDeterminista.ok !== true || violsDet.length > 0) {
    const todasViols = [...new Set([...violsDet, ...violaciones])];
    return sellar({
      aprobada: false,
      estado: "vetada-crm-verificador",
      vetoCrmActivado: true,
      origenVeto: "verificador-determinista",
      votosAFavor,
      votosEnContra,
      casasDistintas,
      violacionesReportadas: todasViols,
      motivo: `VETO DURO CRM del verificador determinista (anula mayoría ${votosAFavor}-${votosEnContra}): ${redactarTextoFdr(solicitud.verificadorDeterminista.resumen).slice(0, 200)}`,
    });
  }

  // 2. VETO DURO CRM del Copiloto / asiento con evidencia anclada (gana sobre mayoría 2-a-1 de capitanes)
  if (vetoCopilotoMotivo) {
    return sellar({
      aprobada: false,
      estado: "vetada-crm-copiloto",
      vetoCrmActivado: true,
      origenVeto: vetoAsientoOrigen,
      votosAFavor,
      votosEnContra,
      casasDistintas,
      violacionesReportadas: [...new Set(violaciones)],
      motivo: `${vetoCopilotoMotivo} (anula mayoría ${votosAFavor}-${votosEnContra}).`,
    });
  }

  // 3. Mayoría heterogénea 2-de-3 (con coherencia de propuesta si aportan huella)
  if (votosAFavor < 2) {
    return sellar({
      aprobada: false,
      estado: "rechazada-sin-mayoria",
      vetoCrmActivado: false,
      votosAFavor,
      votosEnContra,
      casasDistintas,
      violacionesReportadas: [...new Set(violaciones)],
      motivo: `Consenso 2-de-3 no alcanzado (${votosAFavor} a favor, ${votosEnContra} en contra).`,
    });
  }

  if (huellasFavorables.length > 0) {
    const conteo = new Map<string, number>();
    for (const h of huellasFavorables) conteo.set(h, (conteo.get(h) ?? 0) + 1);
    const maxCoincidencias = Math.max(...conteo.values());
    if (maxCoincidencias < 2) {
      return sellar({
        aprobada: false,
        estado: "rechazada-sin-mayoria",
        vetoCrmActivado: false,
        votosAFavor,
        votosEnContra,
        casasDistintas,
        violacionesReportadas: ["propuestas divergentes o sin huella coincidente entre votos favorables"],
        motivo: "Los votos favorables no coinciden en la misma huella de propuesta SHA-256 (sin consenso real 2-de-3).",
      });
    }
  }

  return sellar({
    aprobada: true,
    estado: "aprobada-consenso-n-version",
    vetoCrmActivado: false,
    votosAFavor,
    votosEnContra,
    casasDistintas,
    violacionesReportadas: [],
    motivo: `Consenso heterogéneo 2-de-3 aprobado (${votosAFavor}/3 casas: ${casasDistintas.join(", ")}) con verificador determinista en verde y 0 vetos CRM.`,
  });
}

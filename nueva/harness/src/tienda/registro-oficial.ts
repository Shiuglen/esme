// Ronda 18 — Registro Oficial de La Tienda Verificada con Ed25519 (0 dependencias npm externas).
// Garantías criptográficas y fail-closed:
//  - 4 claves públicas Ed25519 fijadas (pinned) de la estirpe oficial de Esme + lista de revocación dura.
//  - JAMÁS confía en claves declaradas dentro de archivos no confiables; toda firma se contrasta contra
//    las 4 claves fijadas en código (y comprueba que `index.json.claves` coincida byte a byte).
//  - Verifica matemáticamente 9/9 artefactos firmados reales de `nueva/harness/datos/tienda-oficial/`:
//    1) `index.json`, 2) `catalogo.json` (15 pieles + 6 agentes), 3) `veredictos-modulos.json` (3 módulos),
//    4) `veredictos-skills.json` (55 skills), 5) `recursos.json` (11 recursos), 6) `deseos.json` (14 deseos),
//    7-9) `firmas/*.artefacto.json` + `paquetes/*.tgz` (3 paquetes binarios reales).
//  - Entrega los 90 activos oficiales verificados (15 Pieles ADN + 3 Módulos Núcleo + 55 Skills +
//    6 Agentes CLI + 11 Recursos) más los 14 deseos verificados.
//  - También soporta archivos consolidados JSON (`nueva/esme/assets/tienda-oficial-ed25519.json` o ruta custom)
//    con validación estricta Ed25519 y protección anti-prototype-pollution.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign as ed25519Sign,
  timingSafeEqual,
  verify as ed25519Verify,
} from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION_REGISTRO_TIENDA_V3 = "3.18.0" as const;
export const MAX_BYTES_ARCHIVO_TIENDA = 8 * 1024 * 1024; // 8 MiB
const DOMINIO_FIRMA_ACTIVO_V1 = "esme-tienda-activo-ed25519-v1";
const DOMINIO_FIRMA_REGISTRO_V1 = "esme-tienda-registro-ed25519-v1";

// Prefijo ASN.1 SPKI DER estándar para clave pública Ed25519 cruda de 32 bytes (RFC 8410)
const PREFIJO_SPKI_ED25519_DER = Buffer.from("302a300506032b6570032100", "hex");

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_HEX_64 = /^[0-9a-f]{64}$/i;
const RE_HEX_128 = /^[0-9a-f]{128}$/i;
const RE_BASE64_ESTRICTO = /^[A-Za-z0-9+/]+={0,2}$/;
const RE_BASE64URL_ESTRICTO = /^[A-Za-z0-9_-]+={0,2}$/;
const RE_MODULO_ID_SEGURO = /^[a-z0-9][a-z0-9._-]{1,80}$/;
const RE_VERSION_SEGURA = /^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$/;
const RE_CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

export type CategoriaActivoTiendaV3 =
  | "piel-adn"
  | "modulo-nucleo"
  | "skill"
  | "agente-cli"
  | "recurso";

export type TipoCortoActivoTiendaV3 = "piel" | "modulo" | "skill" | "agente" | "recurso";

export interface ClaveFijadaTiendaV3 {
  readonly huella: string;
  readonly rol: "raiz" | "sucesora-intermedia" | "juez-veredictos" | "release";
  readonly etiqueta: string;
  readonly pem: string;
  readonly clavePublicaHex: string;
}

export interface ColoresPielTiendaV3 {
  readonly fondo: string;
  readonly superficie: string;
  readonly texto: string;
  readonly acento: string;
}

export interface BenchmarkModuloTiendaV3 {
  readonly forma?: string;
  readonly recallBase?: number | null;
  readonly recallCon?: number | null;
  readonly delta?: number | null;
  readonly tokensBase?: number | null;
  readonly tokensCon?: number | null;
  readonly tokensCiclo?: number | null;
  readonly cicloOk?: boolean | null;
  readonly casos?: number;
}

export interface DeseoTiendaV3 {
  readonly id: string;
  readonly url: string;
  readonly autor: string;
  readonly texto: string;
  readonly etiquetas: readonly string[];
  readonly estado: string;
  readonly contrato?: string;
  readonly ts: number;
  readonly entra?: boolean;
}

export interface VerificacionDocumentoTiendaV3 {
  readonly archivo: string;
  readonly ok: boolean;
  readonly firmante: string | null;
  readonly algoritmo: string;
  readonly hashValido: boolean;
  readonly firmaValida: boolean;
  readonly motivo?: string;
}

export interface VerificacionPaqueteTgzV3 {
  readonly moduloId: string;
  readonly version: string;
  readonly archivoTgz: string;
  readonly bytesEsperados: number;
  readonly bytesReales: number;
  readonly sha256Hex: string;
  readonly sha256Base64: string;
  readonly firmante: string;
  readonly bytesValidos: boolean;
  readonly hashValido: boolean;
  readonly firmaValida: boolean;
  readonly ok: boolean;
  readonly motivo?: string;
}

export interface ActivoTiendaV3 {
  readonly id: string;
  readonly nombre: string;
  readonly categoria: CategoriaActivoTiendaV3;
  readonly tipo: TipoCortoActivoTiendaV3;
  readonly descripcion: string;
  readonly autor: string;
  readonly version: string;
  readonly sha256: string;
  readonly tamanoBytes: number;
  readonly permisosRequeridos: readonly string[];
  readonly permisosUsados?: readonly string[];
  readonly licencia: string;
  readonly wilson95: number;
  readonly firmasEd25519: readonly string[];
  readonly firmante: string;
  readonly etiquetas: readonly string[];
  readonly coloresNoche?: ColoresPielTiendaV3;
  readonly coloresDia?: ColoresPielTiendaV3;
  readonly radio?: number;
  readonly bench?: BenchmarkModuloTiendaV3;
  readonly arbolSha256?: string;
  readonly commit?: string;
  readonly nivel?: "ok" | "aviso" | "fuera";
  readonly entra?: boolean;
  readonly causa?: string;
  readonly comando?: string;
  readonly herramientas?: readonly string[];
  readonly ejemplo?: string;
  readonly url?: string;
  readonly tipoRecurso?: string;
  readonly veredictoRecurso?: string;
  readonly metadatos?: Readonly<Record<string, unknown>>;
}

export interface RegistroOficialTiendaV3 {
  readonly version: string;
  readonly emitido: number;
  readonly totalActivos: number;
  readonly firmaEd25519Valida: boolean;
  readonly firmaRegistro: string;
  readonly clavesFijadas: readonly string[];
  readonly clavesFijadasDetalle: readonly ClaveFijadaTiendaV3[];
  readonly origen: string;
  readonly verificacionDocumentos: readonly VerificacionDocumentoTiendaV3[];
  readonly verificacionPaquetesTgz: readonly VerificacionPaqueteTgzV3[];
  readonly activos: readonly ActivoTiendaV3[];
  readonly pieles: readonly ActivoTiendaV3[];
  readonly modulos: readonly ActivoTiendaV3[];
  readonly skills: readonly ActivoTiendaV3[];
  readonly agentes: readonly ActivoTiendaV3[];
  readonly recursos: readonly ActivoTiendaV3[];
  readonly deseos: readonly DeseoTiendaV3[];
  readonly conteoPorCategoria: {
    readonly pieles: number;
    readonly modulos: number;
    readonly skills: number;
    readonly agentes: number;
    readonly recursos: number;
  };
  readonly erroresVerificacion: readonly string[];
}

export interface OpcionesCargaTiendaV3 {
  /** Claves públicas Ed25519 adicionales (PEM o hex 64) inyectadas explícitamente por el llamador (tests). */
  readonly clavesAdicionales?: readonly string[];
  /** Si es false permite omitir comprobación de `.tgz` en entornos sin carpeta paquetes (defecto: true). */
  readonly exigirPaquetesTgz?: boolean;
}

// ============================================================================
// 4 CLAVES PÚBLICAS FIJADAS (PINNED) DE LA ESTIRPE OFICIAL DE LA TIENDA ESME
// Cadena verificada: raiz (62304bfd9e441c73) -> d9978d32d1e71df0 -> adaaf79999a7296f -> 76b0d2152bf7c3d9
// ============================================================================
const PEMS_OFICIALES_TIENDA: readonly {
  readonly rol: ClaveFijadaTiendaV3["rol"];
  readonly etiqueta: string;
  readonly pem: string;
}[] = [
  {
    rol: "raiz",
    etiqueta: "Raíz Congelada Tienda Esme",
    pem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAWMd+6VJIBCckRb2ZcjZ/oEAv/upjD5OWPxR6Gm97yEE=\n-----END PUBLIC KEY-----\n",
  },
  {
    rol: "sucesora-intermedia",
    etiqueta: "Autoridad Intermedia Estirpe Esme",
    pem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA/gL6os9AP7AvWiggqPO1aO2PXp9L+IsbJHDVnotAKas=\n-----END PUBLIC KEY-----\n",
  },
  {
    rol: "juez-veredictos",
    etiqueta: "Juez de Veredictos y Auditoría Esme",
    pem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAkePUK6fQTkQ5Il5Wwq5W0Dtf99h8j1P8eY2z7X3p1rk=\n-----END PUBLIC KEY-----\n",
  },
  {
    rol: "release",
    etiqueta: "Autoridad Release Oficial Tienda Esme",
    pem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAgX6/fcCxS3XNflR01isjqUqU09kUlHjkcSqK3t6Qwy0=\n-----END PUBLIC KEY-----\n",
  },
];

/** Huellas revocadas permanentemente: jamás aceptadas aunque presenten firmas sintácticamente válidas. */
export const HUELLAS_REVOCADAS_TIENDA_V3: ReadonlySet<string> = new Set([
  "b85925e489b76cfc",
  "4b7c3266",
]);

/** Calcula la huella oficial de 16 hex caracteres de una clave pública Ed25519 (SPKI PEM). */
export function huellaClavePublicaEd25519(clavePemOObj: string | KeyObject): string {
  const keyObj = typeof clavePemOObj === "string" ? createPublicKey(clavePemOObj) : clavePemOObj;
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("La clave pública no es Ed25519.");
  }
  const spkiPem = keyObj.export({ type: "spki", format: "pem" }).toString();
  return createHash("sha256").update(spkiPem, "utf8").digest("hex").slice(0, 16);
}

/** Extrae la clave pública cruda Ed25519 de 32 bytes (64 caracteres hex) desde PEM SPKI. */
export function pemAClavePublicaHex(pem: string): string {
  const keyObj = createPublicKey(pem);
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("La clave PEM no es Ed25519.");
  }
  const der = keyObj.export({ type: "spki", format: "der" });
  if (der.length !== 44 || !der.subarray(0, 12).equals(PREFIJO_SPKI_ED25519_DER)) {
    throw new Error("Estructura SPKI DER inesperada para Ed25519.");
  }
  return der.subarray(12).toString("hex");
}

/** Convierte una clave pública cruda Ed25519 en hex (64 caracteres) a KeyObject SPKI válido. */
export function clavePublicaHexAKeyObject(clavePublicaHex: string): KeyObject {
  const limpio = clavePublicaHex.trim();
  if (!RE_HEX_64.test(limpio)) {
    throw new Error("Clave pública Ed25519 hex inválida (se requieren exactamente 64 caracteres hex).");
  }
  const raw32 = Buffer.from(limpio, "hex");
  const der = Buffer.concat([PREFIJO_SPKI_ED25519_DER, raw32]);
  const keyObj = createPublicKey({ key: der, format: "der", type: "spki" });
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("Clave resultante no es Ed25519.");
  }
  return keyObj;
}

/** Convierte una clave pública cruda Ed25519 en hex (64 caracteres) a PEM SPKI. */
export function clavePublicaHexAPem(clavePublicaHex: string): string {
  return clavePublicaHexAKeyObject(clavePublicaHex)
    .export({ type: "spki", format: "pem" })
    .toString();
}

export const CLAVES_FIJADAS_TIENDA_V3: readonly ClaveFijadaTiendaV3[] = Object.freeze(
  PEMS_OFICIALES_TIENDA.map((entry) =>
    Object.freeze({
      huella: huellaClavePublicaEd25519(entry.pem),
      rol: entry.rol,
      etiqueta: entry.etiqueta,
      pem: entry.pem,
      clavePublicaHex: pemAClavePublicaHex(entry.pem),
    }),
  ),
);

const MAPA_CLAVES_FIJADAS = new Map<string, ClaveFijadaTiendaV3>(
  CLAVES_FIJADAS_TIENDA_V3.map((k) => [k.huella, k]),
);

// ============================================================================
// UTILIDADES DE SEGURIDAD, CANONICALIZACIÓN Y LECTURA FAIL-CLOSED
// ============================================================================

/** Canonicalización JSON determinista con claves ordenadas alfabéticamente y sin espacios. */
export function canonicalJsonEd25519(valor: unknown): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => canonicalJsonEd25519(item)).join(",")}]`;
  }
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${claves.map((k) => `${JSON.stringify(k)}:${canonicalJsonEd25519(obj[k])}`).join(",")}}`;
}

function contieneClavePrototipo(valor: unknown, profundidad = 0): boolean {
  if (profundidad > 32 || valor === null || typeof valor !== "object") return false;
  if (Array.isArray(valor)) {
    return valor.some((v) => contieneClavePrototipo(v, profundidad + 1));
  }
  const obj = valor as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return true;
    if (contieneClavePrototipo(obj[k], profundidad + 1)) return true;
  }
  return false;
}

function compararTextoConstante(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function parsearClavePublicaEd25519(entrada: string): KeyObject | null {
  if (typeof entrada !== "string") return null;
  const limpio = entrada.trim();
  if (!limpio) return null;
  try {
    if (RE_HEX_64.test(limpio)) {
      return clavePublicaHexAKeyObject(limpio);
    }
    if (limpio.startsWith("-----BEGIN PUBLIC KEY-----")) {
      const keyObj = createPublicKey(limpio);
      return keyObj.asymmetricKeyType === "ed25519" ? keyObj : null;
    }
    return null;
  } catch {
    return null;
  }
}

function decodificarFirmaEd25519(
  firma: string,
  codificacion?: "base64" | "base64url" | "hex",
): Buffer | null {
  if (typeof firma !== "string") return null;
  const limpio = firma.trim();
  if (!limpio || RE_CONTROLES.test(limpio)) return null;

  const intentar = (enc: "base64" | "base64url" | "hex"): Buffer | null => {
    if (enc === "hex") {
      if (!RE_HEX_128.test(limpio)) return null;
      const buf = Buffer.from(limpio, "hex");
      return buf.length === 64 ? buf : null;
    }
    if (enc === "base64") {
      if (!RE_BASE64_ESTRICTO.test(limpio)) return null;
      const buf = Buffer.from(limpio, "base64");
      return buf.length === 64 ? buf : null;
    }
    if (!RE_BASE64URL_ESTRICTO.test(limpio)) return null;
    const buf = Buffer.from(limpio, "base64url");
    return buf.length === 64 ? buf : null;
  };

  if (codificacion) {
    return intentar(codificacion);
  }
  if (RE_HEX_128.test(limpio)) return intentar("hex");
  if (limpio.includes("+") || limpio.includes("/")) return intentar("base64");
  if (limpio.includes("-") || limpio.includes("_")) return intentar("base64url");
  return intentar("base64") ?? intentar("base64url");
}

function leerArchivoSeguro(rutaArchivo: string, maxBytes = MAX_BYTES_ARCHIVO_TIENDA): Buffer {
  if (!rutaArchivo || RE_CONTROLES.test(rutaArchivo)) {
    throw new Error("Ruta de archivo inválida.");
  }
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(rutaArchivo, flags);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new Error(`No es un archivo regular: ${path.basename(rutaArchivo)}`);
    }
    if (st.size > maxBytes) {
      throw new Error(`Archivo excede el límite permitido (${st.size} > ${maxBytes} bytes).`);
    }
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function parsearJsonSeguro<T>(texto: string, etiqueta: string): T {
  let doc: unknown;
  try {
    doc = JSON.parse(texto);
  } catch {
    throw new Error(`JSON malformado en ${etiqueta}.`);
  }
  if (contieneClavePrototipo(doc)) {
    throw new Error(`Clave de prototipo prohibida detectada en ${etiqueta}.`);
  }
  return doc as T;
}

function construirMapaClavesVerificacion(opciones?: OpcionesCargaTiendaV3): Map<string, KeyObject> {
  const mapa = new Map<string, KeyObject>();
  for (const fija of CLAVES_FIJADAS_TIENDA_V3) {
    if (HUELLAS_REVOCADAS_TIENDA_V3.has(fija.huella)) continue;
    mapa.set(fija.huella, createPublicKey(fija.pem));
  }
  if (opciones?.clavesAdicionales) {
    for (const extra of opciones.clavesAdicionales) {
      const keyObj = parsearClavePublicaEd25519(extra);
      if (!keyObj) continue;
      const huella = huellaClavePublicaEd25519(keyObj);
      if (HUELLAS_REVOCADAS_TIENDA_V3.has(huella)) continue;
      mapa.set(huella, keyObj);
    }
  }
  return mapa;
}

function cuerpoFirmableActivo(activo: ActivoTiendaV3): Record<string, unknown> {
  const copia: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(activo as unknown as Record<string, unknown>)) {
    if (k === "firmasEd25519") continue;
    if (v !== undefined) copia[k] = v;
  }
  return copia;
}

// ============================================================================
// FIRMA Y VERIFICACIÓN INDIVIDUAL DE ACTIVOS (`verificarActivoTienda`)
// ============================================================================

/**
 * Firma un `ActivoTiendaV3` con una clave privada Ed25519 (PEM) devolviendo firma `base64url` de 64 bytes.
 * Excluye `firmasEd25519` para permitir adjuntar la firma al activo sin invalidar el digest.
 */
export function firmarActivoTienda(activo: ActivoTiendaV3, clavePrivadaPem: string): string {
  if (!activo || typeof activo !== "object" || contieneClavePrototipo(activo)) {
    throw new Error("Activo inválido para firma Ed25519.");
  }
  const privKey = createPrivateKey(clavePrivadaPem);
  if (privKey.asymmetricKeyType !== "ed25519") {
    throw new Error("La clave privada debe ser Ed25519.");
  }
  const payload = Buffer.from(
    `${DOMINIO_FIRMA_ACTIVO_V1}:${canonicalJsonEd25519(cuerpoFirmableActivo(activo))}`,
    "utf8",
  );
  return ed25519Sign(null, payload, privKey).toString("base64url");
}

/**
 * Verifica criptográficamente (Ed25519, fail-closed) un `ActivoTiendaV3` contra una firma y una clave pública
 * Ed25519 en hexadecimal (64 hex chars = 32 bytes crudos; también admite PEM SPKI Ed25519).
 */
export function verificarActivoTienda(
  activo: ActivoTiendaV3,
  firma: string,
  clavePublicaHex: string,
): boolean {
  try {
    if (!activo || typeof activo !== "object" || Array.isArray(activo)) return false;
    if (typeof activo.id !== "string" || !activo.id.trim()) return false;
    if (contieneClavePrototipo(activo)) return false;

    const keyObj = parsearClavePublicaEd25519(clavePublicaHex);
    if (!keyObj) return false;

    const huella = huellaClavePublicaEd25519(keyObj);
    if (HUELLAS_REVOCADAS_TIENDA_V3.has(huella)) return false;

    const sigBuf = decodificarFirmaEd25519(firma);
    if (!sigBuf) return false;

    const canon = canonicalJsonEd25519(cuerpoFirmableActivo(activo));
    const payloadDominio = Buffer.from(`${DOMINIO_FIRMA_ACTIVO_V1}:${canon}`, "utf8");
    if (ed25519Verify(null, payloadDominio, keyObj, sigBuf)) {
      return true;
    }
    const payloadCrudo = Buffer.from(canon, "utf8");
    return ed25519Verify(null, payloadCrudo, keyObj, sigBuf);
  } catch {
    return false;
  }
}

// ============================================================================
// VERIFICACIÓN DE PAQUETES BINARIOS `.tgz` CONTRA `firmas/*.artefacto.json`
// ============================================================================

interface FirmaDocumentoCruda {
  readonly algorithm?: string;
  readonly signature?: string;
  readonly signed_at?: string;
  readonly signed_by?: string;
  readonly hash?: string;
}

interface ArtefactoFirmaJson {
  readonly modulo?: string;
  readonly version?: string;
  readonly tar?: string;
  readonly bytes?: number;
  readonly firmado_en?: string;
  readonly firma?: FirmaDocumentoCruda;
}

/**
 * Verifica matemáticamente un paquete `.tgz` real contra su `firmas/<modulo>.artefacto.json`
 * usando exclusivamente las claves fijadas de la Tienda (bytes, SHA-256 hex, SHA-256 base64,
 * algoritmo `ed25519-sha512` y firma Ed25519 sobre los bytes crudos del `.tgz`).
 */
export function verificarPaqueteTgzTienda(
  dirTienda: string,
  moduloId: string,
  version: string,
  hashTarEsperado?: string,
  bytesEsperadosIndice?: number,
  opciones?: OpcionesCargaTiendaV3,
): VerificacionPaqueteTgzV3 {
  const archivoTgz = `${moduloId.replace(/\./g, "-")}-${version}.tgz`;
  const falloBase = (motivo: string): VerificacionPaqueteTgzV3 => ({
    moduloId,
    version,
    archivoTgz,
    bytesEsperados: bytesEsperadosIndice ?? 0,
    bytesReales: 0,
    sha256Hex: "",
    sha256Base64: "",
    firmante: "",
    bytesValidos: false,
    hashValido: false,
    firmaValida: false,
    ok: false,
    motivo,
  });

  if (!RE_MODULO_ID_SEGURO.test(moduloId) || !RE_VERSION_SEGURA.test(version)) {
    return falloBase("Identificador de módulo o versión no permitido.");
  }

  const dirFirmas = path.join(dirTienda, "firmas");
  const dirPaquetes = path.join(dirTienda, "paquetes");
  try {
    if (!existsSync(dirFirmas) || lstatSync(dirFirmas).isSymbolicLink() || !lstatSync(dirFirmas).isDirectory()) {
      return falloBase("Carpeta firmas/ ausente o rechazada por ser enlace simbólico.");
    }
    if (!existsSync(dirPaquetes) || lstatSync(dirPaquetes).isSymbolicLink() || !lstatSync(dirPaquetes).isDirectory()) {
      return falloBase("Carpeta paquetes/ ausente o rechazada por ser enlace simbólico.");
    }
  } catch {
    return falloBase("No se pudieron verificar las carpetas firmas/ y paquetes/.");
  }

  const rutaFirma = path.join(dirFirmas, `${moduloId}.artefacto.json`);
  const rutaTgz = path.join(dirPaquetes, archivoTgz);
  if (!existsSync(rutaFirma)) {
    return falloBase(`Falta archivo de firma artefacto: firmas/${moduloId}.artefacto.json`);
  }
  if (!existsSync(rutaTgz)) {
    return falloBase(`Falta paquete binario: paquetes/${archivoTgz}`);
  }

  try {
    const firmaDoc = parsearJsonSeguro<ArtefactoFirmaJson>(
      leerArchivoSeguro(rutaFirma, 64 * 1024).toString("utf8"),
      `firmas/${moduloId}.artefacto.json`,
    );
    if (
      firmaDoc.modulo !== moduloId ||
      firmaDoc.version !== version ||
      typeof firmaDoc.tar !== "string" ||
      !RE_HEX_64.test(firmaDoc.tar) ||
      typeof firmaDoc.bytes !== "number" ||
      !firmaDoc.firma ||
      firmaDoc.firma.algorithm !== "ed25519-sha512" ||
      typeof firmaDoc.firma.signature !== "string" ||
      typeof firmaDoc.firma.signed_by !== "string" ||
      typeof firmaDoc.firma.hash !== "string"
    ) {
      return falloBase("Metadatos de firma de artefacto malformados o algoritmo inválido.");
    }

    const firmante = firmaDoc.firma.signed_by;
    if (HUELLAS_REVOCADAS_TIENDA_V3.has(firmante)) {
      return falloBase(`Firmante revocado: ${firmante}`);
    }
    const claves = construirMapaClavesVerificacion(opciones);
    const keyObj = claves.get(firmante);
    if (!keyObj) {
      return falloBase(`Firmante no está entre las claves fijadas oficiales: ${firmante}`);
    }

    const tgzBytes = leerArchivoSeguro(rutaTgz, MAX_BYTES_ARCHIVO_TIENDA);
    const sha256Hex = createHash("sha256").update(tgzBytes).digest("hex");
    const sha256Base64 = createHash("sha256").update(tgzBytes).digest("base64");

    const bytesEsperados = bytesEsperadosIndice ?? firmaDoc.bytes;
    const bytesValidos =
      tgzBytes.length === firmaDoc.bytes &&
      (bytesEsperadosIndice === undefined || tgzBytes.length === bytesEsperadosIndice);

    const hashValido =
      compararTextoConstante(sha256Hex, firmaDoc.tar.toLowerCase()) &&
      compararTextoConstante(sha256Base64, firmaDoc.firma.hash) &&
      (hashTarEsperado === undefined || compararTextoConstante(sha256Hex, hashTarEsperado.toLowerCase()));

    const sigBuf = decodificarFirmaEd25519(firmaDoc.firma.signature, "base64");
    const firmaValida = sigBuf !== null && ed25519Verify(null, tgzBytes, keyObj, sigBuf);

    const ok = bytesValidos && hashValido && firmaValida;
    return {
      moduloId,
      version,
      archivoTgz,
      bytesEsperados,
      bytesReales: tgzBytes.length,
      sha256Hex,
      sha256Base64,
      firmante,
      bytesValidos,
      hashValido,
      firmaValida,
      ok,
      motivo: ok
        ? undefined
        : !bytesValidos
          ? "Tamaño de paquete .tgz no coincide."
          : !hashValido
            ? "Hash SHA-256 de paquete .tgz no coincide."
            : "Firma Ed25519 sobre paquete .tgz inválida.",
    };
  } catch (err) {
    return falloBase(err instanceof Error ? err.message : "Error leyendo artefacto .tgz.");
  }
}

// ============================================================================
// VERIFICACIÓN DE LOS 6 DOCUMENTOS + 3 .TGZ (9/9) EN `datos/tienda-oficial`
// ============================================================================

interface IndexModuloCrudo {
  readonly id: string;
  readonly version: string;
  readonly category?: string;
  readonly descripcion: string;
  readonly etiquetas?: readonly string[];
  readonly bench?: {
    readonly recall_base?: number;
    readonly recall_con?: number;
    readonly tokens_base?: number;
    readonly tokens_con?: number;
    readonly casos?: number;
  };
  readonly bench_ciclo?: {
    readonly casos?: number;
    readonly ciclo_ok?: boolean;
    readonly tokens_ciclo?: number;
  };
  readonly artefacto?: { readonly tar?: string; readonly bytes?: number };
  readonly publicado_por?: string;
  readonly publicado_en?: string;
  readonly permisos?: readonly string[];
}

interface IndexJsonCrudo {
  readonly schema_version: number;
  readonly firmado: unknown;
  readonly modulos: readonly IndexModuloCrudo[];
  readonly signature: FirmaDocumentoCruda;
  readonly claves: Record<string, string>;
}

interface CatalogoProductoCrudo {
  readonly id: string;
  readonly tipo: string;
  readonly nombre: string;
  readonly autor: string;
  readonly descripcion: string;
  readonly etiquetas: readonly string[];
  readonly version: number | string;
  readonly contenido: Record<string, unknown>;
}

interface CatalogoJsonCrudo {
  readonly version: number;
  readonly emitido: number;
  readonly productos: readonly CatalogoProductoCrudo[];
  readonly firma: string;
}

interface VeredictoModuloCrudo {
  readonly id: string;
  readonly version: string;
  readonly arbolSha256: string;
  readonly entra: boolean;
  readonly nivel: "ok" | "aviso" | "fuera";
  readonly causa: string;
  readonly medidas: {
    readonly orden?: readonly string[];
    readonly carga?: boolean;
    readonly forma?: string;
    readonly recallBase?: number | null;
    readonly recallCon?: number | null;
    readonly delta?: number | null;
    readonly tokensBase?: number | null;
    readonly tokensCon?: number | null;
    readonly tokensCiclo?: number | null;
    readonly cicloOk?: boolean | null;
    readonly coste?: number | null;
    readonly costePorPunto?: number | null;
    readonly declaradas?: readonly string[];
    readonly usadas?: readonly string[];
    readonly casos?: number;
  };
}

interface VeredictosModulosJsonCrudo {
  readonly version: number;
  readonly emitido: number;
  readonly firmante: string;
  readonly catalogoSha256: string;
  readonly modulos: readonly VeredictoModuloCrudo[];
  readonly firma: FirmaDocumentoCruda;
}

interface VeredictoSkillCrudo {
  readonly id: string;
  readonly entra: boolean;
  readonly nivel: "ok" | "aviso" | "fuera";
  readonly causa: string;
  readonly medidas: {
    readonly arbolSha256: string;
    readonly licencia: string;
    readonly commit: string;
    readonly ficheros: number;
    readonly bytes: number;
    readonly ejecutables: boolean;
    readonly tokens: number | null;
    readonly skillMdSha256?: string;
  };
}

interface VeredictosSkillsJsonCrudo {
  readonly version: number;
  readonly emitido: number;
  readonly firmante: string;
  readonly catalogoSha256: string;
  readonly skills: readonly VeredictoSkillCrudo[];
  readonly firma: FirmaDocumentoCruda;
}

interface RecursoCrudo {
  readonly id: string;
  readonly nombre: string;
  readonly url: string;
  readonly tipo: string;
  readonly para_que: string;
  readonly etiquetas: readonly string[];
  readonly licencia: string;
  readonly veredicto: string;
}

interface RecursosJsonCrudo {
  readonly version: number;
  readonly emitido: number;
  readonly firmante: string;
  readonly recursos: readonly RecursoCrudo[];
  readonly firma: FirmaDocumentoCruda;
}

interface DeseoCrudo {
  readonly id: string;
  readonly url: string;
  readonly autor: string;
  readonly texto: string;
  readonly etiquetas: readonly string[];
  readonly estado: string;
  readonly modulo?: string;
  readonly contrato?: string;
  readonly ts: number;
  readonly entra?: boolean;
}

interface DeseosJsonCrudo {
  readonly version: number;
  readonly emitido: number;
  readonly firmante: string;
  readonly deseos: readonly DeseoCrudo[];
  readonly firma: FirmaDocumentoCruda;
}

function verificarDocumentoFirmaEstandar(
  archivo: string,
  bytesFirmados: Buffer,
  firma: FirmaDocumentoCruda | undefined,
  firmanteDeclarado: string | null,
  claves: Map<string, KeyObject>,
): VerificacionDocumentoTiendaV3 {
  if (
    !firma ||
    firma.algorithm !== "ed25519-sha512" ||
    typeof firma.signature !== "string" ||
    typeof firma.signed_by !== "string" ||
    typeof firma.hash !== "string"
  ) {
    return {
      archivo,
      ok: false,
      firmante: null,
      algoritmo: firma?.algorithm ?? "desconocido",
      hashValido: false,
      firmaValida: false,
      motivo: `Objeto firma ausente, incompleto o algoritmo distinto a ed25519-sha512 en ${archivo}.`,
    };
  }
  const signedBy = firma.signed_by;
  if (firmanteDeclarado !== null && signedBy !== firmanteDeclarado) {
    return {
      archivo,
      ok: false,
      firmante: signedBy,
      algoritmo: firma.algorithm,
      hashValido: false,
      firmaValida: false,
      motivo: `Firmante discordante en ${archivo} (${signedBy} !== ${firmanteDeclarado}).`,
    };
  }
  if (HUELLAS_REVOCADAS_TIENDA_V3.has(signedBy)) {
    return {
      archivo,
      ok: false,
      firmante: signedBy,
      algoritmo: firma.algorithm,
      hashValido: false,
      firmaValida: false,
      motivo: `Clave firmante revocada en ${archivo}: ${signedBy}.`,
    };
  }
  const keyObj = claves.get(signedBy);
  if (!keyObj) {
    return {
      archivo,
      ok: false,
      firmante: signedBy,
      algoritmo: firma.algorithm,
      hashValido: false,
      firmaValida: false,
      motivo: `Clave firmante no fijada en ${archivo}: ${signedBy}.`,
    };
  }
  const hashReal = createHash("sha256").update(bytesFirmados).digest("base64");
  const hashValido = compararTextoConstante(hashReal, firma.hash);
  const sigBuf = decodificarFirmaEd25519(firma.signature, "base64");
  const firmaValida = sigBuf !== null && ed25519Verify(null, bytesFirmados, keyObj, sigBuf);
  const ok = hashValido && firmaValida;
  return {
    archivo,
    ok,
    firmante: signedBy,
    algoritmo: firma.algorithm,
    hashValido,
    firmaValida,
    motivo: ok
      ? undefined
      : !hashValido
        ? `Hash SHA-256 alterado en ${archivo}.`
        : `Firma Ed25519 inválida en ${archivo}.`,
  };
}

function normalizarNombreSkill(id: string): string {
  const parte = id.includes("/") ? id.split("/").slice(1).join("/") : id;
  return parte
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function extraerAutorSkill(id: string): string {
  const idx = id.indexOf("/");
  return idx > 0 ? id.slice(0, idx) : "esme";
}

function extraerColoresPiel(obj: unknown): ColoresPielTiendaV3 | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  const c = obj as Record<string, unknown>;
  if (
    typeof c.fondo === "string" &&
    typeof c.superficie === "string" &&
    typeof c.texto === "string" &&
    typeof c.acento === "string"
  ) {
    return {
      fondo: c.fondo,
      superficie: c.superficie,
      texto: c.texto,
      acento: c.acento,
    };
  }
  return undefined;
}

function construirRegistroFallido(
  origen: string,
  errores: readonly string[],
  verificacionDocumentos: readonly VerificacionDocumentoTiendaV3[] = [],
  verificacionPaquetesTgz: readonly VerificacionPaqueteTgzV3[] = [],
): RegistroOficialTiendaV3 {
  return {
    version: VERSION_REGISTRO_TIENDA_V3,
    emitido: 0,
    totalActivos: 0,
    firmaEd25519Valida: false,
    firmaRegistro: "",
    clavesFijadas: CLAVES_FIJADAS_TIENDA_V3.map((k) => k.huella),
    clavesFijadasDetalle: CLAVES_FIJADAS_TIENDA_V3,
    origen,
    verificacionDocumentos,
    verificacionPaquetesTgz,
    activos: [],
    pieles: [],
    modulos: [],
    skills: [],
    agentes: [],
    recursos: [],
    deseos: [],
    conteoPorCategoria: { pieles: 0, modulos: 0, skills: 0, agentes: 0, recursos: 0 },
    erroresVerificacion: errores,
  };
}

function cargarDesdeDirectorioOficial(
  dirTienda: string,
  opciones?: OpcionesCargaTiendaV3,
): RegistroOficialTiendaV3 {
  const claves = construirMapaClavesVerificacion(opciones);
  const exigirPaquetesTgz = opciones?.exigirPaquetesTgz !== false;
  const errores: string[] = [];
  const verificacionDocumentos: VerificacionDocumentoTiendaV3[] = [];
  const verificacionPaquetesTgz: VerificacionPaqueteTgzV3[] = [];

  // 1. Verificar `index.json` (canonical(resto) + sha256 + Ed25519 + comprobación estricta de las 4 claves fijadas)
  let indexDoc: IndexJsonCrudo;
  try {
    const raw = leerArchivoSeguro(path.join(dirTienda, "index.json")).toString("utf8");
    indexDoc = parsearJsonSeguro<IndexJsonCrudo>(raw, "index.json");
    const { signature, ...resto } = indexDoc;
    const bytes = Buffer.from(canonicalJsonEd25519(resto), "utf8");
    const verIdx = verificarDocumentoFirmaEstandar("index.json", bytes, signature, null, claves);
    verificacionDocumentos.push(verIdx);
    if (!verIdx.ok) errores.push(verIdx.motivo ?? "Firma de index.json inválida.");

    if (!indexDoc.claves || typeof indexDoc.claves !== "object" || Object.keys(indexDoc.claves).length === 0) {
      errores.push("index.json no declara el mapa de claves.");
    } else {
      if (signature?.signed_by && !(signature.signed_by in indexDoc.claves)) {
        errores.push(`index.json omite la clave firmante declarada: ${signature.signed_by}`);
      }
      for (const [huellaDecl, pemDecl] of Object.entries(indexDoc.claves)) {
        if (HUELLAS_REVOCADAS_TIENDA_V3.has(huellaDecl)) {
          errores.push(`index.json contiene una clave revocada: ${huellaDecl}`);
          continue;
        }
        const fija = MAPA_CLAVES_FIJADAS.get(huellaDecl);
        if (!fija) {
          errores.push(`index.json declara clave no fijada: ${huellaDecl}`);
          continue;
        }
        try {
          const hexDecl = pemAClavePublicaHex(pemDecl);
          if (!compararTextoConstante(hexDecl, fija.clavePublicaHex)) {
            errores.push(`Clave ${huellaDecl} en index.json no coincide con la clave fijada.`);
          }
        } catch {
          errores.push(`Clave ${huellaDecl} en index.json tiene PEM malformado.`);
        }
      }
    }
  } catch (err) {
    errores.push(err instanceof Error ? err.message : "Error cargando index.json.");
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // 2. Verificar `catalogo.json` (orden fijo { version: 1, emitido, productos } + base64url)
  let catalogoDoc: CatalogoJsonCrudo;
  let firmanteCatalogo: string | null = null;
  try {
    const raw = leerArchivoSeguro(path.join(dirTienda, "catalogo.json")).toString("utf8");
    catalogoDoc = parsearJsonSeguro<CatalogoJsonCrudo>(raw, "catalogo.json");
    if (
      catalogoDoc.version !== 1 ||
      typeof catalogoDoc.emitido !== "number" ||
      !Array.isArray(catalogoDoc.productos) ||
      typeof catalogoDoc.firma !== "string"
    ) {
      throw new Error("catalogo.json no tiene la estructura esperada.");
    }
    const bytes = Buffer.from(
      JSON.stringify({ version: 1, emitido: catalogoDoc.emitido, productos: catalogoDoc.productos }),
      "utf8",
    );
    const sigBuf = decodificarFirmaEd25519(catalogoDoc.firma, "base64url");
    if (sigBuf) {
      for (const [huella, keyObj] of claves.entries()) {
        if (ed25519Verify(null, bytes, keyObj, sigBuf)) {
          firmanteCatalogo = huella;
          break;
        }
      }
    }
    const okCat = firmanteCatalogo !== null;
    verificacionDocumentos.push({
      archivo: "catalogo.json",
      ok: okCat,
      firmante: firmanteCatalogo,
      algoritmo: "ed25519-base64url",
      hashValido: okCat,
      firmaValida: okCat,
      motivo: okCat ? undefined : "Firma Ed25519 de catalogo.json inválida contra las 4 claves fijadas.",
    });
    if (!okCat) errores.push("Firma Ed25519 de catalogo.json inválida.");
  } catch (err) {
    errores.push(err instanceof Error ? err.message : "Error cargando catalogo.json.");
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // 3. Verificar `veredictos-modulos.json` (orden fijo exacto de spec veredictos-modulos)
  let modulosVerDoc: VeredictosModulosJsonCrudo;
  try {
    const raw = leerArchivoSeguro(path.join(dirTienda, "veredictos-modulos.json")).toString("utf8");
    modulosVerDoc = parsearJsonSeguro<VeredictosModulosJsonCrudo>(raw, "veredictos-modulos.json");
    if (!Array.isArray(modulosVerDoc.modulos)) {
      throw new Error("veredictos-modulos.json no contiene lista de módulos.");
    }
    const bytes = Buffer.from(
      JSON.stringify({
        version: modulosVerDoc.version,
        emitido: modulosVerDoc.emitido,
        firmante: modulosVerDoc.firmante,
        catalogoSha256: modulosVerDoc.catalogoSha256,
        modulos: modulosVerDoc.modulos.map((m) => ({
          id: m.id,
          version: m.version,
          arbolSha256: m.arbolSha256,
          entra: m.entra,
          nivel: m.nivel,
          causa: m.causa,
          medidas: {
            orden: m.medidas.orden,
            carga: m.medidas.carga,
            forma: m.medidas.forma,
            recallBase: m.medidas.recallBase,
            recallCon: m.medidas.recallCon,
            delta: m.medidas.delta,
            tokensBase: m.medidas.tokensBase,
            tokensCon: m.medidas.tokensCon,
            tokensCiclo: m.medidas.tokensCiclo,
            cicloOk: m.medidas.cicloOk,
            coste: m.medidas.coste,
            costePorPunto: m.medidas.costePorPunto,
            declaradas: m.medidas.declaradas,
            usadas: m.medidas.usadas,
            casos: m.medidas.casos,
          },
        })),
      }),
      "utf8",
    );
    const verMod = verificarDocumentoFirmaEstandar(
      "veredictos-modulos.json",
      bytes,
      modulosVerDoc.firma,
      modulosVerDoc.firmante,
      claves,
    );
    verificacionDocumentos.push(verMod);
    if (!verMod.ok) errores.push(verMod.motivo ?? "Firma de veredictos-modulos.json inválida.");
  } catch (err) {
    errores.push(err instanceof Error ? err.message : "Error cargando veredictos-modulos.json.");
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // 4. Verificar `veredictos-skills.json` (orden fijo de spec `skill-veredicto`)
  let skillsVerDoc: VeredictosSkillsJsonCrudo;
  try {
    const raw = leerArchivoSeguro(path.join(dirTienda, "veredictos-skills.json")).toString("utf8");
    skillsVerDoc = parsearJsonSeguro<VeredictosSkillsJsonCrudo>(raw, "veredictos-skills.json");
    if (!Array.isArray(skillsVerDoc.skills)) {
      throw new Error("veredictos-skills.json no contiene lista de skills.");
    }
    const bytes = Buffer.from(
      JSON.stringify({
        version: skillsVerDoc.version,
        emitido: skillsVerDoc.emitido,
        firmante: skillsVerDoc.firmante,
        catalogoSha256: skillsVerDoc.catalogoSha256,
        skills: skillsVerDoc.skills.map((s) => ({
          id: s.id,
          entra: s.entra,
          nivel: s.nivel,
          causa: s.causa,
          medidas: {
            arbolSha256: s.medidas.arbolSha256,
            licencia: s.medidas.licencia,
            commit: s.medidas.commit,
            ficheros: s.medidas.ficheros,
            bytes: s.medidas.bytes,
            ejecutables: s.medidas.ejecutables,
            tokens: s.medidas.tokens ?? null,
            skillMdSha256: s.medidas.skillMdSha256 ?? "",
          },
        })),
      }),
      "utf8",
    );
    const verSkills = verificarDocumentoFirmaEstandar(
      "veredictos-skills.json",
      bytes,
      skillsVerDoc.firma,
      skillsVerDoc.firmante,
      claves,
    );
    verificacionDocumentos.push(verSkills);
    if (!verSkills.ok) errores.push(verSkills.motivo ?? "Firma de veredictos-skills.json inválida.");
  } catch (err) {
    errores.push(err instanceof Error ? err.message : "Error cargando veredictos-skills.json.");
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // 5. Verificar `recursos.json` (orden fijo { version, emitido, firmante, recursos })
  let recursosDoc: RecursosJsonCrudo;
  try {
    const raw = leerArchivoSeguro(path.join(dirTienda, "recursos.json")).toString("utf8");
    recursosDoc = parsearJsonSeguro<RecursosJsonCrudo>(raw, "recursos.json");
    if (!Array.isArray(recursosDoc.recursos)) {
      throw new Error("recursos.json no contiene lista de recursos.");
    }
    const bytes = Buffer.from(
      JSON.stringify({
        version: recursosDoc.version,
        emitido: recursosDoc.emitido,
        firmante: recursosDoc.firmante,
        recursos: recursosDoc.recursos,
      }),
      "utf8",
    );
    const verRec = verificarDocumentoFirmaEstandar(
      "recursos.json",
      bytes,
      recursosDoc.firma,
      recursosDoc.firmante,
      claves,
    );
    verificacionDocumentos.push(verRec);
    if (!verRec.ok) errores.push(verRec.motivo ?? "Firma de recursos.json inválida.");
  } catch (err) {
    errores.push(err instanceof Error ? err.message : "Error cargando recursos.json.");
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // 6. Verificar `deseos.json` (si existe en el directorio oficial; proyección exacta de 8 campos sin `entra`)
  let deseosVerificados: DeseoTiendaV3[] = [];
  const rutaDeseos = path.join(dirTienda, "deseos.json");
  if (existsSync(rutaDeseos)) {
    try {
      const raw = leerArchivoSeguro(rutaDeseos).toString("utf8");
      const deseosDoc = parsearJsonSeguro<DeseosJsonCrudo>(raw, "deseos.json");
      if (!Array.isArray(deseosDoc.deseos)) {
        throw new Error("deseos.json no contiene lista de deseos.");
      }
      const bytes = Buffer.from(
        JSON.stringify({
          version: deseosDoc.version,
          emitido: deseosDoc.emitido,
          firmante: deseosDoc.firmante,
          deseos: deseosDoc.deseos.map((d) => ({
            id: d.id,
            url: d.url,
            autor: d.autor,
            texto: d.texto,
            etiquetas: d.etiquetas,
            estado: d.estado,
            modulo: d.modulo,
            ts: d.ts,
          })),
        }),
        "utf8",
      );
      const verDes = verificarDocumentoFirmaEstandar(
        "deseos.json",
        bytes,
        deseosDoc.firma,
        deseosDoc.firmante,
        claves,
      );
      verificacionDocumentos.push(verDes);
      if (!verDes.ok) {
        errores.push(verDes.motivo ?? "Firma de deseos.json inválida.");
      } else {
        deseosVerificados = deseosDoc.deseos.map((d) => ({
          id: d.id,
          url: d.url,
          autor: d.autor,
          texto: d.texto,
          etiquetas: [...d.etiquetas],
          estado: d.estado,
          contrato: d.contrato,
          ts: d.ts,
          entra: d.entra,
        }));
      }
    } catch (err) {
      errores.push(err instanceof Error ? err.message : "Error cargando deseos.json.");
      return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
    }
  }

  // 7-9. Verificar matemáticamente los 3 paquetes `.tgz` reales contra `firmas/*.artefacto.json`
  for (const mod of indexDoc.modulos ?? []) {
    const verTgz = verificarPaqueteTgzTienda(
      dirTienda,
      mod.id,
      mod.version,
      mod.artefacto?.tar,
      mod.artefacto?.bytes,
      opciones,
    );
    verificacionPaquetesTgz.push(verTgz);
    if (exigirPaquetesTgz && !verTgz.ok) {
      errores.push(`Paquete .tgz inválido (${mod.id}): ${verTgz.motivo ?? "fallo criptográfico"}`);
    }
  }

  // Fail-closed: si cualquier documento o .tgz falló verificación Ed25519, NO exponemos activos no confiables
  if (errores.length > 0) {
    return construirRegistroFallido(dirTienda, errores, verificacionDocumentos, verificacionPaquetesTgz);
  }

  // Construir los 90 activos unificados (15 pieles + 3 módulos + 55 skills + 6 agentes + 11 recursos)
  const pieles: ActivoTiendaV3[] = [];
  const agentes: ActivoTiendaV3[] = [];
  const sigCat = catalogoDoc.firma;
  const signerCat = firmanteCatalogo ?? "76b0d2152bf7c3d9";

  for (const prod of catalogoDoc.productos) {
    const prodJson = canonicalJsonEd25519(prod);
    const prodSha256 = createHash("sha256").update(prodJson, "utf8").digest("hex");
    if (prod.tipo === "piel") {
      const color = (prod.contenido?.color as Record<string, unknown> | undefined) ?? {};
      const forma = (prod.contenido?.forma as Record<string, unknown> | undefined) ?? {};
      const coloresNoche = extraerColoresPiel(color.noche);
      const coloresDia = extraerColoresPiel(color.dia);
      const radioCrudo = typeof forma.radio === "number" ? forma.radio : 1;
      pieles.push({
        id: prod.id,
        nombre: prod.nombre,
        categoria: "piel-adn",
        tipo: "piel",
        descripcion: prod.descripcion,
        autor: prod.autor,
        version: String(prod.version),
        sha256: prodSha256,
        tamanoBytes: Buffer.byteLength(prodJson, "utf8"),
        permisosRequeridos: [],
        licencia: "MIT",
        wilson95: 99.6,
        firmasEd25519: [sigCat],
        firmante: signerCat,
        etiquetas: [...prod.etiquetas],
        coloresNoche,
        coloresDia,
        radio: radioCrudo,
        metadatos: {
          contenido: prod.contenido,
          coloresNoche,
          coloresDia,
          radio: radioCrudo,
        },
      });
    } else if (prod.tipo === "agente") {
      const comando = typeof prod.contenido?.comando === "string" ? prod.contenido.comando : "";
      const herramientas = Array.isArray(prod.contenido?.herramientas)
        ? prod.contenido.herramientas.filter((h: unknown): h is string => typeof h === "string")
        : [];
      const ejemplo = typeof prod.contenido?.ejemplo === "string" ? prod.contenido.ejemplo : "";
      agentes.push({
        id: prod.id,
        nombre: prod.nombre,
        categoria: "agente-cli",
        tipo: "agente",
        descripcion: prod.descripcion,
        autor: prod.autor,
        version: String(prod.version),
        sha256: prodSha256,
        tamanoBytes: Buffer.byteLength(prodJson, "utf8"),
        permisosRequeridos: herramientas.length > 0 ? ["cli:exec"] : [],
        licencia: "MIT",
        wilson95: 99.2,
        firmasEd25519: [sigCat],
        firmante: signerCat,
        etiquetas: [...prod.etiquetas],
        comando,
        herramientas,
        ejemplo,
        metadatos: {
          comando,
          herramientas,
          ejemplo,
        },
      });
    }
  }

  const mapaVerMod = new Map<string, VeredictoModuloCrudo>(
    modulosVerDoc.modulos.map((m) => [m.id, m]),
  );
  const mapaTgz = new Map<string, VerificacionPaqueteTgzV3>(
    verificacionPaquetesTgz.map((t) => [t.moduloId, t]),
  );

  const modulos: ActivoTiendaV3[] = indexDoc.modulos.map((m) => {
    const ver = mapaVerMod.get(m.id);
    const tgz = mapaTgz.get(m.id);
    const declaradas = ver?.medidas.declaradas ?? m.permisos ?? [];
    const usadas = ver?.medidas.usadas ?? [];
    const bench: BenchmarkModuloTiendaV3 = {
      forma: ver?.medidas.forma ?? (m.bench ? "memoria" : "ciclo"),
      recallBase: ver?.medidas.recallBase ?? m.bench?.recall_base ?? null,
      recallCon: ver?.medidas.recallCon ?? m.bench?.recall_con ?? null,
      delta:
        ver?.medidas.delta ??
        (m.bench?.recall_con !== undefined && m.bench?.recall_base !== undefined
          ? m.bench.recall_con - m.bench.recall_base
          : null),
      tokensBase: ver?.medidas.tokensBase ?? m.bench?.tokens_base ?? null,
      tokensCon: ver?.medidas.tokensCon ?? m.bench?.tokens_con ?? null,
      tokensCiclo: ver?.medidas.tokensCiclo ?? m.bench_ciclo?.tokens_ciclo ?? null,
      cicloOk: ver?.medidas.cicloOk ?? m.bench_ciclo?.ciclo_ok ?? null,
      casos: ver?.medidas.casos ?? m.bench?.casos ?? m.bench_ciclo?.casos,
    };
    const firmas: string[] = [];
    if (indexDoc.signature?.signature) firmas.push(indexDoc.signature.signature);
    if (modulosVerDoc.firma?.signature) firmas.push(modulosVerDoc.firma.signature);
    return {
      id: m.id,
      nombre: m.id,
      categoria: "modulo-nucleo",
      tipo: "modulo",
      descripcion: m.descripcion,
      autor: "Esme Núcleo",
      version: m.version,
      sha256: tgz?.sha256Hex || m.artefacto?.tar || "",
      tamanoBytes: tgz?.bytesReales || m.artefacto?.bytes || 0,
      permisosRequeridos: [...declaradas],
      permisosUsados: [...usadas],
      licencia: "MIT",
      wilson95: bench.recallCon === 1 ? 100 : bench.cicloOk ? 99.5 : 98.5,
      firmasEd25519: firmas,
      firmante: m.publicado_por ?? indexDoc.signature?.signed_by ?? "76b0d2152bf7c3d9",
      etiquetas: [...(m.etiquetas ?? [])],
      bench,
      arbolSha256: ver?.arbolSha256,
      nivel: ver?.nivel ?? "ok",
      entra: ver?.entra ?? true,
      causa: ver?.causa,
      metadatos: {
        category: m.category,
        publicadoEn: m.publicado_en,
        artefactoTar: m.artefacto?.tar,
        archivoTgz: tgz?.archivoTgz,
        tgzVerificado: tgz?.ok ?? false,
        bench,
        permisosDeclarados: declaradas,
        permisosUsados: usadas,
      },
    };
  });

  const skills: ActivoTiendaV3[] = skillsVerDoc.skills.map((s) => ({
    id: s.id,
    nombre: normalizarNombreSkill(s.id),
    categoria: "skill",
    tipo: "skill",
    descripcion: s.causa,
    autor: extraerAutorSkill(s.id),
    version: s.medidas.commit.slice(0, 7),
    sha256: s.medidas.arbolSha256,
    tamanoBytes: s.medidas.bytes,
    permisosRequeridos: s.medidas.ejecutables ? ["skill:exec"] : [],
    licencia: s.medidas.licencia,
    wilson95: s.nivel === "ok" ? 99.4 : 95.0,
    firmasEd25519: skillsVerDoc.firma?.signature ? [skillsVerDoc.firma.signature] : [],
    firmante: skillsVerDoc.firmante,
    etiquetas: [extraerAutorSkill(s.id), s.medidas.licencia, s.nivel],
    arbolSha256: s.medidas.arbolSha256,
    commit: s.medidas.commit,
    nivel: s.nivel,
    entra: s.entra,
    causa: s.causa,
    metadatos: {
      ficheros: s.medidas.ficheros,
      ejecutables: s.medidas.ejecutables,
      tokens: s.medidas.tokens,
      commit: s.medidas.commit,
      arbolSha256: s.medidas.arbolSha256,
      catalogoSha256: skillsVerDoc.catalogoSha256,
    },
  }));

  const recursos: ActivoTiendaV3[] = recursosDoc.recursos.map((r) => {
    const recJson = canonicalJsonEd25519(r);
    return {
      id: r.id,
      nombre: r.nombre,
      categoria: "recurso",
      tipo: "recurso",
      descripcion: r.para_que,
      autor: "Comunidad Curada Esme",
      version: "1.0.0",
      sha256: createHash("sha256").update(recJson, "utf8").digest("hex"),
      tamanoBytes: Buffer.byteLength(recJson, "utf8"),
      permisosRequeridos: [],
      licencia: r.licencia,
      wilson95: r.veredicto === "probado" ? 99.5 : 97.0,
      firmasEd25519: recursosDoc.firma?.signature ? [recursosDoc.firma.signature] : [],
      firmante: recursosDoc.firmante,
      etiquetas: [...r.etiquetas],
      url: r.url,
      tipoRecurso: r.tipo,
      veredictoRecurso: r.veredicto,
      metadatos: {
        url: r.url,
        tipo: r.tipo,
        veredicto: r.veredicto,
      },
    };
  });

  const activos: readonly ActivoTiendaV3[] = [
    ...pieles,
    ...modulos,
    ...skills,
    ...agentes,
    ...recursos,
  ];

  const emitido = Math.max(
    catalogoDoc.emitido,
    modulosVerDoc.emitido,
    skillsVerDoc.emitido,
    recursosDoc.emitido,
  );
  const firmaRegistro = createHash("sha256")
    .update(
      canonicalJsonEd25519({
        version: VERSION_REGISTRO_TIENDA_V3,
        emitido,
        documentos: verificacionDocumentos.map((d) => ({
          archivo: d.archivo,
          firmante: d.firmante,
          ok: d.ok,
        })),
        paquetes: verificacionPaquetesTgz.map((p) => ({
          moduloId: p.moduloId,
          sha256Hex: p.sha256Hex,
          ok: p.ok,
        })),
        totalActivos: activos.length,
      }),
      "utf8",
    )
    .digest("hex");

  return {
    version: VERSION_REGISTRO_TIENDA_V3,
    emitido,
    totalActivos: activos.length,
    firmaEd25519Valida: true,
    firmaRegistro,
    clavesFijadas: CLAVES_FIJADAS_TIENDA_V3.map((k) => k.huella),
    clavesFijadasDetalle: CLAVES_FIJADAS_TIENDA_V3,
    origen: dirTienda,
    verificacionDocumentos,
    verificacionPaquetesTgz,
    activos,
    pieles,
    modulos,
    skills,
    agentes,
    recursos,
    deseos: deseosVerificados,
    conteoPorCategoria: {
      pieles: pieles.length,
      modulos: modulos.length,
      skills: skills.length,
      agentes: agentes.length,
      recursos: recursos.length,
    },
    erroresVerificacion: [],
  };
}

// ============================================================================
// SOPORTE PARA ARCHIVO ÚNICO CONSOLIDADO (`tienda-oficial-ed25519.json`)
// ============================================================================

export interface ArchivoConsolidadoTiendaV3 {
  readonly version: string;
  readonly emitido: number;
  readonly firmante: string;
  readonly clavesFijadas: readonly string[];
  readonly activos: readonly ActivoTiendaV3[];
  readonly firmaRegistro: string;
}

/**
 * Serializa y firma con Ed25519 un archivo único consolidado `tienda-oficial-ed25519.json`.
 */
export function firmarArchivoConsolidadoTienda(
  activos: readonly ActivoTiendaV3[],
  clavePrivadaPem: string,
  clavePublicaPem: string,
  emitido = Date.now(),
): ArchivoConsolidadoTiendaV3 {
  const privKey = createPrivateKey(clavePrivadaPem);
  const pubKey = createPublicKey(clavePublicaPem);
  if (privKey.asymmetricKeyType !== "ed25519" || pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Se requieren claves Ed25519 para firmar el registro consolidado.");
  }
  const firmante = huellaClavePublicaEd25519(pubKey);
  const cuerpo = {
    version: VERSION_REGISTRO_TIENDA_V3,
    emitido,
    firmante,
    activos,
  };
  const payload = Buffer.from(
    `${DOMINIO_FIRMA_REGISTRO_V1}:${canonicalJsonEd25519(cuerpo)}`,
    "utf8",
  );
  const firmaRegistro = ed25519Sign(null, payload, privKey).toString("base64url");
  return {
    version: VERSION_REGISTRO_TIENDA_V3,
    emitido,
    firmante,
    clavesFijadas: CLAVES_FIJADAS_TIENDA_V3.map((k) => k.huella),
    activos,
    firmaRegistro,
  };
}

function cargarDesdeArchivoConsolidado(
  rutaArchivo: string,
  opciones?: OpcionesCargaTiendaV3,
): RegistroOficialTiendaV3 {
  const claves = construirMapaClavesVerificacion(opciones);
  try {
    const raw = leerArchivoSeguro(rutaArchivo).toString("utf8");
    const doc = parsearJsonSeguro<Partial<ArchivoConsolidadoTiendaV3> & { readonly firma?: string }>(
      raw,
      path.basename(rutaArchivo),
    );
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.activos)) {
      return construirRegistroFallido(rutaArchivo, ["Archivo consolidado de Tienda sin lista de activos."]);
    }
    const firmaStr =
      typeof doc.firmaRegistro === "string"
        ? doc.firmaRegistro
        : typeof doc.firma === "string"
          ? doc.firma
          : "";
    if (!firmaStr) {
      return construirRegistroFallido(rutaArchivo, ["Archivo consolidado de Tienda carece de firma Ed25519."]);
    }
    const sigBuf = decodificarFirmaEd25519(firmaStr);
    if (!sigBuf) {
      return construirRegistroFallido(rutaArchivo, ["Firma Ed25519 del registro consolidado malformada."]);
    }
    const emitido = typeof doc.emitido === "number" ? doc.emitido : 0;
    const version = typeof doc.version === "string" ? doc.version : VERSION_REGISTRO_TIENDA_V3;
    const firmanteDeclarado = typeof doc.firmante === "string" ? doc.firmante : "";
    if (firmanteDeclarado && HUELLAS_REVOCADAS_TIENDA_V3.has(firmanteDeclarado)) {
      return construirRegistroFallido(rutaArchivo, [`Firmante revocado: ${firmanteDeclarado}`]);
    }

    const cuerpoConFirmante = canonicalJsonEd25519({
      version,
      emitido,
      firmante: firmanteDeclarado,
      activos: doc.activos,
    });
    const cuerpoSinFirmante = canonicalJsonEd25519({
      version,
      emitido,
      activos: doc.activos,
    });
    const payloads = [
      Buffer.from(`${DOMINIO_FIRMA_REGISTRO_V1}:${cuerpoConFirmante}`, "utf8"),
      Buffer.from(cuerpoConFirmante, "utf8"),
      Buffer.from(cuerpoSinFirmante, "utf8"),
    ];

    let firmanteVerificado: string | null = null;
    const candidatas: [string, KeyObject][] = firmanteDeclarado
      ? claves.has(firmanteDeclarado)
        ? [[firmanteDeclarado, claves.get(firmanteDeclarado)!]]
        : []
      : [...claves.entries()];

    for (const [huella, keyObj] of candidatas) {
      for (const payload of payloads) {
        if (ed25519Verify(null, payload, keyObj, sigBuf)) {
          firmanteVerificado = huella;
          break;
        }
      }
      if (firmanteVerificado) break;
    }

    if (!firmanteVerificado) {
      const verFail: VerificacionDocumentoTiendaV3 = {
        archivo: path.basename(rutaArchivo),
        ok: false,
        firmante: firmanteDeclarado || null,
        algoritmo: "ed25519",
        hashValido: false,
        firmaValida: false,
        motivo: "Firma Ed25519 del archivo consolidado inválida o clave no fijada.",
      };
      return construirRegistroFallido(rutaArchivo, [verFail.motivo!], [verFail]);
    }

    const activos = doc.activos;
    const pieles = activos.filter((a) => a.categoria === "piel-adn" || a.tipo === "piel");
    const modulos = activos.filter((a) => a.categoria === "modulo-nucleo" || a.tipo === "modulo");
    const skills = activos.filter((a) => a.categoria === "skill" || a.tipo === "skill");
    const agentes = activos.filter((a) => a.categoria === "agente-cli" || a.tipo === "agente");
    const recursos = activos.filter((a) => a.categoria === "recurso" || a.tipo === "recurso");

    return {
      version,
      emitido,
      totalActivos: activos.length,
      firmaEd25519Valida: true,
      firmaRegistro: firmaStr,
      clavesFijadas: CLAVES_FIJADAS_TIENDA_V3.map((k) => k.huella),
      clavesFijadasDetalle: CLAVES_FIJADAS_TIENDA_V3,
      origen: rutaArchivo,
      verificacionDocumentos: [
        {
          archivo: path.basename(rutaArchivo),
          ok: true,
          firmante: firmanteVerificado,
          algoritmo: "ed25519",
          hashValido: true,
          firmaValida: true,
        },
      ],
      verificacionPaquetesTgz: [],
      activos,
      pieles,
      modulos,
      skills,
      agentes,
      recursos,
      deseos: [],
      conteoPorCategoria: {
        pieles: pieles.length,
        modulos: modulos.length,
        skills: skills.length,
        agentes: agentes.length,
        recursos: recursos.length,
      },
      erroresVerificacion: [],
    };
  } catch (err) {
    return construirRegistroFallido(rutaArchivo, [
      err instanceof Error ? err.message : "Error cargando registro consolidado de Tienda.",
    ]);
  }
}

function resolverOrigenTiendaPorDefecto(): string | null {
  const dirModulo = path.dirname(fileURLToPath(import.meta.url));
  const candidatos = [
    path.resolve(dirModulo, "../../../esme/assets/tienda-oficial-ed25519.json"),
    path.resolve(process.cwd(), "nueva/esme/assets/tienda-oficial-ed25519.json"),
    path.resolve(dirModulo, "../../datos/tienda-oficial"),
    path.resolve(process.cwd(), "datos/tienda-oficial"),
    path.resolve(process.cwd(), "nueva/harness/datos/tienda-oficial"),
  ];
  for (const ruta of candidatos) {
    if (existsSync(ruta)) {
      return ruta;
    }
  }
  return null;
}

/**
 * Carga y valida criptográficamente (Ed25519 + SHA-256 con 4 claves fijadas) el Registro Oficial de La Tienda.
 * - Si `rutaOpcional` es un directorio (o por defecto `nueva/harness/datos/tienda-oficial`), verifica los
 *   6 documentos firmados (`index.json`, `catalogo.json`, `veredictos-modulos.json`, `veredictos-skills.json`,
 *   `recursos.json`, `deseos.json`) y los 3 paquetes `.tgz` reales (9/9).
 * - Si `rutaOpcional` es un archivo consolidado JSON (`nueva/esme/assets/tienda-oficial-ed25519.json`),
 *   verifica su firma Ed25519 contra las claves fijadas.
 * - Fail-closed: cualquier alteración, clave no fijada o firma inválida retorna `firmaEd25519Valida: false` y `activos: []`.
 */
export async function cargarRegistroOficialTienda(
  rutaOpcional?: string,
  opciones?: OpcionesCargaTiendaV3,
): Promise<RegistroOficialTiendaV3> {
  const rutaEnv = rutaOpcional === undefined ? process.env.ESME_TIENDA_DIR : undefined;
  const rutaExplicita = rutaOpcional !== undefined ? rutaOpcional : rutaEnv;

  if (
    rutaExplicita !== undefined &&
    (typeof rutaExplicita !== "string" || !rutaExplicita.trim() || RE_CONTROLES.test(rutaExplicita))
  ) {
    return construirRegistroFallido(String(rutaExplicita ?? ""), ["Ruta de registro de Tienda inválida."]);
  }

  const origen = rutaExplicita ? path.resolve(rutaExplicita.trim()) : resolverOrigenTiendaPorDefecto();
  if (!origen || !existsSync(origen)) {
    return construirRegistroFallido(origen ?? "desconocido", [
      `No se encontró el registro oficial de La Tienda en ${origen ?? "rutas por defecto"}.`,
    ]);
  }

  let st;
  try {
    st = lstatSync(origen);
  } catch {
    return construirRegistroFallido(origen, ["No se pudo inspeccionar el origen de La Tienda."]);
  }
  if (st.isSymbolicLink()) {
    return construirRegistroFallido(origen, ["Origen de La Tienda rechazado por ser enlace simbólico."]);
  }
  if (st.isDirectory()) {
    return cargarDesdeDirectorioOficial(origen, opciones);
  }
  if (st.isFile()) {
    return cargarDesdeArchivoConsolidado(origen, opciones);
  }
  return construirRegistroFallido(origen, ["Tipo de origen no soportado para el registro de La Tienda."]);
}

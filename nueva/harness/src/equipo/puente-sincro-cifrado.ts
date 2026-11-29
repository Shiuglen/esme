// Relé de Sincronización CRDT Cifrado E2E Zero-Knowledge (`AES-256-GCM` + `HKDF-SHA256` + `Ed25519`):
// - Cifra de extremo a extremo cada delta Merkle o snapshot CRDT de `AlmacenCRDTLocalFirst` entre
//   PC ↔ Móvil PWA/iOS ↔ Equipo / Nodo `133` (`Faro`).
// - **AEAD estricto**: `AES-256-GCM` con `iv` CSPRNG único de 96 bits (12 bytes), `authTag` obligatorio
//   de 128 bits (16 bytes), codificación `base64url` estrictamente canónica (0 maleabilidad de bits finales)
//   y AAD canónico vinculando `(version, equipoId, epoca, idSobre, nodoEmisor, miembroEmisor, keyIdEmisor,
//   tipoRecurso, merkleRaiz, creadoEn)` para impedir cualquier trasplante entre épocas, equipos o recursos.
// - **Encrypt-then-Sign / Verify-then-Decrypt** en AMBOS extremos (relé ciego + dispositivo receptor):
//   firma `Ed25519` del dispositivo emisor verificada con su llave pública registrada ANTES de almacenar en el
//   relé o descifrar en el nodo + ventana temporal y caché fail-closed anti-replay (sin evicción FIFO de nonces vivos).
// - **Zero-Knowledge y Revocación con Rotación de Época (`HKDF-SHA256`)**: el relé almacena únicamente
//   sobres opacos cifrados y llaves públicas Ed25519 de verificación (0 texto claro, 0 llaves AES/HKDF).
//   Al revocar un miembro (`MenteEquipo.revocarMiembro`), `rotarEpocaClaveEquipo` avanza `epoca + 1`
//   con secreto CSPRNG independiente: el revocado no puede inyectar, reutilizar su llave ni descifrar `epoca + 1`.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";
import {
  AlmacenCRDTLocalFirst,
  type ArbolMerkleCRDT,
  type DeltaMinimoCRDT,
  type EstadoCRDT,
} from "../inmunidad/sincronizacion-crdt.js";
import type { MenteEquipo } from "./mente-equipo.js";

export const TIPOS_RECURSO_SINCRO = [
  "crdt-delta",
  "crdt-estado",
  "vacuna-inmune",
  "encargo-equipo",
] as const;
export type TipoRecursoSincro = (typeof TIPOS_RECURSO_SINCRO)[number];

export const LONGITUD_IV_GCM_BYTES = 12; // 96 bits
export const LONGITUD_TAG_GCM_BYTES = 16; // 128 bits
export const LONGITUD_CLAVE_AES_BYTES = 32; // 256 bits
export const MAX_BYTES_SOBRE_CIFRADO = 2 * 1024 * 1024; // 2 MiB
export const VENTANA_ANTIREPLAY_DEFECTO_MS = 24 * 60 * 60 * 1000; // 24 h
export const MAX_DERIVA_FUTURA_SOBRE_MS = 5 * 60 * 1000; // 5 min
export const MAX_NONCES_ANTIREPLAY = 50_000;
export const MAX_SOBRES_RELE_POR_EQUIPO = 20_000;

const DOMINIO_SALT_EPOCA_V1 = "esme-zk-salt-epoca-v1";
const DOMINIO_HKDF_INFO_V1 = "esme-zk-aes256gcm-v1";
const DOMINIO_AAD_SOBRE_V1 = "esme-zk-aad-v1";
const DOMINIO_FIRMA_SOBRE_V1 = "esme-zk-sobre-ed25519-v1";
const DOMINIO_AVISO_RELE_V1 = "esme-zk-aviso-rele-v1";

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_NODO_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;
const RE_KEY_ID = /^[a-f0-9]{32}$/;
const RE_BASE64URL = /^[A-Za-z0-9_-]+$/;

export interface ParLlavesDispositivoEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface RegistroDispositivoEquipo {
  readonly nodoId: string;
  readonly miembroId: string;
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly activo: boolean;
}

export interface MaterialEpocaCifrado {
  readonly equipoId: string;
  readonly epoca: number;
  /** Secreto CSPRNG de 32 bytes (exclusivo de dispositivos autorizados; JAMÁS se envía al relé). */
  readonly secretoEpoca: Uint8Array;
  /** Sal pública determinista de 32 bytes en hex (64 chars) para HKDF-SHA256. */
  readonly saltEpocaHex: string;
  readonly iniciadaEn: string;
  /** Huella pública no sensible del metadato de época (encadenada con la época anterior). */
  readonly huellaEpocaSha256: string;
  readonly huellaEpocaAnteriorSha256?: string;
  readonly motivoRotacion?: string;
}

export interface AADMetadatosSobre {
  readonly version: 1;
  readonly equipoId: string;
  readonly epoca: number;
  readonly idSobre: string;
  readonly nodoEmisor: string;
  readonly miembroEmisor: string;
  readonly keyIdEmisor: string;
  readonly tipoRecurso: TipoRecursoSincro;
  readonly merkleRaiz: string;
  readonly creadoEn: string;
}

/** Sobre completamente opaco almacenado y reenviado por el relé Zero-Knowledge (0 texto claro, 0 llaves). */
export interface SobreCifradoE2E {
  readonly version: 1;
  readonly algoritmo: "aes-256-gcm";
  readonly kdf: "hkdf-sha256";
  readonly aad: AADMetadatosSobre;
  readonly ivBase64Url: string;
  readonly ciphertextBase64Url: string;
  readonly authTagBase64Url: string;
  readonly firmaEd25519Base64Url: string;
}

export interface AvisoPoliticaReleEd25519 {
  readonly payload: {
    readonly version: 1;
    readonly equipoId: string;
    readonly epocaMinima: number;
    /** Llaves públicas Ed25519 de dispositivos activos (solo verificación; 0 secretos AES/HKDF). */
    readonly dispositivosActivos: readonly RegistroDispositivoEquipo[];
    readonly miembrosRevocados: readonly string[];
    readonly dispositivosRevocados: readonly string[];
    readonly emitidoPorKeyId: string;
    readonly emitidoEn: string;
  };
  readonly selloSha256: string;
  readonly firmaEd25519Base64Url: string;
}

export interface SobreEnRele {
  readonly secuencia: number;
  readonly recibidoEn: string;
  readonly sobre: SobreCifradoE2E;
}

export type ResultadoDescifradoSobre<T = unknown> =
  | {
      readonly ok: true;
      readonly cargaUtil: T;
      readonly aad: AADMetadatosSobre;
    }
  | {
      readonly ok: false;
      readonly bloqueadoPor: string;
      readonly motivo: string;
    };

export interface ResultadoSincronizacionNodo {
  readonly aplicados: number;
  readonly omitidosPropios: number;
  readonly rechazados: readonly { readonly secuencia: number; readonly bloqueadoPor: string; readonly motivo: string }[];
  readonly ultimaSecuencia: number;
  readonly raizMerkleLocal: string;
}

// ── Utilidades puras internas (sin fugas de claves, 0 maleabilidad base64url, 0 prototype pollution) ──

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function decodificarBase64UrlCanonico(str: unknown, longitudEsperada?: number): Buffer | null {
  if (typeof str !== "string" || str.length === 0 || !RE_BASE64URL.test(str)) {
    return null;
  }
  const buf = Buffer.from(str, "base64url");
  // Exigir codificación canónica exacta: bloquea cualquier maleabilidad de los bits finales no usados
  if (buf.toString("base64url") !== str) {
    return null;
  }
  if (longitudEsperada !== undefined && buf.length !== longitudEsperada) {
    return null;
  }
  return buf;
}

function esObjetoPlanoSeguro(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.getOwnPropertySymbols(x).length > 0) return false;
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

function verificarSinPrototipoProfundo(x: unknown, profundidad = 0, visitados = new WeakSet<object>()): boolean {
  if (profundidad > 24) return false;
  if (x === null || typeof x !== "object") return true;
  if (visitados.has(x)) return false;
  visitados.add(x);
  try {
    if (Array.isArray(x)) {
      if (Object.getOwnPropertySymbols(x).length > 0) return false;
      return x.every((el) => verificarSinPrototipoProfundo(el, profundidad + 1, visitados));
    }
    if (!esObjetoPlanoSeguro(x)) return false;
    for (const k of Object.getOwnPropertyNames(x)) {
      if (!verificarSinPrototipoProfundo(x[k], profundidad + 1, visitados)) return false;
    }
    return true;
  } finally {
    visitados.delete(x);
  }
}

function jsonCanonicoZK(x: unknown, profundidad = 0): string {
  if (profundidad > 24) throw new Error("profundidad máxima excedida en serialización canónica");
  if (x === null || x === undefined) return "null";
  if (typeof x === "boolean" || typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number") {
    if (!Number.isFinite(x)) throw new Error("número no finito prohibido en carga criptográfica");
    return JSON.stringify(Object.is(x, -0) ? 0 : x);
  }
  if (Array.isArray(x)) {
    return `[${x.map((el) => jsonCanonicoZK(el, profundidad + 1)).join(",")}]`;
  }
  if (!esObjetoPlanoSeguro(x)) {
    throw new Error("objeto inválido o con clave de prototipo prohibida");
  }
  const ks = Object.keys(x)
    .filter((k) => !CLAVES_PROTOTIPO_PROHIBIDAS.has(k) && x[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoZK(x[k], profundidad + 1)}`).join(",")}}`;
}

function clonarMaterialEpoca(m: MaterialEpocaCifrado): MaterialEpocaCifrado {
  return {
    equipoId: m.equipoId,
    epoca: m.epoca,
    secretoEpoca: new Uint8Array(m.secretoEpoca),
    saltEpocaHex: m.saltEpocaHex,
    iniciadaEn: m.iniciadaEn,
    huellaEpocaSha256: m.huellaEpocaSha256,
    ...(m.huellaEpocaAnteriorSha256 !== undefined ? { huellaEpocaAnteriorSha256: m.huellaEpocaAnteriorSha256 } : {}),
    ...(m.motivoRotacion !== undefined ? { motivoRotacion: m.motivoRotacion } : {}),
  };
}

function validarKeyPairEd25519(llaves: ParLlavesDispositivoEd25519): ReturnType<typeof createPrivateKey> {
  if (!esObjetoPlanoSeguro(llaves)) {
    throw new Error("llaves Ed25519 inválidas");
  }
  if (typeof llaves.clavePrivadaPem !== "string" || typeof llaves.clavePublicaPem !== "string") {
    throw new Error("clavePrivadaPem y clavePublicaPem deben ser cadenas PEM válidas");
  }
  const privKey = createPrivateKey(llaves.clavePrivadaPem);
  if (privKey.asymmetricKeyType !== "ed25519") {
    throw new Error("solo se aceptan llaves privadas Ed25519");
  }
  const pubDerivadaDer = createPublicKey(privKey).export({ type: "spki", format: "der" });
  const pubDeclarada = createPublicKey(llaves.clavePublicaPem);
  if (pubDeclarada.asymmetricKeyType !== "ed25519") {
    throw new Error("solo se aceptan llaves públicas Ed25519");
  }
  const pubDeclaradaDer = pubDeclarada.export({ type: "spki", format: "der" });
  if (pubDerivadaDer.length !== pubDeclaradaDer.length || !timingSafeEqual(pubDerivadaDer, pubDeclaradaDer)) {
    throw new Error("clavePublicaPem no corresponde a clavePrivadaPem Ed25519");
  }
  const keyIdReal = createHash("sha256").update(pubDerivadaDer).digest("hex").slice(0, 32);
  if (typeof llaves.keyId !== "string" || !compararSeguro(keyIdReal, llaves.keyId)) {
    throw new Error("keyId no coincide con el par de llaves Ed25519");
  }
  return privKey;
}

function validarClavePublicaEd25519(clavePublicaPem: string, keyId: string): ReturnType<typeof createPublicKey> {
  const pubKey = createPublicKey(clavePublicaPem);
  if (pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error("solo se aceptan llaves públicas Ed25519");
  }
  const spki = pubKey.export({ type: "spki", format: "der" });
  const keyIdReal = createHash("sha256").update(spki).digest("hex").slice(0, 32);
  if (typeof keyId !== "string" || !compararSeguro(keyIdReal, keyId)) {
    throw new Error("keyId no coincide con la clave pública Ed25519");
  }
  return pubKey;
}

function validarRegistroDispositivo(crudo: unknown): RegistroDispositivoEquipo {
  if (!esObjetoPlanoSeguro(crudo)) {
    throw new Error("registro de dispositivo inválido");
  }
  const permitidas = new Set(["nodoId", "miembroId", "keyId", "clavePublicaPem", "activo"]);
  for (const k of Object.getOwnPropertyNames(crudo)) {
    if (!permitidas.has(k)) throw new Error(`campo no permitido en registro de dispositivo: «${k}»`);
  }
  const d = crudo as unknown as RegistroDispositivoEquipo;
  if (
    typeof d.nodoId !== "string" ||
    !RE_NODO_ID.test(d.nodoId) ||
    typeof d.miembroId !== "string" ||
    !RE_ID_SEGURO.test(d.miembroId) ||
    typeof d.keyId !== "string" ||
    !RE_KEY_ID.test(d.keyId) ||
    typeof d.clavePublicaPem !== "string" ||
    typeof d.activo !== "boolean"
  ) {
    throw new Error("campos de registro de dispositivo inválidos");
  }
  validarClavePublicaEd25519(d.clavePublicaPem, d.keyId);
  return {
    nodoId: d.nodoId,
    miembroId: d.miembroId,
    keyId: d.keyId,
    clavePublicaPem: d.clavePublicaPem,
    activo: d.activo,
  };
}

function validarMaterialEpoca(material: unknown): MaterialEpocaCifrado {
  if (!esObjetoPlanoSeguro(material)) {
    throw new Error("material de época inválido");
  }
  const m = material as unknown as MaterialEpocaCifrado;
  if (typeof m.equipoId !== "string" || !RE_ID_SEGURO.test(m.equipoId)) {
    throw new Error("equipoId de época inválido");
  }
  if (typeof m.epoca !== "number" || !Number.isSafeInteger(m.epoca) || m.epoca < 1) {
    throw new Error("número de época debe ser entero >= 1");
  }
  if (!(m.secretoEpoca instanceof Uint8Array) || m.secretoEpoca.byteLength !== LONGITUD_CLAVE_AES_BYTES) {
    throw new Error("secreto de época inválido (requiere 32 bytes)");
  }
  if (!m.secretoEpoca.some((b) => b !== 0)) {
    throw new Error("secreto de época degenerado o ya borrado de memoria (ceros)");
  }
  if (typeof m.saltEpocaHex !== "string" || !RE_SHA256_HEX.test(m.saltEpocaHex)) {
    throw new Error("saltEpocaHex de época inválido");
  }
  if (typeof m.iniciadaEn !== "string" || !Number.isFinite(Date.parse(m.iniciadaEn))) {
    throw new Error("iniciadaEn de época inválido");
  }
  if (typeof m.huellaEpocaSha256 !== "string" || !RE_SHA256_HEX.test(m.huellaEpocaSha256)) {
    throw new Error("huellaEpocaSha256 inválida");
  }
  return m;
}

function construirBytesAAD(aad: AADMetadatosSobre): Buffer {
  return Buffer.from(`${DOMINIO_AAD_SOBRE_V1}\n${jsonCanonicoZK(aad)}`, "utf-8");
}

function construirBytesFirmaSobre(sobreSinFirma: Omit<SobreCifradoE2E, "firmaEd25519Base64Url">): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_SOBRE_V1}\n${jsonCanonicoZK(sobreSinFirma)}`, "utf-8");
}

function verificarFirmaSobreConDispositivo(sobre: SobreCifradoE2E, disp: RegistroDispositivoEquipo): boolean {
  try {
    const sigBuf = decodificarBase64UrlCanonico(sobre.firmaEd25519Base64Url, 64);
    if (!sigBuf) return false;
    const pubKey = validarClavePublicaEd25519(disp.clavePublicaPem, disp.keyId);
    const sinFirma: Omit<SobreCifradoE2E, "firmaEd25519Base64Url"> = {
      version: sobre.version,
      algoritmo: sobre.algoritmo,
      kdf: sobre.kdf,
      aad: sobre.aad,
      ivBase64Url: sobre.ivBase64Url,
      ciphertextBase64Url: sobre.ciphertextBase64Url,
      authTagBase64Url: sobre.authTagBase64Url,
    };
    return cryptoVerify(null, construirBytesFirmaSobre(sinFirma), pubKey, sigBuf);
  } catch {
    return false;
  }
}

function validarEstructuraSobreCifrado(
  crudo: unknown,
): { readonly ok: true; readonly sobre: SobreCifradoE2E } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(crudo)) {
    return { ok: false, bloqueadoPor: "sobre-invalido", motivo: "sobre cifrado debe ser un objeto plano sin claves de prototipo ni símbolos" };
  }
  const clavesSobre = new Set([
    "version",
    "algoritmo",
    "kdf",
    "aad",
    "ivBase64Url",
    "ciphertextBase64Url",
    "authTagBase64Url",
    "firmaEd25519Base64Url",
  ]);
  for (const k of Object.getOwnPropertyNames(crudo)) {
    if (!clavesSobre.has(k)) {
      return { ok: false, bloqueadoPor: "sobre-invalido", motivo: `campo no permitido en sobre: «${k}»` };
    }
  }
  if (crudo["version"] !== 1 || crudo["algoritmo"] !== "aes-256-gcm" || crudo["kdf"] !== "hkdf-sha256") {
    return { ok: false, bloqueadoPor: "algoritmo-no-soportado", motivo: "solo se admite sobre v1 AES-256-GCM + HKDF-SHA256" };
  }

  const aadCrudo = crudo["aad"];
  if (!esObjetoPlanoSeguro(aadCrudo)) {
    return { ok: false, bloqueadoPor: "aad-invalido", motivo: "AAD del sobre inválido" };
  }
  const clavesAad = new Set([
    "version",
    "equipoId",
    "epoca",
    "idSobre",
    "nodoEmisor",
    "miembroEmisor",
    "keyIdEmisor",
    "tipoRecurso",
    "merkleRaiz",
    "creadoEn",
  ]);
  for (const k of Object.getOwnPropertyNames(aadCrudo)) {
    if (!clavesAad.has(k)) {
      return { ok: false, bloqueadoPor: "aad-invalido", motivo: `campo no permitido en AAD: «${k}»` };
    }
  }
  const aad = aadCrudo as unknown as AADMetadatosSobre;
  if (
    aad.version !== 1 ||
    typeof aad.equipoId !== "string" ||
    !RE_ID_SEGURO.test(aad.equipoId) ||
    typeof aad.epoca !== "number" ||
    !Number.isSafeInteger(aad.epoca) ||
    aad.epoca < 1 ||
    typeof aad.idSobre !== "string" ||
    !RE_ID_SEGURO.test(aad.idSobre) ||
    typeof aad.nodoEmisor !== "string" ||
    !RE_NODO_ID.test(aad.nodoEmisor) ||
    typeof aad.miembroEmisor !== "string" ||
    !RE_ID_SEGURO.test(aad.miembroEmisor) ||
    typeof aad.keyIdEmisor !== "string" ||
    !RE_KEY_ID.test(aad.keyIdEmisor) ||
    typeof aad.tipoRecurso !== "string" ||
    !(TIPOS_RECURSO_SINCRO as readonly string[]).includes(aad.tipoRecurso) ||
    typeof aad.merkleRaiz !== "string" ||
    !RE_SHA256_HEX.test(aad.merkleRaiz) ||
    typeof aad.creadoEn !== "string" ||
    !Number.isFinite(Date.parse(aad.creadoEn))
  ) {
    return { ok: false, bloqueadoPor: "aad-invalido", motivo: "metadatos AAD del sobre incompletos o inválidos" };
  }

  const ivStr = crudo["ivBase64Url"];
  const ctStr = crudo["ciphertextBase64Url"];
  const tagStr = crudo["authTagBase64Url"];
  const sigStr = crudo["firmaEd25519Base64Url"];

  const ivBuf = decodificarBase64UrlCanonico(ivStr, LONGITUD_IV_GCM_BYTES);
  if (!ivBuf) {
    return { ok: false, bloqueadoPor: "iv-invalido", motivo: "IV de AES-256-GCM debe ser base64url canónico de 12 bytes (96 bits)" };
  }
  if (typeof ctStr !== "string" || ctStr.length === 0 || ctStr.length > Math.ceil((MAX_BYTES_SOBRE_CIFRADO * 4) / 3)) {
    return { ok: false, bloqueadoPor: "tamano-excedido", motivo: "tamaño de ciphertext vacío o por encima del límite seguro" };
  }
  const ctBuf = decodificarBase64UrlCanonico(ctStr);
  if (!ctBuf || ctBuf.length === 0 || ctBuf.length > MAX_BYTES_SOBRE_CIFRADO) {
    return { ok: false, bloqueadoPor: "codificacion-invalida", motivo: "ciphertextBase64Url no canónico o fuera de rango" };
  }
  const tagBuf = decodificarBase64UrlCanonico(tagStr, LONGITUD_TAG_GCM_BYTES);
  if (!tagBuf) {
    return { ok: false, bloqueadoPor: "tag-invalido", motivo: "authTag de AES-256-GCM debe ser base64url canónico de 16 bytes (128 bits)" };
  }
  const sigBuf = decodificarBase64UrlCanonico(sigStr, 64);
  if (!sigBuf) {
    return { ok: false, bloqueadoPor: "firma-invalida", motivo: "firma Ed25519 debe ser base64url canónico de 64 bytes" };
  }

  return {
    ok: true,
    sobre: structuredClone({
      version: 1,
      algoritmo: "aes-256-gcm",
      kdf: "hkdf-sha256",
      aad,
      ivBase64Url: ivStr as string,
      ciphertextBase64Url: ctStr,
      authTagBase64Url: tagStr as string,
      firmaEd25519Base64Url: sigStr as string,
    }),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// Primitivas Criptográficas Exportadas (Ed25519 + HKDF-SHA256 + AES-256-GCM)
// ═════════════════════════════════════════════════════════════════════════════

/** Genera un par de llaves Ed25519 nativo (`node:crypto`) para identificar y firmar sobres de un dispositivo. */
export function generarLlavesDispositivoSincro(): ParLlavesDispositivoEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const spki = publicKey.export({ type: "spki", format: "der" });
  const keyId = createHash("sha256").update(spki).digest("hex").slice(0, 32);
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

/** Genera el material criptográfico inicial de `epoca = 1` para un equipo (32 bytes CSPRNG + sal pública). */
export function generarMaterialEpocaInicial(
  equipoId: string,
  opciones?: { readonly ahora?: () => Date },
): MaterialEpocaCifrado {
  if (typeof equipoId !== "string" || !RE_ID_SEGURO.test(equipoId)) {
    throw new Error("equipoId inválido para inicializar época criptográfica");
  }
  const iniciadaEn = (opciones?.ahora ?? (() => new Date()))().toISOString();
  const secretoEpoca = new Uint8Array(randomBytes(LONGITUD_CLAVE_AES_BYTES));
  const saltEpocaHex = randomBytes(32).toString("hex");
  const huellaEpocaSha256 = sha256Hex(`${DOMINIO_SALT_EPOCA_V1}\n${equipoId}\n1\n${saltEpocaHex}\n${iniciadaEn}`);
  return {
    equipoId,
    epoca: 1,
    secretoEpoca,
    saltEpocaHex,
    iniciadaEn,
    huellaEpocaSha256,
  };
}

/**
 * Rota la época criptográfica del equipo (`epoca + 1`) generando un secreto CSPRNG independiente
 * (garantizando seguridad post-compromiso: poseer el secreto de `epoca` NO permite derivar `epoca + 1`).
 */
export function rotarEpocaClaveEquipo(entrada: {
  readonly materialActual: MaterialEpocaCifrado;
  readonly motivo?: string;
  readonly ahora?: () => Date;
}): MaterialEpocaCifrado {
  const actual = validarMaterialEpoca(entrada.materialActual);
  const nuevaEpoca = actual.epoca + 1;
  if (!Number.isSafeInteger(nuevaEpoca)) {
    throw new Error("desbordamiento de contador de época");
  }
  const iniciadaEn = (entrada.ahora ?? (() => new Date()))().toISOString();
  const secretoNuevo = new Uint8Array(randomBytes(LONGITUD_CLAVE_AES_BYTES));
  const saltNuevoHex = randomBytes(32).toString("hex");
  const huellaNueva = sha256Hex(
    `${DOMINIO_SALT_EPOCA_V1}\n${actual.equipoId}\n${nuevaEpoca}\n${saltNuevoHex}\n${actual.huellaEpocaSha256}\n${iniciadaEn}`,
  );
  return {
    equipoId: actual.equipoId,
    epoca: nuevaEpoca,
    secretoEpoca: secretoNuevo,
    saltEpocaHex: saltNuevoHex,
    iniciadaEn,
    huellaEpocaSha256: huellaNueva,
    huellaEpocaAnteriorSha256: actual.huellaEpocaSha256,
    ...(entrada.motivo !== undefined ? { motivoRotacion: String(entrada.motivo).slice(0, 200) } : {}),
  };
}

/** Deriva una clave simétrica AES-256 de 32 bytes mediante `HKDF-SHA256` vinculada a `(equipoId, epoca, tipoRecurso)`. */
export function derivarClaveAesEpocaHkdf(entrada: {
  readonly materialEpoca: MaterialEpocaCifrado;
  readonly tipoRecurso: TipoRecursoSincro;
}): Buffer {
  const mat = validarMaterialEpoca(entrada.materialEpoca);
  if (!(TIPOS_RECURSO_SINCRO as readonly string[]).includes(entrada.tipoRecurso)) {
    throw new Error("tipoRecurso inválido para derivación HKDF");
  }
  const salt = createHash("sha256")
    .update(`${DOMINIO_SALT_EPOCA_V1}\n${mat.equipoId}\n${mat.epoca}\n${mat.saltEpocaHex}`, "utf-8")
    .digest();
  const info = Buffer.from(
    `${DOMINIO_HKDF_INFO_V1}\nequipo=${mat.equipoId}\nepoca=${mat.epoca}\nrecurso=${entrada.tipoRecurso}`,
    "utf-8",
  );
  const derived = hkdfSync("sha256", mat.secretoEpoca, salt, info, LONGITUD_CLAVE_AES_BYTES);
  return Buffer.from(derived);
}

/** Calcula la huella canónica SHA-256 esperada en `aad.merkleRaiz` para cargas no-CRDT (`vacuna-inmune`, `encargo-equipo`). */
export function calcularHuellaCargaNoCrdt(cargaUtil: unknown): string {
  return sha256Hex(jsonCanonicoZK(cargaUtil));
}

/**
 * Cifra una carga JSON (delta Merkle, snapshot CRDT o recurso de equipo) con `AES-256-GCM` autenticado
 * (`iv` 96 bits, `authTag` 128 bits, AAD completo) y firma el sobre cifrado con `Ed25519` (Encrypt-then-Sign).
 */
export function cifrarSobreCrdtE2E(entrada: {
  readonly materialEpoca: MaterialEpocaCifrado;
  readonly nodoEmisor: string;
  readonly miembroEmisor: string;
  readonly llavesEmisor: ParLlavesDispositivoEd25519;
  readonly tipoRecurso: TipoRecursoSincro;
  readonly merkleRaiz: string;
  readonly cargaUtil: unknown;
  readonly idSobre?: string;
  readonly ahora?: () => Date;
}): SobreCifradoE2E {
  const mat = validarMaterialEpoca(entrada.materialEpoca);
  if (typeof entrada.nodoEmisor !== "string" || !RE_NODO_ID.test(entrada.nodoEmisor)) {
    throw new Error("nodoEmisor inválido");
  }
  if (typeof entrada.miembroEmisor !== "string" || !RE_ID_SEGURO.test(entrada.miembroEmisor)) {
    throw new Error("miembroEmisor inválido");
  }
  if (!(TIPOS_RECURSO_SINCRO as readonly string[]).includes(entrada.tipoRecurso)) {
    throw new Error("tipoRecurso inválido");
  }
  if (typeof entrada.merkleRaiz !== "string" || !RE_SHA256_HEX.test(entrada.merkleRaiz)) {
    throw new Error("merkleRaiz debe ser SHA-256 hex de 64 caracteres");
  }
  if (!verificarSinPrototipoProfundo(entrada.cargaUtil)) {
    throw new Error("cargaUtil contiene prototipo o clave prohibida");
  }

  const privKey = validarKeyPairEd25519(entrada.llavesEmisor);
  const idSobre = entrada.idSobre ?? `sob-${randomBytes(16).toString("hex")}`;
  if (!RE_ID_SEGURO.test(idSobre)) {
    throw new Error("idSobre inválido");
  }

  const plaintextStr = jsonCanonicoZK(entrada.cargaUtil);
  const plaintextBuf = Buffer.from(plaintextStr, "utf-8");
  if (plaintextBuf.byteLength === 0 || plaintextBuf.byteLength > MAX_BYTES_SOBRE_CIFRADO) {
    throw new Error("cargaUtil vacía o excede el tamaño máximo permitido");
  }

  const aad: AADMetadatosSobre = {
    version: 1,
    equipoId: mat.equipoId,
    epoca: mat.epoca,
    idSobre,
    nodoEmisor: entrada.nodoEmisor,
    miembroEmisor: entrada.miembroEmisor,
    keyIdEmisor: entrada.llavesEmisor.keyId,
    tipoRecurso: entrada.tipoRecurso,
    merkleRaiz: entrada.merkleRaiz,
    creadoEn: (entrada.ahora ?? (() => new Date()))().toISOString(),
  };

  const ivBuf = randomBytes(LONGITUD_IV_GCM_BYTES);
  const aadBuf = construirBytesAAD(aad);
  const claveAes = derivarClaveAesEpocaHkdf({ materialEpoca: mat, tipoRecurso: entrada.tipoRecurso });

  let ciphertextBuf: Buffer;
  let authTagBuf: Buffer;
  try {
    const cipher = createCipheriv("aes-256-gcm", claveAes, ivBuf, { authTagLength: LONGITUD_TAG_GCM_BYTES });
    cipher.setAAD(aadBuf);
    ciphertextBuf = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
    authTagBuf = cipher.getAuthTag();
  } finally {
    claveAes.fill(0);
    plaintextBuf.fill(0);
  }

  const sinFirma: Omit<SobreCifradoE2E, "firmaEd25519Base64Url"> = {
    version: 1,
    algoritmo: "aes-256-gcm",
    kdf: "hkdf-sha256",
    aad,
    ivBase64Url: ivBuf.toString("base64url"),
    ciphertextBase64Url: ciphertextBuf.toString("base64url"),
    authTagBase64Url: authTagBuf.toString("base64url"),
  };
  const firmaEd25519Base64Url = cryptoSign(null, construirBytesFirmaSobre(sinFirma), privKey).toString("base64url");

  return structuredClone({
    ...sinFirma,
    firmaEd25519Base64Url,
  });
}

/**
 * Verifica y descifra un `SobreCifradoE2E` siguiendo estrictamente Verify-then-Decrypt:
 * 1) Estructura, anti-prototype-pollution, 0 símbolos y `base64url` canónico de IV (12 B), tag (16 B) y firma (64 B).
 * 2) Coincidencia exacta de `equipoId` y `epoca` actual (bloquea trasplante entre equipos/épocas).
 * 3) Dispositivo y miembro emisor activos y NO revocados.
 * 4) Ventana temporal + caché fail-closed anti-replay de `idSobre` y unicidad de `iv`.
 * 5) Firma Ed25519 válida sobre `(aad, iv, ciphertext, authTag)`.
 * 6) Descifrado autenticado `AES-256-GCM` con clave derivada `HKDF-SHA256`, AAD completo y verificación de `merkleRaiz`.
 */
export function descifrarYVerificarSobreE2E<T = unknown>(entrada: {
  readonly sobre: unknown;
  readonly materialEpocaActual: MaterialEpocaCifrado;
  readonly dispositivosConfiables: ReadonlyMap<string, RegistroDispositivoEquipo>;
  readonly miembrosRevocados: ReadonlySet<string>;
  readonly dispositivosRevocados: ReadonlySet<string>;
  readonly noncesVistos: Map<string, number>;
  readonly ivsVistos?: Set<string>;
  readonly ahoraMs?: number;
  readonly ventanaAntiReplayMs?: number;
}): ResultadoDescifradoSobre<T> {
  let mat: MaterialEpocaCifrado;
  try {
    mat = validarMaterialEpoca(entrada.materialEpocaActual);
  } catch {
    return { ok: false, bloqueadoPor: "epoca-local-invalida", motivo: "material de época local inválido" };
  }

  const est = validarEstructuraSobreCifrado(entrada.sobre);
  if (!est.ok) return est;
  const sobre = est.sobre;
  const aad = sobre.aad;

  // 1. Bloquear trasplante entre equipos o entre épocas (época obsoleta o futura)
  if (aad.equipoId !== mat.equipoId) {
    return {
      ok: false,
      bloqueadoPor: "equipo-no-coincide",
      motivo: "sobre rechazado: pertenece a otro equipo (trasplante bloqueado)",
    };
  }
  if (aad.epoca !== mat.epoca) {
    return {
      ok: false,
      bloqueadoPor: aad.epoca < mat.epoca ? "epoca-obsoleta" : "epoca-futura",
      motivo: `sobre rechazado: época ${aad.epoca} incompatible con época activa ${mat.epoca}`,
    };
  }

  // 2. Comprobar que el emisor (miembro y dispositivo) está autorizado y NO revocado
  if (entrada.miembrosRevocados.has(aad.miembroEmisor) || entrada.dispositivosRevocados.has(aad.keyIdEmisor)) {
    return {
      ok: false,
      bloqueadoPor: "emisor-revocado",
      motivo: "sobre rechazado: miembro o dispositivo emisor revocado",
    };
  }
  const disp = entrada.dispositivosConfiables.get(aad.keyIdEmisor);
  if (
    !disp ||
    !disp.activo ||
    disp.miembroId !== aad.miembroEmisor ||
    disp.nodoId !== aad.nodoEmisor
  ) {
    return {
      ok: false,
      bloqueadoPor: "emisor-no-autorizado",
      motivo: "sobre rechazado: dispositivo emisor no registrado o inactivo en el equipo",
    };
  }

  // 3. Ventana temporal anti-replay y caché de nonces `idSobre` (fail-closed ante NaN/Inf/saturación)
  const ahoraMs = entrada.ahoraMs ?? Date.now();
  const ventanaMs = entrada.ventanaAntiReplayMs ?? VENTANA_ANTIREPLAY_DEFECTO_MS;
  if (
    typeof ahoraMs !== "number" ||
    !Number.isFinite(ahoraMs) ||
    typeof ventanaMs !== "number" ||
    !Number.isFinite(ventanaMs) ||
    ventanaMs <= 0 ||
    ventanaMs > 30 * 24 * 60 * 60 * 1000
  ) {
    return { ok: false, bloqueadoPor: "parametros-tiempo-invalidos", motivo: "ventana temporal anti-replay inválida" };
  }
  const creadoMs = Date.parse(aad.creadoEn);
  if (creadoMs > ahoraMs + MAX_DERIVA_FUTURA_SOBRE_MS) {
    return { ok: false, bloqueadoPor: "fecha-futura-invalida", motivo: "sobre rechazado: deriva futura excesiva" };
  }
  if (creadoMs < ahoraMs - ventanaMs) {
    return { ok: false, bloqueadoPor: "sobre-expirado", motivo: "sobre rechazado: fuera de ventana anti-replay" };
  }
  if (entrada.noncesVistos.has(aad.idSobre)) {
    return { ok: false, bloqueadoPor: "replay-detectado", motivo: "sobre rechazado: idSobre ya procesado (replay)" };
  }
  if (entrada.noncesVistos.size >= MAX_NONCES_ANTIREPLAY) {
    const limiteExpirado = ahoraMs - ventanaMs;
    for (const [nid, ts] of entrada.noncesVistos.entries()) {
      if (ts < limiteExpirado) entrada.noncesVistos.delete(nid);
    }
    if (entrada.noncesVistos.size >= MAX_NONCES_ANTIREPLAY) {
      return {
        ok: false,
        bloqueadoPor: "cache-antireplay-saturada",
        motivo: "caché anti-replay saturada dentro de la ventana activa (fail-closed)",
      };
    }
  }
  if (entrada.ivsVistos?.has(sobre.ivBase64Url)) {
    return { ok: false, bloqueadoPor: "iv-reutilizado", motivo: "sobre rechazado: IV reutilizado dentro de la misma época" };
  }

  // 4. Verify-then-Decrypt: verificar firma Ed25519 sobre (aad, iv, ciphertext, authTag)
  if (!verificarFirmaSobreConDispositivo(sobre, disp)) {
    return { ok: false, bloqueadoPor: "firma-ed25519-invalida", motivo: "firma Ed25519 del sobre inválida o alterada" };
  }

  // 5. Descifrado autenticado AES-256-GCM (0 fugas de clave si falla)
  const ivBuf = Buffer.from(sobre.ivBase64Url, "base64url");
  const ctBuf = Buffer.from(sobre.ciphertextBase64Url, "base64url");
  const tagBuf = Buffer.from(sobre.authTagBase64Url, "base64url");
  const aadBuf = construirBytesAAD(aad);
  const claveAes = derivarClaveAesEpocaHkdf({ materialEpoca: mat, tipoRecurso: aad.tipoRecurso });

  let textoClaro: string;
  try {
    const decipher = createDecipheriv("aes-256-gcm", claveAes, ivBuf, { authTagLength: LONGITUD_TAG_GCM_BYTES });
    decipher.setAAD(aadBuf);
    decipher.setAuthTag(tagBuf);
    const plainBuf = Buffer.concat([decipher.update(ctBuf), decipher.final()]);
    textoClaro = plainBuf.toString("utf-8");
    plainBuf.fill(0);
  } catch {
    return {
      ok: false,
      bloqueadoPor: "autenticacion-gcm-fallida",
      motivo: "descifrado autenticado AES-256-GCM fallido (ciphertext, AAD, authTag o clave de época incompatible)",
    };
  } finally {
    claveAes.fill(0);
  }

  // 6. Parsear carga JSON segura (anti-prototype-pollution) y verificar enlace criptográfico con `aad.merkleRaiz`
  let carga: unknown;
  try {
    carga = JSON.parse(textoClaro);
  } catch {
    return { ok: false, bloqueadoPor: "carga-json-invalida", motivo: "carga descifrada no es JSON válido" };
  }
  if (!verificarSinPrototipoProfundo(carga)) {
    return { ok: false, bloqueadoPor: "prototype-pollution", motivo: "carga descifrada contiene clave de prototipo prohibida" };
  }

  if (aad.tipoRecurso === "crdt-delta") {
    if (!esObjetoPlanoSeguro(carga) || carga["origenRaizSha256"] !== aad.merkleRaiz) {
      return {
        ok: false,
        bloqueadoPor: "merkle-raiz-inconsistente",
        motivo: "origenRaizSha256 del delta descifrado no coincide con aad.merkleRaiz",
      };
    }
  } else if (aad.tipoRecurso === "crdt-estado") {
    if (!esObjetoPlanoSeguro(carga) || carga["raizMerkleSha256"] !== aad.merkleRaiz) {
      return {
        ok: false,
        bloqueadoPor: "merkle-raiz-inconsistente",
        motivo: "raizMerkleSha256 del estado descifrado no coincide con aad.merkleRaiz",
      };
    }
  } else {
    // Recursos no-CRDT (`vacuna-inmune`, `encargo-equipo`): `aad.merkleRaiz` debe ligar exactamente el SHA-256 canónico
    const huellaCarga = calcularHuellaCargaNoCrdt(carga);
    if (!compararSeguro(huellaCarga, aad.merkleRaiz)) {
      return {
        ok: false,
        bloqueadoPor: "merkle-raiz-inconsistente",
        motivo: "huella SHA-256 canónica de la carga no-CRDT no coincide con aad.merkleRaiz",
      };
    }
  }

  // 7. Confirmar nonce e IV en ventana anti-replay (solo tras superar firma + AEAD + integridad)
  entrada.noncesVistos.set(aad.idSobre, ahoraMs);
  entrada.ivsVistos?.add(sobre.ivBase64Url);

  return {
    ok: true,
    cargaUtil: carga as T,
    aad: structuredClone(aad),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// Relé Ciego Zero-Knowledge (`ReleCiegoZeroKnowledge`)
// ═════════════════════════════════════════════════════════════════════════════

interface PoliticaEquipoEnRele {
  readonly clavePublicaAdminPem: string;
  readonly keyIdAdmin: string;
  epocaMinima: number;
  readonly dispositivosActivos: Map<string, RegistroDispositivoEquipo>;
  readonly miembrosRevocados: Set<string>;
  readonly dispositivosRevocados: Set<string>;
  readonly noncesRecibidos: Map<string, number>;
  secuenciaActual: number;
  readonly sobres: SobreEnRele[];
}

/**
 * Relé de transporte **estrictamente Zero-Knowledge**:
 * almacena y reenvía únicamente sobres `AES-256-GCM` opacos (0 llaves AES/HKDF, 0 acceso al texto claro),
 * verificando firma `Ed25519` de emisores activos, ventana anti-replay (sin evicción FIFO de nonces vivos),
 * época mínima y revocaciones administradas mediante avisos firmados por el admin del equipo.
 */
export class ReleCiegoZeroKnowledge {
  private readonly ahora: () => Date;
  private readonly ventanaAntiReplayMs: number;
  private readonly equipos = new Map<string, PoliticaEquipoEnRele>();

  constructor(opciones?: { readonly ahora?: () => Date; readonly ventanaAntiReplayMs?: number }) {
    this.ahora = opciones?.ahora ?? (() => new Date());
    const v = opciones?.ventanaAntiReplayMs ?? VENTANA_ANTIREPLAY_DEFECTO_MS;
    if (!Number.isFinite(v) || v <= 0) {
      throw new Error("ventanaAntiReplayMs inválida en relé");
    }
    this.ventanaAntiReplayMs = v;
  }

  /**
   * Registra un equipo NUEVO en el relé con la clave pública Ed25519 del administrador (jamás recibe llaves de cifrado!).
   * Rechaza fail-closed cualquier intento de sobrescribir o degradar un `equipoId` ya registrado.
   */
  registrarEquipo(entrada: {
    readonly equipoId: string;
    readonly keyIdAdmin: string;
    readonly clavePublicaAdminPem: string;
    readonly epocaInicial?: number;
    readonly dispositivosIniciales?: readonly RegistroDispositivoEquipo[];
  }): void {
    if (typeof entrada.equipoId !== "string" || !RE_ID_SEGURO.test(entrada.equipoId)) {
      throw new Error("equipoId inválido en relé");
    }
    if (this.equipos.has(entrada.equipoId)) {
      throw new Error(`equipo «${entrada.equipoId}» ya registrado en el relé: prohibida sobrescritura o downgrade`);
    }
    validarClavePublicaEd25519(entrada.clavePublicaAdminPem, entrada.keyIdAdmin);
    const epocaInicial = entrada.epocaInicial ?? 1;
    if (!Number.isSafeInteger(epocaInicial) || epocaInicial < 1) {
      throw new Error("epocaInicial debe ser entero >= 1");
    }
    const disps = new Map<string, RegistroDispositivoEquipo>();
    for (const d of entrada.dispositivosIniciales ?? []) {
      const val = validarRegistroDispositivo(d);
      if (val.activo) disps.set(val.keyId, val);
    }
    this.equipos.set(entrada.equipoId, {
      clavePublicaAdminPem: entrada.clavePublicaAdminPem,
      keyIdAdmin: entrada.keyIdAdmin,
      epocaMinima: epocaInicial,
      dispositivosActivos: disps,
      miembrosRevocados: new Set(),
      dispositivosRevocados: new Set(),
      noncesRecibidos: new Map(),
      secuenciaActual: 0,
      sobres: [],
    });
  }

  /** Aplica una actualización de política (época mínima, llaves públicas activas y revocaciones) firmada por el admin. */
  aplicarAvisoPolitica(
    avisoCrudo: unknown,
  ): { readonly ok: true; readonly epocaMinima: number } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    if (!esObjetoPlanoSeguro(avisoCrudo)) {
      return { ok: false, bloqueadoPor: "aviso-invalido", motivo: "aviso de política inválido" };
    }
    const clavesAviso = new Set(["payload", "selloSha256", "firmaEd25519Base64Url"]);
    for (const k of Object.getOwnPropertyNames(avisoCrudo)) {
      if (!clavesAviso.has(k)) {
        return { ok: false, bloqueadoPor: "aviso-invalido", motivo: `campo no permitido en aviso: «${k}»` };
      }
    }
    const payloadCrudo = avisoCrudo["payload"];
    const sello = avisoCrudo["selloSha256"];
    const firma = avisoCrudo["firmaEd25519Base64Url"];
    const sigBuf = decodificarBase64UrlCanonico(firma, 64);
    if (
      !esObjetoPlanoSeguro(payloadCrudo) ||
      typeof sello !== "string" ||
      !RE_SHA256_HEX.test(sello) ||
      !sigBuf
    ) {
      return { ok: false, bloqueadoPor: "aviso-invalido", motivo: "estructura o firma base64url de aviso inválida" };
    }
    const clavesPayloadAviso = new Set([
      "version",
      "equipoId",
      "epocaMinima",
      "dispositivosActivos",
      "miembrosRevocados",
      "dispositivosRevocados",
      "emitidoPorKeyId",
      "emitidoEn",
    ]);
    for (const k of Object.getOwnPropertyNames(payloadCrudo)) {
      if (!clavesPayloadAviso.has(k)) {
        return { ok: false, bloqueadoPor: "aviso-invalido", motivo: `campo no permitido en payload de aviso: «${k}»` };
      }
    }
    const p = payloadCrudo as unknown as AvisoPoliticaReleEd25519["payload"];
    if (
      p.version !== 1 ||
      typeof p.equipoId !== "string" ||
      typeof p.epocaMinima !== "number" ||
      !Number.isSafeInteger(p.epocaMinima) ||
      p.epocaMinima < 1 ||
      !Array.isArray(p.dispositivosActivos) ||
      !Array.isArray(p.miembrosRevocados) ||
      !Array.isArray(p.dispositivosRevocados) ||
      !p.miembrosRevocados.every((m) => typeof m === "string" && RE_ID_SEGURO.test(m)) ||
      !p.dispositivosRevocados.every((d) => typeof d === "string" && RE_KEY_ID.test(d)) ||
      typeof p.emitidoPorKeyId !== "string" ||
      typeof p.emitidoEn !== "string" ||
      !Number.isFinite(Date.parse(p.emitidoEn))
    ) {
      return { ok: false, bloqueadoPor: "aviso-invalido", motivo: "campos de aviso de política inválidos" };
    }
    if (Date.parse(p.emitidoEn) > this.ahora().getTime() + MAX_DERIVA_FUTURA_SOBRE_MS) {
      return { ok: false, bloqueadoPor: "fecha-futura-invalida", motivo: "aviso de política con fecha futura inválida" };
    }

    const eq = this.equipos.get(p.equipoId);
    if (!eq || eq.keyIdAdmin !== p.emitidoPorKeyId) {
      return { ok: false, bloqueadoPor: "admin-no-autorizado", motivo: "equipo desconocido o firmante no es administrador" };
    }
    if (p.epocaMinima < eq.epocaMinima) {
      return { ok: false, bloqueadoPor: "regresion-epoca", motivo: "prohibido retroceder la época mínima del equipo" };
    }

    const dispsValidados: RegistroDispositivoEquipo[] = [];
    try {
      for (const d of p.dispositivosActivos) {
        dispsValidados.push(validarRegistroDispositivo(d));
      }
    } catch {
      return { ok: false, bloqueadoPor: "dispositivos-invalidos", motivo: "lista dispositivosActivos contiene entradas inválidas" };
    }

    const canon = jsonCanonicoZK(p);
    const selloEsp = sha256Hex(`${DOMINIO_AVISO_RELE_V1}\n${canon}`);
    if (!compararSeguro(selloEsp, sello)) {
      return { ok: false, bloqueadoPor: "sello-alterado", motivo: "sello del aviso alterado" };
    }
    try {
      const pub = validarClavePublicaEd25519(eq.clavePublicaAdminPem, eq.keyIdAdmin);
      if (!cryptoVerify(null, Buffer.from(`${DOMINIO_AVISO_RELE_V1}\n${selloEsp}\n${canon}`, "utf-8"), pub, sigBuf)) {
        return { ok: false, bloqueadoPor: "firma-admin-invalida", motivo: "firma Ed25519 del administrador inválida" };
      }
    } catch {
      return { ok: false, bloqueadoPor: "firma-admin-invalida", motivo: "error verificando firma Ed25519 del administrador" };
    }

    eq.epocaMinima = p.epocaMinima;
    for (const m of p.miembrosRevocados) eq.miembrosRevocados.add(m);
    for (const d of p.dispositivosRevocados) eq.dispositivosRevocados.add(d);
    eq.dispositivosActivos.clear();
    for (const d of dispsValidados) {
      if (d.activo && !eq.miembrosRevocados.has(d.miembroId) && !eq.dispositivosRevocados.has(d.keyId)) {
        eq.dispositivosActivos.set(d.keyId, d);
      }
    }
    return { ok: true, epocaMinima: eq.epocaMinima };
  }

  /**
   * Almacena un sobre opaco cifrado tras verificar:
   * 1) estructura canónica base64url, 2) época >= `epocaMinima`, 3) emisor activo y no revocado,
   * 4) firma Ed25519 válida del dispositivo emisor, 5) ventana temporal no expirada ni futura,
   * y 6) anti-replay y capacidad fail-closed (jamás desaloja nonces ni mensajes vigentes).
   */
  publicarSobreOpaco(
    sobreCrudo: unknown,
  ): { readonly ok: true; readonly secuencia: number } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    const est = validarEstructuraSobreCifrado(sobreCrudo);
    if (!est.ok) return est;
    const sobre = est.sobre;
    const eq = this.equipos.get(sobre.aad.equipoId);
    if (!eq) {
      return { ok: false, bloqueadoPor: "equipo-desconocido", motivo: "equipo no registrado en el relé" };
    }
    if (sobre.aad.epoca < eq.epocaMinima) {
      return {
        ok: false,
        bloqueadoPor: "epoca-obsoleta",
        motivo: `sobre con época ${sobre.aad.epoca} rechazado por el relé (época mínima activa: ${eq.epocaMinima})`,
      };
    }
    if (eq.miembrosRevocados.has(sobre.aad.miembroEmisor) || eq.dispositivosRevocados.has(sobre.aad.keyIdEmisor)) {
      return {
        ok: false,
        bloqueadoPor: "emisor-revocado",
        motivo: "sobre rechazado por el relé: miembro o dispositivo emisor revocado",
      };
    }

    // Verificar que el dispositivo emisor está registrado y activo + firma Ed25519 auténtica ANTES de almacenar
    const disp = eq.dispositivosActivos.get(sobre.aad.keyIdEmisor);
    if (
      !disp ||
      !disp.activo ||
      disp.miembroId !== sobre.aad.miembroEmisor ||
      disp.nodoId !== sobre.aad.nodoEmisor
    ) {
      return {
        ok: false,
        bloqueadoPor: "emisor-no-autorizado",
        motivo: "sobre rechazado por el relé: dispositivo emisor no registrado o no coincide con AAD",
      };
    }
    if (!verificarFirmaSobreConDispositivo(sobre, disp)) {
      return {
        ok: false,
        bloqueadoPor: "firma-ed25519-invalida",
        motivo: "sobre rechazado por el relé: firma Ed25519 del emisor inválida",
      };
    }

    // Ventana temporal anti-replay (bloquea tanto futuros como expirados ej. 2020-01-01)
    const ahoraMs = this.ahora().getTime();
    const creadoMs = Date.parse(sobre.aad.creadoEn);
    if (creadoMs > ahoraMs + MAX_DERIVA_FUTURA_SOBRE_MS) {
      return {
        ok: false,
        bloqueadoPor: "fecha-futura-invalida",
        motivo: "sobre rechazado por el relé: deriva futura excesiva",
      };
    }
    if (creadoMs < ahoraMs - this.ventanaAntiReplayMs) {
      return {
        ok: false,
        bloqueadoPor: "sobre-expirado",
        motivo: "sobre rechazado por el relé: fuera de ventana anti-replay",
      };
    }
    if (eq.noncesRecibidos.has(sobre.aad.idSobre)) {
      return {
        ok: false,
        bloqueadoPor: "sobre-duplicado-replay",
        motivo: "sobre rechazado por el relé: idSobre duplicado",
      };
    }

    // Purgar únicamente nonces ya expirados; si sigue lleno, fallar cerrado (jamás evicción FIFO de nonces vivos)
    if (eq.noncesRecibidos.size >= MAX_NONCES_ANTIREPLAY) {
      const limiteExp = ahoraMs - this.ventanaAntiReplayMs;
      for (const [nid, ts] of eq.noncesRecibidos.entries()) {
        if (ts < limiteExp) eq.noncesRecibidos.delete(nid);
      }
      if (eq.noncesRecibidos.size >= MAX_NONCES_ANTIREPLAY) {
        return {
          ok: false,
          bloqueadoPor: "cache-antireplay-saturada",
          motivo: "relé saturado en caché anti-replay vigente (fail-closed)",
        };
      }
    }

    // Capacidad de sobres: purgar solo obsoletos de épocas anteriores antes de fallar cerrado
    if (eq.sobres.length >= MAX_SOBRES_RELE_POR_EQUIPO) {
      const idxObsoleto = eq.sobres.findIndex((s) => s.sobre.aad.epoca < eq.epocaMinima);
      if (idxObsoleto >= 0) {
        eq.sobres.splice(idxObsoleto, 1);
      } else {
        return {
          ok: false,
          bloqueadoPor: "rele-saturado",
          motivo: "cola de sobres vigentes del relé llena (fail-closed sin desalojar mensajes válidos)",
        };
      }
    }

    eq.noncesRecibidos.set(sobre.aad.idSobre, ahoraMs);
    eq.secuenciaActual += 1;
    eq.sobres.push({
      secuencia: eq.secuenciaActual,
      recibidoEn: new Date(ahoraMs).toISOString(),
      sobre: structuredClone(sobre),
    });
    return { ok: true, secuencia: eq.secuenciaActual };
  }

  /** Devuelve clones profundos de los sobres opacos posteriores a `desdeSecuencia`. */
  obtenerSobresDesde(equipoId: string, desdeSecuencia = 0): SobreEnRele[] {
    const eq = this.equipos.get(equipoId);
    if (!eq) return [];
    const desde = Number.isSafeInteger(desdeSecuencia) && desdeSecuencia >= 0 ? desdeSecuencia : 0;
    return eq.sobres.filter((s) => s.secuencia > desde).map((s) => structuredClone(s));
  }

  /**
   * Auditoría verificable Zero-Knowledge: vuelca todo el almacenamiento del relé y comprueba
   * que 0 cadenas de texto claro ni secretos de época aparezcan en ningún sobre ni metadato.
   */
  auditarCeroConocimiento(equipoId: string, textosProhibidos: readonly string[]): {
    readonly ceroConocimientoIntacto: boolean;
    readonly fugasDetectadas: readonly string[];
    readonly totalSobresOpacos: number;
  } {
    const eq = this.equipos.get(equipoId);
    if (!eq) {
      return { ceroConocimientoIntacto: true, fugasDetectadas: [], totalSobresOpacos: 0 };
    }
    const volcado = JSON.stringify({
      epocaMinima: eq.epocaMinima,
      sobres: eq.sobres,
    });
    const fugas: string[] = [];
    for (const t of textosProhibidos) {
      if (t && volcado.includes(t)) {
        fugas.push(`texto prohibido hallado en volcado opaco del relé (len=${t.length})`);
      }
    }
    return {
      ceroConocimientoIntacto: fugas.length === 0,
      fugasDetectadas: fugas,
      totalSobresOpacos: eq.sobres.length,
    };
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Gestor de Épocas y Revocación del Equipo (`GestorEpocasEquipoZK`)
// ═════════════════════════════════════════════════════════════════════════════

export interface PaqueteDistribucionEpoca {
  readonly materialEpoca: MaterialEpocaCifrado;
  readonly dispositivosActivos: readonly RegistroDispositivoEquipo[];
  readonly miembrosRevocados: readonly string[];
  readonly dispositivosRevocados: readonly string[];
}

/**
 * Administra la membresía de dispositivos, rotación de épocas `HKDF-SHA256` y revocación
 * acoplada a `MenteEquipo.revocarMiembro` distribuyendo secretos de época EXCLUSIVAMENTE a miembros activos.
 */
export class GestorEpocasEquipoZK {
  readonly equipoId: string;
  readonly keyIdAdmin: string;
  readonly clavePublicaAdminPem: string;
  private readonly clavePrivadaAdminPem: string;
  private readonly ahora: () => Date;
  private materialActual: MaterialEpocaCifrado;
  private readonly dispositivos = new Map<string, RegistroDispositivoEquipo>();
  private readonly miembrosRevocados = new Set<string>();
  private readonly dispositivosRevocados = new Set<string>();
  private readonly relesVinculados = new Set<ReleCiegoZeroKnowledge>();

  constructor(opciones: {
    readonly equipoId: string;
    readonly llavesAdmin?: ParLlavesDispositivoEd25519;
    readonly ahora?: () => Date;
  }) {
    if (typeof opciones.equipoId !== "string" || !RE_ID_SEGURO.test(opciones.equipoId)) {
      throw new Error("equipoId inválido en GestorEpocasEquipoZK");
    }
    const llaves = opciones.llavesAdmin ?? generarLlavesDispositivoSincro();
    validarKeyPairEd25519(llaves);
    this.equipoId = opciones.equipoId;
    this.keyIdAdmin = llaves.keyId;
    this.clavePublicaAdminPem = llaves.clavePublicaPem;
    this.clavePrivadaAdminPem = llaves.clavePrivadaPem;
    this.ahora = opciones.ahora ?? (() => new Date());
    this.materialActual = generarMaterialEpocaInicial(this.equipoId, { ahora: this.ahora });
  }

  get epocaActual(): number {
    return this.materialActual.epoca;
  }

  /** Registra el equipo en un relé ciego entregando únicamente llaves públicas Ed25519 (0 secretos AES/HKDF). */
  vincularReleCiego(rele: ReleCiegoZeroKnowledge): void {
    rele.registrarEquipo({
      equipoId: this.equipoId,
      keyIdAdmin: this.keyIdAdmin,
      clavePublicaAdminPem: this.clavePublicaAdminPem,
      epocaInicial: this.materialActual.epoca,
      dispositivosIniciales: [...this.dispositivos.values()].filter((d) => d.activo),
    });
    this.relesVinculados.add(rele);
  }

  /**
   * Registra un dispositivo activo Ed25519.
   * Rechaza fail-closed miembros revocados, llaves de dispositivo revocadas o `keyId` ya asignado a otro miembro/nodo.
   */
  registrarDispositivoActivo(entrada: {
    readonly miembroId: string;
    readonly nodoId: string;
    readonly keyId: string;
    readonly clavePublicaPem: string;
  }): { readonly ok: true; readonly dispositivo: RegistroDispositivoEquipo } | { readonly ok: false; readonly motivo: string } {
    if (typeof entrada.miembroId !== "string" || !RE_ID_SEGURO.test(entrada.miembroId)) {
      return { ok: false, motivo: "miembroId inválido" };
    }
    if (typeof entrada.nodoId !== "string" || !RE_NODO_ID.test(entrada.nodoId)) {
      return { ok: false, motivo: "nodoId inválido" };
    }
    if (this.miembrosRevocados.has(entrada.miembroId)) {
      return { ok: false, motivo: "miembro revocado: no puede registrar nuevos dispositivos" };
    }
    if (this.dispositivosRevocados.has(entrada.keyId)) {
      return { ok: false, motivo: "llave de dispositivo revocada permanentemente: prohibido reutilizarla" };
    }
    const existente = this.dispositivos.get(entrada.keyId);
    if (existente) {
      if (!existente.activo || existente.miembroId !== entrada.miembroId || existente.nodoId !== entrada.nodoId) {
        return {
          ok: false,
          motivo: "keyId ya registrado para otro miembro/nodo o previamente desactivado",
        };
      }
    }
    try {
      validarClavePublicaEd25519(entrada.clavePublicaPem, entrada.keyId);
    } catch {
      return { ok: false, motivo: "clave pública Ed25519 o keyId inválido" };
    }
    const reg: RegistroDispositivoEquipo = {
      nodoId: entrada.nodoId,
      miembroId: entrada.miembroId,
      keyId: entrada.keyId,
      clavePublicaPem: entrada.clavePublicaPem,
      activo: true,
    };
    this.dispositivos.set(reg.keyId, reg);

    // Sincronizar llave pública de verificación con todos los relés ciegos vinculados (0 secretos!)
    if (this.relesVinculados.size > 0) {
      const aviso = this.emitirAvisoPoliticaRele();
      for (const rele of this.relesVinculados) {
        rele.aplicarAvisoPolitica(aviso);
      }
    }

    return { ok: true, dispositivo: { ...reg } };
  }

  /**
   * Entrega el paquete de la época vigente SOLO a dispositivos activos de miembros NO revocados.
   * Un miembro o dispositivo revocado recibe rechazo fail-closed (jamás obtiene el secreto de `epoca + 1`).
   */
  obtenerPaqueteEpocaParaDispositivo(
    keyId: string,
  ): { readonly ok: true; readonly paquete: PaqueteDistribucionEpoca } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    if (this.dispositivosRevocados.has(keyId)) {
      return { ok: false, bloqueadoPor: "dispositivo-revocado", motivo: "dispositivo revocado sin acceso a la nueva época" };
    }
    const disp = this.dispositivos.get(keyId);
    if (!disp || !disp.activo) {
      return { ok: false, bloqueadoPor: "dispositivo-desconocido", motivo: "dispositivo no registrado o inactivo" };
    }
    if (this.miembrosRevocados.has(disp.miembroId)) {
      return { ok: false, bloqueadoPor: "miembro-revocado", motivo: "miembro revocado: prohibido distribuir nueva clave de época" };
    }
    return {
      ok: true,
      paquete: {
        materialEpoca: clonarMaterialEpoca(this.materialActual),
        dispositivosActivos: [...this.dispositivos.values()].filter((d) => d.activo).map((d) => ({ ...d })),
        miembrosRevocados: [...this.miembrosRevocados],
        dispositivosRevocados: [...this.dispositivosRevocados],
      },
    };
  }

  /**
   * Revoca a un miembro (acoplado opcionalmente a `MenteEquipo.revocarMiembro`), invalida todos sus
   * dispositivos, rota la clave de equipo a `epoca + 1` con secreto CSPRNG nuevo, y actualiza la
   * política firmada en los relés ciegos.
   */
  revocarMiembroYRotarEpoca(entrada: {
    readonly miembroIdObjetivo: string;
    readonly motivo?: string;
    readonly menteEquipo?: MenteEquipo;
    readonly adminSesionToken?: string;
    readonly releCiego?: ReleCiegoZeroKnowledge;
  }):
    | {
        readonly ok: true;
        readonly nuevaEpoca: number;
        readonly dispositivosRevocados: readonly string[];
        readonly avisoRele: AvisoPoliticaReleEd25519;
      }
    | { readonly ok: false; readonly motivo: string } {
    if (typeof entrada.miembroIdObjetivo !== "string" || !RE_ID_SEGURO.test(entrada.miembroIdObjetivo)) {
      return { ok: false, motivo: "miembroIdObjetivo inválido" };
    }

    if (entrada.menteEquipo) {
      if (entrada.menteEquipo.equipoId !== this.equipoId) {
        return { ok: false, motivo: "equipoId de MenteEquipo no coincide con GestorEpocasEquipoZK" };
      }
      if (!entrada.adminSesionToken) {
        return { ok: false, motivo: "adminSesionToken requerido para revocar en MenteEquipo" };
      }
      const revMente = entrada.menteEquipo.revocarMiembro({
        adminSesionToken: entrada.adminSesionToken,
        miembroIdObjetivo: entrada.miembroIdObjetivo,
        ...(entrada.motivo !== undefined ? { motivo: entrada.motivo } : {}),
      });
      if (!revMente.ok) {
        return { ok: false, motivo: revMente.motivo ?? "revocación rechazada por MenteEquipo" };
      }
    }

    this.miembrosRevocados.add(entrada.miembroIdObjetivo);
    const revDisps: string[] = [];
    for (const [k, d] of this.dispositivos.entries()) {
      if (d.miembroId === entrada.miembroIdObjetivo) {
        this.dispositivos.set(k, { ...d, activo: false });
        this.dispositivosRevocados.add(k);
        revDisps.push(k);
      }
    }

    const anterior = this.materialActual;
    this.materialActual = rotarEpocaClaveEquipo({
      materialActual: anterior,
      motivo: entrada.motivo ?? `revocación de ${entrada.miembroIdObjetivo}`,
      ahora: this.ahora,
    });
    anterior.secretoEpoca.fill(0);

    const avisoRele = this.emitirAvisoPoliticaRele();
    const relesDestino = new Set<ReleCiegoZeroKnowledge>(this.relesVinculados);
    if (entrada.releCiego) relesDestino.add(entrada.releCiego);
    for (const rele of relesDestino) {
      const resRele = rele.aplicarAvisoPolitica(avisoRele);
      if (!resRele.ok) {
        return { ok: false, motivo: `relé rechazó aviso de rotación: ${resRele.motivo}` };
      }
    }

    return {
      ok: true,
      nuevaEpoca: this.materialActual.epoca,
      dispositivosRevocados: revDisps,
      avisoRele,
    };
  }

  emitirAvisoPoliticaRele(): AvisoPoliticaReleEd25519 {
    const dispositivosActivos = [...this.dispositivos.values()]
      .filter((d) => d.activo && !this.miembrosRevocados.has(d.miembroId) && !this.dispositivosRevocados.has(d.keyId))
      .sort((a, b) => (a.keyId < b.keyId ? -1 : a.keyId > b.keyId ? 1 : 0))
      .map((d) => ({ ...d }));
    const payload: AvisoPoliticaReleEd25519["payload"] = {
      version: 1,
      equipoId: this.equipoId,
      epocaMinima: this.materialActual.epoca,
      dispositivosActivos,
      miembrosRevocados: [...this.miembrosRevocados].sort(),
      dispositivosRevocados: [...this.dispositivosRevocados].sort(),
      emitidoPorKeyId: this.keyIdAdmin,
      emitidoEn: this.ahora().toISOString(),
    };
    const canon = jsonCanonicoZK(payload);
    const selloSha256 = sha256Hex(`${DOMINIO_AVISO_RELE_V1}\n${canon}`);
    const priv = createPrivateKey(this.clavePrivadaAdminPem);
    const firmaEd25519Base64Url = cryptoSign(
      null,
      Buffer.from(`${DOMINIO_AVISO_RELE_V1}\n${selloSha256}\n${canon}`, "utf-8"),
      priv,
    ).toString("base64url");
    return structuredClone({ payload, selloSha256, firmaEd25519Base64Url });
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Nodo / Dispositivo de Sincronización E2E (`NodoSincroCifradoE2E`)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Cliente de sincronización E2E (PC, móvil PWA/iOS o Faro `133`) que envuelve un `AlmacenCRDTLocalFirst`,
 * cifra cada delta/snapshot con `AES-256-GCM` + `HKDF-SHA256` + `Ed25519` y sincroniza vía relé ciego.
 */
export class NodoSincroCifradoE2E {
  readonly nodoId: string;
  readonly miembroId: string;
  readonly equipoId: string;
  readonly keyId: string;
  readonly almacen: AlmacenCRDTLocalFirst;
  private readonly llaves: ParLlavesDispositivoEd25519;
  private readonly ahora: () => Date;
  private materialEpoca: MaterialEpocaCifrado;
  private readonly dispositivos = new Map<string, RegistroDispositivoEquipo>();
  private readonly miembrosRevocados = new Set<string>();
  private readonly dispositivosRevocados = new Set<string>();
  private readonly noncesVistos = new Map<string, number>();
  private readonly ivsVistosEpoca = new Set<string>();
  private ultimaSecuenciaLeida = 0;

  constructor(opciones: {
    readonly nodoId: string;
    readonly miembroId: string;
    readonly llavesDispositivo: ParLlavesDispositivoEd25519;
    readonly paqueteInicial: PaqueteDistribucionEpoca;
    readonly ahora?: () => Date;
  }) {
    validarKeyPairEd25519(opciones.llavesDispositivo);
    const mat = validarMaterialEpoca(opciones.paqueteInicial.materialEpoca);
    this.nodoId = opciones.nodoId;
    this.miembroId = opciones.miembroId;
    this.equipoId = mat.equipoId;
    this.keyId = opciones.llavesDispositivo.keyId;
    this.llaves = { ...opciones.llavesDispositivo };
    this.ahora = opciones.ahora ?? (() => new Date());
    this.almacen = new AlmacenCRDTLocalFirst({
      nodoId: this.nodoId,
      ahoraMs: () => this.ahora().getTime(),
    });
    this.materialEpoca = clonarMaterialEpoca(mat);
    this.sincronizarDirectorio(opciones.paqueteInicial);
  }

  get epocaActual(): number {
    return this.materialEpoca.epoca;
  }

  /** Actualiza el directorio de dispositivos confiables y listas de revocación sin retroceder época. */
  actualizarDirectorio(paquete: PaqueteDistribucionEpoca): void {
    const mat = validarMaterialEpoca(paquete.materialEpoca);
    if (mat.equipoId !== this.equipoId) {
      throw new Error("paquete pertenece a otro equipo");
    }
    if (mat.epoca < this.materialEpoca.epoca) {
      throw new Error("prohibido retroceder la época criptográfica del dispositivo");
    }
    if (mat.epoca > this.materialEpoca.epoca) {
      this.materialEpoca.secretoEpoca.fill(0);
      this.materialEpoca = clonarMaterialEpoca(mat);
      this.ivsVistosEpoca.clear();
    }
    this.sincronizarDirectorio(paquete);
  }

  private sincronizarDirectorio(paquete: PaqueteDistribucionEpoca): void {
    for (const m of paquete.miembrosRevocados) this.miembrosRevocados.add(m);
    for (const k of paquete.dispositivosRevocados) this.dispositivosRevocados.add(k);
    this.dispositivos.clear();
    for (const d of paquete.dispositivosActivos) {
      const val = validarRegistroDispositivo(d);
      if (this.miembrosRevocados.has(val.miembroId) || this.dispositivosRevocados.has(val.keyId)) continue;
      this.dispositivos.set(val.keyId, val);
    }
  }

  /** Cifra el delta Merkle mínimo (o snapshot completo si no se provee árbol remoto) y lo publica en el relé ciego. */
  publicarEnRele(
    rele: ReleCiegoZeroKnowledge,
    opciones?: {
      readonly arbolDestino?: ArbolMerkleCRDT;
      readonly huellasDestino?: ReadonlyMap<string, string>;
    },
  ): { readonly ok: true; readonly secuencia: number; readonly sobre: SobreCifradoE2E } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    if (this.miembrosRevocados.has(this.miembroId) || this.dispositivosRevocados.has(this.keyId)) {
      return { ok: false, bloqueadoPor: "emisor-revocado", motivo: "este dispositivo/miembro está revocado" };
    }
    let sobre: SobreCifradoE2E;
    if (opciones?.arbolDestino) {
      const delta = this.almacen.calcularDeltaPara(opciones.arbolDestino, opciones.huellasDestino);
      sobre = cifrarSobreCrdtE2E({
        materialEpoca: this.materialEpoca,
        nodoEmisor: this.nodoId,
        miembroEmisor: this.miembroId,
        llavesEmisor: this.llaves,
        tipoRecurso: "crdt-delta",
        merkleRaiz: delta.origenRaizSha256,
        cargaUtil: delta,
        ahora: this.ahora,
      });
    } else {
      const estado = this.almacen.exportarEstado();
      sobre = cifrarSobreCrdtE2E({
        materialEpoca: this.materialEpoca,
        nodoEmisor: this.nodoId,
        miembroEmisor: this.miembroId,
        llavesEmisor: this.llaves,
        tipoRecurso: "crdt-estado",
        merkleRaiz: estado.raizMerkleSha256,
        cargaUtil: estado,
        ahora: this.ahora,
      });
    }
    const pub = rele.publicarSobreOpaco(sobre);
    if (!pub.ok) return pub;
    return { ok: true, secuencia: pub.secuencia, sobre };
  }

  /**
   * Verifica, descifra y aplica un sobre CRDT (`crdt-delta` o `crdt-estado`) al almacén local.
   * Rechaza explícitamente tipos de recurso no-CRDT para evitar falsos positivos silenciosos.
   */
  recibirSobreCifrado(
    sobre: unknown,
  ): { readonly ok: true; readonly raizMerkleLocal: string } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    const desc = descifrarYVerificarSobreE2E<DeltaMinimoCRDT | EstadoCRDT>({
      sobre,
      materialEpocaActual: this.materialEpoca,
      dispositivosConfiables: this.dispositivos,
      miembrosRevocados: this.miembrosRevocados,
      dispositivosRevocados: this.dispositivosRevocados,
      noncesVistos: this.noncesVistos,
      ivsVistos: this.ivsVistosEpoca,
      ahoraMs: this.ahora().getTime(),
    });
    if (!desc.ok) return desc;

    if (desc.aad.tipoRecurso !== "crdt-delta" && desc.aad.tipoRecurso !== "crdt-estado") {
      return {
        ok: false,
        bloqueadoPor: "tipo-recurso-no-soportado",
        motivo: `recibirSobreCifrado solo aplica recursos CRDT (recibido: ${desc.aad.tipoRecurso})`,
      };
    }

    try {
      if (desc.aad.tipoRecurso === "crdt-delta") {
        this.almacen.aplicarDeltaRemoto(desc.cargaUtil as DeltaMinimoCRDT);
      } else {
        this.almacen.fusionarEstadoRemoto(desc.cargaUtil as EstadoCRDT);
      }
      return { ok: true, raizMerkleLocal: this.almacen.obtenerArbolMerkle().raizSha256 };
    } catch {
      return {
        ok: false,
        bloqueadoPor: "crdt-rechazado",
        motivo: "carga CRDT descifrada rechazada por invariantes del almacén local",
      };
    }
  }

  /**
   * Descarga y aplica todos los sobres pendientes desde el relé ciego Zero-Knowledge.
   * INVARIANTE ANTI-PÉRDIDA: si llega un sobre de `epoca-futura` (otro dispositivo ya rotó antes),
   * detiene el avance de `ultimaSecuenciaLeida` para reprocesarlo íntegramente tras `actualizarDirectorio`.
   */
  sincronizarDesdeRele(rele: ReleCiegoZeroKnowledge): ResultadoSincronizacionNodo {
    const pendientes = rele.obtenerSobresDesde(this.equipoId, this.ultimaSecuenciaLeida);
    let aplicados = 0;
    let omitidosPropios = 0;
    const rechazados: Array<{ readonly secuencia: number; readonly bloqueadoPor: string; readonly motivo: string }> = [];

    for (const item of pendientes) {
      if (item.sobre.aad.keyIdEmisor === this.keyId && item.sobre.aad.nodoEmisor === this.nodoId) {
        this.ultimaSecuenciaLeida = Math.max(this.ultimaSecuenciaLeida, item.secuencia);
        omitidosPropios += 1;
        continue;
      }
      const res = this.recibirSobreCifrado(item.sobre);
      if (res.ok) {
        this.ultimaSecuenciaLeida = Math.max(this.ultimaSecuenciaLeida, item.secuencia);
        aplicados += 1;
      } else {
        rechazados.push({ secuencia: item.secuencia, bloqueadoPor: res.bloqueadoPor, motivo: res.motivo });
        if (res.bloqueadoPor === "epoca-futura") {
          // NO avanzar cursor ante época futura: reprocesar en cuanto el nodo reciba la nueva clave de época
          break;
        }
        this.ultimaSecuenciaLeida = Math.max(this.ultimaSecuenciaLeida, item.secuencia);
      }
    }

    return {
      aplicados,
      omitidosPropios,
      rechazados,
      ultimaSecuencia: this.ultimaSecuenciaLeida,
      raizMerkleLocal: this.almacen.obtenerArbolMerkle().raizSha256,
    };
  }
}

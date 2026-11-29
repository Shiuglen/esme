// Canal de Actualizaciones Firmadas Ed25519 con Rollback Atómico en 1 Clic (`GestorCanalActualizaciones`, Ronda 14):
//  - Manifiestos de release con esquema cerrado firmados con Ed25519 (0 deps npm externas).
//  - Política fail-closed: bloqueado en `direct-law`, rechaza firmas inválidas/llaves no confiables,
//    paquetes alterados (SHA-256 `timingSafeEqual`), downgrade silencioso y cambios de canal no autorizados.
//  - Respaldo atómico completo (`0600`, `O_NOFOLLOW`, `fsync` + `rename`) antes de activar la nueva versión.
//  - Verificación post-aplicación obligatoria: si `verificadorSalud()` falla o lanza, dispara
//    **rollback automático inmediato** sin perder datos.
//  - Rollback manual en 1 clic (`ejecutarRollback`) verificando el SHA-256 del respaldo en disco.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as ed25519Sign,
  timingSafeEqual,
  verify as ed25519Verify,
} from "node:crypto";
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
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { validarDirDatosSeguroEquipo } from "./cuentas-empresa.js";

export const VERSION_INICIAL_CANAL_DEFECTO = "3.14.0";
export const FORMATO_MANIFIESTO_RELEASE = "esme-release-v1" as const;
export const MAX_BYTES_PAQUETE_RELEASE = 50 * 1024 * 1024; // 50 MiB
export const MAX_HISTORIAL_RESPALDOS = 10;

export type CanalActualizacion = "empresa-estable" | "frontera";

export interface ParLlavesReleaseEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface ManifiestoReleaseSinFirma {
  readonly formato: typeof FORMATO_MANIFIESTO_RELEASE;
  readonly version: string;
  readonly canal: CanalActualizacion;
  readonly notas: string;
  readonly sha256Paquete: string;
  readonly tamanoBytes: number;
  readonly publicadoEn: string;
  readonly keyId: string;
}

export interface ManifiestoReleaseFirmado extends ManifiestoReleaseSinFirma {
  readonly firmaEd25519: string;
}

export interface EntradaRespaldoActualizacion {
  readonly respaldoId: string;
  readonly version: string;
  readonly sha256Paquete: string;
  readonly tamanoBytes: number;
  readonly creadoEn: string;
  readonly archivoRelativo: string;
}

export interface ResumenDisponibleActualizacion {
  readonly version: string;
  readonly notas: string;
  readonly sha256: string;
  readonly firmaValida: boolean;
}

export interface EstadoCanalActualizacionesPublico {
  readonly versionActual: string;
  readonly canal: CanalActualizacion;
  readonly canalConfigurado: boolean;
  readonly motivoEstado?: string;
  readonly ultimaComprobacion: string;
  readonly disponible?: ResumenDisponibleActualizacion;
  readonly puedeRollback: boolean;
  readonly versionAnterior?: string;
  readonly totalRespaldos: number;
}

export interface ResultadoAplicarActualizacion {
  readonly ok: boolean;
  readonly versionActiva: string;
  readonly versionAnterior?: string;
  readonly respaldoId?: string;
  readonly sha256?: string;
  readonly rollbackAutomatico?: boolean;
  readonly codigo?:
    | "DIRECT_LAW_ACTIVO"
    | "OPERACION_EN_CURSO"
    | "FIRMA_ED25519_INVALIDA"
    | "CANAL_INCOMPATIBLE"
    | "DOWNGRADE_PROHIBIDO"
    | "SHA256_PAQUETE_INVALIDO"
    | "SALUD_FALLIDA_ROLLBACK_AUTOMATICO"
    | "SIN_ACTUALIZACION_DISPONIBLE";
  readonly error?: string;
}

export interface ResultadoRollbackActualizacion {
  readonly ok: boolean;
  readonly versionActiva: string;
  readonly restauradaDesde?: string;
  readonly respaldoId?: string;
  readonly sha256?: string;
  readonly codigo?: "SIN_RESPALDO" | "RESPALDO_CORRUPTO" | "OPERACION_EN_CURSO";
  readonly error?: string;
}

export type VerificadorSaludActualizacion = (ctx: {
  readonly version: string;
  readonly sha256Paquete: string;
  readonly rutaPaqueteActivo: string;
}) => Promise<{ readonly ok: boolean; readonly detalle?: string }> | { readonly ok: boolean; readonly detalle?: string };

export interface OpcionesGestorCanalActualizaciones {
  readonly dirDatos: string;
  readonly versionInicial?: string;
  readonly canal?: CanalActualizacion;
  readonly parLlavesRelease?: ParLlavesReleaseEd25519;
  readonly llavesPublicasConfiables?: ReadonlyMap<string, string>;
  readonly proveedorReleaseRemoto?: (canal: CanalActualizacion) => Promise<{
    readonly manifiesto: ManifiestoReleaseFirmado;
    readonly paqueteBytes: Uint8Array;
  } | null> | {
    readonly manifiesto: ManifiestoReleaseFirmado;
    readonly paqueteBytes: Uint8Array;
  } | null;
  readonly ahora?: () => Date;
}

interface EstadoCanalPersistido {
  readonly versionEsquema: 1;
  versionActual: string;
  sha256Activo: string;
  canal: CanalActualizacion;
  ultimaComprobacion: string;
  motivoEstado?: string;
  disponible?: ResumenDisponibleActualizacion;
  versionAnterior?: string;
  respaldoActivoRollbackId?: string;
  historialRespaldos: EntradaRespaldoActualizacion[];
}

const DOMINIO_FIRMA_RELEASE = "esme-canal-release-ed25519-v1";
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const RE_SIG_B64URL = /^[A-Za-z0-9_-]{86}$/;
const RE_KEY_ID = /^[a-z0-9][a-z0-9._:-]{1,63}$/i;
const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const RE_RESPALDO_ARCHIVO = /^respaldos\/respaldo-[0-9a-f]{12}\.bin$/;

function sha256BufferHex(datos: Uint8Array | string): string {
  return createHash("sha256").update(datos).digest("hex");
}

function compararHexConstante(a: string, b: string): boolean {
  if (!RE_SHA256_HEX.test(a) || !RE_SHA256_HEX.test(b)) return false;
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function esObjetoPlanoSeguro(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== "object" || Array.isArray(val)) return false;
  if (Object.getOwnPropertySymbols(val).length > 0) return false;
  const proto = Object.getPrototypeOf(val);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const k of Object.getOwnPropertyNames(val)) {
    if (CLAVES_PROTOTIPO.has(k)) return false;
  }
  return true;
}

export function compararSemverEstricto(a: string, b: string): number {
  const ma = RE_SEMVER.exec(a);
  const mb = RE_SEMVER.exec(b);
  if (!ma || !mb) {
    throw new Error(`versión semver inválida: «${a}» vs «${b}»`);
  }
  const pa = [Number(ma[1]), Number(ma[2]), Number(ma[3])] as const;
  const pb = [Number(mb[1]), Number(mb[2]), Number(mb[3])] as const;
  for (let i = 0; i < 3; i++) {
    if (pa[i]! !== pb[i]!) return pa[i]! > pb[i]! ? 1 : -1;
  }
  return 0;
}

export function generarParLlavesReleaseEd25519(): ParLlavesReleaseEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const keyId = `rel-${sha256BufferHex(clavePublicaPem).slice(0, 12)}`;
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

function validarSinFirmaRelease(obj: unknown): ManifiestoReleaseSinFirma {
  if (!esObjetoPlanoSeguro(obj)) {
    throw new Error("manifiesto de release inválido o con prototipos");
  }
  const permitidas = new Set([
    "formato",
    "version",
    "canal",
    "notas",
    "sha256Paquete",
    "tamanoBytes",
    "publicadoEn",
    "keyId",
  ]);
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (!permitidas.has(k)) {
      throw new Error(`campo no permitido en manifiesto de release: «${k}»`);
    }
  }
  if (obj.formato !== FORMATO_MANIFIESTO_RELEASE) {
    throw new Error(`formato de manifiesto inválido: ${String(obj.formato)}`);
  }
  if (typeof obj.version !== "string" || !RE_SEMVER.test(obj.version)) {
    throw new Error(`version semver inválida: ${String(obj.version)}`);
  }
  if (obj.canal !== "empresa-estable" && obj.canal !== "frontera") {
    throw new Error(`canal inválido: ${String(obj.canal)}`);
  }
  if (typeof obj.notas !== "string" || obj.notas.trim().length < 2 || obj.notas.length > 1000 || RE_CONTROL.test(obj.notas)) {
    throw new Error("notas de release inválidas");
  }
  if (typeof obj.sha256Paquete !== "string" || !RE_SHA256_HEX.test(obj.sha256Paquete)) {
    throw new Error("sha256Paquete inválido");
  }
  if (
    typeof obj.tamanoBytes !== "number" ||
    !Number.isInteger(obj.tamanoBytes) ||
    obj.tamanoBytes < 1 ||
    obj.tamanoBytes > MAX_BYTES_PAQUETE_RELEASE
  ) {
    throw new Error("tamanoBytes fuera de rango seguro");
  }
  if (typeof obj.publicadoEn !== "string" || !RE_ISO.test(obj.publicadoEn)) {
    throw new Error("publicadoEn ISO inválido");
  }
  if (typeof obj.keyId !== "string" || !RE_KEY_ID.test(obj.keyId)) {
    throw new Error("keyId inválido");
  }
  return {
    formato: FORMATO_MANIFIESTO_RELEASE,
    version: obj.version,
    canal: obj.canal,
    notas: redactarSecretosEcosistema(obj.notas.trim()),
    sha256Paquete: obj.sha256Paquete,
    tamanoBytes: obj.tamanoBytes,
    publicadoEn: obj.publicadoEn,
    keyId: obj.keyId,
  };
}

export function firmarManifiestoRelease(
  sinFirma: ManifiestoReleaseSinFirma,
  parLlaves: ParLlavesReleaseEd25519,
): ManifiestoReleaseFirmado {
  const validado = validarSinFirmaRelease(sinFirma);
  if (validado.keyId !== parLlaves.keyId) {
    throw new Error("keyId del manifiesto no coincide con el par de llaves de firma");
  }
  const payload = Buffer.from(`${DOMINIO_FIRMA_RELEASE}\0${jsonCanonico(validado)}`, "utf8");
  const firmaEd25519 = ed25519Sign(null, payload, createPrivateKey(parLlaves.clavePrivadaPem)).toString("base64url");
  return { ...validado, firmaEd25519 };
}

export function verificarManifiestoRelease(
  manifiesto: unknown,
  llavesPublicasConfiables: ReadonlyMap<string, string>,
): { readonly valido: true; readonly manifiesto: ManifiestoReleaseFirmado } | { readonly valido: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(manifiesto)) {
    return { valido: false, motivo: "manifiesto inválido o con claves de prototipo" };
  }
  const { firmaEd25519, ...sinFirmaRaw } = manifiesto;
  if (typeof firmaEd25519 !== "string" || !RE_SIG_B64URL.test(firmaEd25519)) {
    return { valido: false, motivo: "firmaEd25519 ausente o malformada" };
  }
  let validado: ManifiestoReleaseSinFirma;
  try {
    validado = validarSinFirmaRelease(sinFirmaRaw);
  } catch (err) {
    return { valido: false, motivo: err instanceof Error ? err.message : "esquema de manifiesto inválido" };
  }
  const pubPem = llavesPublicasConfiables.get(validado.keyId);
  if (!pubPem) {
    return { valido: false, motivo: `llave pública Ed25519 no confiable: ${validado.keyId}` };
  }
  try {
    const firmaBuf = Buffer.from(firmaEd25519, "base64url");
    if (firmaBuf.byteLength !== 64 || firmaBuf.toString("base64url") !== firmaEd25519) {
      return { valido: false, motivo: "firmaEd25519 no canónica o longitud inválida" };
    }
    const payload = Buffer.from(`${DOMINIO_FIRMA_RELEASE}\0${jsonCanonico(validado)}`, "utf8");
    const ok = ed25519Verify(null, payload, createPublicKey(pubPem), firmaBuf);
    if (!ok) return { valido: false, motivo: "firma criptográfica Ed25519 inválida" };
  } catch {
    return { valido: false, motivo: "error verificando firma Ed25519" };
  }
  return { valido: true, manifiesto: { ...validado, firmaEd25519 } };
}

function leerBytesSeguroNoFollow(ruta: string, maxBytes: number): Buffer | null {
  let fd: number;
  try {
    fd = openSync(ruta, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`archivo no regular: ${ruta}`);
    if (st.size > maxBytes) throw new Error(`archivo excede ${maxBytes} bytes: ${ruta}`);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function escribirBytesAtomico0600(rutaFinal: string, datos: Uint8Array): void {
  const dir = path.dirname(rutaFinal);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirReal = realpathSync(dir);
  if (dirReal !== path.resolve(dir)) {
    throw new Error(`directorio padre resolvió a ruta inesperada (posible symlink): ${dir}`);
  }
  try {
    const st = lstatSync(rutaFinal);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`archivo destino es symlink o no regular: ${rutaFinal}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw err;
  }
  const tmp = path.join(dirReal, `.esme-upd-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  let fd: number | undefined;
  try {
    fd = openSync(tmp, flags, 0o600);
    fchmodSync(fd, 0o600);
    writeSync(fd, datos, 0, datos.byteLength);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, rutaFinal);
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

export class GestorCanalActualizaciones {
  readonly dirActualizaciones: string;
  readonly parLlavesDefault?: ParLlavesReleaseEd25519;
  private readonly rutaEstado: string;
  private readonly rutaPaqueteActivo: string;
  private readonly dirRespaldos: string;
  private readonly llavesPublicas = new Map<string, string>();
  private readonly proveedorReleaseRemoto?: OpcionesGestorCanalActualizaciones["proveedorReleaseRemoto"];
  private readonly ahora: () => Date;
  private estado: EstadoCanalPersistido;
  private releasePendiente?: { readonly manifiesto: ManifiestoReleaseFirmado; readonly paqueteBytes: Uint8Array };
  private operacionEnCurso = false;

  constructor(opciones: OpcionesGestorCanalActualizaciones) {
    if (!esObjetoPlanoSeguro(opciones)) {
      throw new Error("opciones inválidas para GestorCanalActualizaciones");
    }
    const dirRaiz = validarDirDatosSeguroEquipo(opciones.dirDatos);
    this.dirActualizaciones = path.join(dirRaiz, "actualizaciones");
    mkdirSync(this.dirActualizaciones, { recursive: true, mode: 0o700 });
    this.dirRespaldos = path.join(this.dirActualizaciones, "respaldos");
    mkdirSync(this.dirRespaldos, { recursive: true, mode: 0o700 });
    this.rutaEstado = path.join(this.dirActualizaciones, "canal-actualizaciones.json");
    this.rutaPaqueteActivo = path.join(this.dirActualizaciones, "paquete-activo.bin");
    this.ahora = opciones.ahora ?? (() => new Date());
    this.proveedorReleaseRemoto = opciones.proveedorReleaseRemoto;

    // Sin autoconfianza circular en producción: únicamente confiamos en llaves públicas Ed25519
    // inyectadas explícitamente vía `llavesPublicasConfiables` (o `parLlavesRelease` explícito en pruebas/herramientas).
    if (opciones.parLlavesRelease) {
      createPublicKey(opciones.parLlavesRelease.clavePublicaPem);
      this.parLlavesDefault = opciones.parLlavesRelease;
      this.llavesPublicas.set(opciones.parLlavesRelease.keyId, opciones.parLlavesRelease.clavePublicaPem);
    }
    if (opciones.llavesPublicasConfiables) {
      for (const [k, v] of opciones.llavesPublicasConfiables.entries()) {
        if (RE_KEY_ID.test(k)) {
          createPublicKey(v);
          this.llavesPublicas.set(k, v);
        }
      }
    }

    const rawEstado = leerBytesSeguroNoFollow(this.rutaEstado, 1024 * 1024);
    if (rawEstado !== null) {
      this.estado = this.parsearEstado(rawEstado.toString("utf8"));
      if (leerBytesSeguroNoFollow(this.rutaPaqueteActivo, MAX_BYTES_PAQUETE_RELEASE) === null) {
        const bytesInit = Buffer.from(
          JSON.stringify({ esmeVersion: this.estado.versionActual, canal: this.estado.canal }),
          "utf8",
        );
        escribirBytesAtomico0600(this.rutaPaqueteActivo, bytesInit);
        this.estado.sha256Activo = sha256BufferHex(bytesInit);
        this.persistirEstado();
      }
    } else {
      const versionInicial = opciones.versionInicial ?? VERSION_INICIAL_CANAL_DEFECTO;
      if (!RE_SEMVER.test(versionInicial)) {
        throw new Error(`versionInicial semver inválida: ${versionInicial}`);
      }
      const canal: CanalActualizacion = opciones.canal ?? "empresa-estable";
      const bytesInit = Buffer.from(JSON.stringify({ esmeVersion: versionInicial, canal }), "utf8");
      const shaInit = sha256BufferHex(bytesInit);
      escribirBytesAtomico0600(this.rutaPaqueteActivo, bytesInit);
      this.estado = {
        versionEsquema: 1,
        versionActual: versionInicial,
        sha256Activo: shaInit,
        canal,
        ultimaComprobacion: this.ahora().toISOString(),
        historialRespaldos: [],
      };
      this.persistirEstado();
    }
  }

  private parsearEstado(raw: string): EstadoCanalPersistido {
    if (/"(?:__proto__|constructor|prototype)"\s*:/.test(raw)) {
      throw new Error("claves de prototipo prohibidas en canal-actualizaciones.json");
    }
    let protoDetectado = false;
    const parsed: unknown = JSON.parse(raw, (k, v) => {
      if (CLAVES_PROTOTIPO.has(k)) protoDetectado = true;
      return v;
    });
    if (protoDetectado || !esObjetoPlanoSeguro(parsed)) {
      throw new Error("canal-actualizaciones.json corrupto");
    }
    if (
      parsed.versionEsquema !== 1 ||
      typeof parsed.versionActual !== "string" ||
      !RE_SEMVER.test(parsed.versionActual) ||
      typeof parsed.sha256Activo !== "string" ||
      !RE_SHA256_HEX.test(parsed.sha256Activo) ||
      (parsed.canal !== "empresa-estable" && parsed.canal !== "frontera") ||
      !Array.isArray(parsed.historialRespaldos)
    ) {
      throw new Error("esquema inválido en canal-actualizaciones.json");
    }
    return parsed as unknown as EstadoCanalPersistido;
  }

  private persistirEstado(): void {
    escribirBytesAtomico0600(this.rutaEstado, Buffer.from(`${JSON.stringify(this.estado, null, 2)}\n`, "utf8"));
  }

  obtenerEstado(): EstadoCanalActualizacionesPublico {
    const puedeRollback = Boolean(
      this.estado.versionAnterior &&
        this.estado.respaldoActivoRollbackId &&
        this.estado.historialRespaldos.some((r) => r.respaldoId === this.estado.respaldoActivoRollbackId),
    );
    const canalConfigurado = this.llavesPublicas.size > 0 && Boolean(this.proveedorReleaseRemoto || this.releasePendiente);
    const motivoEstado =
      this.estado.motivoEstado ??
      (!canalConfigurado
        ? "sin canal configurado (configura proveedorReleaseRemoto y llavesPublicasConfiables Ed25519)"
        : undefined);
    return {
      versionActual: this.estado.versionActual,
      canal: this.estado.canal,
      canalConfigurado,
      ...(motivoEstado ? { motivoEstado } : {}),
      ultimaComprobacion: this.estado.ultimaComprobacion,
      ...(this.estado.disponible ? { disponible: this.estado.disponible } : {}),
      puedeRollback,
      ...(puedeRollback && this.estado.versionAnterior ? { versionAnterior: this.estado.versionAnterior } : {}),
      totalRespaldos: this.estado.historialRespaldos.length,
    };
  }

  obtenerHistorialRespaldos(): readonly EntradaRespaldoActualizacion[] {
    return this.estado.historialRespaldos.map((r) => ({ ...r }));
  }

  /**
   * Publica/registra en memoria un release candidato ya firmado (útil para pruebas o servidor local sin red externa).
   */
  registrarCandidatoLocal(manifiesto: ManifiestoReleaseFirmado, paqueteBytes: Uint8Array): {
    readonly ok: boolean;
    readonly error?: string;
  } {
    const ver = verificarManifiestoRelease(manifiesto, this.llavesPublicas);
    if (!ver.valido) {
      return { ok: false, error: ver.motivo };
    }
    if (compararSemverEstricto(ver.manifiesto.version, this.estado.versionActual) <= 0) {
      return { ok: false, error: `versión ${ver.manifiesto.version} no supera la versión activa ${this.estado.versionActual}` };
    }
    const shaReal = sha256BufferHex(paqueteBytes);
    if (paqueteBytes.byteLength !== ver.manifiesto.tamanoBytes || !compararHexConstante(shaReal, ver.manifiesto.sha256Paquete)) {
      return { ok: false, error: "SHA-256 o tamaño del paquete candidato no coincide con el manifiesto firmado" };
    }
    this.releasePendiente = { manifiesto: ver.manifiesto, paqueteBytes: Uint8Array.from(paqueteBytes) };
    this.estado.disponible = {
      version: ver.manifiesto.version,
      notas: ver.manifiesto.notas,
      sha256: ver.manifiesto.sha256Paquete,
      firmaValida: true,
    };
    this.estado.ultimaComprobacion = this.ahora().toISOString();
    this.persistirEstado();
    return { ok: true };
  }

  async comprobarActualizacion(): Promise<EstadoCanalActualizacionesPublico> {
    const ahoraIso = this.ahora().toISOString();
    this.estado.ultimaComprobacion = ahoraIso;

    if (this.llavesPublicas.size === 0) {
      this.releasePendiente = undefined;
      this.estado.disponible = undefined;
      this.estado.motivoEstado = "sin canal configurado: faltan llaves públicas Ed25519 confiables de release";
      this.persistirEstado();
      return this.obtenerEstado();
    }

    if (this.proveedorReleaseRemoto) {
      const candidato = await this.proveedorReleaseRemoto(this.estado.canal);
      if (candidato) {
        const ver = verificarManifiestoRelease(candidato.manifiesto, this.llavesPublicas);
        const shaReal = sha256BufferHex(candidato.paqueteBytes);
        if (
          ver.valido &&
          ver.manifiesto.canal === this.estado.canal &&
          compararSemverEstricto(ver.manifiesto.version, this.estado.versionActual) > 0 &&
          candidato.paqueteBytes.byteLength === ver.manifiesto.tamanoBytes &&
          compararHexConstante(shaReal, ver.manifiesto.sha256Paquete)
        ) {
          this.releasePendiente = {
            manifiesto: ver.manifiesto,
            paqueteBytes: Uint8Array.from(candidato.paqueteBytes),
          };
          this.estado.disponible = {
            version: ver.manifiesto.version,
            notas: ver.manifiesto.notas,
            sha256: ver.manifiesto.sha256Paquete,
            firmaValida: true,
          };
          this.estado.motivoEstado = undefined;
        } else {
          this.releasePendiente = undefined;
          this.estado.disponible = undefined;
          this.estado.motivoEstado = ver.valido
            ? "sin actualización aplicable (versión ya activa, canal incompatible o paquete alterado)"
            : `release remoto rechazado: ${ver.motivo}`;
        }
      } else {
        this.releasePendiente = undefined;
        this.estado.disponible = undefined;
        this.estado.motivoEstado = "sin actualizaciones nuevas en el canal";
      }
    } else if (!this.releasePendiente) {
      // Honestidad estricta: jamás fabricar ni autofirmar releases sintéticos cuando no existe canal configurado.
      this.estado.disponible = undefined;
      this.estado.motivoEstado = "sin canal configurado (configura proveedorReleaseRemoto o suministra un paquete firmado Ed25519)";
    }

    this.persistirEstado();
    return this.obtenerEstado();
  }

  async aplicarActualizacion(entrada: {
    readonly manifiesto?: ManifiestoReleaseFirmado;
    readonly paqueteBytes?: Uint8Array;
    readonly verificadorSalud?: VerificadorSaludActualizacion;
    readonly leyVuelo?: "normal-law" | "alternate-law" | "direct-law";
  } = {}): Promise<ResultadoAplicarActualizacion> {
    if (entrada.leyVuelo === "direct-law") {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "DIRECT_LAW_ACTIVO",
        error: "actualización bloqueada fail-closed en Ley Directa",
      };
    }
    if (this.operacionEnCurso) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "OPERACION_EN_CURSO",
        error: "ya existe una operación de actualización o rollback en curso",
      };
    }

    const manifiesto = entrada.manifiesto ?? this.releasePendiente?.manifiesto;
    const paqueteBytes = entrada.paqueteBytes ?? this.releasePendiente?.paqueteBytes;
    if (!manifiesto || !paqueteBytes) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "SIN_ACTUALIZACION_DISPONIBLE",
        error: "no hay actualización verificada pendiente; ejecuta comprobar primero",
      };
    }

    const ver = verificarManifiestoRelease(manifiesto, this.llavesPublicas);
    if (!ver.valido) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "FIRMA_ED25519_INVALIDA",
        error: `manifiesto rechazado: ${ver.motivo}`,
      };
    }
    if (ver.manifiesto.canal !== this.estado.canal) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "CANAL_INCOMPATIBLE",
        error: `canal del release («${ver.manifiesto.canal}») no coincide con el canal activo («${this.estado.canal}»)`,
      };
    }
    if (compararSemverEstricto(ver.manifiesto.version, this.estado.versionActual) <= 0) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "DOWNGRADE_PROHIBIDO",
        error: `prohibido downgrade o reinstalación silenciosa (${ver.manifiesto.version} <= ${this.estado.versionActual}); usa rollback explícito`,
      };
    }
    const shaReal = sha256BufferHex(paqueteBytes);
    if (
      !(paqueteBytes instanceof Uint8Array) ||
      paqueteBytes.byteLength !== ver.manifiesto.tamanoBytes ||
      !compararHexConstante(shaReal, ver.manifiesto.sha256Paquete)
    ) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "SHA256_PAQUETE_INVALIDO",
        error: "SHA-256 o tamaño del paquete no coincide con el manifiesto firmado Ed25519",
      };
    }

    this.operacionEnCurso = true;
    const versionPrevia = this.estado.versionActual;
    let bytesPrevios: Buffer;
    let shaPrevio: string;
    let respaldoId: string;
    let archivoRelativo: string;

    try {
      const actualDisco = leerBytesSeguroNoFollow(this.rutaPaqueteActivo, MAX_BYTES_PAQUETE_RELEASE);
      bytesPrevios =
        actualDisco ?? Buffer.from(JSON.stringify({ esmeVersion: versionPrevia, canal: this.estado.canal }), "utf8");
      shaPrevio = sha256BufferHex(bytesPrevios);
      respaldoId = `respaldo-${randomBytes(6).toString("hex")}`;
      archivoRelativo = `respaldos/${respaldoId}.bin`;
      const rutaRespaldo = path.join(this.dirActualizaciones, archivoRelativo);

      // 1. Respaldo atómico completo ANTES de tocar el paquete activo
      escribirBytesAtomico0600(rutaRespaldo, bytesPrevios);

      // 2. Activación atómica del paquete nuevo
      escribirBytesAtomico0600(this.rutaPaqueteActivo, paqueteBytes);

      // 3. Verificación post-aplicación obligatoria con rollback automático inmediato si falla
      let saludOk = true;
      let detalleFallo = "";
      try {
        if (entrada.verificadorSalud) {
          const resSalud = await entrada.verificadorSalud({
            version: ver.manifiesto.version,
            sha256Paquete: ver.manifiesto.sha256Paquete,
            rutaPaqueteActivo: this.rutaPaqueteActivo,
          });
          saludOk = Boolean(resSalud?.ok);
          detalleFallo = resSalud?.detalle ?? "chequeo de salud devolvió ok=false";
        } else {
          // Chequeo mínimo real: verificar integridad SHA-256 del paquete recién escrito en disco
          const verifDisco = leerBytesSeguroNoFollow(this.rutaPaqueteActivo, MAX_BYTES_PAQUETE_RELEASE);
          saludOk = Boolean(verifDisco && compararHexConstante(sha256BufferHex(verifDisco), ver.manifiesto.sha256Paquete));
          if (!saludOk) detalleFallo = "el paquete activo en disco no superó la verificación SHA-256 post-escritura";
        }
      } catch (errSalud) {
        saludOk = false;
        detalleFallo = errSalud instanceof Error ? errSalud.message : "excepción en verificadorSalud";
      }

      if (!saludOk) {
        // ROLLBACK AUTOMÁTICO INMEDIATO desde el respaldo verificado
        const bytesBackup = leerBytesSeguroNoFollow(rutaRespaldo, MAX_BYTES_PAQUETE_RELEASE);
        if (bytesBackup && compararHexConstante(sha256BufferHex(bytesBackup), shaPrevio)) {
          escribirBytesAtomico0600(this.rutaPaqueteActivo, bytesBackup);
        } else {
          escribirBytesAtomico0600(this.rutaPaqueteActivo, bytesPrevios);
        }
        this.estado.versionActual = versionPrevia;
        this.estado.sha256Activo = shaPrevio;
        this.persistirEstado();
        return {
          ok: false,
          rollbackAutomatico: true,
          versionActiva: versionPrevia,
          versionAnterior: versionPrevia,
          respaldoId,
          sha256: shaPrevio,
          codigo: "SALUD_FALLIDA_ROLLBACK_AUTOMATICO",
          error: `verificación de salud fallida (${redactarSecretosEcosistema(detalleFallo).slice(0, 180)}): rollback automático ejecutado a ${versionPrevia}`,
        };
      }

      // 4. Commit atómico del nuevo estado
      const entradaRespaldo: EntradaRespaldoActualizacion = {
        respaldoId,
        version: versionPrevia,
        sha256Paquete: shaPrevio,
        tamanoBytes: bytesPrevios.byteLength,
        creadoEn: this.ahora().toISOString(),
        archivoRelativo,
      };
      this.estado.historialRespaldos.push(entradaRespaldo);
      while (this.estado.historialRespaldos.length > MAX_HISTORIAL_RESPALDOS) {
        const viejo = this.estado.historialRespaldos.shift();
        if (viejo && RE_RESPALDO_ARCHIVO.test(viejo.archivoRelativo)) {
          try {
            unlinkSync(path.join(this.dirActualizaciones, viejo.archivoRelativo));
          } catch {
            /* ignorar */
          }
        }
      }
      this.estado.versionAnterior = versionPrevia;
      this.estado.respaldoActivoRollbackId = respaldoId;
      this.estado.versionActual = ver.manifiesto.version;
      this.estado.sha256Activo = ver.manifiesto.sha256Paquete;
      this.estado.disponible = undefined;
      this.releasePendiente = undefined;
      this.persistirEstado();

      return {
        ok: true,
        versionActiva: ver.manifiesto.version,
        versionAnterior: versionPrevia,
        respaldoId,
        sha256: ver.manifiesto.sha256Paquete,
      };
    } finally {
      this.operacionEnCurso = false;
    }
  }

  ejecutarRollback(entrada: { readonly motivo?: string } = {}): ResultadoRollbackActualizacion {
    if (this.operacionEnCurso) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "OPERACION_EN_CURSO",
        error: "hay una operación de actualización o rollback en curso",
      };
    }
    const respaldoId = this.estado.respaldoActivoRollbackId;
    const respaldo = respaldoId
      ? this.estado.historialRespaldos.find((r) => r.respaldoId === respaldoId)
      : undefined;
    if (!respaldo || !RE_RESPALDO_ARCHIVO.test(respaldo.archivoRelativo)) {
      return {
        ok: false,
        versionActiva: this.estado.versionActual,
        codigo: "SIN_RESPALDO",
        error: "no existe una versión anterior respaldada para ejecutar rollback",
      };
    }

    this.operacionEnCurso = true;
    try {
      const rutaRespaldo = path.join(this.dirActualizaciones, respaldo.archivoRelativo);
      const bytesBackup = leerBytesSeguroNoFollow(rutaRespaldo, MAX_BYTES_PAQUETE_RELEASE);
      if (!bytesBackup || !compararHexConstante(sha256BufferHex(bytesBackup), respaldo.sha256Paquete)) {
        return {
          ok: false,
          versionActiva: this.estado.versionActual,
          codigo: "RESPALDO_CORRUPTO",
          error: `el respaldo «${respaldo.respaldoId}» no supera la verificación SHA-256`,
        };
      }

      const restauradaDesde = this.estado.versionActual;
      escribirBytesAtomico0600(this.rutaPaqueteActivo, bytesBackup);
      this.estado.versionActual = respaldo.version;
      this.estado.sha256Activo = respaldo.sha256Paquete;
      this.estado.versionAnterior = undefined;
      this.estado.respaldoActivoRollbackId = undefined;
      this.estado.ultimaComprobacion = this.ahora().toISOString();
      this.persistirEstado();

      void entrada.motivo;
      return {
        ok: true,
        versionActiva: respaldo.version,
        restauradaDesde,
        respaldoId: respaldo.respaldoId,
        sha256: respaldo.sha256Paquete,
      };
    } finally {
      this.operacionEnCurso = false;
    }
  }
}

export function crearGestorCanalActualizaciones(opciones: OpcionesGestorCanalActualizaciones): GestorCanalActualizaciones {
  return new GestorCanalActualizaciones(opciones);
}

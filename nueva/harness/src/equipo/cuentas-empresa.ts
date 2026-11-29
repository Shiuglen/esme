// Multi-Usuario Empresa sin Contraseñas (`GestorCuentasEmpresa`, Ronda 14):
//  - Invitaciones firmadas con Ed25519 de un solo uso (TTL 1..72h, nunca permite escalar a `admin`).
//  - Canje atómico anti-replay que emite token de sesión personal de 256 bits guardado ÚNICAMENTE
//    como hash SHA-256 en disco (`0600` + `O_NOFOLLOW` + escritura atómica con `fsync` + `rename`).
//  - Autenticación en tiempo constante (`timingSafeEqual` sin salida temprana) y revocación inmediata.
//  - Aislamiento estricto Privado vs Empresa (`puedeLeerRecurso`, `puedeEscribirRecurso`):
//    ningún usuario (ni siquiera admin) puede leer recursos `privado` de otro compañero.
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
import { homedir } from "node:os";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";

export const VERSION_CUENTAS_EMPRESA = "1.0.0";
export const TTL_INVITACION_MIN_HORAS = 1;
export const TTL_INVITACION_MAX_HORAS = 72;
export const TTL_INVITACION_DEFECTO_HORAS = 24;
export const MAX_BYTES_ESTADO_CUENTAS = 2 * 1024 * 1024; // 2 MiB
export const MAX_MIEMBROS_EMPRESA = 256;
export const MAX_INVITACIONES_REGISTRO = 512;

export type RolEmpresa = "admin" | "miembro" | "invitado";
export type RolInvitable = "miembro" | "invitado";
export type EstadoMiembroEmpresa = "activo" | "invitado" | "revocado";
export type AmbitoRecursoEmpresa = "privado" | "empresa";

export interface ActorEmpresa {
  readonly id: string;
  readonly nombre: string;
  readonly rol: RolEmpresa;
  readonly estado: EstadoMiembroEmpresa;
}

export interface MiembroEmpresaPublico {
  readonly id: string;
  readonly nombre: string;
  readonly rol: RolEmpresa;
  readonly estado: "activo" | "invitado";
  readonly creadoEn: string;
  readonly ultimoAcceso?: string;
}

export interface InvitacionPendientePublica {
  readonly id: string;
  readonly nombreSugerido: string;
  readonly rol: RolInvitable;
  readonly expiraEn: string;
  readonly usada: boolean;
}

export interface ResultadoCrearInvitacion {
  readonly ok: true;
  readonly invitacionId: string;
  readonly enlaceInvitacion: string;
  readonly firmaEd25519: string;
  readonly rol: RolInvitable;
  readonly nombreSugerido: string;
  readonly expiraEn: string;
}

export interface ResultadoCanjearInvitacion {
  readonly ok: true;
  readonly miembro: MiembroEmpresaPublico;
  readonly tokenSesionUsuario: string;
}

export interface OpcionesGestorCuentasEmpresa {
  readonly dirDatos: string;
  readonly nombreAdminInicial?: string;
  readonly ahora?: () => Date;
}

interface MiembroPersistido {
  readonly id: string;
  nombre: string;
  readonly rol: RolEmpresa;
  estado: EstadoMiembroEmpresa;
  readonly creadoEn: string;
  ultimoAcceso?: string;
  tokenHashSha256: string;
}

interface InvitacionPersistida {
  readonly id: string;
  readonly nombreSugerido: string;
  readonly rol: RolInvitable;
  readonly creadoPor: string;
  readonly creadoEn: string;
  readonly expiraEn: string;
  readonly huellaEquipo: string;
  readonly nonce: string;
  usada: boolean;
  usadaEn?: string;
  canjeadaPor?: string;
}

interface EstadoCuentasPersistido {
  readonly version: 1;
  readonly huellaEquipo: string;
  readonly clavePublicaPem: string;
  readonly miembros: MiembroPersistido[];
  readonly invitaciones: InvitacionPersistida[];
}

const DOMINIO_FIRMA_INVITACION = "esme-equipo-invitacion-ed25519-v1";
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_INVITACION_ID = /^inv-[0-9a-f]{16}$/;
const RE_MIEMBRO_ID = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const RE_SIG_B64URL = /^[A-Za-z0-9_-]{86}$/;
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const PREFIJOS_SISTEMA = ["/etc", "/usr", "/bin", "/sbin", "/lib", "/lib64", "/boot", "/proc", "/sys", "/dev", "/root", "/run"];
const SEGMENTOS_PROHIBIDOS = new Set(["mente_v2", ".ssh", ".gnupg", ".aws", ".git", "rea", "claves.env"]);

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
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

function tienePrototipoProfundo(val: unknown, prof = 0, vistos = new WeakSet<object>()): boolean {
  if (prof > 24 || !val || typeof val !== "object") return false;
  if (vistos.has(val)) return false;
  vistos.add(val);
  try {
    if (Array.isArray(val)) return val.some((x) => tienePrototipoProfundo(x, prof + 1, vistos));
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) return true;
    for (const k of Object.getOwnPropertyNames(val)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
      if (tienePrototipoProfundo((val as Record<string, unknown>)[k], prof + 1, vistos)) return true;
    }
    return false;
  } finally {
    vistos.delete(val);
  }
}

export function validarDirDatosSeguroEquipo(dirDatos: string): string {
  if (typeof dirDatos !== "string" || !dirDatos.trim() || RE_CONTROL.test(dirDatos)) {
    throw new Error("dirDatos vacío o con caracteres de control prohibidos");
  }
  if (dirDatos.includes("..")) {
    throw new Error("dirDatos no puede contener traversal (..)");
  }
  const home = path.resolve(homedir());
  const absoluta = path.resolve(dirDatos.trim());
  if (absoluta === "/" || absoluta === "/tmp" || absoluta === home) {
    throw new Error(`dirDatos prohibido: ${absoluta}`);
  }
  for (const pref of PREFIJOS_SISTEMA) {
    if (absoluta === pref || absoluta.startsWith(`${pref}${path.sep}`)) {
      throw new Error(`dirDatos en directorio de sistema prohibido: ${pref}`);
    }
  }
  for (const seg of absoluta.split(path.sep).filter(Boolean).map((s) => s.toLowerCase())) {
    if (SEGMENTOS_PROHIBIDOS.has(seg)) {
      throw new Error(`dirDatos contiene segmento prohibido: ${seg}`);
    }
  }

  const partes = absoluta.split(path.sep).filter(Boolean);
  let cursor: string = path.sep;
  for (const parte of partes) {
    cursor = path.join(cursor, parte);
    try {
      const st = lstatSync(cursor);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico prohibido en ruta de datos: ${cursor}`);
      }
      if (!st.isDirectory()) {
        throw new Error(`ruta de datos contiene un componente que no es directorio: ${cursor}`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOENT") break;
      throw err;
    }
  }

  mkdirSync(absoluta, { recursive: true, mode: 0o700 });
  const real = realpathSync(absoluta);
  if (real !== absoluta) {
    throw new Error(`dirDatos resolvió a una ruta inesperada (posible symlink): ${absoluta}`);
  }
  return real;
}

function leerArchivoSeguroNoFollow(ruta: string, maxBytes: number): string | null {
  let fd: number;
  try {
    fd = openSync(ruta, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return null;
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`el archivo no es regular: ${ruta}`);
    if (st.size > maxBytes) throw new Error(`el archivo excede ${maxBytes} bytes: ${ruta}`);
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

function escribirAtomico0600NoFollow(rutaFinal: string, contenido: string): void {
  const dir = path.dirname(rutaFinal);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirReal = realpathSync(dir);
  if (dirReal !== path.resolve(dir)) {
    throw new Error(`directorio padre resolvió a ruta inesperada (posible symlink): ${dir}`);
  }
  try {
    const stDest = lstatSync(rutaFinal);
    if (stDest.isSymbolicLink() || !stDest.isFile()) {
      throw new Error(`archivo destino es symlink o no es archivo regular: ${rutaFinal}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw err;
  }
  const tmp = path.join(dirReal, `.esme-eq-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  let fd: number | undefined;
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

function sanearNombreHumano(raw: unknown, etiqueta: string): string {
  if (typeof raw !== "string") {
    throw new Error(`${etiqueta} obligatorio`);
  }
  const limpio = redactarSecretosEcosistema(raw.normalize("NFKC").replace(RE_ZERO_WIDTH, "")).trim();
  if (limpio.length < 2 || limpio.length > 64 || RE_CONTROL.test(limpio)) {
    throw new Error(`${etiqueta} debe tener entre 2 y 64 caracteres sin controles`);
  }
  return limpio;
}

function payloadCanonicoInvitacion(campos: {
  readonly invitacionId: string;
  readonly rol: RolInvitable;
  readonly expiraEn: string;
  readonly huellaEquipo: string;
  readonly nonce: string;
}): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_INVITACION}\0${jsonCanonico(campos)}`, "utf8");
}

function proyectarMiembroPublico(m: MiembroPersistido): MiembroEmpresaPublico {
  return {
    id: m.id,
    nombre: m.nombre,
    rol: m.rol,
    estado: m.estado === "invitado" ? "invitado" : "activo",
    creadoEn: m.creadoEn,
    ...(m.ultimoAcceso ? { ultimoAcceso: m.ultimoAcceso } : {}),
  };
}

/**
 * Regla fail-closed de lectura: los recursos `privado` SOLO son visibles para su propietario exacto
 * (jamás para otro compañero, ni siquiera `admin`). Los recursos `empresa` son compartidos por todo miembro activo.
 */
export function puedeLeerRecursoEmpresa(
  actor: ActorEmpresa,
  recurso: { readonly ambito: AmbitoRecursoEmpresa; readonly propietarioId: string },
): boolean {
  if (!actor || actor.estado === "revocado") return false;
  if (recurso.ambito === "privado") {
    return typeof recurso.propietarioId === "string" && recurso.propietarioId.length > 0 && actor.id === recurso.propietarioId;
  }
  return recurso.ambito === "empresa";
}

/**
 * Regla fail-closed de escritura:
 *  - `privado`: únicamente el propio usuario sobre su espacio.
 *  - `empresa`: `admin` o `miembro` activos (un `invitado` solo lee el espacio compartido).
 */
export function puedeEscribirRecursoEmpresa(
  actor: ActorEmpresa,
  recurso: { readonly ambito: AmbitoRecursoEmpresa; readonly propietarioId?: string },
): boolean {
  if (!actor || actor.estado === "revocado") return false;
  if (recurso.ambito === "privado") {
    return recurso.propietarioId === undefined || actor.id === recurso.propietarioId;
  }
  if (recurso.ambito === "empresa") {
    return actor.rol === "admin" || actor.rol === "miembro";
  }
  return false;
}

export function puedeAdministrarEmpresa(actor: ActorEmpresa): boolean {
  return Boolean(actor && actor.rol === "admin" && actor.estado === "activo");
}

export class GestorCuentasEmpresa {
  readonly dirBase: string;
  private readonly rutaEstado: string;
  private readonly rutaLlavePrivada: string;
  private readonly ahora: () => Date;
  private estado: EstadoCuentasPersistido;
  private clavePrivadaPem: string;

  constructor(opciones: OpcionesGestorCuentasEmpresa) {
    if (!esObjetoPlanoSeguro(opciones)) {
      throw new Error("opciones inválidas para GestorCuentasEmpresa");
    }
    this.dirBase = validarDirDatosSeguroEquipo(opciones.dirDatos);
    this.rutaEstado = path.join(this.dirBase, "cuentas-empresa.json");
    this.rutaLlavePrivada = path.join(this.dirBase, "cuentas-empresa.ed25519.key");
    this.ahora = opciones.ahora ?? (() => new Date());

    const rawEstado = leerArchivoSeguroNoFollow(this.rutaEstado, MAX_BYTES_ESTADO_CUENTAS);
    const rawPriv = leerArchivoSeguroNoFollow(this.rutaLlavePrivada, 16 * 1024);

    if (rawEstado !== null && rawPriv !== null) {
      this.estado = this.parsearYValidarEstado(rawEstado);
      createPrivateKey(rawPriv); // valida PEM real
      createPublicKey(this.estado.clavePublicaPem);
      this.clavePrivadaPem = rawPriv;
    } else if (rawEstado === null && rawPriv === null) {
      const { publicKey, privateKey } = generateKeyPairSync("ed25519");
      const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
      const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
      const huellaEquipo = sha256Hex(`esme-equipo-v1\0${clavePublicaPem}`).slice(0, 24);
      const nombreAdmin = opciones.nombreAdminInicial
        ? sanearNombreHumano(opciones.nombreAdminInicial, "nombreAdminInicial")
        : "Administrador";
      const ahoraIso = this.ahora().toISOString();
      this.clavePrivadaPem = clavePrivadaPem;
      this.estado = {
        version: 1,
        huellaEquipo,
        clavePublicaPem,
        miembros: [
          {
            id: "admin-principal",
            nombre: nombreAdmin,
            rol: "admin",
            estado: "activo",
            creadoEn: ahoraIso,
            ultimoAcceso: ahoraIso,
            tokenHashSha256: "",
          },
        ],
        invitaciones: [],
      };
      escribirAtomico0600NoFollow(this.rutaLlavePrivada, this.clavePrivadaPem);
      this.persistirEstado();
    } else {
      throw new Error("estado inconsistente en GestorCuentasEmpresa (falta archivo de estado o llave Ed25519)");
    }
  }

  private parsearYValidarEstado(raw: string): EstadoCuentasPersistido {
    if (/"(?:__proto__|constructor|prototype)"\s*:/.test(raw)) {
      throw new Error("claves de prototipo prohibidas en cuentas-empresa.json");
    }
    let protoDetectado = false;
    const parsed: unknown = JSON.parse(raw, (k, v) => {
      if (CLAVES_PROTOTIPO.has(k)) protoDetectado = true;
      return v;
    });
    if (protoDetectado || !esObjetoPlanoSeguro(parsed) || tienePrototipoProfundo(parsed)) {
      throw new Error("cuentas-empresa.json corrupto o con claves de prototipo");
    }
    if (
      parsed.version !== 1 ||
      typeof parsed.huellaEquipo !== "string" ||
      typeof parsed.clavePublicaPem !== "string" ||
      !Array.isArray(parsed.miembros) ||
      !Array.isArray(parsed.invitaciones)
    ) {
      throw new Error("esquema inválido en cuentas-empresa.json");
    }
    return parsed as unknown as EstadoCuentasPersistido;
  }

  private persistirEstado(): void {
    escribirAtomico0600NoFollow(this.rutaEstado, `${JSON.stringify(this.estado, null, 2)}\n`);
  }

  obtenerAdminPrincipal(): ActorEmpresa {
    const admin = this.estado.miembros.find((m) => m.id === "admin-principal");
    if (!admin) {
      return { id: "admin-principal", nombre: "Administrador", rol: "admin", estado: "activo" };
    }
    return { id: admin.id, nombre: admin.nombre, rol: admin.rol, estado: admin.estado };
  }

  obtenerHuellaEquipo(): string {
    return this.estado.huellaEquipo;
  }

  obtenerClavePublicaPem(): string {
    return this.estado.clavePublicaPem;
  }

  listarMiembros(): readonly MiembroEmpresaPublico[] {
    return this.estado.miembros.filter((m) => m.estado !== "revocado").map(proyectarMiembroPublico);
  }

  listarInvitacionesPendientes(): readonly InvitacionPendientePublica[] {
    const ahoraMs = this.ahora().getTime();
    return this.estado.invitaciones
      .filter((inv) => !inv.usada && Date.parse(inv.expiraEn) > ahoraMs)
      .map((inv) => ({
        id: inv.id,
        nombreSugerido: inv.nombreSugerido,
        rol: inv.rol,
        expiraEn: inv.expiraEn,
        usada: inv.usada,
      }));
  }

  crearInvitacion(entrada: {
    readonly actor: ActorEmpresa;
    readonly nombreSugerido: string;
    readonly rol: string;
    readonly ttlHoras?: number;
    readonly origenBase?: string;
  }): ResultadoCrearInvitacion {
    if (!esObjetoPlanoSeguro(entrada)) {
      throw new Error("solicitud de invitación inválida");
    }
    if (!puedeAdministrarEmpresa(entrada.actor)) {
      throw new Error("solo un administrador activo puede emitir invitaciones de equipo");
    }
    if (entrada.rol !== "miembro" && entrada.rol !== "invitado") {
      throw new Error(`rol invitable inválido (prohibido invitar admin): ${String(entrada.rol)}`);
    }
    const nombreSugerido = sanearNombreHumano(entrada.nombreSugerido, "nombreSugerido");
    const ttlRaw = entrada.ttlHoras === undefined ? TTL_INVITACION_DEFECTO_HORAS : entrada.ttlHoras;
    if (
      typeof ttlRaw !== "number" ||
      !Number.isFinite(ttlRaw) ||
      ttlRaw < TTL_INVITACION_MIN_HORAS ||
      ttlRaw > TTL_INVITACION_MAX_HORAS
    ) {
      throw new Error(`ttlHoras debe estar entre ${TTL_INVITACION_MIN_HORAS} y ${TTL_INVITACION_MAX_HORAS}`);
    }

    const ahoraMs = this.ahora().getTime();
    const invitacionId = `inv-${randomBytes(8).toString("hex")}`;
    const nonce = randomBytes(16).toString("hex");
    const expiraEn = new Date(ahoraMs + Math.round(ttlRaw * 3_600_000)).toISOString();
    const payload = payloadCanonicoInvitacion({
      invitacionId,
      rol: entrada.rol,
      expiraEn,
      huellaEquipo: this.estado.huellaEquipo,
      nonce,
    });
    const firmaEd25519 = ed25519Sign(null, payload, createPrivateKey(this.clavePrivadaPem)).toString("base64url");

    this.estado.invitaciones.push({
      id: invitacionId,
      nombreSugerido,
      rol: entrada.rol,
      creadoPor: entrada.actor.id,
      creadoEn: new Date(ahoraMs).toISOString(),
      expiraEn,
      huellaEquipo: this.estado.huellaEquipo,
      nonce,
      usada: false,
    });
    while (this.estado.invitaciones.length > MAX_INVITACIONES_REGISTRO) {
      this.estado.invitaciones.shift();
    }
    this.persistirEstado();

    const baseLimpia =
      typeof entrada.origenBase === "string" && /^https?:\/\/[A-Za-z0-9.:\[\]-]+$/.test(entrada.origenBase.trim())
        ? entrada.origenBase.trim().replace(/\/+$/, "")
        : "http://127.0.0.1:3840";

    return {
      ok: true,
      invitacionId,
      enlaceInvitacion: `${baseLimpia}/estudio#unirse=${invitacionId}.${firmaEd25519}`,
      firmaEd25519,
      rol: entrada.rol,
      nombreSugerido,
      expiraEn,
    };
  }

  canjearInvitacion(entrada: {
    readonly invitacionId: string;
    readonly firmaEd25519: string;
    readonly nombre: string;
  }): ResultadoCanjearInvitacion {
    if (!esObjetoPlanoSeguro(entrada)) {
      throw new Error("solicitud de canje inválida");
    }
    const invitacionId = typeof entrada.invitacionId === "string" ? entrada.invitacionId.trim() : "";
    const firmaEd25519 = typeof entrada.firmaEd25519 === "string" ? entrada.firmaEd25519.trim() : "";
    if (!RE_INVITACION_ID.test(invitacionId)) {
      throw new Error("invitacionId inválido");
    }
    if (!RE_SIG_B64URL.test(firmaEd25519)) {
      throw new Error("firmaEd25519 con formato inválido");
    }
    const nombre = sanearNombreHumano(entrada.nombre, "nombre");

    const inv = this.estado.invitaciones.find((i) => i.id === invitacionId);
    if (!inv) {
      throw new Error("invitación inexistente");
    }
    if (inv.usada) {
      throw new Error("invitación ya fue utilizada (bloqueo anti-replay)");
    }
    const ahoraMs = this.ahora().getTime();
    if (ahoraMs > Date.parse(inv.expiraEn)) {
      throw new Error("invitación caducada");
    }

    const payload = payloadCanonicoInvitacion({
      invitacionId: inv.id,
      rol: inv.rol,
      expiraEn: inv.expiraEn,
      huellaEquipo: inv.huellaEquipo,
      nonce: inv.nonce,
    });
    let firmaValida = false;
    try {
      const firmaBuf = Buffer.from(firmaEd25519, "base64url");
      // Verifica codificación base64url canónica de 64 bytes (rechaza maleabilidad de los 4 bits de padding finales)
      if (firmaBuf.byteLength === 64 && firmaBuf.toString("base64url") === firmaEd25519) {
        firmaValida = ed25519Verify(
          null,
          payload,
          createPublicKey(this.estado.clavePublicaPem),
          firmaBuf,
        );
      }
    } catch {
      firmaValida = false;
    }
    if (!firmaValida) {
      throw new Error("firma criptográfica Ed25519 de invitación inválida");
    }

    if (this.estado.miembros.filter((m) => m.estado !== "revocado").length >= MAX_MIEMBROS_EMPRESA) {
      throw new Error(`límite de ${MAX_MIEMBROS_EMPRESA} miembros activos alcanzado`);
    }

    const ahoraIso = new Date(ahoraMs).toISOString();
    const miembroId = `usr-${randomBytes(6).toString("hex")}`;
    const tokenSesionUsuario = `esme_usr_${randomBytes(32).toString("base64url")}`;
    const tokenHashSha256 = sha256Hex(tokenSesionUsuario);

    // Consumo atómico single-use antes de persistir
    inv.usada = true;
    inv.usadaEn = ahoraIso;
    inv.canjeadaPor = miembroId;

    const nuevoMiembro: MiembroPersistido = {
      id: miembroId,
      nombre,
      rol: inv.rol,
      estado: "activo",
      creadoEn: ahoraIso,
      ultimoAcceso: ahoraIso,
      tokenHashSha256,
    };
    this.estado.miembros.push(nuevoMiembro);
    this.persistirEstado();

    return {
      ok: true,
      miembro: proyectarMiembroPublico(nuevoMiembro),
      tokenSesionUsuario,
    };
  }

  autenticarTokenUsuario(token: string | undefined): ActorEmpresa | null {
    if (typeof token !== "string" || token.length < 24 || token.length > 512) {
      return null;
    }
    const hashRecibido = createHash("sha256").update(token, "utf8").digest();
    let encontrado: MiembroPersistido | null = null;
    // Comparación en tiempo constante sobre todos los miembros sin salida temprana
    for (const m of this.estado.miembros) {
      if (m.estado === "revocado" || !RE_SHA256_HEX.test(m.tokenHashSha256)) {
        continue;
      }
      const hashGuardado = Buffer.from(m.tokenHashSha256, "hex");
      if (hashGuardado.length === hashRecibido.length && timingSafeEqual(hashRecibido, hashGuardado)) {
        encontrado = m;
      }
    }
    if (!encontrado) return null;
    encontrado.ultimoAcceso = this.ahora().toISOString();
    return {
      id: encontrado.id,
      nombre: encontrado.nombre,
      rol: encontrado.rol,
      estado: encontrado.estado,
    };
  }

  revocarMiembro(actor: ActorEmpresa, miembroId: string): { readonly ok: true; readonly miembroId: string } {
    if (!puedeAdministrarEmpresa(actor)) {
      throw new Error("solo un administrador activo puede revocar miembros");
    }
    const id = typeof miembroId === "string" ? miembroId.trim() : "";
    if (!RE_MIEMBRO_ID.test(id)) {
      throw new Error("miembroId inválido");
    }
    if (id === "admin-principal") {
      throw new Error("prohibido revocar al administrador principal");
    }
    const miembro = this.estado.miembros.find((m) => m.id === id);
    if (!miembro) {
      throw new Error(`miembro no encontrado: ${id}`);
    }
    miembro.estado = "revocado";
    miembro.tokenHashSha256 = "";
    this.persistirEstado();
    return { ok: true, miembroId: id };
  }

  puedeLeerRecurso(actor: ActorEmpresa, recurso: { readonly ambito: AmbitoRecursoEmpresa; readonly propietarioId: string }): boolean {
    return puedeLeerRecursoEmpresa(actor, recurso);
  }

  puedeEscribirRecurso(actor: ActorEmpresa, recurso: { readonly ambito: AmbitoRecursoEmpresa; readonly propietarioId?: string }): boolean {
    return puedeEscribirRecursoEmpresa(actor, recurso);
  }
}

export function crearGestorCuentasEmpresa(opciones: OpcionesGestorCuentasEmpresa): GestorCuentasEmpresa {
  return new GestorCuentasEmpresa(opciones);
}

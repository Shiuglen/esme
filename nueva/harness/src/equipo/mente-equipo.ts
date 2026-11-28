// Modo Equipo de Empresa (Fase 1 real: 3–5 compañeros) con separación criptográfica y física:
// - Cada persona conserva su **Mente Privada + sus propias claves/suscripciones de IA** (JAMÁS se comparten).
// - El equipo comparte una **Mente de Equipo + Tablero de Encargos + Procedimientos Verificados**.
// - **Techo estricto del 35 %** para recuerdos del equipo en el presupuesto de recuperación
//   (la mente privada conserva siempre >= 65 % del presupuesto total).
// - Promoción explícita `promoverAMenteEquipo` (JAMÁS subida silenciosa): exige confirmación explícita
//   y aplica **depuración/bloqueo obligatorio de secretos, claves privadas, tokens y PII** antes de publicar.
// - Invitaciones firmadas con **Ed25519** (`ESME-...`, un solo uso, roles `admin` | `colaborador` | `lector`,
//   TTL estricto y revocación instantánea que invalida en el acto todas las sesiones del miembro expulsado).
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from "node:crypto";
import {
  contieneSecretoTexto,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";

export const MAX_PROPORCION_MEMORIA_EQUIPO = 0.35;
export const MIN_PROPORCION_MEMORIA_PRIVADA = 0.65;
export const MAX_ETIQUETAS_RECUERDO_EQUIPO = 16;
export const PREFIJO_INVITACION_ESME = "ESME-";
export const TTL_INVITACION_DEFECTO_MS = 24 * 60 * 60 * 1000; // 24 h
export const MAX_TTL_INVITACION_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

export const ROLES_EQUIPO = ["admin", "colaborador", "lector"] as const;
export type RolEquipo = (typeof ROLES_EQUIPO)[number];

export const ESTADOS_ENCARGO_EQUIPO = ["pendiente", "en-curso", "en-revision", "hecho", "bloqueado"] as const;
export type EstadoEncargoEquipo = (typeof ESTADOS_ENCARGO_EQUIPO)[number];

const DOMINIO_FIRMA_INVITACION = "esme-equipo-invitacion-v1";
const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_BASE64URL = /^[A-Za-z0-9_-]+$/;

// Patrones adicionales de claves/secretos (además de `contieneSecretoTexto` de ecosistema)
const RE_CLAVES_PRIVADAS_O_SSH: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/i,
  /\bssh-(?:rsa|ed25519|ecdsa)\s+[A-Za-z0-9+/=]{20,}/,
  /(["']?)\b(?:ANTHROPIC|OPENAI|GEMINI|OPENROUTER|GITHUB|STRIPE|AWS|SUPABASE|DATABASE)_[A-Z0-9_]*\b\1\s*[:=]/i,
  /sk-(?:proj-|ant-|live-|test-)[A-Za-z0-9_-]{12,}/,
  /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{12,}\b/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /AIza[0-9A-Za-z_-]{35}/,
  /(["']?)\b(?:authorization|cookie|set-cookie|bearer)\b\1\s*[:=]\s*["']?\S{4,}/i,
];

// Patrones de PII (correo, teléfono internacional/local, tarjeta bancaria, DNI/NIE/SSN, rutas de usuario local)
const RE_PII: readonly { readonly tipo: string; readonly re: RegExp }[] = [
  { tipo: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { tipo: "telefono", re: /(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)/g },
  { tipo: "tarjeta", re: /\b(?:\d[ -]?){13,19}\b/g },
  { tipo: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { tipo: "dni-nie", re: /\b(?:[XYZ]\d{7}|\d{8})[-\s]?[A-HJ-NP-TV-Z]\b/g },
  { tipo: "ruta-personal", re: /(?:\/(?:home|Users)\/[^/\s"'`]+|[A-Za-z]:\\Users\\[^\\\s"'`]+)/g },
];

export interface ParLlavesEquipoEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface MiembroEquipo {
  readonly miembroId: string;
  readonly nombre: string;
  readonly rol: RolEquipo;
  readonly estado: "activo" | "revocado";
  readonly unidoEn: string;
  readonly revocadoEn?: string;
  readonly motivoRevocacion?: string;
}

export interface RecuerdoPrivadoLocal {
  readonly id: string;
  readonly texto: string;
  readonly fecha: string;
  readonly etiquetas?: readonly string[];
}

export interface RecuerdoCompartidoEquipo {
  readonly id: string;
  readonly titulo: string;
  readonly texto: string;
  readonly promovidoPor: string;
  readonly promovidoEn: string;
  readonly etiquetas: readonly string[];
  readonly piiDepurada: boolean;
  readonly huellaSha256: string;
}

export interface EncargoEquipo {
  readonly id: string;
  readonly titulo: string;
  readonly descripcion: string;
  readonly estado: EstadoEncargoEquipo;
  readonly creadoPor: string;
  readonly asignadoA?: string;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
}

export interface ProcedimientoVerificadoEquipo {
  readonly id: string;
  readonly nombre: string;
  readonly pasos: readonly string[];
  readonly huellaVerificacion: string;
  readonly publicadoPor: string;
  readonly publicadoEn: string;
}

export interface PayloadInvitacionEquipo {
  readonly version: 1;
  readonly equipoId: string;
  readonly nonce: string;
  readonly rol: RolEquipo;
  readonly emitidoPor: string;
  readonly emitidoEn: string;
  readonly expiraEn: string;
}

export interface InvitacionEquipoEmitida {
  readonly codigo: string;
  readonly payload: PayloadInvitacionEquipo;
  readonly keyId: string;
}

export interface ResultadoInspeccionPromocion {
  readonly contieneSecretos: boolean;
  readonly contienePii: boolean;
  readonly tiposPii: readonly string[];
  readonly textoSinPii: string;
}

export interface ResultadoPresupuestoRecuperacion {
  readonly presupuestoTotalFichas: number;
  readonly maxFichasEquipo: number;
  readonly maxFichasPrivada: number;
  readonly fichasPrivadasUsadas: number;
  readonly fichasEquipoUsadas: number;
  readonly proporcionEquipoReal: number;
  readonly recuerdosPrivados: readonly RecuerdoPrivadoLocal[];
  readonly recuerdosEquipo: readonly RecuerdoCompartidoEquipo[];
}

function sha256Hex(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function estimarFichas(texto: string): number {
  return texto ? Math.ceil(texto.length / 4) : 0;
}

function limpiarTextoBase(texto: string, maxLen: number): string {
  return String(texto ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function compararSha256Seguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function jsonCanonicoEquipo(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(jsonCanonicoEquipo).join(",")}]`;
  const o = x as Record<string, unknown>;
  const ks = Object.keys(o)
    .filter((k) => k !== "__proto__" && k !== "constructor" && k !== "prototype" && o[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoEquipo(o[k])}`).join(",")}}`;
}

/** Genera un par de llaves Ed25519 nativo (`node:crypto`) para firmar invitaciones del equipo. */
export function generarLlavesEquipo(): ParLlavesEquipoEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const spki = publicKey.export({ type: "spki", format: "der" });
  const keyId = createHash("sha256").update(spki).digest("hex").slice(0, 32);
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

/** Detecta secretos/claves privadas/tokens y PII antes de permitir cualquier promoción a Mente de Equipo. */
export function inspeccionarSecretosYPii(texto: string): ResultadoInspeccionPromocion {
  const s = String(texto ?? "");
  const contieneSecretos =
    contieneSecretoTexto(s) || RE_CLAVES_PRIVADAS_O_SSH.some((re) => re.test(s));

  const tiposPii: string[] = [];
  let depurado = redactarSecretosEcosistema(s);
  for (const regla of RE_PII) {
    regla.re.lastIndex = 0;
    if (regla.re.test(depurado)) {
      tiposPii.push(regla.tipo);
      regla.re.lastIndex = 0;
      depurado = depurado.replace(regla.re, `[PII_${regla.tipo.toUpperCase()}_DEPURADO]`);
    }
  }
  return {
    contieneSecretos,
    contienePii: tiposPii.length > 0,
    tiposPii,
    textoSinPii: depurado,
  };
}

/**
 * Compone el presupuesto de recuperación respetando el **techo inviolable del 35 % para la Mente de Equipo**
 * (la Mente Privada conserva siempre >= 65 % del presupuesto total, incluso si el llamador intenta subir el tope).
 */
export function componerPresupuestoRecuperacion(entrada: {
  readonly presupuestoTotalFichas: number;
  readonly recuerdosPrivados: readonly RecuerdoPrivadoLocal[];
  readonly recuerdosEquipo: readonly RecuerdoCompartidoEquipo[];
  readonly proporcionMaxEquipo?: number;
}): ResultadoPresupuestoRecuperacion {
  if (!Number.isFinite(entrada.presupuestoTotalFichas) || entrada.presupuestoTotalFichas < 100) {
    throw new Error("presupuestoTotalFichas debe ser un número finito >= 100");
  }
  const total = Math.floor(entrada.presupuestoTotalFichas);
  const propSolicitada =
    typeof entrada.proporcionMaxEquipo === "number" && Number.isFinite(entrada.proporcionMaxEquipo)
      ? entrada.proporcionMaxEquipo
      : MAX_PROPORCION_MEMORIA_EQUIPO;
  // Techo duro inviolable: JAMÁS > 0.35
  const propEfectiva = Math.max(0, Math.min(MAX_PROPORCION_MEMORIA_EQUIPO, propSolicitada));
  const maxFichasEquipo = Math.floor(total * propEfectiva);
  const maxFichasPrivada = total - maxFichasEquipo;

  const privIncluidos: RecuerdoPrivadoLocal[] = [];
  let fichasPriv = 0;
  for (const r of entrada.recuerdosPrivados) {
    const f = estimarFichas(`${r.texto} ${(r.etiquetas ?? []).join(" ")}`);
    if (fichasPriv + f <= maxFichasPrivada) {
      privIncluidos.push(r);
      fichasPriv += f;
    }
  }

  const eqIncluidos: RecuerdoCompartidoEquipo[] = [];
  let fichasEq = 0;
  for (const r of entrada.recuerdosEquipo) {
    const f = estimarFichas(`${r.titulo}: ${r.texto} ${(r.etiquetas ?? []).join(" ")}`);
    if (fichasEq + f <= maxFichasEquipo) {
      eqIncluidos.push(r);
      fichasEq += f;
    }
  }

  return {
    presupuestoTotalFichas: total,
    maxFichasEquipo,
    maxFichasPrivada,
    fichasPrivadasUsadas: fichasPriv,
    fichasEquipoUsadas: fichasEq,
    proporcionEquipoReal: total > 0 ? fichasEq / total : 0,
    recuerdosPrivados: privIncluidos,
    recuerdosEquipo: eqIncluidos,
  };
}

/**
 * Almacén privado por persona: guarda sus recuerdos locales y sus propias referencias de claves/suscripciones
 * físicamente aislado de `MenteEquipo` (jamás expone secretos al equipo).
 */
export class MentePrivadaMiembro {
  readonly miembroId: string;
  private readonly recuerdos: RecuerdoPrivadoLocal[] = [];
  private readonly proveedoresPersonales = new Map<string, string>(); // proveedor -> referencia local (jamás compartida)

  constructor(miembroId: string) {
    if (!RE_ID_SEGURO.test(miembroId)) throw new Error(`miembroId inválido: ${miembroId}`);
    this.miembroId = miembroId;
  }

  registrarProveedorPersonal(proveedor: string, referenciaSecretaLocal: string): void {
    this.proveedoresPersonales.set(proveedor, referenciaSecretaLocal);
  }

  tieneProveedorPersonal(proveedor: string): boolean {
    return this.proveedoresPersonales.has(proveedor);
  }

  guardarRecuerdoPrivado(texto: string, etiquetas: readonly string[] = []): RecuerdoPrivadoLocal {
    const limpio = limpiarTextoBase(texto, 2000);
    if (!limpio) throw new Error("recuerdo privado vacío");
    const rec: RecuerdoPrivadoLocal = {
      id: `priv-${randomBytes(6).toString("hex")}`,
      texto: limpio,
      fecha: new Date().toISOString(),
      etiquetas: [...etiquetas],
    };
    this.recuerdos.push(rec);
    return structuredClone(rec);
  }

  listarRecuerdosPrivados(): readonly RecuerdoPrivadoLocal[] {
    return this.recuerdos.map((r) => structuredClone(r));
  }
}

export interface OpcionesMenteEquipo {
  readonly equipoId: string;
  readonly nombreEquipo: string;
  readonly adminInicial: { readonly miembroId: string; readonly nombre: string };
  readonly llaves?: ParLlavesEquipoEd25519;
  readonly ahora?: () => Date;
}

interface SesionActivaMiembro {
  readonly miembroId: string;
  readonly hashToken: string;
  readonly creadaEn: string;
}

export class MenteEquipo {
  readonly equipoId: string;
  readonly nombreEquipo: string;
  readonly keyId: string;
  readonly clavePublicaPem: string;
  private readonly clavePrivadaPem: string;
  private readonly ahora: () => Date;

  private readonly miembros = new Map<string, MiembroEquipo>();
  private readonly sesiones = new Map<string, SesionActivaMiembro>(); // hashToken -> sesion
  private readonly noncesConsumidos = new Set<string>();
  private readonly recuerdosEquipo: RecuerdoCompartidoEquipo[] = [];
  private readonly encargos = new Map<string, EncargoEquipo>();
  private readonly procedimientos = new Map<string, ProcedimientoVerificadoEquipo>();

  /** Token de sesión del administrador inicial creado al inicializar el equipo. */
  readonly sesionAdminInicial: string;

  constructor(opciones: OpcionesMenteEquipo) {
    if (!RE_ID_SEGURO.test(opciones.equipoId)) {
      throw new Error(`equipoId inválido: ${opciones.equipoId}`);
    }
    if (!RE_ID_SEGURO.test(opciones.adminInicial.miembroId)) {
      throw new Error(`adminInicial.miembroId inválido: ${opciones.adminInicial.miembroId}`);
    }
    this.equipoId = opciones.equipoId;
    this.nombreEquipo = limpiarTextoBase(opciones.nombreEquipo, 120);
    const par = opciones.llaves ?? generarLlavesEquipo();
    this.keyId = par.keyId;
    this.clavePublicaPem = par.clavePublicaPem;
    this.clavePrivadaPem = par.clavePrivadaPem;
    this.ahora = opciones.ahora ?? (() => new Date());

    const ahoraIso = this.ahora().toISOString();
    this.miembros.set(opciones.adminInicial.miembroId, {
      miembroId: opciones.adminInicial.miembroId,
      nombre: limpiarTextoBase(opciones.adminInicial.nombre, 80),
      rol: "admin",
      estado: "activo",
      unidoEn: ahoraIso,
    });
    this.sesionAdminInicial = this.emitirTokenSesion(opciones.adminInicial.miembroId);
  }

  private emitirTokenSesion(miembroId: string): string {
    const token = `esme-ses-${randomBytes(24).toString("hex")}`;
    const hashToken = sha256Hex(token);
    this.sesiones.set(hashToken, {
      miembroId,
      hashToken,
      creadaEn: this.ahora().toISOString(),
    });
    return token;
  }

  /** Autentica un token de sesión con `timingSafeEqual` y verifica que el miembro siga activo (no revocado). */
  autenticarSesion(sesionToken: string): { readonly ok: true; readonly miembro: MiembroEquipo } | { readonly ok: false; readonly motivo: string } {
    if (typeof sesionToken !== "string" || !sesionToken.startsWith("esme-ses-")) {
      return { ok: false, motivo: "token de sesión ausente o malformado" };
    }
    const hashDado = sha256Hex(sesionToken);
    let encontrada: SesionActivaMiembro | undefined;
    for (const [hashGuardado, ses] of this.sesiones.entries()) {
      if (compararSha256Seguro(hashDado, hashGuardado)) {
        encontrada = ses;
        break;
      }
    }
    if (!encontrada) {
      return { ok: false, motivo: "sesión inválida o revocada" };
    }
    const miembro = this.miembros.get(encontrada.miembroId);
    if (!miembro || miembro.estado !== "activo") {
      return { ok: false, motivo: "miembro revocado o inactivo" };
    }
    return { ok: true, miembro: { ...miembro } };
  }

  /** Emite una invitación firmada Ed25519 (`ESME-...`, un solo uso, con rol y TTL). Solo `admin`. */
  emitirInvitacion(entrada: {
    readonly adminSesionToken: string;
    readonly rol: RolEquipo;
    readonly ttlMs?: number;
  }): InvitacionEquipoEmitida {
    const auth = this.autenticarSesion(entrada.adminSesionToken);
    if (!auth.ok || auth.miembro.rol !== "admin") {
      throw new Error("solo un administrador activo puede emitir invitaciones de equipo");
    }
    if (!ROLES_EQUIPO.includes(entrada.rol)) {
      throw new Error(`rol inválido: ${String(entrada.rol)}`);
    }
    const ttl = entrada.ttlMs ?? TTL_INVITACION_DEFECTO_MS;
    if (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl <= 0 || ttl > MAX_TTL_INVITACION_MS) {
      throw new Error(`ttlMs debe estar entre 1 ms y ${MAX_TTL_INVITACION_MS} ms`);
    }

    const ahoraMs = this.ahora().getTime();
    const payload: PayloadInvitacionEquipo = {
      version: 1,
      equipoId: this.equipoId,
      nonce: randomBytes(16).toString("hex"),
      rol: entrada.rol,
      emitidoPor: auth.miembro.miembroId,
      emitidoEn: new Date(ahoraMs).toISOString(),
      expiraEn: new Date(ahoraMs + ttl).toISOString(),
    };
    const canonico = jsonCanonicoEquipo(payload);
    const msg = Buffer.from(`${DOMINIO_FIRMA_INVITACION}\0${canonico}`, "utf-8");
    const sig = cryptoSign(null, msg, createPrivateKey(this.clavePrivadaPem));
    const codigo = `${PREFIJO_INVITACION_ESME}${Buffer.from(canonico, "utf-8").toString("base64url")}.${sig.toString("base64url")}`;
    return { codigo, payload, keyId: this.keyId };
  }

  /**
   * Verifica firma Ed25519, TTL y nonce de un solo uso de una invitación `ESME-...` y da de alta al miembro
   * devolviendo su token de sesión personal (cada miembro mantiene aparte su Mente Privada y sus claves IA).
   */
  aceptarInvitacion(entrada: {
    readonly codigoInvitacion: string;
    readonly miembroId: string;
    readonly nombre: string;
  }):
    | { readonly ok: true; readonly miembro: MiembroEquipo; readonly sesionToken: string }
    | { readonly ok: false; readonly motivo: string } {
    if (!RE_ID_SEGURO.test(entrada.miembroId)) {
      return { ok: false, motivo: "miembroId inválido" };
    }
    const nombreLimpio = limpiarTextoBase(entrada.nombre, 80);
    if (!nombreLimpio) return { ok: false, motivo: "nombre de miembro vacío" };

    const raw = String(entrada.codigoInvitacion ?? "").trim();
    if (!raw.startsWith(PREFIJO_INVITACION_ESME)) {
      return { ok: false, motivo: "código de invitación debe comenzar por ESME-" };
    }
    const partes = raw.slice(PREFIJO_INVITACION_ESME.length).split(".");
    if (partes.length !== 2 || !RE_BASE64URL.test(partes[0]!) || !RE_BASE64URL.test(partes[1]!)) {
      return { ok: false, motivo: "formato de invitación Ed25519 inválido" };
    }

    let canonico: string;
    let payload: PayloadInvitacionEquipo;
    let sigBuf: Buffer;
    try {
      canonico = Buffer.from(partes[0]!, "base64url").toString("utf-8");
      sigBuf = Buffer.from(partes[1]!, "base64url");
      if (sigBuf.length !== 64) {
        return { ok: false, motivo: "firma Ed25519 con longitud inválida" };
      }
      const msg = Buffer.from(`${DOMINIO_FIRMA_INVITACION}\0${canonico}`, "utf-8");
      const firmaOk = cryptoVerify(null, msg, createPublicKey(this.clavePublicaPem), sigBuf);
      if (!firmaOk) {
        return { ok: false, motivo: "firma Ed25519 de invitación inválida o alterada" };
      }
      payload = JSON.parse(canonico) as PayloadInvitacionEquipo;
    } catch {
      return { ok: false, motivo: "error al decodificar o verificar invitación Ed25519" };
    }

    if (
      payload.version !== 1 ||
      payload.equipoId !== this.equipoId ||
      !ROLES_EQUIPO.includes(payload.rol) ||
      typeof payload.nonce !== "string" ||
      payload.nonce.length < 16
    ) {
      return { ok: false, motivo: "payload de invitación incompatible o de otro equipo" };
    }

    // 1. Verificar que el administrador emisor siga activo y que el TTL no haya caducado
    const emisor = this.miembros.get(payload.emitidoPor);
    if (!emisor || emisor.estado !== "activo" || emisor.rol !== "admin") {
      return { ok: false, motivo: "el administrador que emitió la invitación ya no está activo" };
    }
    const expiraMs = Date.parse(payload.expiraEn);
    if (!Number.isFinite(expiraMs) || this.ahora().getTime() >= expiraMs) {
      return { ok: false, motivo: "invitación caducada (TTL expirado)" };
    }

    // 2. Validar estado previo del miembro ANTES de consumir el nonce (sin quemar invitaciones ni resucitar revocados)
    if (this.noncesConsumidos.has(payload.nonce)) {
      return { ok: false, motivo: "invitación ya utilizada (nonce de un solo uso agotado)" };
    }
    const existente = this.miembros.get(entrada.miembroId);
    if (existente && existente.estado === "activo") {
      return { ok: false, motivo: `el miembro «${entrada.miembroId}» ya está activo en el equipo` };
    }
    if (existente && existente.estado === "revocado" && existente.revocadoEn) {
      const emitidoMs = Date.parse(payload.emitidoEn);
      const revocadoMs = Date.parse(existente.revocadoEn);
      if (!Number.isFinite(emitidoMs) || !Number.isFinite(revocadoMs) || emitidoMs <= revocadoMs) {
        return {
          ok: false,
          motivo: "invitación emitida antes o en el momento de la revocación del miembro (bloqueada)",
        };
      }
    }

    // 3. Consumir nonce de un solo uso atómicamente solo tras pasar todas las validaciones
    this.noncesConsumidos.add(payload.nonce);

    const miembro: MiembroEquipo = {
      miembroId: entrada.miembroId,
      nombre: nombreLimpio,
      rol: payload.rol,
      estado: "activo",
      unidoEn: this.ahora().toISOString(),
    };
    this.miembros.set(entrada.miembroId, miembro);
    const sesionToken = this.emitirTokenSesion(entrada.miembroId);
    return { ok: true, miembro: { ...miembro }, sesionToken };
  }

  /** Revoca a un miembro en el acto e invalida inmediatamente TODAS sus sesiones activas. Solo `admin`. */
  revocarMiembro(entrada: {
    readonly adminSesionToken: string;
    readonly miembroIdObjetivo: string;
    readonly motivo?: string;
  }): { readonly ok: boolean; readonly sesionesInvalidadas: number; readonly motivo?: string } {
    const auth = this.autenticarSesion(entrada.adminSesionToken);
    if (!auth.ok || auth.miembro.rol !== "admin") {
      return { ok: false, sesionesInvalidadas: 0, motivo: "solo un administrador activo puede revocar miembros" };
    }
    const objetivo = this.miembros.get(entrada.miembroIdObjetivo);
    if (!objetivo) {
      return { ok: false, sesionesInvalidadas: 0, motivo: `miembro no encontrado: ${entrada.miembroIdObjetivo}` };
    }
    if (objetivo.rol === "admin") {
      const adminsActivos = [...this.miembros.values()].filter((m) => m.estado === "activo" && m.rol === "admin");
      if (adminsActivos.length <= 1) {
        return { ok: false, sesionesInvalidadas: 0, motivo: "no se puede revocar al último administrador activo" };
      }
    }

    // 1. Marcar como revocado
    this.miembros.set(objetivo.miembroId, {
      ...objetivo,
      estado: "revocado",
      revocadoEn: this.ahora().toISOString(),
      motivoRevocacion: limpiarTextoBase(entrada.motivo ?? "revocado por administración", 200),
    });

    // 2. Invalidación instantánea de TODAS sus sesiones activas
    let invalidadas = 0;
    for (const [hash, ses] of [...this.sesiones.entries()]) {
      if (ses.miembroId === objetivo.miembroId) {
        this.sesiones.delete(hash);
        invalidadas += 1;
      }
    }
    return { ok: true, sesionesInvalidadas: invalidadas };
  }

  /**
   * Promoción explícita de un aprendizaje desde la Mente Privada a la Mente de Equipo:
   * - JAMÁS silenciosa (`confirmacionExplicita: true` obligatoria).
   * - Bloquea en seco cualquier secreto, clave privada, API key, token o credencial.
   * - Bloquea o depura PII (correos, teléfonos, tarjetas, DNI/SSN, rutas personales).
   * - Solo `admin` y `colaborador` (jamás `lector` ni miembros revocados).
   */
  promoverAMenteEquipo(entrada: {
    readonly sesionToken: string;
    readonly titulo: string;
    readonly texto: string;
    readonly confirmacionExplicita: boolean;
    readonly etiquetas?: readonly string[];
    /** `"bloquear"` (por defecto, fail-closed ante PII) o `"depurar"` (reemplaza PII pero sigue bloqueando secretos). */
    readonly politicaPii?: "bloquear" | "depurar";
  }):
    | { readonly promovido: true; readonly recuerdo: RecuerdoCompartidoEquipo }
    | { readonly promovido: false; readonly bloqueadoPor: string; readonly motivo: string } {
    const auth = this.autenticarSesion(entrada.sesionToken);
    if (!auth.ok) {
      return { promovido: false, bloqueadoPor: "sesion-invalida", motivo: auth.motivo };
    }
    if (auth.miembro.rol === "lector") {
      return { promovido: false, bloqueadoPor: "rol-insuficiente", motivo: "el rol lector es de solo lectura" };
    }
    if (entrada.confirmacionExplicita !== true) {
      return {
        promovido: false,
        bloqueadoPor: "sin-confirmacion-explicita",
        motivo: "promoción silenciosa prohibida: se exige confirmacionExplicita === true",
      };
    }

    const politicaPii = entrada.politicaPii ?? "bloquear";
    if (politicaPii !== "bloquear" && politicaPii !== "depurar") {
      return {
        promovido: false,
        bloqueadoPor: "politica-pii-invalida",
        motivo: `politicaPii inválida (solo se permite "bloquear" o "depurar"): ${String(politicaPii)}`,
      };
    }

    const rawTitulo = String(entrada.titulo ?? "");
    const rawTexto = String(entrada.texto ?? "");
    const rawEtiquetas = (entrada.etiquetas ?? []).map((e) => String(e ?? ""));
    if (rawEtiquetas.length > MAX_ETIQUETAS_RECUERDO_EQUIPO) {
      return {
        promovido: false,
        bloqueadoPor: "demasiadas-etiquetas",
        motivo: `el máximo permitido es ${MAX_ETIQUETAS_RECUERDO_EQUIPO} etiquetas por recuerdo`,
      };
    }

    // Inspeccionar SIEMPRE el texto completo ANTES de truncar (impide partir secretos en el borde de longitud)
    const inspTitulo = inspeccionarSecretosYPii(rawTitulo);
    const inspTexto = inspeccionarSecretosYPii(rawTexto);
    const inspEtiquetas = rawEtiquetas.map((e) => inspeccionarSecretosYPii(e));

    if (
      inspTitulo.contieneSecretos ||
      inspTexto.contieneSecretos ||
      inspEtiquetas.some((ie) => ie.contieneSecretos)
    ) {
      return {
        promovido: false,
        bloqueadoPor: "secreto-o-clave-detectada",
        motivo: "promoción bloqueada: contiene secretos, tokens, API keys o claves privadas (jamás salen de tu equipo)",
      };
    }

    const piiDetectada =
      inspTitulo.contienePii || inspTexto.contienePii || inspEtiquetas.some((ie) => ie.contienePii);
    if (piiDetectada && politicaPii === "bloquear") {
      const tipos = [
        ...new Set([
          ...inspTitulo.tiposPii,
          ...inspTexto.tiposPii,
          ...inspEtiquetas.flatMap((ie) => ie.tiposPii),
        ]),
      ];
      return {
        promovido: false,
        bloqueadoPor: "pii-detectada",
        motivo: `promoción bloqueada por PII detectada (${tipos.join(", ")}); depúrala o usa politicaPii: "depurar"`,
      };
    }

    const tituloFinal = limpiarTextoBase(piiDetectada ? inspTitulo.textoSinPii : rawTitulo, 160);
    const textoFinal = limpiarTextoBase(piiDetectada ? inspTexto.textoSinPii : rawTexto, 2000);
    const etiquetasFinales = inspEtiquetas
      .map((ie, idx) => limpiarTextoBase(piiDetectada ? ie.textoSinPii : rawEtiquetas[idx]!, 64))
      .filter(Boolean);
    if (!tituloFinal || !textoFinal) {
      return { promovido: false, bloqueadoPor: "contenido-vacio", motivo: "título y texto son obligatorios" };
    }

    const ahoraIso = this.ahora().toISOString();
    const id = `eq-${randomBytes(6).toString("hex")}`;
    const sinHuella = {
      id,
      titulo: tituloFinal,
      texto: textoFinal,
      promovidoPor: auth.miembro.miembroId,
      promovidoEn: ahoraIso,
      etiquetas: etiquetasFinales,
      piiDepurada: piiDetectada,
    };
    const recuerdo: RecuerdoCompartidoEquipo = {
      ...sinHuella,
      huellaSha256: sha256Hex(jsonCanonicoEquipo(sinHuella)),
    };
    this.recuerdosEquipo.push(recuerdo);
    return { promovido: true, recuerdo: structuredClone(recuerdo) };
  }

  /** Recupera contexto combinado (Mente Privada >= 65 %, Mente de Equipo <= 35 %) solo para miembros activos. */
  recuperarContextoConTecho35(entrada: {
    readonly sesionToken: string;
    readonly mentePrivada: MentePrivadaMiembro;
    readonly presupuestoTotalFichas: number;
    readonly proporcionMaxEquipo?: number;
  }):
    | { readonly ok: true; readonly resultado: ResultadoPresupuestoRecuperacion }
    | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(entrada.sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    if (entrada.mentePrivada.miembroId !== auth.miembro.miembroId) {
      return { ok: false, motivo: "la mente privada no corresponde al miembro autenticado" };
    }
    const resultado = componerPresupuestoRecuperacion({
      presupuestoTotalFichas: entrada.presupuestoTotalFichas,
      recuerdosPrivados: entrada.mentePrivada.listarRecuerdosPrivados(),
      recuerdosEquipo: this.recuerdosEquipo,
      proporcionMaxEquipo: entrada.proporcionMaxEquipo,
    });
    return { ok: true, resultado };
  }

  /** Crea un encargo en el Tablero Compartido de Encargos (sin secretos; solo `admin`/`colaborador`). */
  crearEncargo(entrada: {
    readonly sesionToken: string;
    readonly titulo: string;
    readonly descripcion: string;
    readonly asignadoA?: string;
  }): { readonly ok: true; readonly encargo: EncargoEquipo } | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(entrada.sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    if (auth.miembro.rol === "lector") return { ok: false, motivo: "el rol lector no puede crear encargos" };

    const rawTitulo = String(entrada.titulo ?? "");
    const rawDesc = String(entrada.descripcion ?? "");
    const rawAsig = entrada.asignadoA !== undefined ? String(entrada.asignadoA) : "";
    if (
      inspeccionarSecretosYPii(rawTitulo).contieneSecretos ||
      inspeccionarSecretosYPii(rawDesc).contieneSecretos ||
      inspeccionarSecretosYPii(rawAsig).contieneSecretos
    ) {
      return { ok: false, motivo: "encargo rechazado: contiene secretos o credenciales" };
    }

    const tituloLimpio = limpiarTextoBase(rawTitulo, 160);
    const descLimpia = limpiarTextoBase(rawDesc, 1000);
    if (!tituloLimpio || !descLimpia) {
      return { ok: false, motivo: "encargo rechazado: título y descripción no pueden estar vacíos" };
    }

    let asignadoValidado: string | undefined;
    if (entrada.asignadoA !== undefined) {
      const asig = limpiarTextoBase(rawAsig, 80);
      if (!RE_ID_SEGURO.test(asig)) {
        return { ok: false, motivo: "asignadoA no es un identificador válido de miembro" };
      }
      const mAsig = this.miembros.get(asig);
      if (!mAsig || mAsig.estado !== "activo") {
        return { ok: false, motivo: `asignadoA «${asig}» no corresponde a un miembro activo del equipo` };
      }
      asignadoValidado = asig;
    }

    const ahoraIso = this.ahora().toISOString();
    const encargo: EncargoEquipo = {
      id: `enc-${randomBytes(6).toString("hex")}`,
      titulo: tituloLimpio,
      descripcion: descLimpia,
      estado: "pendiente",
      creadoPor: auth.miembro.miembroId,
      ...(asignadoValidado ? { asignadoA: asignadoValidado } : {}),
      creadoEn: ahoraIso,
      actualizadoEn: ahoraIso,
    };
    this.encargos.set(encargo.id, encargo);
    return { ok: true, encargo: structuredClone(encargo) };
  }

  /** Publica un procedimiento verificado del equipo (sin secretos; solo `admin`/`colaborador`). */
  registrarProcedimientoVerificado(entrada: {
    readonly sesionToken: string;
    readonly nombre: string;
    readonly pasos: readonly string[];
    readonly huellaVerificacion: string;
  }): { readonly ok: true; readonly procedimiento: ProcedimientoVerificadoEquipo } | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(entrada.sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    if (auth.miembro.rol === "lector") return { ok: false, motivo: "el rol lector no puede publicar procedimientos" };
    if (!/^[0-9a-f]{64}$/i.test(entrada.huellaVerificacion)) {
      return { ok: false, motivo: "huellaVerificacion debe ser un SHA-256 hex de 64 caracteres" };
    }
    const textoTodo = `${entrada.nombre} ${entrada.pasos.join(" ")}`;
    if (inspeccionarSecretosYPii(textoTodo).contieneSecretos) {
      return { ok: false, motivo: "procedimiento rechazado: contiene secretos o credenciales" };
    }
    const proc: ProcedimientoVerificadoEquipo = {
      id: `proc-${randomBytes(6).toString("hex")}`,
      nombre: limpiarTextoBase(entrada.nombre, 140),
      pasos: entrada.pasos.map((p) => limpiarTextoBase(p, 300)).filter(Boolean).slice(0, 32),
      huellaVerificacion: entrada.huellaVerificacion.toLowerCase(),
      publicadoPor: auth.miembro.miembroId,
      publicadoEn: this.ahora().toISOString(),
    };
    if (proc.pasos.length === 0) return { ok: false, motivo: "el procedimiento requiere al menos un paso" };
    this.procedimientos.set(proc.id, proc);
    return { ok: true, procedimiento: structuredClone(proc) };
  }

  listarMiembros(sesionToken: string): { readonly ok: true; readonly miembros: readonly MiembroEquipo[] } | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    return { ok: true, miembros: [...this.miembros.values()].map((m) => ({ ...m })) };
  }

  listarEncargos(sesionToken: string): { readonly ok: true; readonly encargos: readonly EncargoEquipo[] } | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    return { ok: true, encargos: [...this.encargos.values()].map((e) => structuredClone(e)) };
  }

  listarProcedimientos(sesionToken: string): { readonly ok: true; readonly procedimientos: readonly ProcedimientoVerificadoEquipo[] } | { readonly ok: false; readonly motivo: string } {
    const auth = this.autenticarSesion(sesionToken);
    if (!auth.ok) return { ok: false, motivo: auth.motivo };
    return { ok: true, procedimientos: [...this.procedimientos.values()].map((p) => structuredClone(p)) };
  }
}

// Motor de Seguridad por Capacidades sin Autoridad Ambiental (Invención I05 — Clean-Room `seL4` / FreeBSD `Capsicum`):
// - Cero autoridad ambiental: ningún componente o subagente posee acceso implícito al sistema de archivos, red,
//   variables de entorno ni reloj del sistema. Toda acción exige un token criptográfico `CapacidadObjeto` firmado Ed25519.
// - Atenuación estrictamente monótona (`delegarCapacidadAtenuada`): un hijo jamás puede ampliar rutas, operaciones,
//   dominios, puertos, namespaces, presupuesto de delegaciones ni TTL respecto a su padre.
// - Revocación en cascada instantánea (`revocarCapacidadEnCascada`): revocar un ancestro invalida en el acto todos sus
//   hijos, nietos y descendientes de cualquier profundidad.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  motivoIpPrivadaOReservada,
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";

export const DOMINIO_FIRMA_CAPACIDAD = "esme:capacidad-objeto:v1";
export const MAX_PROFUNDIDAD_DELEGACION = 8;
export const MAX_TTL_CAPACIDAD_MS = 24 * 60 * 60 * 1000; // 24 h techo duro
export const PUERTOS_HTTP_PERMITIDOS_DEFECTO: readonly number[] = [80, 443];

const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const RE_ID_CAPACIDAD = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/;
const RE_NAMESPACE_MEMORIA = /^[a-z0-9][a-z0-9._:/-]{1,79}$/;
const RE_INVISIBLES_Y_CTRL = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

const OPS_FS_LECTURA = new Set(["leer", "listar", "stat"] as const);
const OPS_FS_ESCRITURA_COPIA = new Set(["leer", "listar", "stat", "escribir", "crear", "borrar-en-copia"] as const);
const METODOS_HTTP = new Set(["GET", "HEAD", "POST", "PUT"] as const);
const OPS_MEMORIA = new Set(["leer", "escribir-contexto"] as const);
const OPS_RELOJ = new Set(["ahora-monotono"] as const);

const NAMESPACES_PROHIBIDOS = new Set([
  "hold",
  "constraint",
  "sistema",
  "system",
  "global",
  "root",
  "admin",
  "secretos",
  "secrets",
  "claves",
  "credentials",
]);

const PREFIJOS_SISTEMA_PROHIBIDOS = [
  "/etc",
  "/usr",
  "/bin",
  "/sbin",
  "/lib",
  "/lib64",
  "/boot",
  "/proc",
  "/sys",
  "/dev",
  "/root",
  "/run",
];

const SUFIJOS_DOMINIO_PRIVADO = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".lan",
  ".intranet",
  ".corp",
];

const DOMINIOS_REBINDING_PROHIBIDOS = [
  "nip.io",
  "sslip.io",
  "xip.io",
  "localtest.me",
  "lvh.me",
  "vcap.me",
  "traefik.me",
  "rbndr.us",
  "rebind.network",
  "1u.ms",
];

const CLAVES_CAPACIDAD_OBJETO = new Set([
  "version",
  "id",
  "emisorKeyId",
  "titular",
  "padreId",
  "profundidad",
  "recurso",
  "delegable",
  "maxDelegacionesRestantes",
  "emitidaEn",
  "expiraEn",
  "selloPayloadSha256",
  "firmaEd25519",
]);

const CLAVES_ALCANCE_POR_TIPO: Readonly<Record<TipoRecursoCapacidad, ReadonlySet<string>>> = {
  "fs-lectura": new Set(["tipo", "rutaBase", "operaciones"]),
  "fs-escritura-copia": new Set(["tipo", "rutaBase", "operaciones"]),
  "http-dominio": new Set(["tipo", "dominios", "metodos", "puertos"]),
  "memoria-namespace": new Set(["tipo", "namespaces", "operaciones"]),
  "reloj-monotono": new Set(["tipo", "operaciones"]),
};

const RE_RUTA_SENSIBLE_CAPACIDAD: readonly RegExp[] = [
  /(?:^|\/)\.env(?:rc|\..+)?(?:\/|$)/i,
  /(?:^|\/)claves\.env(?:\b|\/|$)/i,
  /(?:^|\/)\.ssh(?:\/|$)/i,
  /(?:^|\/)\.aws(?:\/|$)/i,
  /(?:^|\/)\.gnupg(?:\/|$)/i,
  /(?:^|\/)\.kube(?:\/|$)/i,
  /(?:^|\/)\.docker(?:\/|$)/i,
  /(?:^|\/)\.config\/gcloud(?:\/|$)/i,
  /(?:^|\/)\.azure(?:\/|$)/i,
  /(?:^|\/)\.netrc(?:\/|$)/i,
  /(?:^|\/)\.npmrc(?:\/|$)/i,
  /(?:^|\/)\.pypirc(?:\/|$)/i,
  /(?:^|\/)\.git-credentials(?:\/|$)/i,
  /(?:^|\/)\.cargo\/credentials(?:\.toml)?(?:\/|$)/i,
  /(?:^|\/)\.config\/gh(?:\/|$)/i,
  /(?:^|\/)\.config\/op(?:\/|$)/i,
  /(?:^|\/)\.claude(?:\/|$)/i,
  /(?:^|\/)\.config\/esme(?:\/|$)/i,
  /(?:^|\/)mente_v2(?:\/|$)/i,
  /(?:^|\/)rea(?:\/|$)/i,
  /(?:^|\/)credentials(?:\.[a-z0-9]+)?(?:\/|$)/i,
  /(?:^|\/)secrets?(?:\.[a-z0-9]+)?(?:\/|$)/i,
  /(?:^|\/)id_(?:rsa|ed25519|ecdsa)(?:\.|\/|$)/i,
  /\.(?:pem|key|p12|pfx|jks|kdbx)(?:\/|$)/i,
  /(?:^|\/)\.git(?:\/|$)/i,
];

export type OperacionFsLectura = "leer" | "listar" | "stat";
export type OperacionFsEscrituraCopia = OperacionFsLectura | "escribir" | "crear" | "borrar-en-copia";
export type MetodoHttpCapacidad = "GET" | "HEAD" | "POST" | "PUT";
export type OperacionMemoriaCapacidad = "leer" | "escribir-contexto";
export type OperacionRelojCapacidad = "ahora-monotono";

export type AlcanceCapacidad =
  | {
      readonly tipo: "fs-lectura";
      readonly rutaBase: string;
      readonly operaciones: readonly OperacionFsLectura[];
    }
  | {
      readonly tipo: "fs-escritura-copia";
      readonly rutaBase: string;
      readonly operaciones: readonly OperacionFsEscrituraCopia[];
    }
  | {
      readonly tipo: "http-dominio";
      readonly dominios: readonly string[];
      readonly metodos: readonly MetodoHttpCapacidad[];
      readonly puertos: readonly number[];
    }
  | {
      readonly tipo: "memoria-namespace";
      readonly namespaces: readonly string[];
      readonly operaciones: readonly OperacionMemoriaCapacidad[];
    }
  | {
      readonly tipo: "reloj-monotono";
      readonly operaciones: readonly OperacionRelojCapacidad[];
    };

export type TipoRecursoCapacidad = AlcanceCapacidad["tipo"];

export interface ParLlavesCapacidad {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface PayloadCapacidadObjeto {
  readonly version: 1;
  readonly id: string;
  readonly emisorKeyId: string;
  readonly titular: string;
  readonly padreId: string | null;
  readonly profundidad: number;
  readonly recurso: AlcanceCapacidad;
  readonly delegable: boolean;
  readonly maxDelegacionesRestantes: number;
  readonly emitidaEn: string;
  readonly expiraEn: string;
}

export interface CapacidadObjeto extends PayloadCapacidadObjeto {
  readonly selloPayloadSha256: string;
  readonly firmaEd25519: string;
}

export interface SolicitudEmitirCapacidadRaiz {
  readonly id?: string;
  readonly titular: string;
  readonly recurso: AlcanceCapacidad;
  readonly delegable?: boolean;
  readonly maxDelegaciones?: number;
  readonly ttlMs: number;
}

export interface SolicitudDelegarAtenuada {
  readonly id?: string;
  readonly titular: string;
  readonly recurso: AlcanceCapacidad;
  readonly delegable?: boolean;
  readonly maxDelegacionesRestantes?: number;
  readonly expiraEn: string;
}

export type OperacionSolicitadaCapacidad =
  | {
      readonly tipo: "fs-lectura";
      readonly ruta: string;
      readonly operacion: OperacionFsLectura;
    }
  | {
      readonly tipo: "fs-escritura-copia";
      readonly ruta: string;
      readonly operacion: OperacionFsEscrituraCopia;
    }
  | {
      readonly tipo: "http-dominio";
      readonly url: string;
      readonly metodo: MetodoHttpCapacidad;
    }
  | {
      readonly tipo: "memoria-namespace";
      readonly namespace: string;
      readonly operacion: OperacionMemoriaCapacidad;
    }
  | {
      readonly tipo: "reloj-monotono";
      readonly operacion: OperacionRelojCapacidad;
    };

export interface ResultadoVerificacionCapacidad {
  readonly valida: boolean;
  readonly motivo?: string;
  readonly revocadaPor?: string;
}

export interface ResultadoAutorizacionCapacidad {
  readonly permitido: boolean;
  readonly motivo: string;
  readonly capacidadId?: string;
  readonly revocadaPor?: string;
}

export interface RegistroRevocacionCapacidad {
  readonly capacidadId: string;
  readonly raizRevocacionId: string;
  readonly revocadaEn: string;
  readonly motivo: string;
}

export interface ResultadoRevocacionCascada {
  readonly raizId: string;
  readonly revocadas: readonly string[];
  readonly totalRevocadas: number;
  readonly revocadaEn: string;
}

// =====================================================================================================================
// 1. Utilidades de Validación Estricta (Anti-Prototipo, Rutas, Symlinks, SSRF, Ed25519)
// =====================================================================================================================

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function clonarProfundo<T>(v: T): T {
  return structuredClone(v);
}

export function contieneClavesPrototipoOSimbolos(v: unknown, prof = 0): boolean {
  if (prof > 16) return true;
  if (v === null || typeof v !== "object") return false;
  if (Object.getOwnPropertySymbols(v).length > 0) return true;
  if (Array.isArray(v)) return v.some((x) => contieneClavesPrototipoOSimbolos(x, prof + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return true;
  const o = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavesPrototipoOSimbolos(o[k], prof + 1)) return true;
  }
  return false;
}

function normalizarTextoChequeo(s: string): string {
  return s.normalize("NFKC").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function esAncestroOIgualPosix(ancestro: string, objetivo: string): boolean {
  const a = ancestro === "/" ? "/" : ancestro.replace(/\/+$/, "");
  const o = objetivo === "/" ? "/" : objetivo.replace(/\/+$/, "");
  if (a === "/") return true;
  return o === a || o.startsWith(`${a}/`);
}

function verificarSinSymlinksEnDiscoSiExiste(rutaAbs: string): void {
  const segmentos = rutaAbs.split("/").filter(Boolean);
  let actual = "";
  for (const seg of segmentos) {
    actual += `/${seg}`;
    try {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico prohibido en componente de ruta: ${actual}`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        break;
      }
      throw err;
    }
  }
}

/** Valida una ruta POSIX absoluta ANTES de normalizar (sin `..`, sin symlinks, sin secretos, sin raíces del sistema). */
export function validarRutaCapacidadPosix(rutaCruda: string, homeSistema = os.homedir()): string {
  if (typeof rutaCruda !== "string" || !rutaCruda) {
    throw new Error("ruta de capacidad vacía o no cadena");
  }
  if (RE_INVISIBLES_Y_CTRL.test(rutaCruda) || rutaCruda.includes("\\") || rutaCruda.includes("~")) {
    throw new Error(`ruta de capacidad contiene caracteres prohibidos: ${rutaCruda}`);
  }
  if (!rutaCruda.startsWith("/")) {
    throw new Error(`la ruta de capacidad debe ser absoluta POSIX: ${rutaCruda}`);
  }
  // Inspeccionar segmentos crudos y normalizados NFKC ANTES de colapsar para bloquear `..`, `.` y puntos fullwidth
  for (const variante of [rutaCruda, normalizarTextoChequeo(rutaCruda)]) {
    if (variante.includes("\\") || variante.includes("~")) {
      throw new Error(`ruta de capacidad contiene caracteres prohibidos tras normalización: ${rutaCruda}`);
    }
    for (const seg of variante.split("/")) {
      if (seg === ".." || seg === ".") {
        throw new Error(`traversal o segmento relativo prohibido en ruta de capacidad: ${rutaCruda}`);
      }
    }
  }
  const limpia = rutaCruda.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  if (limpia === "/" || limpia === "/tmp" || limpia === "/var" || limpia === "/var/tmp") {
    throw new Error(`raíz demasiado amplia prohibida para capacidad FS: ${limpia}`);
  }
  const limpiaLow = normalizarTextoChequeo(limpia).toLowerCase();
  for (const pref of PREFIJOS_SISTEMA_PROHIBIDOS) {
    if (limpiaLow === pref || limpiaLow.startsWith(`${pref}/`)) {
      throw new Error(`ruta de sistema prohibida para capacidad FS: ${limpia}`);
    }
  }
  if (limpiaLow.startsWith("/var/") && !limpiaLow.startsWith("/var/tmp/")) {
    throw new Error(`ruta bajo /var prohibida fuera de subcarpetas de /var/tmp: ${limpia}`);
  }
  const homeNorm = homeSistema.replace(/\/+$/, "");
  if (homeNorm && esAncestroOIgualPosix(limpia, homeNorm)) {
    throw new Error(`capacidad FS no puede abarcar $HOME ni sus ancestros: ${limpia}`);
  }
  if (RE_RUTA_SENSIBLE_CAPACIDAD.some((re) => re.test(limpiaLow))) {
    throw new Error(`ruta sensible/credenciales prohibida en capacidad FS: ${limpia}`);
  }
  verificarSinSymlinksEnDiscoSiExiste(limpia);
  return limpia;
}

/** Comprueba contención estricta de ruta POSIX (evita prefijo parcial tipo `/tmp/copia-2` dentro de `/tmp/copia`). */
export function esSubrutaContenidaPosix(rutaPadre: string, rutaHijo: string): boolean {
  const p = rutaPadre.replace(/\/+$/, "");
  const h = rutaHijo.replace(/\/+$/, "");
  if (!p || !h) return false;
  return h === p || h.startsWith(`${p}/`);
}

function esDominioRebindingProhibido(d: string): boolean {
  return DOMINIOS_REBINDING_PROHIBIDOS.some((dom) => d === dom || d.endsWith(`.${dom}`));
}

function esArraySinClavesExtra(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  for (const k of Object.getOwnPropertyNames(v)) {
    if (k !== "length" && !/^(?:0|[1-9]\d*)$/.test(k)) return false;
  }
  return true;
}

function validarEsquemaCerradoAlcance(recurso: unknown, exigirCamposCompletos: boolean): string | null {
  if (!recurso || typeof recurso !== "object" || Array.isArray(recurso)) {
    return "alcance de capacidad debe ser un objeto plano";
  }
  const o = recurso as Record<string, unknown>;
  const tipo = o.tipo;
  if (typeof tipo !== "string" || !Object.prototype.hasOwnProperty.call(CLAVES_ALCANCE_POR_TIPO, tipo)) {
    return `tipo de recurso de capacidad desconocido: ${String(tipo)}`;
  }
  const permitidas = CLAVES_ALCANCE_POR_TIPO[tipo as TipoRecursoCapacidad];
  const claves = Object.getOwnPropertyNames(o);
  for (const k of claves) {
    if (!permitidas.has(k)) {
      return `clave desconocida no permitida en alcance «${tipo}»: ${k}`;
    }
  }
  if (exigirCamposCompletos) {
    for (const req of permitidas) {
      if (!Object.prototype.hasOwnProperty.call(o, req)) {
        return `clave obligatoria ausente en alcance «${tipo}»: ${req}`;
      }
    }
  }
  for (const campoArr of ["operaciones", "dominios", "metodos", "puertos", "namespaces"]) {
    if (Object.prototype.hasOwnProperty.call(o, campoArr) && o[campoArr] !== undefined) {
      if (!esArraySinClavesExtra(o[campoArr])) {
        return `campo «${campoArr}» de alcance debe ser un array limpio sin propiedades extra`;
      }
    }
  }
  return null;
}

function validarEsquemaCerradoCapacidad(cap: unknown): string | null {
  if (!cap || typeof cap !== "object" || Array.isArray(cap)) {
    return "token de capacidad debe ser un objeto plano";
  }
  const o = cap as Record<string, unknown>;
  const claves = Object.getOwnPropertyNames(o);
  for (const k of claves) {
    if (!CLAVES_CAPACIDAD_OBJETO.has(k)) {
      return `clave desconocida no firmada en CapacidadObjeto: ${k}`;
    }
  }
  for (const req of CLAVES_CAPACIDAD_OBJETO) {
    if (!Object.prototype.hasOwnProperty.call(o, req)) {
      return `clave obligatoria ausente en CapacidadObjeto: ${req}`;
    }
  }
  return validarEsquemaCerradoAlcance(o.recurso, true);
}

function validarDominioCapacidad(domCrudo: string): string {
  if (typeof domCrudo !== "string" || RE_INVISIBLES_Y_CTRL.test(domCrudo)) {
    throw new Error(`dominio inválido en capacidad HTTP: ${String(domCrudo)}`);
  }
  const d = domCrudo.trim().toLowerCase().replace(/\.+$/, "");
  if (
    !d ||
    d.includes("*") ||
    d.includes("/") ||
    d.includes(" ") ||
    d.includes("@") ||
    d.includes(":") ||
    !d.includes(".") ||
    !/^[a-z0-9.-]{3,253}$/.test(d) ||
    d.startsWith(".") ||
    d.startsWith("-") ||
    d.includes("..")
  ) {
    throw new Error(`dominio no permitido o comodín prohibido en capacidad HTTP: ${domCrudo}`);
  }
  const etiquetas = d.split(".");
  if (etiquetas.some((et) => !et || et.length > 63 || et.startsWith("-") || et.endsWith("-"))) {
    throw new Error(`etiqueta DNS malformada en capacidad HTTP: ${domCrudo}`);
  }
  if (
    d === "localhost" ||
    d === "metadata.google.internal" ||
    d === "metadata.goog" ||
    SUFIJOS_DOMINIO_PRIVADO.some((s) => d.endsWith(s)) ||
    esDominioRebindingProhibido(d) ||
    motivoIpPrivadaOReservada(d) !== null ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(d) ||
    /^(?:0x[0-9a-f]+|0[0-7]*|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]*|\d+))*$/i.test(d)
  ) {
    throw new Error(`dominio local/privado/IP/DNS-rebinding prohibido por anti-SSRF en capacidad HTTP: ${domCrudo}`);
  }
  return d;
}

function esDominioContenidoEn(dominioHijo: string, dominiosPadre: readonly string[]): boolean {
  return dominiosPadre.some((dp) => dominioHijo === dp || dominioHijo.endsWith(`.${dp}`));
}

function validarNamespaceCapacidad(nsCrudo: string): string {
  if (typeof nsCrudo !== "string" || RE_INVISIBLES_Y_CTRL.test(nsCrudo)) {
    throw new Error(`namespace inválido en capacidad memoria: ${String(nsCrudo)}`);
  }
  const ns = nsCrudo.trim().toLowerCase();
  if (!RE_NAMESPACE_MEMORIA.test(ns) || ns.includes("..") || ns.includes("*")) {
    throw new Error(`formato de namespace inválido o comodín prohibido: ${nsCrudo}`);
  }
  const raizSeg = ns.split(/[:/]/)[0] ?? "";
  if (NAMESPACES_PROHIBIDOS.has(ns) || NAMESPACES_PROHIBIDOS.has(raizSeg) || CLAVES_PROTOTIPO.has(raizSeg)) {
    throw new Error(`namespace privilegiado o prohibido en capacidad memoria: ${nsCrudo}`);
  }
  return ns;
}

function esNamespaceContenidoEn(nsHijo: string, namespacesPadre: readonly string[]): boolean {
  return namespacesPadre.some((np) => nsHijo === np || nsHijo.startsWith(`${np}:`) || nsHijo.startsWith(`${np}/`));
}

function validarYNormalizarAlcance(recurso: AlcanceCapacidad, homeSistema = os.homedir()): AlcanceCapacidad {
  if (!recurso || typeof recurso !== "object" || contieneClavesPrototipoOSimbolos(recurso)) {
    throw new Error("alcance de capacidad inválido o con claves prohibidas");
  }
  const errEsquema = validarEsquemaCerradoAlcance(recurso, false);
  if (errEsquema) {
    throw new Error(errEsquema);
  }
  switch (recurso.tipo) {
    case "fs-lectura": {
      const rutaBase = validarRutaCapacidadPosix(recurso.rutaBase, homeSistema);
      if (!Array.isArray(recurso.operaciones) || recurso.operaciones.length === 0) {
        throw new Error("fs-lectura requiere al menos una operación");
      }
      const ops = [...new Set(recurso.operaciones)].sort(cmpUtf16);
      for (const op of ops) {
        if (!OPS_FS_LECTURA.has(op)) throw new Error(`operación no permitida en fs-lectura: ${String(op)}`);
      }
      return { tipo: "fs-lectura", rutaBase, operaciones: ops };
    }
    case "fs-escritura-copia": {
      const rutaBase = validarRutaCapacidadPosix(recurso.rutaBase, homeSistema);
      if (!Array.isArray(recurso.operaciones) || recurso.operaciones.length === 0) {
        throw new Error("fs-escritura-copia requiere al menos una operación");
      }
      const ops = [...new Set(recurso.operaciones)].sort(cmpUtf16);
      for (const op of ops) {
        if (!OPS_FS_ESCRITURA_COPIA.has(op)) {
          throw new Error(`operación no permitida en fs-escritura-copia: ${String(op)}`);
        }
      }
      return { tipo: "fs-escritura-copia", rutaBase, operaciones: ops };
    }
    case "http-dominio": {
      if (!Array.isArray(recurso.dominios) || recurso.dominios.length === 0 || recurso.dominios.length > 32) {
        throw new Error("http-dominio requiere entre 1 y 32 dominios públicos explícitos");
      }
      const dominios = [...new Set(recurso.dominios.map(validarDominioCapacidad))].sort(cmpUtf16);
      if (!Array.isArray(recurso.metodos) || recurso.metodos.length === 0) {
        throw new Error("http-dominio requiere al menos un método HTTP permitido");
      }
      const metodos = [...new Set(recurso.metodos)].sort(cmpUtf16);
      for (const m of metodos) {
        if (!METODOS_HTTP.has(m)) throw new Error(`método HTTP no permitido en capacidad: ${String(m)}`);
      }
      const puertosRaw = recurso.puertos ?? PUERTOS_HTTP_PERMITIDOS_DEFECTO;
      if (!Array.isArray(puertosRaw) || puertosRaw.length === 0) {
        throw new Error("http-dominio requiere al menos un puerto permitido");
      }
      const puertos = [...new Set(puertosRaw)].sort((a, b) => a - b);
      for (const p of puertos) {
        if (!Number.isInteger(p) || (p !== 80 && p !== 443)) {
          throw new Error(`puerto HTTP prohibido en capacidad (solo 80/443): ${String(p)}`);
        }
      }
      return { tipo: "http-dominio", dominios, metodos, puertos };
    }
    case "memoria-namespace": {
      if (!Array.isArray(recurso.namespaces) || recurso.namespaces.length === 0 || recurso.namespaces.length > 16) {
        throw new Error("memoria-namespace requiere entre 1 y 16 namespaces válidos");
      }
      const namespaces = [...new Set(recurso.namespaces.map(validarNamespaceCapacidad))].sort(cmpUtf16);
      if (!Array.isArray(recurso.operaciones) || recurso.operaciones.length === 0) {
        throw new Error("memoria-namespace requiere al menos una operación");
      }
      const ops = [...new Set(recurso.operaciones)].sort(cmpUtf16);
      for (const op of ops) {
        if (!OPS_MEMORIA.has(op)) throw new Error(`operación no permitida en memoria-namespace: ${String(op)}`);
      }
      return { tipo: "memoria-namespace", namespaces, operaciones: ops };
    }
    case "reloj-monotono": {
      if (!Array.isArray(recurso.operaciones) || recurso.operaciones.length === 0) {
        throw new Error("reloj-monotono requiere al menos una operación");
      }
      const ops = [...new Set(recurso.operaciones)].sort(cmpUtf16);
      for (const op of ops) {
        if (!OPS_RELOJ.has(op)) throw new Error(`operación no permitida en reloj-monotono: ${String(op)}`);
      }
      return { tipo: "reloj-monotono", operaciones: ops };
    }
    default:
      throw new Error(`tipo de recurso de capacidad desconocido: ${String((recurso as { tipo?: unknown }).tipo)}`);
  }
}

/** Comprueba estrictamente que `hijo` es una atenuación monótona (subconjunto o igual) de `padre`. */
function esAlcanceAtenuadoDe(padre: AlcanceCapacidad, hijo: AlcanceCapacidad): { readonly ok: boolean; readonly motivo?: string } {
  if (padre.tipo !== hijo.tipo) {
    return { ok: false, motivo: `prohibido cambiar tipo de recurso al delegar (${padre.tipo} -> ${hijo.tipo})` };
  }
  switch (padre.tipo) {
    case "fs-lectura": {
      const h = hijo as Extract<AlcanceCapacidad, { tipo: "fs-lectura" }>;
      if (!esSubrutaContenidaPosix(padre.rutaBase, h.rutaBase)) {
        return { ok: false, motivo: `ruta hija «${h.rutaBase}» escapa de la ruta padre «${padre.rutaBase}»` };
      }
      const setPadre = new Set<string>(padre.operaciones);
      for (const op of h.operaciones) {
        if (!setPadre.has(op)) {
          return { ok: false, motivo: `operación «${op}» no concedida por el padre` };
        }
      }
      return { ok: true };
    }
    case "fs-escritura-copia": {
      const h = hijo as Extract<AlcanceCapacidad, { tipo: "fs-escritura-copia" }>;
      if (!esSubrutaContenidaPosix(padre.rutaBase, h.rutaBase)) {
        return { ok: false, motivo: `ruta hija «${h.rutaBase}» escapa de la copia padre «${padre.rutaBase}»` };
      }
      const setPadre = new Set<string>(padre.operaciones);
      for (const op of h.operaciones) {
        if (!setPadre.has(op)) {
          return { ok: false, motivo: `operación «${op}» no concedida por el padre` };
        }
      }
      return { ok: true };
    }
    case "http-dominio": {
      const h = hijo as Extract<AlcanceCapacidad, { tipo: "http-dominio" }>;
      for (const d of h.dominios) {
        if (!esDominioContenidoEn(d, padre.dominios)) {
          return { ok: false, motivo: `dominio hijo «${d}» amplía la lista de dominios del padre` };
        }
      }
      const metPadre = new Set<string>(padre.metodos);
      for (const m of h.metodos) {
        if (!metPadre.has(m)) {
          return { ok: false, motivo: `método HTTP «${m}» no concedido por el padre` };
        }
      }
      const puertosPadre = new Set<number>(padre.puertos);
      for (const p of h.puertos) {
        if (!puertosPadre.has(p)) {
          return { ok: false, motivo: `puerto HTTP ${p} no concedido por el padre` };
        }
      }
      return { ok: true };
    }
    case "memoria-namespace": {
      const h = hijo as Extract<AlcanceCapacidad, { tipo: "memoria-namespace" }>;
      for (const ns of h.namespaces) {
        if (!esNamespaceContenidoEn(ns, padre.namespaces)) {
          return { ok: false, motivo: `namespace hijo «${ns}» escapa de los namespaces del padre` };
        }
      }
      const opsPadre = new Set<string>(padre.operaciones);
      for (const op of h.operaciones) {
        if (!opsPadre.has(op)) {
          return { ok: false, motivo: `operación de memoria «${op}» no concedida por el padre` };
        }
      }
      return { ok: true };
    }
    case "reloj-monotono": {
      const h = hijo as Extract<AlcanceCapacidad, { tipo: "reloj-monotono" }>;
      const opsPadre = new Set<string>(padre.operaciones);
      for (const op of h.operaciones) {
        if (!opsPadre.has(op)) {
          return { ok: false, motivo: `operación de reloj «${op}» no concedida por el padre` };
        }
      }
      return { ok: true };
    }
  }
}

/** Genera un par de llaves Ed25519 para emitir y verificar tokens de capacidad. */
export function generarParLlavesCapacidad(keyId: string): ParLlavesCapacidad {
  if (!RE_ID_CAPACIDAD.test(keyId)) {
    throw new Error(`keyId inválido para capacidad: ${String(keyId)}`);
  }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    keyId,
    clavePublicaPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    clavePrivadaPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

function mensajeFirmaCapacidad(payload: PayloadCapacidadObjeto): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_CAPACIDAD}\0${jsonCanonico(payload)}`, "utf-8");
}

function firmarPayloadCapacidad(payload: PayloadCapacidadObjeto, clavePrivada: KeyObject): CapacidadObjeto {
  if (clavePrivada.asymmetricKeyType !== "ed25519") {
    throw new Error("la clave emisora de capacidades debe ser Ed25519");
  }
  const msg = mensajeFirmaCapacidad(payload);
  const selloPayloadSha256 = createHash("sha256").update(msg).digest("hex");
  const firmaEd25519 = cryptoSign(null, msg, clavePrivada).toString("base64");
  return {
    ...payload,
    selloPayloadSha256,
    firmaEd25519,
  };
}

function verificarFirmaCapacidadObjeto(cap: CapacidadObjeto, clavePublica: KeyObject): boolean {
  if (clavePublica.asymmetricKeyType !== "ed25519") return false;
  if (typeof cap.selloPayloadSha256 !== "string" || !/^[0-9a-f]{64}$/.test(cap.selloPayloadSha256)) return false;
  if (typeof cap.firmaEd25519 !== "string" || cap.firmaEd25519.length < 64) return false;
  const payload: PayloadCapacidadObjeto = {
    version: cap.version,
    id: cap.id,
    emisorKeyId: cap.emisorKeyId,
    titular: cap.titular,
    padreId: cap.padreId,
    profundidad: cap.profundidad,
    recurso: cap.recurso,
    delegable: cap.delegable,
    maxDelegacionesRestantes: cap.maxDelegacionesRestantes,
    emitidaEn: cap.emitidaEn,
    expiraEn: cap.expiraEn,
  };
  const msg = mensajeFirmaCapacidad(payload);
  const esperado = createHash("sha256").update(msg).digest();
  const provisto = Buffer.from(cap.selloPayloadSha256, "hex");
  if (esperado.length !== provisto.length || !timingSafeEqual(esperado, provisto)) return false;
  let sigBuf: Buffer;
  try {
    sigBuf = Buffer.from(cap.firmaEd25519, "base64");
  } catch {
    return false;
  }
  if (sigBuf.length !== 64) return false;
  return cryptoVerify(null, msg, clavePublica, sigBuf);
}

// =====================================================================================================================
// 2. Motor de Árbol de Capacidades (Emisión, Delegación Atenuada, Revocación en Cascada, Autorización Zero-Ambient)
// =====================================================================================================================

export class MotorCapacidadesObjeto {
  private readonly keyId: string;
  private readonly clavePrivada: KeyObject;
  private readonly llavesPublicas = new Map<string, KeyObject>();
  private readonly registro = new Map<string, CapacidadObjeto>();
  private readonly hijosPorPadre = new Map<string, Set<string>>();
  private readonly revocadas = new Map<string, RegistroRevocacionCapacidad>();
  private readonly ahora: () => number;
  private readonly homeSistema: string;
  private readonly resolverDns?: ResolverDnsResearch;

  constructor(opciones: {
    readonly parLlaves: ParLlavesCapacidad;
    readonly ahora?: () => number;
    readonly homeSistema?: string;
    readonly resolverDns?: ResolverDnsResearch;
  }) {
    if (!opciones || typeof opciones !== "object" || contieneClavesPrototipoOSimbolos({
      parLlaves: opciones.parLlaves,
      homeSistema: opciones.homeSistema,
    })) {
      throw new Error("opciones inválidas para MotorCapacidadesObjeto");
    }
    this.keyId = opciones.parLlaves.keyId;
    if (!RE_ID_CAPACIDAD.test(this.keyId)) {
      throw new Error(`keyId inválido: ${String(this.keyId)}`);
    }
    this.clavePrivada = createPrivateKey(opciones.parLlaves.clavePrivadaPem);
    const pub = createPublicKey(opciones.parLlaves.clavePublicaPem);
    if (this.clavePrivada.asymmetricKeyType !== "ed25519" || pub.asymmetricKeyType !== "ed25519") {
      throw new Error("MotorCapacidadesObjeto exige par de llaves Ed25519 válido");
    }
    const pubDerivadaDer = createPublicKey(this.clavePrivada).export({ type: "spki", format: "der" });
    const pubProvistaDer = pub.export({ type: "spki", format: "der" });
    if (pubDerivadaDer.length !== pubProvistaDer.length || !timingSafeEqual(pubDerivadaDer, pubProvistaDer)) {
      throw new Error("clavePublicaPem no corresponde criptográficamente a clavePrivadaPem");
    }
    this.llavesPublicas.set(this.keyId, pub);
    this.ahora = opciones.ahora ?? (() => Date.now());
    this.homeSistema = opciones.homeSistema ?? os.homedir();
    this.resolverDns = opciones.resolverDns;
  }

  /** Emite un token de capacidad raíz firmado Ed25519 (profundidad 0). */
  emitirCapacidadRaiz(sol: SolicitudEmitirCapacidadRaiz): CapacidadObjeto {
    if (!sol || typeof sol !== "object" || contieneClavesPrototipoOSimbolos(sol)) {
      throw new Error("solicitud de capacidad raíz inválida");
    }
    const titular = String(sol.titular ?? "").trim();
    if (!RE_ID_CAPACIDAD.test(titular)) {
      throw new Error(`titular inválido para capacidad: ${String(sol.titular)}`);
    }
    if (typeof sol.ttlMs !== "number" || !Number.isFinite(sol.ttlMs) || sol.ttlMs <= 0 || sol.ttlMs > MAX_TTL_CAPACIDAD_MS) {
      throw new Error(`ttlMs inválido (debe ser finito entre 1 ms y ${MAX_TTL_CAPACIDAD_MS} ms)`);
    }
    const id = sol.id ? sol.id.trim() : `cap-${randomBytes(8).toString("hex")}`;
    if (!RE_ID_CAPACIDAD.test(id) || this.registro.has(id)) {
      throw new Error(`id de capacidad inválido o duplicado: ${id}`);
    }

    if (sol.delegable !== undefined && typeof sol.delegable !== "boolean") {
      throw new Error("delegable debe ser booleano");
    }
    if (sol.maxDelegaciones !== undefined) {
      if (
        typeof sol.maxDelegaciones !== "number" ||
        !Number.isInteger(sol.maxDelegaciones) ||
        sol.maxDelegaciones < 0 ||
        sol.maxDelegaciones > MAX_PROFUNDIDAD_DELEGACION
      ) {
        throw new Error(`maxDelegaciones inválido: ${String(sol.maxDelegaciones)}`);
      }
      if (sol.delegable === false && sol.maxDelegaciones > 0) {
        throw new Error("contradicción al emitir: delegable=false con maxDelegaciones > 0");
      }
      if (sol.delegable === true && sol.maxDelegaciones === 0) {
        throw new Error("contradicción al emitir: delegable=true con maxDelegaciones = 0");
      }
    }
    const maxDelRaw = sol.delegable === false ? 0 : (sol.maxDelegaciones ?? MAX_PROFUNDIDAD_DELEGACION);
    const delegable = sol.delegable ?? maxDelRaw > 0;

    const recursoNorm = validarYNormalizarAlcance(sol.recurso, this.homeSistema);
    const ahoraMs = this.ahora();
    const payload: PayloadCapacidadObjeto = {
      version: 1,
      id,
      emisorKeyId: this.keyId,
      titular,
      padreId: null,
      profundidad: 0,
      recurso: recursoNorm,
      delegable: delegable && maxDelRaw > 0,
      maxDelegacionesRestantes: delegable ? maxDelRaw : 0,
      emitidaEn: new Date(ahoraMs).toISOString(),
      expiraEn: new Date(ahoraMs + Math.floor(sol.ttlMs)).toISOString(),
    };

    const cap = firmarPayloadCapacidad(payload, this.clavePrivada);
    this.registro.set(cap.id, cap);
    return clonarProfundo(cap);
  }

  /**
   * Delega una capacidad hija estrictamente atenuada respecto a `padre`:
   * - Falla cerrado si `padre` es inválido, falsificado, revocado, expirado o no delegable.
   * - Falla cerrado ante cualquier intento de ampliar ruta, operación, dominio, puerto, namespace, delegaciones o TTL.
   */
  delegarCapacidadAtenuada(padre: CapacidadObjeto, atenuacion: SolicitudDelegarAtenuada): CapacidadObjeto {
    if (!atenuacion || typeof atenuacion !== "object" || contieneClavesPrototipoOSimbolos(atenuacion)) {
      throw new Error("solicitud de delegación atenuada inválida");
    }
    const verifPadre = this.verificarCapacidad(padre);
    if (!verifPadre.valida) {
      throw new Error(`no se puede delegar desde capacidad padre inválida: ${verifPadre.motivo}`);
    }
    const padreRegistrado = this.registro.get(padre.id)!;
    if (!padreRegistrado.delegable || padreRegistrado.maxDelegacionesRestantes <= 0) {
      throw new Error(`capacidad padre «${padreRegistrado.id}» no permite más delegaciones`);
    }
    if (padreRegistrado.profundidad >= MAX_PROFUNDIDAD_DELEGACION) {
      throw new Error(`profundidad máxima de delegación (${MAX_PROFUNDIDAD_DELEGACION}) alcanzada`);
    }

    const titular = String(atenuacion.titular ?? "").trim();
    if (!RE_ID_CAPACIDAD.test(titular)) {
      throw new Error(`titular inválido en delegación: ${String(atenuacion.titular)}`);
    }
    const id = atenuacion.id ? atenuacion.id.trim() : `cap-${randomBytes(8).toString("hex")}`;
    if (!RE_ID_CAPACIDAD.test(id) || this.registro.has(id)) {
      throw new Error(`id de capacidad hija inválido o duplicado: ${id}`);
    }

    // Validar monotonía de TTL (expiraEn <= padre.expiraEn y > ahora)
    const expHijoMs = Date.parse(atenuacion.expiraEn);
    const expPadreMs = Date.parse(padreRegistrado.expiraEn);
    const ahoraMs = this.ahora();
    if (!Number.isFinite(expHijoMs) || expHijoMs <= ahoraMs) {
      throw new Error("expiraEn de capacidad hija inválido o ya expirado");
    }
    if (expHijoMs > expPadreMs) {
      throw new Error("escalada temporal prohibida: expiraEn de capacidad hija excede el TTL del padre");
    }

    // Validar monotonía del presupuesto de delegaciones (sin clamp silencioso ante intento de escalada)
    const topeDelHijo = padreRegistrado.maxDelegacionesRestantes - 1;
    if (atenuacion.delegable !== undefined && typeof atenuacion.delegable !== "boolean") {
      throw new Error("delegable debe ser booleano");
    }
    if (atenuacion.delegable === true && topeDelHijo <= 0) {
      throw new Error(
        `escalada de delegaciones prohibida: el padre «${padreRegistrado.id}» solo admite hoja no delegable (máximo permitido: 0)`,
      );
    }
    if (atenuacion.maxDelegacionesRestantes !== undefined) {
      if (
        typeof atenuacion.maxDelegacionesRestantes !== "number" ||
        !Number.isInteger(atenuacion.maxDelegacionesRestantes) ||
        atenuacion.maxDelegacionesRestantes < 0
      ) {
        throw new Error(`maxDelegacionesRestantes inválido: ${String(atenuacion.maxDelegacionesRestantes)}`);
      }
      if (atenuacion.maxDelegacionesRestantes > topeDelHijo) {
        throw new Error(
          `escalada de delegaciones prohibida: solicitado ${atenuacion.maxDelegacionesRestantes} > máximo permitido ${topeDelHijo}`,
        );
      }
      if (atenuacion.delegable === false && atenuacion.maxDelegacionesRestantes > 0) {
        throw new Error("contradicción en delegación: delegable=false con maxDelegacionesRestantes > 0");
      }
      if (atenuacion.delegable === true && atenuacion.maxDelegacionesRestantes === 0) {
        throw new Error("contradicción en delegación: delegable=true con maxDelegacionesRestantes = 0");
      }
    }
    const maxDelHijo = atenuacion.delegable === false ? 0 : (atenuacion.maxDelegacionesRestantes ?? topeDelHijo);
    const delegableHijo = atenuacion.delegable ?? maxDelHijo > 0;

    // Validar y normalizar alcance hijo y verificar contención monótona estricta dentro del padre
    const recursoHijo = validarYNormalizarAlcance(atenuacion.recurso, this.homeSistema);
    const mon = esAlcanceAtenuadoDe(padreRegistrado.recurso, recursoHijo);
    if (!mon.ok) {
      throw new Error(`escalada de privilegios bloqueada al delegar: ${mon.motivo}`);
    }

    const payload: PayloadCapacidadObjeto = {
      version: 1,
      id,
      emisorKeyId: this.keyId,
      titular,
      padreId: padreRegistrado.id,
      profundidad: padreRegistrado.profundidad + 1,
      recurso: recursoHijo,
      delegable: delegableHijo && maxDelHijo > 0,
      maxDelegacionesRestantes: delegableHijo ? maxDelHijo : 0,
      emitidaEn: new Date(ahoraMs).toISOString(),
      expiraEn: new Date(expHijoMs).toISOString(),
    };

    const capHija = firmarPayloadCapacidad(payload, this.clavePrivada);
    this.registro.set(capHija.id, capHija);
    let setHijos = this.hijosPorPadre.get(padreRegistrado.id);
    if (!setHijos) {
      setHijos = new Set();
      this.hijosPorPadre.set(padreRegistrado.id, setHijos);
    }
    setHijos.add(capHija.id);
    return clonarProfundo(capHija);
  }

  /** Revoca instantáneamente una capacidad y en cascada a todos sus hijos, nietos y descendientes. */
  revocarCapacidadEnCascada(idCapacidad: string, motivo = "revocación explícita"): ResultadoRevocacionCascada {
    if (!RE_ID_CAPACIDAD.test(idCapacidad) || !this.registro.has(idCapacidad)) {
      throw new Error(`capacidad desconocida para revocación: ${String(idCapacidad)}`);
    }
    const revocadaEn = new Date(this.ahora()).toISOString();
    const cola: string[] = [idCapacidad];
    const visitados = new Set<string>();
    const listaRevocadas: string[] = [];

    while (cola.length > 0) {
      const actual = cola.shift()!;
      if (visitados.has(actual)) continue;
      visitados.add(actual);
      if (!this.revocadas.has(actual)) {
        this.revocadas.set(actual, {
          capacidadId: actual,
          raizRevocacionId: idCapacidad,
          revocadaEn,
          motivo,
        });
      }
      listaRevocadas.push(actual);
      const hijos = this.hijosPorPadre.get(actual);
      if (hijos) {
        for (const h of hijos) {
          if (!visitados.has(h)) cola.push(h);
        }
      }
    }

    return {
      raizId: idCapacidad,
      revocadas: listaRevocadas,
      totalRevocadas: listaRevocadas.length,
      revocadaEn,
    };
  }

  /** Verifica firma Ed25519, registro auténtico, caducidad, revocación directa y de toda la cadena de ancestros. */
  verificarCapacidad(cap: CapacidadObjeto | null | undefined): ResultadoVerificacionCapacidad {
    if (!cap || typeof cap !== "object" || contieneClavesPrototipoOSimbolos(cap)) {
      return { valida: false, motivo: "token de capacidad ausente o malformado (0 autoridad ambiental)" };
    }
    const errEsquema = validarEsquemaCerradoCapacidad(cap);
    if (errEsquema) {
      return { valida: false, motivo: errEsquema };
    }
    if (cap.version !== 1 || !RE_ID_CAPACIDAD.test(cap.id)) {
      return { valida: false, motivo: "versión o identificador de capacidad inválido" };
    }
    const pub = this.llavesPublicas.get(cap.emisorKeyId);
    if (!pub) {
      return { valida: false, motivo: `emisor de capacidad no confiable: ${cap.emisorKeyId}` };
    }
    if (!verificarFirmaCapacidadObjeto(cap, pub)) {
      return { valida: false, motivo: "firma Ed25519 o sello SHA-256 de capacidad inválido (posible falsificación)" };
    }
    const registrada = this.registro.get(cap.id);
    if (!registrada || registrada.selloPayloadSha256 !== cap.selloPayloadSha256) {
      return { valida: false, motivo: "capacidad no registrada o alterada respecto al árbol de emisión" };
    }

    const ahoraMs = this.ahora();
    let cursor: CapacidadObjeto | undefined = registrada;
    const vistos = new Set<string>();
    while (cursor) {
      if (vistos.has(cursor.id)) {
        return { valida: false, motivo: "ciclo detectado en cadena de delegación" };
      }
      vistos.add(cursor.id);

      const rev = this.revocadas.get(cursor.id);
      if (rev) {
        return {
          valida: false,
          revocadaPor: rev.raizRevocacionId,
          motivo: `capacidad revocada en cascada (raíz: ${rev.raizRevocacionId}, motivo: ${rev.motivo})`,
        };
      }
      const expMs = Date.parse(cursor.expiraEn);
      if (!Number.isFinite(expMs) || ahoraMs >= expMs) {
        return { valida: false, motivo: `capacidad «${cursor.id}» caducada` };
      }
      if (cursor.padreId === null) break;
      const padre = this.registro.get(cursor.padreId);
      if (!padre) {
        return { valida: false, motivo: `ancestro «${cursor.padreId}» inexistente` };
      }
      const mon = esAlcanceAtenuadoDe(padre.recurso, cursor.recurso);
      if (!mon.ok) {
        return { valida: false, motivo: `invariante de atenuación violado en cadena: ${mon.motivo}` };
      }
      cursor = padre;
    }

    return { valida: true };
  }

  /**
   * Compuerta de ejecución Zero-Ambient-Authority: toda operación concreta exige un token válido y que la operación
   * solicitada caiga estrictamente dentro del recurso, ruta real sin symlinks, dominio sin SSRF o namespace concedido.
   */
  async autorizarOperacion(
    cap: CapacidadObjeto | null | undefined,
    op: OperacionSolicitadaCapacidad,
  ): Promise<ResultadoAutorizacionCapacidad> {
    if (!op || typeof op !== "object" || contieneClavesPrototipoOSimbolos(op)) {
      return { permitido: false, motivo: "operación solicitada inválida" };
    }
    const verif = this.verificarCapacidad(cap);
    if (!verif.valida || !cap) {
      return {
        permitido: false,
        motivo: verif.motivo ?? "sin capacidad válida (0 autoridad ambiental)",
        ...(verif.revocadaPor ? { revocadaPor: verif.revocadaPor } : {}),
      };
    }

    const r = cap.recurso;
    if (r.tipo !== op.tipo) {
      return {
        permitido: false,
        capacidadId: cap.id,
        motivo: `tipo de capacidad «${r.tipo}» no autoriza operación «${op.tipo}»`,
      };
    }

    if (r.tipo === "fs-lectura" && op.tipo === "fs-lectura") {
      if (!r.operaciones.includes(op.operacion)) {
        return { permitido: false, capacidadId: cap.id, motivo: `operación FS «${op.operacion}» no concedida` };
      }
      let rutaNorm: string;
      try {
        rutaNorm = validarRutaCapacidadPosix(op.ruta, this.homeSistema);
      } catch (err) {
        return { permitido: false, capacidadId: cap.id, motivo: (err as Error).message };
      }
      if (!esSubrutaContenidaPosix(r.rutaBase, rutaNorm)) {
        return {
          permitido: false,
          capacidadId: cap.id,
          motivo: `ruta «${rutaNorm}» fuera de la capacidad «${r.rutaBase}»`,
        };
      }
      try {
        const realBase = realpathSync(r.rutaBase);
        const realDest = realpathSync(rutaNorm);
        if (!esSubrutaContenidaPosix(realBase, realDest)) {
          return { permitido: false, capacidadId: cap.id, motivo: "ruta real escapa del directorio base" };
        }
      } catch {
        // Si el archivo aún no existe en disco, `validarRutaCapacidadPosix` ya verificó todos los ancestros existentes sin symlinks
      }
      return { permitido: true, capacidadId: cap.id, motivo: `fs-lectura «${op.operacion}» autorizada en ${rutaNorm}` };
    }

    if (r.tipo === "fs-escritura-copia" && op.tipo === "fs-escritura-copia") {
      if (!r.operaciones.includes(op.operacion)) {
        return { permitido: false, capacidadId: cap.id, motivo: `operación FS copia «${op.operacion}» no concedida` };
      }
      let rutaNorm: string;
      try {
        rutaNorm = validarRutaCapacidadPosix(op.ruta, this.homeSistema);
      } catch (err) {
        return { permitido: false, capacidadId: cap.id, motivo: (err as Error).message };
      }
      if (!esSubrutaContenidaPosix(r.rutaBase, rutaNorm)) {
        return {
          permitido: false,
          capacidadId: cap.id,
          motivo: `ruta «${rutaNorm}» fuera de la copia aislada «${r.rutaBase}»`,
        };
      }
      try {
        const realBase = realpathSync(r.rutaBase);
        const realDest = realpathSync(rutaNorm);
        if (!esSubrutaContenidaPosix(realBase, realDest)) {
          return { permitido: false, capacidadId: cap.id, motivo: "ruta real escapa de la copia aislada" };
        }
      } catch {
        // Si el destino aún no existe en disco, `validarRutaCapacidadPosix` ya verificó todos los ancestros existentes sin symlinks
      }
      return { permitido: true, capacidadId: cap.id, motivo: `fs-escritura-copia «${op.operacion}» autorizada en ${rutaNorm}` };
    }

    if (r.tipo === "http-dominio" && op.tipo === "http-dominio") {
      if (!r.metodos.includes(op.metodo)) {
        return { permitido: false, capacidadId: cap.id, motivo: `método HTTP «${op.metodo}» no concedido` };
      }
      const ssrf = await validarUrlPublicaAntiSsrf(op.url, {
        puertosPermitidos: r.puertos,
        resolverDns: this.resolverDns,
      });
      if (!ssrf.permitida || !ssrf.hostname) {
        return { permitido: false, capacidadId: cap.id, motivo: ssrf.motivo ?? "URL bloqueada por anti-SSRF" };
      }
      if (esDominioRebindingProhibido(ssrf.hostname.toLowerCase())) {
        return {
          permitido: false,
          capacidadId: cap.id,
          motivo: `dominio de DNS rebinding prohibido: ${ssrf.hostname}`,
        };
      }
      if (!esDominioContenidoEn(ssrf.hostname, r.dominios)) {
        return {
          permitido: false,
          capacidadId: cap.id,
          motivo: `dominio «${ssrf.hostname}» fuera de la capacidad HTTP concedida`,
        };
      }
      return { permitido: true, capacidadId: cap.id, motivo: `HTTP ${op.metodo} autorizado hacia ${ssrf.hostname}` };
    }

    if (r.tipo === "memoria-namespace" && op.tipo === "memoria-namespace") {
      if (!r.operaciones.includes(op.operacion)) {
        return { permitido: false, capacidadId: cap.id, motivo: `operación de memoria «${op.operacion}» no concedida` };
      }
      let nsNorm: string;
      try {
        nsNorm = validarNamespaceCapacidad(op.namespace);
      } catch (err) {
        return { permitido: false, capacidadId: cap.id, motivo: (err as Error).message };
      }
      if (!esNamespaceContenidoEn(nsNorm, r.namespaces)) {
        return {
          permitido: false,
          capacidadId: cap.id,
          motivo: `namespace «${nsNorm}» fuera de la capacidad de memoria concedida`,
        };
      }
      return { permitido: true, capacidadId: cap.id, motivo: `memoria «${op.operacion}» autorizada en ${nsNorm}` };
    }

    if (r.tipo === "reloj-monotono" && op.tipo === "reloj-monotono") {
      if (!r.operaciones.includes(op.operacion)) {
        return { permitido: false, capacidadId: cap.id, motivo: `operación de reloj «${op.operacion}» no concedida` };
      }
      return { permitido: true, capacidadId: cap.id, motivo: "reloj monótono autorizado" };
    }

    return { permitido: false, capacidadId: cap.id, motivo: "combinación de capacidad y operación no permitida" };
  }

  estaRevocada(idCapacidad: string): boolean {
    return this.revocadas.has(idCapacidad);
  }

  obtenerRegistroRevocacion(idCapacidad: string): RegistroRevocacionCapacidad | undefined {
    const r = this.revocadas.get(idCapacidad);
    return r ? clonarProfundo(r) : undefined;
  }
}

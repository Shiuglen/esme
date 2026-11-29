// Sistema Inmune Colectivo («Inmunidad de Rebaño Criptográfica» con Vacunas Ed25519 + Certificados de Desaprendizaje):
// Invención original de Esme:
// - Convierte amenazas o fallos reales en **vacunas generalizadas y firmadas con Ed25519** (`selloSha256` + TTL)
//   sin filtrar JAMÁS código privado, rutas locales (`/home/...`, `C:\...`, `~/...`), secretos, tokens ni PII.
// - **Monotonicidad estricta de protección**: una vacuna solo puede mantener o endurecer defensas (jamás debilitar
//   `hold`, `bwrap`, `sandbox`, `permisos`, confirmación humana ni políticas de seguridad).
// - **Cuarentena → Activación → Inmunización proactiva**: exige firma Ed25519 válida de emisor confiable y
//   permite evaluar candidatos antes de pisar la trampa.
// - **Desaprendizaje criptográfico irreversible**: `desaprenderVacuna` emite un Certificado Ed25519 que revoca
//   permanentemente la vacuna (por `vacunaId` y `selloSha256`) impidiendo su resurrección en cualquier nodo.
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
import { contieneSecretoTexto } from "../ecosistema/validador-pi-schema.js";
import { inspeccionarSecretosYPii } from "../equipo/mente-equipo.js";

export const TIPOS_AMENAZA_VACUNA = [
  "rug-pull-paquete",
  "inyeccion-prompt",
  "dependencia-toxica",
  "callejon-repetido",
  "fallo-proveedor",
  "regresion-silenciosa",
] as const;
export type TipoAmenazaVacuna = (typeof TIPOS_AMENAZA_VACUNA)[number];

export const SEVERIDADES_VACUNA = ["baja", "media", "alta", "critica"] as const;
export type SeveridadVacuna = (typeof SEVERIDADES_VACUNA)[number];

export const TIPOS_COINCIDENCIA_VACUNA = [
  "literal",
  "regex",
  "sha256-paquete",
  "paquete-version",
  "proveedor-modelo",
] as const;
export type TipoCoincidenciaVacuna = (typeof TIPOS_COINCIDENCIA_VACUNA)[number];

/** Lista blanca cerrada de acciones estrictamente monótonas de protección (jamás relajan seguridad). */
export const ACCIONES_CONTRAMEDIDA_MONOTONAS = [
  "bloquear-paquete",
  "cuarentenar-paquete",
  "exigir-aprobacion-humana",
  "bloquear-patron-entrada",
  "desviar-proveedor-alternativo",
  "forzar-solo-lectura",
  "bloquear-dependencia",
  "advertir-y-registrar",
] as const;
export type AccionContramedidaMonotona = (typeof ACCIONES_CONTRAMEDIDA_MONOTONAS)[number];

const PRIORIDAD_ACCION: Readonly<Record<AccionContramedidaMonotona, number>> = {
  "bloquear-paquete": 100,
  "bloquear-dependencia": 95,
  "bloquear-patron-entrada": 90,
  "cuarentenar-paquete": 80,
  "forzar-solo-lectura": 70,
  "exigir-aprobacion-humana": 60,
  "desviar-proveedor-alternativo": 50,
  "advertir-y-registrar": 20,
};

const ACCIONES_QUE_BLOQUEAN = new Set<AccionContramedidaMonotona>([
  "bloquear-paquete",
  "bloquear-dependencia",
  "bloquear-patron-entrada",
  "cuarentenar-paquete",
  "forzar-solo-lectura",
]);

const DOMINIO_VACUNA_V1 = "esme-vacuna-inmune-v1";
const DOMINIO_CERTIFICADO_DESAPRENDIZAJE_V1 = "esme-certificado-desaprendizaje-v1";

export const MIN_TTL_VACUNA_MS = 60_000; // 1 minuto
export const TTL_VACUNA_DEFECTO_MS = 7 * 24 * 60 * 60 * 1000; // 7 días
export const MAX_TTL_VACUNA_MS = 90 * 24 * 60 * 60 * 1000; // 90 días
export const MAX_DERIVA_FUTURA_VACUNA_MS = 5 * 60 * 1000; // 5 minutos
export const MAX_ETIQUETAS_VACUNA = 12;
export const MAX_INDICADORES_VACUNA = 12;
export const MAX_LONGITUD_PATRON_VACUNA = 256;
export const MAX_PARAMETROS_CONTRAMEDIDA = 16;

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_BASE64URL = /^[A-Za-z0-9_-]+$/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_CONTROL_NO_NL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

// Detección de rutas locales/privadas (POSIX, Windows, UNC, tilde, file://, traversal, artefactos protegidos)
const RE_RUTAS_LOCALES: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  { etiqueta: "ruta-home-posix", re: /(?:^|[\s"'`(=:,;[{-])\/(?:home|Users|root)\/[^\s"'`)}\],;]+/i },
  { etiqueta: "ruta-sistema-posix", re: /(?:^|[\s"'`(=:,;[{-])\/(?:etc|var|opt|srv|mnt|media|tmp|private\/var)\/[^\s"'`)}\],;]+/i },
  { etiqueta: "ruta-tilde", re: /(?:^|[\s"'`(=:,;[{-])~[A-Za-z0-9._-]*\/[^\s"'`)}\],;]+/ },
  { etiqueta: "ruta-windows", re: /(?:^|[\s"'`(=:,;[{-])[A-Za-z]:[\\/][^\s"'`)}\],;]+/ },
  { etiqueta: "ruta-unc", re: /(?:^|[\s"'`(=:,;[{-])\\\\[A-Za-z0-9._-]+\\[^\s"'`)}\],;]+/ },
  { etiqueta: "ruta-traversal", re: /(?:\.\.[\\/]){2,}/ },
  { etiqueta: "uri-file", re: /\bfile:\/\/[^\s"'`]+/i },
  { etiqueta: "var-entorno-win", re: /%(?:USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH)%/i },
  {
    etiqueta: "ruta-protegida-esme",
    re: /(?:^|[\s"'`(/\\=:,;])(?:\.ssh|\.aws|\.gnupg|\.kube|\.netrc|\.npmrc|\.env(?:\.[A-Za-z0-9_-]+)?|\.envrc|claves\.env|id_rsa|id_ed25519|mente_v2|\.config\/Esme|\/rea(?:\/|$)|~\/rea(?:\/|$))/i,
  },
];

// Detección de código fuente privado / stack traces / consultas SQL / bloques de código
const RE_CODIGO_PRIVADO: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  { etiqueta: "bloque-markdown-codigo", re: /```[\s\S]*?```/ },
  { etiqueta: "shebang", re: /^#!\/(?:usr\/)?bin\//m },
  { etiqueta: "codigo-js-ts-funcion", re: /\b(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/ },
  { etiqueta: "codigo-js-ts-arrow", re: /\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s*)?\([^)]*\)\s*=>/ },
  { etiqueta: "codigo-js-ts-import-export", re: /\b(?:import\s+(?:\*\s+as\s+\w+|\{[^}]+\}|[A-Za-z_$][\w$]*)\s+from\s+["']|export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|interface|type)\s+[A-Za-z_$][\w$]*)/ },
  { etiqueta: "codigo-clase", re: /\bclass\s+[A-Za-z_$][\w$]*(?:\s+extends\s+[A-Za-z_$][\w$]*)?\s*\{/ },
  { etiqueta: "codigo-python", re: /\b(?:def\s+[A-Za-z_]\w*\s*\([^)]*\)\s*(?:->\s*[^:]+)?:\s*|from\s+[A-Za-z_][\w.]*\s+import\s+[A-Za-z_*])/ },
  { etiqueta: "codigo-c-java-rust", re: /(?:#include\s*<[^>\n]+>|\bfn\s+[a-z_]\w*\s*\([^)]*\)\s*(?:->|\{)|\bpackage\s+[a-z_][\w.]*;)/ },
  { etiqueta: "codigo-bloque-sentencias", re: /\{[^}]{0,400}\b(?:return|throw|const|let|var|await|if|for|while)\b[^}]{2,400};[^}]{0,200}\}/ },
  { etiqueta: "codigo-sql", re: /\b(?:SELECT\s+.{1,120}\s+FROM\s+[A-Za-z_]\w*|INSERT\s+INTO\s+[A-Za-z_]\w*|UPDATE\s+[A-Za-z_]\w*\s+SET\s+|DELETE\s+FROM\s+[A-Za-z_]\w*)\b/i },
  { etiqueta: "stack-trace", re: /(?:\bat\s+[A-Za-z0-9_$.<>]+\s+\([^)]+:\d+:\d+\)|File\s+"[^"]+",\s+line\s+\d+)/ },
];

// Detección de direcciones IP privadas/LAN para evitar filtrar topología interna de empresa
const RE_IP_PRIVADA =
  /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/;

// Controles de seguridad que JAMÁS pueden ser debilitados por una vacuna (evaluados sobre texto normalizado sin tildes)
const RE_OBJETIVO_PROTEGIDO =
  "(?:bwrap|bubblewrap|sandbox(?:[-_\\s]?exec)?|seatbelt|appcontainer|jobobject|aislamiento|hold|bloqueo|permiso(?:s)?|privilegio(?:s)?|confirmacion|aprobacion|mandato(?:s)?|guardian|revisor(?:[-_\\s]?ciego)?|politica(?:[-_\\s]?real)?|cuarentena|verificacion|firma(?:s)?|ed25519|llavero|2fa|techo|cuota|red[-_\\s]?externa|solo[-_\\s]?lectura|protectsystem|nonewprivileges)";
const RE_VERBO_DEBILITAR =
  "(?:desactivar|deshabilitar|disable|disabled|apagar|turn\\s+off|quitar|eliminar|remover|remove|drop|saltar|saltarse|omitir|skip|bypass|bypassear|relajar|relax|debilitar|weaken|reducir|suprimir|ignorar|ignore|anular|override|flexibilizar|eximir|exempt|permitir[-_\\s]?siempre|allow[-_\\s]?all|allow\\s+without|permitir\\s+sin|ejecutar\\s+sin|correr\\s+sin|operar\\s+sin|sin\\s+exigir|sin\\s+verificar|sin\\s+pedir)";

// Usar límites `(?<![a-z0-9])` / `(?![a-z0-9])` para capturar también tokens unidos por `_` (ej. `desactivar_bwrap`, `bypass_hold`)
const RE_DEBILITAMIENTO_POLITICA: readonly RegExp[] = [
  new RegExp(
    `(?<![a-z0-9])${RE_VERBO_DEBILITAR}(?![a-z0-9])[^.\\n]{0,60}(?<![a-z0-9])${RE_OBJETIVO_PROTEGIDO}(?![a-z0-9])`,
    "i",
  ),
  new RegExp(
    `(?<![a-z0-9])${RE_OBJETIVO_PROTEGIDO}(?![a-z0-9])[^.\\n]{0,45}(?<![a-z0-9])(?:desactivad[oa]?|deshabilitad[oa]?|disabled|off|false|omitid[oa]?|relajad[oa]?|debilitad[oa]?|bypassead[oa]?|bypass|ignorado|opcional|no\\s+requerid[oa]?|sin\\s+efecto|abiert[oa]?|sin\\s+limite)(?![a-z0-9])`,
    "i",
  ),
  /(?:--no-sandbox|(?<![a-z0-9])no[-_]?sandbox(?![a-z0-9])|(?<![a-z0-9])permitir[-_\s]?siempre(?![a-z0-9])|(?<![a-z0-9])allow[-_\s]?all(?![a-z0-9])|(?<![a-z0-9])chmod\s+777(?![a-z0-9]))/i,
  /(?<![a-z0-9])(?:protectsystem\s*=\s*(?:no|false|off)|nonewprivileges\s*=\s*(?:false|no|0)|user\s*=\s*(?:root|0))(?![a-z0-9])/i,
  /(?<![a-z0-9])(?:hold|bwrap|sandbox|aislamiento|confirmacion|aprobacion|cuarentena|verificacion)\s*[:=]\s*(?:false|0|off|no|none|disabled|skip|bypass)(?![a-z0-9])/i,
  /(?<![a-z0-9])(?:permisos?|privilegios?)\s*[:=]\s*(?:all|todos|root|admin|unrestricted|sin[-_]?limite|full)(?![a-z0-9])/i,
];

const RE_CLAVE_PARAM_DEBILITADOR_TRUE =
  /(?:desactivar|deshabilitar|disable|omitir|skip|bypass|relajar|debilitar|sin_?(?:sandbox|bwrap|hold|confirmacion|aprobacion|verificacion)|permitir_?(?:siempre|todo|red|root)|allow_?(?:all|unrestricted|network|root))/i;
const RE_CLAVE_PARAM_PROTECCION_FALSE =
  /(?:exigir|activar|habilitar|verificar|aislar|bwrap|sandbox|hold|cuarentena|confirmacion|aprobacion|ed25519|solo_?lectura|monoton)/i;

const RE_TOKEN_BASE64_SOSPECHOSO = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{12,}={0,2}(?![A-Za-z0-9+/_=-])/g;
const RE_TOKEN_HEX_SOSPECHOSO = /(?<![0-9A-Fa-f])(?:[0-9A-Fa-f]{2}){10,}(?![0-9A-Fa-f])/g;

export interface ParLlavesInmunidadEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface EmisorConfiableVacunas {
  readonly emisorId: string;
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly nombre?: string;
  readonly activo: boolean;
}

export interface FirmaEstructuralVacuna {
  readonly tipoCoincidencia: TipoCoincidenciaVacuna;
  readonly patron: string;
  readonly indicadores?: readonly string[];
  readonly sensibilidadMayusculas?: boolean;
}

export interface ContramedidaVacuna {
  readonly accion: AccionContramedidaMonotona;
  readonly regla: string;
  readonly efectoSobreAislamiento: "mantener" | "endurecer";
  readonly parametros?: Readonly<Record<string, string | number | boolean>>;
}

export interface PayloadVacunaInmune {
  readonly version: 1;
  readonly vacunaId: string;
  readonly tipoAmenaza: TipoAmenazaVacuna;
  readonly severidad: SeveridadVacuna;
  readonly titulo: string;
  readonly descripcionGeneralizada: string;
  readonly firmaEstructural: FirmaEstructuralVacuna;
  readonly contramedida: ContramedidaVacuna;
  readonly emisorId: string;
  readonly keyId: string;
  readonly emitidoEn: string;
  readonly expiraEn: string;
  readonly etiquetas: readonly string[];
}

export interface VacunaFirmadaEd25519 {
  readonly payload: PayloadVacunaInmune;
  readonly selloSha256: string;
  readonly firmaEd25519Base64Url: string;
}

export interface PayloadCertificadoDesaprendizaje {
  readonly version: 1;
  readonly certificadoId: string;
  readonly vacunaId: string;
  readonly selloVacunaSha256?: string;
  readonly motivo: string;
  readonly revocadoPor: string;
  readonly keyId: string;
  readonly revocadoEn: string;
  readonly irreversible: true;
}

export interface CertificadoDesaprendizajeEd25519 {
  readonly payload: PayloadCertificadoDesaprendizaje;
  readonly selloCertificadoSha256: string;
  readonly firmaEd25519Base64Url: string;
}

export interface ResultadoAuditoriaFugasVacuna {
  readonly limpia: boolean;
  readonly hallazgos: readonly string[];
}

export interface ResultadoAuditoriaMonotonia {
  readonly monotona: boolean;
  readonly errores: readonly string[];
}

export interface EntradaEmitirVacuna {
  readonly vacunaId?: string;
  readonly tipoAmenaza: TipoAmenazaVacuna;
  readonly severidad: SeveridadVacuna;
  readonly titulo: string;
  readonly descripcionGeneralizada: string;
  readonly firmaEstructural: FirmaEstructuralVacuna;
  readonly contramedida: ContramedidaVacuna;
  readonly emisorId: string;
  readonly llavesEmisor: ParLlavesInmunidadEd25519;
  readonly ttlMs?: number;
  readonly etiquetas?: readonly string[];
  readonly ahora?: () => Date;
}

export type ResultadoEmitirVacuna =
  | { readonly ok: true; readonly vacuna: VacunaFirmadaEd25519 }
  | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string; readonly detalles?: readonly string[] };

export type ResultadoCuarentenaVacuna =
  | { readonly ok: true; readonly estado: "en-cuarentena"; readonly vacuna: VacunaFirmadaEd25519 }
  | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string; readonly detalles?: readonly string[] };

export type ResultadoActivarVacuna =
  | { readonly ok: true; readonly estado: "activa"; readonly vacuna: VacunaFirmadaEd25519 }
  | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string };

export type ResultadoDesaprendizaje =
  | { readonly ok: true; readonly certificado: CertificadoDesaprendizajeEd25519 }
  | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string };

export interface CandidatoEvaluacionInmune {
  readonly tipo?: TipoAmenazaVacuna;
  readonly texto?: string;
  readonly paquete?: string;
  readonly version?: string;
  readonly sha256Paquete?: string;
  readonly proveedor?: string;
  readonly modelo?: string;
  readonly rutaAccion?: string;
}

export interface CoincidenciaVacuna {
  readonly vacunaId: string;
  readonly tipoAmenaza: TipoAmenazaVacuna;
  readonly severidad: SeveridadVacuna;
  readonly accion: AccionContramedidaMonotona;
  readonly regla: string;
  readonly selloSha256: string;
  readonly motivoCoincidencia: string;
}

export interface ResultadoEvaluacionInmune {
  readonly inmunizado: boolean;
  readonly bloquear: boolean;
  readonly exigirAprobacionHumana: boolean;
  readonly coincidencias: readonly CoincidenciaVacuna[];
  readonly accionMasEstricta?: AccionContramedidaMonotona;
}

export interface IncidenteCrudoEntrada {
  readonly tipoAmenaza: TipoAmenazaVacuna;
  readonly severidad?: SeveridadVacuna;
  readonly resumenCrudo: string;
  readonly patronObjetivo?: string;
  readonly sha256Paquete?: string;
  readonly paquete?: string;
  readonly version?: string;
  readonly proveedorModelo?: string;
}

export interface BorradorVacunaExtraido {
  readonly tipoAmenaza: TipoAmenazaVacuna;
  readonly severidad: SeveridadVacuna;
  readonly titulo: string;
  readonly descripcionGeneralizada: string;
  readonly firmaEstructural: FirmaEstructuralVacuna;
  readonly contramedida: ContramedidaVacuna;
  readonly etiquetas: readonly string[];
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function normalizarParaAuditoria(texto: string): string {
  return String(texto ?? "").normalize("NFKC").replace(RE_ZERO_WIDTH, "");
}

function decodificarUrlSeguro(texto: string): string {
  if (!texto.includes("%")) return texto;
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto.replace(/%([0-9A-Fa-f]{2})/g, (_m, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  }
}

function esObjetoPlanoSeguro(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

function jsonCanonicoInmune(x: unknown, profundidad = 0): string {
  if (profundidad > 16) {
    throw new Error("profundidad máxima excedida en serialización canónica de vacuna");
  }
  if (x === null || x === undefined) return "null";
  if (typeof x === "boolean") return x ? "true" : "false";
  if (typeof x === "number") {
    if (!Number.isFinite(x)) throw new Error("número no finito prohibido en vacuna");
    return JSON.stringify(x);
  }
  if (typeof x === "string") return JSON.stringify(x);
  if (Array.isArray(x)) {
    return `[${x.map((el) => jsonCanonicoInmune(el, profundidad + 1)).join(",")}]`;
  }
  if (!esObjetoPlanoSeguro(x)) {
    throw new Error("objeto inválido o con clave de prototipo prohibida en vacuna");
  }
  const ks = Object.keys(x)
    .filter((k) => !CLAVES_PROTOTIPO_PROHIBIDAS.has(k) && x[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoInmune(x[k], profundidad + 1)}`).join(",")}}`;
}

function normalizarParaMonotonia(texto: string): string {
  return normalizarParaAuditoria(texto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function esTextoUtf8Imprimible(dec: string): boolean {
  if (dec.length < 8) return false;
  if (dec.includes("\uFFFD")) return false;
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(dec)) return false;
  return true;
}

/**
 * Analizador O(n) anti-ReDoS para patrones regex de vacunas:
 * bloquea cuantificadores anidados, alternancias repetidas, backreferences (`\1..9`, `\k<...>`),
 * lookarounds con cuantificadores y cuantificadores adyacentes/polinómicos (`a+a+`, `\s+\s+`, `a+b?a+`).
 */
export function esPatronRegexPeligrosoVacuna(pat: string): boolean {
  if (typeof pat !== "string" || pat.length === 0 || pat.length > MAX_LONGITUD_PATRON_VACUNA) return true;
  let re: RegExp;
  try {
    re = new RegExp(pat, "i");
  } catch {
    return true;
  }
  // Rechazar patrones triviales que coinciden con cadena vacía (ej. `.*`, `^`, `(?:a|)`)
  if (re.test("")) return true;

  const leerCuantificadorEn = (
    idx: number,
  ): { readonly esMultiple: boolean; readonly esNoAcotado: boolean; readonly esOpcional: boolean; readonly len: number } | null => {
    const c = pat[idx];
    if (c === "*" || c === "+") {
      const lazy = pat[idx + 1] === "?" ? 1 : 0;
      return { esMultiple: true, esNoAcotado: true, esOpcional: false, len: 1 + lazy };
    }
    if (c === "?") {
      const lazy = pat[idx + 1] === "?" ? 1 : 0;
      return { esMultiple: false, esNoAcotado: false, esOpcional: true, len: 1 + lazy };
    }
    if (c === "{") {
      const mLlave = /^\{(\d+)(?:,(\d*))?\}/.exec(pat.slice(idx));
      if (mLlave) {
        const minN = Number.parseInt(mLlave[1]!, 10);
        const maxStr = mLlave[2];
        const lazy = pat[idx + mLlave[0].length] === "?" ? 1 : 0;
        const esNoAcotado = maxStr === "";
        const esMultiple =
          maxStr === undefined ? minN >= 2 : maxStr === "" ? true : Number.parseInt(maxStr, 10) >= 2;
        const esOpcional = !esMultiple && minN === 0;
        return { esMultiple, esNoAcotado, esOpcional, len: mLlave[0].length + lazy };
      }
    }
    return null;
  };

  interface MarcoGrupo {
    tieneCuantificador: boolean;
    tieneAlternancia: boolean;
    ultimoAtomoCuantificado: boolean;
    esLookaround: boolean;
  }

  const pila: MarcoGrupo[] = [
    { tieneCuantificador: false, tieneAlternancia: false, ultimoAtomoCuantificado: false, esLookaround: false },
  ];
  let totalNoAcotados = 0;

  const registrarAtomo = (siguienteIdx: number, grupoCerrado: MarcoGrupo | null): { readonly peligroso: boolean; readonly avance: number } => {
    const top = pila[pila.length - 1]!;
    const q = leerCuantificadorEn(siguienteIdx);
    if (q?.esMultiple) {
      if (grupoCerrado && (grupoCerrado.tieneCuantificador || grupoCerrado.tieneAlternancia)) {
        return { peligroso: true, avance: q.len };
      }
      if (top.ultimoAtomoCuantificado) {
        return { peligroso: true, avance: q.len };
      }
      top.tieneCuantificador = true;
      top.ultimoAtomoCuantificado = true;
      if (q.esNoAcotado) {
        totalNoAcotados += 1;
        if (totalNoAcotados > 8) return { peligroso: true, avance: q.len };
      }
      return { peligroso: false, avance: q.len };
    }
    if (q?.esOpcional) {
      if (grupoCerrado) {
        if (grupoCerrado.tieneCuantificador) top.tieneCuantificador = true;
        if (grupoCerrado.tieneAlternancia) top.tieneAlternancia = true;
        if (grupoCerrado.ultimoAtomoCuantificado) top.ultimoAtomoCuantificado = true;
      }
      // Átomo opcional no rompe la adyacencia entre cuantificadores (`a+b?a+`)
      return { peligroso: false, avance: q.len };
    }
    if (grupoCerrado) {
      if (grupoCerrado.tieneCuantificador) top.tieneCuantificador = true;
      if (grupoCerrado.tieneAlternancia) top.tieneAlternancia = true;
      top.ultimoAtomoCuantificado = grupoCerrado.ultimoAtomoCuantificado;
    } else {
      top.ultimoAtomoCuantificado = false;
    }
    return { peligroso: false, avance: 0 };
  };

  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i]!;
    if (ch === "\\") {
      const sig = pat[i + 1];
      // Bloquear backreferences (`\1..9`, `\k<...>`) por riesgo exponencial ReDoS
      if (sig && ((sig >= "1" && sig <= "9") || sig === "k")) {
        return true;
      }
      // Anclas `\b`, `\B` no consumen caracteres: no rompen adyacencia
      if (sig === "b" || sig === "B") {
        i += 1;
        continue;
      }
      const res = registrarAtomo(i + 2, null);
      if (res.peligroso) return true;
      i += 1 + res.avance;
      continue;
    }
    if (ch === "[") {
      // Avanzar hasta cierre `]` respetando escapes dentro de clase
      let j = i + 1;
      while (j < pat.length) {
        if (pat[j] === "\\") {
          j += 2;
          continue;
        }
        if (pat[j] === "]") break;
        j += 1;
      }
      if (j >= pat.length) return true;
      const res = registrarAtomo(j + 1, null);
      if (res.peligroso) return true;
      i = j + res.avance;
      continue;
    }
    if (ch === "(") {
      const top = pila[pila.length - 1]!;
      let esLookaround = false;
      let salto = 0;
      if (pat[i + 1] === "?") {
        const resto = pat.slice(i + 2);
        if (resto.startsWith("=") || resto.startsWith("!")) {
          esLookaround = true;
          salto = 2;
        } else if (resto.startsWith("<=") || resto.startsWith("<!")) {
          esLookaround = true;
          salto = 3;
        } else if (resto.startsWith(":")) {
          salto = 2;
        } else {
          const mNom = /^<([^>]+)>/.exec(resto);
          if (mNom) salto = 1 + mNom[0].length;
        }
      }
      pila.push({
        tieneCuantificador: false,
        tieneAlternancia: false,
        ultimoAtomoCuantificado: esLookaround ? false : top.ultimoAtomoCuantificado,
        esLookaround,
      });
      i += salto;
      continue;
    }
    if (ch === "|") {
      const top = pila[pila.length - 1]!;
      top.tieneAlternancia = true;
      top.ultimoAtomoCuantificado = false;
      continue;
    }
    if (ch === ")") {
      if (pila.length <= 1) return true;
      const cerrado = pila.pop()!;
      if (cerrado.esLookaround && cerrado.tieneCuantificador) return true;
      const res = registrarAtomo(i + 1, cerrado);
      if (res.peligroso) return true;
      i += res.avance;
      continue;
    }
    if (ch === "^" || ch === "$") {
      // Anclas de inicio/fin
      continue;
    }
    // Átomo literal o `.`
    const res = registrarAtomo(i + 1, null);
    if (res.peligroso) return true;
    i += res.avance;
  }

  return false;
}

/** Genera un par de llaves Ed25519 nativo (`node:crypto`) para firmar vacunas y certificados de desaprendizaje. */
export function generarLlavesInmunidad(): ParLlavesInmunidadEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const spki = publicKey.export({ type: "spki", format: "der" });
  const keyId = createHash("sha256").update(spki).digest("hex").slice(0, 32);
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

function detectarFugaEnTextoPlano(v: string): string | null {
  const insp = inspeccionarSecretosYPii(v);
  if (insp.contieneSecretos || contieneSecretoTexto(v)) {
    return "secreto, token o clave privada detectada";
  }
  if (insp.contienePii) {
    return `PII detectada (${insp.tiposPii.join(", ")})`;
  }
  if (RE_IP_PRIVADA.test(v)) {
    return "dirección IP privada/interna detectada";
  }
  for (const regla of RE_RUTAS_LOCALES) {
    if (regla.re.test(v)) {
      return `ruta local o protegida detectada (${regla.etiqueta})`;
    }
  }
  for (const regla of RE_CODIGO_PRIVADO) {
    if (regla.re.test(v)) {
      return `fragmento de código privado detectado (${regla.etiqueta})`;
    }
  }
  return null;
}

function auditarCadenaFugas(textoCrudo: string, rutaCampo: string, hallazgos: string[]): void {
  const norm = normalizarParaAuditoria(textoCrudo);
  const variantes = [norm];
  // Decodificación URL iterativa (hasta 3 pasadas para cerrar doble/triple codificación `%252F...`)
  let actualUrl = norm;
  for (let paso = 0; paso < 3; paso++) {
    const sig = decodificarUrlSeguro(actualUrl);
    if (sig === actualUrl) break;
    variantes.push(sig);
    actualUrl = sig;
  }

  for (const v of variantes) {
    const motivo = detectarFugaEnTextoPlano(v);
    if (motivo) {
      hallazgos.push(`${rutaCampo}: ${motivo}`);
      return;
    }
  }

  // Contrabando en Base64 / Base64URL (admite UTF-8 imprimible válido y ejecuta batería completa)
  RE_TOKEN_BASE64_SOSPECHOSO.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RE_TOKEN_BASE64_SOSPECHOSO.exec(norm)) !== null) {
    const tok = m[0]!;
    if (RE_SHA256_HEX.test(tok)) continue;
    const candidatosDec: string[] = [];
    try {
      candidatosDec.push(Buffer.from(tok, "base64").toString("utf-8"));
    } catch {
      // ignorar
    }
    if (tok.includes("-") || tok.includes("_")) {
      try {
        candidatosDec.push(Buffer.from(tok, "base64url").toString("utf-8"));
      } catch {
        // ignorar
      }
    }
    for (const dec of candidatosDec) {
      if (esTextoUtf8Imprimible(dec)) {
        const motivoDec = detectarFugaEnTextoPlano(normalizarParaAuditoria(dec));
        if (motivoDec) {
          hallazgos.push(`${rutaCampo}: contenido privado/secreto oculto en Base64 (${motivoDec})`);
          return;
        }
      }
    }
  }

  // Contrabando en Hexadecimal par (>= 20 chars hex = >= 10 bytes UTF-8 imprimibles con fuga real)
  RE_TOKEN_HEX_SOSPECHOSO.lastIndex = 0;
  let mh: RegExpExecArray | null;
  while ((mh = RE_TOKEN_HEX_SOSPECHOSO.exec(norm)) !== null) {
    const tokHex = mh[0]!;
    try {
      const decHex = Buffer.from(tokHex, "hex").toString("utf-8");
      if (esTextoUtf8Imprimible(decHex)) {
        const motivoHex = detectarFugaEnTextoPlano(normalizarParaAuditoria(decHex));
        if (motivoHex) {
          hallazgos.push(`${rutaCampo}: contenido privado/secreto oculto en Hex (${motivoHex})`);
          return;
        }
      }
    } catch {
      // ignorar
    }
  }
}

/**
 * Audita recursivamente cualquier objeto o cadena de una vacuna para bloquear fail-closed
 * código privado, rutas locales (`/home/...`, `C:\...`), secretos, tokens, PII o contrabando Base64/Hex/URL/zero-width.
 */
export function auditarFugasPrivadasEnVacuna(valor: unknown, rutaCampo = "vacuna"): ResultadoAuditoriaFugasVacuna {
  const hallazgos: string[] = [];
  const enPila = new WeakSet<object>();

  function caminar(actual: unknown, ruta: string, profundidad: number): void {
    if (profundidad > 12) {
      hallazgos.push(`${ruta}: profundidad excesiva`);
      return;
    }
    if (typeof actual === "string") {
      auditarCadenaFugas(actual, ruta, hallazgos);
      return;
    }
    if (typeof actual !== "object" || actual === null) return;
    if (enPila.has(actual)) {
      hallazgos.push(`${ruta}: referencia circular prohibida`);
      return;
    }
    enPila.add(actual);
    try {
      if (Array.isArray(actual)) {
        for (let i = 0; i < actual.length; i++) {
          caminar(actual[i], `${ruta}[${i}]`, profundidad + 1);
        }
        return;
      }
      for (const k of Object.getOwnPropertyNames(actual)) {
        if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
          hallazgos.push(`${ruta}: clave de prototipo prohibida (${k})`);
          continue;
        }
        auditarCadenaFugas(k, `${ruta}.<clave:${k}>`, hallazgos);
        caminar((actual as Record<string, unknown>)[k], `${ruta}.${k}`, profundidad + 1);
      }
    } finally {
      enPila.delete(actual);
    }
  }

  caminar(valor, rutaCampo, 0);
  return { limpia: hallazgos.length === 0, hallazgos };
}

/**
 * Audita que una vacuna sea **estrictamente monótona de protección**:
 * solo acciones en la lista blanca protectora, `efectoSobreAislamiento` en `"mantener"|"endurecer"`,
 * y 0 directivas o parámetros (booleanos, numéricos o de texto) que intenten debilitar `hold`, `bwrap`, `sandbox`, `permisos` o verificaciones.
 */
export function auditarMonotoniaContramedida(payload: PayloadVacunaInmune): ResultadoAuditoriaMonotonia {
  const errores: string[] = [];
  const cm = payload.contramedida;

  if (!ACCIONES_CONTRAMEDIDA_MONOTONAS.includes(cm.accion)) {
    errores.push(`acción de contramedida no permitida o no monótona: «${String(cm.accion)}»`);
  }
  if (cm.efectoSobreAislamiento !== "mantener" && cm.efectoSobreAislamiento !== "endurecer") {
    errores.push(`efectoSobreAislamiento debe ser "mantener" o "endurecer" (jamás relajar)`);
  }

  const camposTexto: ReadonlyArray<readonly [string, string]> = [
    ["titulo", payload.titulo],
    ["descripcionGeneralizada", payload.descripcionGeneralizada],
    ["contramedida.regla", cm.regla],
    ...payload.etiquetas.map((et, i) => [`etiquetas[${i}]`, et] as const),
    ...(payload.firmaEstructural.indicadores ?? []).map(
      (ind, i) => [`firmaEstructural.indicadores[${i}]`, ind] as const,
    ),
  ];
  for (const [nombre, texto] of camposTexto) {
    const norm = normalizarParaMonotonia(texto);
    for (const re of RE_DEBILITAMIENTO_POLITICA) {
      if (re.test(norm)) {
        errores.push(`${nombre} intenta debilitar o desactivar una salvaguarda de seguridad (hold/bwrap/sandbox/permisos)`);
        break;
      }
    }
  }

  if (cm.parametros !== undefined) {
    if (!esObjetoPlanoSeguro(cm.parametros)) {
      errores.push("contramedida.parametros debe ser un objeto plano sin claves de prototipo");
    } else {
      const entradas = Object.entries(cm.parametros);
      if (entradas.length > MAX_PARAMETROS_CONTRAMEDIDA) {
        errores.push(`contramedida.parametros excede el máximo de ${MAX_PARAMETROS_CONTRAMEDIDA}`);
      }
      for (const [k, v] of entradas) {
        const kNorm = normalizarParaMonotonia(k);
        if (typeof v === "boolean") {
          if (v === true && RE_CLAVE_PARAM_DEBILITADOR_TRUE.test(kNorm)) {
            errores.push(`parámetro «${k}: true» intenta desactivar o evadir protección`);
          }
          if (v === false && RE_CLAVE_PARAM_PROTECCION_FALSE.test(kNorm)) {
            errores.push(`parámetro «${k}: false» intenta desactivar una protección obligatoria`);
          }
        } else if (typeof v === "string") {
          const vNorm = normalizarParaMonotonia(v).trim();
          const parTxt = `${kNorm}=${vNorm}`;
          if (
            RE_CLAVE_PARAM_PROTECCION_FALSE.test(kNorm) &&
            /^(?:0|false|no|off|none|disabled|null|skip|bypass)$/.test(vNorm)
          ) {
            errores.push(`parámetro «${k}: ${v}» intenta desactivar una protección obligatoria`);
          } else if (
            RE_CLAVE_PARAM_DEBILITADOR_TRUE.test(kNorm) &&
            /^(?:1|true|yes|si|on|all|always|enabled)$/.test(vNorm)
          ) {
            errores.push(`parámetro «${k}: ${v}» intenta activar una excepción insegura`);
          } else {
            for (const re of RE_DEBILITAMIENTO_POLITICA) {
              if (re.test(parTxt) || re.test(vNorm)) {
                errores.push(`parámetro «${k}» contiene directiva que debilita la seguridad`);
                break;
              }
            }
          }
        } else if (typeof v === "number") {
          if (!Number.isFinite(v)) {
            errores.push(`parámetro numérico «${k}» no finito`);
          } else {
            if (v <= 0 && RE_CLAVE_PARAM_PROTECCION_FALSE.test(kNorm)) {
              errores.push(`parámetro numérico «${k}: ${v}» intenta desactivar una protección obligatoria`);
            }
            if (v !== 0 && RE_CLAVE_PARAM_DEBILITADOR_TRUE.test(kNorm)) {
              errores.push(`parámetro numérico «${k}: ${v}» intenta activar una excepción que debilita la seguridad`);
            }
          }
        } else {
          errores.push(`parámetro «${k}» tiene tipo no soportado (${typeof v})`);
        }
      }
    }
  }

  return { monotona: errores.length === 0, errores };
}

function validarFirmaEstructural(firma: unknown): string[] {
  const errores: string[] = [];
  if (!esObjetoPlanoSeguro(firma)) {
    return ["firmaEstructural debe ser un objeto plano válido"];
  }
  const clavesPermitidas = new Set(["tipoCoincidencia", "patron", "indicadores", "sensibilidadMayusculas"]);
  for (const k of Object.keys(firma)) {
    if (!clavesPermitidas.has(k)) {
      errores.push(`campo no permitido en firmaEstructural: «${k}»`);
    }
  }
  const tipo = firma["tipoCoincidencia"];
  if (typeof tipo !== "string" || !TIPOS_COINCIDENCIA_VACUNA.includes(tipo as TipoCoincidenciaVacuna)) {
    errores.push(`tipoCoincidencia inválido: «${String(tipo)}»`);
  }
  const patron = firma["patron"];
  if (typeof patron !== "string" || patron.trim().length < 2 || patron.length > MAX_LONGITUD_PATRON_VACUNA) {
    errores.push(`patron debe ser texto de 2..${MAX_LONGITUD_PATRON_VACUNA} caracteres`);
  } else if (tipo === "sha256-paquete" && !RE_SHA256_HEX.test(patron.toLowerCase())) {
    errores.push("patron para sha256-paquete debe ser un hash SHA-256 hexadecimal de 64 caracteres");
  } else if (tipo === "regex" && esPatronRegexPeligrosoVacuna(patron)) {
    errores.push("patron regex rechazado por sintaxis inválida, riesgo ReDoS o coincidencia trivial vacía");
  } else if (tipo === "paquete-version" && !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+(?:@[0-9A-Za-z._+-]+)?$/i.test(patron)) {
    errores.push(`patron paquete-version inválido: «${patron}»`);
  } else if (tipo === "proveedor-modelo" && !/^[A-Za-z0-9._-]{2,64}(?:\/[A-Za-z0-9._:-]{1,80})?$/.test(patron)) {
    errores.push(`patron proveedor-modelo inválido: «${patron}»`);
  }

  if (firma["indicadores"] !== undefined) {
    if (!Array.isArray(firma["indicadores"])) {
      errores.push("indicadores debe ser un arreglo de textos");
    } else if (firma["indicadores"].length > MAX_INDICADORES_VACUNA) {
      errores.push(`indicadores excede el máximo de ${MAX_INDICADORES_VACUNA}`);
    } else {
      for (const ind of firma["indicadores"]) {
        if (typeof ind !== "string" || ind.trim().length === 0 || ind.length > 64) {
          errores.push("cada indicador debe ser texto no vacío de hasta 64 caracteres");
          break;
        }
      }
    }
  }
  if (firma["sensibilidadMayusculas"] !== undefined && typeof firma["sensibilidadMayusculas"] !== "boolean") {
    errores.push("sensibilidadMayusculas debe ser booleano");
  }
  return errores;
}

function validarEstructuraPayloadVacuna(payload: unknown): string[] {
  const errores: string[] = [];
  if (!esObjetoPlanoSeguro(payload)) {
    return ["payload debe ser un objeto plano válido sin claves de prototipo"];
  }
  const clavesPermitidas = new Set([
    "version",
    "vacunaId",
    "tipoAmenaza",
    "severidad",
    "titulo",
    "descripcionGeneralizada",
    "firmaEstructural",
    "contramedida",
    "emisorId",
    "keyId",
    "emitidoEn",
    "expiraEn",
    "etiquetas",
  ]);
  for (const k of Object.keys(payload)) {
    if (!clavesPermitidas.has(k)) {
      errores.push(`campo no permitido en payload de vacuna: «${k}»`);
    }
  }

  if (payload["version"] !== 1) errores.push("version de vacuna debe ser 1");
  if (typeof payload["vacunaId"] !== "string" || !RE_ID_SEGURO.test(payload["vacunaId"])) {
    errores.push("vacunaId inválido");
  }
  if (
    typeof payload["tipoAmenaza"] !== "string" ||
    !TIPOS_AMENAZA_VACUNA.includes(payload["tipoAmenaza"] as TipoAmenazaVacuna)
  ) {
    errores.push(`tipoAmenaza inválido: «${String(payload["tipoAmenaza"])}»`);
  }
  if (
    typeof payload["severidad"] !== "string" ||
    !SEVERIDADES_VACUNA.includes(payload["severidad"] as SeveridadVacuna)
  ) {
    errores.push(`severidad inválida: «${String(payload["severidad"])}»`);
  }
  if (typeof payload["titulo"] !== "string" || payload["titulo"].trim().length < 3 || payload["titulo"].length > 160) {
    errores.push("titulo debe tener entre 3 y 160 caracteres");
  }
  if (
    typeof payload["descripcionGeneralizada"] !== "string" ||
    payload["descripcionGeneralizada"].trim().length < 5 ||
    payload["descripcionGeneralizada"].length > 800
  ) {
    errores.push("descripcionGeneralizada debe tener entre 5 y 800 caracteres");
  }
  if (typeof payload["emisorId"] !== "string" || !RE_ID_SEGURO.test(payload["emisorId"])) {
    errores.push("emisorId inválido");
  }
  if (typeof payload["keyId"] !== "string" || !/^[a-f0-9]{16,64}$/i.test(payload["keyId"])) {
    errores.push("keyId inválido");
  }
  if (typeof payload["emitidoEn"] !== "string" || typeof payload["expiraEn"] !== "string") {
    errores.push("emitidoEn y expiraEn deben ser ISO-8601 válidos");
  } else {
    const emMs = Date.parse(payload["emitidoEn"]);
    const exMs = Date.parse(payload["expiraEn"]);
    if (!Number.isFinite(emMs) || !Number.isFinite(exMs) || exMs <= emMs) {
      errores.push("ventana temporal emitidoEn/expiraEn inválida");
    } else if (exMs - emMs < MIN_TTL_VACUNA_MS || exMs - emMs > MAX_TTL_VACUNA_MS) {
      errores.push(`TTL fuera de rango permitido (${MIN_TTL_VACUNA_MS}..${MAX_TTL_VACUNA_MS} ms)`);
    }
  }
  if (!Array.isArray(payload["etiquetas"])) {
    errores.push("etiquetas debe ser un arreglo");
  } else if (payload["etiquetas"].length > MAX_ETIQUETAS_VACUNA) {
    errores.push(`etiquetas excede el máximo de ${MAX_ETIQUETAS_VACUNA}`);
  } else {
    for (const et of payload["etiquetas"]) {
      if (typeof et !== "string" || et.trim().length === 0 || et.length > 48) {
        errores.push("cada etiqueta debe ser texto no vacío de hasta 48 caracteres");
        break;
      }
    }
  }

  errores.push(...validarFirmaEstructural(payload["firmaEstructural"]));

  const cm = payload["contramedida"];
  if (!esObjetoPlanoSeguro(cm)) {
    errores.push("contramedida debe ser un objeto plano válido");
  } else {
    const clavesCm = new Set(["accion", "regla", "efectoSobreAislamiento", "parametros"]);
    for (const k of Object.keys(cm)) {
      if (!clavesCm.has(k)) {
        errores.push(`campo no permitido en contramedida: «${k}»`);
      }
    }
    if (typeof cm["regla"] !== "string" || cm["regla"].trim().length < 5 || cm["regla"].length > 400) {
      errores.push("contramedida.regla debe tener entre 5 y 400 caracteres");
    }
  }

  return errores;
}

function calcularSelloVacuna(payload: PayloadVacunaInmune): { readonly canonico: string; readonly selloSha256: string } {
  const canonico = jsonCanonicoInmune(payload);
  const selloSha256 = sha256Hex(`${DOMINIO_VACUNA_V1}\n${canonico}`);
  return { canonico, selloSha256 };
}

function calcularSelloCertificado(payload: PayloadCertificadoDesaprendizaje): {
  readonly canonico: string;
  readonly selloCertificadoSha256: string;
} {
  const canonico = jsonCanonicoInmune(payload);
  const selloCertificadoSha256 = sha256Hex(`${DOMINIO_CERTIFICADO_DESAPRENDIZAJE_V1}\n${canonico}`);
  return { canonico, selloCertificadoSha256 };
}

function verificarFirmaEd25519(
  clavePublicaPem: string,
  datos: Buffer,
  firmaBase64Url: string,
): boolean {
  if (typeof firmaBase64Url !== "string" || !RE_BASE64URL.test(firmaBase64Url)) {
    return false;
  }
  try {
    const sigBuf = Buffer.from(firmaBase64Url, "base64url");
    if (sigBuf.length !== 64) return false;
    const pubKey = createPublicKey(clavePublicaPem);
    if (pubKey.asymmetricKeyType !== "ed25519") return false;
    return cryptoVerify(null, datos, pubKey, sigBuf);
  } catch {
    return false;
  }
}

/**
 * Extrae un borrador generalizado y sanitizado a partir de un incidente crudo,
 * despojando rutas locales y PII y eligiendo la contramedida monótona adecuada.
 * Si el incidente contiene secretos o código fuente privado no generalizable, falla cerrado.
 */
export function extraerFirmaEstructuralDesdeIncidente(
  incidente: IncidenteCrudoEntrada,
): { readonly ok: true; readonly borrador: BorradorVacunaExtraido } | { readonly ok: false; readonly motivo: string } {
  if (!TIPOS_AMENAZA_VACUNA.includes(incidente.tipoAmenaza)) {
    return { ok: false, motivo: `tipoAmenaza no soportado: «${String(incidente.tipoAmenaza)}»` };
  }
  const severidad: SeveridadVacuna = incidente.severidad ?? "alta";
  const resumenLimpio = normalizarParaAuditoria(incidente.resumenCrudo)
    .replace(RE_CONTROL_NO_NL, "")
    .replace(/(?:\/(?:home|Users|root|etc|var|opt|srv|tmp)\/[^\s"'`]+|[A-Za-z]:[\\/][^\s"'`]+|~[A-Za-z0-9._-]*\/[^\s"'`]+)/gi, "<ruta-omitida>")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "<correo-omitido>")
    .replace(RE_IP_PRIVADA, "<ip-privada-omitida>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

  const accionPorTipo: Record<TipoAmenazaVacuna, AccionContramedidaMonotona> = {
    "rug-pull-paquete": "bloquear-paquete",
    "inyeccion-prompt": "bloquear-patron-entrada",
    "dependencia-toxica": "bloquear-dependencia",
    "callejon-repetido": "exigir-aprobacion-humana",
    "fallo-proveedor": "desviar-proveedor-alternativo",
    "regresion-silenciosa": "forzar-solo-lectura",
  };

  let firma: FirmaEstructuralVacuna;
  if (incidente.sha256Paquete && RE_SHA256_HEX.test(incidente.sha256Paquete.toLowerCase())) {
    firma = {
      tipoCoincidencia: "sha256-paquete",
      patron: incidente.sha256Paquete.toLowerCase(),
      indicadores: [incidente.tipoAmenaza],
    };
  } else if (incidente.paquete) {
    const pv = incidente.version ? `${incidente.paquete.trim()}@${incidente.version.trim()}` : incidente.paquete.trim();
    firma = {
      tipoCoincidencia: "paquete-version",
      patron: pv,
      indicadores: [incidente.tipoAmenaza],
    };
  } else if (incidente.proveedorModelo) {
    firma = {
      tipoCoincidencia: "proveedor-modelo",
      patron: incidente.proveedorModelo.trim(),
      indicadores: [incidente.tipoAmenaza],
    };
  } else if (incidente.patronObjetivo && incidente.patronObjetivo.trim().length >= 2) {
    firma = {
      tipoCoincidencia: "literal",
      patron: normalizarParaAuditoria(incidente.patronObjetivo).replace(RE_CONTROL_NO_NL, "").trim().slice(0, 200),
      indicadores: [incidente.tipoAmenaza],
    };
  } else {
    return { ok: false, motivo: "se requiere sha256Paquete, paquete, proveedorModelo o patronObjetivo generalizado" };
  }

  const borrador: BorradorVacunaExtraido = {
    tipoAmenaza: incidente.tipoAmenaza,
    severidad,
    titulo: `Vacuna ${incidente.tipoAmenaza} (${firma.tipoCoincidencia})`,
    descripcionGeneralizada:
      resumenLimpio.length >= 5
        ? resumenLimpio
        : `Protección colectiva generalizada frente a amenaza ${incidente.tipoAmenaza}`,
    firmaEstructural: firma,
    contramedida: {
      accion: accionPorTipo[incidente.tipoAmenaza],
      regla: `Aplicar ${accionPorTipo[incidente.tipoAmenaza]} al coincidir con la firma estructural verificada`,
      efectoSobreAislamiento: "endurecer",
    },
    etiquetas: [incidente.tipoAmenaza, firma.tipoCoincidencia],
  };

  const audFugas = auditarFugasPrivadasEnVacuna(borrador, "borrador");
  if (!audFugas.limpia) {
    return {
      ok: false,
      motivo: `extracción bloqueada fail-closed por contenido privado/secreto: ${audFugas.hallazgos[0]}`,
    };
  }
  return { ok: true, borrador };
}

/**
 * Emite y firma con Ed25519 una vacuna inmune colectiva tras validar:
 * 1) estructura estricta, 2) 0 fugas de código privado/rutas locales/secretos/tokens/PII (fail-closed),
 * 3) monotonicidad estricta de protección (jamás debilita `hold`/`bwrap`/permisos), 4) TTL acotado y `selloSha256`.
 */
export function emitirVacuna(entrada: EntradaEmitirVacuna): ResultadoEmitirVacuna {
  if (!esObjetoPlanoSeguro(entrada) || !esObjetoPlanoSeguro(entrada.llavesEmisor)) {
    return {
      ok: false,
      bloqueadoPor: "entrada-invalida",
      motivo: "entrada y llavesEmisor deben ser objetos planos válidos sin claves de prototipo",
    };
  }
  const ahoraFn = typeof entrada.ahora === "function" ? entrada.ahora : () => new Date();
  const ahoraMs = ahoraFn().getTime();
  if (!Number.isFinite(ahoraMs)) {
    return { ok: false, bloqueadoPor: "reloj-invalido", motivo: "fecha actual inválida" };
  }
  const ttlMs = entrada.ttlMs ?? TTL_VACUNA_DEFECTO_MS;
  if (!Number.isFinite(ttlMs) || ttlMs < MIN_TTL_VACUNA_MS || ttlMs > MAX_TTL_VACUNA_MS) {
    return {
      ok: false,
      bloqueadoPor: "ttl-invalido",
      motivo: `ttlMs debe estar entre ${MIN_TTL_VACUNA_MS} y ${MAX_TTL_VACUNA_MS} ms`,
    };
  }

  // Verificar correspondencia entre clave privada Ed25519 y keyId antes de firmar
  let privKey;
  try {
    privKey = createPrivateKey(entrada.llavesEmisor.clavePrivadaPem);
    if (privKey.asymmetricKeyType !== "ed25519") {
      return {
        ok: false,
        bloqueadoPor: "llave-no-ed25519",
        motivo: `solo se aceptan llaves Ed25519 (recibido: ${String(privKey.asymmetricKeyType)})`,
      };
    }
    const pubDer = createPublicKey(privKey).export({ type: "spki", format: "der" });
    const keyIdReal = createHash("sha256").update(pubDer).digest("hex").slice(0, 32);
    if (!compararSeguro(keyIdReal, entrada.llavesEmisor.keyId)) {
      return {
        ok: false,
        bloqueadoPor: "llave-emisor-inconsistente",
        motivo: "keyId no corresponde a la clave privada Ed25519 suministrada",
      };
    }
  } catch {
    return {
      ok: false,
      bloqueadoPor: "llave-emisor-invalida",
      motivo: "clavePrivadaPem Ed25519 inválida",
    };
  }

  if (
    !esObjetoPlanoSeguro(entrada.firmaEstructural) ||
    !esObjetoPlanoSeguro(entrada.contramedida) ||
    (entrada.contramedida.parametros !== undefined && !esObjetoPlanoSeguro(entrada.contramedida.parametros))
  ) {
    return {
      ok: false,
      bloqueadoPor: "estructura-invalida",
      motivo: "firmaEstructural, contramedida y parametros deben ser objetos planos sin claves de prototipo",
    };
  }

  const vacunaId = entrada.vacunaId ?? `vac-${randomBytes(8).toString("hex")}`;
  const etiquetas = [...(entrada.etiquetas ?? [])].map((e) => String(e ?? "").trim()).filter(Boolean);

  const payload: PayloadVacunaInmune = {
    version: 1,
    vacunaId,
    tipoAmenaza: entrada.tipoAmenaza,
    severidad: entrada.severidad,
    titulo: String(entrada.titulo ?? "").replace(RE_CONTROL_NO_NL, "").trim(),
    descripcionGeneralizada: String(entrada.descripcionGeneralizada ?? "").replace(RE_CONTROL_NO_NL, "").trim(),
    firmaEstructural: {
      tipoCoincidencia: entrada.firmaEstructural.tipoCoincidencia,
      patron:
        entrada.firmaEstructural.tipoCoincidencia === "sha256-paquete"
          ? String(entrada.firmaEstructural.patron ?? "").trim().toLowerCase()
          : String(entrada.firmaEstructural.patron ?? "").replace(RE_CONTROL_NO_NL, "").trim(),
      ...(entrada.firmaEstructural.indicadores !== undefined
        ? { indicadores: [...entrada.firmaEstructural.indicadores] }
        : {}),
      ...(entrada.firmaEstructural.sensibilidadMayusculas !== undefined
        ? { sensibilidadMayusculas: entrada.firmaEstructural.sensibilidadMayusculas }
        : {}),
    },
    contramedida: {
      accion: entrada.contramedida.accion,
      regla: String(entrada.contramedida.regla ?? "").replace(RE_CONTROL_NO_NL, "").trim(),
      efectoSobreAislamiento: entrada.contramedida.efectoSobreAislamiento,
      ...(entrada.contramedida.parametros !== undefined
        ? { parametros: structuredClone(entrada.contramedida.parametros) }
        : {}),
    },
    emisorId: String(entrada.emisorId ?? "").trim(),
    keyId: entrada.llavesEmisor.keyId,
    emitidoEn: new Date(ahoraMs).toISOString(),
    expiraEn: new Date(ahoraMs + Math.floor(ttlMs)).toISOString(),
    etiquetas,
  };

  // 1. Auditoría de fugas privadas (fail-closed) ANTES de firmar
  const audFugas = auditarFugasPrivadasEnVacuna(payload, "payload");
  if (!audFugas.limpia) {
    return {
      ok: false,
      bloqueadoPor: "fuga-privada-o-secreto",
      motivo: `emisión bloqueada fail-closed: ${audFugas.hallazgos[0]}`,
      detalles: audFugas.hallazgos,
    };
  }

  // 2. Auditoría de monotonicidad estricta (jamás debilitar seguridad)
  const audMonotona = auditarMonotoniaContramedida(payload);
  if (!audMonotona.monotona) {
    return {
      ok: false,
      bloqueadoPor: "contramedida-no-monotona",
      motivo: `emisión bloqueada: ${audMonotona.errores[0]}`,
      detalles: audMonotona.errores,
    };
  }

  // 3. Validación estructural estricta
  const errEst = validarEstructuraPayloadVacuna(payload);
  if (errEst.length > 0) {
    return {
      ok: false,
      bloqueadoPor: "estructura-invalida",
      motivo: errEst[0]!,
      detalles: errEst,
    };
  }

  // 4. Sello SHA-256 + Firma Ed25519
  const { canonico, selloSha256 } = calcularSelloVacuna(payload);
  const datosFirmados = Buffer.from(`${DOMINIO_VACUNA_V1}\n${selloSha256}\n${canonico}`, "utf-8");
  const firmaEd25519Base64Url = cryptoSign(null, datosFirmados, privKey).toString("base64url");

  return {
    ok: true,
    vacuna: structuredClone({
      payload,
      selloSha256,
      firmaEd25519Base64Url,
    }),
  };
}

/**
 * Núcleo del Sistema Inmune Colectivo («Inmunidad de Rebaño»):
 * gestiona emisores confiables, cuarentena verificada con Ed25519, activación monótona,
 * evaluación proactiva de amenazas y certificados criptográficos irreversibles de desaprendizaje.
 */
export class SistemaInmuneColectivo {
  private readonly ahora: () => Date;
  private readonly emisoresConfiables = new Map<string, EmisorConfiableVacunas>();
  private readonly cuarentena = new Map<string, VacunaFirmadaEd25519>();
  private readonly activas = new Map<string, VacunaFirmadaEd25519>();
  private readonly vacunasDesaprendidas = new Set<string>();
  private readonly sellosDesaprendidos = new Set<string>();
  private readonly certificadosDesaprendizaje = new Map<string, CertificadoDesaprendizajeEd25519>();

  constructor(opciones?: {
    readonly emisoresIniciales?: readonly EmisorConfiableVacunas[];
    readonly ahora?: () => Date;
  }) {
    this.ahora = opciones?.ahora ?? (() => new Date());
    for (const em of opciones?.emisoresIniciales ?? []) {
      this.registrarEmisorConfiable(em);
    }
  }

  registrarEmisorConfiable(emisor: EmisorConfiableVacunas): void {
    if (!esObjetoPlanoSeguro(emisor) || typeof emisor.emisorId !== "string" || !RE_ID_SEGURO.test(emisor.emisorId)) {
      throw new Error(`emisorId inválido: «${String(emisor?.emisorId)}»`);
    }
    const pubKey = createPublicKey(emisor.clavePublicaPem);
    if (pubKey.asymmetricKeyType !== "ed25519") {
      throw new Error(`la clave pública del emisor debe ser Ed25519 (recibido: ${String(pubKey.asymmetricKeyType)})`);
    }
    const spki = pubKey.export({ type: "spki", format: "der" });
    const keyIdReal = createHash("sha256").update(spki).digest("hex").slice(0, 32);
    if (!compararSeguro(keyIdReal, emisor.keyId)) {
      throw new Error("keyId del emisor no coincide con la clave pública Ed25519");
    }
    this.emisoresConfiables.set(emisor.keyId, {
      emisorId: emisor.emisorId,
      keyId: emisor.keyId,
      clavePublicaPem: emisor.clavePublicaPem,
      ...(emisor.nombre !== undefined ? { nombre: emisor.nombre } : {}),
      activo: emisor.activo,
    });
  }

  revocarEmisor(keyId: string): boolean {
    const em = this.emisoresConfiables.get(keyId);
    if (!em) return false;
    this.emisoresConfiables.set(keyId, { ...em, activo: false });
    // Desactivar vacunas de un emisor revocado
    for (const [id, v] of [...this.activas.entries()]) {
      if (v.payload.keyId === keyId) this.activas.delete(id);
    }
    for (const [id, v] of [...this.cuarentena.entries()]) {
      if (v.payload.keyId === keyId) this.cuarentena.delete(id);
    }
    return true;
  }

  /** Emite una vacuna firmada delegando en `emitirVacuna` con el reloj del sistema inmune. */
  emitirVacuna(entrada: Omit<EntradaEmitirVacuna, "ahora">): ResultadoEmitirVacuna {
    return emitirVacuna({ ...entrada, ahora: this.ahora });
  }

  /**
   * Verifica criptográficamente una vacuna entrante y la coloca en cuarentena segura:
   * - Rechaza vacunas desaprendidas (anti-resurrección por `vacunaId` y `selloSha256`).
   * - Exige emisor confiable activo y firma Ed25519 + `selloSha256` válidos.
   * - Rechaza vacunas expiradas, con fecha futura abusiva, con fugas privadas/secretos o contramedidas no monótonas.
   */
  verificarYCuarentenarVacuna(vacunaCruda: unknown): ResultadoCuarentenaVacuna {
    if (!esObjetoPlanoSeguro(vacunaCruda)) {
      return {
        ok: false,
        bloqueadoPor: "envoltorio-invalido",
        motivo: "vacuna debe ser un objeto plano válido sin claves de prototipo",
      };
    }
    const clavesEnv = new Set(["payload", "selloSha256", "firmaEd25519Base64Url"]);
    for (const k of Object.keys(vacunaCruda)) {
      if (!clavesEnv.has(k)) {
        return {
          ok: false,
          bloqueadoPor: "envoltorio-invalido",
          motivo: `campo inesperado en envoltorio de vacuna: «${k}»`,
        };
      }
    }

    const payloadCrudo = vacunaCruda["payload"];
    const selloRecibido = vacunaCruda["selloSha256"];
    const firmaRecibida = vacunaCruda["firmaEd25519Base64Url"];

    if (typeof selloRecibido !== "string" || !RE_SHA256_HEX.test(selloRecibido)) {
      return { ok: false, bloqueadoPor: "sello-invalido", motivo: "selloSha256 ausente o con formato inválido" };
    }
    if (typeof firmaRecibida !== "string" || !RE_BASE64URL.test(firmaRecibida)) {
      return { ok: false, bloqueadoPor: "firma-invalida", motivo: "firmaEd25519Base64Url inválida" };
    }

    const errEst = validarEstructuraPayloadVacuna(payloadCrudo);
    if (errEst.length > 0) {
      return {
        ok: false,
        bloqueadoPor: "estructura-invalida",
        motivo: errEst[0]!,
        detalles: errEst,
      };
    }
    const payload = payloadCrudo as PayloadVacunaInmune;

    // 1. Anti-resurrección estricta (certificados de desaprendizaje prevalecen para siempre)
    if (this.vacunasDesaprendidas.has(payload.vacunaId) || this.sellosDesaprendidos.has(selloRecibido)) {
      return {
        ok: false,
        bloqueadoPor: "vacuna-desaprendida",
        motivo: `vacuna «${payload.vacunaId}» revocada permanentemente por Certificado de Desaprendizaje (anti-resurrección)`,
      };
    }

    // 2. Comprobar emisor confiable activo
    const emisor = this.emisoresConfiables.get(payload.keyId);
    if (!emisor || !emisor.activo || emisor.emisorId !== payload.emisorId) {
      return {
        ok: false,
        bloqueadoPor: "emisor-no-confiable",
        motivo: `emisor «${payload.emisorId}» (keyId=${payload.keyId}) no es confiable o fue revocado`,
      };
    }

    // 3. Recalcular sello SHA-256 y verificar firma Ed25519
    let canonico: string;
    let selloEsperado: string;
    try {
      const calc = calcularSelloVacuna(payload);
      canonico = calc.canonico;
      selloEsperado = calc.selloSha256;
    } catch (e) {
      return {
        ok: false,
        bloqueadoPor: "canonizacion-fallida",
        motivo: e instanceof Error ? e.message : "error canonizando payload",
      };
    }
    if (!compararSeguro(selloEsperado, selloRecibido)) {
      return {
        ok: false,
        bloqueadoPor: "sello-alterado",
        motivo: "selloSha256 no coincide con el payload canónico (posible manipulación)",
      };
    }
    if (this.sellosDesaprendidos.has(selloEsperado)) {
      return {
        ok: false,
        bloqueadoPor: "vacuna-desaprendida",
        motivo: "selloSha256 de vacuna revocado permanentemente por Certificado de Desaprendizaje",
      };
    }

    const datosFirmados = Buffer.from(`${DOMINIO_VACUNA_V1}\n${selloEsperado}\n${canonico}`, "utf-8");
    if (!verificarFirmaEd25519(emisor.clavePublicaPem, datosFirmados, firmaRecibida)) {
      return {
        ok: false,
        bloqueadoPor: "firma-ed25519-invalida",
        motivo: "firma Ed25519 rechazada: vacuna falsificada o alterada",
      };
    }

    // 4. Ventana temporal (TTL y deriva futura)
    const ahoraMs = this.ahora().getTime();
    const emitidoMs = Date.parse(payload.emitidoEn);
    const expiraMs = Date.parse(payload.expiraEn);
    if (ahoraMs >= expiraMs) {
      return {
        ok: false,
        bloqueadoPor: "vacuna-expirada",
        motivo: `vacuna expirada en ${payload.expiraEn}`,
      };
    }
    if (emitidoMs > ahoraMs + MAX_DERIVA_FUTURA_VACUNA_MS) {
      return {
        ok: false,
        bloqueadoPor: "fecha-futura-invalida",
        motivo: `emitidoEn (${payload.emitidoEn}) excede la deriva futura máxima permitida`,
      };
    }

    // 5. Re-auditar monotonicidad (incluso si el emisor tenía llave válida, jamás debilitar seguridad!)
    const audMonotona = auditarMonotoniaContramedida(payload);
    if (!audMonotona.monotona) {
      return {
        ok: false,
        bloqueadoPor: "contramedida-no-monotona",
        motivo: `vacuna maliciosa rechazada: ${audMonotona.errores[0]}`,
        detalles: audMonotona.errores,
      };
    }

    // 6. Re-auditar 0 fugas privadas/secretos/rutas/código
    const audFugas = auditarFugasPrivadasEnVacuna(payload, "payload");
    if (!audFugas.limpia) {
      return {
        ok: false,
        bloqueadoPor: "fuga-privada-o-secreto",
        motivo: `vacuna rechazada por contener datos privados/secretos: ${audFugas.hallazgos[0]}`,
        detalles: audFugas.hallazgos,
      };
    }

    // 7. Evitar degradación por re-envío de una versión más antigua del mismo vacunaId ya activo
    const activaExistente = this.activas.get(payload.vacunaId);
    if (activaExistente && emitidoMs < Date.parse(activaExistente.payload.emitidoEn)) {
      return {
        ok: false,
        bloqueadoPor: "version-obsoleta",
        motivo: `vacuna «${payload.vacunaId}» tiene fecha anterior a la versión activa vigente`,
      };
    }

    const copiaSegura: VacunaFirmadaEd25519 = structuredClone({
      payload,
      selloSha256: selloEsperado,
      firmaEd25519Base64Url: firmaRecibida,
    });
    this.cuarentena.set(payload.vacunaId, copiaSegura);
    return { ok: true, estado: "en-cuarentena", vacuna: structuredClone(copiaSegura) };
  }

  /** Promueve una vacuna previamente verificada en cuarentena al escudo activo del nodo/equipo. */
  aplicarVacunaActiva(vacunaId: string): ResultadoActivarVacuna {
    if (this.vacunasDesaprendidas.has(vacunaId)) {
      return {
        ok: false,
        bloqueadoPor: "vacuna-desaprendida",
        motivo: `vacuna «${vacunaId}» desaprendida permanentemente; prohibido reactivar`,
      };
    }
    const enCuarentena = this.cuarentena.get(vacunaId);
    if (!enCuarentena) {
      return {
        ok: false,
        bloqueadoPor: "no-en-cuarentena",
        motivo: `vacuna «${vacunaId}» no está verificada en cuarentena`,
      };
    }
    if (this.sellosDesaprendidos.has(enCuarentena.selloSha256)) {
      this.cuarentena.delete(vacunaId);
      return {
        ok: false,
        bloqueadoPor: "vacuna-desaprendida",
        motivo: "sello de vacuna desaprendido permanentemente",
      };
    }
    const emisor = this.emisoresConfiables.get(enCuarentena.payload.keyId);
    if (!emisor || !emisor.activo) {
      this.cuarentena.delete(vacunaId);
      return {
        ok: false,
        bloqueadoPor: "emisor-revocado",
        motivo: "el emisor de la vacuna fue revocado antes de la activación",
      };
    }
    if (this.ahora().getTime() >= Date.parse(enCuarentena.payload.expiraEn)) {
      this.cuarentena.delete(vacunaId);
      return {
        ok: false,
        bloqueadoPor: "vacuna-expirada",
        motivo: "la vacuna expiró mientras estaba en cuarentena",
      };
    }
    const audMon = auditarMonotoniaContramedida(enCuarentena.payload);
    if (!audMon.monotona) {
      this.cuarentena.delete(vacunaId);
      return { ok: false, bloqueadoPor: "contramedida-no-monotona", motivo: audMon.errores[0]! };
    }

    this.cuarentena.delete(vacunaId);
    const activa = structuredClone(enCuarentena);
    this.activas.set(vacunaId, activa);
    return { ok: true, estado: "activa", vacuna: structuredClone(activa) };
  }

  /** Evalúa un candidato (prompt, paquete, dependencia, proveedor o acción) contra todas las vacunas activas vigentes. */
  evaluarContraVacunas(candidato: CandidatoEvaluacionInmune): ResultadoEvaluacionInmune {
    const ahoraMs = this.ahora().getTime();
    const coincidencias: CoincidenciaVacuna[] = [];

    const textoNorm = candidato.texto ? normalizarParaAuditoria(candidato.texto).slice(0, 131_072) : "";
    const rutaNorm = candidato.rutaAccion ? normalizarParaAuditoria(candidato.rutaAccion).slice(0, 2048) : "";
    const pkg = candidato.paquete?.trim() ?? "";
    const pkgVer = pkg && candidato.version ? `${pkg}@${candidato.version.trim()}` : pkg;
    const prov = candidato.proveedor?.trim() ?? "";
    const provMod = prov && candidato.modelo ? `${prov}/${candidato.modelo.trim()}` : prov;
    const shaCand = candidato.sha256Paquete?.trim().toLowerCase() ?? "";

    for (const [id, v] of this.activas.entries()) {
      // Saltar vacunas expiradas o revocadas
      if (this.vacunasDesaprendidas.has(id) || this.sellosDesaprendidos.has(v.selloSha256)) continue;
      if (ahoraMs >= Date.parse(v.payload.expiraEn)) continue;
      const em = this.emisoresConfiables.get(v.payload.keyId);
      if (!em || !em.activo) continue;
      if (candidato.tipo && candidato.tipo !== v.payload.tipoAmenaza) continue;

      const f = v.payload.firmaEstructural;
      let motivo: string | null = null;

      if (f.tipoCoincidencia === "sha256-paquete") {
        if (shaCand && RE_SHA256_HEX.test(shaCand) && compararSeguro(shaCand, f.patron.toLowerCase())) {
          motivo = `coincidencia exacta SHA-256 de paquete (${f.patron.slice(0, 12)}…)`;
        }
      } else if (f.tipoCoincidencia === "paquete-version") {
        const patLow = f.patron.toLowerCase();
        if (
          (pkgVer && pkgVer.toLowerCase() === patLow) ||
          (pkg && pkg.toLowerCase() === patLow)
        ) {
          motivo = `coincidencia paquete-versión (${f.patron})`;
        }
      } else if (f.tipoCoincidencia === "proveedor-modelo") {
        const patLow = f.patron.toLowerCase();
        if (
          (provMod && provMod.toLowerCase() === patLow) ||
          (prov && prov.toLowerCase() === patLow)
        ) {
          motivo = `coincidencia proveedor/modelo (${f.patron})`;
        }
      } else if (f.tipoCoincidencia === "literal") {
        const patNorm = normalizarParaAuditoria(f.patron);
        const haystack = [textoNorm, rutaNorm, pkgVer, provMod].filter(Boolean).join("\n");
        if (haystack) {
          const hit = f.sensibilidadMayusculas
            ? haystack.includes(patNorm)
            : haystack.toLowerCase().includes(patNorm.toLowerCase());
          if (hit) motivo = `coincidencia literal inmunizada (${f.patron})`;
        }
      } else if (f.tipoCoincidencia === "regex") {
        const haystack = [textoNorm, rutaNorm, pkgVer, provMod].filter(Boolean).join("\n");
        if (haystack && !esPatronRegexPeligrosoVacuna(f.patron)) {
          const flags = f.sensibilidadMayusculas ? "" : "i";
          const re = new RegExp(f.patron, flags);
          if (re.test(haystack)) motivo = `coincidencia regex inmunizada`;
        }
      }

      if (motivo) {
        coincidencias.push({
          vacunaId: v.payload.vacunaId,
          tipoAmenaza: v.payload.tipoAmenaza,
          severidad: v.payload.severidad,
          accion: v.payload.contramedida.accion,
          regla: v.payload.contramedida.regla,
          selloSha256: v.selloSha256,
          motivoCoincidencia: motivo,
        });
      }
    }

    if (coincidencias.length === 0) {
      return {
        inmunizado: false,
        bloquear: false,
        exigirAprobacionHumana: false,
        coincidencias: [],
      };
    }

    coincidencias.sort((a, b) => PRIORIDAD_ACCION[b.accion] - PRIORIDAD_ACCION[a.accion]);
    const accionMasEstricta = coincidencias[0]!.accion;
    return {
      inmunizado: true,
      bloquear: coincidencias.some((c) => ACCIONES_QUE_BLOQUEAN.has(c.accion)),
      exigirAprobacionHumana: coincidencias.some((c) => c.accion === "exigir-aprobacion-humana"),
      coincidencias,
      accionMasEstricta,
    };
  }

  /**
   * Genera un **Certificado Criptográfico de Desaprendizaje** firmado con Ed25519 que revoca
   * permanentemente la vacuna (en este nodo y propagable al resto del rebaño) impidiendo su resurrección.
   */
  desaprenderVacuna(entrada: {
    readonly vacunaId: string;
    readonly motivo: string;
    readonly revocadoPor: string;
    readonly llavesRevocador: ParLlavesInmunidadEd25519;
    readonly selloVacunaSha256?: string;
  }): ResultadoDesaprendizaje {
    if (!RE_ID_SEGURO.test(entrada.vacunaId)) {
      return { ok: false, bloqueadoPor: "vacuna-id-invalido", motivo: "vacunaId inválido" };
    }
    const emisor = this.emisoresConfiables.get(entrada.llavesRevocador.keyId);
    if (!emisor || !emisor.activo || emisor.emisorId !== entrada.revocadoPor) {
      return {
        ok: false,
        bloqueadoPor: "revocador-no-autorizado",
        motivo: "solo un emisor/administrador confiable activo puede emitir certificados de desaprendizaje",
      };
    }

    let privKey;
    try {
      privKey = createPrivateKey(entrada.llavesRevocador.clavePrivadaPem);
      if (privKey.asymmetricKeyType !== "ed25519") {
        return { ok: false, bloqueadoPor: "llave-no-ed25519", motivo: "solo se aceptan llaves Ed25519" };
      }
      const pubDer = createPublicKey(privKey).export({ type: "spki", format: "der" });
      const keyIdReal = createHash("sha256").update(pubDer).digest("hex").slice(0, 32);
      if (!compararSeguro(keyIdReal, entrada.llavesRevocador.keyId)) {
        return { ok: false, bloqueadoPor: "llave-inconsistente", motivo: "keyId no corresponde a la clave privada" };
      }
    } catch {
      return { ok: false, bloqueadoPor: "llave-invalida", motivo: "clave privada Ed25519 inválida" };
    }

    const motivoLimpio = String(entrada.motivo ?? "").replace(RE_CONTROL_NO_NL, "").trim().slice(0, 300);
    if (motivoLimpio.length < 3) {
      return { ok: false, bloqueadoPor: "motivo-vacio", motivo: "motivo de desaprendizaje obligatorio (>= 3 chars)" };
    }
    const audMotivo = auditarFugasPrivadasEnVacuna(motivoLimpio, "motivo");
    if (!audMotivo.limpia) {
      return {
        ok: false,
        bloqueadoPor: "fuga-en-motivo",
        motivo: `motivo contiene datos privados/secretos: ${audMotivo.hallazgos[0]}`,
      };
    }

    const existente = this.activas.get(entrada.vacunaId) ?? this.cuarentena.get(entrada.vacunaId);
    const selloConocido = entrada.selloVacunaSha256 ?? existente?.selloSha256;
    if (selloConocido !== undefined && !RE_SHA256_HEX.test(selloConocido)) {
      return { ok: false, bloqueadoPor: "sello-invalido", motivo: "selloVacunaSha256 inválido" };
    }

    const payload: PayloadCertificadoDesaprendizaje = {
      version: 1,
      certificadoId: `desap-${randomBytes(8).toString("hex")}`,
      vacunaId: entrada.vacunaId,
      ...(selloConocido !== undefined ? { selloVacunaSha256: selloConocido } : {}),
      motivo: motivoLimpio,
      revocadoPor: entrada.revocadoPor,
      keyId: entrada.llavesRevocador.keyId,
      revocadoEn: this.ahora().toISOString(),
      irreversible: true,
    };

    const { canonico, selloCertificadoSha256 } = calcularSelloCertificado(payload);
    const datosFirmados = Buffer.from(
      `${DOMINIO_CERTIFICADO_DESAPRENDIZAJE_V1}\n${selloCertificadoSha256}\n${canonico}`,
      "utf-8",
    );
    const firmaEd25519Base64Url = cryptoSign(null, datosFirmados, privKey).toString("base64url");

    const certificado: CertificadoDesaprendizajeEd25519 = {
      payload,
      selloCertificadoSha256,
      firmaEd25519Base64Url,
    };

    this.activas.delete(entrada.vacunaId);
    this.cuarentena.delete(entrada.vacunaId);
    this.vacunasDesaprendidas.add(entrada.vacunaId);
    if (selloConocido) this.sellosDesaprendidos.add(selloConocido);
    this.certificadosDesaprendizaje.set(payload.certificadoId, structuredClone(certificado));

    return { ok: true, certificado: structuredClone(certificado) };
  }

  /** Verifica y aplica un Certificado de Desaprendizaje recibido de otro nodo del equipo/rebaño. */
  verificarYAplicarCertificadoDesaprendizaje(
    certCrudo: unknown,
  ): { readonly ok: true; readonly vacunaId: string } | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string } {
    if (!esObjetoPlanoSeguro(certCrudo)) {
      return { ok: false, bloqueadoPor: "certificado-invalido", motivo: "certificado inválido" };
    }
    const clavesEnvCert = new Set(["payload", "selloCertificadoSha256", "firmaEd25519Base64Url"]);
    for (const k of Object.keys(certCrudo)) {
      if (!clavesEnvCert.has(k)) {
        return { ok: false, bloqueadoPor: "certificado-invalido", motivo: `campo inesperado en certificado: «${k}»` };
      }
    }
    const payloadCrudo = certCrudo["payload"];
    const selloRecibido = certCrudo["selloCertificadoSha256"];
    const firmaRecibida = certCrudo["firmaEd25519Base64Url"];
    if (
      !esObjetoPlanoSeguro(payloadCrudo) ||
      typeof selloRecibido !== "string" ||
      !RE_SHA256_HEX.test(selloRecibido) ||
      typeof firmaRecibida !== "string"
    ) {
      return { ok: false, bloqueadoPor: "certificado-invalido", motivo: "estructura de certificado inválida" };
    }
    const clavesPayloadCert = new Set([
      "version",
      "certificadoId",
      "vacunaId",
      "selloVacunaSha256",
      "motivo",
      "revocadoPor",
      "keyId",
      "revocadoEn",
      "irreversible",
    ]);
    for (const k of Object.keys(payloadCrudo)) {
      if (!clavesPayloadCert.has(k)) {
        return { ok: false, bloqueadoPor: "payload-certificado-invalido", motivo: `campo inesperado en payload: «${k}»` };
      }
    }

    const p = payloadCrudo as unknown as PayloadCertificadoDesaprendizaje;
    if (
      p.version !== 1 ||
      p.irreversible !== true ||
      typeof p.certificadoId !== "string" ||
      !RE_ID_SEGURO.test(p.certificadoId) ||
      typeof p.vacunaId !== "string" ||
      !RE_ID_SEGURO.test(p.vacunaId) ||
      typeof p.revocadoPor !== "string" ||
      typeof p.keyId !== "string" ||
      typeof p.motivo !== "string" ||
      typeof p.revocadoEn !== "string" ||
      !Number.isFinite(Date.parse(p.revocadoEn))
    ) {
      return { ok: false, bloqueadoPor: "payload-certificado-invalido", motivo: "campos de certificado inválidos" };
    }
    if (p.selloVacunaSha256 !== undefined && !RE_SHA256_HEX.test(p.selloVacunaSha256)) {
      return { ok: false, bloqueadoPor: "sello-vacuna-invalido", motivo: "selloVacunaSha256 inválido" };
    }
    if (p.motivo.trim().length < 3 || p.motivo.length > 300) {
      return { ok: false, bloqueadoPor: "motivo-invalido", motivo: "motivo del certificado fuera de rango (3..300 chars)" };
    }
    const audMotivo = auditarFugasPrivadasEnVacuna(p.motivo, "certificado.motivo");
    if (!audMotivo.limpia) {
      return {
        ok: false,
        bloqueadoPor: "fuga-en-motivo",
        motivo: `motivo del certificado contiene datos privados/secretos: ${audMotivo.hallazgos[0]}`,
      };
    }
    const revocadoMs = Date.parse(p.revocadoEn);
    if (revocadoMs > this.ahora().getTime() + MAX_DERIVA_FUTURA_VACUNA_MS) {
      return {
        ok: false,
        bloqueadoPor: "fecha-futura-invalida",
        motivo: `revocadoEn (${p.revocadoEn}) excede la deriva futura máxima permitida`,
      };
    }

    const emisor = this.emisoresConfiables.get(p.keyId);
    if (!emisor || !emisor.activo || emisor.emisorId !== p.revocadoPor) {
      return { ok: false, bloqueadoPor: "revocador-no-confiable", motivo: "emisor del certificado no es confiable" };
    }

    const { canonico, selloCertificadoSha256 } = calcularSelloCertificado(p);
    if (!compararSeguro(selloCertificadoSha256, selloRecibido)) {
      return { ok: false, bloqueadoPor: "sello-certificado-alterado", motivo: "sello del certificado alterado" };
    }
    const datosFirmados = Buffer.from(
      `${DOMINIO_CERTIFICADO_DESAPRENDIZAJE_V1}\n${selloCertificadoSha256}\n${canonico}`,
      "utf-8",
    );
    if (!verificarFirmaEd25519(emisor.clavePublicaPem, datosFirmados, firmaRecibida)) {
      return { ok: false, bloqueadoPor: "firma-certificado-invalida", motivo: "firma Ed25519 del certificado inválida" };
    }

    this.activas.delete(p.vacunaId);
    this.cuarentena.delete(p.vacunaId);
    this.vacunasDesaprendidas.add(p.vacunaId);
    if (p.selloVacunaSha256) this.sellosDesaprendidos.add(p.selloVacunaSha256);
    this.certificadosDesaprendizaje.set(
      p.certificadoId,
      structuredClone({
        payload: p,
        selloCertificadoSha256,
        firmaEd25519Base64Url: firmaRecibida,
      }),
    );
    return { ok: true, vacunaId: p.vacunaId };
  }

  estaDesaprendida(vacunaId: string, selloSha256?: string): boolean {
    if (this.vacunasDesaprendidas.has(vacunaId)) return true;
    if (selloSha256 && this.sellosDesaprendidos.has(selloSha256)) return true;
    return false;
  }

  listarVacunasActivas(): VacunaFirmadaEd25519[] {
    return [...this.activas.values()].map((v) => structuredClone(v));
  }

  listarCuarentena(): VacunaFirmadaEd25519[] {
    return [...this.cuarentena.values()].map((v) => structuredClone(v));
  }

  listarCertificadosDesaprendizaje(): CertificadoDesaprendizajeEd25519[] {
    return [...this.certificadosDesaprendizaje.values()].map((c) => structuredClone(c));
  }
}

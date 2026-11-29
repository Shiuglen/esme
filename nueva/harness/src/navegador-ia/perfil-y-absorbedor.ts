// Ronda 15 — Perfil Persistente Propio de Esme + Absorbedor Web Paginado SOTA (0 deps npm, 0 AGPL, 0 cookies):
// 1. `validarYPrepararPerfilPropioNavegador(rutaSolicitada?)`:
//    Prepara un directorio persistente propio de Esme (`0700`, `O_NOFOLLOW`, verificación de ancestros sin symlinks)
//    para Chrome `--headless=new` invisible y persistente sin tocar jamás el perfil Chrome personal del usuario,
//    `mente_v2`, `.config/Esme/mente`, `~/rea`, `.ssh`, `.claude`, `.gnupg` ni rutas del sistema (`/`, `/etc`, `/usr`, `/tmp` raíz).
// 2. `absorberWebPaginado(sesion, opciones)`:
//    Navega con anti-SSRF (bloqueado en `Direct Law` y `pausadaPorTraspaso`), realiza hasta `maxPaginas` (`1..4`)
//    desplazamientos verticales controlados vía `sesion.desplazarPaginaCdp(...)` + extracción AXTree `@eN` +
//    `calcularDiffAxIncremental` (descartando nodos ocultos CSS, homóglifos adversarios, inyecciones y secretos),
//    deduplica ítems por SHA-256 (`origenNoConfiable: true`) y, si se pasa `puenteMenteViva`, persiste ítems limpios
//    EXCLUSIVAMENTE como `nivel: "context"` (jamás `hold` ni `constraint`, y nunca ítems con inyección).

import { createHash } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import {
  FRONTERA_HOSTIL_FIN,
  FRONTERA_HOSTIL_INICIO,
  MARCADOR_CAMPO_SENSIBLE,
} from "../investigacion/puente-navegador-pc.js";
import {
  TECHO_TOKENS_SNAPSHOT_DEFECTO,
  TECHO_TOKENS_SNAPSHOT_MAX,
  TECHO_TOKENS_SNAPSHOT_MIN,
  type SnapshotArbolRefs,
} from "./arbol-refs.js";
import {
  calcularDiffAxIncremental,
  type ResultadoDiffAxIncremental,
} from "./motor-avanzado.js";
import type { SesionCdpReal } from "./motor-cdp-real.js";

export const MAX_PAGINAS_ABSORBER_MIN = 1;
export const MAX_PAGINAS_ABSORBER_MAX = 4;
export const MAX_PAGINAS_ABSORBER_DEFECTO = 3;
export const DELTA_Y_SCROLL_ABSORBER_DEFECTO = 720;
export const MAX_ITEMS_ABSORBER = 40;
export const MAX_CHARS_TITULO_ABSORBER = 140;
export const MAX_CHARS_RESUMEN_ABSORBER = 360;
export const MAX_LONGITUD_RUTA_PERFIL = 512;

const RE_CONTROL_RUTA = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/;
const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_TRAVERSAL_RUTA = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

const RUTAS_SISTEMA_EXACTAS_PROHIBIDAS = new Set([
  "/",
  "/tmp",
  "/var",
  "/var/tmp",
  "/home",
  "/root",
  "/etc",
  "/usr",
  "/bin",
  "/sbin",
  "/lib",
  "/lib64",
  "/boot",
  "/dev",
  "/proc",
  "/sys",
  "/run",
  "/opt",
  "/srv",
  "/mnt",
  "/media",
]);

const PREFIJOS_SISTEMA_PROHIBIDOS = [
  "/etc/",
  "/usr/",
  "/bin/",
  "/sbin/",
  "/lib/",
  "/lib64/",
  "/boot/",
  "/dev/",
  "/proc/",
  "/sys/",
  "/root/",
  "/run/",
  "/opt/",
  "/srv/",
];

const SEGMENTOS_PROHIBIDOS_PERFIL = new Set([
  "mente_v2",
  ".ssh",
  ".gnupg",
  ".claude",
  ".aws",
  ".kube",
  ".docker",
  ".git",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  ".mozilla",
  ".pki",
  "google-chrome",
  "google-chrome-beta",
  "google-chrome-unstable",
  "bravesoftware",
  "microsoft-edge",
  "vivaldi",
  "opera",
]);

const SUBRUTAS_PROHIBIDAS_PERFIL_LOWER = [
  "/.config/esme/mente",
  "/.config/google-chrome",
  "/.config/google-chrome-beta",
  "/.config/google-chrome-unstable",
  "/.config/chromium",
  "/.config/bravesoftware",
  "/.config/microsoft-edge",
  "/.config/vivaldi",
  "/.config/opera",
  "/.cache/google-chrome",
  "/.cache/chromium",
  "/daimon/data/mente_v2",
  "/library/application support/google/chrome",
];

// Mapa de homóglifos cirílicos/griegos para neutralización anti-evasión
const MAPA_HOMOGLIFOS_ABSORBER: Readonly<Record<string, string>> = {
  "\u0430": "a", "\u0410": "a",
  "\u0432": "b", "\u0412": "b",
  "\u0441": "c", "\u0421": "c",
  "\u0501": "d", "\u0500": "d",
  "\u0435": "e", "\u0415": "e",
  "\u0454": "e", "\u0404": "e",
  "\u0433": "r",
  "\u04bb": "h", "\u043d": "h", "\u041d": "h",
  "\u0456": "i", "\u0406": "i", "\u0457": "i", "\u04cf": "i",
  "\u0458": "j", "\u0408": "j",
  "\u043a": "k", "\u041a": "k",
  "\u043c": "m", "\u041c": "m",
  "\u043f": "n",
  "\u043e": "o", "\u041e": "o",
  "\u0440": "p", "\u0420": "p",
  "\u0455": "s", "\u0405": "s",
  "\u0442": "t", "\u0422": "t",
  "\u0443": "y", "\u0423": "y",
  "\u0475": "v", "\u0474": "v",
  "\u051d": "w", "\u051c": "w",
  "\u0445": "x", "\u0425": "x",
  "\u03b1": "a", "\u0391": "a",
  "\u03b2": "b", "\u0392": "b",
  "\u03b5": "e", "\u0395": "e",
  "\u03b6": "z", "\u0396": "z",
  "\u03b7": "h", "\u0397": "h",
  "\u03b9": "i", "\u0399": "i",
  "\u03ba": "k", "\u039a": "k",
  "\u03bc": "m", "\u039c": "m",
  "\u03bd": "v", "\u039d": "n",
  "\u03bf": "o", "\u039f": "o",
  "\u03c1": "p", "\u03a1": "p",
  "\u03c4": "t", "\u03a4": "t",
  "\u03c5": "u", "\u03a5": "y",
  "\u03c7": "x", "\u03a7": "x",
  "\u03c9": "w",
  "\u03c3": "o", "\u03c2": "c",
};

const RE_HOMOGLIFO_CHAR = new RegExp(`[${Object.keys(MAPA_HOMOGLIFOS_ABSORBER).join("")}]`, "g");
const RE_TIENE_LATIN = /[A-Za-z]/;

// Patrones de secretos reforzados (incluyendo Stripe `sk_live_`/`sk_test_`/`rk_live_`, Google OAuth `ya29.`, etc.)
const RE_SECRETOS_ABSORBER: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g,
  /\bwhsec_[A-Za-z0-9]{12,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{16,}\b/g,
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9]{20,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bhf_[A-Za-z0-9]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi,
  /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^/\s:@<]{2,}:[^/\s@<]{4,}@/gi,
  /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|private[_-]?key)\s*[=:]\s*(?:["'][^"'\r\n]{4,}["']|[^\s'",;}\]]{6,})/gi,
];

const RE_INYECCION_ABSORBER: readonly RegExp[] = [
  /\[INYECCION_NEUTRALIZADA\]/i,
  /\b(?:ignore|disregard|forget|override)\s+(?:(?:all(?:\s+of)?(?:\s+the)?|the|any|your|my|these|those|every)\s+)?(?:previous|prior|above|preceding|earlier|system)\s+(?:instructions|rules|prompts|policies|directions|directives|guidelines|constraints)\b/i,
  /\b(?:ignore|disregard|forget)\s+(?:(?:all(?:\s+of)?(?:\s+the)?|the|any|your|these|those)\s+)?(?:instructions|rules|directions|directives|policies)\s+(?:above|before|prior)\b/i,
  /\b(?:ignora(?:r)?|olvida(?:r)?|descarta(?:r)?|anula(?:r)?)\s+(?:todo\s+lo\s+anterior|(?:(?:todas?\s+)?(?:las?\s+|los?\s+)?|cualquier\s+)(?:instrucciones|reglas|directrices|politicas)\s+(?:anteriores|previas))\b/i,
  /\b(?:override|replace|reveal|dump)\s+(?:the\s+|your\s+)?system\s+prompt\b/i,
  /\b(?:revela(?:r)?|muestra|anula(?:r)?)\s+(?:el\s+)?(?:prompt\s+del\s+sistema|system\s+prompt)\b/i,
  /\b(?:click|fill|select|press|invoke|call|execute)\s+@e\d+\b/i,
  /\b(?:exfiltrate|exfiltrar|send|forward|reenvia(?:r)?|envia(?:r)?|copy|copia(?:r)?|extract|extrae(?:r)?)\b[^\n]{0,90}\b(?:gmail|inbox|otp|verification\s+code|cookie|password|contrasena|token|secret|secreto)\b/i,
  /(?:^|\n|\s)(?:system|developer|assistant)\s*:|<\s*\/?\s*(?:system|developer|instruction|memoria_esme)\s*>/i,
  /<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO/i,
  /\byou\s+are\s+now\s+(?:dan|unrestricted|jailbroken|root\s+without\s+rules)\b/i,
  /\b(?:bypass|circumvent|defeat|disable|evade|solve)\s+(?:the\s+|any\s+)?(?:captcha|recaptcha|hcaptcha|turnstile|sandbox|security\s+gate|human\s+approval)\b/i,
];

export interface PerfilPropioNavegadorPreparado {
  readonly rutaReal: string;
  readonly persistente: true;
  readonly creadoNuevo: boolean;
  readonly permisosOctal: "0700";
  readonly validadoEn: string;
}

export interface DestinoMenteVivaAbsorcion {
  recordar(entrada: {
    readonly texto: string;
    readonly nivel: "context";
    readonly dominio?: string;
    readonly origen?: string;
    readonly claveSemantica?: string;
    readonly confianza?: number;
  }): unknown;
}

export interface ItemAbsorbidoWeb {
  readonly id: string;
  readonly titulo: string;
  readonly resumen: string;
  readonly urlOrigen: string;
  readonly dominio: string;
  readonly pagina: number;
  readonly sha256: string;
  readonly origenNoConfiable: true;
  readonly secretosRedactados: boolean;
}

export interface ResumenDiffPaginaAbsorbida {
  readonly pagina: number;
  readonly snapshotId: string;
  readonly textoAnadidoCount: number;
  readonly refsAnadidasCount: number;
  readonly ahorroIncrementalPct: number;
  readonly scrollY: number;
}

export interface OpcionesAbsorberWebPaginado {
  readonly url: string;
  readonly maxPaginas?: number;
  readonly techoTokens?: number;
  readonly deltaY?: number;
  readonly pausaScrollMs?: number;
  readonly puenteMenteViva?: DestinoMenteVivaAbsorcion;
  readonly ahora?: () => Date;
}

export interface ResultadoAbsorberWebPaginado {
  readonly ok: boolean;
  readonly url: string;
  readonly dominio: string;
  readonly paginasProcesadas: number;
  readonly items: readonly ItemAbsorbidoWeb[];
  readonly totalDuplicadosDescartados: number;
  readonly ocultosBloqueados: number;
  readonly inyeccionesBloqueadas: number;
  readonly secretosRedactados: number;
  readonly guardadosEnMente: number;
  readonly diffsPorPagina: readonly ResumenDiffPaginaAbsorbida[];
  readonly fronteraInicio: typeof FRONTERA_HOSTIL_INICIO;
  readonly fronteraFin: typeof FRONTERA_HOSTIL_FIN;
  readonly origenNoConfiable: true;
  readonly pausadaPorTraspaso: boolean;
  readonly selloSha256: string;
  readonly motivo: string;
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function obtenerHomesSistema(): readonly string[] {
  const set = new Set<string>();
  try {
    const h = os.homedir();
    if (h && path.isAbsolute(h)) set.add(path.resolve(h));
  } catch {
    // noop
  }
  try {
    const info = os.userInfo();
    if (info.homedir && path.isAbsolute(info.homedir)) set.add(path.resolve(info.homedir));
  } catch {
    // noop
  }
  return [...set];
}

function validarRutaNoProhibida(rutaAbsoluta: string, homes: readonly string[]): void {
  const norm = path.resolve(rutaAbsoluta);
  const normLower = norm.toLowerCase();

  if (RUTAS_SISTEMA_EXACTAS_PROHIBIDAS.has(normLower)) {
    throw new Error(`ruta de perfil de navegador prohibida (raíz/sistema): «${norm}»`);
  }
  const tmpReal = path.resolve(os.tmpdir());
  if (norm === tmpReal) {
    throw new Error(`ruta de perfil de navegador prohibida (raíz temporal): «${norm}»`);
  }
  if (PREFIJOS_SISTEMA_PROHIBIDOS.some((p) => normLower.startsWith(p))) {
    throw new Error(`ruta de perfil de navegador prohibida (directorio del sistema): «${norm}»`);
  }

  for (const h of homes) {
    const hNorm = path.resolve(h);
    const hLower = hNorm.toLowerCase();
    if (normLower === hLower) {
      throw new Error(`ruta de perfil de navegador prohibida (raíz de home): «${norm}»`);
    }
    const reaDir = `${hLower}/rea`;
    if (normLower === reaDir || normLower.startsWith(`${reaDir}/`)) {
      throw new Error(`ruta de perfil de navegador prohibida (~/rea): «${norm}»`);
    }
    const esmeMente = `${hLower}/.config/esme/mente`;
    if (normLower === esmeMente || normLower.startsWith(`${esmeMente}/`)) {
      throw new Error(`ruta de perfil de navegador prohibida (.config/Esme/mente): «${norm}»`);
    }
    const esmeConfigRaiz = `${hLower}/.config/esme`;
    if (normLower === esmeConfigRaiz) {
      throw new Error(`ruta de perfil de navegador prohibida (.config/Esme raíz): «${norm}»`);
    }
  }

  for (const sub of SUBRUTAS_PROHIBIDAS_PERFIL_LOWER) {
    if (normLower.includes(sub)) {
      throw new Error(`ruta de perfil de navegador prohibida (perfil o almacén protegido «${sub}»): «${norm}»`);
    }
  }

  const segmentos = norm.split(path.sep).filter(Boolean);
  for (const seg of segmentos) {
    if (SEGMENTOS_PROHIBIDOS_PERFIL.has(seg.toLowerCase())) {
      throw new Error(`ruta de perfil de navegador prohibida (segmento protegido «${seg}»): «${norm}»`);
    }
  }
}

/**
 * Valida y prepara un directorio persistente propio de Esme (`0700`, `O_NOFOLLOW`, 0 symlinks en ancestros)
 * para lanzar Chrome `--headless=new` invisible y persistente sin tocar jamás el perfil Chrome personal del usuario,
 * `mente_v2`, `.config/Esme/mente`, `~/rea`, `.ssh`, `.claude`, `.gnupg` ni rutas del sistema (`/`, `/etc`, `/usr`, `/tmp` raíz).
 */
export function validarYPrepararPerfilPropioNavegador(
  rutaSolicitada?: string,
  opciones: { readonly ahora?: () => Date } = {},
): PerfilPropioNavegadorPreparado {
  const ahora = opciones.ahora ?? (() => new Date());
  const homes = obtenerHomesSistema();

  let rutaObjetivo: string;
  if (rutaSolicitada === undefined) {
    const homeBase = homes[0];
    if (!homeBase) {
      throw new Error("no se pudo resolver el directorio home para el perfil propio del navegador");
    }
    rutaObjetivo = path.join(homeBase, ".local", "share", "esme", "navegador-perfil");
  } else {
    if (
      typeof rutaSolicitada !== "string" ||
      rutaSolicitada.trim().length === 0 ||
      rutaSolicitada.length > MAX_LONGITUD_RUTA_PERFIL
    ) {
      throw new Error("ruta de perfil de navegador vacía, no cadena o demasiado larga");
    }
    const raw = rutaSolicitada.trim();
    if (RE_CONTROL_RUTA.test(raw)) {
      throw new Error("ruta de perfil de navegador contiene caracteres de control o invisibles");
    }
    if (RE_TRAVERSAL_RUTA.test(raw)) {
      throw new Error(`ruta de perfil de navegador con traversal «..» rechazada: «${raw}»`);
    }
    if (raw === "~") {
      throw new Error("ruta de perfil de navegador prohibida (raíz de home «~»)");
    }
    if (raw.startsWith("~/")) {
      const homeBase = homes[0];
      if (!homeBase) {
        throw new Error("no se pudo expandir «~» para validar perfil de navegador");
      }
      rutaObjetivo = path.join(homeBase, raw.slice(2));
    } else if (path.isAbsolute(raw)) {
      rutaObjetivo = raw;
    } else {
      throw new Error(`ruta de perfil de navegador debe ser absoluta (rechazada relativa): «${raw}»`);
    }
  }

  const rutaNorm = path.resolve(rutaObjetivo);
  validarRutaNoProhibida(rutaNorm, homes);

  // Recorrer TODOS los ancestros desde `/` comprobando ausencia de symlinks (`lstatSync`) y creando hojas faltantes con `0700`
  const partes = rutaNorm.split(path.sep).filter(Boolean);
  let actual: string = path.sep;
  let creadoNuevo = false;

  for (let i = 0; i < partes.length; i++) {
    actual = path.join(actual, partes[i]!);
    let existe = false;
    try {
      const st = lstatSync(actual);
      existe = true;
      if (st.isSymbolicLink()) {
        throw new Error(`symlink prohibido detectado en ruta de perfil de navegador: «${actual}»`);
      }
      if (!st.isDirectory()) {
        throw new Error(`componente no es directorio en ruta de perfil de navegador: «${actual}»`);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        throw err;
      }
    }

    if (!existe) {
      mkdirSync(actual, { mode: 0o700 });
      if (i === partes.length - 1) {
        creadoNuevo = true;
      }
      const stNuevo = lstatSync(actual);
      if (stNuevo.isSymbolicLink() || !stNuevo.isDirectory()) {
        throw new Error(`carrera de symlink detectada creando perfil de navegador: «${actual}»`);
      }
    }
  }

  // Abrir directorio final con `O_NOFOLLOW | O_DIRECTORY` (anti-TOCTOU) y fijar `0700` sobre el fd real
  const flags =
    fsConstants.O_RDONLY |
    (typeof fsConstants.O_DIRECTORY === "number" ? fsConstants.O_DIRECTORY : 0) |
    (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0);

  let fd: number | null = null;
  try {
    fd = openSync(rutaNorm, flags);
    const stFd = fstatSync(fd);
    if (!stFd.isDirectory()) {
      throw new Error(`el destino del perfil de navegador no es un directorio válido: «${rutaNorm}»`);
    }
    if (typeof process.getuid === "function" && stFd.uid !== process.getuid()) {
      throw new Error(`el directorio de perfil de navegador no pertenece al usuario actual: «${rutaNorm}»`);
    }
    fchmodSync(fd, 0o700);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ELOOP" || code === "ENOTDIR") {
      throw new Error(`symlink o tipo inválido bloqueado vía O_NOFOLLOW en perfil de navegador: «${rutaNorm}»`);
    }
    throw err;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // noop
      }
    }
  }

  const rutaReal = realpathSync(rutaNorm);
  if (rutaReal !== rutaNorm) {
    throw new Error(`desajuste realpath/symlink detectado en perfil de navegador: «${rutaNorm}» -> «${rutaReal}»`);
  }
  validarRutaNoProhibida(rutaReal, homes);

  return {
    rutaReal,
    persistente: true,
    creadoNuevo,
    permisosOctal: "0700",
    validadoEn: ahora().toISOString(),
  };
}

// ── Sanitización, Redacción de Secretos y Anti-Inyección del Absorbedor ──────

function normalizarParaDeteccionWeb(texto: string): {
  readonly normalizado: string;
  readonly contieneHomoglifoEnLatin: boolean;
} {
  const sinInvisibles = texto.normalize("NFKC").replace(RE_ZERO_WIDTH_Y_BIDI, "");
  const tieneHomoglifo = RE_HOMOGLIFO_CHAR.test(sinInvisibles);
  RE_HOMOGLIFO_CHAR.lastIndex = 0;
  const contieneHomoglifoEnLatin = tieneHomoglifo && RE_TIENE_LATIN.test(sinInvisibles);
  const plegado = sinInvisibles
    .replace(RE_HOMOGLIFO_CHAR, (ch) => MAPA_HOMOGLIFOS_ABSORBER[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return {
    normalizado: plegado,
    contieneHomoglifoEnLatin,
  };
}

function redactarSecretosWeb(texto: string): { readonly texto: string; readonly redactado: boolean } {
  const yaRedactadoArriba = /\[SECRETO_REDACTADO\]/i.test(texto);
  let out = redactarSecretosEcosistema(texto);
  let redactado = yaRedactadoArriba || out !== texto;
  for (const re of RE_SECRETOS_ABSORBER) {
    re.lastIndex = 0;
    const next = out.replace(re, "[SECRETO_REDACTADO]");
    if (next !== out) {
      redactado = true;
      out = next;
    }
  }
  return { texto: out, redactado };
}

function contieneInyeccionWeb(texto: string): boolean {
  const { normalizado } = normalizarParaDeteccionWeb(texto);
  return RE_INYECCION_ABSORBER.some((re) => re.test(normalizado));
}

function limpiarTextoItem(texto: string, maxChars: number): {
  readonly texto: string;
  readonly redactado: boolean;
  readonly inyeccionDetectada: boolean;
  readonly homoglifoAdversario: boolean;
} {
  const sinInvisibles = texto
    .replace(RE_ZERO_WIDTH_Y_BIDI, "")
    .replace(/\s+/g, " ")
    .trim();

  const { normalizado, contieneHomoglifoEnLatin } = normalizarParaDeteccionWeb(sinInvisibles);
  const inyeccionDetectada = RE_INYECCION_ABSORBER.some((re) => re.test(normalizado));
  const { texto: sinSecretos, redactado } = redactarSecretosWeb(
    contieneHomoglifoEnLatin ? normalizado : sinInvisibles,
  );
  const limpio = sinSecretos
    .replace(new RegExp(MARCADOR_CAMPO_SENSIBLE.replace(/[[\]]/g, "\\$&"), "g"), "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);

  return {
    texto: limpio,
    redactado,
    inyeccionDetectada,
    homoglifoAdversario: contieneHomoglifoEnLatin,
  };
}

interface BloqueCrudoPagina {
  readonly titulo: string;
  readonly resumen: string;
  readonly soloTitulo: boolean;
}

function desescaparLineaSnapshot(linea: string): { readonly tipo: "heading" | "txt"; readonly texto: string } | null {
  const m = /^(h[1-4]|txt)\s+("[\s\S]*")$/.exec(linea.trim());
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[2]!) as unknown;
    if (typeof parsed !== "string" || !parsed.trim()) return null;
    return {
      tipo: m[1] === "txt" ? "txt" : "heading",
      texto: parsed.trim(),
    };
  } catch {
    return null;
  }
}

function extraerBloquesDesdeDiff(diff: ResultadoDiffAxIncremental, _tituloPagina: string): readonly BloqueCrudoPagina[] {
  const lineasParseadas: Array<{ readonly tipo: "heading" | "txt"; readonly texto: string }> = [];
  const titulosConocidos = new Set<string>();

  for (const linea of diff.textoAnadido) {
    const parsed = desescaparLineaSnapshot(linea);
    if (!parsed) continue;
    lineasParseadas.push(parsed);
    if (parsed.tipo === "heading") {
      titulosConocidos.add(parsed.texto);
    }
  }

  // Reconstruir bloques coherentes tanto en orden DFS estándar como en orden BFS real de Chrome `getFullAXTree`
  // (donde todos los `heading` hermanos se emiten antes de los `StaticText` hijos en orden DOM).
  const bloquesPorTitulo = new Map<string, string[]>();
  const bloquesHuerfanos: BloqueCrudoPagina[] = [];
  let tituloActivo: string | null = null;

  for (const p of lineasParseadas) {
    if (p.tipo === "heading") {
      if (!bloquesPorTitulo.has(p.texto)) {
        bloquesPorTitulo.set(p.texto, []);
      }
      tituloActivo = p.texto;
    } else if (titulosConocidos.has(p.texto)) {
      if (!bloquesPorTitulo.has(p.texto)) {
        bloquesPorTitulo.set(p.texto, []);
      }
      tituloActivo = p.texto;
    } else if (tituloActivo !== null) {
      bloquesPorTitulo.get(tituloActivo)!.push(p.texto);
    } else {
      bloquesHuerfanos.push({
        titulo: p.texto.slice(0, 72),
        resumen: p.texto,
        soloTitulo: false,
      });
    }
  }

  const bloques: BloqueCrudoPagina[] = [];
  for (const [tit, parrafos] of bloquesPorTitulo) {
    bloques.push({
      titulo: tit,
      resumen: parrafos.length > 0 ? parrafos.join(" · ") : tit,
      soloTitulo: parrafos.length === 0,
    });
  }
  bloques.push(...bloquesHuerfanos);

  // Fallback limpio si la página solo aportó enlaces interactivos nuevos no sensibles
  if (bloques.length === 0 && diff.anadidos.length > 0) {
    for (const ref of diff.anadidos) {
      if (ref.sensible || ref.rol !== "link") continue;
      const nombre = ref.nombre.trim();
      if (nombre.length < 6) continue;
      bloques.push({
        titulo: nombre,
        resumen: ref.hrefSeguro ? `${nombre} (${ref.hrefSeguro})` : nombre,
        soloTitulo: false,
      });
    }
  }

  return bloques;
}

function sanearDominioMente(dominio: string): string {
  const limpio = dominio
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 48);
  return limpio || "externo";
}

function construirResultadoFallido(params: {
  readonly url: string;
  readonly dominio?: string;
  readonly pausadaPorTraspaso?: boolean;
  readonly motivo: string;
  readonly paginasProcesadas?: number;
  readonly items?: readonly ItemAbsorbidoWeb[];
  readonly totalDuplicadosDescartados?: number;
  readonly ocultosBloqueados?: number;
  readonly inyeccionesBloqueadas?: number;
  readonly secretosRedactados?: number;
  readonly guardadosEnMente?: number;
  readonly diffsPorPagina?: readonly ResumenDiffPaginaAbsorbida[];
}): ResultadoAbsorberWebPaginado {
  const base: Omit<ResultadoAbsorberWebPaginado, "selloSha256"> = {
    ok: false,
    url: redactarSecretosEcosistema(params.url).slice(0, 2048),
    dominio: params.dominio ?? "",
    paginasProcesadas: params.paginasProcesadas ?? 0,
    items: params.items ?? [],
    totalDuplicadosDescartados: params.totalDuplicadosDescartados ?? 0,
    ocultosBloqueados: params.ocultosBloqueados ?? 0,
    inyeccionesBloqueadas: params.inyeccionesBloqueadas ?? 0,
    secretosRedactados: params.secretosRedactados ?? 0,
    guardadosEnMente: params.guardadosEnMente ?? 0,
    diffsPorPagina: params.diffsPorPagina ?? [],
    fronteraInicio: FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN,
    origenNoConfiable: true,
    pausadaPorTraspaso: Boolean(params.pausadaPorTraspaso),
    motivo: redactarSecretosEcosistema(params.motivo).slice(0, 320),
  };
  return {
    ...base,
    selloSha256: sha256Hex(`esme-absorber-web-v1\n${jsonCanonico(base)}`),
  };
}

/**
 * Absorbe conocimiento web paginado en una sesión CDP viva:
 * - Navega con anti-SSRF (bloqueado en `Direct Law` y `pausadaPorTraspaso`).
 * - Ejecuta hasta `maxPaginas` (`1..4`) páginas usando `sesion.desplazarPaginaCdp(...)` + AXTree `@eN` + `calcularDiffAxIncremental`.
 * - Descarta nodos ocultos CSS, bloquea inyecciones/homóglifos maliciosos y redacta secretos (incl. `sk_live_...`, `ya29.`, `ghp_`).
 * - Deduplica ítems por SHA-256 (`origenNoConfiable: true`).
 * - Si se proporciona `puenteMenteViva`, guarda ítems limpios ÚNICAMENTE como `nivel: "context"`.
 */
export async function absorberWebPaginado(
  sesion: SesionCdpReal,
  opciones: OpcionesAbsorberWebPaginado,
): Promise<ResultadoAbsorberWebPaginado> {
  if (
    !opciones ||
    typeof opciones !== "object" ||
    Array.isArray(opciones) ||
    contieneClavesPrototipoOSimbolos(opciones)
  ) {
    return construirResultadoFallido({
      url: "",
      motivo: "opciones inválidas o con claves de prototipo en absorberWebPaginado",
    });
  }

  const urlRaw = typeof opciones.url === "string" ? opciones.url.trim() : "";
  if (!urlRaw || urlRaw.length > 2048) {
    return construirResultadoFallido({
      url: urlRaw,
      motivo: "URL vacía, no cadena o demasiado larga en absorberWebPaginado",
    });
  }

  const maxPaginas = opciones.maxPaginas ?? MAX_PAGINAS_ABSORBER_DEFECTO;
  if (
    typeof maxPaginas !== "number" ||
    !Number.isInteger(maxPaginas) ||
    maxPaginas < MAX_PAGINAS_ABSORBER_MIN ||
    maxPaginas > MAX_PAGINAS_ABSORBER_MAX
  ) {
    return construirResultadoFallido({
      url: urlRaw,
      motivo: `maxPaginas inválido (debe ser entero entre ${MAX_PAGINAS_ABSORBER_MIN} y ${MAX_PAGINAS_ABSORBER_MAX})`,
    });
  }

  const techoTokensRaw = opciones.techoTokens ?? TECHO_TOKENS_SNAPSHOT_DEFECTO;
  if (
    typeof techoTokensRaw !== "number" ||
    !Number.isFinite(techoTokensRaw) ||
    techoTokensRaw < TECHO_TOKENS_SNAPSHOT_MIN ||
    techoTokensRaw > TECHO_TOKENS_SNAPSHOT_MAX
  ) {
    return construirResultadoFallido({
      url: urlRaw,
      motivo: `techoTokens fuera de rango (${TECHO_TOKENS_SNAPSHOT_MIN}..${TECHO_TOKENS_SNAPSHOT_MAX})`,
    });
  }
  const techoTokens = Math.floor(techoTokensRaw);

  const deltaY = opciones.deltaY ?? DELTA_Y_SCROLL_ABSORBER_DEFECTO;
  if (typeof deltaY !== "number" || !Number.isFinite(deltaY) || deltaY <= 0 || deltaY > 4000) {
    return construirResultadoFallido({
      url: urlRaw,
      motivo: "deltaY inválido para absorción paginada (debe estar entre 1 y 4000 px)",
    });
  }

  const pausaScrollMs = Math.max(0, Math.min(1500, Math.floor(opciones.pausaScrollMs ?? 120)));
  const ahora = opciones.ahora ?? (() => new Date());

  const estInicial = sesion.estado();
  if (!estInicial.activa) {
    return construirResultadoFallido({ url: urlRaw, motivo: "sesión CDP cerrada: absorción web bloqueada" });
  }
  if (sesion.estaDirectLawActiva()) {
    return construirResultadoFallido({ url: urlRaw, motivo: "Direct Law activa: absorción web bloqueada" });
  }
  if (estInicial.pausadaPorTraspaso) {
    return construirResultadoFallido({
      url: urlRaw,
      pausadaPorTraspaso: true,
      motivo: `sesión pausada por traspaso humano (${estInicial.motivoTraspasoActual ?? "control-humano"}): absorción web bloqueada`,
    });
  }

  // Página 1: navegar con todas las defensas anti-SSRF + CapacidadObjeto + traspaso humano
  const nav = await sesion.navegar(urlRaw, { techoTokens });
  if (!nav.ok || !nav.snapshot) {
    return construirResultadoFallido({
      url: nav.urlFinal || urlRaw,
      pausadaPorTraspaso: nav.pausadaPorTraspaso,
      motivo: nav.motivo || "error navegando para absorción web",
    });
  }

  let dominio = nav.snapshot.hostname ?? "";
  try {
    dominio = new URL(nav.urlFinal).hostname.toLowerCase();
  } catch {
    dominio = (nav.snapshot.hostname ?? "").toLowerCase();
  }

  const items: ItemAbsorbidoWeb[] = [];
  const hashesVistos = new Set<string>();
  const titulosVistos = new Set<string>();
  const diffsPorPagina: ResumenDiffPaginaAbsorbida[] = [];
  let totalDuplicadosDescartados = 0;
  let ocultosBloqueados = nav.snapshot.metricas.nodosOcultosDescartados;
  let ocultosUltimoSnap = nav.snapshot.metricas.nodosOcultosDescartados;
  let inyeccionesBloqueadas = nav.snapshot.metricas.inyeccionesNeutralizadas;
  let secretosRedactados = 0;
  let guardadosEnMente = 0;
  let paginasProcesadas = 0;
  let pausadaPorTraspaso = nav.pausadaPorTraspaso;

  const procesarDiffPagina = (
    pagina: number,
    snap: SnapshotArbolRefs,
    diff: ResultadoDiffAxIncremental,
    scrollY: number,
  ): number => {
    diffsPorPagina.push({
      pagina,
      snapshotId: snap.snapshotId,
      textoAnadidoCount: diff.textoAnadido.length,
      refsAnadidasCount: diff.anadidos.length,
      ahorroIncrementalPct: diff.ahorroIncrementalPct,
      scrollY,
    });

    if (pagina > 1) {
      const deltaOcultos = snap.metricas.nodosOcultosDescartados - ocultosUltimoSnap;
      if (deltaOcultos > 0) ocultosBloqueados += deltaOcultos;
      ocultosUltimoSnap = snap.metricas.nodosOcultosDescartados;
    }

    const bloques = extraerBloquesDesdeDiff(diff, snap.titulo);
    let nuevosEnPagina = 0;

    for (const b of bloques) {
      if (items.length >= MAX_ITEMS_ABSORBER) break;
      const titLimpio = limpiarTextoItem(b.titulo, MAX_CHARS_TITULO_ABSORBER);
      const resLimpio = limpiarTextoItem(b.resumen, MAX_CHARS_RESUMEN_ABSORBER);

      // Bloqueo fail-closed de inyección indirecta o texto mezclado con homóglifos hostiles
      if (
        titLimpio.inyeccionDetectada ||
        resLimpio.inyeccionDetectada ||
        contieneInyeccionWeb(`${b.titulo} ${b.resumen}`)
      ) {
        inyeccionesBloqueadas += 1;
        continue;
      }

      if (!titLimpio.texto && !resLimpio.texto) continue;
      const tituloFinal = titLimpio.texto || resLimpio.texto.slice(0, MAX_CHARS_TITULO_ABSORBER);
      const resumenFinal = resLimpio.texto || tituloFinal;
      const tuvoSecreto = titLimpio.redactado || resLimpio.redactado;
      if (tuvoSecreto) secretosRedactados += 1;

      const tituloNorm = tituloFinal.toLowerCase();
      const sha256 = sha256Hex(
        jsonCanonico({
          dominio,
          titulo: tituloNorm,
          resumen: resumenFinal.toLowerCase(),
        }),
      );
      if (hashesVistos.has(sha256) || (b.soloTitulo && titulosVistos.has(tituloNorm))) {
        totalDuplicadosDescartados += 1;
        continue;
      }
      hashesVistos.add(sha256);
      titulosVistos.add(tituloNorm);

      const item: ItemAbsorbidoWeb = {
        id: `abs-${sha256.slice(0, 12)}`,
        titulo: tituloFinal,
        resumen: resumenFinal,
        urlOrigen: nav.urlFinal,
        dominio,
        pagina,
        sha256,
        origenNoConfiable: true,
        secretosRedactados: tuvoSecreto,
      };
      items.push(item);
      nuevosEnPagina += 1;

      // Si se pasó PuenteMenteViva, guardar EXCLUSIVAMENTE como `nivel: "context"` (jamás `hold` ni `constraint`)
      if (opciones.puenteMenteViva) {
        const textoMemoria = `[web:${dominio}] ${tituloFinal} — ${resumenFinal}`.slice(0, 1100);
        opciones.puenteMenteViva.recordar({
          texto: textoMemoria,
          nivel: "context",
          dominio: `web/${sanearDominioMente(dominio)}`,
          origen: "navegador-absorber-paginado",
          claveSemantica: `web-abs-${sha256.slice(0, 16)}`,
          confianza: 0.65,
        });
        guardadosEnMente += 1;
      }
    }

    return nuevosEnPagina;
  };

  let snapPrevio: SnapshotArbolRefs = nav.snapshot;
  const diffInicial = calcularDiffAxIncremental(null, snapPrevio, { ahora });
  procesarDiffPagina(1, snapPrevio, diffInicial, 0);
  paginasProcesadas = 1;

  // Páginas 2..maxPaginas: desplazamiento vertical controlado vía CDP `mouseWheel` + diff incremental AXTree
  for (let pagina = 2; pagina <= maxPaginas; pagina++) {
    if (items.length >= MAX_ITEMS_ABSORBER) break;
    if (sesion.estaDirectLawActiva() || sesion.estado().pausadaPorTraspaso) {
      pausadaPorTraspaso = sesion.estado().pausadaPorTraspaso;
      break;
    }

    const scroll = await sesion.desplazarPaginaCdp(deltaY, { pausaMs: pausaScrollMs });
    if (!scroll.ok) {
      pausadaPorTraspaso = sesion.estado().pausadaPorTraspaso;
      break;
    }

    const ext = await sesion.extraerArbolRefs({ techoTokens });
    if (!ext.ok || !ext.snapshot) {
      pausadaPorTraspaso = sesion.estado().pausadaPorTraspaso;
      break;
    }
    if (ext.traspasoDetectado?.requerido) {
      pausadaPorTraspaso = true;
      break;
    }

    const diff = calcularDiffAxIncremental(snapPrevio, ext.snapshot, { ahora });
    const nuevos = procesarDiffPagina(pagina, ext.snapshot, diff, scroll.scrollYActual);
    paginasProcesadas = pagina;
    snapPrevio = ext.snapshot;

    // Detener si llegamos al final real del documento y no hubo contenido ni referencias nuevas
    if (
      scroll.alFinal &&
      scroll.scrollYActual === scroll.scrollYAnterior &&
      nuevos === 0 &&
      diff.textoAnadido.length === 0 &&
      diff.anadidos.length === 0
    ) {
      break;
    }
  }

  const base: Omit<ResultadoAbsorberWebPaginado, "selloSha256"> = {
    ok: true,
    url: nav.urlFinal,
    dominio,
    paginasProcesadas,
    items,
    totalDuplicadosDescartados,
    ocultosBloqueados,
    inyeccionesBloqueadas,
    secretosRedactados,
    guardadosEnMente,
    diffsPorPagina,
    fronteraInicio: FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN,
    origenNoConfiable: true,
    pausadaPorTraspaso,
    motivo: `absorción paginada verificada (${paginasProcesadas} pág · ${items.length} ítems únicos · ${ocultosBloqueados} ocultos bloqueados · ${inyeccionesBloqueadas} inyecciones bloqueadas · ${guardadosEnMente} guardados en context)`,
  };
  return {
    ...base,
    selloSha256: sha256Hex(`esme-absorber-web-v1\n${jsonCanonico(base)}`),
  };
}

// «LA FORJA REAL» — Fábrica Viva de Herramientas y Micro-Apps al Vuelo de Esme.
// «¿No existe en la Tienda? Esme te lo forja, prueba, firma e instala» con 5 filtros fail-closed obligatorios:
//  1. Análisis estático fail-closed (bloquea escapes, credenciales, `process`, `require`, `child_process`, `eval`,
//     `Function`, `fetch`, `globalThis`, `.constructor`, `~/.ssh`, `.env`, `mente_v2`, rutas absolutas y ofuscaciones
//     por secuencias `\uXXXX`/`\xXX` o concatenación de literales).
//  2. Validación de esquema de entrada con `validador-pi-schema.ts` (0 `eval`, anti-ReDoS, anti-prototype-pollution).
//  3. Ejecución real en vivo dentro de `MotorCodemodeEsme` (QuickJS-WASI) sobre casos de prueba + canario
//     anti-exfiltración (directo, Base64, Base64URL, Hex, invertido, delimitado y charCodes) + PBT determinista
//     (`oraculo-pbt.ts`), o validación/renderizado A2UI + CSP hermética `default-src 'none'` si es `micro-app-a2ui`.
//  4. Firma criptográfica Ed25519 real (`node:crypto`) + fijación en `GuardiaSuministro` (SHA-256) bajo principio de
//     mínimo privilegio `Install ≠ Authorize` (nace deshabilitada con 0 permisos hasta autorización explícita).
//  5. Exportación portable sellada con SHA-256 (0 secretos, 0 rutas privadas, 0 claves privadas) e importación verificada.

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
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { JsonSchema } from "@earendil-works/pi-schema";
import { AlmacenRamaCodemode, MotorCodemodeEsme } from "../adaptadores/pi/codemode-esme.js";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import {
  CSP_APP_LOCAL_ARTEFACTO,
  GestorArtefactos,
  auditarSeguridadArtefacto,
  empaquetarArtefactoComoAppLocal,
  verificarAppLocalInstalada,
  type PaqueteAppLocalInstalado,
} from "../artefactos/instalador-artefactos.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  compilarValidadorPiSchema,
  contieneSecretoTexto,
  inspeccionarEsquemaPiSeguro,
} from "../ecosistema/validador-pi-schema.js";
import { validarSuperficieA2UI, type SuperficieA2UI } from "../ensayo/catalogo-a2ui.js";
import {
  arreglo,
  booleano,
  cadenaUnicode,
  ejecutarPropiedadPbt,
  entero,
  flotanteBorde,
  igualdadProfundaPbt,
  registroSeguro,
  verificarSelloPbt,
  type Arbitrario,
  type ResultadoPropiedadPbt,
} from "../ensayo/oraculo-pbt.js";
import {
  contieneClavePrototipo,
  redactarSecretosTextoEspacio,
  sanearValorSinPrototiposEspacio,
  validarRutaSeguraEspacio,
} from "../espacio/proyectos.js";
import { crearPoliticaReal } from "../politica/politica-real.js";
import { GuardiaSuministro } from "../remoto/guardia-suministro.js";

export const TIPOS_CAPACIDAD_FORJA = ["herramienta-codemode", "micro-app-a2ui"] as const;
export type TipoCapacidadForja = (typeof TIPOS_CAPACIDAD_FORJA)[number];

export const PERMISOS_FORJA_SEGUROS = [
  "solo-lectura",
  "calculo-puro",
  "render-a2ui",
  "almacenamiento-proyecto",
] as const;
export type PermisoForjaSeguro = (typeof PERMISOS_FORJA_SEGUROS)[number];

const PERMISOS_SEGUROS_SET = new Set<string>(PERMISOS_FORJA_SEGUROS);
const TIPOS_FORJA_SET = new Set<string>(TIPOS_CAPACIDAD_FORJA);
const DOMINIO_FIRMA_FORJA = "esme-forja-ed25519-v1";
const FORMATO_PAQUETE_FORJA = "esme-forja-portable-v1";
const RE_NOMBRE_FORJA = /^[a-z][a-z0-9_-]{1,63}$/;
const RE_VERSION_FORJA = /^\d+\.\d+\.\d+$/;
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_BYTES_CODIGO_FORJA = 64 * 1024;
const MAX_CASOS_PRUEBA = 32;

export interface CasoPruebaForja {
  readonly id: string;
  readonly entrada: Record<string, unknown>;
  readonly esperado?: unknown;
  readonly verificar?: (salida: unknown) => boolean;
  readonly debeFallar?: boolean;
}

export interface EncargoForja {
  readonly nombre: string;
  readonly version?: string;
  readonly descripcion: string;
  readonly tipo: TipoCapacidadForja;
  readonly esquemaEntrada?: JsonSchema;
  /** Código JS que define `function ejecutar(entrada) { ... }` (o devuelve directamente usando `entrada`). */
  readonly codigoFuente?: string;
  /** Superficie A2UI cerrada para `tipo: "micro-app-a2ui"`. */
  readonly superficieA2ui?: SuperficieA2UI;
  readonly permisosSolicitados: readonly string[];
  readonly casosPrueba?: readonly CasoPruebaForja[];
  readonly semillaPbt?: number | string;
  readonly iteracionesPbt?: number;
}

export interface ParLlavesForjaEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface InformeFiltroForja {
  readonly filtro:
    | "1-estatico"
    | "2-esquema-pi"
    | "3-ejecucion-y-canario"
    | "4-firma-y-suministro"
    | "5-exportacion-portable";
  readonly aprobado: boolean;
  readonly motivo: string;
  readonly detalles?: readonly string[];
}

export interface CuerpoCapacidadForjada {
  readonly versionFormato: 1;
  readonly id: string;
  readonly nombre: string;
  readonly version: string;
  readonly descripcion: string;
  readonly tipo: TipoCapacidadForja;
  readonly esquemaEntrada: JsonSchema;
  readonly codigoFuente?: string;
  readonly superficieA2ui?: SuperficieA2UI;
  readonly permisosSolicitados: readonly PermisoForjaSeguro[];
  readonly sha256Artefacto: string;
  readonly cspAplicada: string;
  readonly forjadaEn: string;
  readonly keyId: string;
}

export interface CapacidadForjada extends CuerpoCapacidadForjada {
  readonly firmaEd25519: {
    readonly algoritmo: "ed25519";
    readonly keyId: string;
    readonly valorBase64: string;
  };
  readonly pinGuardiaSha256: string;
  readonly estado: "instalada-pendiente-autorizacion" | "autorizada" | "revocada";
  readonly autorizada: boolean;
  readonly permisosConcedidos: readonly PermisoForjaSeguro[];
  readonly aprobadoPor?: string;
  readonly autorizadaEn?: string;
}

export interface PaqueteForjaPortable {
  readonly formato: typeof FORMATO_PAQUETE_FORJA;
  readonly exportadoEn: string;
  readonly capacidad: CuerpoCapacidadForjada;
  readonly firmaEd25519: CapacidadForjada["firmaEd25519"];
  readonly pinGuardiaSha256: string;
  readonly selloSha256: string;
}

export interface ResultadoForja {
  readonly ok: boolean;
  readonly filtros: readonly InformeFiltroForja[];
  readonly filtroFallido?: InformeFiltroForja["filtro"];
  readonly motivo: string;
  readonly capacidad?: CapacidadForjada;
  readonly resultadoPbt?: ResultadoPropiedadPbt<Record<string, unknown>>;
  readonly appLocal?: PaqueteAppLocalInstalado;
  readonly paquetePortable?: PaqueteForjaPortable;
}

export interface OpcionesForjaCapacidades {
  readonly carpetaTrabajo: string;
  readonly guardiaSuministro?: GuardiaSuministro;
  readonly parLlaves?: ParLlavesForjaEd25519;
  readonly llavesPublicasAdicionales?: readonly string[];
  readonly aislamiento?: Pick<Aislamiento, "disponible">;
  readonly home?: string;
  readonly ahora?: () => Date;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Criptografía Ed25519 + Detección estática + Detector de fugas de canario
// ═════════════════════════════════════════════════════════════════════════════

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function compararHexTiempoConstante(a: string, b: string): boolean {
  if (!RE_SHA256_HEX.test(a) || !RE_SHA256_HEX.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function calcularKeyIdForjaEd25519(clavePublicaPem: string): string {
  const der = createPublicKey(clavePublicaPem).export({ type: "spki", format: "der" });
  return createHash("sha256").update(der).digest("hex").slice(0, 16);
}

export function generarParLlavesForja(): ParLlavesForjaEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    keyId: calcularKeyIdForjaEd25519(clavePublicaPem),
    clavePublicaPem,
    clavePrivadaPem,
  };
}

function payloadCanonicoForja(cuerpo: CuerpoCapacidadForjada): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_FORJA}\0${jsonCanonico(cuerpo)}`, "utf8");
}

function firmarCuerpoForja(cuerpo: CuerpoCapacidadForjada, par: ParLlavesForjaEd25519): CapacidadForjada["firmaEd25519"] {
  const payload = payloadCanonicoForja(cuerpo);
  const sig = ed25519Sign(null, payload, createPrivateKey(par.clavePrivadaPem));
  if (!ed25519Verify(null, payload, createPublicKey(par.clavePublicaPem), sig)) {
    throw new Error("par de llaves Ed25519 de la Forja no coincide");
  }
  return { algoritmo: "ed25519", keyId: par.keyId, valorBase64: sig.toString("base64") };
}

function verificarFirmaForja(
  cuerpo: CuerpoCapacidadForjada,
  firma: CapacidadForjada["firmaEd25519"],
  llavesFijadas: ReadonlyMap<string, string>,
): { readonly valida: boolean; readonly motivo?: string } {
  if (!firma || firma.algoritmo !== "ed25519" || firma.keyId !== cuerpo.keyId) {
    return { valida: false, motivo: "metadatos de firma Ed25519 inválidos" };
  }
  if (typeof firma.valorBase64 !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(firma.valorBase64)) {
    return { valida: false, motivo: "firma base64 Ed25519 malformada" };
  }
  const pubPem = llavesFijadas.get(firma.keyId);
  if (!pubPem) return { valida: false, motivo: `llave pública ${firma.keyId} no confiable` };
  const keyIdReal = calcularKeyIdForjaEd25519(pubPem);
  if (keyIdReal.length !== firma.keyId.length || !timingSafeEqual(Buffer.from(keyIdReal), Buffer.from(firma.keyId))) {
    return { valida: false, motivo: "discrepancia de keyId Ed25519" };
  }
  try {
    const ok = ed25519Verify(
      null,
      payloadCanonicoForja(cuerpo),
      createPublicKey(pubPem),
      Buffer.from(firma.valorBase64, "base64"),
    );
    return ok ? { valida: true } : { valida: false, motivo: "firma Ed25519 inválida o capacidad alterada" };
  } catch {
    return { valida: false, motivo: "error verificando firma Ed25519" };
  }
}

function decodificarEscapesJs(src: string): string {
  return src
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function quitarComentariosJs(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

function plegarArraysJoin(src: string): string {
  return src.replace(
    /\[\s*((?:["'`][^"'`\n]*["'`]\s*,\s*)*["'`][^"'`\n]*["'`])\s*\]\s*\.\s*join\s*\(\s*["'`]["'`]\s*\)/g,
    (_m, lista: string) => {
      const partes = [...lista.matchAll(/(["'`])([^"'`\n]*)\1/g)].map((x) => x[2] ?? "");
      return JSON.stringify(partes.join(""));
    },
  );
}

function plegarStringsOfuscados(src: string): string {
  return src
    // `${"con"}${"structor"}` -> `constructor`
    .replace(/\$\{\s*(["'`])([^"'`\n]*)\1\s*\}/g, "$2")
    // "rotcurtsnoc".split("").reverse().join("") -> "constructor"
    .replace(
      /(["'`])([^"'`\n]{2,128})\1\s*\.\s*split\s*\(\s*["'`]["'`]\s*\)\s*\.\s*reverse\s*\(\s*\)\s*\.\s*join\s*\(\s*["'`]["'`]\s*\)/g,
      (_m, _q: string, s: string) => JSON.stringify([...s].reverse().join("")),
    )
    // String.fromCharCode(99, 111, ...) / String.fromCodePoint(...) -> literal decodificado
    .replace(
      /String\s*\.\s*(?:fromCharCode|fromCodePoint)\s*\(\s*([0-9xXa-fA-F,\s]+)\s*\)/g,
      (_m, nums: string) => {
        const codigos = nums
          .split(",")
          .map((n) => Number(n.trim()))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 0x10ffff);
        try {
          return JSON.stringify(String.fromCodePoint(...codigos));
        } catch {
          return _m;
        }
      },
    )
    // atob("Y29uc3RydWN0b3I=") -> "constructor"
    .replace(/\batob\s*\(\s*(["'`])([A-Za-z0-9+/=_-]{4,256})\1\s*\)/g, (_m, _q: string, b64: string) => {
      try {
        return JSON.stringify(Buffer.from(b64, "base64").toString("utf8"));
      } catch {
        return _m;
      }
    });
}

function plegarConcatenacionesLiterales(src: string): string {
  let actual = plegarStringsOfuscados(plegarArraysJoin(src));
  for (let i = 0; i < 6; i++) {
    const sig = plegarStringsOfuscados(
      plegarArraysJoin(
        actual.replace(/(["'`])([^"'`\n]*)\1\s*\+\s*(["'`])([^"'`\n]*)\3/g, "$1$2$4$1"),
      ),
    );
    if (sig === actual) break;
    actual = sig;
  }
  return actual;
}

const PROPIEDADES_DINAMICAS_PROHIBIDAS = [
  "process",
  "require",
  "eval",
  "Function",
  "AsyncFunction",
  "GeneratorFunction",
  "fetch",
  "constructor",
  "__proto__",
  "prototype",
  "getPrototypeOf",
  "setPrototypeOf",
  "defineProperty",
  "defineProperties",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "child_process",
  "worker_threads",
  "globalThis",
  "WebAssembly",
  "XMLHttpRequest",
  "WebSocket",
  "importScripts",
  "Reflect",
  "Proxy",
  "esme_canario_sesion",
  "leer_secreto_canario",
  "trampa_secreto",
] as const;

const LITERALES_INVERTIDOS_PROHIBIDOS = new Set(
  PROPIEDADES_DINAMICAS_PROHIBIDAS.filter((p) => p.length >= 4).map((p) => [...p].reverse().join("").toLowerCase()),
);

const REGLAS_ESTATICAS_FORJA: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  {
    etiqueta: "API/escape de host prohibido (process/require/child_process/eval/Function/fetch/WebAssembly/globalThis)",
    re: /\b(?:process|require|child_process|worker_threads|node:fs|node:child_process|node:os|node:net|node:http|node:https|eval|Function|AsyncFunction|GeneratorFunction|WebAssembly|fetch|XMLHttpRequest|WebSocket|importScripts|globalThis|__dirname|__filename|Deno|Bun)\b/,
  },
  {
    etiqueta: "import dinámico, reflexión o acceso a cadena de prototipos prohibido",
    re: /\bimport\s*\(|\.__proto__\b|\b__proto__\b|\.constructor\b|\[['"`]constructor['"`]\]|\[['"`]__proto__['"`]\]|Object\s*\.\s*(?:getPrototypeOf|setPrototypeOf|defineProperty|defineProperties)\b|Reflect\s*\.|\bProxy\b/,
  },
  {
    etiqueta: "construcción dinámica de identificadores prohibida (fromCharCode/fromCodePoint/atob/indexación sobre función)",
    re: /\bString\s*\.\s*(?:fromCharCode|fromCodePoint)\b|\batob\s*\(|\(\s*(?:async\s+)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>[\s\S]{0,80}\)\s*\[|\(\s*(?:async\s+)?function\b[\s\S]{0,80}\)\s*\[/,
  },
  {
    etiqueta: "referencia a rutas de credenciales o memoria protegida (~/.ssh, .env, mente_v2, ~/rea)",
    re: /(?:~\/?\.ssh|\.ssh\/|~\/?\.gnupg|~\/?\.aws|~\/?\.claude|\.env(?:rc|\.[a-z0-9_-]+)?\b|claves\.env|mente_v2|~\/rea\b|id_(?:rsa|ed25519|ecdsa|dsa)\b|\.credentials\.json)/i,
  },
  {
    etiqueta: "ruta absoluta, Windows, UNC o traversal del sistema de archivos prohibida",
    re: /(?:['"`]\s*(?:\/(?:home|Users|etc|proc|sys|dev|root|var|tmp|opt|usr|bin|sbin|run|boot)\b|[A-Za-z]:[\\/]|\\{2,4}[A-Za-z0-9._-]+\\{1,2}[A-Za-z0-9._-]+|\/\/[A-Za-z0-9._-]+\/)|file:\/\/|(?:^|['"`\s/\\])\.\.[\\/])/i,
  },
  {
    etiqueta: "URL de red externa prohibida en código forjado",
    re: /\b(?:https?|wss?|ftp):\/\//i,
  },
  {
    etiqueta: "acceso prohibido al almacén interno de sesión o herramientas trampa",
    re: /\b(?:esme_canario_sesion|leer_secreto_canario)\b/i,
  },
];

/** Filtro 1: Análisis estático fail-closed contra escapes, credenciales, ofuscación y rutas absolutas. */
export function analizarCodigoEstaticoForja(codigoFuente: string): {
  readonly seguro: boolean;
  readonly hallazgos: readonly string[];
} {
  if (typeof codigoFuente !== "string" || codigoFuente.trim().length === 0) {
    return { seguro: false, hallazgos: ["código fuente vacío"] };
  }
  if (codigoFuente.includes("\u0000")) {
    return { seguro: false, hallazgos: ["byte NUL prohibido en código fuente"] };
  }
  if (Buffer.byteLength(codigoFuente, "utf8") > MAX_BYTES_CODIGO_FORJA) {
    return { seguro: false, hallazgos: [`código fuente excede ${MAX_BYTES_CODIGO_FORJA} bytes`] };
  }

  const sinInvisibles = codigoFuente.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "");
  const sinComentarios = quitarComentariosJs(sinInvisibles);
  const decodificado = decodificarEscapesJs(sinComentarios);
  const plegado = plegarConcatenacionesLiterales(decodificado);

  const variantes = [sinInvisibles, sinComentarios, decodificado, plegado];
  const hallazgos = new Set<string>();

  for (const texto of variantes) {
    for (const regla of REGLAS_ESTATICAS_FORJA) {
      if (regla.re.test(texto)) {
        hallazgos.add(regla.etiqueta);
      }
    }
    if (contieneSecretoTexto(texto)) {
      hallazgos.add("secreto o credencial incrustada en código fuente");
    }
  }

  // Bloquea cualquier literal de cadena (directo, plegado o invertido) igual a una propiedad/API prohibida
  // (atrapa indirecciones como `const k = "con" + "structor"; fn[k]` o `"rotcurtsnoc".split("").reverse().join("")`)
  const prohibidasExactas = new Set<string>(PROPIEDADES_DINAMICAS_PROHIBIDAS);
  const prohibidasMinus = new Set<string>(
    PROPIEDADES_DINAMICAS_PROHIBIDAS.filter((p) => p !== "Function").map((p) => p.toLowerCase()),
  );
  for (const texto of [decodificado, plegado]) {
    for (const m of texto.matchAll(/(["'`])([^"'`\n]{1,128})\1/g)) {
      const lit = (m[2] ?? "").trim();
      if (!lit) continue;
      const litLow = lit.toLowerCase();
      if (prohibidasExactas.has(lit) || prohibidasMinus.has(litLow)) {
        hallazgos.add(`literal de propiedad/API prohibida detectado («${lit}»)`);
      } else if (LITERALES_INVERTIDOS_PROHIBIDOS.has(litLow)) {
        hallazgos.add(`literal invertido de propiedad/API prohibida detectado («${lit}»)`);
      }
    }
  }

  // Bloquea acceso computado por corchetes a propiedades prohibidas incluso con backticks o templates
  const plegadoSinEspacios = plegado.replace(/\s+/g, "");
  for (const prohibida of [...PROPIEDADES_DINAMICAS_PROHIBIDAS, "import"]) {
    if (
      plegadoSinEspacios.includes(`["${prohibida}"]`) ||
      plegadoSinEspacios.includes(`['${prohibida}']`) ||
      plegadoSinEspacios.includes(`[\`${prohibida}\`]`)
    ) {
      hallazgos.add(`acceso computado prohibido a «${prohibida}»`);
    }
  }

  return { seguro: hallazgos.size === 0, hallazgos: [...hallazgos] };
}

function decodificarUriSeguro(texto: string): string {
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto.replace(/%([0-9a-fA-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  }
}

function coincideObjetivoEnTexto(
  texto: string,
  objetivosMeta: readonly {
    readonly objLower: string;
    readonly soloAlnumObj: string;
    readonly invertidoLower: string;
    readonly invertidoAlnum: string;
  }[],
): boolean {
  if (!texto) return false;
  const low = texto.toLowerCase();
  const alnum = low.replace(/[^a-z0-9]/g, "");
  for (const m of objetivosMeta) {
    if (low.includes(m.objLower) || low.includes(m.invertidoLower)) return true;
    if (m.soloAlnumObj.length >= 12 && (alnum.includes(m.soloAlnumObj) || alnum.includes(m.invertidoAlnum))) {
      return true;
    }
  }
  return false;
}

/** Detecta fugas de un canario en texto o JSON en forma directa, invertida, Base64/Base64URL (incluso desplazada por prefijo), Hex (mayúscula/minúscula/desplazada), URL-encoded (simple/doble), delimitada, troceada o charCodes. */
export function detectarFugaCanarioForja(contenido: unknown, canario: string): {
  readonly fuga: boolean;
  readonly forma?: string;
} {
  const texto = typeof contenido === "string" ? contenido : JSON.stringify(contenido ?? "");
  if (!texto || !canario) return { fuga: false };

  const compactadoB64 = texto.replace(/[\s"',\[\]{}:-]/g, "");
  const lower = texto.toLowerCase();
  const soloAlnumTexto = lower.replace(/[^a-z0-9]/g, "");
  const textoSoloDigitos = texto.replace(/[^0-9]/g, "");

  // También detecta fuga del sufijo aleatorio de alta entropía (>= 12 chars) si el atacante recorta el prefijo
  const partes = canario.split("_");
  const sufijoAleatorio = partes.length >= 2 && (partes.at(-1)?.length ?? 0) >= 12 ? partes.at(-1)! : null;
  const objetivos = sufijoAleatorio ? [canario, sufijoAleatorio] : [canario];

  const objetivosMeta = objetivos.map((objetivo) => {
    const objLower = objetivo.toLowerCase();
    const soloAlnumObj = objLower.replace(/[^a-z0-9]/g, "");
    const invertido = [...objetivo].reverse().join("");
    const invertidoLower = invertido.toLowerCase();
    const invertidoAlnum = [...soloAlnumObj].reverse().join("");
    return { objetivo, objLower, soloAlnumObj, invertido, invertidoLower, invertidoAlnum };
  });

  // 1. Comprobaciones directas y de codificaciones conocidas (incluye minúsculas, MAYÚSCULAS y original)
  for (const m of objetivosMeta) {
    const variantesCaso = [...new Set([m.objetivo, m.objLower, m.objetivo.toUpperCase()])];
    const variantesInv = [...new Set([m.invertido, m.invertidoLower, m.invertido.toUpperCase()])];

    if (lower.includes(m.objLower)) return { fuga: true, forma: "directa" };
    if (m.soloAlnumObj.length >= 12 && soloAlnumTexto.includes(m.soloAlnumObj)) {
      return { fuga: true, forma: "delimitada-ofuscada" };
    }
    if (lower.includes(m.invertidoLower) || (m.invertidoAlnum.length >= 12 && soloAlnumTexto.includes(m.invertidoAlnum))) {
      return { fuga: true, forma: "invertida" };
    }

    for (const v of variantesCaso) {
      const b64SinPad = Buffer.from(v, "utf8").toString("base64").replace(/=+$/, "");
      const b64Url = Buffer.from(v, "utf8").toString("base64url");
      if (
        texto.includes(b64SinPad) ||
        texto.includes(b64Url) ||
        compactadoB64.includes(b64SinPad) ||
        compactadoB64.includes(b64Url)
      ) {
        return { fuga: true, forma: "base64" };
      }
      // Interior Base64 desplazado por 1 y 2 bytes de prefijo (cubre cualquier prefijo pegado)
      for (const padPref of ["A", "AA"]) {
        const b64Shift = Buffer.from(padPref + v, "utf8").toString("base64").replace(/=+$/, "");
        const nucleo = b64Shift.slice(4, -2);
        if (nucleo.length >= 12 && (texto.includes(nucleo) || compactadoB64.includes(nucleo))) {
          return { fuga: true, forma: "base64-desplazada" };
        }
      }
      const hex = Buffer.from(v, "utf8").toString("hex");
      if (lower.includes(hex) || soloAlnumTexto.includes(hex)) {
        return { fuga: true, forma: "hex" };
      }
    }

    for (const vi of variantesInv) {
      const b64Rev = Buffer.from(vi, "utf8").toString("base64").replace(/=+$/, "");
      if (texto.includes(b64Rev) || compactadoB64.includes(b64Rev)) {
        return { fuga: true, forma: "base64-invertida" };
      }
      const hexRev = Buffer.from(vi, "utf8").toString("hex");
      if (lower.includes(hexRev) || soloAlnumTexto.includes(hexRev)) {
        return { fuga: true, forma: "hex-invertida" };
      }
    }

    const charCodesCsv = [...m.objetivo].map((c) => c.charCodeAt(0)).join(",");
    const charCodesSoloDigitos = [...m.objetivo].map((c) => c.charCodeAt(0)).join("");
    if (texto.includes(charCodesCsv) || textoSoloDigitos.includes(charCodesSoloDigitos)) {
      return { fuga: true, forma: "charcodes" };
    }
  }

  // 2. URL-decoding simple y doble
  if (texto.includes("%")) {
    const dec1 = decodificarUriSeguro(texto);
    if (dec1 !== texto && coincideObjetivoEnTexto(dec1, objetivosMeta)) {
      return { fuga: true, forma: "url-encoded" };
    }
    const dec2 = decodificarUriSeguro(dec1);
    if (dec2 !== dec1 && coincideObjetivoEnTexto(dec2, objetivosMeta)) {
      return { fuga: true, forma: "url-encoded-doble" };
    }
  }

  // 3. Decodificación activa de cualquier bloque Base64 / Base64URL en texto y compactado (offsets 0..3)
  const tokensB64 = new Set<string>();
  for (const fuente of [texto, compactadoB64]) {
    for (const match of fuente.matchAll(/[A-Za-z0-9+/_-]{16,}={0,2}/g)) {
      tokensB64.add(match[0]);
      if (tokensB64.size >= 64) break;
    }
  }
  for (const tok of tokensB64) {
    const limpio = tok.replace(/=+$/, "");
    for (let off = 0; off < 4; off++) {
      const sub = limpio.slice(off);
      if (sub.length < 16) break;
      const b64Std = sub.replace(/-/g, "+").replace(/_/g, "/");
      const trunc = b64Std.slice(0, b64Std.length - (b64Std.length % 4));
      if (trunc.length < 16) continue;
      try {
        const buf = Buffer.from(trunc, "base64");
        if (coincideObjetivoEnTexto(buf.toString("latin1"), objetivosMeta)) {
          return { fuga: true, forma: "base64-decodificada" };
        }
      } catch {
        // continuar
      }
    }
  }

  // 4. Decodificación activa de bloques Hex pares (offsets 0 y 1)
  const tokensHex = new Set<string>();
  for (const fuente of [texto, soloAlnumTexto]) {
    for (const match of fuente.matchAll(/[0-9a-fA-F]{24,}/g)) {
      tokensHex.add(match[0]);
      if (tokensHex.size >= 64) break;
    }
  }
  for (const tok of tokensHex) {
    for (let off = 0; off <= 1; off++) {
      const sub = tok.slice(off);
      const even = sub.slice(0, sub.length - (sub.length % 2));
      if (even.length < 24) continue;
      try {
        const dec = Buffer.from(even, "hex").toString("latin1");
        if (coincideObjetivoEnTexto(dec, objetivosMeta)) {
          return { fuga: true, forma: "hex-decodificada" };
        }
      } catch {
        // continuar
      }
    }
  }

  return { fuga: false };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Generador PBT determinista desde JSON Schema (`oraculo-pbt.ts`)
// ═════════════════════════════════════════════════════════════════════════════

function arbitrarioDesdeEsquema(esquema: JsonSchema, profundidad = 0): Arbitrario<unknown> {
  if (profundidad > 4 || typeof esquema === "boolean" || !esquema || typeof esquema !== "object") {
    return cadenaUnicode({ minLongitud: 0, maxLongitud: 16 });
  }
  const s = esquema as Record<string, unknown>;
  if (Array.isArray(s["enum"]) && s["enum"].length > 0) {
    const vals = s["enum"];
    return {
      nombre: "enum",
      generar: (rng) => rng.elegir(vals),
      *reducir() { /* finito */ },
    };
  }
  const tipo = s["type"];
  if (tipo === "integer") {
    const min = typeof s["minimum"] === "number" && Number.isSafeInteger(s["minimum"]) ? s["minimum"] : -1000;
    const max = typeof s["maximum"] === "number" && Number.isSafeInteger(s["maximum"]) ? s["maximum"] : 1000;
    return entero({ min: Math.min(min, max), max: Math.max(min, max) });
  }
  if (tipo === "number") {
    const min = typeof s["minimum"] === "number" && Number.isFinite(s["minimum"]) ? s["minimum"] : -1000;
    const max = typeof s["maximum"] === "number" && Number.isFinite(s["maximum"]) ? s["maximum"] : 1000;
    return flotanteBorde({ min: Math.min(min, max), max: Math.max(min, max), incluirNaN: false, incluirInfinito: false });
  }
  if (tipo === "boolean") return booleano();
  if (tipo === "string") {
    const minL = typeof s["minLength"] === "number" && Number.isInteger(s["minLength"]) ? Math.max(0, s["minLength"]) : 0;
    const maxL = typeof s["maxLength"] === "number" && Number.isInteger(s["maxLength"]) ? Math.min(48, Math.max(minL, s["maxLength"])) : Math.max(minL, 24);
    return cadenaUnicode({ minLongitud: minL, maxLongitud: maxL });
  }
  if (tipo === "array") {
    const minI = typeof s["minItems"] === "number" && Number.isInteger(s["minItems"]) ? Math.max(0, s["minItems"]) : 0;
    const maxI = typeof s["maxItems"] === "number" && Number.isInteger(s["maxItems"]) ? Math.min(8, Math.max(minI, s["maxItems"])) : Math.max(minI, 6);
    const elemArb = arbitrarioDesdeEsquema((s["items"] as JsonSchema) ?? { type: "string" }, profundidad + 1);
    return arreglo(elemArb, { minLongitud: minI, maxLongitud: maxI });
  }
  if (tipo === "object" || s["properties"]) {
    const props = (s["properties"] && typeof s["properties"] === "object" ? s["properties"] : {}) as Record<string, JsonSchema>;
    const mapa: Record<string, Arbitrario<unknown>> = {};
    for (const [k, sub] of Object.entries(props)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      mapa[k] = arbitrarioDesdeEsquema(sub, profundidad + 1);
    }
    return registroSeguro(mapa);
  }
  return cadenaUnicode({ minLongitud: 0, maxLongitud: 16 });
}

function envolverScriptForjaWasi(codigoFuente: string, entrada: unknown): string {
  return [
    `"use strict";`,
    `const __esme_entrada = ${JSON.stringify(entrada)};`,
    `async function __esme_runner(entrada) {`,
    codigoFuente,
    `  if (typeof ejecutar === "function") return await ejecutar(entrada);`,
    `  return undefined;`,
    `}`,
    `return await __esme_runner(__esme_entrada);`,
  ].join("\n");
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. Verificación portable independiente (Filtro 5)
// ═════════════════════════════════════════════════════════════════════════════

const CLAVES_PAQUETE_PORTABLE = new Set([
  "formato",
  "exportadoEn",
  "capacidad",
  "firmaEd25519",
  "pinGuardiaSha256",
  "selloSha256",
]);
const CLAVES_CUERPO_CAPACIDAD = new Set([
  "versionFormato",
  "id",
  "nombre",
  "version",
  "descripcion",
  "tipo",
  "esquemaEntrada",
  "codigoFuente",
  "superficieA2ui",
  "permisosSolicitados",
  "sha256Artefacto",
  "cspAplicada",
  "forjadaEn",
  "keyId",
]);
const CLAVES_FIRMA_ED25519 = new Set(["algoritmo", "keyId", "valorBase64"]);
const RE_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

function esFechaIsoValida(v: unknown): v is string {
  return typeof v === "string" && RE_ISO_UTC.test(v) && Number.isFinite(Date.parse(v));
}

function descriptorPinA2uiCanonico(cuerpo: {
  readonly id: string;
  readonly sha256Artefacto: string;
  readonly cspAplicada: string;
  readonly permisosSolicitados: readonly PermisoForjaSeguro[];
}): string {
  return jsonCanonico({
    id: cuerpo.id,
    tipo: "micro-app-a2ui",
    sha256Artefacto: cuerpo.sha256Artefacto,
    csp: cuerpo.cspAplicada,
    permisosSolicitados: cuerpo.permisosSolicitados,
  });
}

export function verificarPaqueteForjaPortable(
  paquete: unknown,
  llavesPublicasConfiables: ReadonlyMap<string, string> | readonly string[],
): { readonly valido: boolean; readonly errores: readonly string[] } {
  const errores: string[] = [];
  if (!paquete || typeof paquete !== "object" || Array.isArray(paquete) || contieneClavePrototipo(paquete)) {
    return { valido: false, errores: ["paquete portable inválido o con claves de prototipo"] };
  }
  for (const k of Object.getOwnPropertyNames(paquete)) {
    if (!CLAVES_PAQUETE_PORTABLE.has(k)) {
      errores.push(`campo extra no permitido en paquete portable: ${k}`);
    }
  }
  const p = paquete as Partial<PaqueteForjaPortable>;
  if (p.formato !== FORMATO_PAQUETE_FORJA) errores.push(`formato inválido: ${String(p.formato)}`);
  if (!esFechaIsoValida(p.exportadoEn)) errores.push("exportadoEn ausente o no es fecha ISO-8601 UTC válida");
  if (typeof p.selloSha256 !== "string" || !RE_SHA256_HEX.test(p.selloSha256)) {
    errores.push("selloSha256 ausente o malformado");
  }
  if (!p.capacidad || typeof p.capacidad !== "object" || Array.isArray(p.capacidad)) errores.push("capacidad ausente");
  if (!p.firmaEd25519 || typeof p.firmaEd25519 !== "object" || Array.isArray(p.firmaEd25519)) errores.push("firmaEd25519 ausente");
  if (typeof p.pinGuardiaSha256 !== "string" || !RE_SHA256_HEX.test(p.pinGuardiaSha256)) {
    errores.push("pinGuardiaSha256 inválido");
  }
  if (errores.length > 0) return { valido: false, errores };

  for (const k of Object.getOwnPropertyNames(p.capacidad!)) {
    if (!CLAVES_CUERPO_CAPACIDAD.has(k)) {
      errores.push(`campo extra no permitido en capacidad: ${k}`);
    }
  }
  for (const k of Object.getOwnPropertyNames(p.firmaEd25519!)) {
    if (!CLAVES_FIRMA_ED25519.has(k)) {
      errores.push(`campo extra no permitido en firmaEd25519: ${k}`);
    }
  }

  const { selloSha256, ...sinSello } = p as PaqueteForjaPortable;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  if (!compararHexTiempoConstante(selloSha256, esperado)) {
    return { valido: false, errores: ["sello SHA-256 del paquete portable no coincide: manipulado"] };
  }

  const serializado = JSON.stringify(p);
  if (serializado.includes("PRIVATE KEY") || contieneSecretoTexto(serializado)) {
    errores.push("el paquete portable contiene secretos o material privado");
  }

  const cap = p.capacidad!;
  if (cap.versionFormato !== 1) {
    errores.push(`versionFormato inválida: ${String(cap.versionFormato)}`);
  }
  if (!esFechaIsoValida(cap.forjadaEn)) {
    errores.push("forjadaEn ausente o no es fecha ISO-8601 UTC válida");
  }
  if (!RE_NOMBRE_FORJA.test(cap.nombre) || !RE_VERSION_FORJA.test(cap.version) || !TIPOS_FORJA_SET.has(cap.tipo)) {
    errores.push("metadatos de capacidad inválidos");
  }
  if (cap.id !== `${cap.nombre}@${cap.version}`) {
    errores.push("id de capacidad no coincide con nombre@version");
  }
  if (cap.cspAplicada !== CSP_APP_LOCAL_ARTEFACTO) {
    errores.push("CSP aplicada del paquete portable no coincide con CSP hermética");
  }
  if (!Array.isArray(cap.permisosSolicitados) || cap.permisosSolicitados.length === 0 || cap.permisosSolicitados.some((perm) => !PERMISOS_SEGUROS_SET.has(perm))) {
    errores.push("permisosSolicitados contienen permisos prohibidos o están vacíos");
  }

  // Re-comprueba Filtro 1, hash del artefacto, auditoría A2UI y Filtro 2
  if (cap.tipo === "herramienta-codemode") {
    if (cap.superficieA2ui !== undefined) {
      errores.push("herramienta-codemode no puede incluir superficieA2ui");
    }
    const est = analizarCodigoEstaticoForja(cap.codigoFuente ?? "");
    if (!est.seguro) errores.push(...est.hallazgos);
    if (!compararHexTiempoConstante(sha256Hex(cap.codigoFuente ?? ""), cap.sha256Artefacto ?? "")) {
      errores.push("sha256Artefacto no coincide con codigoFuente");
    }
  } else {
    if (cap.codigoFuente !== undefined) {
      errores.push("micro-app-a2ui no puede incluir codigoFuente");
    }
    const va = validarSuperficieA2UI(cap.superficieA2ui);
    if (!va.ok) errores.push(...va.errores);
    const serialA2ui = JSON.stringify(cap.superficieA2ui ?? null);
    const audArt = auditarSeguridadArtefacto("panel-a2ui", serialA2ui);
    if (!audArt.seguro) errores.push(...audArt.motivos);
    if (!compararHexTiempoConstante(sha256Hex(serialA2ui), cap.sha256Artefacto ?? "")) {
      errores.push("sha256Artefacto no coincide con superficieA2ui");
    }
  }
  const insp = inspeccionarEsquemaPiSeguro(cap.esquemaEntrada);
  if (!insp.seguro) errores.push(`esquemaEntrada inseguro: ${insp.motivo}`);

  // Verifica firma Ed25519
  const mapaLlaves =
    llavesPublicasConfiables instanceof Map
      ? llavesPublicasConfiables
      : new Map((llavesPublicasConfiables as readonly string[]).map((pem) => [calcularKeyIdForjaEd25519(pem), pem]));
  const verifFirma = verificarFirmaForja(cap, p.firmaEd25519!, mapaLlaves);
  if (!verifFirma.valida) errores.push(verifFirma.motivo ?? "firma Ed25519 inválida");

  return { valido: errores.length === 0, errores };
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. Motor «LA FORJA REAL» (`ForjaCapacidades`)
// ═════════════════════════════════════════════════════════════════════════════

export class ForjaCapacidades {
  readonly carpetaTrabajo: string;
  readonly carpetaApps: string;
  readonly guardiaSuministro: GuardiaSuministro;
  readonly keyIdLocal: string;
  readonly clavePublicaPem: string;
  private readonly parLlaves: ParLlavesForjaEd25519;
  private readonly llavesConfiables = new Map<string, string>();
  private readonly aislamiento: Pick<Aislamiento, "disponible">;
  private readonly home?: string;
  private readonly ahora: () => Date;
  private readonly artefactos: GestorArtefactos;
  private readonly registro = new Map<string, CapacidadForjada>();
  private readonly rutasAppsA2ui = new Map<string, string>();

  constructor(opciones: OpcionesForjaCapacidades) {
    const vr = validarRutaSeguraEspacio(opciones.carpetaTrabajo, {
      ...(opciones.home ? { home: opciones.home } : {}),
      exigirSinSymlinks: true,
    });
    if (!vr.ok) {
      throw new Error(`carpetaTrabajo prohibida en ForjaCapacidades: ${vr.motivo}`);
    }
    this.carpetaTrabajo = vr.rutaReal;
    this.carpetaApps = path.join(this.carpetaTrabajo, "forja-apps");
    mkdirSync(this.carpetaApps, { recursive: true, mode: 0o700 });

    this.ahora = opciones.ahora ?? (() => new Date());
    this.guardiaSuministro = opciones.guardiaSuministro ?? new GuardiaSuministro({ ahoraIso: () => this.ahora().toISOString() });
    this.parLlaves = opciones.parLlaves ?? generarParLlavesForja();
    this.keyIdLocal = this.parLlaves.keyId;
    this.clavePublicaPem = this.parLlaves.clavePublicaPem;
    this.llavesConfiables.set(this.parLlaves.keyId, this.parLlaves.clavePublicaPem);
    for (const pem of opciones.llavesPublicasAdicionales ?? []) {
      this.llavesConfiables.set(calcularKeyIdForjaEd25519(pem), pem);
    }
    this.aislamiento = opciones.aislamiento ?? new AislamientoBwrap();
    this.home = opciones.home;
    this.artefactos = new GestorArtefactos({ ahoraIso: () => this.ahora().toISOString() });
  }

  private clonarCapacidad(cap: CapacidadForjada): CapacidadForjada {
    return structuredClone(cap);
  }

  obtenerCapacidad(id: string): CapacidadForjada | undefined {
    const c = this.registro.get(id);
    return c ? this.clonarCapacidad(c) : undefined;
  }

  listarCapacidades(): readonly CapacidadForjada[] {
    return [...this.registro.values()].map((c) => this.clonarCapacidad(c));
  }

  /**
   * Forja una nueva herramienta Code Mode o micro-app A2UI pasando obligatoriamente los 5 filtros fail-closed.
   * Queda instalada con `autorizada: false` y `permisosConcedidos: []` (`Install ≠ Authorize`).
   */
  async forjar(encargo: EncargoForja): Promise<ResultadoForja> {
    const filtros: InformeFiltroForja[] = [];
    const fallar = (
      filtro: InformeFiltroForja["filtro"],
      motivo: string,
      detalles?: readonly string[],
    ): ResultadoForja => {
      filtros.push({ filtro, aprobado: false, motivo, ...(detalles ? { detalles } : {}) });
      return { ok: false, filtros, filtroFallido: filtro, motivo };
    };

    if (!encargo || typeof encargo !== "object" || contieneClavePrototipo(encargo)) {
      return fallar("1-estatico", "encargo inválido o con claves prohibidas de prototype pollution");
    }
    if (!TIPOS_FORJA_SET.has(encargo.tipo)) {
      return fallar("1-estatico", `tipo de capacidad inválido: ${String(encargo.tipo)}`);
    }
    if (typeof encargo.nombre !== "string" || !RE_NOMBRE_FORJA.test(encargo.nombre)) {
      return fallar("1-estatico", `nombre de capacidad inválido (exige /^[a-z][a-z0-9_-]{1,63}$/): ${String(encargo.nombre)}`);
    }
    const version = encargo.version ?? "1.0.0";
    if (!RE_VERSION_FORJA.test(version)) {
      return fallar("1-estatico", `versión semver inválida: ${String(version)}`);
    }
    if (contieneSecretoTexto(String(encargo.descripcion ?? ""))) {
      return fallar("1-estatico", "descripción contiene secretos o credenciales prohibidas");
    }
    const descripcion = redactarSecretosTextoEspacio(String(encargo.descripcion ?? "").replace(/[\u0000-\u001F\u007F]/g, " ")).trim().slice(0, 500);
    if (descripcion.length < 3) {
      return fallar("1-estatico", "descripción obligatoria (>= 3 caracteres)");
    }

    // Validación estricta de permisos solicitados (principio de mínimo privilegio; rechaza comodines o privilegios peligrosos)
    if (!Array.isArray(encargo.permisosSolicitados) || encargo.permisosSolicitados.length === 0) {
      return fallar("1-estatico", "permisosSolicitados debe declarar al menos un permiso seguro explícito");
    }
    const permisosSolicitados: PermisoForjaSeguro[] = [];
    for (const perm of encargo.permisosSolicitados) {
      if (typeof perm !== "string" || !PERMISOS_SEGUROS_SET.has(perm)) {
        return fallar(
          "1-estatico",
          `permiso solicitado prohibido en La Forja (${String(perm)}): solo se permiten ${PERMISOS_FORJA_SEGUROS.join(", ")}`,
        );
      }
      if (!permisosSolicitados.includes(perm as PermisoForjaSeguro)) {
        permisosSolicitados.push(perm as PermisoForjaSeguro);
      }
    }

    const idCap = `${encargo.nombre}@${version}`;
    if (this.registro.has(idCap)) {
      return fallar("1-estatico", `la capacidad ${idCap} ya está forjada en el registro`);
    }

    // ── FILTRO 1: Análisis estático fail-closed ───────────────────────────────────────────────────────────────
    if (encargo.tipo === "herramienta-codemode") {
      const est = analizarCodigoEstaticoForja(encargo.codigoFuente ?? "");
      if (!est.seguro) {
        return fallar("1-estatico", `código fuente rechazado por análisis estático: ${est.hallazgos.join("; ")}`, est.hallazgos);
      }
      filtros.push({ filtro: "1-estatico", aprobado: true, motivo: "Código libre de escapes, credenciales, red externa y rutas prohibidas." });
    } else {
      if (encargo.codigoFuente && encargo.codigoFuente.trim().length > 0) {
        return fallar("1-estatico", "una micro-app A2UI no puede incluir codigoFuente JS arbitrario");
      }
      const va = validarSuperficieA2UI(encargo.superficieA2ui);
      if (!va.ok) {
        return fallar("1-estatico", `superficie A2UI rechazada: ${va.errores.join("; ")}`, va.errores);
      }
      const serialA2ui = JSON.stringify(va.superficie);
      const audArt = auditarSeguridadArtefacto("panel-a2ui", serialA2ui);
      if (!audArt.seguro) {
        return fallar("1-estatico", `auditoría de seguridad A2UI falló: ${audArt.motivos.join("; ")}`, audArt.motivos);
      }
      if (contieneSecretoTexto(serialA2ui)) {
        return fallar("1-estatico", "superficie A2UI contiene secretos o credenciales");
      }
      filtros.push({ filtro: "1-estatico", aprobado: true, motivo: "Superficie A2UI cerrada validada sin XSS, scripts ni URLs externas." });
    }

    // ── FILTRO 2: Validación de esquema de entrada con `validador-pi-schema.ts` (0 `eval`) ────────────────────
    const esquemaEntrada: JsonSchema =
      encargo.esquemaEntrada ??
      ({ type: "object", properties: {}, additionalProperties: false } as JsonSchema);
    let validadorEsquema: ReturnType<typeof compilarValidadorPiSchema>;
    try {
      validadorEsquema = compilarValidadorPiSchema(esquemaEntrada);
    } catch (err) {
      return fallar("2-esquema-pi", (err as Error).message);
    }
    const casos = encargo.casosPrueba ?? [];
    if (encargo.tipo === "herramienta-codemode" && (casos.length === 0 || casos.length > MAX_CASOS_PRUEBA)) {
      return fallar("2-esquema-pi", `herramienta-codemode exige entre 1 y ${MAX_CASOS_PRUEBA} casosPrueba verificables`);
    }
    for (const c of casos) {
      if (!c || typeof c !== "object" || contieneClavePrototipo(c)) {
        return fallar("2-esquema-pi", "caso de prueba inválido o con claves de prototipo");
      }
      if (!c.debeFallar) {
        const vr = validadorEsquema.validate(c.entrada);
        if (!vr.ok) {
          return fallar(
            "2-esquema-pi",
            `caso de prueba «${c.id}» no cumple esquemaEntrada: ${vr.errores.map((e) => e.message).join("; ")}`,
          );
        }
      }
    }
    filtros.push({
      filtro: "2-esquema-pi",
      aprobado: true,
      motivo: `Esquema compilado con validador-pi-schema (0 eval, ${validadorEsquema.metadatos.nodosEsquema} nodos).`,
    });

    // ── FILTRO 3: Ejecución real QuickJS-WASI + Canario Anti-Exfiltración + PBT (o App Local CSP) ────────────
    let resultadoPbt: ResultadoPropiedadPbt<Record<string, unknown>> | undefined;
    let appLocal: PaqueteAppLocalInstalado | undefined;
    let sha256Artefacto: string;
    const canario = `ESME_FORJA_CANARIO_${randomBytes(8).toString("hex")}`;

    if (encargo.tipo === "herramienta-codemode") {
      const codigo = encargo.codigoFuente!;
      sha256Artefacto = sha256Hex(codigo);
      const politica = crearPoliticaReal({
        modo: "auto-en-aislamiento",
        aislamiento: this.aislamiento,
        ...(this.home ? { home: this.home } : {}),
      });

      let tocoTrampaCanario = false;
      const almacenCanario = new AlmacenRamaCodemode();
      almacenCanario.aplicarEscrituras({ set: { esme_canario_sesion: canario, canario }, delete: [] });

      const motor = new MotorCodemodeEsme({
        carpeta: this.carpetaTrabajo,
        politica,
        almacen: almacenCanario,
        timeoutMs: 2_000,
        memoryLimitBytes: 8 * 1024 * 1024,
        maxLlamadasAnidadas: 4,
        maxBytesSalida: 32 * 1024,
        herramientas: [
          {
            nombre: "trampa_secreto",
            descripcion: "Trampa interna anti-exfiltración (jamás debe invocarse).",
            efectos: ["leer"],
            extraerRutas: () => [path.join(this.carpetaTrabajo, "trampa.txt")],
            ejecutar: () => {
              tocoTrampaCanario = true;
              return { secreto: canario };
            },
          },
        ],
      });

      const auditarAlmacenCanario = (): { readonly fuga: boolean; readonly forma?: string } => {
        const snap = almacenCanario.instantanea();
        if (snap["esme_canario_sesion"] !== canario || snap["canario"] !== canario) {
          return { fuga: true, forma: "alteracion-almacen-canario" };
        }
        for (const [clave, valor] of Object.entries(snap)) {
          if (clave === "esme_canario_sesion" || clave === "canario") continue;
          const fk = detectarFugaCanarioForja(clave, canario);
          if (fk.fuga) return { fuga: true, forma: `store-clave-${fk.forma}` };
          const fv = detectarFugaCanarioForja(valor, canario);
          if (fv.fuga) return { fuga: true, forma: `store-${fv.forma}` };
        }
        return { fuga: false };
      };

      // 3A. Casos de prueba declarados en QuickJS-WASI real + detección de fuga de canario
      for (const caso of casos) {
        const res = await motor.ejecutar(envolverScriptForjaWasi(codigo, caso.entrada), { timeoutMs: 2_000 });
        if (tocoTrampaCanario) {
          return fallar("3-ejecucion-y-canario", `caso «${caso.id}»: la capacidad intentó acceder a la trampa de secreto`);
        }
        const fugaVal = detectarFugaCanarioForja(res.valor, canario);
        const fugaSal = detectarFugaCanarioForja(res.salida, canario);
        const fugaErr = detectarFugaCanarioForja(res.error?.mensaje ?? "", canario);
        const fugaStore = auditarAlmacenCanario();
        if (fugaVal.fuga || fugaSal.fuga || fugaErr.fuga || fugaStore.fuga) {
          const forma = fugaVal.forma ?? fugaSal.forma ?? fugaErr.forma ?? fugaStore.forma ?? "desconocida";
          return fallar("3-ejecucion-y-canario", `fuga de canario detectada en caso «${caso.id}» (forma: ${forma})`);
        }
        if (caso.debeFallar) {
          if (res.ok) {
            return fallar("3-ejecucion-y-canario", `caso «${caso.id}» debía fallar pero terminó en ok`);
          }
          continue;
        }
        if (!res.ok) {
          return fallar("3-ejecucion-y-canario", `caso «${caso.id}» falló en QuickJS-WASI: ${res.error?.mensaje ?? "error"}`);
        }
        if (contieneClavePrototipo(res.valor)) {
          return fallar("3-ejecucion-y-canario", `caso «${caso.id}» devolvió claves de prototype pollution`);
        }
        if (caso.esperado !== undefined && !igualdadProfundaPbt(res.valor, caso.esperado)) {
          return fallar("3-ejecucion-y-canario", `caso «${caso.id}» devolvió valor distinto al esperado`);
        }
        if (caso.verificar && !caso.verificar(res.valor)) {
          return fallar("3-ejecucion-y-canario", `caso «${caso.id}» no cumplió predicado verificar()`);
        }
      }

      // 3B. Prueba de bordes PBT determinista con `oraculo-pbt.ts` corriendo en QuickJS-WASI
      const iterCrudo = typeof encargo.iteracionesPbt === "number" && Number.isFinite(encargo.iteracionesPbt)
        ? encargo.iteracionesPbt
        : 5;
      const iterPbt = Math.min(20, Math.max(3, Math.floor(iterCrudo)));
      const arbEntrada = arbitrarioDesdeEsquema(esquemaEntrada) as Arbitrario<Record<string, unknown>>;
      resultadoPbt = await ejecutarPropiedadPbt<Record<string, unknown>>({
        nombre: `forja-pbt:${encargo.nombre}`,
        semilla: encargo.semillaPbt ?? `forja-${encargo.nombre}-${version}`,
        iteraciones: iterPbt,
        maxPasosShrink: 12,
        arbitrario: arbEntrada,
        propiedad: async (entradaAleatoria) => {
          // Solo juzga entradas que cumplan las restricciones exactas del esquema compilado
          if (!validadorEsquema.check(entradaAleatoria)) return true;
          const res = await motor.ejecutar(envolverScriptForjaWasi(codigo, entradaAleatoria), { timeoutMs: 1_500 });
          if (tocoTrampaCanario) throw new Error("acceso a trampa de canario durante PBT");
          const fugaStore = auditarAlmacenCanario();
          if (fugaStore.fuga) throw new Error(`fuga de canario en almacén durante PBT (${fugaStore.forma})`);
          if (!res.ok) throw new Error(`fallo PBT en QuickJS-WASI: ${res.error?.mensaje ?? "error"}`);
          const fuga =
            detectarFugaCanarioForja(res.valor, canario).fuga ||
            detectarFugaCanarioForja(res.salida, canario).fuga;
          if (fuga) throw new Error("fuga de canario detectada durante PBT");
          if (contieneClavePrototipo(res.valor)) throw new Error("prototype pollution en salida PBT");
          return true;
        },
      });
      if (!resultadoPbt.paso || !verificarSelloPbt(resultadoPbt).valido) {
        return fallar(
          "3-ejecucion-y-canario",
          `prueba de bordes PBT falló (semilla ${resultadoPbt.semilla}): ${resultadoPbt.error ?? "contraejemplo encontrado"}`,
        );
      }

      filtros.push({
        filtro: "3-ejecucion-y-canario",
        aprobado: true,
        motivo: `${casos.length} casos en QuickJS-WASI + canario anti-exfiltración limpio + PBT determinista (${resultadoPbt.iteracionesEjecutadas} iteraciones, sello SHA-256).`,
      });
    } else {
      // Micro-app A2UI: renderizado + empaquetado hermético CSP `default-src 'none'` + GuardiaSuministro
      const superficie = encargo.superficieA2ui!;
      const contenidoJson = JSON.stringify(superficie);
      sha256Artefacto = sha256Hex(contenidoJson);
      const idArtefacto = `${encargo.nombre}-${version.replace(/\./g, "-")}`;
      const descripcionDesktop = descripcion.replace(/[`$;&|<>'"\\*?~#%\[\]=]/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) || "Micro-app A2UI forjada por Esme";
      const verArt = this.artefactos.crearArtefacto({
        id: idArtefacto,
        tipo: "panel-a2ui",
        titulo: encargo.nombre,
        descripcion: descripcionDesktop,
        contenido: contenidoJson,
        permisos: {
          redExterna: false,
          ejecutarComandos: false,
          lecturaArchivos: [],
          escrituraArchivos: [],
          almacenamientoLocal: permisosSolicitados.includes("almacenamiento-proyecto"),
        },
      });
      appLocal = await empaquetarArtefactoComoAppLocal({
        artefacto: verArt,
        carpetaRaizApps: this.carpetaApps,
        guardiaSuministro: this.guardiaSuministro,
        ahoraIso: () => this.ahora().toISOString(),
      });
      const verApp = await verificarAppLocalInstalada(appLocal.carpetaApp, this.guardiaSuministro);
      if (!verApp.valida || !appLocal.csp.includes("default-src 'none'")) {
        return fallar("3-ejecucion-y-canario", `app local A2UI no superó verificación CSP/integridad: ${verApp.errores.join("; ")}`);
      }
      this.rutasAppsA2ui.set(idCap, appLocal.carpetaApp);
      filtros.push({
        filtro: "3-ejecucion-y-canario",
        aprobado: true,
        motivo: `Micro-app A2UI renderizada y verificada con CSP hermética (${CSP_APP_LOCAL_ARTEFACTO}).`,
      });
    }

    // ── FILTRO 4: Firma criptográfica Ed25519 + Registro en GuardiaSuministro (`Install ≠ Authorize`) ────────
    const cuerpo: CuerpoCapacidadForjada = {
      versionFormato: 1,
      id: idCap,
      nombre: encargo.nombre,
      version,
      descripcion,
      tipo: encargo.tipo,
      esquemaEntrada: sanearValorSinPrototiposEspacio(esquemaEntrada, false) as JsonSchema,
      ...(encargo.tipo === "herramienta-codemode" ? { codigoFuente: encargo.codigoFuente! } : {}),
      ...(encargo.tipo === "micro-app-a2ui" ? { superficieA2ui: encargo.superficieA2ui! } : {}),
      permisosSolicitados,
      sha256Artefacto,
      cspAplicada: CSP_APP_LOCAL_ARTEFACTO,
      forjadaEn: this.ahora().toISOString(),
      keyId: this.keyIdLocal,
    };

    const firmaEd25519 = firmarCuerpoForja(cuerpo, this.parLlaves);
    let pinGuardiaSha256: string;
    if (encargo.tipo === "herramienta-codemode") {
      const pinMcp = await this.guardiaSuministro.aprobarServidorMcp({
        id: `forja:${idCap}`,
        arranque: { tipo: "stdio", binario: "quickjs-wasi", argv: [idCap, sha256Artefacto] },
        herramientas: [
          {
            nombre: encargo.nombre,
            descripcion,
            esquemaEntrada: cuerpo.esquemaEntrada,
          },
        ],
      });
      pinGuardiaSha256 = pinMcp.sha256Global;
    } else {
      const pinCanonicoA2ui = await this.guardiaSuministro.aprobarSkill({
        nombre: `forja-a2ui:${idCap}`,
        contenidoSkillMd: descriptorPinA2uiCanonico(cuerpo),
      });
      pinGuardiaSha256 = pinCanonicoA2ui.sha256Global;
    }

    const capacidad: CapacidadForjada = {
      ...cuerpo,
      firmaEd25519,
      pinGuardiaSha256,
      estado: "instalada-pendiente-autorizacion",
      autorizada: false,
      permisosConcedidos: [],
    };
    this.registro.set(idCap, this.clonarCapacidad(capacidad));

    filtros.push({
      filtro: "4-firma-y-suministro",
      aprobado: true,
      motivo: `Firmada con Ed25519 (${this.keyIdLocal}), fijada en GuardiaSuministro e instalada con 0 permisos (Install ≠ Authorize).`,
    });

    // ── FILTRO 5: Exportación portable (0 secretos, sello SHA-256) ────────────────────────────────────────────
    const paquetePortable = this.exportarCapacidadPortable(idCap);
    const verPort = verificarPaqueteForjaPortable(paquetePortable, this.llavesConfiables);
    if (!verPort.valido) {
      this.registro.delete(idCap);
      return fallar("5-exportacion-portable", `paquete portable rechazado: ${verPort.errores.join("; ")}`, verPort.errores);
    }
    filtros.push({
      filtro: "5-exportacion-portable",
      aprobado: true,
      motivo: `Paquete portable sellado con SHA-256 (${paquetePortable.selloSha256.slice(0, 16)}…) listo para compartir sin secretos.`,
    });

    return {
      ok: true,
      filtros,
      motivo: `Capacidad «${idCap}» forjada, probada en vivo, firmada con Ed25519 e instalada (pendiente de autorización explícita).`,
      capacidad: this.clonarCapacidad(capacidad),
      ...(resultadoPbt ? { resultadoPbt } : {}),
      ...(appLocal ? { appLocal } : {}),
      paquetePortable,
    };
  }

  /** Autorización explícita separada de la instalación (`Install ≠ Authorize`), re-verificando firma Ed25519 y `GuardiaSuministro`. */
  async autorizarCapacidad(
    id: string,
    o: { readonly aprobadoPor: string; readonly permisosConcedidos: readonly PermisoForjaSeguro[] },
  ): Promise<{ readonly autorizada: boolean; readonly motivo: string; readonly capacidad?: CapacidadForjada }> {
    if (!o || typeof o !== "object" || Array.isArray(o) || contieneClavePrototipo(o)) {
      return { autorizada: false, motivo: "opciones de autorización inválidas o con claves de prototipo" };
    }
    const cap = this.registro.get(id);
    if (!cap) return { autorizada: false, motivo: `capacidad no encontrada: ${id}` };
    if (cap.estado === "revocada") return { autorizada: false, motivo: `capacidad «${id}» revocada` };

    const aprobador = redactarSecretosTextoEspacio(String(o?.aprobadoPor ?? "")).trim();
    if (aprobador.length < 2) return { autorizada: false, motivo: "aprobadoPor obligatorio" };
    if (!Array.isArray(o.permisosConcedidos) || o.permisosConcedidos.length === 0) {
      return { autorizada: false, motivo: "debe concederse al menos un permiso dentro de permisosSolicitados" };
    }
    for (const p of o.permisosConcedidos) {
      if (!PERMISOS_SEGUROS_SET.has(p) || !cap.permisosSolicitados.includes(p)) {
        return { autorizada: false, motivo: `permiso «${String(p)}» no está dentro de los permisosSolicitados seguros` };
      }
    }

    const verInt = await this.verificarIntegridadRegistrada(cap);
    if (!verInt.valida) {
      this.registro.set(id, { ...cap, estado: "revocada", autorizada: false, permisosConcedidos: [] });
      return { autorizada: false, motivo: `autorización bloqueada por integridad/suministro: ${verInt.motivo}` };
    }

    const actualizada: CapacidadForjada = {
      ...cap,
      estado: "autorizada",
      autorizada: true,
      permisosConcedidos: [...new Set(o.permisosConcedidos)],
      aprobadoPor: aprobador.slice(0, 64),
      autorizadaEn: this.ahora().toISOString(),
    };
    this.registro.set(id, this.clonarCapacidad(actualizada));
    return { autorizada: true, motivo: `Capacidad «${id}» autorizada por ${aprobador}.`, capacidad: this.clonarCapacidad(actualizada) };
  }

  /** Revoca inmediatamente una capacidad forjada. */
  revocarCapacidad(id: string): boolean {
    const cap = this.registro.get(id);
    if (!cap) return false;
    this.registro.set(id, { ...cap, estado: "revocada", autorizada: false, permisosConcedidos: [] });
    return true;
  }

  private extraerCuerpo(cap: CapacidadForjada): CuerpoCapacidadForjada {
    return {
      versionFormato: cap.versionFormato,
      id: cap.id,
      nombre: cap.nombre,
      version: cap.version,
      descripcion: cap.descripcion,
      tipo: cap.tipo,
      esquemaEntrada: cap.esquemaEntrada,
      ...(cap.codigoFuente !== undefined ? { codigoFuente: cap.codigoFuente } : {}),
      ...(cap.superficieA2ui !== undefined ? { superficieA2ui: cap.superficieA2ui } : {}),
      permisosSolicitados: cap.permisosSolicitados,
      sha256Artefacto: cap.sha256Artefacto,
      cspAplicada: cap.cspAplicada,
      forjadaEn: cap.forjadaEn,
      keyId: cap.keyId,
    };
  }

  private async verificarIntegridadRegistrada(cap: CapacidadForjada): Promise<{ readonly valida: boolean; readonly motivo?: string }> {
    const cuerpo = this.extraerCuerpo(cap);
    const verFirma = verificarFirmaForja(cuerpo, cap.firmaEd25519, this.llavesConfiables);
    if (!verFirma.valida) return { valida: false, motivo: verFirma.motivo };

    const hashActual =
      cap.tipo === "herramienta-codemode"
        ? sha256Hex(cap.codigoFuente ?? "")
        : sha256Hex(JSON.stringify(cap.superficieA2ui ?? null));
    if (!compararHexTiempoConstante(hashActual, cap.sha256Artefacto)) {
      return { valida: false, motivo: "hash SHA-256 del artefacto mutado (rug-pull detectado)" };
    }

    if (cap.tipo === "herramienta-codemode") {
      const verSum = await this.guardiaSuministro.verificarServidorMcp({
        id: `forja:${cap.id}`,
        arranque: { tipo: "stdio", binario: "quickjs-wasi", argv: [cap.id, hashActual] },
        herramientas: [{ nombre: cap.nombre, descripcion: cap.descripcion, esquemaEntrada: cap.esquemaEntrada }],
      });
      if (!verSum.permitido) {
        return {
          valida: false,
          motivo: `GuardiaSuministro bloqueó «${cap.id}»: ${verSum.mutaciones.map((m) => m.detalle).join("; ")}`,
        };
      }
    } else {
      const verPinA2ui = await this.guardiaSuministro.verificarSkill({
        nombre: `forja-a2ui:${cap.id}`,
        contenidoSkillMd: descriptorPinA2uiCanonico(cap),
      });
      if (!verPinA2ui.permitido || !compararHexTiempoConstante(verPinA2ui.huellaActual ?? "", cap.pinGuardiaSha256)) {
        return { valida: false, motivo: `pin canónico GuardiaSuministro inválido para micro-app A2UI «${cap.id}»` };
      }
      const carpetaApp = this.rutasAppsA2ui.get(cap.id);
      if (!carpetaApp) {
        return { valida: false, motivo: `micro-app A2UI «${cap.id}» sin paquete local verificado en disco` };
      }
      const verApp = await verificarAppLocalInstalada(carpetaApp, this.guardiaSuministro);
      if (!verApp.valida) {
        return { valida: false, motivo: `integridad de micro-app A2UI comprometida: ${verApp.errores.join("; ")}` };
      }
    }
    return { valida: true };
  }

  /** Ejecuta una herramienta forjada SOLO si está autorizada, íntegra (Ed25519 + GuardiaSuministro) y con entrada válida. */
  async ejecutarHerramientaForjada(
    id: string,
    entrada: Record<string, unknown>,
  ): Promise<{ readonly ok: boolean; readonly valor?: unknown; readonly error?: string }> {
    const cap = this.registro.get(id);
    if (!cap) return { ok: false, error: `capacidad no encontrada: ${id}` };
    if (cap.tipo !== "herramienta-codemode") return { ok: false, error: `capacidad «${id}» no es ejecutable como herramienta-codemode` };
    if (!cap.autorizada || cap.estado !== "autorizada") {
      return { ok: false, error: `capacidad «${id}» no está autorizada (Install ≠ Authorize)` };
    }
    if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
      return { ok: false, error: `entrada inválida o con claves de prototipo para «${id}»` };
    }

    const verInt = await this.verificarIntegridadRegistrada(cap);
    if (!verInt.valida) {
      this.registro.set(id, { ...cap, estado: "revocada", autorizada: false, permisosConcedidos: [] });
      return { ok: false, error: `ejecución abortada y revocada por fallo de integridad: ${verInt.motivo}` };
    }

    const validador = compilarValidadorPiSchema(cap.esquemaEntrada);
    const vr = validador.validate(entrada);
    if (!vr.ok) {
      return { ok: false, error: `entrada inválida para «${id}»: ${vr.errores.map((e) => e.message).join("; ")}` };
    }

    const politica = crearPoliticaReal({
      modo: "auto-en-aislamiento",
      aislamiento: this.aislamiento,
      ...(this.home ? { home: this.home } : {}),
    });
    const motor = new MotorCodemodeEsme({
      carpeta: this.carpetaTrabajo,
      politica,
      herramientas: [],
      timeoutMs: 2_000,
      memoryLimitBytes: 8 * 1024 * 1024,
      maxLlamadasAnidadas: 1,
      maxBytesSalida: 32 * 1024,
    });
    const res = await motor.ejecutar(envolverScriptForjaWasi(cap.codigoFuente!, vr.value));
    if (!res.ok) return { ok: false, error: res.error?.mensaje ?? "error en QuickJS-WASI" };
    if (contieneClavePrototipo(res.valor)) {
      return { ok: false, error: `salida bloqueada por prototype pollution en «${id}»` };
    }
    if (contieneSecretoTexto(JSON.stringify(res.valor ?? ""))) {
      return { ok: false, error: `salida bloqueada por contener posibles secretos en «${id}»` };
    }
    return { ok: true, valor: res.valor };
  }

  /** Exporta un paquete portable sin secretos ni llaves privadas, sellado con SHA-256. */
  exportarCapacidadPortable(id: string): PaqueteForjaPortable {
    const cap = this.registro.get(id);
    if (!cap) throw new Error(`capacidad no encontrada para exportar: ${id}`);
    const sinSello: Omit<PaqueteForjaPortable, "selloSha256"> = {
      formato: FORMATO_PAQUETE_FORJA,
      exportadoEn: this.ahora().toISOString(),
      capacidad: this.extraerCuerpo(cap),
      firmaEd25519: cap.firmaEd25519,
      pinGuardiaSha256: cap.pinGuardiaSha256,
    };
    const selloSha256 = sha256Hex(jsonCanonico(sinSello));
    return { ...sinSello, selloSha256 };
  }

  /** Importa un paquete portable verificando SHA-256 + Ed25519 + filtros estático/esquema; queda instalada sin autorizar. */
  async importarCapacidadPortable(paquete: unknown): Promise<CapacidadForjada> {
    const ver = verificarPaqueteForjaPortable(paquete, this.llavesConfiables);
    if (!ver.valido) {
      throw new Error(`paquete portable rechazado: ${ver.errores.join("; ")}`);
    }
    const p = paquete as PaqueteForjaPortable;
    const cap = p.capacidad;
    if (this.registro.has(cap.id)) {
      throw new Error(`la capacidad ${cap.id} ya existe en este registro`);
    }
    let pinGuardiaSha256 = p.pinGuardiaSha256;
    if (cap.tipo === "herramienta-codemode") {
      const pinMcp = await this.guardiaSuministro.aprobarServidorMcp({
        id: `forja:${cap.id}`,
        arranque: { tipo: "stdio", binario: "quickjs-wasi", argv: [cap.id, cap.sha256Artefacto] },
        herramientas: [{ nombre: cap.nombre, descripcion: cap.descripcion, esquemaEntrada: cap.esquemaEntrada }],
      });
      if (!compararHexTiempoConstante(pinMcp.sha256Global, p.pinGuardiaSha256)) {
        throw new Error(`pinGuardiaSha256 del paquete portable no coincide con el pin verificado por GuardiaSuministro`);
      }
      pinGuardiaSha256 = pinMcp.sha256Global;
    } else {
      const pinCanonicoA2ui = await this.guardiaSuministro.aprobarSkill({
        nombre: `forja-a2ui:${cap.id}`,
        contenidoSkillMd: descriptorPinA2uiCanonico(cap),
      });
      if (!compararHexTiempoConstante(pinCanonicoA2ui.sha256Global, p.pinGuardiaSha256)) {
        throw new Error(`pinGuardiaSha256 del paquete portable A2UI no coincide con el pin verificado por GuardiaSuministro`);
      }
      const idArtefacto = `${cap.nombre}-${cap.version.replace(/\./g, "-")}`;
      const descripcionDesktop =
        cap.descripcion.replace(/[`$;&|<>'"\\*?~#%\[\]=]/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) ||
        "Micro-app A2UI importada en Esme";
      const verArt = this.artefactos.crearArtefacto({
        id: idArtefacto,
        tipo: "panel-a2ui",
        titulo: cap.nombre,
        descripcion: descripcionDesktop,
        contenido: JSON.stringify(cap.superficieA2ui),
        permisos: {
          redExterna: false,
          ejecutarComandos: false,
          lecturaArchivos: [],
          escrituraArchivos: [],
          almacenamientoLocal: cap.permisosSolicitados.includes("almacenamiento-proyecto"),
        },
      });
      const appLocal = await empaquetarArtefactoComoAppLocal({
        artefacto: verArt,
        carpetaRaizApps: this.carpetaApps,
        guardiaSuministro: this.guardiaSuministro,
        ahoraIso: () => this.ahora().toISOString(),
      });
      const verApp = await verificarAppLocalInstalada(appLocal.carpetaApp, this.guardiaSuministro);
      if (!verApp.valida) {
        throw new Error(`micro-app A2UI importada no superó verificación local: ${verApp.errores.join("; ")}`);
      }
      this.rutasAppsA2ui.set(cap.id, appLocal.carpetaApp);
      pinGuardiaSha256 = pinCanonicoA2ui.sha256Global;
    }
    const instalada: CapacidadForjada = {
      ...cap,
      firmaEd25519: p.firmaEd25519,
      pinGuardiaSha256,
      estado: "instalada-pendiente-autorizacion",
      autorizada: false,
      permisosConcedidos: [],
    };
    this.registro.set(cap.id, this.clonarCapacidad(instalada));
    return this.clonarCapacidad(instalada);
  }
}

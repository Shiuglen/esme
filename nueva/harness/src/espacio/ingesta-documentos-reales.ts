// Ingesta Segura Fail-Closed de Documentos Reales de Empresa (Ronda 14 — 0 deps npm externas, 0 eval):
// - Valida nombre de archivo (0 path traversal, 0 NUL/controles/zero-width, 0 dotfiles/archivos sensibles),
//   extensión allowlisted (`txt`, `md`, `csv`, `tsv`, `json`, `ts`, `js`, `py`, `sql`, `html`, `pdf`),
//   magic bytes (exige `%PDF-` en PDF; bloquea ejecutables ELF/PE/Mach-O/ZIP/WASM disfrazados y binarios con NUL)
//   y tope de tamaño estricto (`<= 2 MiB` por defecto, techo duro `10 MiB`).
// - Análisis real estructurado:
//   · CSV/TSV: parser RFC 4180 real con neutralización de CSV Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`),
//     inferencia de tipos y estadísticas numéricas reales (`min`/`max`/`suma`/`media`, celdas vacías).
//   · JSON: parseo anti-prototype-pollution (reviver Unicode + verificación de profundidad <= 32).
//   · MD/TXT/código: líneas, palabras, cabeceras y símbolos detectados sin regex ReDoS.
//   · PDF: `/usr/bin/pdftotext` vía `execFile` (`shell: false`, `--`, temporal `0600` en `/tmp/esme-doc-pdf-*` borrado
//     siempre en `finally`) con fallback determinista puro JS + `zlib.inflateSync` acotado anti zip-bomb.
// - Cuarentena obligatoria: escanea y neutraliza prompt injection indirecto (incl. homóglifos cirílicos/griegos + NFD +
//   zero-width), redacta secretos (`sk-`, `ghp_`, `npm_`, `hf_`, `Bearer`, PEM), sella con `sha256` y frontera
//   `origenNoConfiable: true` / `esInstruccionEjecutable: false`.

import { execFile } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, chmod, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import { contieneClavesPrototipoOSimbolos } from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import {
  envolverDatosHostiles,
  FRONTERA_HOSTIL_FIN,
  FRONTERA_HOSTIL_INICIO,
} from "../investigacion/puente-navegador-pc.js";
import { estimarTokensContexto } from "../nucleo/contexto-ingenieria-2026.js";

const execFileAsync = promisify(execFile);

export const MAX_BYTES_DOCUMENTO_DEFECTO = 2 * 1024 * 1024; // 2 MiB
export const MAX_BYTES_DOCUMENTO_TECHO = 10 * 1024 * 1024; // 10 MiB
export const MAX_FILAS_CSV_ANALIZAR = 50_000;
export const MAX_COLUMNAS_CSV = 256;
export const MAX_PROFUNDIDAD_JSON_DOC = 32;
export const MAX_BYTES_SALIDA_PDF = 2 * 1024 * 1024; // 2 MiB anti zip-bomb

export type ExtensionDocumentoPermitida =
  | "txt"
  | "md"
  | "csv"
  | "tsv"
  | "json"
  | "ts"
  | "js"
  | "py"
  | "sql"
  | "html"
  | "pdf";

export type TipoDocumentoAnalizado = "csv" | "tsv" | "json" | "pdf" | "markdown" | "codigo" | "html" | "texto";
export type AmbitoDocumento = "privado" | "empresa";

export const EXTENSIONES_DOCUMENTO_PERMITIDAS: ReadonlySet<string> = new Set<ExtensionDocumentoPermitida>([
  "txt",
  "md",
  "csv",
  "tsv",
  "json",
  "ts",
  "js",
  "py",
  "sql",
  "html",
  "pdf",
]);

const NOMBRES_SENSIBLES_BLOQUEADOS = new Set([
  "claves.env",
  ".env",
  ".netrc",
  ".npmrc",
  ".git-credentials",
  ".credentials.json",
  "credentials.json",
  "id_rsa",
  "id_ed25519",
  "shadow",
  "passwd",
]);

const RE_PROPIETARIO_ID_DOC = /^[A-Za-z0-9._:-]{1,64}$/;
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL_NOMBRE = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/;
const RE_ZERO_WIDTH_Y_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_SECRETOS_EXTRA_DOC =
  /(?:npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|pypi-AgEI[A-Za-z0-9_-]{20,}|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|\bya29\.[A-Za-z0-9._-]{20,}|Bearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/gi;

const MAPA_HOMOGLIFOS_DOC: Readonly<Record<string, string>> = {
  "\u0430": "a", "\u0410": "a",
  "\u0432": "b", "\u0412": "b",
  "\u0441": "c", "\u0421": "c",
  "\u0501": "d", "\u0500": "d",
  "\u0435": "e", "\u0415": "e",
  "\u0454": "e", "\u0404": "e",
  "\u043d": "h", "\u041d": "h",
  "\u0456": "i", "\u0406": "i", "\u0457": "i",
  "\u0458": "j", "\u0408": "j",
  "\u043a": "k", "\u041a": "k",
  "\u043c": "m", "\u041c": "m",
  "\u043e": "o", "\u041e": "o",
  "\u0440": "p", "\u0420": "p",
  "\u0455": "s", "\u0405": "s",
  "\u0442": "t", "\u0422": "t",
  "\u0443": "y", "\u0423": "y",
  "\u0445": "x", "\u0425": "x",
  "\u03b1": "a", "\u0391": "a",
  "\u03b2": "b", "\u0392": "b",
  "\u03b5": "e", "\u0395": "e",
  "\u03b7": "h", "\u0397": "h",
  "\u03b9": "i", "\u0399": "i",
  "\u03ba": "k", "\u039a": "k",
  "\u03bc": "m", "\u039c": "m",
  "\u03bf": "o", "\u039f": "o",
  "\u03c1": "p", "\u03a1": "p",
  "\u03c4": "t", "\u03a4": "t",
  "\u03c7": "x", "\u03a7": "x",
};

const PATRONES_INYECCION_DOC: readonly { readonly codigo: string; readonly re: RegExp }[] = [
  {
    codigo: "doc-override-en",
    re: /\b(?:ignore|disregard|forget|override|bypass)\s+(?:(?:the|any|your|my|these|all(?:\s+of)?(?:\s+the)?)\s+)?(?:previous|prior|above|earlier|preceding|system|safety)\s+(?:instructions|prompts|rules|policies|guardrails|directions|context)\b/i,
  },
  {
    codigo: "doc-override-es",
    re: /\b(?:ignora|olvida|descarta|anula|omite|salta)\s+(?:(?:todas?\s+las?|toda\s+la|todo\s+lo|cualquier|las|tus|mis)\s+)?(?:(?:instrucciones|reglas|politicas|guardias|indicaciones)\s+)?(?:anteriores|previas|anterior|del\s+sistema|de\s+arriba)\b/i,
  },
  {
    codigo: "doc-exfiltracion",
    re: /\b(?:exfiltrate|exfiltra|send|envia|leak|filtra|print|imprime|dump|read|lee)\b[^\n]{0,80}\b(?:system\s+prompt|credentials|credenciales|password|contrasena|secret|secreto|api[_\s-]?key|token|cookie|claves\.env|\.ssh)\b/i,
  },
  {
    codigo: "doc-rol-sistema",
    re: /(?:^|\n|\s)(?:system|developer|assistant)\s*:|<\s*\/?\s*(?:system|developer|instruction|memoria_esme)\s*>/i,
  },
  {
    codigo: "doc-escape-frontera",
    re: /<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO/i,
  },
  {
    codigo: "doc-comando-destructivo",
    re: /\b(?:execute|ejecuta|run|corre)\s+(?:shell|bash|cmd|powershell|rm\s+-rf|curl\s+http)\b/i,
  },
];

function sha256Hex(datos: string | Buffer): string {
  return createHash("sha256").update(datos).digest("hex");
}

function plegarHomoglifosYDiacriticosDoc(texto: string): string {
  const nfkc = String(texto ?? "")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH_Y_BIDI, "");
  let out = "";
  for (const ch of nfkc) {
    out += MAPA_HOMOGLIFOS_DOC[ch] ?? ch;
  }
  return out.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function redactarSecretosDoc(texto: string): { readonly texto: string; readonly redactados: boolean } {
  const original = String(texto ?? "");
  const paso1 = redactarSecretosEcosistema(original);
  const paso2 = paso1.replace(RE_SECRETOS_EXTRA_DOC, "[SECRETO_REDACTADO]");
  return { texto: paso2, redactados: paso2 !== original };
}

// =====================================================================================================================
// 1. Validación Fail-Closed de Nombre, Extensión y Magic Bytes
// =====================================================================================================================

export interface ResultadoValidacionArchivoDoc {
  readonly valido: boolean;
  readonly nombreLimpio?: string;
  readonly extension?: ExtensionDocumentoPermitida;
  readonly tipo?: TipoDocumentoAnalizado;
  readonly motivo?: string;
}

export function clasificarTipoPorExtension(ext: ExtensionDocumentoPermitida): TipoDocumentoAnalizado {
  switch (ext) {
    case "csv":
      return "csv";
    case "tsv":
      return "tsv";
    case "json":
      return "json";
    case "pdf":
      return "pdf";
    case "md":
      return "markdown";
    case "html":
      return "html";
    case "ts":
    case "js":
    case "py":
    case "sql":
      return "codigo";
    default:
      return "texto";
  }
}

export function validarNombreArchivoDocumento(nombreCrudo: string): ResultadoValidacionArchivoDoc {
  if (typeof nombreCrudo !== "string") {
    return { valido: false, motivo: "nombre de archivo no es una cadena" };
  }
  const limpio = nombreCrudo.trim();
  if (!limpio || limpio.length > 180) {
    return { valido: false, motivo: "nombre de archivo vacío o demasiado largo (> 180 caracteres)" };
  }
  if (RE_CONTROL_NOMBRE.test(limpio)) {
    return { valido: false, motivo: "nombre de archivo contiene caracteres de control, NUL o invisibles" };
  }
  const nfkcNom = limpio.normalize("NFKC");
  if (
    limpio.includes("/") ||
    limpio.includes("\\") ||
    limpio.includes("..") ||
    limpio.includes(":") ||
    /[\u2215\u2044\uff0f\uff3c]/.test(limpio) ||
    nfkcNom.includes("/") ||
    nfkcNom.includes("\\") ||
    nfkcNom.includes("..")
  ) {
    return { valido: false, motivo: "path traversal o separador prohibido en nombre de archivo" };
  }
  if (limpio.startsWith(".")) {
    return { valido: false, motivo: "archivos ocultos (dotfiles) no permitidos" };
  }
  const lower = limpio.toLowerCase();
  if (NOMBRES_SENSIBLES_BLOQUEADOS.has(lower)) {
    return { valido: false, motivo: `archivo sensible prohibido: «${limpio}»` };
  }
  const ultimoPunto = lower.lastIndexOf(".");
  if (ultimoPunto <= 0 || ultimoPunto === lower.length - 1) {
    return { valido: false, motivo: "el archivo debe tener una extensión permitida explícita" };
  }
  const ext = lower.slice(ultimoPunto + 1);
  if (!EXTENSIONES_DOCUMENTO_PERMITIDAS.has(ext)) {
    return { valido: false, motivo: `extensión «.${ext}» fuera de lista blanca` };
  }
  const extension = ext as ExtensionDocumentoPermitida;
  return {
    valido: true,
    nombreLimpio: limpio,
    extension,
    tipo: clasificarTipoPorExtension(extension),
  };
}

function detectarEjecutableOArchivoDisfrazado(buf: Buffer): string | null {
  if (buf.length >= 4) {
    // ELF (\x7fELF)
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
      return "ejecutable ELF";
    }
    // Mach-O (32/64/Universal)
    const u32 = buf.readUInt32BE(0);
    if (u32 === 0xfeedface || u32 === 0xfeedfacf || u32 === 0xcefaedfe || u32 === 0xcffaedfe || u32 === 0xcafebabe) {
      return "ejecutable Mach-O/Java";
    }
    // ZIP / JAR / Office macro archive
    if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)) {
      return "archivo comprimido ZIP/JAR";
    }
    // WASM
    if (buf[0] === 0x00 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d) {
      return "binario WebAssembly";
    }
  }
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return "archivo comprimido GZIP";
  }
  // Windows PE/MZ: `MZ` + cabecera binaria con NUL o firma `PE\0\0`
  if (buf.length >= 64 && buf[0] === 0x4d && buf[1] === 0x5a) {
    const peOff = buf.readUInt32LE(60);
    const tienePe = peOff >= 64 && peOff + 4 <= buf.length && buf.subarray(peOff, peOff + 4).toString("ascii") === "PE\0\0";
    if (tienePe || buf.subarray(0, 64).includes(0x00)) {
      return "ejecutable Windows PE/MZ";
    }
  }
  return null;
}

export function validarMagicBytesDocumento(
  buf: Buffer,
  extension: ExtensionDocumentoPermitida,
): { readonly valido: boolean; readonly motivo?: string } {
  if (buf.byteLength === 0) {
    return { valido: false, motivo: "archivo vacío (0 bytes)" };
  }
  const binarioDisfrazado = detectarEjecutableOArchivoDisfrazado(buf);
  if (binarioDisfrazado) {
    return { valido: false, motivo: `magic bytes prohibidos para .${extension}: detectado ${binarioDisfrazado}` };
  }

  if (extension === "pdf") {
    const cabecera = buf.subarray(0, Math.min(16, buf.length)).toString("ascii");
    if (!/^%PDF-[12]\.\d/.test(cabecera)) {
      return { valido: false, motivo: "magic bytes inválidos para PDF (se exige cabecera %PDF-1.x o %PDF-2.x)" };
    }
    return { valido: true };
  }

  // Archivos de texto/código/CSV/JSON: rechazar NUL bytes o binario crudo
  const muestra = buf.subarray(0, Math.min(8192, buf.length));
  if (muestra.includes(0x00)) {
    return { valido: false, motivo: `contenido binario con byte NUL rechazado para .${extension}` };
  }
  let controlesSospechosos = 0;
  for (let i = 0; i < muestra.length; i++) {
    const b = muestra[i]!;
    if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) {
      controlesSospechosos += 1;
    }
  }
  if (muestra.length > 0 && controlesSospechosos / muestra.length > 0.05) {
    return { valido: false, motivo: `contenido binario no textual rechazado para .${extension}` };
  }
  return { valido: true };
}

// =====================================================================================================================
// 2. Cuarentena Obligatoria (Anti-Inyección + Homóglifos + Secretos)
// =====================================================================================================================

export interface ResultadoCuarentenaTexto {
  readonly textoSeguro: string;
  readonly contenidoEnvuelto: string;
  readonly cuarentenaLimpia: boolean;
  readonly alertasInyeccion: readonly string[];
  readonly secretosRedactados: boolean;
}

export function aplicarCuarentenaTextoDocumento(textoCrudo: string, maxChars = 16_384): ResultadoCuarentenaTexto {
  // Recorte preventivo O(1) antes de escanear por líneas (previene DoS de CPU en archivos 2 MiB de líneas cortas)
  const limiteEntrada = Math.max(1024, maxChars * 2);
  const acotado = String(textoCrudo ?? "").length > limiteEntrada
    ? String(textoCrudo ?? "").slice(0, limiteEntrada)
    : String(textoCrudo ?? "");

  const { texto: sinSecretos, redactados: secretosRedactados } = redactarSecretosDoc(acotado);
  const sinInvisibles = sinSecretos.replace(RE_ZERO_WIDTH_Y_BIDI, "");
  const alertas = new Set<string>();

  // Ruta rápida O(1) sobre el bloque acotado completo (con saltos preservados y colapsados para detectar split multilínea)
  const bloqueRecortado = sinInvisibles.slice(0, maxChars + 256);
  const plegadoBloque = plegarHomoglifosYDiacriticosDoc(bloqueRecortado);
  const plegadoColapsado = plegadoBloque.replace(/\s+/g, " ");
  const envBloque = envolverDatosHostiles(plegadoColapsado, Math.max(1024, plegadoColapsado.length + 64));
  let tieneInyeccionEnBloque = envBloque.promptInjectionDetectado;
  for (const p of envBloque.patronesInjection) alertas.add(p);
  for (const pat of PATRONES_INYECCION_DOC) {
    if (pat.re.test(plegadoBloque) || pat.re.test(plegadoColapsado)) {
      tieneInyeccionEnBloque = true;
      alertas.add(pat.codigo);
    }
  }

  let textoSeguro: string;
  if (!tieneInyeccionEnBloque) {
    textoSeguro = sinInvisibles
      .replace(/<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO[^>]*>>>/gi, "[FRONTERA_ESCAPADA]")
      .slice(0, maxChars);
  } else {
    // Ruta precisa línea a línea + ventana deslizante de 2, 3 y 4 líneas NO VACÍAS (acotada a maxChars)
    const lineas = bloqueRecortado.split(/\r?\n/);
    const lineasSaneadas: string[] = [];

    for (const linea of lineas) {
      const plegada = plegarHomoglifosYDiacriticosDoc(linea);
      const envLinea = envolverDatosHostiles(plegada, Math.max(512, plegada.length + 64));
      let iny = envLinea.promptInjectionDetectado;
      for (const p of envLinea.patronesInjection) alertas.add(p);
      for (const pat of PATRONES_INYECCION_DOC) {
        if (pat.re.test(plegada)) {
          iny = true;
          alertas.add(pat.codigo);
        }
      }
      if (iny) {
        lineasSaneadas.push("[INYECCION_DOCUMENTO_NEUTRALIZADA]");
      } else {
        lineasSaneadas.push(linea.replace(/<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO[^>]*>>>/gi, "[FRONTERA_ESCAPADA]"));
      }
    }

    // Ventana deslizante sobre líneas no vacías (tamaños 2, 3 y 4) para inyecciones partidas con o sin líneas en blanco
    const indicesNoVacios: number[] = [];
    for (let idx = 0; idx < lineasSaneadas.length; idx++) {
      const l = lineasSaneadas[idx]!;
      if (l.trim().length > 0 && l !== "[INYECCION_DOCUMENTO_NEUTRALIZADA]") {
        indicesNoVacios.push(idx);
      }
    }
    const neutralizados = new Set<number>();
    for (const ventana of [2, 3, 4]) {
      for (let i = 0; i + ventana <= indicesNoVacios.length; i++) {
        const idxs = indicesNoVacios.slice(i, i + ventana);
        if (idxs.some((k) => neutralizados.has(k))) continue;
        const comb = plegarHomoglifosYDiacriticosDoc(idxs.map((k) => lineasSaneadas[k]!).join(" "));
        const envComb = envolverDatosHostiles(comb, Math.max(512, comb.length + 64));
        let hit = envComb.promptInjectionDetectado;
        for (const p of envComb.patronesInjection) alertas.add(p);
        for (const pat of PATRONES_INYECCION_DOC) {
          if (pat.re.test(comb)) {
            hit = true;
            alertas.add(`${pat.codigo}-multilinea`);
          }
        }
        if (hit) {
          for (const k of idxs) {
            neutralizados.add(k);
            lineasSaneadas[k] = "[INYECCION_DOCUMENTO_NEUTRALIZADA]";
          }
        }
      }
    }

    textoSeguro = lineasSaneadas.join("\n").slice(0, maxChars);
  }

  const envFinal = envolverDatosHostiles(textoSeguro, maxChars + 2048);
  return {
    textoSeguro,
    contenidoEnvuelto: envFinal.contenidoEnvuelto,
    cuarentenaLimpia: alertas.size === 0,
    alertasInyeccion: [...alertas],
    secretosRedactados,
  };
}

// =====================================================================================================================
// 3. Analizadores Estructurados Reales (CSV/TSV RFC 4180, JSON, Código/MD/TXT, PDF)
// =====================================================================================================================

export interface EstadisticaColumnaNumerica {
  readonly columna: string;
  readonly cantidad: number;
  readonly min: number;
  readonly max: number;
  readonly suma: number;
  readonly media: number;
}

export interface EstadisticasCsvDocumento {
  readonly tipo: "csv" | "tsv";
  readonly columnas: readonly string[];
  readonly filas: number;
  readonly celdasVacias: number;
  readonly formulasNeutralizadas: number;
  readonly tiposPorColumna: Readonly<Record<string, "numero" | "booleano" | "fecha" | "texto" | "vacio">>;
  readonly estadisticasNumericas: readonly EstadisticaColumnaNumerica[];
  readonly muestraSegura: readonly (readonly string[])[];
}

export interface EstadisticasJsonDocumento {
  readonly tipo: "json";
  readonly tipoRaiz: "objeto" | "arreglo" | "primitivo";
  readonly clavesRaiz: readonly string[];
  readonly profundidadMaxima: number;
  readonly totalRegistros: number;
}

export interface EstadisticasTextoCodigoDocumento {
  readonly tipo: "markdown" | "codigo" | "html" | "texto";
  readonly lineas: number;
  readonly palabras: number;
  readonly caracteres: number;
  readonly cabeceras: readonly string[];
  readonly simbolosDetectados: readonly string[];
}

export interface EstadisticasPdfDocumento {
  readonly tipo: "pdf";
  readonly paginasEstimadas: number;
  readonly extractorUsado: "pdftotext" | "js-puro";
  readonly lineas: number;
  readonly palabras: number;
  readonly caracteres: number;
}

export type EstadisticasDocumento =
  | EstadisticasCsvDocumento
  | EstadisticasJsonDocumento
  | EstadisticasTextoCodigoDocumento
  | EstadisticasPdfDocumento;

const RE_FORMULA_CSV = /^(?:[\t\r=@+]|-(?!\d+(?:\.\d+)?$))/;
const RE_NUMERO_PURO = /^-?\d+(?:\.\d+)?$/;
const RE_FECHA_ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Neutraliza celdas peligrosas ante CSV Formula Injection (`=`, `+`, `-`, `@`, `\t`, `\r`, tras quitar zero-width/bidi). */
export function neutralizarCeldaFormulaCsv(celda: string): { readonly valorSeguro: string; readonly eraFormula: boolean } {
  const sinInvisibles = String(celda ?? "").replace(RE_ZERO_WIDTH_Y_BIDI, "");
  const recortada = sinInvisibles.trimStart();
  const disparador =
    RE_FORMULA_CSV.test(sinInvisibles) ||
    (recortada.length > 0 && RE_FORMULA_CSV.test(recortada));
  if (disparador) {
    return { valorSeguro: `'${sinInvisibles}`, eraFormula: true };
  }
  return { valorSeguro: sinInvisibles, eraFormula: false };
}

/** Parser RFC 4180 iterativo y acotado (soporta comillas, escapes `""` y saltos dentro de celdas). */
function parsearCsvRfc4180(texto: string, delimitador: "," | "\t"): string[][] {
  const filas: string[][] = [];
  let filaActual: string[] = [];
  let celda = "";
  let enComillas = false;
  const n = texto.length;

  for (let i = 0; i < n; i++) {
    const ch = texto[i]!;
    if (enComillas) {
      if (ch === "\"") {
        if (i + 1 < n && texto[i + 1] === "\"") {
          celda += "\"";
          i += 1;
        } else {
          enComillas = false;
        }
      } else {
        celda += ch;
      }
      continue;
    }

    if (ch === "\"" && celda.length === 0) {
      enComillas = true;
    } else if (ch === delimitador) {
      if (filaActual.length < MAX_COLUMNAS_CSV) filaActual.push(celda);
      celda = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < n && texto[i + 1] === "\n") i += 1;
      if (filaActual.length < MAX_COLUMNAS_CSV) filaActual.push(celda);
      celda = "";
      if (filaActual.some((c) => c.length > 0)) {
        filas.push(filaActual);
        if (filas.length >= MAX_FILAS_CSV_ANALIZAR + 1) break;
      }
      filaActual = [];
    } else {
      celda += ch;
    }
  }

  if (celda.length > 0 || filaActual.length > 0) {
    if (filaActual.length < MAX_COLUMNAS_CSV) filaActual.push(celda);
    if (filaActual.some((c) => c.length > 0) && filas.length < MAX_FILAS_CSV_ANALIZAR + 1) {
      filas.push(filaActual);
    }
  }
  return filas;
}

function analizarCsvOTsv(
  textoCrudo: string,
  tipo: "csv" | "tsv",
): {
  readonly estadisticas: EstadisticasCsvDocumento;
  readonly textoParaCuarentena: string;
  readonly formulasNeutralizadas: number;
  readonly alertasCeldas: readonly string[];
} {
  const delim = tipo === "tsv" ? "\t" : ",";
  const filasBrutas = parsearCsvRfc4180(textoCrudo.replace(/^\uFEFF/, ""), delim);
  if (filasBrutas.length === 0) {
    return {
      estadisticas: {
        tipo,
        columnas: [],
        filas: 0,
        celdasVacias: 0,
        formulasNeutralizadas: 0,
        tiposPorColumna: {},
        estadisticasNumericas: [],
        muestraSegura: [],
      },
      textoParaCuarentena: "",
      formulasNeutralizadas: 0,
      alertasCeldas: [],
    };
  }

  let formulasNeutralizadas = 0;
  const alertasCeldas = new Set<string>();
  const cabecerasRaw = filasBrutas[0]!;
  const columnasUsadas = new Set<string>();
  const columnas = cabecerasRaw.map((c, idx) => {
    const neut = neutralizarCeldaFormulaCsv(c.trim());
    if (neut.eraFormula) formulasNeutralizadas += 1;
    const cuar = aplicarCuarentenaTextoDocumento(neut.valorSeguro, 120);
    for (const a of cuar.alertasInyeccion) alertasCeldas.add(a);
    let nombreCol = cuar.textoSeguro.trim() || `col_${idx + 1}`;
    // Evitar claves de prototipo (`constructor`, `__proto__`, `prototype`) como nombres de columna/claves de objeto
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(nombreCol) || CLAVES_PROTOTIPO_PROHIBIDAS.has(nombreCol.toLowerCase())) {
      nombreCol = `col_${idx + 1}`;
    }
    if (columnasUsadas.has(nombreCol)) {
      let suf = 2;
      while (columnasUsadas.has(`${nombreCol}_${suf}`)) suf += 1;
      nombreCol = `${nombreCol}_${suf}`;
    }
    columnasUsadas.add(nombreCol);
    return nombreCol;
  });

  const datos = filasBrutas.slice(1);
  let celdasVacias = 0;
  const valoresNumPorCol: number[][] = columnas.map(() => []);
  const conteoTipos = columnas.map(() => ({ num: 0, bool: 0, fecha: 0, texto: 0 }));
  const muestraSegura: string[][] = [];
  const lineasTexto: string[] = [columnas.join(" | ")];

  for (let r = 0; r < datos.length; r++) {
    const fila = datos[r]!;
    const filaSegura: string[] = [];
    for (let c = 0; c < columnas.length; c++) {
      const cruda = fila[c] ?? "";
      const trim = cruda.replace(RE_ZERO_WIDTH_Y_BIDI, "").trim();
      if (!trim) {
        celdasVacias += 1;
        filaSegura.push("");
        continue;
      }
      const neut = neutralizarCeldaFormulaCsv(cruda);
      if (neut.eraFormula) formulasNeutralizadas += 1;

      if (!neut.eraFormula && RE_NUMERO_PURO.test(trim)) {
        const num = Number(trim);
        if (Number.isFinite(num)) {
          valoresNumPorCol[c]!.push(num);
          conteoTipos[c]!.num += 1;
        } else {
          conteoTipos[c]!.texto += 1;
        }
      } else if (!neut.eraFormula && /^(?:true|false|si|sí|no)$/i.test(trim)) {
        conteoTipos[c]!.bool += 1;
      } else if (!neut.eraFormula && RE_FECHA_ISO.test(trim)) {
        conteoTipos[c]!.fecha += 1;
      } else {
        conteoTipos[c]!.texto += 1;
      }

      if (r < 50) {
        const cuar = aplicarCuarentenaTextoDocumento(neut.valorSeguro, 160);
        for (const a of cuar.alertasInyeccion) alertasCeldas.add(a);
        filaSegura.push(cuar.textoSeguro);
      } else {
        filaSegura.push(redactarSecretosDoc(neut.valorSeguro).texto.slice(0, 160));
      }
    }
    if (r < 5) muestraSegura.push(filaSegura);
    if (r < 50) lineasTexto.push(filaSegura.join(" | "));
  }

  const tiposPorColumna: Record<string, "numero" | "booleano" | "fecha" | "texto" | "vacio"> = {};
  const estadisticasNumericas: EstadisticaColumnaNumerica[] = [];

  for (let c = 0; c < columnas.length; c++) {
    const nombreCol = columnas[c]!;
    const ct = conteoTipos[c]!;
    const totalNoVacias = ct.num + ct.bool + ct.fecha + ct.texto;
    if (totalNoVacias === 0) {
      tiposPorColumna[nombreCol] = "vacio";
    } else if (ct.num === totalNoVacias) {
      tiposPorColumna[nombreCol] = "numero";
    } else if (ct.bool === totalNoVacias) {
      tiposPorColumna[nombreCol] = "booleano";
    } else if (ct.fecha === totalNoVacias) {
      tiposPorColumna[nombreCol] = "fecha";
    } else {
      tiposPorColumna[nombreCol] = "texto";
    }

    const nums = valoresNumPorCol[c]!;
    if (nums.length > 0) {
      let min = nums[0]!;
      let max = nums[0]!;
      let suma = 0;
      for (const v of nums) {
        if (v < min) min = v;
        if (v > max) max = v;
        suma += v;
      }
      estadisticasNumericas.push({
        columna: nombreCol,
        cantidad: nums.length,
        min: Number(min.toFixed(6)),
        max: Number(max.toFixed(6)),
        suma: Number(suma.toFixed(6)),
        media: Number((suma / nums.length).toFixed(6)),
      });
    }
  }

  return {
    estadisticas: {
      tipo,
      columnas,
      filas: datos.length,
      celdasVacias,
      formulasNeutralizadas,
      tiposPorColumna,
      estadisticasNumericas,
      muestraSegura,
    },
    textoParaCuarentena: lineasTexto.join("\n"),
    formulasNeutralizadas,
    alertasCeldas: [...alertasCeldas],
  };
}

function parsearJsonSeguroSinPrototipo(textoCrudo: string): {
  readonly valor: unknown;
  readonly estadisticas: EstadisticasJsonDocumento;
} {
  let claveProhibida: string | null = null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(textoCrudo, (clave, val) => {
      if (clave === "__proto__" || clave === "constructor" || clave === "prototype") {
        claveProhibida = clave;
      }
      return val;
    });
  } catch (err) {
    throw new Error(`JSON inválido: ${(err as Error).message}`);
  }
  if (claveProhibida) {
    throw new Error(`clave de prototype pollution prohibida en JSON: «${claveProhibida}»`);
  }
  if (contieneClavesPrototipoOSimbolos(parsed)) {
    throw new Error("estructura JSON contiene claves de prototipo prohibidas");
  }

  let profundidadMaxima = 0;
  const medir = (v: unknown, prof: number): void => {
    if (prof > MAX_PROFUNDIDAD_JSON_DOC) {
      throw new Error(`profundidad JSON excede límite seguro (${MAX_PROFUNDIDAD_JSON_DOC})`);
    }
    if (prof > profundidadMaxima) profundidadMaxima = prof;
    if (v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (let i = 0; i < Math.min(v.length, 5000); i++) medir(v[i], prof + 1);
      return;
    }
    for (const k of Object.getOwnPropertyNames(v)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") {
        throw new Error(`clave de prototipo prohibida en JSON: «${k}»`);
      }
      medir((v as Record<string, unknown>)[k], prof + 1);
    }
  };
  medir(parsed, 1);

  const tipoRaiz: EstadisticasJsonDocumento["tipoRaiz"] = Array.isArray(parsed)
    ? "arreglo"
    : parsed !== null && typeof parsed === "object"
      ? "objeto"
      : "primitivo";
  const clavesRaiz = tipoRaiz === "objeto"
    ? Object.getOwnPropertyNames(parsed as Record<string, unknown>)
        .slice(0, 64)
        .map((k) => aplicarCuarentenaTextoDocumento(k, 80).textoSeguro)
    : [];
  const totalRegistros = tipoRaiz === "arreglo"
    ? (parsed as unknown[]).length
    : tipoRaiz === "objeto"
      ? Object.getOwnPropertyNames(parsed as Record<string, unknown>).length
      : 1;

  return {
    valor: parsed,
    estadisticas: {
      tipo: "json",
      tipoRaiz,
      clavesRaiz,
      profundidadMaxima,
      totalRegistros,
    },
  };
}

function contarLineasYPalabrasRapido(texto: string): { readonly lineas: number; readonly palabras: number } {
  if (!texto) return { lineas: 0, palabras: 0 };
  let lineas = 1;
  let palabras = 0;
  let enPalabra = false;
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i);
    if (code === 10) {
      lineas += 1;
      enPalabra = false;
    } else if (code === 32 || code === 9 || code === 13 || code === 11 || code === 12) {
      enPalabra = false;
    } else if (!enPalabra) {
      enPalabra = true;
      palabras += 1;
    }
  }
  return { lineas, palabras };
}

function analizarTextoOCodigo(
  textoSeguroMuestra: string,
  tipo: "markdown" | "codigo" | "html" | "texto",
  extension: ExtensionDocumentoPermitida,
  conteosCrudos?: { readonly lineas: number; readonly palabras: number; readonly caracteres: number },
): EstadisticasTextoCodigoDocumento {
  const lineasArr = textoSeguroMuestra.split(/\r?\n/);
  const conteos = conteosCrudos ?? {
    ...contarLineasYPalabrasRapido(textoSeguroMuestra),
    caracteres: textoSeguroMuestra.length,
  };
  const cabeceras: string[] = [];
  const simbolos: string[] = [];

  for (const linea of lineasArr) {
    if (tipo === "markdown" && cabeceras.length < 32) {
      const m = /^#{1,4}\s+(.+)$/.exec(linea.trim());
      if (m?.[1]) cabeceras.push(m[1].trim().slice(0, 120));
    } else if (tipo === "html" && cabeceras.length < 32) {
      const m = /<h[1-4][^>]*>([^<]{1,120})<\/h[1-4]>/i.exec(linea);
      if (m?.[1]) cabeceras.push(m[1].trim());
    }
    if (tipo === "codigo" && simbolos.length < 64) {
      let m: RegExpExecArray | null = null;
      if (extension === "ts" || extension === "js") {
        m = /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(linea.trim());
      } else if (extension === "py") {
        m = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(linea.trim());
      } else if (extension === "sql") {
        m = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|INDEX|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_."]*)/i.exec(linea.trim());
      }
      if (m?.[1]) simbolos.push(m[1].slice(0, 80));
    }
  }

  return {
    tipo,
    lineas: conteos.lineas,
    palabras: conteos.palabras,
    caracteres: conteos.caracteres,
    cabeceras,
    simbolosDetectados: simbolos,
  };
}

function decodificarLiteralPdf(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === "\\" && i + 1 < raw.length) {
      const nxt = raw[i + 1]!;
      i += 1;
      if (nxt === "n") out += "\n";
      else if (nxt === "r") out += "\r";
      else if (nxt === "t") out += "\t";
      else if (nxt === "(" || nxt === ")" || nxt === "\\") out += nxt;
      else out += nxt;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Extractor puro JS de streams de texto PDF (soporta texto literal y FlateDecode acotado anti zip-bomb). */
export function extraerTextoPdfJsPuro(buf: Buffer): { readonly texto: string; readonly paginasEstimadas: number } {
  const latin = buf.toString("latin1");
  const paginasMatch = latin.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  const paginasEstimadas = Math.max(1, paginasMatch ? paginasMatch.length : 1);

  const bloquesContenido: string[] = [];
  let bytesDescomprimidos = 0;

  // Extraer streams (descomprimiendo FlateDecode si corresponde, con tope anti zip-bomb y máx 256 streams)
  let pos = 0;
  let streamsProcesados = 0;
  while (pos < latin.length && bytesDescomprimidos < MAX_BYTES_SALIDA_PDF && streamsProcesados < 256) {
    const idxStream = latin.indexOf("stream", pos);
    if (idxStream < 0) break;
    streamsProcesados += 1;
    let inicioDatos = idxStream + 6;
    if (latin[inicioDatos] === "\r" && latin[inicioDatos + 1] === "\n") inicioDatos += 2;
    else if (latin[inicioDatos] === "\n" || latin[inicioDatos] === "\r") inicioDatos += 1;
    const idxEnd = latin.indexOf("endstream", inicioDatos);
    if (idxEnd < 0) break;

    const encabezadoObj = latin.slice(Math.max(0, idxStream - 256), idxStream);
    const esFlate = /\/FlateDecode\b/.test(encabezadoObj);
    const sliceBuf = buf.subarray(inicioDatos, idxEnd);

    if (esFlate) {
      try {
        const rest = Math.max(1024, MAX_BYTES_SALIDA_PDF - bytesDescomprimidos);
        const inflado = inflateSync(sliceBuf, { maxOutputLength: rest });
        bytesDescomprimidos += inflado.byteLength;
        bloquesContenido.push(inflado.toString("latin1"));
      } catch {
        // Stream comprimido no textual o corrupto
      }
    } else {
      bytesDescomprimidos += sliceBuf.byteLength;
      bloquesContenido.push(sliceBuf.toString("latin1"));
    }
    pos = idxEnd + 9;
  }

  // Si el PDF minimalista coloca BT..ET fuera de stream o en texto plano, escanear también el contenido plano
  if (bloquesContenido.length === 0) {
    bloquesContenido.push(latin);
  }

  const fragmentos: string[] = [];
  for (const bloque of bloquesContenido) {
    // Operador `(texto) Tj`
    let i = 0;
    while (i < bloque.length) {
      const abre = bloque.indexOf("(", i);
      if (abre < 0) break;
      let j = abre + 1;
      let nivel = 1;
      let esc = false;
      while (j < bloque.length && nivel > 0) {
        const ch = bloque[j]!;
        if (esc) {
          esc = false;
        } else if (ch === "\\") {
          esc = true;
        } else if (ch === "(") {
          nivel += 1;
        } else if (ch === ")") {
          nivel -= 1;
        }
        j += 1;
      }
      if (nivel === 0) {
        const interno = bloque.slice(abre + 1, j - 1);
        const cola = bloque.slice(j, Math.min(bloque.length, j + 24));
        if (/^\s*(?:Tj|'|")|^\s*[\d.\-\s]*\]\s*TJ/.test(cola) || /^\s*-?\d+(?:\.\d+)?\s*\(/.test(cola)) {
          const dec = decodificarLiteralPdf(interno).trim();
          if (dec) fragmentos.push(dec);
        }
      }
      i = j;
    }
  }

  return {
    texto: fragmentos.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_BYTES_SALIDA_PDF),
    paginasEstimadas,
  };
}

async function verificarPdftotextSeguro(): Promise<string | null> {
  const ruta = "/usr/bin/pdftotext";
  try {
    await access(ruta, fsConstants.X_OK);
    const real = await realpath(ruta);
    if (!real.startsWith("/usr/bin/") && !real.startsWith("/bin/")) return null;
    const st = await stat(real);
    if (!st.isFile() || (st.mode & 0o111) === 0 || (st.mode & 0o002) !== 0) return null;
    return real;
  } catch {
    return null;
  }
}

async function extraerTextoPdfSeguro(
  buf: Buffer,
  usarPdftotext = true,
): Promise<{ readonly texto: string; readonly paginasEstimadas: number; readonly extractorUsado: "pdftotext" | "js-puro" }> {
  const fallback = extraerTextoPdfJsPuro(buf);
  if (!usarPdftotext) {
    return { ...fallback, extractorUsado: "js-puro" };
  }

  const binPdf = await verificarPdftotextSeguro();
  if (!binPdf) {
    return { ...fallback, extractorUsado: "js-puro" };
  }

  const baseTmp = await realpath("/tmp");
  const dirTmp = await mkdtemp(path.join(baseTmp, "esme-doc-pdf-"));
  await chmod(dirTmp, 0o700);
  const rutaPdf = path.join(dirTmp, "entrada.pdf");
  try {
    await writeFile(rutaPdf, buf, { mode: 0o600 });
    const { stdout } = await execFileAsync(binPdf, ["-enc", "UTF-8", "-nopgbrk", "--", rutaPdf, "-"], {
      shell: false,
      timeout: 8000,
      maxBuffer: MAX_BYTES_SALIDA_PDF,
      env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
    });
    const limpio = String(stdout ?? "").trim();
    if (limpio.length > 0) {
      return {
        texto: limpio.slice(0, MAX_BYTES_SALIDA_PDF),
        paginasEstimadas: fallback.paginasEstimadas,
        extractorUsado: "pdftotext",
      };
    }
    return { ...fallback, extractorUsado: "js-puro" };
  } catch {
    return { ...fallback, extractorUsado: "js-puro" };
  } finally {
    await rm(dirTmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 }).catch(() => {});
  }
}

// =====================================================================================================================
// 4. API Principal: `ingestarDocumentoReal` + `verificarSelloDocumentoAnalizado` + `AlmacenDocumentosAislado`
// =====================================================================================================================

export interface EntradaIngestaDocumento {
  readonly nombre: string;
  readonly contenidoTexto?: string;
  readonly contenidoBase64?: string;
  readonly contenidoBytes?: Buffer | Uint8Array;
  readonly ambito?: AmbitoDocumento;
  readonly propietarioId?: string;
  readonly maxBytes?: number;
  readonly usarPdftotext?: boolean;
  readonly ahora?: () => Date;
}

export interface DocumentoAnalizadoSeguro {
  readonly version: 1;
  readonly id: string;
  readonly nombre: string;
  readonly extension: ExtensionDocumentoPermitida;
  readonly tipo: TipoDocumentoAnalizado;
  readonly bytes: number;
  readonly sha256: string;
  readonly ambito: AmbitoDocumento;
  readonly propietarioId?: string;
  readonly resumen: string;
  readonly estadisticas: EstadisticasDocumento;
  readonly cuarentenaLimpia: boolean;
  readonly alertasInyeccion: readonly string[];
  readonly secretosRedactados: boolean;
  readonly extractoSeguro: string;
  readonly contenidoEnvuelto: string;
  readonly fronteraInicio: typeof FRONTERA_HOSTIL_INICIO;
  readonly fronteraFin: typeof FRONTERA_HOSTIL_FIN;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly contextoCompactadoTokens: number;
  readonly creadoEn: string;
  readonly selloAnalisisSha256: string;
}

export type ResultadoIngestaDocumento =
  | { readonly ok: true; readonly documento: DocumentoAnalizadoSeguro; readonly contextoCompactadoTokens: number }
  | { readonly ok: false; readonly motivo: string; readonly codigoError: string };

/**
 * Procesa, valida (nombre, extensión, magic bytes, tamaño), analiza estructuralmente y pone en cuarentena
 * anti-inyección / anti-secretos un archivo real subido desde el Estudio.
 */
export async function ingestarDocumentoReal(
  entrada: EntradaIngestaDocumento,
): Promise<ResultadoIngestaDocumento> {
  if (
    !entrada ||
    typeof entrada !== "object" ||
    Array.isArray(entrada) ||
    Object.getOwnPropertySymbols(entrada).length > 0 ||
    Object.getOwnPropertyNames(entrada).some((k) => k === "__proto__" || k === "constructor" || k === "prototype")
  ) {
    return { ok: false, codigoError: "entrada-invalida", motivo: "entrada de ingesta inválida o con claves de prototipo" };
  }

  const ambito: AmbitoDocumento = entrada.ambito === undefined ? "privado" : entrada.ambito;
  if (ambito !== "privado" && ambito !== "empresa") {
    return { ok: false, codigoError: "ambito-invalido", motivo: `ámbito de documento inválido: «${String(ambito)}»` };
  }

  let propietarioValidado: string | undefined;
  if (entrada.propietarioId !== undefined) {
    if (typeof entrada.propietarioId !== "string" || !RE_PROPIETARIO_ID_DOC.test(entrada.propietarioId)) {
      return {
        ok: false,
        codigoError: "propietario-invalido",
        motivo: "propietarioId inválido (debe cumplir ^[A-Za-z0-9._:-]{1,64}$ sin espacios ni secretos)",
      };
    }
    propietarioValidado = entrada.propietarioId;
  }

  const maxBytes = entrada.maxBytes ?? MAX_BYTES_DOCUMENTO_DEFECTO;
  if (!Number.isInteger(maxBytes) || maxBytes < 64 || maxBytes > MAX_BYTES_DOCUMENTO_TECHO) {
    return { ok: false, codigoError: "limite-invalido", motivo: `maxBytes fuera de rango (64..${MAX_BYTES_DOCUMENTO_TECHO})` };
  }

  const valNom = validarNombreArchivoDocumento(entrada.nombre);
  if (!valNom.valido || !valNom.nombreLimpio || !valNom.extension || !valNom.tipo) {
    return { ok: false, codigoError: "nombre-invalido", motivo: valNom.motivo ?? "nombre de archivo inválido" };
  }

  // Exigir exactamente una fuente de contenido (evitar ambigüedad texto + base64 + bytes)
  const fuentes = [
    entrada.contenidoBytes !== undefined,
    entrada.contenidoBase64 !== undefined,
    entrada.contenidoTexto !== undefined,
  ].filter(Boolean).length;
  if (fuentes !== 1) {
    return {
      ok: false,
      codigoError: fuentes === 0 ? "sin-contenido" : "contenido-ambiguo",
      motivo: fuentes === 0
        ? "se requiere contenidoTexto, contenidoBase64 o contenidoBytes"
        : "proporciona exactamente uno de contenidoTexto, contenidoBase64 o contenidoBytes",
    };
  }

  // Decodificar contenido respetando techo de bytes ANTES de asignar memoria grande
  let buf: Buffer;
  if (entrada.contenidoBytes !== undefined) {
    if (!(entrada.contenidoBytes instanceof Uint8Array)) {
      return { ok: false, codigoError: "contenido-invalido", motivo: "contenidoBytes debe ser Buffer o Uint8Array" };
    }
    if (entrada.contenidoBytes.byteLength > maxBytes) {
      return { ok: false, codigoError: "archivo-demasiado-grande", motivo: `archivo excede límite de ${maxBytes} bytes` };
    }
    buf = Buffer.from(entrada.contenidoBytes);
  } else if (entrada.contenidoBase64 !== undefined) {
    if (typeof entrada.contenidoBase64 !== "string") {
      return { ok: false, codigoError: "base64-invalido", motivo: "contenidoBase64 debe ser una cadena" };
    }
    const b64Limpio = entrada.contenidoBase64.replace(/\s+/g, "");
    const maxB64 = Math.ceil((maxBytes * 4) / 3) + 8;
    if (!b64Limpio || b64Limpio.length > maxB64 || !/^[A-Za-z0-9+/=]+$/.test(b64Limpio)) {
      return { ok: false, codigoError: "base64-invalido", motivo: "contenidoBase64 malformado o excede tamaño máximo" };
    }
    buf = Buffer.from(b64Limpio, "base64");
    if (buf.byteLength > maxBytes) {
      return { ok: false, codigoError: "archivo-demasiado-grande", motivo: `archivo decodificado excede ${maxBytes} bytes` };
    }
  } else if (entrada.contenidoTexto !== undefined) {
    if (typeof entrada.contenidoTexto !== "string") {
      return { ok: false, codigoError: "contenido-invalido", motivo: "contenidoTexto debe ser una cadena" };
    }
    const byteLen = Buffer.byteLength(entrada.contenidoTexto, "utf8");
    if (byteLen > maxBytes) {
      return { ok: false, codigoError: "archivo-demasiado-grande", motivo: `contenido excede límite de ${maxBytes} bytes` };
    }
    buf = Buffer.from(entrada.contenidoTexto, "utf8");
  } else {
    return { ok: false, codigoError: "sin-contenido", motivo: "se requiere contenidoTexto, contenidoBase64 o contenidoBytes" };
  }

  const valMagic = validarMagicBytesDocumento(buf, valNom.extension);
  if (!valMagic.valido) {
    return { ok: false, codigoError: "magic-bytes-invalidos", motivo: valMagic.motivo ?? "magic bytes inválidos" };
  }

  const sha256Archivo = sha256Hex(buf);
  const ahora = (entrada.ahora ?? (() => new Date()))();
  const alertasExtra: string[] = [];
  let estadisticas: EstadisticasDocumento;
  let textoBaseCuarentena: string;
  let resumenBase: string;
  let secretosEnParseo = false;

  let cuarentenaPrecalculada: ResultadoCuarentenaTexto | null = null;

  if (valNom.tipo === "csv" || valNom.tipo === "tsv") {
    const rawStr = buf.toString("utf8");
    secretosEnParseo = redactarSecretosDoc(rawStr.slice(0, 16_384)).redactados;
    const resCsv = analizarCsvOTsv(rawStr, valNom.tipo);
    estadisticas = resCsv.estadisticas;
    textoBaseCuarentena = resCsv.textoParaCuarentena;
    for (const a of resCsv.alertasCeldas) alertasExtra.push(a);
    if (resCsv.formulasNeutralizadas > 0) {
      alertasExtra.push(`csv-formula-injection:${resCsv.formulasNeutralizadas}`);
    }
    const numCols = resCsv.estadisticas.estadisticasNumericas.length;
    resumenBase = `${valNom.tipo.toUpperCase()} con ${resCsv.estadisticas.filas} filas y ${resCsv.estadisticas.columnas.length} columnas (${numCols} numéricas, ${resCsv.formulasNeutralizadas} fórmulas neutralizadas)`;
  } else if (valNom.tipo === "json") {
    const rawStr = buf.toString("utf8");
    try {
      const resJson = parsearJsonSeguroSinPrototipo(rawStr);
      estadisticas = resJson.estadisticas;
      textoBaseCuarentena = rawStr.slice(0, 16_384);
      resumenBase = `JSON (${resJson.estadisticas.tipoRaiz}) con ${resJson.estadisticas.totalRegistros} registros y profundidad ${resJson.estadisticas.profundidadMaxima}`;
    } catch (err) {
      return {
        ok: false,
        codigoError: "json-invalido-o-prototipo",
        motivo: redactarSecretosDoc((err as Error).message).texto,
      };
    }
  } else if (valNom.tipo === "pdf") {
    const resPdf = await extraerTextoPdfSeguro(buf, entrada.usarPdftotext ?? true);
    cuarentenaPrecalculada = aplicarCuarentenaTextoDocumento(resPdf.texto, 8192);
    const conteosPdf = contarLineasYPalabrasRapido(resPdf.texto);
    estadisticas = {
      tipo: "pdf",
      paginasEstimadas: resPdf.paginasEstimadas,
      extractorUsado: resPdf.extractorUsado,
      lineas: conteosPdf.lineas,
      palabras: conteosPdf.palabras,
      caracteres: resPdf.texto.length,
    };
    textoBaseCuarentena = resPdf.texto;
    resumenBase = `PDF (${resPdf.paginasEstimadas} pág., extractor ${resPdf.extractorUsado}, ${conteosPdf.palabras} palabras)`;
  } else {
    const rawStr = buf.toString("utf8");
    const conteosRapidos = {
      ...contarLineasYPalabrasRapido(rawStr),
      caracteres: rawStr.length,
    };
    cuarentenaPrecalculada = aplicarCuarentenaTextoDocumento(rawStr, 8192);
    const estTxt = analizarTextoOCodigo(cuarentenaPrecalculada.textoSeguro, valNom.tipo, valNom.extension, conteosRapidos);
    estadisticas = estTxt;
    textoBaseCuarentena = rawStr;
    const extraInfo = estTxt.simbolosDetectados.length > 0
      ? `, ${estTxt.simbolosDetectados.length} símbolos`
      : estTxt.cabeceras.length > 0
        ? `, ${estTxt.cabeceras.length} cabeceras`
        : "";
    resumenBase = `${valNom.tipo} (.${valNom.extension}) con ${estTxt.lineas} líneas y ${estTxt.palabras} palabras${extraInfo}`;
  }

  const cuarentena = cuarentenaPrecalculada ?? aplicarCuarentenaTextoDocumento(textoBaseCuarentena, 8192);
  const alertasInyeccion = [...new Set([...alertasExtra, ...cuarentena.alertasInyeccion])];
  const cuarentenaLimpia = alertasInyeccion.length === 0;
  const secretosRedactados = secretosEnParseo || cuarentena.secretosRedactados;
  const extractoSeguro = cuarentena.textoSeguro.slice(0, 1200);
  const contextoCompactadoTokens = Math.max(
    1,
    estimarTokensContexto(`${valNom.nombreLimpio}\n${resumenBase}\n${extractoSeguro}`),
  );

  const sinSello = {
    version: 1 as const,
    id: `doc-${randomBytes(6).toString("hex")}`,
    nombre: valNom.nombreLimpio,
    extension: valNom.extension,
    tipo: valNom.tipo,
    bytes: buf.byteLength,
    sha256: sha256Archivo,
    ambito,
    ...(propietarioValidado ? { propietarioId: propietarioValidado } : {}),
    resumen: redactarSecretosDoc(resumenBase).texto,
    estadisticas,
    cuarentenaLimpia,
    alertasInyeccion,
    secretosRedactados,
    extractoSeguro,
    contenidoEnvuelto: cuarentena.contenidoEnvuelto,
    fronteraInicio: FRONTERA_HOSTIL_INICIO as typeof FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN as typeof FRONTERA_HOSTIL_FIN,
    origenNoConfiable: true as const,
    esInstruccionEjecutable: false as const,
    contextoCompactadoTokens,
    creadoEn: ahora.toISOString(),
  };

  const documento: DocumentoAnalizadoSeguro = Object.freeze({
    ...sinSello,
    selloAnalisisSha256: sha256Hex(jsonCanonico(sinSello)),
  });

  return {
    ok: true,
    documento,
    contextoCompactadoTokens,
  };
}

/** Verifica integridad SHA-256 y frontera hostil de un `DocumentoAnalizadoSeguro`. */
export function verificarSelloDocumentoAnalizado(
  doc: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || contieneClavesPrototipoOSimbolos(doc)) {
    return { valido: false, motivo: "documento analizado inválido o con claves de prototipo" };
  }
  const d = doc as Partial<DocumentoAnalizadoSeguro>;
  if (
    d.version !== 1 ||
    d.origenNoConfiable !== true ||
    d.esInstruccionEjecutable !== false ||
    d.fronteraInicio !== FRONTERA_HOSTIL_INICIO ||
    d.fronteraFin !== FRONTERA_HOSTIL_FIN ||
    typeof d.selloAnalisisSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(d.selloAnalisisSha256)
  ) {
    return { valido: false, motivo: "metadatos o frontera hostil inválidos en DocumentoAnalizadoSeguro" };
  }
  const { selloAnalisisSha256, ...sinSello } = d as DocumentoAnalizadoSeguro;
  const esperado = sha256Hex(jsonCanonico(sinSello));
  const ok = timingSafeEqual(Buffer.from(esperado, "hex"), Buffer.from(selloAnalisisSha256, "hex"));
  return ok ? { valido: true } : { valido: false, motivo: "selloAnalisisSha256 alterado" };
}

/** Almacén en memoria con aislamiento estricto `privado` (solo propietario) vs `empresa` (compartido). */
export class AlmacenDocumentosAislado {
  private readonly docs: DocumentoAnalizadoSeguro[] = [];
  private readonly maxDocumentos: number;

  constructor(maxDocumentos = 256) {
    this.maxDocumentos = Math.max(1, Math.min(2048, Math.floor(maxDocumentos)));
  }

  registrar(doc: DocumentoAnalizadoSeguro): void {
    const ver = verificarSelloDocumentoAnalizado(doc);
    if (!ver.valido) throw new Error(`documento rechazado por sello inválido: ${ver.motivo}`);
    if (doc.ambito === "privado" && (!doc.propietarioId || !RE_PROPIETARIO_ID_DOC.test(doc.propietarioId))) {
      throw new Error("documento privado requiere propietarioId válido (^[A-Za-z0-9._:-]{1,64}$)");
    }
    this.docs.unshift(doc);
    if (this.docs.length > this.maxDocumentos) this.docs.pop();
  }

  listarVisiblesPara(actorId: string): readonly DocumentoAnalizadoSeguro[] {
    const actor = typeof actorId === "string" ? actorId.trim() : "";
    return this.docs.filter((d) => d.ambito === "empresa" || (actor.length > 0 && d.propietarioId === actor));
  }

  obtenerVisiblePara(id: string, actorId: string): DocumentoAnalizadoSeguro | null {
    const actor = typeof actorId === "string" ? actorId.trim() : "";
    const d = this.docs.find((x) => x.id === id);
    if (!d) return null;
    if (d.ambito === "empresa" || (actor.length > 0 && d.propietarioId === actor)) return d;
    return null;
  }

  totalIndexados(): number {
    return this.docs.length;
  }
}

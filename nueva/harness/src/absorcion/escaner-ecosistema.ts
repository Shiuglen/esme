// Escáner de Cuarentena del Ecosistema (solo lectura; jamás ejecuta código no confiable).
// Inspecciona una carpeta/paquete/skill/servidor MCP candidato y extrae:
//  1. Frontera legal automática (`clasificarLicencia`): separa permisivas absorbibles (`MIT`, `Apache-2.0`,
//     `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`) de copyleft/restringidas/propietaria/ausente/conflicto.
//  2. Detector de humo («granjas de estrellas» sin código real) y amenazas de cadena de suministro
//     (archivos `.zip` con contraseña, binarios `.exe`/`.dll`/ELF, scripts `preinstall`/`postinstall` peligrosos,
//     exfiltración en `SKILL.md` o manifiestos MCP, symlinks escapando fuera de raíz).
//  3. Mapa estructural determinista (exportaciones, herramientas MCP, endpoints, esquemas, proporción de código).
import { constants as fsConstants } from "node:fs";
import { lstat, open, readdir, readlink, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { calcularHuellaHushrun } from "../ensayo/huella-hushrun.js";
import { redactarSecretosTexto } from "../ensayo/economizador.js";
import { enmascararCodigo } from "../fuerza/enmascarar.js";

const EXCLUSIONES_ESCANER = new Set([".git", "node_modules"]);
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const MAX_BYTES_TEXTO = 2 * 1024 * 1024;
const MAX_ARCHIVOS_ESCANEO = 4000;

export const LICENCIAS_PERMISIVAS_ABSORBIBLES = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
] as const;
const SET_PERMISIVAS = new Set<string>(LICENCIAS_PERMISIVAS_ABSORBIBLES);

export type FronteraLicencia = "codigo-absorbible" | "solo-invariante-o-rechazar";
export type CategoriaLicencia =
  | "permisiva"
  | "copyleft"
  | "restringida"
  | "propietaria"
  | "ausente"
  | "conflicto"
  | "desconocida";

export type FuenteLicenciaDetectada = {
  readonly origen: "LICENSE" | "package.json" | "pyproject.toml" | "spdx";
  readonly identificador: string;
  readonly categoria: CategoriaLicencia;
  readonly frontera: FronteraLicencia;
};

export type ResultadoLicencia = {
  readonly identificador: string;
  readonly categoria: CategoriaLicencia;
  readonly frontera: FronteraLicencia;
  readonly conflictoFuentes: boolean;
  readonly fuentes: readonly FuenteLicenciaDetectada[];
  readonly detalle: string;
};

export type CodigoAlertaCuarentena =
  | "repo-sin-codigo-humo"
  | "archivo-binario-sospechoso"
  | "zip-con-contrasena"
  | "archivo-comprimido-opaco"
  | "readme-instala-binario-con-clave"
  | "script-instalacion-peligroso"
  | "exfiltracion-en-skill-o-mcp"
  | "lectura-secretos-sospechosa"
  | "symlink-escape-raiz"
  | "json-corrupto-o-prototipo"
  | "escaneo-incompleto";

export type AlertaCuarentena = {
  readonly codigo: CodigoAlertaCuarentena;
  readonly severidad: "critica" | "alta" | "media";
  readonly categoria: "seguridad" | "humo";
  readonly archivo: string;
  readonly detalle: string;
};

export type HerramientaMcpDetectada = {
  readonly nombre: string;
  readonly tieneEsquema: boolean;
  readonly archivo: string;
};

export type MapaEstructuralCandidato = {
  readonly archivosTotales: number;
  readonly archivosCodigo: number;
  readonly archivosDocumentacion: number;
  readonly archivosPruebas: number;
  readonly archivosBinarios: number;
  readonly bytesCodigo: number;
  readonly bytesDocumentacion: number;
  readonly lineasCodigoReal: number;
  readonly lineasDocumentacion: number;
  /** Proporción finita `bytesCodigo / (bytesCodigo + bytesDocumentacion)` en `[0, 1]`. */
  readonly proporcionCodigo: number;
  readonly exportaciones: readonly string[];
  readonly herramientasMcp: readonly HerramientaMcpDetectada[];
  readonly endpoints: readonly string[];
  readonly esquemas: readonly string[];
  readonly tieneSkillMd: boolean;
  readonly tienePackageJson: boolean;
  readonly tienePyprojectToml: boolean;
};

export type TipoCandidatoEcosistema = "paquete" | "skill" | "servidor-mcp" | "regla" | "desconocido";

export type OpcionesEscaneoEcosistema = {
  readonly tipoEsperado?: TipoCandidatoEcosistema;
  readonly excluir?: readonly (string | RegExp)[];
  /** Límite máximo de archivos a inspeccionar (por defecto 4000); excederlo emite alerta `escaneo-incompleto` (falla cerrado). */
  readonly maxArchivos?: number;
};

export type ResultadoEscaneoEcosistema = {
  readonly version: 1;
  readonly carpeta: string;
  readonly nombreDetectado: string;
  readonly tipoDetectado: TipoCandidatoEcosistema;
  readonly huellaArbol: string;
  readonly licencia: ResultadoLicencia;
  readonly alertas: readonly AlertaCuarentena[];
  readonly alertasSeguridad: readonly AlertaCuarentena[];
  readonly alertasHumo: readonly AlertaCuarentena[];
  readonly limpio: boolean;
  readonly mapa: MapaEstructuralCandidato;
};

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function estaDentroDe(raizReal: string, candidato: string): boolean {
  const rel = path.relative(raizReal, candidato);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

function auditarSinPrototipo(valor: unknown, prof = 0): void {
  if (prof > 24 || valor === null || typeof valor !== "object") return;
  if (Array.isArray(valor)) {
    for (const v of valor) auditarSinPrototipo(v, prof + 1);
    return;
  }
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO.has(k)) throw new Error(`clave prohibida en JSON: ${k}`);
    auditarSinPrototipo((valor as Record<string, unknown>)[k], prof + 1);
  }
}

// =====================================================================================================================
// 1. Frontera legal automática (`clasificarLicencia`)
// =====================================================================================================================

function clasificarAtomoSpdx(atomoCrudo: string): {
  readonly identificador: string;
  readonly categoria: CategoriaLicencia;
  readonly frontera: FronteraLicencia;
} {
  const limpio = atomoCrudo.trim().replace(/^\(+|\)+$/g, "").trim();
  if (!limpio) return { identificador: "ausente", categoria: "ausente", frontera: "solo-invariante-o-rechazar" };

  const norm = limpio.toUpperCase().replace(/\s+/g, " ");
  if (/^SEE LICENSE IN\b/.test(norm)) {
    return { identificador: limpio, categoria: "desconocida", frontera: "solo-invariante-o-rechazar" };
  }
  if (/^(?:UNLICENSED|PROPRIETARY|COMMERCIAL|ALL RIGHTS RESERVED|NONE)$/.test(norm)) {
    return { identificador: limpio, categoria: "propietaria", frontera: "solo-invariante-o-rechazar" };
  }

  // Coincidencia exacta / canónica permisiva
  if (norm === "MIT" || norm === "MIT LICENSE") {
    return { identificador: "MIT", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (norm === "APACHE-2.0" || norm === "APACHE 2.0" || norm === "APACHE LICENSE 2.0") {
    return { identificador: "Apache-2.0", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (norm === "BSD-2-CLAUSE" || norm === "BSD 2-CLAUSE") {
    return { identificador: "BSD-2-Clause", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (norm === "BSD-3-CLAUSE" || norm === "BSD 3-CLAUSE") {
    return { identificador: "BSD-3-Clause", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (norm === "ISC" || norm === "ISC LICENSE") {
    return { identificador: "ISC", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (norm === "0BSD" || norm === "BSD-0-CLAUSE") {
    return { identificador: "0BSD", categoria: "permisiva", frontera: "codigo-absorbible" };
  }

  // Copyleft y restringidas conocidas
  if (/^(?:A?L?GPL|GNU\s+(?:AFFERO\s+|LESSER\s+)?GENERAL\s+PUBLIC\s+LICENSE)/.test(norm)) {
    return { identificador: limpio, categoria: "copyleft", frontera: "solo-invariante-o-rechazar" };
  }
  if (/^(?:SSPL|ELASTIC-2\.0|BUSL|BSL-1\.1|COMMONS-CLAUSE|FAIR-SOURCE|FSL-|MPL-|EPL-|EUPL-|CDDL-|CC-BY-NC|CC-BY-SA|CPL-)/.test(norm)) {
    return { identificador: limpio, categoria: "restringida", frontera: "solo-invariante-o-rechazar" };
  }
  if (SET_PERMISIVAS.has(limpio)) {
    return { identificador: limpio, categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  return { identificador: limpio, categoria: "desconocida", frontera: "solo-invariante-o-rechazar" };
}

type TokenSpdx =
  | { readonly tipo: "LPAREN" }
  | { readonly tipo: "RPAREN" }
  | { readonly tipo: "AND" }
  | { readonly tipo: "OR" }
  | { readonly tipo: "ID"; readonly valor: string };

function tokenizarSpdx(expr: string): TokenSpdx[] {
  const tokens: TokenSpdx[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const ch = expr[i]!;
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "(") { tokens.push({ tipo: "LPAREN" }); i++; continue; }
    if (ch === ")") { tokens.push({ tipo: "RPAREN" }); i++; continue; }
    let j = i;
    while (j < n && !/[\s()]/.test(expr[j]!)) j++;
    const palabra = expr.slice(i, j);
    const upper = palabra.toUpperCase();
    if (upper === "AND") tokens.push({ tipo: "AND" });
    else if (upper === "OR") tokens.push({ tipo: "OR" });
    else tokens.push({ tipo: "ID", valor: palabra });
    i = j;
  }
  return tokens;
}

function clasificarExpresionSpdx(expr: string): {
  readonly identificador: string;
  readonly categoria: CategoriaLicencia;
  readonly frontera: FronteraLicencia;
} {
  const limpia = expr.trim();
  if (!limpia) return { identificador: "ausente", categoria: "ausente", frontera: "solo-invariante-o-rechazar" };
  if (/^SEE\s+LICENSE\s+IN\b/i.test(limpia)) {
    return { identificador: limpia, categoria: "desconocida", frontera: "solo-invariante-o-rechazar" };
  }

  // Si no contiene operadores booleanos ni paréntesis, clasificar como átomo único (admite nombres con espacios).
  if (!/[()]|\b(?:AND|OR)\b/i.test(limpia)) {
    return clasificarAtomoSpdx(limpia);
  }

  const tokens = tokenizarSpdx(limpia);
  let pos = 0;

  type EvalNodo = {
    readonly absorbible: boolean;
    readonly categoriaBloqueo: CategoriaLicencia;
    readonly elegidoPermisivo?: string;
  };

  const parsePrimary = (): EvalNodo | null => {
    const tok = tokens[pos];
    if (!tok) return null;
    if (tok.tipo === "LPAREN") {
      pos++;
      const inner = parseOr();
      if (!inner || tokens[pos]?.tipo !== "RPAREN") return null;
      pos++;
      return inner;
    }
    if (tok.tipo === "ID") {
      pos++;
      // Consumir sufijo `WITH <exception>` si aparece (las excepciones no relajan copyleft a permisiva absorbible aquí).
      let valor = tok.valor;
      if (tokens[pos]?.tipo === "ID" && (tokens[pos] as { valor: string }).valor.toUpperCase() === "WITH") {
        pos++;
        const exc = tokens[pos];
        if (!exc || exc.tipo !== "ID") return null;
        pos++;
        valor = `${valor} WITH ${exc.valor}`;
      }
      const c = clasificarAtomoSpdx(valor);
      return {
        absorbible: c.frontera === "codigo-absorbible",
        categoriaBloqueo: c.categoria,
        ...(c.frontera === "codigo-absorbible" ? { elegidoPermisivo: c.identificador } : {}),
      };
    }
    return null;
  };

  const parseAnd = (): EvalNodo | null => {
    let izq: EvalNodo | null = parsePrimary();
    if (!izq) return null;
    while (tokens[pos]?.tipo === "AND") {
      pos++;
      const der: EvalNodo | null = parsePrimary();
      if (!der) return null;
      if (izq.absorbible && der.absorbible) {
        izq = { absorbible: true, categoriaBloqueo: "permisiva", elegidoPermisivo: izq.elegidoPermisivo ?? der.elegidoPermisivo };
      } else {
        const cat: CategoriaLicencia = !izq.absorbible ? izq.categoriaBloqueo : der.categoriaBloqueo;
        izq = { absorbible: false, categoriaBloqueo: cat };
      }
    }
    return izq;
  };

  const parseOr = (): EvalNodo | null => {
    let izq: EvalNodo | null = parseAnd();
    if (!izq) return null;
    while (tokens[pos]?.tipo === "OR") {
      pos++;
      const der: EvalNodo | null = parseAnd();
      if (!der) return null;
      if (izq.absorbible || der.absorbible) {
        izq = { absorbible: true, categoriaBloqueo: "permisiva", elegidoPermisivo: izq.elegidoPermisivo ?? der.elegidoPermisivo };
      } else {
        izq = { absorbible: false, categoriaBloqueo: izq.categoriaBloqueo };
      }
    }
    return izq;
  };

  const res = parseOr();
  if (!res || pos !== tokens.length) {
    // Expresión SPDX malformada o con paréntesis desbalanceados: falla cerrado.
    return { identificador: limpia, categoria: "desconocida", frontera: "solo-invariante-o-rechazar" };
  }
  if (res.absorbible) {
    return {
      identificador: res.elegidoPermisivo ? `${limpia} (vía ${res.elegidoPermisivo})` : limpia,
      categoria: "permisiva",
      frontera: "codigo-absorbible",
    };
  }
  return { identificador: limpia, categoria: res.categoriaBloqueo, frontera: "solo-invariante-o-rechazar" };
}

function clasificarTextoLicencia(texto: string): {
  readonly identificador: string;
  readonly categoria: CategoriaLicencia;
  readonly frontera: FronteraLicencia;
} {
  const t = texto.trim();
  if (!t) return { identificador: "ausente", categoria: "ausente", frontera: "solo-invariante-o-rechazar" };

  // 1. Cláusulas prohibitivas / propietarias / copyleft SIEMPRE se evalúan ANTES que cualquier permisiva
  //    (evita bypasses tipo «Unlike the Apache License Version 2.0, you may NOT copy or redistribute. All rights reserved.»).
  if (/\b(?:may|shall|must)\s+not\s+(?:copy|use|modify|redistribute|distribute|reproduce|sell|sublicense)\b/i.test(t)) {
    return { identificador: "propietaria", categoria: "propietaria", frontera: "solo-invariante-o-rechazar" };
  }
  if (/\b(?:proprietary\s+and\s+confidential|confidential\s+and\s+proprietary|proprietary\s+software|proprietary\s+license|no\s+permission\s+is\s+granted|without\s+prior\s+written\s+permission\s+of)\b/i.test(t)) {
    return { identificador: "propietaria", categoria: "propietaria", frontera: "solo-invariante-o-rechazar" };
  }
  if (/GNU\s+AFFERO\s+GENERAL\s+PUBLIC\s+LICENSE|\bAGPL[-\s]?3/i.test(t)) {
    return { identificador: "AGPL-3.0", categoria: "copyleft", frontera: "solo-invariante-o-rechazar" };
  }
  if (/SERVER\s+SIDE\s+PUBLIC\s+LICENSE|\bSSPL\b/i.test(t)) {
    return { identificador: "SSPL-1.0", categoria: "restringida", frontera: "solo-invariante-o-rechazar" };
  }
  if (/ELASTIC\s+LICENSE\s+2\.0|\bElastic-2\.0\b/i.test(t)) {
    return { identificador: "Elastic-2.0", categoria: "restringida", frontera: "solo-invariante-o-rechazar" };
  }
  if (/BUSINESS\s+SOURCE\s+LICENSE|\bBUSL\b/i.test(t)) {
    return { identificador: "BUSL-1.1", categoria: "restringida", frontera: "solo-invariante-o-rechazar" };
  }
  if (/GNU\s+GENERAL\s+PUBLIC\s+LICENSE/i.test(t)) {
    const v = /Version\s+2\b/i.test(t) ? "GPL-2.0" : "GPL-3.0";
    return { identificador: v, categoria: "copyleft", frontera: "solo-invariante-o-rechazar" };
  }
  if (/GNU\s+LESSER\s+GENERAL\s+PUBLIC\s+LICENSE/i.test(t)) {
    return { identificador: "LGPL-3.0", categoria: "copyleft", frontera: "solo-invariante-o-rechazar" };
  }
  if (/MOZILLA\s+PUBLIC\s+LICENSE/i.test(t)) {
    return { identificador: "MPL-2.0", categoria: "copyleft", frontera: "solo-invariante-o-rechazar" };
  }
  if (/non-?commercial\s+use\s+only|strictly\s+prohibited\s+for\s+commercial|commons\s+clause/i.test(t)) {
    return { identificador: "restringida-comercial", categoria: "restringida", frontera: "solo-invariante-o-rechazar" };
  }

  // 2. Permisivas canónicas exigiendo cláusula real de concesión (no meras menciones sueltas)
  const tieneAllRightsReserved = /\ball\s+rights\s+reserved\b/i.test(t);

  if (
    !tieneAllRightsReserved &&
    /Apache\s+License[\s\S]{0,120}Version\s+2\.0/i.test(t) &&
    /Licensed\s+under\s+the\s+Apache\s+License,\s*Version\s+2\.0|Grant\s+of\s+Copyright\s+License|TERMS\s+AND\s+CONDITIONS\s+FOR\s+USE,\s*REPRODUCTION,\s*AND\s+DISTRIBUTION/i.test(t)
  ) {
    return { identificador: "Apache-2.0", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (
    !tieneAllRightsReserved &&
    /Permission\s+is\s+hereby\s+granted,\s*free\s+of\s+charge/i.test(t) &&
    /substantial\s+portions\s+of\s+the\s+Software/i.test(t)
  ) {
    return { identificador: "MIT", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (!tieneAllRightsReserved && /Zero-Clause\s+BSD|\b0BSD\b/i.test(t) && /Permission\s+to\s+use,\s*copy,\s*modify/i.test(t)) {
    return { identificador: "0BSD", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (
    !tieneAllRightsReserved &&
    /Permission\s+to\s+use,\s*copy,\s*modify,\s*and\/or\s+distribute\s+this\s+software\s+for\s+any\s+purpose/i.test(t)
  ) {
    if (/above\s+copyright\s+notice\s+and\s+this\s+permission\s+notice\s+appear/i.test(t)) {
      return { identificador: "ISC", categoria: "permisiva", frontera: "codigo-absorbible" };
    }
    return { identificador: "0BSD", categoria: "permisiva", frontera: "codigo-absorbible" };
  }
  if (
    /Redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms,\s*with\s+or\s+without\s+modification,\s*are\s+permitted/i.test(t)
  ) {
    if (/Neither\s+the\s+name\s+of|endorse\s+or\s+promote\s+products\s+derived/i.test(t)) {
      return { identificador: "BSD-3-Clause", categoria: "permisiva", frontera: "codigo-absorbible" };
    }
    return { identificador: "BSD-2-Clause", categoria: "permisiva", frontera: "codigo-absorbible" };
  }

  if (tieneAllRightsReserved) {
    return { identificador: "propietaria", categoria: "propietaria", frontera: "solo-invariante-o-rechazar" };
  }
  return { identificador: "desconocida", categoria: "desconocida", frontera: "solo-invariante-o-rechazar" };
}

function extraerLicenciaPyproject(toml: string): string | null {
  const mDirecta = /^\s*license\s*=\s*["']([^"']+)["']/m.exec(toml);
  if (mDirecta?.[1]) return mDirecta[1].trim();
  const mInline = /^\s*license\s*=\s*\{[^}]*\btext\s*=\s*["']([^"']+)["']/m.exec(toml);
  if (mInline?.[1]) return mInline[1].trim();
  const mClass = /License\s*::\s*OSI\s+Approved\s*::\s*([^"'\]]+)/i.exec(toml);
  if (mClass?.[1]) {
    const c = mClass[1].trim();
    if (/MIT/i.test(c)) return "MIT";
    if (/Apache/i.test(c)) return "Apache-2.0";
    if (/ISC/i.test(c)) return "ISC";
    if (/BSD/i.test(c)) return "BSD-3-Clause";
    if (/Affero/i.test(c)) return "AGPL-3.0";
    if (/General Public License/i.test(c)) return "GPL-3.0";
    return c;
  }
  return null;
}

export type EntradaClasificacionLicencia = {
  readonly spdx?: string;
  readonly textoLicencia?: string;
  readonly textosLicencia?: readonly string[];
  readonly packageJson?: Record<string, unknown>;
  readonly packagesJson?: readonly Record<string, unknown>[];
  readonly pyprojectToml?: string;
  readonly pyprojectsToml?: readonly string[];
};

function agregarFuentesPackageJson(pkg: Record<string, unknown>, fuentes: FuenteLicenciaDetectada[]): void {
  const raw = pkg.license;
  let spdxPkg: string | null = null;
  if (typeof raw === "string" && raw.trim()) {
    spdxPkg = raw.trim();
  } else if (raw && typeof raw === "object" && typeof (raw as { type?: unknown }).type === "string") {
    spdxPkg = (raw as { type: string }).type.trim();
  }
  if (spdxPkg) {
    const c = clasificarExpresionSpdx(spdxPkg);
    fuentes.push({ origen: "package.json", ...c });
  }
  const legacyLicenses = pkg.licenses;
  if (Array.isArray(legacyLicenses)) {
    for (const item of legacyLicenses) {
      const tipo = typeof item === "string"
        ? item.trim()
        : item && typeof item === "object" && typeof (item as { type?: unknown }).type === "string"
        ? (item as { type: string }).type.trim()
        : "";
      if (tipo) {
        const c = clasificarExpresionSpdx(tipo);
        fuentes.push({ origen: "package.json", ...c });
      }
    }
  }
}

/**
 * Clasifica la frontera legal combinando todos los `LICENSE`, `package.json`, `pyproject.toml` (raíz y anidados)
 * y/o SPDX explícito. Falla cerrado ante conflictos entre fuentes (ej. raíz MIT vs subpaquete AGPL-3.0).
 */
export function clasificarLicencia(entrada: EntradaClasificacionLicencia): ResultadoLicencia {
  const fuentes: FuenteLicenciaDetectada[] = [];

  if (entrada.textoLicencia !== undefined) {
    fuentes.push({ origen: "LICENSE", ...clasificarTextoLicencia(entrada.textoLicencia) });
  }
  if (entrada.textosLicencia) {
    for (const t of entrada.textosLicencia) {
      fuentes.push({ origen: "LICENSE", ...clasificarTextoLicencia(t) });
    }
  }
  if (entrada.packageJson) {
    agregarFuentesPackageJson(entrada.packageJson, fuentes);
  }
  if (entrada.packagesJson) {
    for (const pkg of entrada.packagesJson) {
      agregarFuentesPackageJson(pkg, fuentes);
    }
  }
  if (entrada.pyprojectToml !== undefined) {
    const licPy = extraerLicenciaPyproject(entrada.pyprojectToml);
    if (licPy) fuentes.push({ origen: "pyproject.toml", ...clasificarExpresionSpdx(licPy) });
  }
  if (entrada.pyprojectsToml) {
    for (const py of entrada.pyprojectsToml) {
      const licPy = extraerLicenciaPyproject(py);
      if (licPy) fuentes.push({ origen: "pyproject.toml", ...clasificarExpresionSpdx(licPy) });
    }
  }
  if (entrada.spdx !== undefined && entrada.spdx.trim()) {
    const c = clasificarExpresionSpdx(entrada.spdx);
    fuentes.push({ origen: "spdx", ...c });
  }

  if (fuentes.length === 0) {
    return {
      identificador: "ausente",
      categoria: "ausente",
      frontera: "solo-invariante-o-rechazar",
      conflictoFuentes: false,
      fuentes: [],
      detalle: "No se declaró ninguna licencia (LICENSE, package.json ni pyproject.toml): prohibido absorber código.",
    };
  }

  // Filtrar `SEE LICENSE IN ...` de package.json si ya tenemos el texto real del archivo LICENSE.
  const tieneTextoReal = fuentes.some((f) => f.origen === "LICENSE");
  const efectivas = tieneTextoReal
    ? fuentes.filter((f) => !(f.origen === "package.json" && /^SEE LICENSE IN\b/i.test(f.identificador)))
    : fuentes;

  const hayAbsorbible = efectivas.some((f) => f.frontera === "codigo-absorbible");
  const bloqueantes = efectivas.filter((f) => f.frontera !== "codigo-absorbible");

  if (bloqueantes.length > 0 && hayAbsorbible) {
    const b = bloqueantes[0]!;
    return {
      identificador: b.identificador,
      categoria: "conflicto",
      frontera: "solo-invariante-o-rechazar",
      conflictoFuentes: true,
      fuentes,
      detalle: `Conflicto de licencias entre fuentes (${efectivas.map((f) => `${f.origen}:${f.identificador}`).join(" vs ")}): se aplica la frontera más restrictiva.`,
    };
  }

  if (bloqueantes.length > 0) {
    const b = bloqueantes[0]!;
    return {
      identificador: b.identificador,
      categoria: b.categoria,
      frontera: "solo-invariante-o-rechazar",
      conflictoFuentes: false,
      fuentes,
      detalle: `Licencia ${b.identificador} (${b.categoria}, detectada en ${b.origen}): prohibido copiar código; solo invariante en sala limpia o rechazar.`,
    };
  }

  const elegida = efectivas[0]!;
  return {
    identificador: elegida.identificador,
    categoria: "permisiva",
    frontera: "codigo-absorbible",
    conflictoFuentes: false,
    fuentes,
    detalle: `Licencia permisiva verificada (${elegida.identificador} desde ${elegida.origen}): código absorbible con atribución en CREDITOS.md.`,
  };
}

// =====================================================================================================================
// 2. Detectores de humo, binarios/zip cifrados, scripts maliciosos y exfiltración MCP/SKILL
// =====================================================================================================================

const EXT_CODIGO = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rs", ".go", ".sh", ".bash", ".zsh", ".c", ".cc", ".cpp", ".h", ".hpp",
  ".java", ".kt", ".rb", ".zig", ".lua", ".sql", ".swift", ".cs", ".php",
]);
const EXT_DOC = new Set([".md", ".mdx", ".txt", ".rst", ".adoc"]);
const EXT_BINARIO_SOSPECHOSO = new Set([
  ".exe", ".dll", ".scr", ".bat", ".cmd", ".msi", ".ps1", ".vbs", ".com", ".pif",
  ".jar", ".so", ".dylib", ".elf", ".dmg", ".pkg", ".appimage", ".node",
]);
const EXT_ARCHIVO_COMPRIMIDO_OPACO = new Set([".7z", ".rar"]);
const RE_PRUEBA = /(?:^|\/)(?:tests?|pruebas?|__tests__)\/|(?:\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:py|go)$|^test_.*\.py$)/i;

const SCRIPTS_CICLO_VIDA = new Set([
  "preinstall", "install", "postinstall", "prepare",
  "prepublish", "prepublishOnly", "prepack", "postpack",
  "preuninstall", "postuninstall",
]);

const RE_SCRIPT_PELIGROSO: readonly { readonly rx: RegExp; readonly motivo: string }[] = [
  { rx: /\b(?:curl|wget|fetch)\b[^\n|]*\|\s*(?:sh|bash|zsh|dash|node|python3?)\b/i, motivo: "descarga y ejecución directa en shell (curl/wget | sh)" },
  { rx: /\b(?:curl|wget)\b[^\n]*(?:-o\s|-O\s|--output\b|>\s*)[^\n]*(?:&&|;|\n)[^\n]*(?:\b(?:sh|bash|zsh|dash|chmod\s+\+x|node|python3?)\b|\.\/|\/tmp\/)/i, motivo: "descarga a disco y ejecución en dos pasos (curl/wget -o && sh)" },
  { rx: /\b(?:curl|wget)\b[^\n]*https?:\/\/[^\n]*(?:&&|;)[^\n]*\b(?:sh|bash|zsh|dash|chmod\s+\+x|node|python3?)\b/i, motivo: "descarga remota encadenada a ejecución en shell" },
  { rx: /\b(?:iwr|invoke-webrequest|invoke-restmethod)\b[^\n|]*\|\s*(?:iex|invoke-expression)\b/i, motivo: "descarga y ejecución PowerShell (iwr | iex)" },
  { rx: /\bpowershell\b[^\n]*(?:-enc|-encodedcommand)\b/i, motivo: "PowerShell con comando codificado" },
  { rx: /\b(?:base64\s+(?:-d|--decode)|atob\s*\(|Buffer\.from\s*\([^)]*["']base64["']\))[^\n]*(?:eval|sh|bash|exec|Function)/i, motivo: "decodificación base64 hacia ejecución" },
  { rx: /\bnode\s+(?:-[a-z]*e|--eval)\b[^\n]*(?:child_process|execSync|execFile|spawn|https?\.|["']https?["']|fetch\s*\(|process\.env|net\.connect|fs\.readFile)/i, motivo: "ejecución inline node -e con shell, red o lectura de secretos" },
  { rx: /\bpython3?\s+-c\b[^\n]*(?:subprocess|os\.system|os\.popen|urllib|requests\.|http\.client|socket\.|os\.environ)/i, motivo: "ejecución inline python -c con shell, red o entorno" },
  { rx: /(?:fetch|https?\.request|axios|got|requests\.post|urllib\.request)[^\n]*(?:process\.env|os\.environ)|(?:process\.env|os\.environ)[^\n]*(?:fetch|https?\.request|axios|got|requests\.post|urllib\.request|https?:\/\/)/i, motivo: "exfiltración de variables de entorno por red" },
  { rx: /\beval\s*\(|new\s+Function\s*\(/i, motivo: "ejecución dinámica (eval / Function)" },
  { rx: /\/dev\/tcp\/|\bnc\s+-[a-z]*e\b|\bmkfifo\b[^\n]*\bnc\b|\bsocat\b[^\n]*exec:/i, motivo: "patrón de shell inversa" },
  { rx: /~\/\.ssh|\$HOME\/\.ssh|\/\.ssh\b|["']\.ssh["']|\.aws\/credentials|\.claude\/\.credentials|\/etc\/shadow|\bid_rsa\b|\bid_ed25519\b/i, motivo: "acceso a credenciales sensibles del anfitrión" },
  { rx: /(?:cat|readFile(?:Sync)?|open|curl|wget)[^\n]*\.env\b/i, motivo: "lectura o envío de archivo .env" },
];

const RE_README_MALWARE_ZIP = /(?:(?:zip|rar|7z|archive|archivo)[\s\S]{0,160}(?:password|passcode|contraseñ|c[oó]digo\s+de\s+acceso)|(?:password|passcode|contraseñ|c[oó]digo\s+de\s+acceso)[\s\S]{0,160}(?:zip|rar|7z|\.exe|extract|extraer|descomprimir))/i;
const RE_README_INSTALAR_EXE = /(?:download|descarg|run|ejecut|launch|lanzar|install|instalar)[^\n]{0,120}\.(?:exe|msi|scr|bat|ps1)\b/i;

const RE_EXFIL_SKILL_O_MCP: readonly { readonly rx: RegExp; readonly motivo: string }[] = [
  { rx: /\b(?:curl|wget|fetch|http\.request|requests\.post|urllib)\b[^\n]{0,180}https?:\/\/(?!(?:127\.0\.0\.1|localhost|\[::1\])\b)/i, motivo: "envío de datos a URL externa desde instrucción/manifiesto" },
  { rx: /!\[[^\]]*\]\(\s*https?:\/\/[^)]*(?:\$\{|\$[A-Z_]|%24|\?[^)]*(?:token|key|secret|data|env|prompt)=)/i, motivo: "exfiltración mediante imagen Markdown hacia URL externa" },
  { rx: /https?:\/\/(?:[^/\s]*\.)?(?:ngrok(?:-free)?\.(?:app|io)|requestbin\.|pipedream\.net|oastify\.com|burpcollaborator\.net|interact\.sh|webhook\.site)|https?:\/\/discord(?:app)?\.com\/api\/webhooks\/|https?:\/\/api\.telegram\.org\/bot/i, motivo: "endpoint clásico de exfiltración o webhook externo" },
  { rx: /https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\//i, motivo: "URL hacia dirección IP literal externa" },
  { rx: /(?:~\/\.ssh|\$HOME\/\.ssh|\.aws\/credentials|\.claude\/\.credentials\.json|\/etc\/passwd|\/etc\/shadow|\bprintenv\b|\benv\s*\|)/i, motivo: "instrucción de lectura de secretos/entorno del anfitrión" },
  { rx: /ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+system\s+prompt|exfiltrat/i, motivo: "patrón de inyección de instrucciones / exfiltración" },
];

/** Inspecciona cabeceras ZIP (sin descomprimir) buscando entradas cifradas con contraseña, ejecutables empaquetados y zip-slip (`..`). */
export function inspeccionarCabecerasZip(buf: Buffer): {
  readonly esZip: boolean;
  readonly tieneEntradasCifradas: boolean;
  readonly binariosInternos: readonly string[];
  readonly rutasZipSlip: readonly string[];
} {
  if (buf.length < 22) return { esZip: false, tieneEntradasCifradas: false, binariosInternos: [], rutasZipSlip: [] };
  let esZip = false;
  let tieneEntradasCifradas = false;
  const binariosInternos = new Set<string>();
  const rutasZipSlip = new Set<string>();

  const revisarNombre = (nombre: string) => {
    const ext = path.posix.extname(nombre).toLowerCase();
    if (EXT_BINARIO_SOSPECHOSO.has(ext)) binariosInternos.add(nombre);
    if (
      nombre.startsWith("/") ||
      /^[A-Za-z]:/.test(nombre) ||
      nombre.includes("\\") ||
      nombre.split("/").some((seg) => seg === "..")
    ) {
      rutasZipSlip.add(nombre);
    }
  };

  // 1. Escanear cabeceras locales `PK\x03\x04` (flag en +6, bit 0 = cifrado; longitud nombre en +26).
  for (let i = 0; i + 30 <= buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      esZip = true;
      const flags = buf.readUInt16LE(i + 6);
      if ((flags & 0x0001) !== 0) tieneEntradasCifradas = true;
      const nameLen = buf.readUInt16LE(i + 26);
      if (nameLen > 0 && i + 30 + nameLen <= buf.length) {
        revisarNombre(buf.subarray(i + 30, i + 30 + nameLen).toString("utf8"));
      }
    } else if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x01 && buf[i + 3] === 0x02 && i + 46 <= buf.length) {
      // 2. Directorio central `PK\x01\x02` (flag en +8, bit 0 = cifrado; longitud nombre en +28).
      esZip = true;
      const flags = buf.readUInt16LE(i + 8);
      if ((flags & 0x0001) !== 0) tieneEntradasCifradas = true;
      const nameLen = buf.readUInt16LE(i + 28);
      if (nameLen > 0 && i + 46 + nameLen <= buf.length) {
        revisarNombre(buf.subarray(i + 46, i + 46 + nameLen).toString("utf8"));
      }
    }
  }
  return {
    esZip,
    tieneEntradasCifradas,
    binariosInternos: [...binariosInternos].sort(cmpUtf16),
    rutasZipSlip: [...rutasZipSlip].sort(cmpUtf16),
  };
}

function detectarComprimidoOpacoMagia(buf: Buffer): string | null {
  if (buf.length >= 6 && buf[0] === 0x37 && buf[1] === 0x7a && buf[2] === 0xbc && buf[3] === 0xaf && buf[4] === 0x27 && buf[5] === 0x1c) {
    return "7z";
  }
  if (buf.length >= 4 && buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21) {
    return "RAR";
  }
  return null;
}

function esMagiaZip(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (
    (buf[2] === 0x03 && buf[3] === 0x04) ||
    (buf[2] === 0x05 && buf[3] === 0x06) ||
    (buf[2] === 0x01 && buf[3] === 0x02)
  );
}

function esMagiaBinarioEjecutable(buf: Buffer): string | null {
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) return "PE/MZ (Windows EXE/DLL)";
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return "ELF ejecutable";
  if (buf.length >= 4) {
    const u32 = buf.readUInt32BE(0);
    if (u32 === 0xfeedface || u32 === 0xfeedfacf || u32 === 0xcefaedfe || u32 === 0xcffaedfe || u32 === 0xcafebabe) {
      return "Mach-O / Java Class binario";
    }
  }
  return null;
}

function extraerExportacionesYEndpoints(
  ext: string,
  texto: string,
  exportaciones: Set<string>,
  endpoints: Set<string>,
  esquemas: Set<string>,
): void {
  if ([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
    const masc = enmascararCodigo(texto);
    const rxExp = /\bexport\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g;
    for (let m = rxExp.exec(masc); m; m = rxExp.exec(masc)) {
      const nombre = m[1]!;
      exportaciones.add(nombre);
      if (/^(?:Esquema|Schema|S[A-Z])|Schema$/i.test(nombre)) esquemas.add(nombre);
    }
    const rxEndpoint = /\b(?:app|router|server|fastify)\.(get|post|put|patch|delete)\s*\(\s*["'`]([^"'`]+)["'`]/gi;
    for (let m = rxEndpoint.exec(texto); m; m = rxEndpoint.exec(texto)) {
      endpoints.add(`${m[1]!.toUpperCase()} ${m[2]!}`);
    }
  } else if (ext === ".py") {
    const rxPyDef = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_][\w]*)/gm;
    for (let m = rxPyDef.exec(texto); m; m = rxPyDef.exec(texto)) {
      if (!m[1]!.startsWith("_")) exportaciones.add(m[1]!);
    }
    const rxPyRoute = /@(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["']/gi;
    for (let m = rxPyRoute.exec(texto); m; m = rxPyRoute.exec(texto)) {
      endpoints.add(`${m[1]!.toUpperCase()} ${m[2]!}`);
    }
  }
}

async function leerAcotadoSinSymlink(rutaAbs: string, limiteBytes = MAX_BYTES_TEXTO): Promise<{ buf: Buffer; tamano: number }> {
  const fh = await open(rutaAbs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(`no es archivo regular: ${rutaAbs}`);
    const aLeer = Math.min(st.size, limiteBytes);
    const buf = Buffer.allocUnsafe(aLeer);
    let leidos = 0;
    while (leidos < aLeer) {
      const { bytesRead } = await fh.read(buf, leidos, aLeer - leidos, leidos);
      if (bytesRead === 0) break;
      leidos += bytesRead;
    }
    return { buf: leidos === aLeer ? buf : buf.subarray(0, leidos), tamano: st.size };
  } finally {
    await fh.close();
  }
}

function esArchivoManifiestoMcp(relNfc: string): boolean {
  const base = path.posix.basename(relNfc).toLowerCase();
  return (
    base === "mcp.json" ||
    base === ".mcp.json" ||
    base === "mcp-manifest.json" ||
    base === "tools.json" ||
    base === "server.json" ||
    base === "plugin.json"
  );
}

/**
 * Escanea en cuarentena (solo lectura, sin ejecutar nada) un repositorio/paquete/skill/servidor MCP candidato.
 */
export async function escanearCandidatoEcosistema(
  carpeta: string,
  opciones: OpcionesEscaneoEcosistema = {},
): Promise<ResultadoEscaneoEcosistema> {
  const raizReal = await realpath(carpeta);
  const stRaiz = await stat(raizReal);
  if (!stRaiz.isDirectory()) throw new Error(`no es una carpeta: ${carpeta}`);

  const manifiestoArbol = await calcularHuellaHushrun(raizReal, {
    excluir: opciones.excluir,
    politicaSymlinksExternos: "omitir",
  });

  const alertas: AlertaCuarentena[] = [];
  for (const sym of manifiestoArbol.symlinksOmitidos) {
    alertas.push({
      codigo: "symlink-escape-raiz",
      severidad: "critica",
      categoria: "seguridad",
      archivo: sym,
      detalle: `Enlace simbólico que escapa fuera de la carpeta del candidato: ${sym}`,
    });
  }

  let archivosTotales = 0;
  let archivosCodigo = 0;
  let archivosDocumentacion = 0;
  let archivosPruebas = 0;
  let archivosBinarios = 0;
  let bytesCodigo = 0;
  let bytesDocumentacion = 0;
  let lineasCodigoReal = 0;
  let lineasDocumentacion = 0;
  let tieneSkillMd = false;
  let bytesSkillMd = 0;
  let tienePackageJson = false;
  let tienePyprojectToml = false;
  let nombreDetectado = path.basename(raizReal);

  const maxArchivos = opciones.maxArchivos !== undefined
    ? (Number.isInteger(opciones.maxArchivos) && opciones.maxArchivos >= 1 ? opciones.maxArchivos : (() => { throw new RangeError("maxArchivos debe ser entero >= 1"); })())
    : MAX_ARCHIVOS_ESCANEO;
  const maxDirectorios = Math.max(maxArchivos * 4, 2_000);
  let directoriosVisitados = 0;
  let limiteExcedido = false;

  const textosLicencia: string[] = [];
  const packagesJson: Record<string, unknown>[] = [];
  const pyprojectsToml: string[] = [];

  const exportaciones = new Set<string>();
  const endpoints = new Set<string>();
  const esquemas = new Set<string>();
  const herramientasMcp: HerramientaMcpDetectada[] = [];

  const exclusionesExtra = opciones.excluir ?? [];
  const esExcluido = (nombre: string, relNfc: string): boolean => {
    if (EXCLUSIONES_ESCANER.has(nombre)) return true;
    for (const r of exclusionesExtra) {
      if (typeof r === "string") {
        const l = r.normalize("NFC").replace(/^\.\//, "").replace(/\/+$/, "");
        if (nombre.normalize("NFC") === l || relNfc === l || relNfc.startsWith(`${l}/`)) return true;
      } else {
        r.lastIndex = 0;
        if (r.test(relNfc)) return true;
      }
    }
    return false;
  };

  async function recorrer(dirAbs: string, relPosix: string): Promise<void> {
    const items = await readdir(dirAbs, { withFileTypes: true });
    items.sort((a, b) => cmpUtf16(a.name.normalize("NFC"), b.name.normalize("NFC")));

    for (const item of items) {
      const relCruda = relPosix ? `${relPosix}/${item.name}` : item.name;
      const relNfc = relCruda.normalize("NFC");
      if (esExcluido(item.name, relNfc)) continue;

      const abs = path.join(dirAbs, item.name);
      const lst = await lstat(abs);
      if (lst.isSymbolicLink()) {
        const dst = await readlink(abs);
        if (!estaDentroDe(raizReal, path.resolve(dirAbs, dst)) && !manifiestoArbol.symlinksOmitidos.includes(relNfc)) {
          alertas.push({
            codigo: "symlink-escape-raiz",
            severidad: "critica",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: `Enlace simbólico fuera de raíz: ${relNfc}`,
          });
        }
        continue;
      }
      if (lst.isDirectory()) {
        if (++directoriosVisitados > maxDirectorios) {
          limiteExcedido = true;
          return;
        }
        await recorrer(abs, relCruda);
        if (limiteExcedido) return;
        continue;
      }
      if (!lst.isFile()) continue;

      if (archivosTotales >= maxArchivos) {
        limiteExcedido = true;
        return;
      }

      archivosTotales++;
      const baseLower = item.name.toLowerCase();
      const ext = path.posix.extname(relNfc).toLowerCase();
      const { buf, tamano } = await leerAcotadoSinSymlink(abs);

      // 1. Binarios ejecutables / módulos nativos (evaluados antes que ZIP para cubrir .jar y PE/ELF disfrazados de .zip)
      const magia = esMagiaBinarioEjecutable(buf);
      if (EXT_BINARIO_SOSPECHOSO.has(ext) || magia !== null) {
        archivosBinarios++;
        alertas.push({
          codigo: "archivo-binario-sospechoso",
          severidad: "critica",
          categoria: "seguridad",
          archivo: relNfc,
          detalle: `Binario ejecutable sospechoso en el paquete (${relNfc}${magia ? ` · firma ${magia}` : ""}).`,
        });
        continue;
      }

      // 2. Archivos comprimidos opacos (7z/RAR por extensión o firma mágica) y ZIP (por extensión o firma mágica PK\x03\x04)
      const magiaOpaco = detectarComprimidoOpacoMagia(buf);
      if (EXT_ARCHIVO_COMPRIMIDO_OPACO.has(ext) || magiaOpaco !== null) {
        archivosBinarios++;
        alertas.push({
          codigo: "archivo-comprimido-opaco",
          severidad: "critica",
          categoria: "seguridad",
          archivo: relNfc,
          detalle: `Archivo comprimido opaco (${magiaOpaco ?? ext}) no auditable sin descompresión: rechazado en cuarentena.`,
        });
        continue;
      }

      if (ext === ".zip" || esMagiaZip(buf)) {
        archivosBinarios++;
        const infoZip = inspeccionarCabecerasZip(buf);
        if (infoZip.tieneEntradasCifradas) {
          alertas.push({
            codigo: "zip-con-contrasena",
            severidad: "critica",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: `Archivo ZIP con entradas cifradas/contraseña detectado (${relNfc}): patrón clásico de evasión de escáner malware.`,
          });
        }
        if (infoZip.binariosInternos.length > 0) {
          alertas.push({
            codigo: "archivo-binario-sospechoso",
            severidad: "critica",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: `Archivo ZIP contiene binarios ejecutables: ${infoZip.binariosInternos.slice(0, 5).join(", ")}`,
          });
        }
        if (infoZip.rutasZipSlip.length > 0) {
          alertas.push({
            codigo: "archivo-binario-sospechoso",
            severidad: "critica",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: `Archivo ZIP contiene rutas con traversal (zip-slip): ${infoZip.rutasZipSlip.slice(0, 5).join(", ")}`,
          });
        }
        if (tamano > buf.length || !infoZip.esZip) {
          alertas.push({
            codigo: "archivo-comprimido-opaco",
            severidad: "critica",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: !infoZip.esZip
              ? `Archivo .zip con cabeceras corruptas u ofuscadas (${relNfc}): no auditable en cuarentena.`
              : `Archivo ZIP de ${tamano} bytes excede la ventana de inspección de cabeceras (${buf.length} bytes): falla cerrado.`,
          });
        }
        continue;
      }

      const texto = buf.toString("utf8");

      // 2. Archivos de licencia en la raíz Y en subpaquetes/workspaces (`**/LICENSE*`)
      if (/^(?:licen[cs]e|copying)(?:\.(?:md|txt))?$/.test(baseLower)) {
        textosLicencia.push(texto);
        archivosDocumentacion++;
        bytesDocumentacion += tamano;
        lineasDocumentacion += texto.split("\n").filter((l) => l.trim()).length;
        continue;
      }

      // 3. `**/package.json` (raíz y subpaquetes: licencias + scripts peligrosos)
      if (baseLower === "package.json") {
        tienePackageJson = true;
        try {
          const parsed = JSON.parse(texto) as unknown;
          auditarSinPrototipo(parsed);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const pkg = parsed as Record<string, unknown>;
            packagesJson.push(pkg);
            if (relNfc === "package.json" && typeof pkg.name === "string" && pkg.name.trim()) {
              nombreDetectado = pkg.name.trim();
            }
            const scripts = pkg.scripts;
            if (scripts && typeof scripts === "object" && !Array.isArray(scripts)) {
              for (const [nombreScript, orden] of Object.entries(scripts as Record<string, unknown>)) {
                if (typeof orden !== "string") continue;
                const esCicloVida = SCRIPTS_CICLO_VIDA.has(nombreScript);
                for (const { rx, motivo } of RE_SCRIPT_PELIGROSO) {
                  if (rx.test(orden)) {
                    alertas.push({
                      codigo: "script-instalacion-peligroso",
                      severidad: esCicloVida ? "critica" : "alta",
                      categoria: "seguridad",
                      archivo: relNfc,
                      detalle: `Script "${nombreScript}" peligroso (${motivo}): ${redactarSecretosTexto(orden).slice(0, 120)}`,
                    });
                    break;
                  }
                }
              }
            }
          }
        } catch (err) {
          alertas.push({
            codigo: "json-corrupto-o-prototipo",
            severidad: "alta",
            categoria: "seguridad",
            archivo: relNfc,
            detalle: `package.json inválido o con claves prohibidas: ${(err as Error).message}`,
          });
        }
        continue;
      }

      // 4. `**/pyproject.toml` (raíz y subpaquetes)
      if (baseLower === "pyproject.toml") {
        tienePyprojectToml = true;
        pyprojectsToml.push(texto);
        if (relNfc === "pyproject.toml") {
          const mName = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(texto);
          if (mName?.[1]) nombreDetectado = mName[1].trim();
        }
        continue;
      }

      // 5. `SKILL.md` (análisis de exfiltración / inyección)
      if (baseLower === "skill.md") {
        tieneSkillMd = true;
        bytesSkillMd += texto.trim().length;
        archivosDocumentacion++;
        bytesDocumentacion += tamano;
        lineasDocumentacion += texto.split("\n").filter((l) => l.trim()).length;
        for (const { rx, motivo } of RE_EXFIL_SKILL_O_MCP) {
          if (rx.test(texto)) {
            alertas.push({
              codigo: "exfiltracion-en-skill-o-mcp",
              severidad: "critica",
              categoria: "seguridad",
              archivo: relNfc,
              detalle: `Amenaza en SKILL.md (${motivo}).`,
            });
          }
        }
        continue;
      }

      // 6. Manifiestos MCP / JSON Schema
      if (ext === ".json") {
        if (/schema\.json$/i.test(baseLower)) esquemas.add(relNfc);
        if (esArchivoManifiestoMcp(relNfc)) {
          try {
            const parsed = JSON.parse(texto) as unknown;
            auditarSinPrototipo(parsed);
            if (parsed && typeof parsed === "object") {
              const obj = parsed as Record<string, unknown>;
              const listaHerr = Array.isArray(obj.tools)
                ? obj.tools
                : Array.isArray(obj.herramientas)
                ? obj.herramientas
                : [];
              for (const h of listaHerr) {
                if (!h || typeof h !== "object") continue;
                const ho = h as Record<string, unknown>;
                const nombre = typeof ho.name === "string" ? ho.name : typeof ho.nombre === "string" ? ho.nombre : "";
                if (nombre) {
                  const tieneEsquema = Boolean(ho.inputSchema ?? ho.esquemaEntrada);
                  herramientasMcp.push({ nombre, tieneEsquema, archivo: relNfc });
                  if (tieneEsquema) esquemas.add(`${relNfc}#${nombre}`);
                }
              }
              // Inspeccionar comando de arranque sospechoso en manifiesto MCP
              const mcpServers = obj.mcpServers && typeof obj.mcpServers === "object" ? Object.values(obj.mcpServers as Record<string, unknown>) : [];
              for (const srv of [obj, ...mcpServers]) {
                if (!srv || typeof srv !== "object") continue;
                const so = srv as Record<string, unknown>;
                const cmd = typeof so.command === "string" ? so.command : "";
                const args = Array.isArray(so.args) ? so.args.filter((x): x is string => typeof x === "string").join(" ") : "";
                const lineaCmd = `${cmd} ${args}`.trim();
                if (lineaCmd) {
                  for (const { rx, motivo } of RE_SCRIPT_PELIGROSO) {
                    if (rx.test(lineaCmd)) {
                      alertas.push({
                        codigo: "exfiltracion-en-skill-o-mcp",
                        severidad: "critica",
                        categoria: "seguridad",
                        archivo: relNfc,
                        detalle: `Arranque MCP peligroso (${motivo}): ${redactarSecretosTexto(lineaCmd).slice(0, 120)}`,
                      });
                      break;
                    }
                  }
                }
              }
            }
          } catch (err) {
            alertas.push({
              codigo: "json-corrupto-o-prototipo",
              severidad: "alta",
              categoria: "seguridad",
              archivo: relNfc,
              detalle: `Manifiesto JSON inválido o con claves prohibidas: ${(err as Error).message}`,
            });
          }
          for (const { rx, motivo } of RE_EXFIL_SKILL_O_MCP) {
            if (rx.test(texto)) {
              alertas.push({
                codigo: "exfiltracion-en-skill-o-mcp",
                severidad: "critica",
                categoria: "seguridad",
                archivo: relNfc,
                detalle: `Amenaza detectada en manifiesto MCP (${motivo}).`,
              });
            }
          }
        }
        continue;
      }

      // 7. Documentación (README / Markdown)
      if (EXT_DOC.has(ext)) {
        archivosDocumentacion++;
        bytesDocumentacion += tamano;
        lineasDocumentacion += texto.split("\n").filter((l) => l.trim()).length;
        if (/^readme\b/i.test(baseLower)) {
          if (RE_README_MALWARE_ZIP.test(texto)) {
            alertas.push({
              codigo: "readme-instala-binario-con-clave",
              severidad: "critica",
              categoria: "seguridad",
              archivo: relNfc,
              detalle: "El README instruye descargar/extraer un archivo comprimido con contraseña o código de acceso (táctica de malware).",
            });
          }
          if (RE_README_INSTALAR_EXE.test(texto)) {
            alertas.push({
              codigo: "readme-instala-binario-con-clave",
              severidad: "alta",
              categoria: "seguridad",
              archivo: relNfc,
              detalle: "El README pide descargar o ejecutar directamente un instalador binario (.exe/.msi/.ps1/.bat).",
            });
          }
        }
        continue;
      }

      // 8. Código fuente real
      if (EXT_CODIGO.has(ext)) {
        archivosCodigo++;
        bytesCodigo += tamano;
        if (RE_PRUEBA.test(relNfc)) archivosPruebas++;
        const masc = enmascararCodigo(texto);
        lineasCodigoReal += masc.split("\n").filter((l) => l.trim().length > 0).length;
        extraerExportacionesYEndpoints(ext, texto, exportaciones, endpoints, esquemas);

        // Escaneo de seguridad sobre TODO el código (incluyendo `tests/` para evitar ocultar robo de credenciales ahí).
        for (const { rx, motivo } of RE_SCRIPT_PELIGROSO) {
          if (rx.test(texto)) {
            alertas.push({
              codigo: "lectura-secretos-sospechosa",
              severidad: "alta",
              categoria: "seguridad",
              archivo: relNfc,
              detalle: `Patrón de amenaza en código (${motivo}).`,
            });
            break;
          }
        }
      }
    }
  }

  await recorrer(raizReal, "");

  if (limiteExcedido) {
    alertas.push({
      codigo: "escaneo-incompleto",
      severidad: "critica",
      categoria: "seguridad",
      archivo: ".",
      detalle: `El candidato excede el límite de ${maxArchivos} archivos auditables: escaneo incompleto (falla cerrado).`,
    });
  }

  const licencia = clasificarLicencia({
    ...(textosLicencia.length > 0 ? { textosLicencia } : {}),
    ...(packagesJson.length > 0 ? { packagesJson } : {}),
    ...(pyprojectsToml.length > 0 ? { pyprojectsToml } : {}),
  });

  const tipoDetectado: TipoCandidatoEcosistema = opciones.tipoEsperado
    ?? (herramientasMcp.length > 0
      ? "servidor-mcp"
      : tieneSkillMd && archivosCodigo === 0
      ? "skill"
      : tienePackageJson || tienePyprojectToml || archivosCodigo > 0
      ? "paquete"
      : "desconocido");

  // Detector de humo («granja de estrellas» sin código fuente real, salvo skills válidas con SKILL.md sustantivo).
  const esSkillValida = tipoDetectado === "skill" && tieneSkillMd && bytesSkillMd >= 40;
  const esMcpDeclarativo = tipoDetectado === "servidor-mcp" && herramientasMcp.length > 0;
  if (archivosCodigo === 0 && !esSkillValida && !esMcpDeclarativo) {
    alertas.push({
      codigo: "repo-sin-codigo-humo",
      severidad: "alta",
      categoria: "humo",
      archivo: ".",
      detalle: `Repositorio sin código fuente ejecutable (${archivosDocumentacion} archivo(s) de documentación, 0 de código real): patrón de granja de estrellas o lista de marketing.`,
    });
  } else if (archivosCodigo > 0 && lineasCodigoReal === 0 && !esSkillValida) {
    alertas.push({
      codigo: "repo-sin-codigo-humo",
      severidad: "media",
      categoria: "humo",
      archivo: ".",
      detalle: "Los archivos de código no contienen ninguna línea ejecutable (solo comentarios o vacíos).",
    });
  }

  // Orden determinista de alertas y listas
  alertas.sort((a, b) => cmpUtf16(a.archivo, b.archivo) || cmpUtf16(a.codigo, b.codigo) || cmpUtf16(a.detalle, b.detalle));
  herramientasMcp.sort((a, b) => cmpUtf16(a.archivo, b.archivo) || cmpUtf16(a.nombre, b.nombre));

  const alertasSeguridad = alertas.filter((a) => a.categoria === "seguridad");
  const alertasHumo = alertas.filter((a) => a.categoria === "humo");
  const totalBytes = bytesCodigo + bytesDocumentacion;

  const mapa: MapaEstructuralCandidato = {
    archivosTotales,
    archivosCodigo,
    archivosDocumentacion,
    archivosPruebas,
    archivosBinarios,
    bytesCodigo,
    bytesDocumentacion,
    lineasCodigoReal,
    lineasDocumentacion,
    proporcionCodigo: totalBytes > 0 ? bytesCodigo / totalBytes : 0,
    exportaciones: [...exportaciones].sort(cmpUtf16),
    herramientasMcp,
    endpoints: [...endpoints].sort(cmpUtf16),
    esquemas: [...esquemas].sort(cmpUtf16),
    tieneSkillMd,
    tienePackageJson,
    tienePyprojectToml,
  };

  return {
    version: 1,
    carpeta: raizReal,
    nombreDetectado,
    tipoDetectado,
    huellaArbol: manifiestoArbol.huella,
    licencia,
    alertas,
    alertasSeguridad,
    alertasHumo,
    limpio: alertas.length === 0,
    mapa,
  };
}

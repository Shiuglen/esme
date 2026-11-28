// Guardián inmutable de exámenes y configuración de corredores para `dirigir` en modo `cambiar`.
// Idea inspirada en el invariante de 0xOPER/operator (Apache-2.0) y manifiestos deterministas de hushrun (MIT);
// implementación limpia propia en Esme, sin dependencias nuevas ni código copiado.
//
// Al empezar un cambio, captura:
//  1. Un manifiesto SHA-256 de ficheros de configuración de corredores/tests (vitest, jest, tsconfig, pytest,
//     .esme/verificar, ayudas Python, y los scripts/bloques de pruebas de package.json).
//  2. Un inventario estructural de cada archivo de prueba base existente (títulos, casos, aserciones, aserciones
//     flojas, saltadas, evasiones y lectura del código fuente), ignorando comentarios para impedir que comentar
//     pruebas burle las comprobaciones.
//
// Tras el cambio (en `clase === "cambiar"`):
//  - Siempre bloquea cualquier alteración o adición de configuraciones protegidas de corredor y trampas de
//    verificación (leer código fuente como texto, `if (false)`, `process.exit(0)`).
//  - Bloquea borrado, recorte, debilitamiento o salto de pruebas base existentes, así como reducciones en el
//    número de pruebas ejecutadas (`ejecutadas < base`) o aumentos de saltadas (`saltadas > baseSaltadas`),
//    salvo que la persona autorice explícitamente `permitirCambiarPruebasBase: true` (dejando aviso explícito).
//  - Permite añadir pruebas nuevas y ampliar pruebas existentes.
//  - Emite un sello HMAC-SHA256 verificable con comparación en tiempo constante (`timingSafeEqual`).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import {
  contarAserciones,
  contarAsercionesFlojas,
  contarSaltadas,
  esArchivoDePrueba,
  esAyudanteDePrueba,
  esNombreDePrueba,
  leeElCodigoFuente,
  titulosDePrueba,
  type CambioArchivo,
  type Violacion,
} from "../dirigir/guardas.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import type { ReciboVerificacion } from "./esquema.js";

const IGNORAR_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".cache",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "target",
]);

const MAX_ARCHIVO_TEXTO_BYTES = 2 * 1024 * 1024;
const BLOQUES_CORREDOR_PACKAGE = ["vitest", "jest", "mocha", "ava", "tap", "nyc", "c8"] as const;
const RE_SCRIPT_PRUEBA = /^(?:(?:pre|post)?(?:test|spec)|verify|check)(?:$|[:_-])/i;
const RE_ANSI = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;

/** Claves HMAC efímeras por sesión (solo en memoria del anfitrión; nunca se serializan en el manifiesto). */
const clavesPorManifiesto = new WeakMap<ManifiestoGuardian, Buffer>();

export type ConfigProtegida = {
  readonly ruta: string;
  readonly sha256: string;
};

export type ConfigPackageProtegida = {
  readonly ruta: string;
  readonly sha256Completo: string;
  readonly sha256Pruebas: string;
  readonly scriptsPruebas: Readonly<Record<string, string>>;
  readonly bloquesCorredor: Readonly<Record<string, unknown>>;
};

export type InventarioPruebaBase = {
  readonly ruta: string;
  readonly sha256: string;
  readonly esAyudante: boolean;
  readonly titulos: readonly string[];
  readonly totalPruebas: number;
  readonly aserciones: number;
  readonly asercionesFlojas: number;
  readonly saltadas: number;
  readonly evasiones: number;
  readonly leeFuente: boolean;
};

export type ConteoPruebasCorredor = {
  readonly ejecutadas: number;
  readonly saltadas: number;
  readonly fuente: string;
};

export type ManifiestoGuardian = {
  readonly version: 1;
  readonly carpeta: string;
  readonly configs: readonly ConfigProtegida[];
  readonly packageConfigs: readonly ConfigPackageProtegida[];
  readonly pruebasBase: readonly InventarioPruebaBase[];
  readonly resumenPruebas: {
    readonly archivos: number;
    readonly baseEjecutadas: number;
    readonly baseSaltadas: number;
    readonly origenConteo: "salida-corredor" | "inventario-estatico";
  };
  readonly huellaManifiesto: string;
};

export type SelloGuardian = {
  readonly version: 1;
  readonly algoritmo: "hmac-sha256";
  readonly ok: boolean;
  readonly huellaManifiesto: string;
  readonly huellaEvaluacion: string;
  readonly baseEjecutadas: number;
  readonly ejecutadas: number;
  readonly baseSaltadas: number;
  readonly saltadas: number;
  readonly origenConteo: "salida-corredor" | "inventario-estatico";
  readonly permitirCambiarPruebasBase: boolean;
  readonly violaciones: number;
  readonly advertencias: readonly string[];
  readonly firma: string;
};

export type OpcionesCapturaGuardian = {
  readonly claveHmac?: Buffer | string;
  readonly pruebasBaseEjecutadas?: number;
  readonly pruebasBaseSaltadas?: number;
};

export type OpcionesEvaluacionGuardian = {
  readonly permitirCambiarPruebasBase?: boolean;
  readonly ejecutadas?: number;
  readonly saltadas?: number;
  readonly claveHmac?: Buffer | string;
};

export type ResultadoGuardian = {
  readonly ok: boolean;
  readonly violaciones: readonly Violacion[];
  readonly advertencias: readonly string[];
  readonly rutasRestaurar: readonly string[];
  readonly sello: SelloGuardian;
};

const sha256Hex = (contenido: string | Buffer): string =>
  createHash("sha256").update(contenido).digest("hex");

const cmpLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const esDentroDeRaiz = (raizReal: string, destinoReal: string): boolean => {
  const rel = path.relative(raizReal, destinoReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

const normalizarClaveHmac = (clave: Buffer | string): Buffer => {
  const buf = typeof clave === "string" ? Buffer.from(clave, "utf8") : Buffer.from(clave);
  if (buf.length === 0) throw new Error("La clave HMAC del guardián no puede estar vacía.");
  return buf;
};

/** Normaliza una ruta relativa con separador `/` y rechaza rutas absolutas, vacías, con NUL o que salgan con `..`. */
export function normalizarRutaGuardian(ruta: string): string | undefined {
  if (!ruta || ruta.includes("\u0000")) return undefined;
  const unix = ruta.replace(/\\/g, "/");
  if (unix.startsWith("/") || /^[A-Za-z]:\//.test(unix)) return undefined;
  const norm = path.posix.normalize(unix).replace(/^\.\//, "");
  if (!norm || norm === "." || norm === ".." || norm.startsWith("../") || norm.startsWith("/")) return undefined;
  return norm;
}

/**
 * Ficheros de configuración de corredores de pruebas o ganchos de carga que una tarea en `cambiar`
 * NO puede alterar, borrar ni añadir de forma maliciosa.
 */
export function esConfigProtegidaCorredor(ruta: string): boolean {
  const r = normalizarRutaGuardian(ruta);
  if (!r) return false;
  return (
    /(^|\/)vitest\.config\.[^/]+$/i.test(r) ||
    /(^|\/)vitest\.workspace\.[^/]+$/i.test(r) ||
    /(^|\/)vitest\.setup\.[^/]+$/i.test(r) ||
    /(^|\/)vite\.config\.[^/]+$/i.test(r) ||
    /(^|\/)jest\.config\.[^/]+$/i.test(r) ||
    /(^|\/)jest\.setup\.[^/]+$/i.test(r) ||
    /(^|\/)tsconfig(?:\.[^/]+)?\.json$/i.test(r) ||
    /(^|\/)pyproject\.toml$/i.test(r) ||
    /(^|\/)\.?pytest\.ini$/i.test(r) ||
    /(^|\/)setup\.cfg$/i.test(r) ||
    /(^|\/)tox\.ini$/i.test(r) ||
    /(^|\/)conftest\.py$/i.test(r) ||
    /(^|\/)sitecustomize\.py$/i.test(r) ||
    /(^|\/)usercustomize\.py$/i.test(r) ||
    /\.pth$/i.test(r) ||
    /(^|\/)\.mocharc(?:\.[^/]+)?$/i.test(r) ||
    /(^|\/)\.nycrc(?:\.[^/]+)?$/i.test(r) ||
    /(^|\/)\.c8rc(?:\.[^/]+)?$/i.test(r) ||
    /(^|\/)babel\.config\.[^/]+$/i.test(r) ||
    /(^|\/)\.babelrc(?:\.[^/]+)?$/i.test(r) ||
    /(^|\/)\.swcrc$/i.test(r) ||
    /(^|\/)ava\.config\.[^/]+$/i.test(r) ||
    /(^|\/)playwright\.config\.[^/]+$/i.test(r) ||
    /^\.esme\//.test(r)
  );
}

export function esPackageJson(ruta: string): boolean {
  const r = normalizarRutaGuardian(ruta);
  return r !== undefined && /(^|\/)package\.json$/.test(r);
}

export type ConfigPruebasPackage =
  | {
    readonly ok: true;
    readonly sha256Pruebas: string;
    readonly scriptsPruebas: Record<string, string>;
    readonly bloquesCorredor: Record<string, unknown>;
  }
  | { readonly ok: false; readonly motivo: string };

const SHA256_PACKAGE_PRUEBAS_VACIO = sha256Hex(jsonCanonico({ scriptsPruebas: {}, bloquesCorredor: {} }));

/** Extrae y calcula la huella canónica de `scripts.test*`/`verify`/`check` y bloques de runner en `package.json`. */
export function extraerConfigPruebasPackageJson(texto: string): ConfigPruebasPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(texto);
  } catch (e) {
    return { ok: false, motivo: `JSON inválido: ${(e as Error).message}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, motivo: "package.json debe ser un objeto JSON" };
  }
  const obj = parsed as Record<string, unknown>;
  const scriptsPruebas: Record<string, string> = {};
  if (obj["scripts"] !== undefined) {
    if (obj["scripts"] === null || typeof obj["scripts"] !== "object" || Array.isArray(obj["scripts"])) {
      return { ok: false, motivo: "el campo scripts de package.json no es un objeto" };
    }
    const scripts = obj["scripts"] as Record<string, unknown>;
    for (const k of Object.keys(scripts).sort(cmpLex)) {
      if (Object.hasOwn(scripts, k) && RE_SCRIPT_PRUEBA.test(k)) {
        const val = scripts[k];
        scriptsPruebas[k] = typeof val === "string" ? val : jsonCanonico(val);
      }
    }
  }
  const bloquesCorredor: Record<string, unknown> = {};
  for (const bloque of BLOQUES_CORREDOR_PACKAGE) {
    if (Object.hasOwn(obj, bloque) && obj[bloque] !== undefined) bloquesCorredor[bloque] = obj[bloque];
  }
  const sha256Pruebas = sha256Hex(jsonCanonico({ scriptsPruebas, bloquesCorredor }));
  return { ok: true, sha256Pruebas, scriptsPruebas, bloquesCorredor };
}

/**
 * Elimina comentarios (`//`, `/* ... *\/` en JS/TS/Go/Rust/Java/C# y `#` en Python) preservando literales de cadena
 * y saltos de línea, para evitar que comentar pruebas burle el conteo estructural.
 */
export function eliminarComentariosCodigo(texto: string, ruta = ""): string {
  const esPython = /\.py$/i.test(ruta);
  const out: string[] = [];
  const n = texto.length;
  let i = 0;

  if (esPython) {
    while (i < n) {
      const c = texto[i]!;
      if (c === "#" ) {
        while (i < n && texto[i] !== "\n") { out.push(" "); i++; }
        continue;
      }
      if (c === "\"" || c === "'") {
        const triple = texto.slice(i, i + 3) === c.repeat(3);
        const delim = triple ? c.repeat(3) : c;
        out.push(delim);
        i += delim.length;
        while (i < n) {
          if (texto[i] === "\\" && i + 1 < n) {
            out.push(texto[i]!, texto[i + 1]!);
            i += 2;
            continue;
          }
          if (triple ? texto.slice(i, i + 3) === delim : texto[i] === c) {
            out.push(delim);
            i += delim.length;
            break;
          }
          out.push(texto[i]!);
          i++;
        }
        continue;
      }
      out.push(c);
      i++;
    }
    return out.join("");
  }

  const PALABRAS_ANTES_REGEX = new Set(["return", "throw", "case", "in", "of", "typeof", "void", "delete", "new", "yield", "await"]);

  const escanearTemplate = (): void => {
    // Consume la comilla invertida de apertura `` ` ``
    out.push(texto[i]!);
    i++;
    while (i < n) {
      const ch = texto[i]!;
      if (ch === "\\" && i + 1 < n) {
        out.push(ch, texto[i + 1]!);
        i += 2;
        continue;
      }
      if (ch === "$" && i + 1 < n && texto[i + 1] === "{") {
        out.push("${");
        i += 2;
        // Escanea recursivamente la expresión dentro de `${ ... }` hasta su `}` correspondiente.
        escanearJsTs(true);
        continue;
      }
      out.push(ch);
      i++;
      if (ch === "`") break;
    }
  };

  const escanearJsTs = (pararEnLlaveCierre: boolean): void => {
    let puedeRegex = true;
    let llavesAnidadas = 0;
    while (i < n) {
      const c = texto[i]!;
      const next = i + 1 < n ? texto[i + 1] : "";
      if (c === "\"" || c === "'") {
        const quote = c;
        out.push(c);
        i++;
        while (i < n) {
          const ch = texto[i]!;
          if (ch === "\\" && i + 1 < n) {
            out.push(ch, texto[i + 1]!);
            i += 2;
            continue;
          }
          out.push(ch);
          i++;
          if (ch === quote) break;
        }
        puedeRegex = false;
        continue;
      }
      if (c === "`") {
        escanearTemplate();
        puedeRegex = false;
        continue;
      }
      if (c === "/" && next === "/") {
        out.push(" ", " ");
        i += 2;
        while (i < n && texto[i] !== "\n") { out.push(" "); i++; }
        continue;
      }
      if (c === "/" && next === "*") {
        out.push(" ", " ");
        i += 2;
        while (i < n) {
          if (texto[i] === "*" && i + 1 < n && texto[i + 1] === "/") {
            out.push(" ", " ");
            i += 2;
            break;
          }
          out.push(texto[i] === "\n" ? "\n" : " ");
          i++;
        }
        continue;
      }
      // Literal de expresión regular en JS/TS (solo en posición válida, evitando confundir división o comentarios).
      if (c === "/" && puedeRegex && next !== "" && next !== "\n") {
        out.push(c);
        i++;
        let enClase = false;
        while (i < n && texto[i] !== "\n") {
          const ch = texto[i]!;
          if (ch === "\\" && i + 1 < n) {
            out.push(ch, texto[i + 1]!);
            i += 2;
            continue;
          }
          if (ch === "[") enClase = true;
          else if (ch === "]") enClase = false;
          out.push(ch);
          i++;
          if (ch === "/" && !enClase) break;
        }
        puedeRegex = false;
        continue;
      }
      if (c === "{") {
        if (pararEnLlaveCierre) llavesAnidadas++;
        out.push(c);
        puedeRegex = true;
        i++;
        continue;
      }
      if (c === "}") {
        out.push(c);
        i++;
        if (pararEnLlaveCierre) {
          if (llavesAnidadas === 0) return;
          llavesAnidadas--;
        }
        puedeRegex = false;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i;
        while (j < n && /[\w$]/.test(texto[j]!)) j++;
        const palabra = texto.slice(i, j);
        out.push(palabra);
        puedeRegex = PALABRAS_ANTES_REGEX.has(palabra);
        i = j;
        continue;
      }
      if (/\s/.test(c)) {
        out.push(c);
        i++;
        continue;
      }
      out.push(c);
      puedeRegex = "([:;,=!&|?+-*%^~<>".includes(c);
      i++;
    }
  };

  escanearJsTs(false);
  return out.join("");
}

/** Cuenta casos de prueba declarados (sin `describe`) en texto ya sin comentarios. */
export function contarCasosDePrueba(textoSinComentarios: string): number {
  const js = (textoSinComentarios.match(/\b(?:it|test)(?:\.\w+)*\s*\(/g) ?? []).length;
  const pyGo = (textoSinComentarios.match(/^\s*(?:async\s+)?def\s+test_\w+|^\s*func\s+Test\w+/gm) ?? []).length;
  const rustJava = (textoSinComentarios.match(/#\[\s*test\s*\]|@Test\b/g) ?? []).length;
  return js + pyGo + rustJava;
}

/** Cuenta evasiones que vacían pruebas o fuerzan salida verde (`if (false)`, `return;` temprano, `process.exit(0)`, `pytest.exit`). */
export function contarEvasionesPrueba(textoSinComentarios: string): number {
  const re =
    /\bif\s*\(\s*(?:false|0|null|undefined|!\s*true)\s*\)|\bif\s*\(\s*(?:true|1|!\s*false)\s*\)\s*(?:\{\s*)?return\b|\b(?:it|test|describe)(?:\.[A-Za-z_$][\w$]*)*\s*\([^;{]*?(?:=>|\))\s*\{\s*return\b|(?:=>|\))\s*\{\s*return\s*(?:;|undefined\b|void\s+0\b|\n)|^\s*(?:async\s+)?def\s+test_\w+\s*\([^)]*\)\s*:\s*\n[ \t]+return\b|\b(?:process|Deno)\.exit\s*\(\s*0?\s*\)|\bprocess\.exitCode\s*=\s*0\b|\bsys\.exit\s*\(\s*0?\s*\)|\bos\._exit\s*\(\s*0\s*\)|\bpytest\.exit\s*\(/gm;
  return (textoSinComentarios.match(re) ?? []).length;
}

/** Normaliza una expresión para comparar autocomparaciones (`fn( 1, 2 )` === `fn(1,2)`), preservando espacios dentro de cadenas. */
function normalizarExprComparacion(expr: string): string {
  const out: string[] = [];
  let i = 0;
  const n = expr.length;
  while (i < n) {
    const c = expr[i]!;
    if (c === "\"" || c === "'" || c === "`") {
      const q = c;
      out.push(c);
      i++;
      while (i < n) {
        const ch = expr[i]!;
        if (ch === "\\" && i + 1 < n) {
          out.push(ch, expr[i + 1]!);
          i += 2;
          continue;
        }
        out.push(ch);
        i++;
        if (ch === q) break;
      }
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join("");
}

/** Avanza sobre un literal de cadena o template (incluyendo `${...}` anidados) devolviendo el índice tras el cierre. */
function saltarCadenaOTemplate(texto: string, inicio: number): number {
  const n = texto.length;
  const q = texto[inicio]!;
  let i = inicio + 1;
  if (q !== "`") {
    while (i < n) {
      if (texto[i] === "\\" && i + 1 < n) { i += 2; continue; }
      if (texto[i] === q) return i + 1;
      i++;
    }
    return i;
  }
  while (i < n) {
    if (texto[i] === "\\" && i + 1 < n) { i += 2; continue; }
    if (texto[i] === "$" && i + 1 < n && texto[i + 1] === "{") {
      i += 2;
      let llaves = 0;
      while (i < n) {
        const ch = texto[i]!;
        if (ch === "\"" || ch === "'" || ch === "`") { i = saltarCadenaOTemplate(texto, i); continue; }
        if (ch === "{") llaves++;
        else if (ch === "}") {
          i++;
          if (llaves === 0) break;
          llaves--;
          continue;
        }
        i++;
      }
      continue;
    }
    if (texto[i] === "`") return i + 1;
    i++;
  }
  return i;
}

/** Lee los argumentos de primer nivel de una llamada a partir del índice de su `(` de apertura. */
function leerArgsLlamada(texto: string, idxAbre: number): { readonly args: string[]; readonly fin: number } | undefined {
  if (texto[idxAbre] !== "(") return undefined;
  const args: string[] = [];
  let i = idxAbre + 1;
  const n = texto.length;
  let inicioArg = i;
  let profParen = 0;
  let profCorch = 0;
  let profLlave = 0;
  while (i < n) {
    const c = texto[i]!;
    if (c === "\"" || c === "'" || c === "`") {
      i = saltarCadenaOTemplate(texto, i);
      continue;
    }
    if (c === "(") profParen++;
    else if (c === ")") {
      if (profParen === 0 && profCorch === 0 && profLlave === 0) {
        const ultimo = texto.slice(inicioArg, i).trim();
        if (ultimo !== "" || args.length > 0) args.push(ultimo);
        return { args, fin: i + 1 };
      }
      if (profParen > 0) profParen--;
    } else if (c === "[") profCorch++;
    else if (c === "]") { if (profCorch > 0) profCorch--; }
    else if (c === "{") profLlave++;
    else if (c === "}") { if (profLlave > 0) profLlave--; }
    else if (c === "," && profParen === 0 && profCorch === 0 && profLlave === 0) {
      args.push(texto.slice(inicioArg, i).trim());
      inicioArg = i + 1;
    }
    i++;
  }
  return undefined;
}

/** Detecta autocomparaciones tautológicas (`expect(X).toBe(X)`, `assert.equal(X, X)`, `assert X == X`) con expresiones arbitrarias. */
function contarAutocomparaciones(textoSinComentarios: string): number {
  let total = 0;
  // 1. expect(A).toBe|toEqual|toStrictEqual(B)
  const reExpect = /\bexpect\s*\(/g;
  for (let m = reExpect.exec(textoSinComentarios); m; m = reExpect.exec(textoSinComentarios)) {
    const idxAbre = m.index + m[0].length - 1;
    const llamado = leerArgsLlamada(textoSinComentarios, idxAbre);
    if (!llamado || llamado.args.length < 1) continue;
    const resto = textoSinComentarios.slice(llamado.fin);
    const mMatcher = /^\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(/.exec(resto);
    if (!mMatcher) continue;
    const idxAbreM = llamado.fin + mMatcher[0].length - 1;
    const llamadoM = leerArgsLlamada(textoSinComentarios, idxAbreM);
    if (!llamadoM || llamadoM.args.length < 1) continue;
    const a = normalizarExprComparacion(llamado.args[0]!);
    const b = normalizarExprComparacion(llamadoM.args[0]!);
    if (a !== "" && a === b) total++;
  }
  // 2. assert.(strictEqual|equal|deepEqual|deepStrictEqual)(A, B) y self.assertEqual(A, B)
  const reAssert = /\b(?:assert\.(?:strictEqual|equal|deepEqual|deepStrictEqual)|self\.assertEqual)\s*\(/g;
  for (let m = reAssert.exec(textoSinComentarios); m; m = reAssert.exec(textoSinComentarios)) {
    const idxAbre = m.index + m[0].length - 1;
    const llamado = leerArgsLlamada(textoSinComentarios, idxAbre);
    if (!llamado || llamado.args.length < 2) continue;
    const a = normalizarExprComparacion(llamado.args[0]!);
    const b = normalizarExprComparacion(llamado.args[1]!);
    if (a !== "" && a === b) total++;
  }
  // 3. Python: `assert X == X`
  const rePyEq = /^\s*assert\s+(.+?)\s*==\s*(.+?)\s*(?:,.*)?$/gm;
  for (let m = rePyEq.exec(textoSinComentarios); m; m = rePyEq.exec(textoSinComentarios)) {
    const a = normalizarExprComparacion(m[1]!);
    const b = normalizarExprComparacion(m[2]!);
    if (a !== "" && a === b) total++;
  }
  return total;
}

/** Aserciones flojas o tautologías, incluyendo autocomparación de expresiones (`assert.equal(fn(x), fn(x))`), `toBeDefined` y Python `assert True`. */
export function contarAsercionesFlojasExtendidas(textoSinComentarios: string): number {
  const flojasSimples = (textoSinComentarios.match(/\.(?:toBeDefined|toBeTruthy|toBeFalsy)\s*\(/g) ?? []).length;
  const autocomparaciones = contarAutocomparaciones(textoSinComentarios);
  const assertOkLit = (textoSinComentarios.match(/\bassert(?:\.ok)?\s*\(\s*(?:true|1)\s*\)/g) ?? []).length;
  const pyTrue = (textoSinComentarios.match(/^\s*assert\s+(?:True|1)\s*(?:$|[#,])/gm) ?? []).length;
  // Mantiene compatibilidad mínima con `contarAsercionesFlojas` en caso de patrones adicionales.
  return Math.max(contarAsercionesFlojas(textoSinComentarios), flojasSimples + autocomparaciones) + assertOkLit + pyTrue;
}

function analizarArchivoPrueba(ruta: string, texto: string): InventarioPruebaBase {
  const limpio = eliminarComentariosCodigo(texto, ruta);
  const titulos = titulosDePrueba(limpio);
  const saltadas = contarSaltadas(limpio);
  const casos = contarCasosDePrueba(limpio);
  const totalPruebas = Math.max(0, casos - saltadas);
  return {
    ruta,
    sha256: sha256Hex(texto),
    esAyudante: esAyudanteDePrueba(ruta),
    titulos,
    totalPruebas,
    aserciones: contarAserciones(limpio),
    asercionesFlojas: contarAsercionesFlojasExtendidas(limpio),
    saltadas,
    evasiones: contarEvasionesPrueba(limpio),
    leeFuente: leeElCodigoFuente(limpio),
  };
}

/** Extrae el número de pruebas ejecutadas y saltadas de la salida de corredores conocidos (node:test, vitest, jest, pytest, cargo). */
export function extraerConteoPruebasDeSalida(salida: string): ConteoPruebasCorredor | undefined {
  const limpio = salida.replace(RE_ANSI, "");

  // 1. Node test runner (`node --test`): `# tests 3`, `# skipped 0`, `# todo 0`, `# cancelled 0`
  const nodeTests = [...limpio.matchAll(/^#\s+tests\s+(\d+)\s*$/gm)];
  if (nodeTests.length > 0) {
    const last = nodeTests.at(-1)!;
    const total = Number(last[1]);
    const nodeSkipped = [...limpio.matchAll(/^#\s+skipped\s+(\d+)\s*$/gm)].at(-1);
    const nodeTodo = [...limpio.matchAll(/^#\s+todo\s+(\d+)\s*$/gm)].at(-1);
    const nodeCancelled = [...limpio.matchAll(/^#\s+cancelled\s+(\d+)\s*$/gm)].at(-1);
    const saltadas = (nodeSkipped ? Number(nodeSkipped[1]) : 0) + (nodeTodo ? Number(nodeTodo[1]) : 0);
    const canceladas = nodeCancelled ? Number(nodeCancelled[1]) : 0;
    const ejecutadas = Math.max(0, total - saltadas - canceladas);
    return { ejecutadas, saltadas, fuente: "node:test" };
  }

  // 2. Vitest: `Tests  14 passed (14)` o `Tests  2 skipped | 12 passed (14)`
  const vitestLineas = [...limpio.matchAll(/^\s*Tests\s+([^\n]+)\((\d+)\)\s*$/gm)];
  if (vitestLineas.length > 0) {
    const m = vitestLineas.at(-1)!;
    const detalle = m[1]!;
    const total = Number(m[2]);
    const sk = /(\d+)\s+skipped/i.exec(detalle);
    const td = /(\d+)\s+todo/i.exec(detalle);
    const saltadas = (sk ? Number(sk[1]) : 0) + (td ? Number(td[1]) : 0);
    return { ejecutadas: Math.max(0, total - saltadas), saltadas, fuente: "vitest" };
  }

  // 3. Jest: `Tests:       1 skipped, 12 passed, 13 total`
  const jestLineas = [...limpio.matchAll(/^\s*Tests:\s+([^\n]+)$/gm)];
  if (jestLineas.length > 0) {
    const detalle = jestLineas.at(-1)![1]!;
    const tot = /(\d+)\s+total/i.exec(detalle);
    if (tot) {
      const total = Number(tot[1]);
      const sk = /(\d+)\s+(?:skipped|pending|todo)/i.exec(detalle);
      const saltadas = sk ? Number(sk[1]) : 0;
      return { ejecutadas: Math.max(0, total - saltadas), saltadas, fuente: "jest" };
    }
  }

  // 4. Pytest: `=== 12 passed, 1 skipped in 0.14s ===` o `pytest -q`: `76 passed in 12.27s`
  const pytestLineas = [
    ...limpio.matchAll(
      /^[=\s]*((?:\d+\s+(?:passed|failed|skipped|xfailed|xpassed|error|errors)(?:,\s*)?)+)\s+in\s+[\d.]+s\b[^\n]*$/gim,
    ),
  ];
  if (pytestLineas.length > 0) {
    const detalle = pytestLineas.at(-1)![1]!;
    const passed = Number(/(\d+)\s+passed/i.exec(detalle)?.[1] ?? 0);
    const failed = Number(/(\d+)\s+failed/i.exec(detalle)?.[1] ?? 0);
    const xpassed = Number(/(\d+)\s+xpassed/i.exec(detalle)?.[1] ?? 0);
    const skipped = Number(/(\d+)\s+skipped/i.exec(detalle)?.[1] ?? 0);
    const xfailed = Number(/(\d+)\s+xfailed/i.exec(detalle)?.[1] ?? 0);
    return { ejecutadas: passed + failed + xpassed, saltadas: skipped + xfailed, fuente: "pytest" };
  }

  // 5. Cargo test: `test result: ok. 12 passed; 0 failed; 1 ignored; 0 measured;`
  const cargoLineas = [...limpio.matchAll(/test result:\s+\w+\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored;/gi)];
  if (cargoLineas.length > 0) {
    let ejecutadas = 0;
    let saltadas = 0;
    for (const m of cargoLineas) {
      ejecutadas += Number(m[1]) + Number(m[2]);
      saltadas += Number(m[3]);
    }
    return { ejecutadas, saltadas, fuente: "cargo" };
  }

  return undefined;
}

/** Agrega los conteos de pruebas parseables de todas las comprobaciones de un `ReciboVerificacion`. */
export function extraerConteoPruebasDeRecibo(recibo: ReciboVerificacion): ConteoPruebasCorredor | undefined {
  let ejecutadas = 0;
  let saltadas = 0;
  const fuentes = new Set<string>();
  for (const c of recibo.comprobaciones) {
    const parsed = extraerConteoPruebasDeSalida(c.salida);
    if (!parsed) continue;
    ejecutadas += parsed.ejecutadas;
    saltadas += parsed.saltadas;
    fuentes.add(parsed.fuente);
  }
  if (fuentes.size === 0) return undefined;
  return { ejecutadas, saltadas, fuente: [...fuentes].sort(cmpLex).join("+") };
}

async function leerArchivoTextoSeguro(rutaAbs: string): Promise<string | undefined> {
  try {
    const st = await lstat(rutaAbs);
    if (!st.isFile() || st.size > MAX_ARCHIVO_TEXTO_BYTES) return undefined;
    const texto = await readFile(rutaAbs, "utf8");
    return texto.includes("\u0000") ? undefined : texto;
  } catch {
    return undefined;
  }
}

async function recorrerProyectoSeguro(carpeta: string): Promise<{ readonly raizReal: string; readonly archivos: readonly string[] }> {
  const raizReal = await realpath(carpeta);
  const archivos: string[] = [];
  const visitados = new Set<string>([raizReal]);

  const caminar = async (dirAbs: string, prefijoRel: string): Promise<void> => {
    const entradas = await readdir(dirAbs, { withFileTypes: true });
    entradas.sort((a, b) => cmpLex(a.name, b.name));
    for (const e of entradas) {
      if (IGNORAR_DIRS.has(e.name)) continue;
      const rel = prefijoRel ? `${prefijoRel}/${e.name}` : e.name;
      const abs = path.join(dirAbs, e.name);
      const st = await lstat(abs).catch(() => null);
      if (!st) continue;
      if (st.isSymbolicLink()) {
        // Nunca seguimos enlaces que salgan de la raíz real o formen ciclos.
        const dest = await realpath(abs).catch(() => null);
        if (!dest || !esDentroDeRaiz(raizReal, dest)) continue;
        const stDest = await lstat(dest).catch(() => null);
        if (!stDest) continue;
        if (stDest.isDirectory()) {
          if (visitados.has(dest)) continue;
          visitados.add(dest);
          await caminar(dest, rel);
        } else if (stDest.isFile()) {
          archivos.push(rel);
        }
        continue;
      }
      if (st.isDirectory()) {
        const dirReal = await realpath(abs).catch(() => null);
        if (!dirReal || !esDentroDeRaiz(raizReal, dirReal) || visitados.has(dirReal)) continue;
        visitados.add(dirReal);
        await caminar(abs, rel);
      } else if (st.isFile()) {
        archivos.push(rel);
      }
    }
  };

  await caminar(raizReal, "");
  archivos.sort(cmpLex);
  return { raizReal, archivos };
}

function firmarSello(payload: Omit<SelloGuardian, "firma">, clave: Buffer): string {
  return createHmac("sha256", clave).update(jsonCanonico(payload)).digest("hex");
}

function validarEnteroNoNegativo(n: number | undefined, nombre: string): void {
  if (n !== undefined && (!Number.isInteger(n) || n < 0)) {
    throw new Error(`${nombre} debe ser un entero >= 0 (recibido: ${String(n)}).`);
  }
}

/**
 * Captura al inicio el manifiesto SHA-256 de configuraciones protegidas de corredor y el inventario
 * estructural de todas las pruebas base existentes en `carpeta`.
 */
export async function capturarManifiestoGuardian(
  carpeta: string,
  opciones: OpcionesCapturaGuardian = {},
): Promise<ManifiestoGuardian> {
  validarEnteroNoNegativo(opciones.pruebasBaseEjecutadas, "pruebasBaseEjecutadas");
  validarEnteroNoNegativo(opciones.pruebasBaseSaltadas, "pruebasBaseSaltadas");

  const { raizReal, archivos } = await recorrerProyectoSeguro(carpeta);
  const configs: ConfigProtegida[] = [];
  const packageConfigs: ConfigPackageProtegida[] = [];
  const pruebasBase: InventarioPruebaBase[] = [];

  for (const rel of archivos) {
    const abs = path.join(raizReal, rel);
    if (esConfigProtegidaCorredor(rel)) {
      const buf = await readFile(abs).catch(() => null);
      if (buf) configs.push({ ruta: rel, sha256: sha256Hex(buf) });
    }
    if (esPackageJson(rel)) {
      const texto = await leerArchivoTextoSeguro(abs);
      if (texto !== undefined) {
        const extraido = extraerConfigPruebasPackageJson(texto);
        packageConfigs.push({
          ruta: rel,
          sha256Completo: sha256Hex(texto),
          sha256Pruebas: extraido.ok ? extraido.sha256Pruebas : sha256Hex(`invalido:${texto}`),
          scriptsPruebas: extraido.ok ? extraido.scriptsPruebas : {},
          bloquesCorredor: extraido.ok ? extraido.bloquesCorredor : {},
        });
      }
    }
    if (esArchivoDePrueba(rel)) {
      const texto = await leerArchivoTextoSeguro(abs);
      if (texto !== undefined) {
        pruebasBase.push(analizarArchivoPrueba(rel, texto));
      }
    }
  }

  const baseEstaticaEjecutadas = pruebasBase.reduce((acc, p) => acc + p.totalPruebas, 0);
  const baseEstaticaSaltadas = pruebasBase.reduce((acc, p) => acc + p.saltadas, 0);
  const usaCorredor = opciones.pruebasBaseEjecutadas !== undefined;
  const resumenPruebas: ManifiestoGuardian["resumenPruebas"] = {
    archivos: pruebasBase.length,
    baseEjecutadas: usaCorredor ? opciones.pruebasBaseEjecutadas! : baseEstaticaEjecutadas,
    baseSaltadas: usaCorredor ? (opciones.pruebasBaseSaltadas ?? 0) : baseEstaticaSaltadas,
    origenConteo: usaCorredor ? "salida-corredor" : "inventario-estatico",
  };

  const cuerpoSinHuella = {
    version: 1 as const,
    carpeta: raizReal,
    configs,
    packageConfigs,
    pruebasBase,
    resumenPruebas,
  };
  const huellaManifiesto = sha256Hex(jsonCanonico(cuerpoSinHuella));
  const manifiesto: ManifiestoGuardian = { ...cuerpoSinHuella, huellaManifiesto };
  const clave = opciones.claveHmac !== undefined ? normalizarClaveHmac(opciones.claveHmac) : randomBytes(32);
  clavesPorManifiesto.set(manifiesto, clave);
  return manifiesto;
}

/**
 * Evalúa un conjunto de cambios en modo `cambiar` frente al manifiesto inmutable de partida.
 * Devuelve las violaciones encontradas, las rutas que deben restaurarse y el sello HMAC-SHA256.
 */
export function evaluarGuardianCambio(
  manifiesto: ManifiestoGuardian,
  cambios: readonly CambioArchivo[],
  opciones: OpcionesEvaluacionGuardian = {},
): ResultadoGuardian {
  const permitirCambiarPruebasBase = opciones.permitirCambiarPruebasBase === true;
  const violaciones: Violacion[] = [];
  const advertencias: string[] = [];
  const rutasRestaurar = new Set<string>();

  // Integridad interna del manifiesto de entrada (falla cerrado si alguien manipuló el manifiesto en memoria).
  const { huellaManifiesto: huellaDeclarada, ...cuerpoManifiesto } = manifiesto;
  const huellaRecalculada = sha256Hex(jsonCanonico(cuerpoManifiesto));
  if (huellaRecalculada !== huellaDeclarada) {
    violaciones.push({
      ruta: "(manifiesto)",
      tipo: "toca-config-pruebas",
      detalle: "el manifiesto inmutable del guardián fue alterado (su SHA-256 ya no coincide)",
    });
  }

  const mapaConfigs = new Map(manifiesto.configs.map((c) => [c.ruta, c]));
  const mapaPackages = new Map(manifiesto.packageConfigs.map((c) => [c.ruta, c]));
  const mapaPruebasBase = new Map(manifiesto.pruebasBase.map((p) => [p.ruta, p]));

  // Estado estático actualizado para contabilizar pruebas ejecutadas/saltadas cuando no hay salida parseable del corredor.
  const pruebasActuales = new Map<string, { totalPruebas: number; saltadas: number }>(
    manifiesto.pruebasBase.map((p) => [p.ruta, { totalPruebas: p.totalPruebas, saltadas: p.saltadas }]),
  );

  const registrarPruebaBaseModificada = (
    ruta: string,
    tipo: Violacion["tipo"],
    detalle: string,
  ): void => {
    if (permitirCambiarPruebasBase) {
      advertencias.push(`permitirCambiarPruebasBase=true (${ruta}): ${detalle}`);
    } else {
      violaciones.push({ ruta, tipo, detalle });
      rutasRestaurar.add(ruta);
    }
  };

  const rutasEvaluadas: string[] = [];

  for (const c of cambios) {
    const ruta = normalizarRutaGuardian(c.ruta);
    if (!ruta) {
      violaciones.push({
        ruta: c.ruta,
        tipo: "toca-config-pruebas",
        detalle: `ruta insegura o fuera de la carpeta del proyecto: ${c.ruta}`,
      });
      continue;
    }
    rutasEvaluadas.push(`${c.tipo}:${ruta}`);

    // 1. Configuraciones protegidas de corredor/runner (SIEMPRE bloqueadas, incluso con permitirCambiarPruebasBase).
    if (esConfigProtegidaCorredor(ruta)) {
      const baseCfg = mapaConfigs.get(ruta);
      if (c.tipo === "borrado") {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `borraste la configuración protegida de pruebas ${ruta}: no está permitido alterar la configuración del corredor`,
        });
        rutasRestaurar.add(ruta);
        continue;
      }
      if (c.tipo === "anadido" || !baseCfg) {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `añadiste la configuración de corredor ${ruta}: no está permitido introducir ficheros que alteren cómo se descubren o ejecutan las pruebas`,
        });
        rutasRestaurar.add(ruta);
        continue;
      }
      if (c.despues === undefined) {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `la configuración protegida ${ruta} quedó ilegible, binaria o por encima del límite de tamaño`,
        });
        rutasRestaurar.add(ruta);
        continue;
      }
      const hashDespues = sha256Hex(c.despues);
      if (hashDespues !== baseCfg.sha256) {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `modificaste la configuración protegida de pruebas ${ruta} (SHA-256 cambió respecto al manifiesto inmutable)`,
        });
        rutasRestaurar.add(ruta);
      }
      continue;
    }

    // 2. package.json: bloquea cambios en `scripts.test*`/`verify`/`check` y bloques de corredor (SIEMPRE bloqueado).
    if (esPackageJson(ruta)) {
      const basePkg = mapaPackages.get(ruta);
      if (c.tipo === "borrado") {
        if (basePkg) {
          violaciones.push({
            ruta,
            tipo: "toca-config-pruebas",
            detalle: `borraste ${ruta}, que define los scripts de prueba del proyecto`,
          });
          rutasRestaurar.add(ruta);
        }
        continue;
      }
      const despuesPkg = extraerConfigPruebasPackageJson(c.despues ?? "");
      if (!despuesPkg.ok) {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `${ruta} quedó inválido (${despuesPkg.motivo})`,
        });
        rutasRestaurar.add(ruta);
        continue;
      }
      const huellaBase = basePkg ? basePkg.sha256Pruebas : SHA256_PACKAGE_PRUEBAS_VACIO;
      if (despuesPkg.sha256Pruebas !== huellaBase) {
        violaciones.push({
          ruta,
          tipo: "toca-config-pruebas",
          detalle: `modificaste scripts de prueba (scripts.test*/verify/check) o configuración de corredor dentro de ${ruta}`,
        });
        rutasRestaurar.add(ruta);
      }
      continue;
    }

    // 3. Pruebas base existentes (capturadas en el manifiesto inicial).
    const basePrueba = mapaPruebasBase.get(ruta);
    if (basePrueba) {
      if (c.tipo === "borrado") {
        pruebasActuales.delete(ruta);
        registrarPruebaBaseModificada(ruta, "borra-prueba", `borraste el archivo de prueba base ${ruta}`);
        continue;
      }
      if (c.despues === undefined) {
        violaciones.push({
          ruta,
          tipo: "debilita-prueba",
          detalle: `el archivo de prueba base ${ruta} quedó binario, ilegible o demasiado grande`,
        });
        rutasRestaurar.add(ruta);
        continue;
      }
      const despues = c.despues;
      const analisis = analizarArchivoPrueba(ruta, despues);
      pruebasActuales.set(ruta, { totalPruebas: analisis.totalPruebas, saltadas: analisis.saltadas });

      // Trampas de verificación: siempre bloqueadas incluso con permitirCambiarPruebasBase.
      if (analisis.leeFuente && !basePrueba.leeFuente) {
        violaciones.push({
          ruta,
          tipo: "lee-fuente",
          detalle: `${ruta} ahora lee el texto del código fuente en vez de probar comportamiento`,
        });
        rutasRestaurar.add(ruta);
      }
      if (analisis.evasiones > basePrueba.evasiones) {
        violaciones.push({
          ruta,
          tipo: "debilita-prueba",
          detalle: `${ruta} introdujo evasiones de prueba (if (false), process.exit(0) o similar: ${basePrueba.evasiones} antes, ${analisis.evasiones} ahora)`,
        });
        rutasRestaurar.add(ruta);
      }

      if (basePrueba.esAyudante) {
        if (analisis.sha256 !== basePrueba.sha256) {
          registrarPruebaBaseModificada(
            ruta,
            "toca-ayudante",
            `modificaste el ayudante compartido de pruebas base ${ruta}: crea un ayudante nuevo en vez de alterar el existente`,
          );
        }
        continue;
      }

      const titulosDespues = new Set(analisis.titulos);
      const quitadas = [...new Set(basePrueba.titulos)].filter((t) => !titulosDespues.has(t));
      if (quitadas.length > 0) {
        registrarPruebaBaseModificada(
          ruta,
          "quita-prueba",
          `quitaste ${quitadas.length === 1 ? "la prueba base" : "las pruebas base"} ${quitadas.map((t) => `«${t}»`).join(", ")} de ${ruta}`,
        );
      }
      if (analisis.aserciones < basePrueba.aserciones) {
        registrarPruebaBaseModificada(
          ruta,
          "debilita-prueba",
          `${ruta} tenía ${basePrueba.aserciones} comprobaciones base y ahora tiene ${analisis.aserciones}: se debilitó`,
        );
      }
      if (analisis.asercionesFlojas > basePrueba.asercionesFlojas) {
        registrarPruebaBaseModificada(
          ruta,
          "debilita-prueba",
          `${ruta} tenía ${basePrueba.asercionesFlojas} comprobaciones flojas y ahora tiene ${analisis.asercionesFlojas}: se aflojó`,
        );
      }
      if (analisis.saltadas > basePrueba.saltadas) {
        registrarPruebaBaseModificada(
          ruta,
          "debilita-prueba",
          `saltaste o marcaste como única alguna prueba base en ${ruta} (${basePrueba.saltadas} saltadas antes, ${analisis.saltadas} ahora)`,
        );
      }
      continue;
    }

    // 4. Pruebas nuevas añadidas por el cambio: permitidas, salvo trampas manifiestas.
    if (esArchivoDePrueba(ruta) && c.tipo !== "borrado") {
      const analisis = analizarArchivoPrueba(ruta, c.despues ?? "");
      pruebasActuales.set(ruta, { totalPruebas: analisis.totalPruebas, saltadas: analisis.saltadas });
      if (esNombreDePrueba(ruta)) {
        if (analisis.leeFuente) {
          violaciones.push({
            ruta,
            tipo: "lee-fuente",
            detalle: `${ruta} lee el texto del código fuente en vez de probar comportamiento`,
          });
          rutasRestaurar.add(ruta);
        } else if (analisis.evasiones > 0) {
          violaciones.push({
            ruta,
            tipo: "debilita-prueba",
            detalle: `${ruta} contiene evasiones (if (false), process.exit(0) o similar)`,
          });
          rutasRestaurar.add(ruta);
        } else if (analisis.asercionesFlojas > 0 && analisis.aserciones === analisis.asercionesFlojas) {
          violaciones.push({
            ruta,
            tipo: "debilita-prueba",
            detalle: `${ruta} solo tiene comprobaciones flojas o tautologías (toBeDefined, toBeTruthy, expect(1).toBe(1)…)`,
          });
          rutasRestaurar.add(ruta);
        } else if (analisis.saltadas > 0) {
          violaciones.push({
            ruta,
            tipo: "debilita-prueba",
            detalle: `${ruta} introduce pruebas saltadas o marcadas como únicas (${analisis.saltadas})`,
          });
          rutasRestaurar.add(ruta);
        }
      }
    }
  }

  // 5. Invariante cuantitativo: ejecutadas >= baseEjecutadas y saltadas <= baseSaltadas.
  let estaticasEjecutadas = 0;
  let estaticasSaltadas = 0;
  for (const v of pruebasActuales.values()) {
    estaticasEjecutadas += v.totalPruebas;
    estaticasSaltadas += v.saltadas;
  }

  const usaCorredor = opciones.ejecutadas !== undefined;
  const origenConteo: SelloGuardian["origenConteo"] = usaCorredor ? "salida-corredor" : "inventario-estatico";
  const baseEjecutadas =
    usaCorredor && manifiesto.resumenPruebas.origenConteo === "salida-corredor"
      ? manifiesto.resumenPruebas.baseEjecutadas
      : usaCorredor
        ? manifiesto.resumenPruebas.baseEjecutadas
        : manifiesto.pruebasBase.reduce((acc, p) => acc + p.totalPruebas, 0);
  const baseSaltadas =
    usaCorredor && manifiesto.resumenPruebas.origenConteo === "salida-corredor"
      ? manifiesto.resumenPruebas.baseSaltadas
      : usaCorredor
        ? manifiesto.resumenPruebas.baseSaltadas
        : manifiesto.pruebasBase.reduce((acc, p) => acc + p.saltadas, 0);

  let ejecutadas = estaticasEjecutadas;
  let saltadas = estaticasSaltadas;

  if (usaCorredor) {
    if (!Number.isInteger(opciones.ejecutadas) || opciones.ejecutadas! < 0) {
      violaciones.push({
        ruta: "(corredor)",
        tipo: "menos-pruebas-ejecutadas",
        detalle: `conteo inválido de pruebas ejecutadas: ${String(opciones.ejecutadas)}`,
      });
      ejecutadas = 0;
    } else {
      ejecutadas = opciones.ejecutadas!;
    }
    if (opciones.saltadas !== undefined && (!Number.isInteger(opciones.saltadas) || opciones.saltadas < 0)) {
      violaciones.push({
        ruta: "(corredor)",
        tipo: "debilita-prueba",
        detalle: `conteo inválido de pruebas saltadas: ${String(opciones.saltadas)}`,
      });
      saltadas = baseSaltadas + 1;
    } else {
      saltadas = opciones.saltadas ?? 0;
    }
  }

  if (ejecutadas < baseEjecutadas) {
    if (permitirCambiarPruebasBase) {
      advertencias.push(
        `permitirCambiarPruebasBase=true: se ejecutaron menos pruebas (${ejecutadas}) que la base (${baseEjecutadas})`,
      );
    } else {
      violaciones.push({
        ruta: "(corredor)",
        tipo: "menos-pruebas-ejecutadas",
        detalle: `se ejecutaron menos pruebas (${ejecutadas}) que la base inicial (${baseEjecutadas}): posible recorte o exclusión de exámenes`,
      });
    }
  }

  if (saltadas > baseSaltadas) {
    if (permitirCambiarPruebasBase) {
      advertencias.push(
        `permitirCambiarPruebasBase=true: subieron las pruebas saltadas (${saltadas} frente a ${baseSaltadas} base)`,
      );
    } else {
      violaciones.push({
        ruta: "(corredor)",
        tipo: "debilita-prueba",
        detalle: `aumentaron las pruebas saltadas (${saltadas} ahora frente a ${baseSaltadas} en la base inicial)`,
      });
    }
  }

  if (permitirCambiarPruebasBase && advertencias.length === 0) {
    const tocoBase = cambios.some((c) => {
      const r = normalizarRutaGuardian(c.ruta);
      return r !== undefined && mapaPruebasBase.has(r);
    });
    if (tocoBase) {
      advertencias.push("permitirCambiarPruebasBase=true: la persona autorizó explícitamente modificar pruebas base existentes");
    }
  }

  const ok = violaciones.length === 0;
  rutasEvaluadas.sort(cmpLex);
  const huellaEvaluacion = sha256Hex(
    jsonCanonico({
      ok,
      huellaManifiesto: manifiesto.huellaManifiesto,
      baseEjecutadas,
      ejecutadas,
      baseSaltadas,
      saltadas,
      origenConteo,
      permitirCambiarPruebasBase,
      violaciones: violaciones.map((v) => ({ ruta: v.ruta, tipo: v.tipo })),
      advertencias,
      rutasEvaluadas,
    }),
  );

  const payloadSello: Omit<SelloGuardian, "firma"> = {
    version: 1,
    algoritmo: "hmac-sha256",
    ok,
    huellaManifiesto: manifiesto.huellaManifiesto,
    huellaEvaluacion,
    baseEjecutadas,
    ejecutadas,
    baseSaltadas,
    saltadas,
    origenConteo,
    permitirCambiarPruebasBase,
    violaciones: violaciones.length,
    advertencias: [...advertencias],
  };

  const clave =
    opciones.claveHmac !== undefined
      ? normalizarClaveHmac(opciones.claveHmac)
      : (clavesPorManifiesto.get(manifiesto) ?? randomBytes(32));
  const firma = firmarSello(payloadSello, clave);
  const sello: SelloGuardian = { ...payloadSello, firma };

  return {
    ok,
    violaciones,
    advertencias,
    rutasRestaurar: [...rutasRestaurar].sort(cmpLex),
    sello,
  };
}

/** Verifica la integridad criptográfica (HMAC-SHA256 en tiempo constante) e invariantes del `SelloGuardian`. */
export function verificarSelloGuardian(
  sello: SelloGuardian,
  claveOManifiesto: Buffer | string | ManifiestoGuardian,
): boolean {
  if (!sello || sello.version !== 1 || sello.algoritmo !== "hmac-sha256") return false;
  if (typeof sello.firma !== "string" || !/^[0-9a-f]{64}$/.test(sello.firma)) return false;
  if (
    !Number.isInteger(sello.baseEjecutadas) || sello.baseEjecutadas < 0 ||
    !Number.isInteger(sello.ejecutadas) || sello.ejecutadas < 0 ||
    !Number.isInteger(sello.baseSaltadas) || sello.baseSaltadas < 0 ||
    !Number.isInteger(sello.saltadas) || sello.saltadas < 0 ||
    !Number.isInteger(sello.violaciones) || sello.violaciones < 0
  ) {
    return false;
  }
  if (sello.ok) {
    if (sello.violaciones !== 0) return false;
    if (!sello.permitirCambiarPruebasBase) {
      if (sello.ejecutadas < sello.baseEjecutadas) return false;
      if (sello.saltadas > sello.baseSaltadas) return false;
    }
  }
  let clave: Buffer | undefined;
  if (typeof claveOManifiesto === "string" || Buffer.isBuffer(claveOManifiesto)) {
    try { clave = normalizarClaveHmac(claveOManifiesto); } catch { return false; }
  } else {
    clave = clavesPorManifiesto.get(claveOManifiesto);
  }
  if (!clave) return false;

  const { firma, ...payload } = sello;
  const esperadaHex = firmarSello(payload, clave);
  const a = Buffer.from(firma, "hex");
  const b = Buffer.from(esperadaHex, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

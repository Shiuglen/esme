// Sonda Rápida `revert-hunk` de eficacia de pruebas (clean-room inspirado en QwenLM/qwen-code, Apache-2.0):
// Parsea los hunks de código de un unified diff (filtrando pruebas/docs/binarios y rechazando path traversal, rutas absolutas y symlinks),
// aplica cada hunk en reversa dentro de una copia efímera bajo `/tmp` (jamás muta la carpeta fuente) y ejecuta la suite dentro de
// `AislamientoBwrap`. Clasifica fail-closed cada hunk en `cubierto` | `sin-cobertura` | `no-aplicable` | `error-aislamiento`.
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, realpath, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";
import { borrarDirectorio, crearCopiaDeMedicion } from "./copias.js";
import { diferenciaHuellas, huellaCarpeta } from "./huella.js";

export type MotivoHunkIgnorado = "binario" | "prueba" | "documentacion";

export type HunkDiff = {
  readonly id: string;
  readonly archivo: string;
  readonly archivoAnterior: string;
  readonly nuevoArchivo: boolean;
  readonly archivoEliminado: boolean;
  readonly cabecera: string;
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly lineas: readonly string[];
  readonly parcheUnificado: string;
};

export type HunkIgnorado = {
  readonly archivo: string;
  readonly cabecera: string;
  readonly motivo: MotivoHunkIgnorado;
};

export type ResultadoParseoDiffHunks = {
  readonly hunks: readonly HunkDiff[];
  readonly ignorados: readonly HunkIgnorado[];
};

export type EstadoHunkSonda = "cubierto" | "sin-cobertura" | "no-aplicable" | "error-aislamiento";

export type ResultadoHunkSonda = {
  readonly id: string;
  readonly archivo: string;
  readonly cabecera: string;
  readonly oldStart: number;
  readonly newStart: number;
  readonly estado: EstadoHunkSonda;
  readonly ms: number;
  readonly codigo: number | null;
  readonly detalle?: string;
};

export type OpcionesSondaHunks = {
  /** Carpeta del repositorio/proyecto con el cambio ya aplicado (solo se LEE; jamás se muta). */
  readonly carpeta: string;
  /** Unified diff del cambio a sondear (ej. salida de `git diff`). */
  readonly diff: string;
  /** Orden shell de comprobación de pruebas (ej. `node --test`, `./node_modules/.bin/vitest run ...`). */
  readonly orden: string;
  /** Carpeta raíz para copias efímeras (por defecto `/tmp/esme-sonda-hunk`). Jamás puede estar dentro de `carpeta`. */
  readonly raizTemporal?: string;
  /** Plazo por ejecución en milisegundos (por defecto 30_000). */
  readonly plazoMs?: number;
  /** Aislamiento a usar (por defecto `new AislamientoBwrap()`). */
  readonly aislamiento?: Aislamiento;
  /** Variables de entorno adicionales seguras para las pruebas. */
  readonly entorno?: Readonly<Record<string, string>>;
  /** Señal de cancelación. */
  readonly senal?: AbortSignal;
};

export type ResultadoSondaHunks = {
  readonly version: 1;
  readonly carpeta: string;
  readonly carpetaIntacta: boolean;
  readonly basePaso: boolean;
  readonly aislamiento: {
    readonly aislado: boolean;
    readonly nombre: string;
    readonly version?: string;
    readonly motivo?: string;
  };
  readonly orden: string;
  readonly hunksTotales: number;
  readonly hunksCubiertos: number;
  readonly hunksSinCobertura: number;
  readonly hunksNoAplicables: number;
  readonly hunksErrorAislamiento: number;
  readonly hunksIgnorados: readonly HunkIgnorado[];
  readonly tasaCobertura: number | null;
  readonly resultados: readonly ResultadoHunkSonda[];
  readonly msTotal: number;
  readonly selloSha256: string;
};

const RE_PRUEBA_HUNK =
  /(?:^|\/)(?:tests?|pruebas?|__tests__|spec|specs)\/|(?:\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:py|go|rs)$|(?:^|\/)test_[^/]+\.py$)/i;

const EXT_DOC_O_ASSET = new Set([
  ".md", ".mdx", ".txt", ".rst", ".adoc", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico",
  ".woff", ".woff2", ".ttf", ".eot", ".lock", ".map",
]);

const BASENAME_DOC_O_LOCK = new Set([
  "license", "license.md", "license.txt", "licence", "copying", "readme", "changelog", "notice",
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "cargo.lock", "poetry.lock", "uv.lock",
]);

const HOGAR_VACIO_SONDA = "/tmp/esme-sonda-hunk-home";
const PLAZO_SONDA_POR_DEFECTO_MS = 30_000;
const MAX_BYTES_ARCHIVO_SONDA = 4 * 1024 * 1024;

const estaDentroDe = (padre: string, hijo: string): boolean => {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
};

async function realConAncestro(ruta: string): Promise<string> {
  let actual = path.resolve(ruta);
  const cola: string[] = [];
  for (;;) {
    try {
      const real = await realpath(actual);
      return cola.length === 0 ? real : path.join(real, ...cola.reverse());
    } catch {
      const padre = path.dirname(actual);
      if (padre === actual) return path.resolve(ruta);
      cola.push(path.basename(actual));
      actual = padre;
    }
  }
}

/** Desescapa una ruta entrecomillada de `git diff` (ej. `"a/foo bar.ts"`). */
function desescaparRutaGit(cruda: string): string {
  const s = cruda.trim();
  if (s.startsWith("\"") && s.endsWith("\"") && s.length >= 2) {
    const interno = s.slice(1, -1);
    const bytes: number[] = [];
    for (let i = 0; i < interno.length; i++) {
      const ch = interno[i]!;
      if (ch === "\\" && i + 1 < interno.length) {
        const sig = interno[i + 1]!;
        if (sig === "n") { bytes.push(0x0a); i++; continue; }
        if (sig === "t") { bytes.push(0x09); i++; continue; }
        if (sig === "r") { bytes.push(0x0d); i++; continue; }
        if (sig === "\\" || sig === "\"") { bytes.push(sig.charCodeAt(0)); i++; continue; }
        if (/^[0-7]{3}/.test(interno.slice(i + 1, i + 4))) {
          bytes.push(Number.parseInt(interno.slice(i + 1, i + 4), 8));
          i += 3;
          continue;
        }
      }
      const enc = Buffer.from(ch, "utf8");
      for (const b of enc) bytes.push(b);
    }
    return Buffer.from(bytes).toString("utf8");
  }
  return s;
}

/** Valida estrictamente que una ruta relativa extraída de un diff no tenga traversal, prefijo absoluto, backslash ni `.git`. */
export function validarRutaDiffSegura(cruda: string): string {
  const sinTab = cruda.split("\t")[0]!.trim();
  const desescapada = desescaparRutaGit(sinTab);
  if (desescapada === "/dev/null") return "/dev/null";
  if (desescapada.includes("\0")) {
    throw new Error(`ruta de diff insegura (byte nulo): ${cruda}`);
  }
  if (desescapada.includes("\\")) {
    throw new Error(`ruta de diff insegura (barra invertida no permitida): ${desescapada}`);
  }
  const sinPrefijo = desescapada.replace(/^[ab]\//, "");
  if (!sinPrefijo) {
    throw new Error(`ruta de diff vacía: ${cruda}`);
  }
  if (sinPrefijo.startsWith("/") || /^[A-Za-z]:/.test(sinPrefijo)) {
    throw new Error(`ruta de diff absoluta prohibida: ${sinPrefijo}`);
  }
  const segmentos = sinPrefijo.split("/");
  for (const seg of segmentos) {
    if (seg === "..") {
      throw new Error(`path traversal prohibido en ruta de diff: ${sinPrefijo}`);
    }
    if (seg === ".git") {
      throw new Error(`modificación sobre .git prohibida en diff: ${sinPrefijo}`);
    }
  }
  const limpia = path.posix.normalize(sinPrefijo).replace(/^\.\//, "");
  if (!limpia || limpia === "." || limpia === ".." || limpia.startsWith("../") || limpia.startsWith("/")) {
    throw new Error(`ruta de diff normalizada insegura: ${sinPrefijo}`);
  }
  return limpia;
}

function clasificarMotivoIgnorado(archivo: string, esBinario: boolean): MotivoHunkIgnorado | null {
  if (esBinario) return "binario";
  if (RE_PRUEBA_HUNK.test(archivo)) return "prueba";
  const base = path.posix.basename(archivo).toLowerCase();
  const ext = path.posix.extname(base);
  if (BASENAME_DOC_O_LOCK.has(base) || EXT_DOC_O_ASSET.has(ext) || /^readme\b/i.test(base)) {
    return "documentacion";
  }
  return null;
}

const RE_CABECERA_HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * Parsea un unified diff en hunks individuales de código elegibles para `revert-hunk`.
 * Ignora archivos binarios, pruebas y documentación; rechaza fail-closed path traversal (`..`), rutas absolutas y `.git`.
 */
export function parsearHunksDiff(diff: string): ResultadoParseoDiffHunks {
  const lineas = diff.replace(/\r\n/g, "\n").split("\n");
  const hunks: HunkDiff[] = [];
  const ignorados: HunkIgnorado[] = [];

  let archivoAnterior = "";
  let archivoActual = "";
  let esBinario = false;
  let enArchivo = false;
  let recienDiffGit = false;
  let indiceArchivo = 0;

  let i = 0;
  while (i < lineas.length) {
    const linea = lineas[i]!;

    if (linea.startsWith("diff --git ")) {
      enArchivo = true;
      esBinario = false;
      recienDiffGit = true;
      archivoAnterior = "";
      archivoActual = "";
      indiceArchivo = 0;
      // Extraer rutas de `diff --git a/... b/...` para validar seguridad incluso si faltan --- / +++
      const resto = linea.slice("diff --git ".length).trim();
      const mGit = /^("[^"]+"|\S+)\s+("[^"]+"|\S+)$/.exec(resto);
      if (mGit) {
        archivoAnterior = validarRutaDiffSegura(mGit[1]!);
        archivoActual = validarRutaDiffSegura(mGit[2]!);
      }
      i++;
      continue;
    }

    if (linea.startsWith("--- ")) {
      enArchivo = true;
      esBinario = false;
      if (!recienDiffGit) {
        archivoActual = "";
        indiceArchivo = 0;
      }
      recienDiffGit = false;
      archivoAnterior = validarRutaDiffSegura(linea.slice(4));
      i++;
      continue;
    }

    if (linea.startsWith("+++ ")) {
      enArchivo = true;
      recienDiffGit = false;
      archivoActual = validarRutaDiffSegura(linea.slice(4));
      i++;
      continue;
    }

    if (enArchivo && (linea === "GIT binary patch" || /^Binary files .+ and .+ differ$/.test(linea))) {
      esBinario = true;
      recienDiffGit = false;
      const objetivo = archivoActual && archivoActual !== "/dev/null" ? archivoActual : archivoAnterior;
      if (objetivo && objetivo !== "/dev/null") {
        ignorados.push({ archivo: objetivo, cabecera: "(binario)", motivo: "binario" });
      }
      i++;
      continue;
    }

    const mHunk = RE_CABECERA_HUNK.exec(linea);
    if (mHunk) {
      const oldStart = Number(mHunk[1]);
      const oldCount = mHunk[2] !== undefined ? Number(mHunk[2]) : 1;
      const newStart = Number(mHunk[3]);
      const newCount = mHunk[4] !== undefined ? Number(mHunk[4]) : 1;

      const nuevoArchivo = archivoAnterior === "/dev/null";
      const archivoEliminado = archivoActual === "/dev/null";
      const objetivo = !archivoEliminado && archivoActual ? archivoActual : archivoAnterior;
      if (!objetivo || objetivo === "/dev/null") {
        throw new Error(`hunk sin ruta de archivo válida en cabecera: ${linea}`);
      }

      const cuerpo: string[] = [];
      let vistasOld = 0;
      let vistasNew = 0;
      i++;
      while (i < lineas.length) {
        const l = lineas[i]!;
        if (
          l.startsWith("diff --git ") ||
          RE_CABECERA_HUNK.test(l) ||
          (l.startsWith("--- ") && vistasOld >= oldCount && vistasNew >= newCount)
        ) {
          break;
        }
        if (l.startsWith(" ")) {
          if (vistasOld >= oldCount && vistasNew >= newCount) break;
          cuerpo.push(l);
          vistasOld++;
          vistasNew++;
          i++;
        } else if (l.startsWith("-")) {
          if (vistasOld >= oldCount) break;
          cuerpo.push(l);
          vistasOld++;
          i++;
        } else if (l.startsWith("+")) {
          if (vistasNew >= newCount) break;
          cuerpo.push(l);
          vistasNew++;
          i++;
        } else if (l.startsWith("\\ No newline at end of file")) {
          cuerpo.push(l);
          i++;
        } else if (l === "" && vistasOld >= oldCount && vistasNew >= newCount) {
          i++;
          break;
        } else if (l === "" && (vistasOld < oldCount || vistasNew < newCount)) {
          // Línea de contexto vacía sin espacio inicial (algunos generadores recortan trailing spaces)
          cuerpo.push(" ");
          vistasOld++;
          vistasNew++;
          i++;
        } else {
          break;
        }
      }

      const motivoIgnorado = clasificarMotivoIgnorado(objetivo, esBinario);
      if (motivoIgnorado) {
        ignorados.push({ archivo: objetivo, cabecera: linea, motivo: motivoIgnorado });
        continue;
      }

      indiceArchivo++;
      const cabeceraAnterior = nuevoArchivo ? "--- /dev/null" : `--- a/${archivoAnterior || objetivo}`;
      const cabeceraActual = archivoEliminado ? "+++ /dev/null" : `+++ b/${objetivo}`;
      const parcheUnificado = [cabeceraAnterior, cabeceraActual, linea, ...cuerpo, ""].join("\n");
      const huella = createHash("sha256").update(parcheUnificado).digest("hex").slice(0, 8);
      hunks.push({
        id: `H${hunks.length + 1}:${objetivo}#${indiceArchivo}:${huella}`,
        archivo: objetivo,
        archivoAnterior: archivoAnterior || objetivo,
        nuevoArchivo,
        archivoEliminado,
        cabecera: linea,
        oldStart,
        oldCount,
        newStart,
        newCount,
        lineas: cuerpo,
        parcheUnificado,
      });
      continue;
    }

    i++;
  }

  return { hunks, ignorados };
}

/** Verifica paso a paso que ninguna componente del camino relativo dentro de `raizReal` sea un symlink ni escape la raíz. */
async function validarRutaSinSymlinkEnCarpeta(raizReal: string, archivoRel: string, permitirAusente: boolean): Promise<string> {
  const limpia = validarRutaDiffSegura(archivoRel);
  if (limpia === "/dev/null") throw new Error("ruta inválida /dev/null");
  const partes = limpia.split("/");
  let actual = raizReal;
  for (let idx = 0; idx < partes.length; idx++) {
    actual = path.join(actual, partes[idx]!);
    const st = await lstat(actual).catch(() => null);
    if (!st) {
      if (permitirAusente) continue;
      throw new Error(`archivo del hunk no existe en carpeta: ${limpia}`);
    }
    if (st.isSymbolicLink()) {
      throw new Error(`enlace simbólico prohibido en ruta de hunk: ${limpia}`);
    }
    if (idx < partes.length - 1 && !st.isDirectory()) {
      throw new Error(`componente padre no es directorio en ruta de hunk: ${limpia}`);
    }
  }
  const realFinal = await realConAncestro(actual);
  if (!estaDentroDe(raizReal, realFinal)) {
    throw new Error(`la ruta del hunk escapa de la carpeta base: ${limpia}`);
  }
  return actual;
}

/**
 * Aplica exactamente UN hunk en reversa sobre el contenido actual (post-diff) de un archivo.
 * Falla cerrado (`ok: false`) si el contenido actual no coincide exactamente con las líneas esperadas del hunk.
 */
export function aplicarHunkEnReversa(
  contenidoActual: string | null,
  hunk: HunkDiff,
): { readonly ok: true; readonly contenido: string | null } | { readonly ok: false; readonly motivo: string } {
  // Caso 1: archivo creado por el diff (`--- /dev/null`) y hunk completo desde línea 1
  if (hunk.archivoEliminado) {
    if (contenidoActual !== null) {
      return { ok: false, motivo: `se esperaba archivo eliminado (${hunk.archivo}), pero existe en disco` };
    }
    const lineasRestauradas: string[] = [];
    let sinSaltoFinal = false;
    for (let idx = 0; idx < hunk.lineas.length; idx++) {
      const l = hunk.lineas[idx]!;
      if (l.startsWith("-")) {
        lineasRestauradas.push(l.slice(1));
      } else if (l.startsWith("\\ No newline at end of file")) {
        sinSaltoFinal = true;
      }
    }
    const texto = lineasRestauradas.join("\n") + (lineasRestauradas.length > 0 && !sinSaltoFinal ? "\n" : "");
    return { ok: true, contenido: texto };
  }

  if (contenidoActual === null) {
    return { ok: false, motivo: `el archivo ${hunk.archivo} no existe en la copia` };
  }

  const teniaCrlf = contenidoActual.includes("\r\n");
  const normalizado = teniaCrlf ? contenidoActual.replace(/\r\n/g, "\n") : contenidoActual;
  const teniaSaltoFinal = normalizado.endsWith("\n");
  const lineasArchivo = normalizado === ""
    ? []
    : teniaSaltoFinal
    ? normalizado.slice(0, -1).split("\n")
    : normalizado.split("\n");

  const esperadasPost: string[] = [];
  const reemplazoPre: string[] = [];
  let preSinSaltoFinal = false;
  let postSinSaltoFinal = false;
  let ultimaMarca: " " | "+" | "-" | "" = "";

  for (const l of hunk.lineas) {
    if (l.startsWith(" ")) {
      esperadasPost.push(l.slice(1));
      reemplazoPre.push(l.slice(1));
      ultimaMarca = " ";
    } else if (l.startsWith("+")) {
      esperadasPost.push(l.slice(1));
      ultimaMarca = "+";
    } else if (l.startsWith("-")) {
      reemplazoPre.push(l.slice(1));
      ultimaMarca = "-";
    } else if (l.startsWith("\\ No newline at end of file")) {
      if (ultimaMarca === "-") preSinSaltoFinal = true;
      else if (ultimaMarca === "+") postSinSaltoFinal = true;
      else if (ultimaMarca === " ") {
        preSinSaltoFinal = true;
        postSinSaltoFinal = true;
      }
    }
  }

  // Índice 0-based en el archivo actual (post-diff)
  const indiceInicio = hunk.newCount === 0
    ? Math.max(0, hunk.newStart)
    : Math.max(0, hunk.newStart - 1);

  if (indiceInicio > lineasArchivo.length || indiceInicio + esperadasPost.length > lineasArchivo.length) {
    return {
      ok: false,
      motivo: `el hunk ${hunk.cabecera} cae fuera del rango del archivo ${hunk.archivo} (${lineasArchivo.length} líneas)`,
    };
  }

  for (let k = 0; k < esperadasPost.length; k++) {
    if (lineasArchivo[indiceInicio + k] !== esperadasPost[k]) {
      return {
        ok: false,
        motivo: `desajuste de contenido en ${hunk.archivo}:${indiceInicio + k + 1} al revertir ${hunk.cabecera}`,
      };
    }
  }

  // Si era un archivo nuevo completo y al revertir desaparecen todas las líneas → eliminar el archivo en la copia
  if (hunk.nuevoArchivo && indiceInicio === 0 && esperadasPost.length === lineasArchivo.length && reemplazoPre.length === 0) {
    return { ok: true, contenido: null };
  }

  const nuevasLineas = [
    ...lineasArchivo.slice(0, indiceInicio),
    ...reemplazoPre,
    ...lineasArchivo.slice(indiceInicio + esperadasPost.length),
  ];

  const tocaFinalArchivo = indiceInicio + esperadasPost.length === lineasArchivo.length;
  let saltoFinal = teniaSaltoFinal;
  if (tocaFinalArchivo) {
    if (preSinSaltoFinal) saltoFinal = false;
    else if (postSinSaltoFinal && !preSinSaltoFinal) saltoFinal = true;
  }

  const unido = nuevasLineas.length === 0
    ? ""
    : nuevasLineas.join("\n") + (saltoFinal ? "\n" : "");
  return { ok: true, contenido: teniaCrlf ? unido.replace(/\n/g, "\r\n") : unido };
}

async function leerArchivoSinSymlink(rutaAbs: string): Promise<string> {
  const fh = await open(rutaAbs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(`no es archivo regular: ${rutaAbs}`);
    if (st.size > MAX_BYTES_ARCHIVO_SONDA) {
      throw new Error(`archivo excede límite seguro (${MAX_BYTES_ARCHIVO_SONDA} bytes): ${rutaAbs}`);
    }
    return await fh.readFile({ encoding: "utf8" });
  } finally {
    await fh.close();
  }
}

function esErrorDeAislamientoOEntorno(r: {
  readonly aislado: boolean;
  readonly noEjecutada?: string;
  readonly vencio: boolean;
  readonly abortado: boolean;
  readonly senal: string | null;
  readonly codigo: number | null;
  readonly salida: string;
}): string | null {
  if (!r.aislado) return r.noEjecutada ?? "la comprobación no se ejecutó dentro de AislamientoBwrap";
  if (r.noEjecutada) return r.noEjecutada;
  if (r.abortado) return "ejecución abortada por señal externa";
  if (r.vencio) return "plazo vencido durante la comprobación en bwrap";
  if (r.senal !== null) return `proceso terminado por señal ${r.senal}`;
  if (r.codigo === null) return "proceso finalizó sin código de salida";
  if (r.codigo === 126 || r.codigo === 127) {
    return `orden de pruebas no ejecutable o no encontrada (código ${r.codigo})`;
  }
  if (r.codigo >= 128) {
    return `proceso abortado por señal del sistema (código ${r.codigo})`;
  }
  if (/^bwrap:/m.test(r.salida)) {
    return `fallo interno de bubblewrap: ${r.salida.slice(0, 200)}`;
  }
  return null;
}

function calcularSelloSonda(res: Omit<ResultadoSondaHunks, "selloSha256" | "msTotal">): string {
  return createHash("sha256")
    .update(
      jsonCanonico({
        version: res.version,
        carpeta: res.carpeta,
        carpetaIntacta: res.carpetaIntacta,
        basePaso: res.basePaso,
        aislamiento: res.aislamiento,
        orden: res.orden,
        hunksTotales: res.hunksTotales,
        hunksCubiertos: res.hunksCubiertos,
        hunksSinCobertura: res.hunksSinCobertura,
        hunksNoAplicables: res.hunksNoAplicables,
        hunksErrorAislamiento: res.hunksErrorAislamiento,
        tasaCobertura: res.tasaCobertura,
        hunksIgnorados: res.hunksIgnorados,
        resultados: res.resultados.map((r) => ({
          id: r.id,
          archivo: r.archivo,
          cabecera: r.cabecera,
          oldStart: r.oldStart,
          newStart: r.newStart,
          estado: r.estado,
          codigo: r.codigo,
        })),
      }),
    )
    .digest("hex");
}

/** Verifica criptográficamente el sello SHA-256 de un `ResultadoSondaHunks`. */
export function verificarSelloSondaHunks(res: ResultadoSondaHunks): { readonly valido: boolean; readonly motivo?: string } {
  const { selloSha256, msTotal: _ms, ...resto } = res;
  const esperado = calcularSelloSonda(resto);
  if (esperado !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del informe de sonda de hunks no coincide" };
  }
  return { valido: true };
}

/**
 * Ejecuta la sonda rápida `revert-hunk` sobre los hunks de código de un diff unificado.
 * - Rechaza fail-closed path traversal (`..`), rutas absolutas, `.git` y enlaces simbólicos.
 * - Nunca muta la carpeta fuente (verifica integridad con `huellaCarpeta` antes y después).
 * - Crea una copia efímera bajo `/tmp` por cada hunk y corre la suite dentro de `AislamientoBwrap`.
 * - Nunca marca `cubierto` si el entorno o aislamiento fallan (`error-aislamiento`).
 */
export async function sondearHunksDiff(o: OpcionesSondaHunks): Promise<ResultadoSondaHunks> {
  const t0 = Date.now();
  if (!o.orden.trim()) throw new Error("la orden de pruebas no puede estar vacía");

  const carpeta = path.resolve(o.carpeta);
  const stCarpeta = await stat(carpeta).catch(() => null);
  if (!stCarpeta?.isDirectory()) throw new Error(`no existe la carpeta: ${o.carpeta}`);
  const raizReal = await realpath(carpeta);

  const raizTemporal = path.resolve(o.raizTemporal ?? path.join(tmpdir(), "esme-sonda-hunk"));
  const realTemp = await realConAncestro(raizTemporal);
  if (estaDentroDe(carpeta, raizTemporal) || estaDentroDe(raizReal, realTemp)) {
    throw new Error("la carpeta temporal de copias no puede estar dentro de la carpeta fuente");
  }

  // 1. Parsear y validar seguridad del diff (fail-closed contra path traversal, absolutos y .git)
  const { hunks, ignorados } = parsearHunksDiff(o.diff);

  // 2. Verificar que ningún hunk elegible apunte a un symlink ni escape de la carpeta fuente
  for (const h of hunks) {
    await validarRutaSinSymlinkEnCarpeta(raizReal, h.archivo, h.archivoEliminado);
  }

  const plazoMs = o.plazoMs ?? PLAZO_SONDA_POR_DEFECTO_MS;
  const aislamiento = o.aislamiento ?? new AislamientoBwrap();
  const estadoDisp = await aislamiento.disponible();
  const huellaAntes = await huellaCarpeta(raizReal);

  const dependenciasReales: string[] = [];
  for (const d of DIRECTORIOS_DEPENDENCIAS) {
    const r = await realpath(path.join(raizReal, d)).catch(() => undefined);
    if (r) dependenciasReales.push(r);
  }

  const ejecutarEnCopia = async (proyectoCopia: string) => {
    const hogar = {
      HOME: HOGAR_VACIO_SONDA,
      XDG_CACHE_HOME: `${HOGAR_VACIO_SONDA}/.cache`,
      XDG_CONFIG_HOME: `${HOGAR_VACIO_SONDA}/.config`,
      npm_config_cache: `${HOGAR_VACIO_SONDA}/.npm`,
    };
    const preparar = `mkdir -p ${HOGAR_VACIO_SONDA}/.cache ${HOGAR_VACIO_SONDA}/.config ${HOGAR_VACIO_SONDA}/.npm; `;
    return aislamiento.ejecutar(`${preparar}${o.orden}`, "escritura-en-copia", {
      carpeta: proyectoCopia,
      red: false,
      plazoMs,
      home: process.env["HOME"] ?? homedir(),
      soloLectura: dependenciasReales,
      ...(o.senal ? { senal: o.senal } : {}),
      entornoExtra: {
        TMPDIR: "/tmp",
        CI: "1",
        NO_COLOR: "1",
        FORCE_COLOR: "0",
        PYTHONDONTWRITEBYTECODE: "1",
        npm_config_update_notifier: "false",
        npm_config_audit: "false",
        npm_config_fund: "false",
        ...hogar,
        ...(o.entorno ?? {}),
      },
    });
  };

  await mkdir(raizTemporal, { recursive: true });
  const sesionTmp = await mkdtemp(path.join(raizTemporal, "sonda-"));
  const resultados: ResultadoHunkSonda[] = [];
  let basePaso = false;

  try {
    // Si bwrap no está disponible, falla cerrado: JAMÁS ejecutar fuera de jaula ni marcar cubierto.
    if (!estadoDisp.disponible) {
      for (const h of hunks) {
        resultados.push({
          id: h.id,
          archivo: h.archivo,
          cabecera: h.cabecera,
          oldStart: h.oldStart,
          newStart: h.newStart,
          estado: "error-aislamiento",
          ms: 0,
          codigo: null,
          detalle: `aislamiento no disponible: ${estadoDisp.motivo ?? "desconocido"}`,
        });
      }
    } else if (hunks.length === 0) {
      basePaso = true;
    } else {
      // Comprobar primero que la suite base pasa en copia aislada dentro de bwrap
      const copiaBase = await crearCopiaDeMedicion(raizReal, sesionTmp, 0);
      let errorAislamientoBase: string | null = null;
      let detalleBaseFallo = "";
      try {
        const resBase = await ejecutarEnCopia(copiaBase.proyecto);
        errorAislamientoBase = esErrorDeAislamientoOEntorno(resBase);
        if (errorAislamientoBase === null && resBase.codigo === 0) {
          basePaso = true;
        } else if (errorAislamientoBase === null) {
          detalleBaseFallo = `la suite base falló con código ${resBase.codigo} antes de revertir hunks`;
        }
      } finally {
        await borrarDirectorio(copiaBase.raiz);
      }

      if (errorAislamientoBase !== null) {
        for (const h of hunks) {
          resultados.push({
            id: h.id,
            archivo: h.archivo,
            cabecera: h.cabecera,
            oldStart: h.oldStart,
            newStart: h.newStart,
            estado: "error-aislamiento",
            ms: 0,
            codigo: null,
            detalle: `fallo de aislamiento en comprobación base: ${errorAislamientoBase}`,
          });
        }
      } else if (!basePaso) {
        for (const h of hunks) {
          resultados.push({
            id: h.id,
            archivo: h.archivo,
            cabecera: h.cabecera,
            oldStart: h.oldStart,
            newStart: h.newStart,
            estado: "no-aplicable",
            ms: 0,
            codigo: null,
            detalle: detalleBaseFallo,
          });
        }
      } else {
        // Sondear cada hunk elegible en su propia copia efímera bajo /tmp
        for (let idx = 0; idx < hunks.length; idx++) {
          const h = hunks[idx]!;
          const th0 = Date.now();
          if (o.senal?.aborted) {
            resultados.push({
              id: h.id,
              archivo: h.archivo,
              cabecera: h.cabecera,
              oldStart: h.oldStart,
              newStart: h.newStart,
              estado: "error-aislamiento",
              ms: Date.now() - th0,
              codigo: null,
              detalle: "sonda cancelada por señal",
            });
            continue;
          }

          const copia = await crearCopiaDeMedicion(raizReal, sesionTmp, idx + 1);
          try {
            let aplicadoOk = false;
            try {
              const copiaReal = await realpath(copia.proyecto);
              const rutaDestino = await validarRutaSinSymlinkEnCarpeta(copiaReal, h.archivo, h.archivoEliminado);
              const actual = h.archivoEliminado ? null : await leerArchivoSinSymlink(rutaDestino);
              const aplicado = aplicarHunkEnReversa(actual, h);

              if (!aplicado.ok) {
                resultados.push({
                  id: h.id,
                  archivo: h.archivo,
                  cabecera: h.cabecera,
                  oldStart: h.oldStart,
                  newStart: h.newStart,
                  estado: "no-aplicable",
                  ms: Date.now() - th0,
                  codigo: null,
                  detalle: aplicado.motivo,
                });
                continue;
              }

              if (aplicado.contenido === null) {
                await rm(rutaDestino, { force: true });
              } else {
                await mkdir(path.dirname(rutaDestino), { recursive: true });
                await writeFile(rutaDestino, aplicado.contenido, "utf8");
              }
              aplicadoOk = true;
            } catch (errParche) {
              resultados.push({
                id: h.id,
                archivo: h.archivo,
                cabecera: h.cabecera,
                oldStart: h.oldStart,
                newStart: h.newStart,
                estado: "no-aplicable",
                ms: Date.now() - th0,
                codigo: null,
                detalle: (errParche as Error).message,
              });
              continue;
            }

            if (!aplicadoOk) continue;

            let r: Awaited<ReturnType<typeof ejecutarEnCopia>>;
            try {
              r = await ejecutarEnCopia(copia.proyecto);
            } catch (errAislEjec) {
              resultados.push({
                id: h.id,
                archivo: h.archivo,
                cabecera: h.cabecera,
                oldStart: h.oldStart,
                newStart: h.newStart,
                estado: "error-aislamiento",
                ms: Date.now() - th0,
                codigo: null,
                detalle: `excepción al ejecutar en aislamiento: ${(errAislEjec as Error).message}`,
              });
              continue;
            }

            const errAisl = esErrorDeAislamientoOEntorno(r);
            if (errAisl !== null) {
              resultados.push({
                id: h.id,
                archivo: h.archivo,
                cabecera: h.cabecera,
                oldStart: h.oldStart,
                newStart: h.newStart,
                estado: "error-aislamiento",
                ms: Date.now() - th0,
                codigo: r.codigo,
                detalle: errAisl,
              });
            } else if (r.codigo === 0) {
              resultados.push({
                id: h.id,
                archivo: h.archivo,
                cabecera: h.cabecera,
                oldStart: h.oldStart,
                newStart: h.newStart,
                estado: "sin-cobertura",
                ms: Date.now() - th0,
                codigo: 0,
                detalle: "la suite permaneció en verde tras revertir el hunk: cambio sin cobertura efectiva",
              });
            } else {
              resultados.push({
                id: h.id,
                archivo: h.archivo,
                cabecera: h.cabecera,
                oldStart: h.oldStart,
                newStart: h.newStart,
                estado: "cubierto",
                ms: Date.now() - th0,
                codigo: r.codigo,
              });
            }
          } finally {
            await borrarDirectorio(copia.raiz);
          }
        }
      }
    }
  } finally {
    await borrarDirectorio(sesionTmp);
  }

  const huellaDespues = await huellaCarpeta(raizReal);
  const carpetaIntacta = diferenciaHuellas(huellaAntes, huellaDespues).length === 0;

  const hunksCubiertos = resultados.filter((r) => r.estado === "cubierto").length;
  const hunksSinCobertura = resultados.filter((r) => r.estado === "sin-cobertura").length;
  const hunksNoAplicables = resultados.filter((r) => r.estado === "no-aplicable").length;
  const hunksErrorAislamiento = resultados.filter((r) => r.estado === "error-aislamiento").length;
  const evaluados = hunksCubiertos + hunksSinCobertura;

  const cuerpoBase: Omit<ResultadoSondaHunks, "selloSha256" | "msTotal"> = {
    version: 1,
    carpeta: raizReal,
    carpetaIntacta,
    basePaso,
    aislamiento: {
      aislado: estadoDisp.disponible,
      nombre: estadoDisp.nombre,
      ...(estadoDisp.version ? { version: estadoDisp.version } : {}),
      ...(estadoDisp.motivo ? { motivo: estadoDisp.motivo } : {}),
    },
    orden: o.orden,
    hunksTotales: hunks.length,
    hunksCubiertos,
    hunksSinCobertura,
    hunksNoAplicables,
    hunksErrorAislamiento,
    hunksIgnorados: ignorados,
    tasaCobertura: evaluados > 0 ? hunksCubiertos / evaluados : null,
    resultados,
  };

  return {
    ...cuerpoBase,
    msTotal: Date.now() - t0,
    selloSha256: calcularSelloSonda(cuerpoBase),
  };
}

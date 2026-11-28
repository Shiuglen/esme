// Verificación determinista de citas (patrón BriefCheck + resolve-anchors + check-coverage, 0 tokens de IA):
// antes de pasar las objeciones del lector a la autora o de sellarlas en el recibo, comprueba en disco que cada archivo existe,
// re-ancla citas desplazadas por snippet único (anti-alucinación) y exige prueba objetiva de que el lector realmente leyó los
// archivos del diff antes de emitir un visto bueno.
import { constants as fsConstants } from "node:fs";
import { lstat, open, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { ObjecionLector } from "./respuestas.js";

export type EstadoCita = "verificada-en-diff" | "verificada-en-carpeta" | "linea-fuera-de-rango" | "archivo-inexistente";

export type CitaVerificada<T extends ObjecionLector = ObjecionLector> = {
  readonly objecion: T;
  readonly estado: EstadoCita;
  readonly motivo?: string;
  readonly totalLineas?: number;
};

export type ResultadoVerificacionCitas<T extends ObjecionLector = ObjecionLector> = {
  readonly validas: readonly T[];
  readonly descartadas: readonly CitaVerificada<T>[];
  readonly detalle: readonly CitaVerificada<T>[];
};

const norm = (p: string): string => p.replace(/\\/g, "/").replace(/^\.\//, "");

/** Extrae las rutas de archivo mencionadas en un diff unificado (`+++ b/...` o `--- a/...`). */
export function archivosEnDiff(diff: string): Set<string> {
  const rutas = new Set<string>();
  for (const linea of diff.split("\n")) {
    if (linea.startsWith("+++ ") || linea.startsWith("--- ")) {
      const cruda = linea.slice(4).split("\t")[0]!.trim();
      if (cruda === "/dev/null") continue;
      rutas.add(norm(cruda.replace(/^[ab]\//, "")));
    }
  }
  return rutas;
}

/** Comprueba cada objeción contra la carpeta (copia con el cambio puesto) y el diff, sin gastar IA. */
export async function verificarCitasObjeciones<T extends ObjecionLector>(o: {
  readonly objeciones: readonly T[];
  readonly carpeta: string;
  readonly diff?: string;
}): Promise<ResultadoVerificacionCitas<T>> {
  const raiz = path.resolve(o.carpeta);
  const enDiff = o.diff ? archivosEnDiff(o.diff) : new Set<string>();
  const cacheLineas = new Map<string, number | null>();

  const contarLineas = async (archivoRel: string): Promise<number | null> => {
    const key = norm(archivoRel);
    if (cacheLineas.has(key)) return cacheLineas.get(key)!;
    if (!key || path.isAbsolute(key)) { cacheLineas.set(key, null); return null; }
    const abs = path.resolve(raiz, key);
    const rel = path.relative(raiz, abs);
    if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) { cacheLineas.set(key, null); return null; }
    try {
      const txt = await readFile(abs, "utf8");
      const n = txt.length === 0 ? 0 : txt.split("\n").length;
      cacheLineas.set(key, n);
      return n;
    } catch {
      cacheLineas.set(key, null);
      return null;
    }
  };

  const validas: T[] = [];
  const descartadas: CitaVerificada<T>[] = [];
  const detalle: CitaVerificada<T>[] = [];

  for (const obj of o.objeciones) {
    const rel = norm(obj.archivo);
    const n = await contarLineas(rel);
    if (n === null) {
      const item: CitaVerificada<T> = { objecion: obj, estado: "archivo-inexistente", motivo: `el archivo ${obj.archivo} no existe en la copia` };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }
    if (!Number.isInteger(obj.linea) || obj.linea < 1 || obj.linea > Math.max(1, n)) {
      const item: CitaVerificada<T> = { objecion: obj, estado: "linea-fuera-de-rango", totalLineas: n, motivo: `la línea ${obj.linea} está fuera de ${obj.archivo} (${n} líneas)` };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }
    const estado: EstadoCita = enDiff.has(rel) ? "verificada-en-diff" : "verificada-en-carpeta";
    const item: CitaVerificada<T> = { objecion: obj, estado, totalLineas: n };
    validas.push(obj);
    detalle.push(item);
  }

  return { validas, descartadas, detalle };
}

// =====================================================================================================================
// 2. Re-anclaje determinista por snippet (`resolve-anchors`)
// =====================================================================================================================

export type ObjecionConFragmento = ObjecionLector & {
  /** Fragmento textual exacto citado por el lector alrededor de `archivo:linea`. */
  readonly fragmento?: string;
};

export type EstadoReAnclaje =
  | "anclada-exacta"
  | "re-anclada"
  | "sin-fragmento-verificada"
  | "fragmento-ambiguo"
  | "fragmento-inexistente"
  | "linea-fuera-de-rango"
  | "archivo-inexistente";

export type CitaReAnclada<T extends ObjecionConFragmento = ObjecionConFragmento> = {
  readonly objecion: T;
  readonly lineaOriginal: number;
  readonly lineaFinal: number;
  readonly desplazamiento: number;
  readonly reAnclada: boolean;
  readonly estado: EstadoReAnclaje;
  readonly enDiff: boolean;
  readonly totalLineas?: number;
  readonly coincidencias?: readonly number[];
  readonly motivo?: string;
};

export type ResultadoReAnclajeCitas<T extends ObjecionConFragmento = ObjecionConFragmento> = {
  readonly validas: readonly T[];
  readonly reAncladas: readonly CitaReAnclada<T>[];
  readonly descartadas: readonly CitaReAnclada<T>[];
  readonly detalle: readonly CitaReAnclada<T>[];
};

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const MAX_BYTES_LECTURA_CITA = 2 * 1024 * 1024;

function estaDentroDeRaiz(raizReal: string, destinoReal: string): boolean {
  const rel = path.relative(raizReal, destinoReal);
  return rel !== "" && !rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel);
}

async function leerLineasSegurasEnCarpeta(raizReal: string, archivoRel: string): Promise<readonly string[] | null> {
  const key = norm(archivoRel);
  if (!key || key.includes("\0") || path.isAbsolute(key) || /^[A-Za-z]:/.test(key)) return null;
  if (key.split("/").some((seg) => seg === "..")) return null;
  const abs = path.resolve(raizReal, key);
  if (!estaDentroDeRaiz(raizReal, abs)) return null;
  try {
    const lst = await lstat(abs);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const realAbs = await realpath(abs);
    if (!estaDentroDeRaiz(raizReal, realAbs)) return null;
    const fh = await open(realAbs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
      const st = await fh.stat();
      if (!st.isFile() || st.size > MAX_BYTES_LECTURA_CITA) return null;
      const txt = await fh.readFile({ encoding: "utf8" });
      if (txt.length === 0) return [];
      const limpio = txt.replace(/\r\n/g, "\n");
      return limpio.endsWith("\n") ? limpio.slice(0, -1).split("\n") : limpio.split("\n");
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

/**
 * Re-ancla deterministamente citas `archivo:línea` que incluyen un `fragmento` cuando la línea declarada se desplazó
 * dentro de ±`ventana` líneas (por defecto ±5).
 * - Si el snippet tiene coincidencia ÚNICA dentro de la ventana: re-ancla la línea exacta (`reAnclada: true` si cambió).
 * - Falla cerrado si el snippet es ambiguo (>1 coincidencia en la ventana), vacío o inexistente (anti-alucinación).
 */
export async function reAnclarCitasPorSnippet<T extends ObjecionConFragmento>(o: {
  readonly objeciones: readonly T[];
  readonly carpeta: string;
  readonly diff?: string;
  readonly ventana?: number;
}): Promise<ResultadoReAnclajeCitas<T>> {
  const ventana = o.ventana ?? 5;
  if (!Number.isInteger(ventana) || ventana < 0 || ventana > 50) {
    throw new RangeError(`ventana de re-anclaje inválida (debe ser entero 0..50): ${String(ventana)}`);
  }

  const raizReal = await realpath(path.resolve(o.carpeta));
  const enDiff = o.diff ? archivosEnDiff(o.diff) : new Set<string>();
  const cacheArchivos = new Map<string, readonly string[] | null>();

  const obtenerLineas = async (archivoRel: string): Promise<readonly string[] | null> => {
    const k = norm(archivoRel);
    if (cacheArchivos.has(k)) return cacheArchivos.get(k)!;
    const res = await leerLineasSegurasEnCarpeta(raizReal, k);
    cacheArchivos.set(k, res);
    return res;
  };

  const validas: T[] = [];
  const reAncladas: CitaReAnclada<T>[] = [];
  const descartadas: CitaReAnclada<T>[] = [];
  const detalle: CitaReAnclada<T>[] = [];

  for (const obj of o.objeciones) {
    const rel = norm(obj.archivo);
    const estaEnDiff = enDiff.has(rel);
    const lineas = await obtenerLineas(rel);

    if (lineas === null) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "archivo-inexistente",
        enDiff: estaEnDiff,
        motivo: `el archivo ${obj.archivo} no existe o escapa de la carpeta permitida`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    if (!Number.isInteger(obj.linea) || obj.linea < 1) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "linea-fuera-de-rango",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
        motivo: `número de línea inválido (${obj.linea}) en ${obj.archivo}`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    // Sin fragmento declarado: solo valida rango de línea (compatibilidad con citas sin snippet)
    if (obj.fragmento === undefined) {
      if (obj.linea > Math.max(1, lineas.length)) {
        const item: CitaReAnclada<T> = {
          objecion: obj,
          lineaOriginal: obj.linea,
          lineaFinal: obj.linea,
          desplazamiento: 0,
          reAnclada: false,
          estado: "linea-fuera-de-rango",
          enDiff: estaEnDiff,
          totalLineas: lineas.length,
          motivo: `la línea ${obj.linea} está fuera de ${obj.archivo} (${lineas.length} líneas)`,
        };
        descartadas.push(item);
        detalle.push(item);
        continue;
      }
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "sin-fragmento-verificada",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
      };
      validas.push(obj);
      detalle.push(item);
      continue;
    }

    const fragNormalizado = obj.fragmento.replace(/\r\n/g, "\n").trim();
    if (!fragNormalizado) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "fragmento-inexistente",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
        motivo: `el fragmento citado para ${obj.archivo}:${obj.linea} está vacío`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    const fragLineas = fragNormalizado.split("\n").map((l) => l.trim());
    const desde = Math.max(1, obj.linea - ventana);
    const hasta = Math.min(lineas.length - fragLineas.length + 1, obj.linea + ventana);

    if (obj.linea - ventana > lineas.length || lineas.length === 0) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "linea-fuera-de-rango",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
        motivo: `la línea ${obj.linea} (±${ventana}) queda fuera de ${obj.archivo} (${lineas.length} líneas)`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    const coincidencias: number[] = [];
    for (let lineaCandidata = desde; lineaCandidata <= hasta; lineaCandidata++) {
      let coincide = true;
      for (let k = 0; k < fragLineas.length; k++) {
        const aguja = fragLineas[k]!;
        const pajar = lineas[lineaCandidata - 1 + k]!;
        const sigChars = aguja.replace(/\s+/g, "").length;
        if (aguja === "") {
          if (pajar.trim() !== "") { coincide = false; break; }
        } else if (sigChars < 4) {
          // Fragmentos muy cortos (<4 caracteres significativos) exigen igualdad exacta de línea (evita re-anclaje trivial tipo `"x"` en `"export"`).
          if (pajar.trim() !== aguja) { coincide = false; break; }
        } else if (!pajar.includes(aguja)) {
          coincide = false;
          break;
        }
      }
      if (coincide) coincidencias.push(lineaCandidata);
    }

    if (coincidencias.length === 0) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "fragmento-inexistente",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
        coincidencias: [],
        motivo: `el fragmento citado no aparece en ${obj.archivo} dentro de las líneas ${desde}..${Math.max(desde, hasta)}`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    if (coincidencias.length > 1) {
      const item: CitaReAnclada<T> = {
        objecion: obj,
        lineaOriginal: obj.linea,
        lineaFinal: obj.linea,
        desplazamiento: 0,
        reAnclada: false,
        estado: "fragmento-ambiguo",
        enDiff: estaEnDiff,
        totalLineas: lineas.length,
        coincidencias,
        motivo: `el fragmento es ambiguo en ${obj.archivo} (${coincidencias.length} coincidencias en líneas ${coincidencias.join(", ")})`,
      };
      descartadas.push(item);
      detalle.push(item);
      continue;
    }

    const lineaFinal = coincidencias[0]!;
    const reAnclada = lineaFinal !== obj.linea;
    const objActualizada = (reAnclada ? { ...obj, linea: lineaFinal } : obj) as T;
    const item: CitaReAnclada<T> = {
      objecion: objActualizada,
      lineaOriginal: obj.linea,
      lineaFinal,
      desplazamiento: lineaFinal - obj.linea,
      reAnclada,
      estado: reAnclada ? "re-anclada" : "anclada-exacta",
      enDiff: estaEnDiff,
      totalLineas: lineas.length,
      coincidencias,
    };
    validas.push(objActualizada);
    if (reAnclada) reAncladas.push(item);
    detalle.push(item);
  }

  return { validas, reAncladas, descartadas, detalle };
}

// =====================================================================================================================
// 3. Verificación de cobertura de lectura del lector independiente (`check-coverage`)
// =====================================================================================================================

export type EventoLecturaHerramienta = {
  readonly tipo?: string;
  readonly idLlamada?: string;
  readonly herramienta?: string;
  readonly parametros?: unknown;
  readonly ok?: boolean;
  readonly decision?: string;
  readonly respuesta?: string;
  readonly permitido?: boolean;
  readonly aprobado?: boolean;
};

export type ResultadoCoberturaLectura = {
  readonly aprobacionPermitida: boolean;
  readonly coberturaCompleta: boolean;
  readonly archivosRequeridos: readonly string[];
  readonly archivosLeidos: readonly string[];
  readonly archivosCubiertos: readonly string[];
  readonly archivosFaltantes: readonly string[];
  readonly tasaCobertura: number;
  readonly llamadasLecturaValidas: number;
  readonly llamadasDescartadasPorFallo: number;
  readonly motivo: string;
};

const HERRAMIENTAS_LECTURA_CONOCIDAS = new Set([
  "read",
  "leer",
  "read_file",
  "readfile",
  "view_file",
  "viewfile",
  "open_file",
  "openfile",
  "fs_read",
  "file_read",
  "leer_archivo",
  "leerarchivo",
]);

const CLAVES_RUTA_LECTURA = [
  "path",
  "file_path",
  "filePath",
  "ruta",
  "archivo",
  "target_file",
  "targetFile",
  "absolutePath",
  "AbsolutePath",
  "Path",
] as const;

const CLAVES_LISTA_RUTAS_LECTURA = ["paths", "files", "rutas", "archivos"] as const;

function normalizarRutaRelativaLectura(cruda: string, raizBase?: string): string | null {
  const s = cruda.trim();
  if (!s || s.includes("\0")) return null;
  if (raizBase && (path.isAbsolute(s) || /^[A-Za-z]:/.test(s))) {
    const absRaiz = path.resolve(raizBase);
    const absDest = path.resolve(s);
    const rel = path.relative(absRaiz, absDest);
    if (!rel || rel.startsWith(`..${path.sep}`) || rel === ".." || path.isAbsolute(rel)) return null;
    return norm(rel);
  }
  const slash = norm(s);
  if (slash.startsWith("/") || /^[A-Za-z]:/.test(slash)) return null;
  if (slash.split("/").some((seg) => seg === "..")) return null;
  const limpia = path.posix.normalize(slash).replace(/^\.\//, "");
  if (!limpia || limpia === "." || limpia === ".." || limpia.startsWith("../")) return null;
  return limpia;
}

function extraerRutasDeParametrosLectura(parametros: unknown, raizBase?: string): readonly string[] {
  let valor: unknown = parametros;
  if (typeof valor === "string") {
    try {
      valor = JSON.parse(valor) as unknown;
    } catch {
      return [];
    }
  }
  if (!valor || typeof valor !== "object") return [];
  const obj = valor as Record<string, unknown>;
  const rutas: string[] = [];
  for (const k of CLAVES_RUTA_LECTURA) {
    const v = obj[k];
    if (typeof v === "string") {
      const n = normalizarRutaRelativaLectura(v, raizBase);
      if (n) rutas.push(n);
    }
  }
  for (const k of CLAVES_LISTA_RUTAS_LECTURA) {
    const v = obj[k];
    if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === "string") {
          const n = normalizarRutaRelativaLectura(item, raizBase);
          if (n) rutas.push(n);
        }
      }
    }
  }
  return rutas;
}

/** Desescapa rutas entrecomilladas de `git diff` (incluyendo escapes octales UTF-8 como `\303\251`). */
function desescaparRutaGitCitas(cruda: string): string {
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

/** Extrae todos los archivos tocados en el diff (`--- a/...` y `+++ b/...`, omitiendo `/dev/null`). Falla cerrado ante rutas inseguras. */
function archivosModificadosEnDiff(diff: string): readonly string[] {
  const rutas = new Set<string>();
  for (const linea of diff.split("\n")) {
    if (linea.startsWith("+++ ") || linea.startsWith("--- ")) {
      const cruda = desescaparRutaGitCitas(linea.slice(4).split("\t")[0]!.trim());
      if (cruda === "/dev/null") continue;
      const sinPrefijo = linea.startsWith("+++ ") ? cruda.replace(/^b\//, "") : cruda.replace(/^a\//, "");
      const n = normalizarRutaRelativaLectura(sinPrefijo);
      if (!n) {
        throw new Error(`ruta inválida o insegura en diff de cobertura: ${cruda}`);
      }
      rutas.add(n);
    }
  }
  return [...rutas].sort(cmpUtf16);
}

/**
 * Exige prueba objetiva (`check-coverage`) de que el lector independiente leyó realmente los archivos modificados
 * en el diff mediante herramientas de lectura reales antes de emitir un visto bueno (bloquea aprobaciones ciegas).
 */
export function verificarCoberturaLectura(o: {
  /** Lista explícita de archivos modificados en el diff (tiene prioridad si se proporciona). */
  readonly archivosDiff?: readonly string[];
  /** Unified diff alternativo del que extraer automáticamente los archivos `+++ b/...`. */
  readonly diff?: string;
  /** Flujo de eventos (`Evento[]`) o registro de llamadas de herramientas del lector independiente. */
  readonly eventos: readonly EventoLecturaHerramienta[];
  /** Carpeta base para resolver rutas absolutas leídas por el lector. */
  readonly carpeta?: string;
  /** Lista adicional de nombres de herramienta de lectura aceptados (minúsculas). */
  readonly herramientasLecturaExtra?: readonly string[];
  /** Si es `true`, exige que cada llamada con `idLlamada` tenga además un evento `herramienta.resultado` con `ok: true`. */
  readonly exigirResultadoExitoso?: boolean;
}): ResultadoCoberturaLectura {
  if (o.archivosDiff === undefined && o.diff === undefined) {
    throw new Error("verificarCoberturaLectura requiere `archivosDiff` o `diff`");
  }
  const requeridosSet = new Set<string>();
  if (o.archivosDiff !== undefined) {
    for (const a of o.archivosDiff) {
      const n = normalizarRutaRelativaLectura(a, o.carpeta);
      if (!n) {
        throw new Error(`ruta inválida o insegura en archivosDiff: ${a}`);
      }
      requeridosSet.add(n);
    }
  } else if (o.diff !== undefined) {
    for (const a of archivosModificadosEnDiff(o.diff)) requeridosSet.add(a);
  }
  const archivosRequeridos = [...requeridosSet].sort(cmpUtf16);

  const herramientasPermitidas = new Set<string>(HERRAMIENTAS_LECTURA_CONOCIDAS);
  for (const h of o.herramientasLecturaExtra ?? []) {
    const limpio = h.trim().toLowerCase();
    if (limpio) herramientasPermitidas.add(limpio);
  }

  // Indexar resultados explícitos (`herramienta.resultado`) y denegaciones de permiso por `idLlamada`.
  const resultadosPorId = new Map<string, boolean>();
  const llamadasDenegadas = new Set<string>();
  for (const ev of o.eventos) {
    if (typeof ev.idLlamada !== "string" || !ev.idLlamada) continue;
    if (ev.tipo === "herramienta.resultado" && typeof ev.ok === "boolean") {
      resultadosPorId.set(ev.idLlamada, ev.ok);
    } else if (ev.tipo === "permiso.denegado") {
      llamadasDenegadas.add(ev.idLlamada);
    } else if (ev.tipo === "permiso.decision" || ev.tipo === "permiso.respuesta" || ev.tipo === "aprobacion-respondida") {
      const dec = ev.decision?.toLowerCase();
      const resp = ev.respuesta?.toLowerCase();
      const denegada =
        ev.permitido === false ||
        ev.aprobado === false ||
        dec === "denegar" ||
        dec === "denegado" ||
        dec === "rechazar" ||
        resp === "denegar" ||
        resp === "denegado" ||
        resp === "rechazar";
      if (denegada) llamadasDenegadas.add(ev.idLlamada);
    }
  }

  const leidosSet = new Set<string>();
  let llamadasLecturaValidas = 0;
  let llamadasDescartadasPorFallo = 0;

  for (const ev of o.eventos) {
    // Ignorar otros tipos de evento del protocolo (turno.inicio, modelo.texto, permiso.*, herramienta.resultado)
    if (ev.tipo !== undefined && ev.tipo !== "herramienta.llamada") continue;
    if (typeof ev.herramienta !== "string" || !ev.herramienta.trim()) continue;

    const nombreTool = ev.herramienta.trim().toLowerCase();
    // Soportar nombres con prefijo de servidor/namespace (ej. `fs.read_file` o `esme:read_file`)
    const baseTool = nombreTool.split(/[.:/]/).at(-1) ?? nombreTool;
    if (!herramientasPermitidas.has(nombreTool) && !herramientasPermitidas.has(baseTool)) continue;

    if (ev.ok === false) {
      llamadasDescartadasPorFallo++;
      continue;
    }
    if (ev.idLlamada !== undefined) {
      if (llamadasDenegadas.has(ev.idLlamada)) {
        llamadasDescartadasPorFallo++;
        continue;
      }
      const okRes = resultadosPorId.get(ev.idLlamada);
      if (okRes === false) {
        llamadasDescartadasPorFallo++;
        continue;
      }
      if (o.exigirResultadoExitoso && okRes !== true) {
        llamadasDescartadasPorFallo++;
        continue;
      }
    } else if (o.exigirResultadoExitoso && ev.ok !== true) {
      llamadasDescartadasPorFallo++;
      continue;
    }

    const rutas = extraerRutasDeParametrosLectura(ev.parametros, o.carpeta);
    if (rutas.length > 0) {
      llamadasLecturaValidas++;
      for (const r of rutas) leidosSet.add(r);
    }
  }

  const archivosLeidos = [...leidosSet].sort(cmpUtf16);
  const archivosCubiertos = archivosRequeridos.filter((a) => leidosSet.has(a));
  const archivosFaltantes = archivosRequeridos.filter((a) => !leidosSet.has(a));
  const coberturaCompleta = archivosFaltantes.length === 0;
  const tasaCobertura = archivosRequeridos.length === 0 ? 1 : archivosCubiertos.length / archivosRequeridos.length;

  const motivo = coberturaCompleta
    ? archivosRequeridos.length === 0
      ? "No hay archivos modificados pendientes de lectura."
      : `Cobertura completa: el lector leyó ${archivosCubiertos.length}/${archivosRequeridos.length} archivo(s) del diff.`
    : `Aprobación ciega bloqueada: el lector no leyó ${archivosFaltantes.length}/${archivosRequeridos.length} archivo(s) del diff (${archivosFaltantes.join(", ")}).`;

  return {
    aprobacionPermitida: coberturaCompleta,
    coberturaCompleta,
    archivosRequeridos,
    archivosLeidos,
    archivosCubiertos,
    archivosFaltantes,
    tasaCobertura,
    llamadasLecturaValidas,
    llamadasDescartadasPorFallo,
    motivo,
  };
}

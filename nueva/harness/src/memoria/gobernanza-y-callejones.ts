// Ronda 3 — Memoria en Dos Capas Gobernada por Rutas (OKF, MIT) + Registro de Callejones Sin Salida (Veil, Apache-2.0).
//
// 1. `GobernanzaRutas`:
//    - Jerarquía estricta `hold > constraint > context`, patrones glob `code_refs` con emparejamiento
//      polinómico DP (inmune a ReDoS) y cadena `superseded_by` con detección de ciclos sin cuelgues.
//    - Capa Push (<= 400 fichas garantizadas): 100 % determinista por rutas objetivo (`hold` y `constraint`),
//      cerrando la causa raíz de L-24 (0 pérdida por embeddings).
//    - Capa Pull (<= 1.100 fichas garantizadas): recuerdos semánticos/episódicos + `context` filtrando obsoletos.
//
// 2. `RegistroCallejones`:
//    - Extrae y persiste desde recibos verificados (`ReciboDirigir`) o intentos fallidos los callejones descartados
//      por `(rutaArchivo, modelo, motivo, huellaDiff)`.
//    - Genera un bloque compacto `<callejones_evitar>` (<= 250 fichas, escapado contra inyección XML).
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { jsonCanonico, verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import { estimarFichas, type RecuerdoMente } from "./cliente-mente.js";

export const VERSION_GOBERNANZA = 1;
export const VERSION_CALLEJONES = 1;

export const MAX_FICHAS_PUSH = 400;
export const MAX_CHARS_PUSH = MAX_FICHAS_PUSH * 4;
export const MAX_FICHAS_PULL = 1100;
export const MAX_CHARS_PULL = MAX_FICHAS_PULL * 4;
export const MAX_FICHAS_CALLEJONES = 250;
export const MAX_CHARS_CALLEJONES = MAX_FICHAS_CALLEJONES * 4;

const MAX_BYTES_ARCHIVO = 2 * 1024 * 1024;
const MAX_LONGITUD_GLOB = 256;
const MAX_SEGMENTOS_GLOB = 64;

const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ID_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const RE_PEM_PRIVADA = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi;
const RE_URL_CREDS = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const RE_KV_SECRETO = /\b([A-Za-z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY)[A-Za-z0-9_]*)\s*([=:])\s*(['"]?)([^\s'",;]{4,})\3/gi;
const RE_SECRETOS_MOTIVO: readonly RegExp[] = [
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/gi,
];

export type NivelRegla = "hold" | "constraint" | "context";

const PRIORIDAD_NIVEL: Readonly<Record<NivelRegla, number>> = {
  hold: 3,
  constraint: 2,
  context: 1,
};

export interface ReglaGobernanza {
  readonly id: string;
  readonly nivel: NivelRegla;
  readonly texto: string;
  readonly code_refs: readonly string[];
  readonly superseded_by: string | null;
  readonly fuente: string;
  readonly fecha: string;
  readonly motivo: string;
}

export interface EntradaReglaGobernanza {
  readonly id: string;
  readonly nivel: NivelRegla;
  readonly texto: string;
  readonly code_refs: readonly string[];
  readonly superseded_by?: string | null;
  readonly fuente?: string;
  readonly fecha?: string;
  readonly motivo?: string;
}

export interface ReglaPushAplicada extends ReglaGobernanza {
  readonly rutasCoincidentes: readonly string[];
}

export interface ResultadoCapaPush {
  readonly bloque: string;
  readonly fichasEstimadas: number;
  readonly reglas: readonly ReglaPushAplicada[];
  readonly ids: readonly string[];
  readonly holds: number;
  readonly constraints: number;
  readonly obsoletasExcluidas: readonly string[];
  readonly ciclosDetectados: readonly (readonly string[])[];
  readonly truncadas: number;
}

export interface ItemPullEntrada {
  readonly id: string;
  readonly texto: string;
  readonly tipo?: string;
  readonly fuente?: string;
  readonly fecha?: string;
  readonly superseded_by?: string | null;
}

export interface ResultadoCapaPull {
  readonly bloque: string;
  readonly fichasEstimadas: number;
  readonly items: readonly RecuerdoMente[];
  readonly ids: readonly string[];
  readonly obsoletasExcluidas: readonly string[];
}

export interface ResultadoDosCapas {
  readonly push: ResultadoCapaPush;
  readonly pull: ResultadoCapaPull;
  readonly bloqueCombinado: string;
  readonly fichasTotales: number;
}

interface InstantaneaGobernanzaSinHuella {
  readonly version: 1;
  readonly actualizado: string;
  readonly reglas: readonly ReglaGobernanza[];
}

export interface InstantaneaGobernanza extends InstantaneaGobernanzaSinHuella {
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
}

// ----------------------------------------------------------------------------- utilidades seguras compartidas

function huellaSha256(obj: unknown): string {
  return createHash("sha256").update(jsonCanonico(obj)).digest("hex");
}

function redactarSecretos(texto: string): string {
  let out = texto.replace(RE_PEM_PRIVADA, "[SECRETO_REDACTADO]");
  out = out.replace(RE_URL_CREDS, "$1$2:[SECRETO_REDACTADO]@");
  out = out.replace(RE_KV_SECRETO, "$1$2[SECRETO_REDACTADO]");
  for (const re of RE_SECRETOS_MOTIVO) {
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  return out;
}

/** Escapa todos los metacaracteres XML y recorta a `<= maxLen` sin partir nunca una entidad `&...;`. */
export function escaparXmlAcotado(texto: string, maxLen: number): string {
  if (maxLen <= 0) return "";
  const limpio = texto.replace(RE_CONTROL, "").replace(/\s+/g, " ").trim();
  const partes: string[] = [];
  let usado = 0;
  for (const ch of limpio) {
    const esc =
      ch === "&" ? "&amp;" :
      ch === "<" ? "&lt;" :
      ch === ">" ? "&gt;" :
      ch === '"' ? "&quot;" :
      ch === "'" ? "&#39;" :
      ch;
    if (usado + esc.length > maxLen) {
      while (partes.length > 0 && usado + 1 > maxLen) {
        const quitado = partes.pop()!;
        usado -= quitado.length;
      }
      if (usado + 1 <= maxLen) {
        partes.push("…");
      }
      break;
    }
    partes.push(esc);
    usado += esc.length;
  }
  return partes.join("").trimEnd();
}

function normalizarAbsolutaPosix(rutaPosix: string): string {
  const partes: string[] = [];
  for (const seg of rutaPosix.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (partes.length > 0) partes.pop();
    } else {
      partes.push(seg);
    }
  }
  return `/${partes.join("/")}`;
}

/**
 * Normaliza una ruta relativa POSIX limpia; devuelve `null` si contiene bytes de control,
 * traversal fuera de raíz, o si se indica `raiz` y la ruta absoluta apunta fuera de `raiz`.
 */
export function normalizarRutaRelativa(ruta: string, raiz?: string): string | null {
  if (typeof ruta !== "string") return null;
  if (!ruta.trim() || RE_CONTROL.test(ruta)) return null;
  let s = ruta.trim().replace(/\\/g, "/");
  const esAbs = s.startsWith("/") || /^[A-Za-z]:\//.test(s);
  if (raiz) {
    const rCruda = raiz.trim().replace(/\\/g, "/");
    const rAbs = rCruda.startsWith("/") ? normalizarAbsolutaPosix(rCruda) : rCruda.replace(/\/+$/, "");
    if (esAbs) {
      const sAbs = s.startsWith("/") ? normalizarAbsolutaPosix(s) : s;
      if (!rAbs || sAbs === rAbs) return null;
      const prefijo = rAbs === "/" ? "/" : `${rAbs}/`;
      if (!sAbs.startsWith(prefijo)) return null;
      s = sAbs.slice(prefijo.length);
    } else if (rCruda && s.startsWith(`${rCruda.replace(/\/+$/, "")}/`)) {
      s = s.slice(rCruda.replace(/\/+$/, "").length + 1);
    }
  }
  s = s.replace(/^\/+/, "");
  const partes: string[] = [];
  for (const seg of s.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (partes.length === 0) return null;
      partes.pop();
    } else {
      partes.push(seg);
    }
  }
  return partes.length > 0 ? partes.join("/") : null;
}

// Normaliza y valida un patrón glob `code_refs` (p. ej. `daimon/**`, `app/**`, `**/bridge.ts`).
export function normalizarGlob(patron: string): string | null {
  if (typeof patron !== "string") return null;
  let limpio = patron.trim().replace(/\\/g, "/");
  if (!limpio || limpio.length > MAX_LONGITUD_GLOB || RE_CONTROL.test(limpio)) return null;
  while (limpio.startsWith("./")) limpio = limpio.slice(2);
  limpio = limpio.replace(/^\/+/, "");
  const segs = limpio.split("/").filter((s) => s.length > 0 && s !== ".");
  if (segs.length === 0 || segs.length > MAX_SEGMENTOS_GLOB) return null;
  if (segs.some((s) => s === "..")) return null;
  const compactos: string[] = [];
  for (const s of segs) {
    if (s === "**" && compactos.at(-1) === "**") continue;
    compactos.push(s);
  }
  return compactos.join("/");
}

function coincideSegmento(patron: string, texto: string): boolean {
  let pi = 0;
  let ti = 0;
  let estrella = -1;
  let marcaT = 0;
  while (ti < texto.length) {
    if (pi < patron.length && (patron[pi] === "?" || patron[pi] === texto[ti])) {
      pi++;
      ti++;
    } else if (pi < patron.length && patron[pi] === "*") {
      estrella = pi;
      marcaT = ti;
      pi++;
    } else if (estrella !== -1) {
      pi = estrella + 1;
      marcaT++;
      ti = marcaT;
    } else {
      return false;
    }
  }
  while (pi < patron.length && patron[pi] === "*") pi++;
  return pi === patron.length;
}

/** Emparejamiento glob en tiempo polinómico O(m*n) por segmentos (inmune a ReDoS). */
export function coincideGlobRuta(patron: string, ruta: string, raiz?: string): boolean {
  const pNorm = normalizarGlob(patron);
  const rNorm = normalizarRutaRelativa(ruta, raiz);
  if (!pNorm || !rNorm) return false;
  const pSegs = pNorm.split("/");
  const rSegs = rNorm.split("/");
  const m = pSegs.length;
  const n = rSegs.length;
  const dp: boolean[][] = Array.from({ length: m + 1 }, () => Array<boolean>(n + 1).fill(false));
  dp[m]![n] = true;
  for (let i = m - 1; i >= 0; i--) {
    const pSeg = pSegs[i]!;
    if (pSeg === "**") {
      dp[i]![n] = dp[i + 1]![n]!;
      for (let j = n - 1; j >= 0; j--) {
        dp[i]![j] = Boolean(dp[i + 1]![j] || dp[i]![j + 1]);
      }
    } else {
      for (let j = n - 1; j >= 0; j--) {
        if (dp[i + 1]![j + 1] && coincideSegmento(pSeg, rSegs[j]!)) {
          dp[i]![j] = true;
        }
      }
    }
  }
  return Boolean(dp[0]![0]);
}

function especificidadGlob(patron: string): readonly [number, number] {
  const segs = patron.split("/");
  let literales = 0;
  let dobles = 0;
  for (const s of segs) {
    if (s === "**") dobles++;
    else if (!s.includes("*") && !s.includes("?")) literales++;
  }
  return [literales * 10 - dobles * 5, patron.length];
}

/** Abre directamente con `O_RDONLY | O_NOFOLLOW` + `fstat`. Devuelve `null` solo ante `ENOENT` real; rechaza symlinks colgantes (`ELOOP`). */
function leerArchivoSeguroSiExiste(rutaArchivo: string): string | null {
  let fd = -1;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    try {
      fd = openSync(rutaArchivo, flags);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ENOENT") return null;
      throw e;
    }
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${rutaArchivo} no es un archivo regular`);
    if (st.size <= 0 || st.size > MAX_BYTES_ARCHIVO) throw new Error(`${rutaArchivo} excede el tamaño máximo permitido`);
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`${rutaArchivo} pertenece a otro usuario`);
    }
    if ((st.mode & 0o022) !== 0) {
      throw new Error(`${rutaArchivo} tiene permisos escribibles por grupo/otros`);
    }
    const contenido = readFileSync(fd, "utf-8");
    if (Buffer.byteLength(contenido, "utf-8") > MAX_BYTES_ARCHIVO) {
      throw new Error(`${rutaArchivo} excede el tamaño máximo permitido`);
    }
    return contenido;
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd);
      } catch {
        // ignorar
      }
    }
  }
}

function escribirArchivoAtomico0600(rutaArchivo: string, contenido: string): void {
  mkdirSync(dirname(rutaArchivo), { recursive: true });
  try {
    const st = lstatSync(rutaArchivo);
    if (st.isSymbolicLink()) {
      throw new Error(`${rutaArchivo} es un enlace simbólico: escritura rechazada`);
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    if (code !== "ENOENT") throw e;
  }
  const sufijo = randomBytes(8).toString("hex");
  const temporal = `${rutaArchivo}.${process.pid}.${sufijo}.tmp`;
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(temporal, flags, 0o600);
  try {
    writeFileSync(fd, contenido, "utf-8");
  } finally {
    closeSync(fd);
  }
  try {
    chmodSync(temporal, 0o600);
  } catch {
    // ignorar en plataformas sin POSIX chmod
  }
  renameSync(temporal, rutaArchivo);
}

// ----------------------------------------------------------------------------- 1. GobernanzaRutas (OKF)

/** Detecta ciclos en `superseded_by` en tiempo O(V + E) sin colgarse nunca. */
export function detectarCiclosSuperseded(reglas: ReadonlyMap<string, ReglaGobernanza>): string[][] {
  const estado = new Map<string, 0 | 1 | 2>();
  const ciclos: string[][] = [];
  const firmas = new Set<string>();
  const idsOrdenados = [...reglas.keys()].sort();

  for (const inicio of idsOrdenados) {
    if ((estado.get(inicio) ?? 0) !== 0) continue;
    const pila: string[] = [];
    const posEnPila = new Map<string, number>();
    let actual: string | null = inicio;

    while (actual !== null && reglas.has(actual)) {
      const st = estado.get(actual) ?? 0;
      if (st === 2) break;
      if (st === 1) {
        const idx = posEnPila.get(actual) ?? 0;
        const ciclo = [...pila.slice(idx), actual];
        const nucleo = ciclo.slice(0, -1);
        let firmaMin = nucleo.join("\0");
        for (let k = 1; k < nucleo.length; k++) {
          const rot = [...nucleo.slice(k), ...nucleo.slice(0, k)].join("\0");
          if (rot < firmaMin) firmaMin = rot;
        }
        if (!firmas.has(firmaMin)) {
          firmas.add(firmaMin);
          ciclos.push(ciclo);
        }
        break;
      }
      estado.set(actual, 1);
      posEnPila.set(actual, pila.length);
      pila.push(actual);
      const sig: string | null | undefined = reglas.get(actual)?.superseded_by;
      actual = typeof sig === "string" && sig.trim() ? sig.trim() : null;
    }

    for (const nodo of pila) estado.set(nodo, 2);
  }

  return ciclos;
}

function creariaCiclo(reglas: ReadonlyMap<string, ReglaGobernanza>, origen: string, destino: string): boolean {
  if (origen === destino) return true;
  const visitados = new Set<string>([origen]);
  let actual: string | null = destino;
  while (actual !== null) {
    if (visitados.has(actual)) return true;
    visitados.add(actual);
    const r = reglas.get(actual);
    if (!r) break;
    actual = r.superseded_by && r.superseded_by.trim() ? r.superseded_by.trim() : null;
  }
  return false;
}

export class GobernanzaRutas {
  private readonly reglas = new Map<string, ReglaGobernanza>();
  private readonly rutaArchivo?: string;

  constructor(opciones: { readonly rutaArchivo?: string; readonly reglasIniciales?: readonly EntradaReglaGobernanza[] } = {}) {
    this.rutaArchivo = opciones.rutaArchivo;
    if (opciones.reglasIniciales) {
      for (const r of opciones.reglasIniciales) {
        this.insertarCruda(r);
      }
    }
  }

  /** Carga un registro persistido validando `O_NOFOLLOW` (rechaza symlinks colgantes), permisos `0600` y huella SHA-256. */
  static cargar(rutaArchivo: string): GobernanzaRutas {
    const texto = leerArchivoSeguroSiExiste(rutaArchivo);
    if (texto === null) {
      return new GobernanzaRutas({ rutaArchivo });
    }
    const bruto = JSON.parse(texto) as InstantaneaGobernanza;
    if (!bruto || bruto.version !== VERSION_GOBERNANZA || !Array.isArray(bruto.reglas) || !bruto.huella?.valor) {
      throw new Error(`archivo de gobernanza inválido en ${rutaArchivo}`);
    }
    const { huella, ...sinHuella } = bruto;
    if (huella.algoritmo !== "sha256" || huellaSha256(sinHuella) !== huella.valor) {
      throw new Error(`la huella SHA-256 del archivo de gobernanza en ${rutaArchivo} no coincide`);
    }
    return new GobernanzaRutas({ rutaArchivo, reglasIniciales: bruto.reglas });
  }

  private insertarCruda(entrada: EntradaReglaGobernanza): ReglaGobernanza {
    const id = (entrada.id ?? "").trim();
    if (!RE_ID_VALIDO.test(id)) {
      throw new Error(`id de regla inválido: ${JSON.stringify(id)}`);
    }
    if (entrada.nivel !== "hold" && entrada.nivel !== "constraint" && entrada.nivel !== "context") {
      throw new Error(`nivel de regla inválido: ${String(entrada.nivel)}`);
    }
    const texto = redactarSecretos((entrada.texto ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim());
    if (!texto) {
      throw new Error("el texto de la regla no puede estar vacío");
    }
    if (!Array.isArray(entrada.code_refs) || entrada.code_refs.length === 0) {
      throw new Error("la regla debe declarar al menos un patrón en `code_refs`");
    }
    const refs: string[] = [];
    for (const pat of entrada.code_refs) {
      const norm = normalizarGlob(pat);
      if (!norm) throw new Error(`patrón code_refs inválido: ${JSON.stringify(pat)}`);
      if (!refs.includes(norm)) refs.push(norm);
    }
    let supNorm: string | null = null;
    if (typeof entrada.superseded_by === "string" && entrada.superseded_by.trim()) {
      supNorm = entrada.superseded_by.trim();
      if (!RE_ID_VALIDO.test(supNorm)) {
        throw new Error(`superseded_by inválido: ${JSON.stringify(supNorm)}`);
      }
    }
    const fuente = (entrada.fuente ?? "usuario").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim().slice(0, 64) || "usuario";
    const fecha = (entrada.fecha ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    const motivo = redactarSecretos((entrada.motivo ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim()).slice(0, 240);

    const limpia: ReglaGobernanza = {
      id,
      nivel: entrada.nivel,
      texto,
      code_refs: refs,
      superseded_by: supNorm,
      fuente,
      fecha,
      motivo,
    };
    this.reglas.set(id, limpia);
    return limpia;
  }

  /** Registra una regla validando jerarquía, `code_refs`, existencia de `superseded_by` y ausencia de ciclos. */
  registrarRegla(entrada: EntradaReglaGobernanza): ReglaGobernanza {
    const id = (entrada.id ?? "").trim();
    const sup = typeof entrada.superseded_by === "string" && entrada.superseded_by.trim() ? entrada.superseded_by.trim() : null;
    if (sup !== null) {
      if (creariaCiclo(this.reglas, id, sup)) {
        throw new Error(`ciclo detectado en superseded_by: ${id} -> ${sup}`);
      }
      if (!this.reglas.has(sup)) {
        throw new Error(`la regla sustituta superseded_by no existe: ${sup}`);
      }
    }
    const regla = this.insertarCruda(entrada);
    if (this.rutaArchivo) this.guardar();
    return regla;
  }

  /** Marca `antiguaId` como sustituida por `nuevaId` (rechaza ciclos y referencias inexistentes). */
  sustituirRegla(antiguaId: string, nuevaId: string): ReglaGobernanza {
    const antigua = this.reglas.get(antiguaId);
    if (!antigua) throw new Error(`la regla antigua no existe: ${antiguaId}`);
    if (!this.reglas.has(nuevaId)) throw new Error(`la regla nueva no existe: ${nuevaId}`);
    if (creariaCiclo(this.reglas, antiguaId, nuevaId)) {
      throw new Error(`ciclo detectado en superseded_by: ${antiguaId} -> ${nuevaId}`);
    }
    const actualizada: ReglaGobernanza = { ...antigua, superseded_by: nuevaId };
    this.reglas.set(antiguaId, actualizada);
    if (this.rutaArchivo) this.guardar();
    return actualizada;
  }

  idsObsoletas(): Set<string> {
    const out = new Set<string>();
    for (const [id, r] of this.reglas) {
      if (typeof r.superseded_by === "string" && r.superseded_by.trim() && this.reglas.has(r.superseded_by.trim())) {
        out.add(id);
      }
    }
    return out;
  }

  detectarCiclos(): readonly (readonly string[])[] {
    return detectarCiclosSuperseded(this.reglas);
  }

  listarReglas(): readonly ReglaGobernanza[] {
    return [...this.reglas.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  reglasActivas(): readonly ReglaGobernanza[] {
    const obsoletas = this.idsObsoletas();
    return this.listarReglas().filter((r) => !obsoletas.has(r.id));
  }

  /**
   * Capa Push (<= 400 fichas garantizadas): recupera de forma 100 % determinista todas las
   * reglas activas `hold` y `constraint` cuyas `code_refs` casan con `rutasObjetivo`.
   */
  obtenerCapaPush(
    rutasObjetivo: readonly string[],
    opciones: { readonly maxFichas?: number; readonly raiz?: string } = {},
  ): ResultadoCapaPush {
    const rawMaxFichas = opciones.maxFichas;
    const maxFichas = Math.max(
      48,
      Math.min(
        MAX_FICHAS_PUSH,
        typeof rawMaxFichas === "number" && Number.isFinite(rawMaxFichas) ? Math.floor(rawMaxFichas) : MAX_FICHAS_PUSH,
      ),
    );
    const maxChars = maxFichas * 4;

    const rutasNorm: string[] = [];
    for (const rt of rutasObjetivo) {
      const n = normalizarRutaRelativa(rt, opciones.raiz);
      if (n && !rutasNorm.includes(n)) rutasNorm.push(n);
    }

    const ciclosDetectados = this.detectarCiclos();
    const obsoletas = this.idsObsoletas();
    const obsoletasExcluidas: string[] = [];
    const candidatas: { regla: ReglaGobernanza; rutasMatch: string[]; patronMatch: string; esp: readonly [number, number] }[] = [];

    for (const [id, r] of this.reglas) {
      const rutasMatch = rutasNorm.filter((rt) => r.code_refs.some((p) => coincideGlobRuta(p, rt)));
      if (rutasMatch.length === 0) continue;
      if (obsoletas.has(id)) {
        obsoletasExcluidas.push(id);
        continue;
      }
      if (r.nivel !== "hold" && r.nivel !== "constraint") continue;
      let mejorPatron = r.code_refs[0] ?? "*";
      let mejorEsp: readonly [number, number] = [-999, 0];
      for (const p of r.code_refs) {
        if (rutasMatch.some((rt) => coincideGlobRuta(p, rt))) {
          const e = especificidadGlob(p);
          if (e[0] > mejorEsp[0] || (e[0] === mejorEsp[0] && e[1] > mejorEsp[1])) {
            mejorEsp = e;
            mejorPatron = p;
          }
        }
      }
      candidatas.push({ regla: r, rutasMatch, patronMatch: mejorPatron, esp: mejorEsp });
    }

    candidatas.sort((a, b) =>
      PRIORIDAD_NIVEL[b.regla.nivel] - PRIORIDAD_NIVEL[a.regla.nivel] ||
      b.esp[0] - a.esp[0] ||
      b.esp[1] - a.esp[1] ||
      a.regla.id.localeCompare(b.regla.id),
    );

    if (candidatas.length === 0) {
      return {
        bloque: "",
        fichasEstimadas: 0,
        reglas: [],
        ids: [],
        holds: 0,
        constraints: 0,
        obsoletasExcluidas: obsoletasExcluidas.sort(),
        ciclosDetectados,
        truncadas: 0,
      };
    }

    const rutasAttr = escaparXmlAcotado(rutasNorm.join(","), Math.min(120, Math.max(0, Math.floor(maxChars / 8))));
    const cabecera = rutasAttr && maxChars >= 260 ? `<gobernanza_rutas capa="push" rutas="${rutasAttr}">\n` : `<gobernanza_rutas capa="push">\n`;
    const pie = "\n</gobernanza_rutas>";
    const espacio = maxChars - cabecera.length - pie.length;

    const lineas: string[] = [];
    const aplicadas: ReglaPushAplicada[] = [];
    let usado = 0;
    let truncadas = 0;

    for (const c of candidatas) {
      const r = c.regla;
      const etiqueta = r.nivel.toUpperCase();
      const prefijosCandidatos = [
        `- [${etiqueta} | id=${escaparXmlAcotado(r.id, 40)} | ref=${escaparXmlAcotado(c.patronMatch, 48)}` +
          ` | fuente=${escaparXmlAcotado(r.fuente, 32)} | fecha=${escaparXmlAcotado(r.fecha, 10)}] `,
        `- [${etiqueta} | id=${escaparXmlAcotado(r.id, 20)} | ref=${escaparXmlAcotado(c.patronMatch, 20)}] `,
        `- [${etiqueta}] `,
      ];
      const topeTexto = r.nivel === "hold" ? 280 : 200;
      const sep = lineas.length > 0 ? 1 : 0;
      let metida = false;

      for (let idxP = 0; idxP < prefijosCandidatos.length; idxP++) {
        if (idxP > 0 && r.nivel !== "hold" && lineas.length > 0) break;
        const prefijo = prefijosCandidatos[idxP]!;
        const disponibleTotal = espacio - usado - sep;
        const lineaEntera = prefijo + escaparXmlAcotado(r.texto, topeTexto);
        if (lineaEntera.length <= disponibleTotal) {
          lineas.push(lineaEntera);
          aplicadas.push({ ...r, rutasCoincidentes: c.rutasMatch });
          usado += sep + lineaEntera.length;
          metida = true;
          break;
        }
        const libre = disponibleTotal - prefijo.length;
        const minCuerpo = r.nivel === "hold" && lineas.length === 0 ? 16 : 24;
        if (libre >= minCuerpo) {
          const rec = prefijo + escaparXmlAcotado(r.texto, libre);
          if (rec.length <= disponibleTotal) {
            lineas.push(rec);
            aplicadas.push({ ...r, rutasCoincidentes: c.rutasMatch });
            usado += sep + rec.length;
            metida = true;
            break;
          }
        }
      }
      if (!metida) truncadas++;
    }

    const bloque = lineas.length > 0 ? `${cabecera}${lineas.join("\n")}${pie}` : "";
    return {
      bloque,
      fichasEstimadas: estimarFichas(bloque),
      reglas: aplicadas,
      ids: aplicadas.map((r) => r.id),
      holds: aplicadas.filter((r) => r.nivel === "hold").length,
      constraints: aplicadas.filter((r) => r.nivel === "constraint").length,
      obsoletasExcluidas: obsoletasExcluidas.sort(),
      ciclosDetectados,
      truncadas,
    };
  }

  /**
   * Capa Pull (<= 1.100 fichas garantizadas): compone recuerdos semánticos/episódicos y reglas
   * activas `context`, excluyendo cualquier elemento obsoleto (`superseded_by`) o ya inyectado en Push.
   */
  obtenerCapaPull(
    items: readonly (RecuerdoMente | ItemPullEntrada)[],
    opciones: {
      readonly rutasObjetivo?: readonly string[];
      readonly excluirIds?: ReadonlySet<string>;
      readonly maxFichas?: number;
      readonly raiz?: string;
    } = {},
  ): ResultadoCapaPull {
    const rawMaxFichas = opciones.maxFichas;
    const maxFichas = Math.max(
      64,
      Math.min(
        MAX_FICHAS_PULL,
        typeof rawMaxFichas === "number" && Number.isFinite(rawMaxFichas) ? Math.floor(rawMaxFichas) : MAX_FICHAS_PULL,
      ),
    );
    const maxChars = maxFichas * 4;
    const obsoletas = this.idsObsoletas();
    const fuera = new Set<string>([...(opciones.excluirIds ?? []), ...obsoletas]);

    const rutasNorm: string[] = [];
    for (const rt of opciones.rutasObjetivo ?? []) {
      const n = normalizarRutaRelativa(rt, opciones.raiz);
      if (n && !rutasNorm.includes(n)) rutasNorm.push(n);
    }

    const candidatos: RecuerdoMente[] = [];
    const vistos = new Set<string>();
    const obsoletasExcluidas = new Set<string>();

    // 1. Reglas activas `context` que casen con las rutas
    for (const r of this.listarReglas()) {
      if (r.nivel !== "context") continue;
      if (obsoletas.has(r.id)) {
        obsoletasExcluidas.add(r.id);
        continue;
      }
      if (fuera.has(r.id)) continue;
      if (rutasNorm.length > 0 && !rutasNorm.some((rt) => r.code_refs.some((p) => coincideGlobRuta(p, rt)))) {
        continue;
      }
      vistos.add(r.id);
      candidatos.push({
        id: r.id,
        tipo: "context",
        fuente: r.fuente,
        fecha: r.fecha,
        texto: r.texto,
      });
    }

    // 2. Recuerdos semánticos/episódicos filtrando obsoletos
    for (const raw of items) {
      const id = (raw.id ?? "").trim();
      const sup = "superseded_by" in raw ? raw.superseded_by : null;
      if ((typeof sup === "string" && sup.trim()) || (id && obsoletas.has(id))) {
        if (id) obsoletasExcluidas.add(id);
        continue;
      }
      if (id && (fuera.has(id) || vistos.has(id))) continue;
      const texto = (raw.texto ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim();
      if (!texto) continue;
      const finalId = id || `pull-${candidatos.length + 1}`;
      vistos.add(finalId);
      candidatos.push({
        id: finalId,
        tipo: raw.tipo ?? "recuerdo",
        fuente: raw.fuente ?? "mente-esme",
        fecha: (raw.fecha ?? "sin-fecha").slice(0, 10),
        texto,
      });
    }

    if (candidatos.length === 0) {
      return {
        bloque: "",
        fichasEstimadas: 0,
        items: [],
        ids: [],
        obsoletasExcluidas: [...obsoletasExcluidas].sort(),
      };
    }

    const cabecera = `<memoria_esme capa="pull">\n`;
    const pie = "\n</memoria_esme>";
    const espacio = maxChars - cabecera.length - pie.length;
    const lineas: string[] = [];
    const incluidos: RecuerdoMente[] = [];
    let usado = 0;

    for (const it of candidatos) {
      const prefijo =
        `- [${escaparXmlAcotado(it.tipo, 24)} | fuente=${escaparXmlAcotado(it.fuente, 40)} | fecha=${escaparXmlAcotado(it.fecha, 10)}] `;
      const linea = prefijo + escaparXmlAcotado(it.texto, 380);
      const sep = lineas.length > 0 ? 1 : 0;
      if (usado + sep + linea.length <= espacio) {
        lineas.push(linea);
        incluidos.push(it);
        usado += sep + linea.length;
      } else {
        const libre = espacio - usado - sep - prefijo.length;
        if (libre >= 24) {
          const rec = prefijo + escaparXmlAcotado(it.texto, libre);
          if (usado + sep + rec.length <= espacio) {
            lineas.push(rec);
            incluidos.push(it);
            usado += sep + rec.length;
          }
        }
        break;
      }
    }

    const bloque = lineas.length > 0 ? `${cabecera}${lineas.join("\n")}${pie}` : "";
    return {
      bloque,
      fichasEstimadas: estimarFichas(bloque),
      items: incluidos,
      ids: incluidos.map((i) => i.id),
      obsoletasExcluidas: [...obsoletasExcluidas].sort(),
    };
  }

  /** Compone ambas capas respetando estrictamente Push <= 400 fichas y Pull <= 1.100 fichas (<= 1.500 total). */
  componerDosCapas(entrada: {
    readonly rutasObjetivo: readonly string[];
    readonly recuerdosPull: readonly (RecuerdoMente | ItemPullEntrada)[];
    readonly maxFichasPush?: number;
    readonly maxFichasPull?: number;
    readonly raiz?: string;
  }): ResultadoDosCapas {
    const push = this.obtenerCapaPush(entrada.rutasObjetivo, {
      maxFichas: entrada.maxFichasPush,
      raiz: entrada.raiz,
    });
    const pull = this.obtenerCapaPull(entrada.recuerdosPull, {
      rutasObjetivo: entrada.rutasObjetivo,
      excluirIds: new Set(push.ids),
      maxFichas: entrada.maxFichasPull,
      raiz: entrada.raiz,
    });
    const partes = [push.bloque, pull.bloque].filter((p) => p.length > 0);
    const bloqueCombinado = partes.join("\n\n");
    return {
      push,
      pull,
      bloqueCombinado,
      fichasTotales: push.fichasEstimadas + pull.fichasEstimadas,
    };
  }

  exportar(): InstantaneaGobernanza {
    const sinHuella: InstantaneaGobernanzaSinHuella = {
      version: VERSION_GOBERNANZA,
      actualizado: new Date().toISOString(),
      reglas: this.listarReglas(),
    };
    return { ...sinHuella, huella: { algoritmo: "sha256", valor: huellaSha256(sinHuella) } };
  }

  guardar(rutaDestino?: string): InstantaneaGobernanza {
    const ruta = rutaDestino ?? this.rutaArchivo;
    if (!ruta) throw new Error("no se indicó rutaArchivo para guardar GobernanzaRutas");
    const inst = this.exportar();
    escribirArchivoAtomico0600(ruta, `${JSON.stringify(inst, null, 2)}\n`);
    return inst;
  }
}

// ----------------------------------------------------------------------------- 2. RegistroCallejones (Veil)

export interface CallejonDescartado {
  readonly id: string;
  readonly rutaArchivo: string;
  readonly modelo: string;
  readonly motivo: string;
  readonly huellaDiff: string;
  readonly creado: string;
  readonly reciboId?: string;
  readonly repeticiones: number;
}

export interface EntradaCallejon {
  readonly rutaArchivo: string;
  readonly modelo: string;
  readonly motivo: string;
  readonly huellaDiff?: string;
  readonly diffTexto?: string;
  readonly creado?: string;
  readonly reciboId?: string;
  readonly raiz?: string;
}

export interface ResultadoBloqueCallejones {
  readonly bloque: string;
  readonly fichasEstimadas: number;
  readonly callejones: readonly CallejonDescartado[];
  readonly truncados: number;
}

export interface ResultadoIngestaCallejonesRecibo {
  readonly ok: boolean;
  readonly duplicado?: boolean;
  readonly registrados: number;
  readonly callejones: readonly CallejonDescartado[];
  readonly motivo?: string;
  readonly errores?: readonly string[];
}

interface InstantaneaCallejonesSinHuella {
  readonly version: 1;
  readonly actualizado: string;
  readonly recibosProcesados: readonly string[];
  readonly callejones: readonly CallejonDescartado[];
}

export interface InstantaneaCallejones extends InstantaneaCallejonesSinHuella {
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
}

function idCallejon(rutaArchivo: string, modelo: string, motivoNorm: string, huellaDiff: string): string {
  return createHash("sha256")
    .update(`${rutaArchivo}\0${modelo}\0${motivoNorm.toLowerCase()}\0${huellaDiff}`)
    .digest("hex")
    .slice(0, 16);
}

export class RegistroCallejones {
  private readonly callejones = new Map<string, CallejonDescartado>();
  private readonly recibosProcesados = new Set<string>();
  private readonly rutaArchivo?: string;

  constructor(opciones: {
    readonly rutaArchivo?: string;
    readonly iniciales?: readonly CallejonDescartado[];
    readonly recibosProcesados?: readonly string[];
  } = {}) {
    this.rutaArchivo = opciones.rutaArchivo;
    if (opciones.iniciales) {
      for (const c of opciones.iniciales) {
        this.callejones.set(c.id, c);
      }
    }
    if (opciones.recibosProcesados) {
      for (const r of opciones.recibosProcesados) {
        this.recibosProcesados.add(r);
      }
    }
  }

  /** Carga un registro persistido validando `O_NOFOLLOW` (rechaza symlinks colgantes), permisos `0600` y huella SHA-256. */
  static cargar(rutaArchivo: string): RegistroCallejones {
    const texto = leerArchivoSeguroSiExiste(rutaArchivo);
    if (texto === null) {
      return new RegistroCallejones({ rutaArchivo });
    }
    const bruto = JSON.parse(texto) as InstantaneaCallejones;
    if (
      !bruto ||
      bruto.version !== VERSION_CALLEJONES ||
      !Array.isArray(bruto.callejones) ||
      !Array.isArray(bruto.recibosProcesados) ||
      !bruto.huella?.valor
    ) {
      throw new Error(`registro de callejones inválido en ${rutaArchivo}`);
    }
    const { huella, ...sinHuella } = bruto;
    if (huella.algoritmo !== "sha256" || huellaSha256(sinHuella) !== huella.valor) {
      throw new Error(`la huella SHA-256 del registro de callejones en ${rutaArchivo} no coincide`);
    }
    return new RegistroCallejones({
      rutaArchivo,
      iniciales: bruto.callejones,
      recibosProcesados: bruto.recibosProcesados,
    });
  }

  /** Registra un callejón descartado por `(rutaArchivo, modelo, motivo, huellaDiff)` deduplicando repeticiones. */
  registrarCallejon(entrada: EntradaCallejon): CallejonDescartado {
    const rutaNorm = normalizarRutaRelativa(entrada.rutaArchivo, entrada.raiz);
    if (!rutaNorm) {
      throw new Error(`rutaArchivo inválida para callejón: ${JSON.stringify(entrada.rutaArchivo)}`);
    }
    const modelo = (entrada.modelo ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim().slice(0, 96);
    if (!modelo) throw new Error("el campo `modelo` no puede estar vacío");
    const motivo = redactarSecretos((entrada.motivo ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim()).slice(0, 280);
    if (!motivo) throw new Error("el campo `motivo` no puede estar vacío");

    const huellaDiff = (entrada.huellaDiff ?? "").trim()
      || (entrada.diffTexto ? createHash("sha256").update(entrada.diffTexto).digest("hex") : "sin-diff");
    const creado = entrada.creado ?? new Date().toISOString();
    const id = idCallejon(rutaNorm, modelo, motivo, huellaDiff);

    const previo = this.callejones.get(id);
    const registro: CallejonDescartado = previo
      ? { ...previo, creado, repeticiones: previo.repeticiones + 1, ...(entrada.reciboId ? { reciboId: entrada.reciboId } : {}) }
      : {
          id,
          rutaArchivo: rutaNorm,
          modelo,
          motivo,
          huellaDiff,
          creado,
          ...(entrada.reciboId ? { reciboId: entrada.reciboId } : {}),
          repeticiones: 1,
        };

    this.callejones.set(id, registro);
    if (this.rutaArchivo) this.guardar();
    return registro;
  }

  /** Registra un intento fallido sobre una o más rutas de archivo. */
  registrarDesdeIntentoFallido(intento: {
    readonly rutas: readonly string[];
    readonly modelo: string;
    readonly motivo: string;
    readonly huellaDiff?: string;
    readonly diffTexto?: string;
    readonly creado?: string;
    readonly reciboId?: string;
    readonly raiz?: string;
  }): readonly CallejonDescartado[] {
    const out: CallejonDescartado[] = [];
    const vistas = new Set<string>();
    for (const r of intento.rutas) {
      const norm = normalizarRutaRelativa(r, intento.raiz);
      if (!norm || vistas.has(norm)) continue;
      vistas.add(norm);
      out.push(
        this.registrarCallejon({
          rutaArchivo: norm,
          modelo: intento.modelo,
          motivo: intento.motivo,
          huellaDiff: intento.huellaDiff,
          diffTexto: intento.diffTexto,
          creado: intento.creado,
          reciboId: intento.reciboId,
        }),
      );
    }
    return out;
  }

  /**
   * Extrae automáticamente los callejones descartados de un `ReciboDirigir` verificado
   * (esquema + huella SHA-256): intentos rechazados/fallidos, violaciones de guardas,
   * objeciones sin contestar y veredictos no pasados.
   */
  registrarDesdeRecibo(recibo: ReciboDirigir | unknown): ResultadoIngestaCallejonesRecibo {
    const verif = verificarRecibo(recibo);
    if (!verif.valido) {
      return {
        ok: false,
        registrados: 0,
        callejones: [],
        motivo: "recibo rechazado: no pasa la verificación de esquema o huella SHA-256",
        errores: verif.errores,
      };
    }
    const r = recibo as ReciboDirigir;
    const claveRecibo = `${r.id}:${r.huella.valor}`;
    if (this.recibosProcesados.has(claveRecibo)) {
      return { ok: true, duplicado: true, registrados: 0, callejones: [], motivo: "recibo ya procesado" };
    }

    const creados: CallejonDescartado[] = [];
    const guardarAuto = Boolean(this.rutaArchivo);
    const guardasPorIntento = new Map<number, readonly { readonly ruta: string; readonly detalle: string }[]>();
    for (const g of r.comprobacion.guardas) {
      if (!g.ok && g.violaciones.length > 0) {
        guardasPorIntento.set(g.intento, g.violaciones);
      }
    }

    const rutasObjetivo = r.objetivo.archivos.length > 0
      ? r.objetivo.archivos
      : r.cambio.archivos.map((a) => a.ruta);

    // 1. Intentos explícitamente fallidos o rechazados
    for (const it of r.intentos) {
      if (it.tipo === "lector") continue;
      if (it.acabo !== "rechazado" && it.acabo !== "error" && it.acabo !== "sin-respuesta-util") continue;
      const viols = guardasPorIntento.get(it.n);
      if (viols && viols.length > 0) {
        for (const v of viols) {
          const norm = normalizarRutaRelativa(v.ruta);
          if (!norm) continue;
          creados.push(this.registrarSinGuardar({
            rutaArchivo: norm,
            modelo: it.modelo,
            motivo: v.detalle || it.motivo || `intento ${it.n} ${it.acabo}`,
            huellaDiff: r.cambio.huellaDiff,
            creado: r.creado,
            reciboId: r.id,
          }));
        }
      } else {
        for (const rt of rutasObjetivo) {
          const norm = normalizarRutaRelativa(rt);
          if (!norm) continue;
          creados.push(this.registrarSinGuardar({
            rutaArchivo: norm,
            modelo: it.modelo,
            motivo: it.motivo || `intento ${it.n} (${it.tipo}) acabó en ${it.acabo}`,
            huellaDiff: r.cambio.huellaDiff,
            creado: r.creado,
            reciboId: r.id,
          }));
        }
      }
    }

    // 2. Objeciones del lector sin contestar
    const ultimoAutor = r.intentos.filter((i) => i.tipo !== "lector").at(-1);
    const modeloAutor = ultimoAutor?.modelo ?? r.reparto.elegida ?? "desconocido";
    for (const obj of r.lector.objeciones) {
      if (obj.estado !== "sin-contestar") continue;
      const norm = normalizarRutaRelativa(obj.archivo);
      if (!norm) continue;
      creados.push(this.registrarSinGuardar({
        rutaArchivo: norm,
        modelo: modeloAutor,
        motivo: `objeción sin contestar (L${obj.linea}): ${obj.texto}`,
        huellaDiff: r.cambio.huellaDiff,
        creado: r.creado,
        reciboId: r.id,
      }));
    }

    // 3. Veredicto global no-paso o verde flojo (si aún no había registrado ese motivo)
    if (r.veredicto.nivel === "no-paso" || r.veredicto.nivel === "comprobado-verde-flojo") {
      const razonesFallidas = r.veredicto.razones
        .filter((rz) => rz.cumple === false)
        .map((rz) => rz.texto)
        .join("; ");
      const motivoGlobal = razonesFallidas || r.comprobacion.pruebas.resumen || r.veredicto.titulo;
      for (const rt of rutasObjetivo) {
        const norm = normalizarRutaRelativa(rt);
        if (!norm) continue;
        creados.push(this.registrarSinGuardar({
          rutaArchivo: norm,
          modelo: modeloAutor,
          motivo: `${r.veredicto.nivel}: ${motivoGlobal}`,
          huellaDiff: r.cambio.huellaDiff,
          creado: r.creado,
          reciboId: r.id,
        }));
      }
    }

    this.recibosProcesados.add(claveRecibo);
    if (guardarAuto) this.guardar();
    return { ok: true, registrados: creados.length, callejones: creados };
  }

  private registrarSinGuardar(entrada: EntradaCallejon): CallejonDescartado {
    const rutaNorm = normalizarRutaRelativa(entrada.rutaArchivo, entrada.raiz);
    if (!rutaNorm) throw new Error(`rutaArchivo inválida: ${entrada.rutaArchivo}`);
    const modelo = (entrada.modelo ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim().slice(0, 96) || "desconocido";
    const motivo = redactarSecretos((entrada.motivo ?? "").replace(RE_CONTROL, "").replace(/\s+/g, " ").trim()).slice(0, 280) || "sin motivo";
    const huellaDiff = (entrada.huellaDiff ?? "").trim() || "sin-diff";
    const creado = entrada.creado ?? new Date().toISOString();
    const id = idCallejon(rutaNorm, modelo, motivo, huellaDiff);
    const previo = this.callejones.get(id);
    const registro: CallejonDescartado = previo
      ? { ...previo, creado, repeticiones: previo.repeticiones + 1, ...(entrada.reciboId ? { reciboId: entrada.reciboId } : {}) }
      : { id, rutaArchivo: rutaNorm, modelo, motivo, huellaDiff, creado, ...(entrada.reciboId ? { reciboId: entrada.reciboId } : {}), repeticiones: 1 };
    this.callejones.set(id, registro);
    return registro;
  }

  listarCallejones(): readonly CallejonDescartado[] {
    return [...this.callejones.values()].sort(
      (a, b) => b.repeticiones - a.repeticiones || b.creado.localeCompare(a.creado) || a.id.localeCompare(b.id),
    );
  }

  callejonesParaRutas(rutasObjetivo: readonly string[], opciones: { readonly raiz?: string } = {}): readonly CallejonDescartado[] {
    const objetivo = new Set<string>();
    for (const rt of rutasObjetivo) {
      const n = normalizarRutaRelativa(rt, opciones.raiz);
      if (n) objetivo.add(n);
    }
    if (objetivo.size === 0) return [];
    return this.listarCallejones().filter((c) => objetivo.has(c.rutaArchivo));
  }

  /**
   * Genera el bloque `<callejones_evitar>` compacto (<= 250 fichas, escapado contra inyección XML)
   * para inyectar en el sistema antes de que cualquier IA trabaje sobre esas rutas.
   */
  generarBloqueCallejones(
    rutasObjetivo: readonly string[],
    opciones: { readonly maxFichas?: number; readonly maxChars?: number; readonly raiz?: string } = {},
  ): ResultadoBloqueCallejones {
    const rawMaxFichas = opciones.maxFichas;
    const rawMaxChars = opciones.maxChars;
    const maxFichas = Math.max(
      48,
      Math.min(
        MAX_FICHAS_CALLEJONES,
        typeof rawMaxFichas === "number" && Number.isFinite(rawMaxFichas) ? Math.floor(rawMaxFichas) : MAX_FICHAS_CALLEJONES,
      ),
    );
    const maxChars = Math.max(
      192,
      Math.min(
        MAX_CHARS_CALLEJONES,
        maxFichas * 4,
        typeof rawMaxChars === "number" && Number.isFinite(rawMaxChars) ? Math.floor(rawMaxChars) : MAX_CHARS_CALLEJONES,
      ),
    );

    const relevantes = this.callejonesParaRutas(rutasObjetivo, { raiz: opciones.raiz });
    if (relevantes.length === 0) {
      return { bloque: "", fichasEstimadas: 0, callejones: [], truncados: 0 };
    }

    const rutasUnicas = [...new Set(relevantes.map((c) => c.rutaArchivo))];
    const rutasAttr = escaparXmlAcotado(rutasUnicas.join(","), Math.min(96, Math.max(20, Math.floor(maxChars / 8))));
    const cabecera = rutasAttr ? `<callejones_evitar rutas="${rutasAttr}">\n` : "<callejones_evitar>\n";
    const pie = "\n</callejones_evitar>";
    const espacio = maxChars - cabecera.length - pie.length;

    const lineas: string[] = [];
    const incluidos: CallejonDescartado[] = [];
    let usado = 0;
    let truncados = 0;

    for (const c of relevantes) {
      const diffCorto = escaparXmlAcotado(c.huellaDiff.slice(0, 12), 12);
      const rep = c.repeticiones > 1 ? ` | x${c.repeticiones}` : "";
      const prefijo =
        `- [${escaparXmlAcotado(c.rutaArchivo, 64)} | modelo=${escaparXmlAcotado(c.modelo, 40)} | diff=${diffCorto}${rep}] `;
      const linea = prefijo + escaparXmlAcotado(c.motivo, 180);
      const sep = lineas.length > 0 ? 1 : 0;

      if (usado + sep + linea.length <= espacio) {
        lineas.push(linea);
        incluidos.push(c);
        usado += sep + linea.length;
      } else {
        const libre = espacio - usado - sep - prefijo.length;
        if (libre >= 20) {
          const rec = prefijo + escaparXmlAcotado(c.motivo, libre);
          if (usado + sep + rec.length <= espacio) {
            lineas.push(rec);
            incluidos.push(c);
            usado += sep + rec.length;
            continue;
          }
        }
        truncados++;
      }
    }

    const bloque = lineas.length > 0 ? `${cabecera}${lineas.join("\n")}${pie}` : "";
    return {
      bloque,
      fichasEstimadas: estimarFichas(bloque),
      callejones: incluidos,
      truncados,
    };
  }

  exportar(): InstantaneaCallejones {
    const sinHuella: InstantaneaCallejonesSinHuella = {
      version: VERSION_CALLEJONES,
      actualizado: new Date().toISOString(),
      recibosProcesados: [...this.recibosProcesados].sort(),
      callejones: this.listarCallejones(),
    };
    return { ...sinHuella, huella: { algoritmo: "sha256", valor: huellaSha256(sinHuella) } };
  }

  guardar(rutaDestino?: string): InstantaneaCallejones {
    const ruta = rutaDestino ?? this.rutaArchivo;
    if (!ruta) throw new Error("no se indicó rutaArchivo para guardar RegistroCallejones");
    const inst = this.exportar();
    escribirArchivoAtomico0600(ruta, `${JSON.stringify(inst, null, 2)}\n`);
    return inst;
  }
}

/**
 * Ensambla en orden estricto de prioridad el prompt de sistema con:
 *   1. `sistemaBase`
 *   2. `<gobernanza_rutas>` (Capa Push determinista <= 400 fichas)
 *   3. `<callejones_evitar>` (Callejones descartados <= 250 fichas)
 *   4. `<memoria_esme>` (Capa Pull semántica <= 1.100 fichas)
 */
export function inyectarGobernanzaYCallejones(
  sistemaBase: string | undefined,
  bloques: {
    readonly push?: string;
    readonly callejones?: string;
    readonly pull?: string;
  },
): string {
  return [
    (sistemaBase ?? "").trim(),
    (bloques.push ?? "").trim(),
    (bloques.callejones ?? "").trim(),
    (bloques.pull ?? "").trim(),
  ]
    .filter((p) => p.length > 0)
    .join("\n\n");
}

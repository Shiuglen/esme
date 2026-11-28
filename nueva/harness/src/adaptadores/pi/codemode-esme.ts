// Code Mode nativo de Esme sobre QuickJS-WASI (`@earendil-works/pi-codemode`, MIT — JAMÁS `node:vm`).
// - Ejecuta scripts cortos de encadenamiento de herramientas dentro de una VM WebAssembly QuickJS en worker aislado
//   con `timeoutMs`, `memoryLimitBytes` y `maxLlamadasAnidadas` estrictos.
// - Cada llamada anidada `tools.<nombre>()` pasa OBLIGATORIAMENTE por:
//   (a) Política determinista de Esme (`politica-real` / callback fail-closed imposible de saltar desde el script),
//   (b) Verificación opcional de `GuardiaSuministro` (anti rug-pull MCP/skills),
//   (c) Presupuesto/vigilancia `VigilanteEconomizador` y tope síncrono de llamadas anidadas.
// - Incluye descubrimiento diferido de herramientas con `Bm25RankerEsme` (`buscarHerramientasBm25`),
//   almacén acotado por rama (`AlmacenRamaCodemode` sin prototype pollution) y métricas exactas de compresión.
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CODEMODE_SOURCE_GRAMMAR,
  CodemodeSandbox,
  MAX_OUTPUT_CHARS,
  renderDeclarations,
  toCodemodeIdentifier,
  type CodemodeJsonSchema,
  type CodemodeOutputItem,
  type CodemodeTool,
} from "@earendil-works/pi-codemode";
import type {
  Aprobador,
  ContextoPolitica,
  Decision,
  Efecto,
  LlamadaEvaluable,
  Politica,
} from "../../contratos/index.js";
import type { IntervencionRedireccion, VigilanteEconomizador } from "../../ensayo/economizador.js";

const CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const ID_HERRAMIENTA = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/;

const TIMEOUT_DEFECTO_MS = 5_000;
const TIMEOUT_MIN_MS = 50;
const TIMEOUT_MAX_MS = 60_000;
const MEMORIA_DEFECTO_BYTES = 16 * 1024 * 1024; // 16 MiB
const MEMORIA_MIN_BYTES = 1024 * 1024; // 1 MiB
const MEMORIA_MAX_BYTES = 128 * 1024 * 1024; // 128 MiB
const MAX_LLAMADAS_DEFECTO = 64;
const MAX_LLAMADAS_TOPE = 256;
const MAX_ENTRADAS_STORE_DEFECTO = 64;
const MAX_BYTES_STORE_VALOR_DEFECTO = 16 * 1024;
const MAX_BYTES_STORE_TOTAL_DEFECTO = 64 * 1024;
const MAX_CLAVE_STORE_LEN = 128;

export const GRAMATICA_LARK_CODEMODE = CODEMODE_SOURCE_GRAMMAR;

export class ErrorCodemodeEsme extends Error {
  constructor(
    mensaje: string,
    readonly codigo:
      | "SIN_POLITICA"
      | "CONFIG_INVALIDA"
      | "HERRAMIENTA_INVALIDA"
      | "STORE_INVALIDO",
  ) {
    super(mensaje);
    this.name = "ErrorCodemodeEsme";
  }
}

export type EspacioNombresHerramienta = {
  readonly nombre: string;
  readonly descripcion?: string;
  readonly instrucciones?: string;
};

export type ContextoEjecucionAnidada = {
  readonly carpeta: string;
  readonly senal: AbortSignal;
  readonly decision: Decision;
  readonly idLlamada: string;
  readonly parentToolCallId: string;
};

export type VerificacionSuministroAnidada = {
  readonly permitido: boolean;
  readonly motivo?: string;
};

export type HerramientaCodemodeEsme = {
  readonly nombre: string;
  readonly descripcion: string;
  readonly efectos?: readonly Efecto[];
  readonly inputSchema?: CodemodeJsonSchema;
  readonly outputSchema?: CodemodeJsonSchema;
  readonly espacioNombres?: EspacioNombresHerramienta;
  /** Extrae rutas tocadas para `politica-real`; si se omite se inspeccionan claves estándar (`path`, `ruta`, `file`…). */
  readonly extraerRutas?: (args: Record<string, unknown>) => readonly string[];
  /** Extrae la orden de shell para `politica-real` (herramientas tipo `bash`/`ejecutar`). */
  readonly extraerOrden?: (args: Record<string, unknown>) => string | undefined;
  /** Verificación de suministro opcional (p. ej. `GuardiaSuministro` para herramientas MCP/skills). */
  readonly verificarSuministro?: () => Promise<VerificacionSuministroAnidada> | VerificacionSuministroAnidada;
  readonly ejecutar: (args: Record<string, unknown>, ctx: ContextoEjecucionAnidada) => Promise<unknown> | unknown;
};

export type RegistroLlamadaAnidada = {
  readonly idLlamada: string;
  readonly parentToolCallId: string;
  readonly herramienta: string;
  readonly estado:
    | "ok"
    | "error"
    | "bloqueada-politica"
    | "bloqueada-suministro"
    | "bloqueada-limite"
    | "bloqueada-economizador";
  readonly duracionMs: number;
  readonly bytesResultado: number;
  readonly motivo?: string;
};

export type OpcionesAlmacenRama = {
  readonly maxEntradas?: number;
  readonly maxBytesValor?: number;
  readonly maxBytesTotal?: number;
};

export type ResultadoAplicacionStore = {
  readonly ok: boolean;
  readonly aplicadas: number;
  readonly eliminadas: number;
  readonly rechazadas: readonly string[];
};

export type OpcionesCodemodeEsme = {
  readonly carpeta: string;
  readonly turno?: number;
  readonly parentToolCallId?: string;
  /** Política determinista de Esme (`crearPoliticaReal(...)`). Obligatoria salvo que se pase `autorizar`. */
  readonly politica?: Politica;
  /** Callback de autorización fail-closed alternativo (también obligatorio si falta `politica`). */
  readonly autorizar?: (llamada: LlamadaEvaluable, ctx: ContextoPolitica) => Decision | Promise<Decision>;
  /** Aprobador opcional si la política responde `preguntar`; sin aprobador o ante fallo, siempre deniega. */
  readonly aprobador?: Aprobador;
  /** Verificador global de suministro opcional (ej. enlazado a `GuardiaSuministro`). */
  readonly verificarSuministro?: (herramienta: string, args: Record<string, unknown>) => Promise<VerificacionSuministroAnidada> | VerificacionSuministroAnidada;
  /** Vigilante economizador opcional: observa cada llamada anidada y frena bucles estériles. */
  readonly vigilante?: VigilanteEconomizador;
  readonly detenerEnIntervencionEconomizador?: boolean;
  readonly herramientas: readonly HerramientaCodemodeEsme[];
  /** Herramientas diferidas (no inyectadas como ejecutables todavía, descubribles por `buscarHerramientasBm25`). */
  readonly herramientasDiferidas?: readonly Pick<HerramientaCodemodeEsme, "nombre" | "descripcion" | "inputSchema" | "espacioNombres">[];
  readonly exponerBusquedaHerramientas?: boolean;
  readonly timeoutMs?: number;
  readonly memoryLimitBytes?: number;
  readonly maxLlamadasAnidadas?: number;
  readonly maxBytesSalida?: number;
  readonly almacen?: AlmacenRamaCodemode;
};

export type ResultadoCodemodeEsme = {
  readonly ok: boolean;
  readonly valor: unknown;
  readonly salida: readonly CodemodeOutputItem[];
  readonly error?: {
    readonly tipo: "script" | "timeout" | "aborted" | "sandbox";
    readonly nombre?: string;
    readonly mensaje: string;
  };
  readonly bytesEntrada: number;
  readonly bytesSalida: number;
  readonly ratioCompresion: number;
  readonly llamadasAnidadas: number;
  readonly llamadasPermitidas: number;
  readonly llamadasBloqueadasPolitica: number;
  readonly llamadasBloqueadasSuministro: number;
  readonly llamadasBloqueadasLimite: number;
  readonly llamadasBloqueadasEconomizador: number;
  readonly registrosLlamadas: readonly RegistroLlamadaAnidada[];
  readonly intervencionesEconomizador: readonly IntervencionRedireccion[];
  readonly storeRechazadas: readonly string[];
  readonly duracionMs: number;
};

// ═════════════════════════════════════════════════════════════════════════════
// 1. Sanitización anti-prototype-pollution y almacén acotado por rama
// ═════════════════════════════════════════════════════════════════════════════

function validarClaveSegura(clave: string): string | undefined {
  if (typeof clave !== "string" || clave.length === 0 || clave.length > MAX_CLAVE_STORE_LEN) {
    return "clave vacía o demasiado larga";
  }
  if (clave.includes("\u0000")) return "clave contiene byte NUL";
  if (CLAVES_PROHIBIDAS.has(clave) || clave.startsWith("__")) {
    return `clave prohibida contra prototype pollution: ${clave}`;
  }
  return undefined;
}

function clonarSeguroSinPrototipo(
  valor: unknown,
  profundidad = 0,
  enPila = new WeakSet<object>(),
): { readonly ok: true; readonly valor: unknown } | { readonly ok: false; readonly motivo: string } {
  if (profundidad > 16) return { ok: false, motivo: "profundidad máxima excedida" };
  if (valor === null || valor === undefined || typeof valor === "boolean" || typeof valor === "string") {
    return { ok: true, valor };
  }
  if (typeof valor === "number") {
    return Number.isFinite(valor) ? { ok: true, valor } : { ok: true, valor: null };
  }
  if (Array.isArray(valor)) {
    if (enPila.has(valor)) return { ok: false, motivo: "referencia circular detectada" };
    enPila.add(valor);
    try {
      const arr: unknown[] = [];
      for (const item of valor) {
        const r = clonarSeguroSinPrototipo(item, profundidad + 1, enPila);
        if (!r.ok) return r;
        arr.push(r.valor);
      }
      return { ok: true, valor: arr };
    } finally {
      enPila.delete(valor);
    }
  }
  if (typeof valor === "object") {
    if (enPila.has(valor)) return { ok: false, motivo: "referencia circular detectada" };
    enPila.add(valor);
    try {
      const obj = valor as Record<string, unknown>;
      const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      for (const k of Object.keys(obj)) {
        if (CLAVES_PROHIBIDAS.has(k)) {
          return { ok: false, motivo: `clave prohibida en objeto anidado: ${k}` };
        }
        const v = obj[k];
        if (v === undefined) continue;
        const r = clonarSeguroSinPrototipo(v, profundidad + 1, enPila);
        if (!r.ok) return r;
        out[k] = r.valor;
      }
      return { ok: true, valor: out };
    } finally {
      enPila.delete(valor);
    }
  }
  return { ok: false, motivo: `tipo no serializable: ${typeof valor}` };
}

function aObjetoPlanoSeguro(valor: unknown): unknown {
  if (valor === null || typeof valor !== "object") return valor;
  if (Array.isArray(valor)) return valor.map(aObjetoPlanoSeguro);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(valor as Record<string, unknown>)) {
    if (CLAVES_PROHIBIDAS.has(k)) continue;
    out[k] = aObjetoPlanoSeguro((valor as Record<string, unknown>)[k]);
  }
  return out;
}

/**
 * Almacén de estado por rama de sesión para `store()` / `load()` de Code Mode.
 * Acotado en número de entradas, bytes por valor y bytes totales, e inmune a prototype pollution.
 */
export class AlmacenRamaCodemode {
  readonly maxEntradas: number;
  readonly maxBytesValor: number;
  readonly maxBytesTotal: number;
  private readonly mapa = new Map<string, { readonly valor: unknown; readonly bytes: number }>();
  private bytesTotales = 0;

  constructor(opciones: OpcionesAlmacenRama = {}) {
    const maxEntradas = opciones.maxEntradas ?? MAX_ENTRADAS_STORE_DEFECTO;
    const maxBytesValor = opciones.maxBytesValor ?? MAX_BYTES_STORE_VALOR_DEFECTO;
    const maxBytesTotal = opciones.maxBytesTotal ?? MAX_BYTES_STORE_TOTAL_DEFECTO;
    if (!Number.isInteger(maxEntradas) || maxEntradas < 1) {
      throw new ErrorCodemodeEsme("maxEntradas debe ser un entero >= 1", "STORE_INVALIDO");
    }
    if (!Number.isInteger(maxBytesValor) || maxBytesValor < 64) {
      throw new ErrorCodemodeEsme("maxBytesValor debe ser un entero >= 64", "STORE_INVALIDO");
    }
    if (!Number.isInteger(maxBytesTotal) || maxBytesTotal < maxBytesValor) {
      throw new ErrorCodemodeEsme("maxBytesTotal debe ser >= maxBytesValor", "STORE_INVALIDO");
    }
    this.maxEntradas = maxEntradas;
    this.maxBytesValor = maxBytesValor;
    this.maxBytesTotal = maxBytesTotal;
  }

  get entradas(): number {
    return this.mapa.size;
  }

  get bytesUsados(): number {
    return this.bytesTotales;
  }

  obtener(clave: string): unknown {
    const err = validarClaveSegura(clave);
    if (err) return undefined;
    const entry = this.mapa.get(clave);
    return entry ? aObjetoPlanoSeguro(entry.valor) : undefined;
  }

  instantanea(): Record<string, unknown> {
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [k, v] of this.mapa) {
      out[k] = aObjetoPlanoSeguro(v.valor);
    }
    return out;
  }

  bifurcar(): AlmacenRamaCodemode {
    const copia = new AlmacenRamaCodemode({
      maxEntradas: this.maxEntradas,
      maxBytesValor: this.maxBytesValor,
      maxBytesTotal: this.maxBytesTotal,
    });
    for (const [k, v] of this.mapa) {
      copia.mapa.set(k, { valor: v.valor, bytes: v.bytes });
    }
    copia.bytesTotales = this.bytesTotales;
    return copia;
  }

  aplicarEscrituras(escrituras: {
    readonly set?: Readonly<Record<string, unknown>>;
    readonly delete?: readonly string[];
  }): ResultadoAplicacionStore {
    const rechazadas: string[] = [];
    let aplicadas = 0;
    let eliminadas = 0;

    // 1. Eliminaciones primero (liberan espacio antes de insertar nuevos valores)
    for (const clave of escrituras.delete ?? []) {
      const err = validarClaveSegura(clave);
      if (err) {
        rechazadas.push(`delete(${String(clave)}): ${err}`);
        continue;
      }
      const prev = this.mapa.get(clave);
      if (prev) {
        this.bytesTotales -= prev.bytes;
        this.mapa.delete(clave);
        eliminadas++;
      }
    }

    // 2. Inserciones/actualizaciones con validación estricta de clave, prototipos y cotas
    const entradasSet = escrituras.set ? Object.keys(escrituras.set) : [];
    for (const clave of entradasSet) {
      const errClave = validarClaveSegura(clave);
      if (errClave) {
        rechazadas.push(`store(${clave}): ${errClave}`);
        continue;
      }
      const bruto = escrituras.set![clave];
      const clonado = clonarSeguroSinPrototipo(bruto);
      if (!clonado.ok) {
        rechazadas.push(`store(${clave}): ${clonado.motivo}`);
        continue;
      }
      const serializado = JSON.stringify(clonado.valor);
      if (serializado === undefined) {
        rechazadas.push(`store(${clave}): valor no serializable`);
        continue;
      }
      const bytes = Buffer.byteLength(clave, "utf8") + Buffer.byteLength(serializado, "utf8");
      if (bytes > this.maxBytesValor) {
        rechazadas.push(`store(${clave}): excede maxBytesValor (${bytes} > ${this.maxBytesValor})`);
        continue;
      }
      const prev = this.mapa.get(clave);
      const nuevasEntradas = prev ? this.mapa.size : this.mapa.size + 1;
      if (nuevasEntradas > this.maxEntradas) {
        rechazadas.push(`store(${clave}): excede maxEntradas (${this.maxEntradas})`);
        continue;
      }
      const nuevoTotal = this.bytesTotales - (prev?.bytes ?? 0) + bytes;
      if (nuevoTotal > this.maxBytesTotal) {
        rechazadas.push(`store(${clave}): excede maxBytesTotal (${nuevoTotal} > ${this.maxBytesTotal})`);
        continue;
      }
      this.mapa.set(clave, { valor: clonado.valor, bytes });
      this.bytesTotales = nuevoTotal;
      aplicadas++;
    }

    return { ok: rechazadas.length === 0, aplicadas, eliminadas, rechazadas };
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Descubrimiento diferido con Okapi BM25 (contrato compatible con pi-coding-agent)
// ═════════════════════════════════════════════════════════════════════════════

export interface ToolSearchDocument {
  readonly name: string;
  readonly text: string;
  readonly namespaceText?: string;
}

export interface ToolSearchMatch {
  readonly name: string;
  readonly score: number;
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "de", "del", "el", "en", "for", "from",
  "in", "is", "it", "la", "las", "los", "of", "on", "or", "para", "por", "that", "the", "to", "un", "una", "with", "y",
]);

/** Segmentación Unicode con fronteras camelCase/snake_case y filtrado de stop words. */
export function tokenizarBusquedaHerramienta(texto: string): string[] {
  const separado = texto
    .normalize("NFKC")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-./:]+/g, " ")
    .toLowerCase();
  const crudos = separado.match(/[\p{L}\p{N}]+/gu) ?? [];
  const res: string[] = [];
  for (const t of crudos) {
    if (t.length < 2 || STOP_WORDS.has(t)) continue;
    const stem = t.length > 4 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t;
    res.push(stem);
  }
  return res;
}

function recolectarTextoEsquema(esquema: unknown, acc: string[], prof = 0): void {
  if (prof > 6 || !esquema || typeof esquema !== "object") return;
  const obj = esquema as Record<string, unknown>;
  if (typeof obj["description"] === "string") acc.push(obj["description"]);
  if (obj["properties"] && typeof obj["properties"] === "object" && !Array.isArray(obj["properties"])) {
    for (const [k, v] of Object.entries(obj["properties"] as Record<string, unknown>)) {
      acc.push(k);
      recolectarTextoEsquema(v, acc, prof + 1);
    }
  }
  if (obj["items"]) recolectarTextoEsquema(obj["items"], acc, prof + 1);
}

export function crearDocumentoBusquedaHerramienta(
  h: Pick<HerramientaCodemodeEsme, "nombre" | "descripcion" | "inputSchema" | "espacioNombres">,
): ToolSearchDocument {
  const partes = [h.descripcion];
  recolectarTextoEsquema(h.inputSchema, partes);
  const ns = h.espacioNombres
    ? [h.espacioNombres.nombre, h.espacioNombres.descripcion, h.espacioNombres.instrucciones].filter(Boolean).join(" ")
    : undefined;
  return {
    name: h.nombre,
    text: partes.join(" "),
    ...(ns ? { namespaceText: ns } : {}),
  };
}

/**
 * Ranker Okapi BM25 sobre metadatos de herramientas (contrato compatible con `Bm25Ranker` de `pi-coding-agent`):
 * - Coincidencia exacta por nombre ocupa siempre el primer lugar.
 * - Mayor cobertura de términos de consulta prevalece sobre repeticiones de un solo término.
 * - Coincidencias en el nombre ponderan más que en la descripción; los empates preservan el orden documental.
 */
export class Bm25RankerEsme {
  private readonly k1: number;
  private readonly b: number;

  constructor(opciones: { readonly k1?: number; readonly b?: number } = {}) {
    this.k1 = opciones.k1 !== undefined && Number.isFinite(opciones.k1) && opciones.k1 >= 0 ? opciones.k1 : 1.2;
    this.b = opciones.b !== undefined && Number.isFinite(opciones.b) && opciones.b >= 0 && opciones.b <= 1 ? opciones.b : 0.75;
  }

  rank(query: string, documents: readonly ToolSearchDocument[], limit = 8): ToolSearchMatch[] {
    if (!query.trim() || documents.length === 0 || !Number.isInteger(limit) || limit <= 0) return [];
    const consultaNorm = query.trim().toLowerCase();
    const terminos = [...new Set(tokenizarBusquedaHerramienta(query))];
    if (terminos.length === 0) return [];

    const docs = documents.map((d, idx) => {
      const nameToks = tokenizarBusquedaHerramienta(d.name);
      const textToks = tokenizarBusquedaHerramienta(d.text);
      const nsToks = d.namespaceText ? tokenizarBusquedaHerramienta(d.namespaceText) : [];
      const tfText = new Map<string, number>();
      for (const t of textToks) tfText.set(t, (tfText.get(t) ?? 0) + 1);
      return {
        idx,
        doc: d,
        nameSet: new Set(nameToks),
        nsSet: new Set(nsToks),
        tfText,
        lenText: Math.max(1, textToks.length),
      };
    });

    const avgLen = docs.reduce((s, d) => s + d.lenText, 0) / docs.length;
    const N = docs.length;
    const df = new Map<string, number>();
    for (const term of terminos) {
      let c = 0;
      for (const d of docs) {
        if (d.nameSet.has(term) || d.tfText.has(term) || d.nsSet.has(term)) c++;
      }
      df.set(term, c);
    }

    const puntuados: { idx: number; name: string; exact: boolean; coverage: number; score: number }[] = [];
    for (const d of docs) {
      const exact = d.doc.name.toLowerCase() === consultaNorm;
      let coverage = 0;
      let score = 0;
      for (const term of terminos) {
        const docFreq = df.get(term) ?? 0;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        const inName = d.nameSet.has(term);
        const tf = d.tfText.get(term) ?? 0;
        const inNs = d.nsSet.has(term);
        if (inName || tf > 0 || inNs) coverage++;
        if (inName) score += idf * 4.0;
        if (tf > 0) {
          const num = tf * (this.k1 + 1);
          const den = tf + this.k1 * (1 - this.b + this.b * (d.lenText / avgLen));
          score += idf * (num / den);
        }
        if (inNs) score += idf * 1.25;
      }
      if (exact || coverage > 0) {
        puntuados.push({
          idx: d.idx,
          name: d.doc.name,
          exact,
          coverage,
          score: exact ? score + 1000 : Number(score.toFixed(6)),
        });
      }
    }

    puntuados.sort((a, b) => {
      if (a.exact !== b.exact) return a.exact ? -1 : 1;
      if (b.coverage !== a.coverage) return b.coverage - a.coverage;
      if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
      return a.idx - b.idx;
    });

    return puntuados.slice(0, limit).map(({ name, score }) => ({ name, score }));
  }
}

export function buscarHerramientasBm25(
  consulta: string,
  herramientas: readonly Pick<HerramientaCodemodeEsme, "nombre" | "descripcion" | "inputSchema" | "espacioNombres">[],
  limite = 8,
): ToolSearchMatch[] {
  const ranker = new Bm25RankerEsme();
  const docs = herramientas.map(crearDocumentoBusquedaHerramienta);
  return ranker.rank(consulta, docs, limite);
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. Motor Code Mode QuickJS-WASI gobernado por Esme
// ═════════════════════════════════════════════════════════════════════════════

const TOKENS_CLAVE_RUTA = new Set([
  "path", "paths", "filepath", "filepaths", "filename", "filenames",
  "file", "files", "ruta", "rutas", "archivo", "archivos", "fichero", "ficheros",
  "dir", "dirs", "directory", "directories", "folder", "folders",
  "carpeta", "carpetas", "directorio", "directorios",
  "cwd", "workdir", "workingdir", "workingdirectory",
  "dest", "dst", "destino", "destination", "origen", "source", "src",
  "targetfile", "targetpath", "sourcefile", "sourcepath",
  "inputfile", "inputpath", "outputfile", "outputpath",
]);
const CLAVES_RUTA_CONDICIONAL = new Set(["uri", "url", "target", "location", "ubicacion"]);
const TOKENS_EFECTO_EJECUTAR = new Set([
  "bash", "sh", "zsh", "shell", "exec", "execute", "ejecutar", "run", "spawn",
  "command", "cmd", "powershell", "pwsh", "terminal", "subprocess", "eval",
]);
const TOKENS_EFECTO_RED = new Set([
  "http", "https", "fetch", "curl", "wget", "web", "request", "net", "network",
  "red", "socket", "download", "upload", "webhook",
]);
const TOKENS_EFECTO_ESCRIBIR = new Set([
  "write", "escribir", "edit", "editar", "multiedit", "delete", "borrar", "remove", "rm",
  "unlink", "rmdir", "patch", "modify", "modificar", "update", "actualizar", "create", "crear",
  "mkdir", "append", "rename", "renombrar", "move", "mv", "copy", "cp", "chmod", "chown",
  "truncate", "save", "guardar",
]);
const CLAVES_ORDEN_ESTANDAR = new Set([
  "command", "orden", "cmd", "script", "shellcommand", "cmdline", "commandline",
]);
const MAX_CODIGO_BYTES = 256 * 1024;

function tokenizarIdentificador(texto: string): string[] {
  return texto
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function esClaveRuta(clave: string | undefined, valor: string): boolean {
  const limpio = valor.trim();
  if (!limpio) return false;
  if (/^file:/i.test(limpio)) return true;
  if (!clave) return false;
  const norm = clave.toLowerCase().replace(/[_-]/g, "");
  if (TOKENS_CLAVE_RUTA.has(norm)) return true;
  const tokens = tokenizarIdentificador(clave);
  if (tokens.some((t) => TOKENS_CLAVE_RUTA.has(t))) return true;
  if (CLAVES_RUTA_CONDICIONAL.has(norm) && /^(?:file:|\/|~|\.\.?\/)/i.test(limpio)) return true;
  return false;
}

function expandirYResolverRuta(
  valor: string,
  carpeta: string,
): { readonly ok: true; readonly ruta: string } | { readonly ok: false; readonly motivo: string } {
  if (valor.includes("\u0000")) {
    return { ok: false, motivo: "ruta contiene byte NUL (falla cerrado)" };
  }
  const limpio = valor.trim();
  if (/^file:/i.test(limpio)) {
    try {
      const desdeUri = fileURLToPath(limpio);
      if (desdeUri.includes("\u0000")) {
        return { ok: false, motivo: "URI file:// contiene byte NUL (falla cerrado)" };
      }
      return { ok: true, ruta: path.resolve(desdeUri) };
    } catch {
      return { ok: false, motivo: `URI file:// inválida o remota no permitida (${limpio.slice(0, 80)})` };
    }
  }
  if (limpio === "~") return { ok: true, ruta: homedir() };
  if (limpio.startsWith("~/")) return { ok: true, ruta: path.resolve(homedir(), limpio.slice(2)) };
  if (limpio.startsWith("~")) {
    return { ok: false, motivo: `expansión de tilde de otro usuario no permitida (${limpio.slice(0, 64)})` };
  }
  return { ok: true, ruta: path.isAbsolute(limpio) ? path.resolve(limpio) : path.resolve(carpeta, limpio) };
}

function inferirRutasDeArgs(
  args: Record<string, unknown>,
  carpeta: string,
): { readonly ok: true; readonly rutas: string[] } | { readonly ok: false; readonly motivo: string } {
  const rutas: string[] = [];
  let errorRuta: string | undefined;
  const recoger = (valor: unknown, clave: string | undefined, prof: number): void => {
    if (errorRuta || prof > 6 || valor === null || valor === undefined) return;
    if (typeof valor === "string") {
      if (esClaveRuta(clave, valor)) {
        const res = expandirYResolverRuta(valor, carpeta);
        if (!res.ok) {
          errorRuta = res.motivo;
          return;
        }
        rutas.push(res.ruta);
      }
      return;
    }
    if (Array.isArray(valor)) {
      for (const item of valor) {
        recoger(item, clave, prof + 1);
        if (errorRuta) return;
      }
      return;
    }
    if (typeof valor === "object") {
      for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
        recoger(v, k, prof + 1);
        if (errorRuta) return;
      }
    }
  };
  recoger(args, undefined, 0);
  if (errorRuta) return { ok: false, motivo: errorRuta };
  return { ok: true, rutas };
}

function inferirEfectosPorDefecto(herramienta: string): readonly Efecto[] {
  const tokens = tokenizarIdentificador(herramienta);
  const efectos: Efecto[] = [];
  if (tokens.some((t) => TOKENS_EFECTO_EJECUTAR.has(t))) efectos.push("ejecutar");
  if (tokens.some((t) => TOKENS_EFECTO_RED.has(t))) efectos.push("red");
  if (tokens.some((t) => TOKENS_EFECTO_ESCRIBIR.has(t))) efectos.push("escribir");
  return efectos.length > 0 ? efectos : ["leer"];
}

function inferirOrdenDeArgs(efectos: readonly Efecto[], args: Record<string, unknown>): string | undefined {
  if (!efectos.includes("ejecutar")) return undefined;
  for (const [k, v] of Object.entries(args)) {
    const norm = k.toLowerCase().replace(/[_-]/g, "");
    if (!CLAVES_ORDEN_ESTANDAR.has(norm)) continue;
    if (typeof v === "string") return v;
    if (Array.isArray(v) && v.length > 0 && v.every((x): x is string => typeof x === "string")) {
      return v.join(" ");
    }
  }
  return undefined;
}

async function autorizarLlamadaFailClosed(o: {
  readonly politica?: Politica;
  readonly autorizar?: (llamada: LlamadaEvaluable, ctx: ContextoPolitica) => Decision | Promise<Decision>;
  readonly aprobador?: Aprobador;
  readonly llamada: LlamadaEvaluable;
  readonly ctx: ContextoPolitica;
  readonly idLlamada: string;
  readonly senal: AbortSignal;
}): Promise<{ readonly permitida: boolean; readonly decision: Decision }> {
  const denegar = (motivo: string): { readonly permitida: false; readonly decision: Decision } => ({
    permitida: false,
    decision: { accion: "denegar", perfil: "solo-lectura", motivo },
  });

  if (o.senal.aborted) return denegar("ejecución abortada");

  let decision: Decision;
  try {
    decision = o.autorizar
      ? await o.autorizar(o.llamada, o.ctx)
      : await o.politica!.decidir(o.llamada, o.ctx);
  } catch (err) {
    return denegar(`política lanzó error (falla cerrado): ${(err as Error).message}`);
  }

  if (!decision || (decision.accion !== "permitir" && decision.accion !== "preguntar" && decision.accion !== "denegar")) {
    return denegar("decisión de política inválida (falla cerrado)");
  }
  if (decision.accion === "permitir") return { permitida: true, decision };
  if (decision.accion === "denegar") return { permitida: false, decision };

  // `preguntar`: falla cerrado si no hay aprobador o si responde cualquier cosa distinta de permitir.
  if (!o.aprobador) {
    return denegar(`requiere aprobación humana sin aprobador activo (${decision.motivo})`);
  }
  try {
    const resp = await o.aprobador.pedir(
      {
        id: `apr-${o.idLlamada}`,
        idLlamada: o.idLlamada,
        herramienta: o.llamada.herramienta,
        parametros: o.llamada.parametros,
        ...(o.llamada.orden !== undefined ? { orden: o.llamada.orden } : {}),
        motivo: decision.motivo,
        perfil: decision.perfil,
        red: decision.red === true,
        ...(decision.prefijo ? { prefijo: decision.prefijo } : {}),
        respuestasPosibles: decision.prefijo ? ["permitir-una-vez", "permitir-prefijo", "denegar"] : ["permitir-una-vez", "denegar"],
        vence: Date.now() + 30_000,
      },
      o.senal,
    );
    if (resp?.respuesta === "permitir-una-vez" || resp?.respuesta === "permitir-prefijo") {
      if (resp.respuesta === "permitir-prefijo" && decision.prefijo) {
        o.politica?.recordar?.({ prefijo: decision.prefijo, accion: "permitir", ...(decision.red ? { red: true } : {}) });
      }
      return { permitida: true, decision: { ...decision, accion: "permitir" } };
    }
    return denegar(resp?.razon ?? "aprobación denegada por la persona");
  } catch (err) {
    return denegar(`aprobador falló (falla cerrado): ${(err as Error).message}`);
  }
}

function truncarUtf8(texto: string, maxBytes: number, sufijo = "… [truncado]"): string {
  if (maxBytes <= 0) return "";
  if (Buffer.byteLength(texto, "utf8") <= maxBytes) return texto;
  const bytesSufijo = Buffer.byteLength(sufijo, "utf8");
  if (maxBytes <= bytesSufijo) {
    return Buffer.from(sufijo, "utf8").subarray(0, maxBytes).toString("utf8");
  }
  const limite = maxBytes - bytesSufijo;
  let fin = Math.min(texto.length, limite);
  while (fin > 0 && Buffer.byteLength(texto.slice(0, fin), "utf8") > limite) {
    fin = Math.max(0, fin - Math.max(1, Math.ceil((Buffer.byteLength(texto.slice(0, fin), "utf8") - limite) / 3)));
  }
  // Evita partir un par sustituto UTF-16 por la mitad.
  if (fin > 0) {
    const code = texto.charCodeAt(fin - 1);
    if (code >= 0xd800 && code <= 0xdbff) fin--;
  }
  return `${texto.slice(0, fin)}${sufijo}`;
}

const AVISO_IMAGEN_OMITIDA = "[imagen omitida por límite de salida]";
const BYTES_AVISO_IMAGEN = Buffer.byteLength(AVISO_IMAGEN_OMITIDA, "utf8");

function truncarSalida(items: readonly CodemodeOutputItem[], maxBytesSalida: number): CodemodeOutputItem[] {
  const res: CodemodeOutputItem[] = [];
  let usados = 0;
  for (const item of items) {
    if (item.type === "text") {
      const b = Buffer.byteLength(item.text, "utf8");
      if (usados + b <= maxBytesSalida) {
        res.push(item);
        usados += b;
      } else {
        const resto = Math.max(0, maxBytesSalida - usados);
        if (resto >= 24) {
          const textoCortado = truncarUtf8(item.text, resto, "… [truncado]");
          res.push({ ...item, text: textoCortado });
          usados += Buffer.byteLength(textoCortado, "utf8");
        }
        break;
      }
    } else {
      const b = Buffer.byteLength(item.data, "utf8");
      if (usados + b <= maxBytesSalida) {
        res.push(item);
        usados += b;
      } else {
        const resto = Math.max(0, maxBytesSalida - usados);
        if (resto >= BYTES_AVISO_IMAGEN) {
          res.push({ type: "text", text: AVISO_IMAGEN_OMITIDA });
          usados += BYTES_AVISO_IMAGEN;
        }
        break;
      }
    }
  }
  return res;
}

/**
 * Ejecutor Code Mode gobernado por Esme sobre QuickJS-WASI (`@earendil-works/pi-codemode`).
 * Reutilizable entre varios scripts de una misma sesión/rama compartiendo su `AlmacenRamaCodemode`.
 */
export class MotorCodemodeEsme {
  private readonly opciones: OpcionesCodemodeEsme;
  private readonly carpeta: string;
  private readonly timeoutMs: number;
  private readonly memoryLimitBytes: number;
  private readonly maxLlamadasAnidadas: number;
  private readonly maxBytesSalida: number;
  readonly almacen: AlmacenRamaCodemode;

  constructor(opciones: OpcionesCodemodeEsme) {
    if (!opciones.politica && !opciones.autorizar) {
      throw new ErrorCodemodeEsme(
        "MotorCodemodeEsme exige `politica` (politica-real) o `autorizar` fail-closed.",
        "SIN_POLITICA",
      );
    }
    if (!opciones.carpeta || typeof opciones.carpeta !== "string") {
      throw new ErrorCodemodeEsme("carpeta obligatoria en MotorCodemodeEsme.", "CONFIG_INVALIDA");
    }
    const timeoutMs = opciones.timeoutMs ?? TIMEOUT_DEFECTO_MS;
    if (!Number.isInteger(timeoutMs) || timeoutMs < TIMEOUT_MIN_MS || timeoutMs > TIMEOUT_MAX_MS) {
      throw new ErrorCodemodeEsme(
        `timeoutMs debe ser un entero entre ${TIMEOUT_MIN_MS} y ${TIMEOUT_MAX_MS} (recibido: ${String(timeoutMs)}).`,
        "CONFIG_INVALIDA",
      );
    }
    const memoryLimitBytes = opciones.memoryLimitBytes ?? MEMORIA_DEFECTO_BYTES;
    if (!Number.isInteger(memoryLimitBytes) || memoryLimitBytes < MEMORIA_MIN_BYTES || memoryLimitBytes > MEMORIA_MAX_BYTES) {
      throw new ErrorCodemodeEsme(
        `memoryLimitBytes debe ser un entero entre ${MEMORIA_MIN_BYTES} y ${MEMORIA_MAX_BYTES} (recibido: ${String(memoryLimitBytes)}).`,
        "CONFIG_INVALIDA",
      );
    }
    const maxLlamadasAnidadas = opciones.maxLlamadasAnidadas ?? MAX_LLAMADAS_DEFECTO;
    if (!Number.isInteger(maxLlamadasAnidadas) || maxLlamadasAnidadas < 1 || maxLlamadasAnidadas > MAX_LLAMADAS_TOPE) {
      throw new ErrorCodemodeEsme(
        `maxLlamadasAnidadas debe ser un entero entre 1 y ${MAX_LLAMADAS_TOPE} (recibido: ${String(maxLlamadasAnidadas)}).`,
        "CONFIG_INVALIDA",
      );
    }
    const maxBytesSalida = opciones.maxBytesSalida ?? MAX_OUTPUT_CHARS;
    if (!Number.isInteger(maxBytesSalida) || maxBytesSalida < 64) {
      throw new ErrorCodemodeEsme("maxBytesSalida debe ser un entero >= 64.", "CONFIG_INVALIDA");
    }

    const nombresVistos = new Set<string>();
    const idsJsVistos = new Set<string>();
    for (const h of opciones.herramientas) {
      if (!ID_HERRAMIENTA.test(h.nombre)) {
        throw new ErrorCodemodeEsme(`Nombre de herramienta inválido: ${h.nombre}`, "HERRAMIENTA_INVALIDA");
      }
      const jsId = toCodemodeIdentifier(h.nombre);
      if (nombresVistos.has(h.nombre) || idsJsVistos.has(jsId)) {
        throw new ErrorCodemodeEsme(`Colisión de herramienta en Code Mode: ${h.nombre} (${jsId})`, "HERRAMIENTA_INVALIDA");
      }
      nombresVistos.add(h.nombre);
      idsJsVistos.add(jsId);
    }

    this.opciones = opciones;
    this.carpeta = path.resolve(opciones.carpeta);
    this.timeoutMs = timeoutMs;
    this.memoryLimitBytes = memoryLimitBytes;
    this.maxLlamadasAnidadas = maxLlamadasAnidadas;
    this.maxBytesSalida = maxBytesSalida;
    this.almacen = opciones.almacen ?? new AlmacenRamaCodemode();
  }

  /** Renderiza las declaraciones TypeScript de las herramientas disponibles para el prompt del modelo. */
  generarDeclaracionesTs(): string {
    const tools: CodemodeTool[] = this.opciones.herramientas.map((h) => ({
      name: h.nombre,
      description: h.descripcion,
      ...(h.inputSchema ? { inputSchema: h.inputSchema } : {}),
      ...(h.outputSchema ? { outputSchema: h.outputSchema } : {}),
      execute: () => undefined,
    }));
    return renderDeclarations({ tools });
  }

  /** Busca herramientas (activas + diferidas) usando Okapi BM25 sin contaminar el prefijo del prompt. */
  buscarHerramientas(consulta: string, limite = 8): ToolSearchMatch[] {
    const todas = [...this.opciones.herramientas, ...(this.opciones.herramientasDiferidas ?? [])];
    return buscarHerramientasBm25(consulta, todas, limite);
  }

  /** Ejecuta un script JS dentro de una VM QuickJS-WASI efímera aplicando todas las puertas de Esme. */
  async ejecutar(
    codigo: string,
    opcionesEjecucion: { readonly senal?: AbortSignal; readonly timeoutMs?: number; readonly parentToolCallId?: string } = {},
  ): Promise<ResultadoCodemodeEsme> {
    if (typeof codigo !== "string" || Buffer.byteLength(codigo, "utf8") > MAX_CODIGO_BYTES) {
      throw new ErrorCodemodeEsme(`codigo debe ser string y no superar ${MAX_CODIGO_BYTES} bytes.`, "CONFIG_INVALIDA");
    }
    const t0 = Date.now();
    const timeoutMs = opcionesEjecucion.timeoutMs ?? this.timeoutMs;
    if (!Number.isInteger(timeoutMs) || timeoutMs < TIMEOUT_MIN_MS || timeoutMs > TIMEOUT_MAX_MS) {
      throw new ErrorCodemodeEsme(`timeoutMs de ejecución inválido: ${String(timeoutMs)}`, "CONFIG_INVALIDA");
    }
    const parentId = opcionesEjecucion.parentToolCallId ?? this.opciones.parentToolCallId ?? `cm-${t0}`;
    const turno = this.opciones.turno ?? 1;

    let llamadasAnidadas = 0;
    let llamadasPermitidas = 0;
    let llamadasBloqueadasPolitica = 0;
    let llamadasBloqueadasSuministro = 0;
    let llamadasBloqueadasLimite = 0;
    let llamadasBloqueadasEconomizador = 0;
    let bytesEntrada = 0;
    let detenidaPorEconomizador = false;
    let seqEvento = 0;
    const registrosLlamadas: RegistroLlamadaAnidada[] = [];
    const intervencionesEconomizador: IntervencionRedireccion[] = [];

    const herramientasSandbox: CodemodeTool[] = this.opciones.herramientas.map((h) => ({
      name: h.nombre,
      description: h.descripcion,
      ...(h.inputSchema ? { inputSchema: h.inputSchema } : {}),
      ...(h.outputSchema ? { outputSchema: h.outputSchema } : {}),
      execute: async (argsBrutos, vmCtx) => {
        const tCall = Date.now();
        // Incremento SÍNCRONO antes de cualquier `await`: bloquea bypass por `Promise.all` concurrente.
        const numLlamada = ++llamadasAnidadas;
        const idLlamada = `${parentId}/${numLlamada}`;

        if (numLlamada > this.maxLlamadasAnidadas) {
          llamadasBloqueadasLimite++;
          const motivo = `límite de llamadas anidadas excedido (${numLlamada} > ${this.maxLlamadasAnidadas})`;
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "bloqueada-limite",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo,
          });
          throw new Error(motivo);
        }

        if (detenidaPorEconomizador) {
          llamadasBloqueadasEconomizador++;
          const motivo = "ejecución detenida por VigilanteEconomizador (bucle estéril detectado)";
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "bloqueada-economizador",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo,
          });
          throw new Error(motivo);
        }

        // Sanitiza argumentos contra prototype pollution
        const argsClonados = clonarSeguroSinPrototipo(argsBrutos === undefined ? {} : argsBrutos);
        if (!argsClonados.ok || argsClonados.valor === null || typeof argsClonados.valor !== "object" || Array.isArray(argsClonados.valor)) {
          llamadasBloqueadasPolitica++;
          const motivo = `argumentos inválidos para ${h.nombre}: ${argsClonados.ok ? "se esperaba un objeto JSON" : argsClonados.motivo}`;
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "bloqueada-politica",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo,
          });
          throw new Error(motivo);
        }
        const argsSeguros = aObjetoPlanoSeguro(argsClonados.valor) as Record<string, unknown>;

        // Puerta (a): Política determinista de Esme (politica-real / autorizar fail-closed)
        const efectos: readonly Efecto[] = h.efectos ?? inferirEfectosPorDefecto(h.nombre);
        let rutasRes: { readonly ok: true; readonly rutas: string[] } | { readonly ok: false; readonly motivo: string };
        if (h.extraerRutas) {
          try {
            const crudas = h.extraerRutas(argsSeguros);
            const normalizadas: string[] = [];
            let falloRuta: string | undefined;
            for (const r of crudas) {
              const exp = expandirYResolverRuta(r, this.carpeta);
              if (!exp.ok) {
                falloRuta = exp.motivo;
                break;
              }
              normalizadas.push(exp.ruta);
            }
            rutasRes = falloRuta ? { ok: false, motivo: falloRuta } : { ok: true, rutas: normalizadas };
          } catch (err) {
            rutasRes = { ok: false, motivo: `extraerRutas falló (falla cerrado): ${(err as Error).message}` };
          }
        } else {
          rutasRes = inferirRutasDeArgs(argsSeguros, this.carpeta);
        }
        if (!rutasRes.ok) {
          llamadasBloqueadasPolitica++;
          const motivo = `denegada por política: ${rutasRes.motivo}`;
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "bloqueada-politica",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo,
          });
          throw new Error(motivo);
        }
        const rutas = rutasRes.rutas;
        const orden = h.extraerOrden ? h.extraerOrden(argsSeguros) : inferirOrdenDeArgs(efectos, argsSeguros);
        const aut = await autorizarLlamadaFailClosed({
          ...(this.opciones.politica ? { politica: this.opciones.politica } : {}),
          ...(this.opciones.autorizar ? { autorizar: this.opciones.autorizar } : {}),
          ...(this.opciones.aprobador ? { aprobador: this.opciones.aprobador } : {}),
          llamada: {
            herramienta: h.nombre,
            efectos,
            rutas,
            parametros: argsSeguros,
            ...(orden !== undefined ? { orden } : {}),
          },
          ctx: { carpeta: this.carpeta, turno },
          idLlamada,
          senal: vmCtx.signal,
        });

        if (!aut.permitida) {
          llamadasBloqueadasPolitica++;
          const motivo = `denegada por política: ${aut.decision.motivo}`;
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "bloqueada-politica",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo,
          });
          throw new Error(motivo);
        }

        // Si la llamada ejecuta una orden con rutas explícitas (p. ej. `cwd: "~/.ssh"`), `politica-real`
        // evalúa solo la orden en su rama `ejecutar`; verificamos además las rutas como lectura para bloquear secretos.
        if (this.opciones.politica && !this.opciones.autorizar && efectos.includes("ejecutar") && rutas.length > 0) {
          const autRutas = await autorizarLlamadaFailClosed({
            politica: this.opciones.politica,
            ...(this.opciones.aprobador ? { aprobador: this.opciones.aprobador } : {}),
            llamada: {
              herramienta: h.nombre,
              efectos: ["leer"],
              rutas,
              parametros: argsSeguros,
            },
            ctx: { carpeta: this.carpeta, turno },
            idLlamada: `${idLlamada}:rutas`,
            senal: vmCtx.signal,
          });
          if (!autRutas.permitida) {
            llamadasBloqueadasPolitica++;
            const motivo = `denegada por política: ${autRutas.decision.motivo}`;
            registrosLlamadas.push({
              idLlamada,
              parentToolCallId: parentId,
              herramienta: h.nombre,
              estado: "bloqueada-politica",
              duracionMs: Date.now() - tCall,
              bytesResultado: 0,
              motivo,
            });
            throw new Error(motivo);
          }
        }

        // Puerta (b): Verificación de suministro opcional (GuardiaSuministro) — AND estricto fail-closed:
        // el verificador global del host SIEMPRE corre aunque la herramienta aporte el suyo propio.
        const ejecutarVerifSum = async (
          fn: () => Promise<VerificacionSuministroAnidada> | VerificacionSuministroAnidada,
        ): Promise<VerificacionSuministroAnidada> => {
          try {
            const res = await fn();
            if (!res || res.permitido !== true) {
              return { permitido: false, motivo: res?.motivo ?? "verificación fallida" };
            }
            return { permitido: true };
          } catch (e: unknown) {
            return { permitido: false, motivo: (e as Error)?.message || String(e) };
          }
        };

        const verificadoresSum: Array<() => Promise<VerificacionSuministroAnidada> | VerificacionSuministroAnidada> = [];
        if (this.opciones.verificarSuministro) {
          verificadoresSum.push(() => this.opciones.verificarSuministro!(h.nombre, argsSeguros));
        }
        if (h.verificarSuministro) {
          verificadoresSum.push(() => h.verificarSuministro!());
        }
        for (const verificar of verificadoresSum) {
          const verifSum = await ejecutarVerifSum(verificar);
          if (!verifSum.permitido) {
            llamadasBloqueadasSuministro++;
            const motivo = `bloqueada por guardia de suministro: ${verifSum.motivo ?? "verificación fallida"}`;
            registrosLlamadas.push({
              idLlamada,
              parentToolCallId: parentId,
              herramienta: h.nombre,
              estado: "bloqueada-suministro",
              duracionMs: Date.now() - tCall,
              bytesResultado: 0,
              motivo,
            });
            throw new Error(motivo);
          }
        }

        // Puerta (c): VigilanteEconomizador — registra inicio de llamada anidada
        this.opciones.vigilante?.observarEvento({
          n: ++seqEvento,
          sesion: parentId,
          tipo: "herramienta.llamada",
          turno,
          en: Date.now(),
          idLlamada,
          herramienta: h.nombre,
          parametros: argsSeguros,
        });

        llamadasPermitidas++;
        try {
          const resultado = await h.ejecutar(argsSeguros, {
            carpeta: this.carpeta,
            senal: vmCtx.signal,
            decision: aut.decision,
            idLlamada,
            parentToolCallId: parentId,
          });
          const serializado = JSON.stringify(resultado ?? null) ?? "null";
          const bytesRes = Buffer.byteLength(serializado, "utf8");
          bytesEntrada += bytesRes;

          const interv = this.opciones.vigilante?.observarEvento({
            n: ++seqEvento,
            sesion: parentId,
            tipo: "herramienta.resultado",
            turno,
            en: Date.now(),
            idLlamada,
            ok: true,
            salida: serializado.slice(0, 200),
          });
          if (interv) {
            intervencionesEconomizador.push(interv);
            if (this.opciones.detenerEnIntervencionEconomizador !== false) detenidaPorEconomizador = true;
          }

          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "ok",
            duracionMs: Date.now() - tCall,
            bytesResultado: bytesRes,
          });
          return resultado;
        } catch (err) {
          const msg = (err as Error).message || String(err);
          const interv = this.opciones.vigilante?.observarEvento({
            n: ++seqEvento,
            sesion: parentId,
            tipo: "herramienta.resultado",
            turno,
            en: Date.now(),
            idLlamada,
            ok: false,
            salida: msg.slice(0, 200),
          });
          if (interv) {
            intervencionesEconomizador.push(interv);
            if (this.opciones.detenerEnIntervencionEconomizador !== false) detenidaPorEconomizador = true;
          }
          registrosLlamadas.push({
            idLlamada,
            parentToolCallId: parentId,
            herramienta: h.nombre,
            estado: "error",
            duracionMs: Date.now() - tCall,
            bytesResultado: 0,
            motivo: msg,
          });
          throw err;
        }
      },
    }));

    const globalsSandbox: CodemodeTool[] = [];
    if (this.opciones.exponerBusquedaHerramientas) {
      globalsSandbox.push({
        name: "searchTools",
        description: "Busca herramientas diferidas por consulta BM25 sin exponer sus definiciones completas al contexto.",
        signature: "(query: string, limit?: number): Promise<Array<{ name: string; score: number }>>",
        spread: true,
        execute: (args) => {
          const arr = Array.isArray(args) ? args : [args];
          const query = typeof arr[0] === "string" ? arr[0] : "";
          const lim = typeof arr[1] === "number" && Number.isInteger(arr[1]) && arr[1] > 0 ? Math.min(arr[1], 32) : 8;
          return this.buscarHerramientas(query, lim);
        },
      });
    }

    const sandbox = new CodemodeSandbox({
      tools: herramientasSandbox,
      ...(globalsSandbox.length > 0 ? { globals: globalsSandbox } : {}),
      timeoutMs,
      memoryLimitBytes: this.memoryLimitBytes,
    });

    try {
      const res = await sandbox.execute(codigo, {
        ...(opcionesEjecucion.senal ? { signal: opcionesEjecucion.senal } : {}),
        timeoutMs,
        store: this.almacen.instantanea(),
      });

      const storeRechazadas: string[] = [];
      if (res.ok && res.storeWrites) {
        const aplicado = this.almacen.aplicarEscrituras(res.storeWrites);
        storeRechazadas.push(...aplicado.rechazadas);
      }

      const valorSeguro = res.ok ? clonarSeguroSinPrototipo(res.value) : { ok: true as const, valor: undefined };
      let valorFinal = valorSeguro.ok ? aObjetoPlanoSeguro(valorSeguro.valor) : undefined;
      let bytesValor = valorFinal !== undefined ? Buffer.byteLength(JSON.stringify(valorFinal) ?? "", "utf8") : 0;
      if (bytesValor > this.maxBytesSalida) {
        const crudo = JSON.stringify(valorFinal) ?? "";
        let limite = Math.max(24, this.maxBytesSalida - 2);
        let cortado = truncarUtf8(crudo, limite, "… [valor truncado]");
        while (limite > 24 && Buffer.byteLength(JSON.stringify(cortado), "utf8") > this.maxBytesSalida) {
          limite = Math.max(24, Math.floor(limite * 0.75));
          cortado = truncarUtf8(crudo, limite, "… [valor truncado]");
        }
        valorFinal = cortado;
        bytesValor = Buffer.byteLength(JSON.stringify(valorFinal), "utf8");
      }
      const presupuestoSalida = Math.max(0, this.maxBytesSalida - bytesValor);
      const salidaTruncada = truncarSalida(res.output, presupuestoSalida);
      const bytesOutput = salidaTruncada.reduce(
        (acc, it) => acc + Buffer.byteLength(it.type === "text" ? it.text : it.data, "utf8"),
        0,
      );
      const bytesSalida = bytesValor + bytesOutput;
      const ratioCompresion =
        bytesEntrada === 0
          ? 1
          : bytesSalida > 0
            ? Number((bytesEntrada / bytesSalida).toFixed(2))
            : bytesEntrada;

      return {
        ok: res.ok,
        valor: valorFinal,
        salida: salidaTruncada,
        ...(!res.ok
          ? {
              error: {
                tipo: res.error.kind,
                ...(res.error.name ? { nombre: res.error.name } : {}),
                mensaje: res.error.message,
              },
            }
          : {}),
        bytesEntrada,
        bytesSalida,
        ratioCompresion,
        llamadasAnidadas,
        llamadasPermitidas,
        llamadasBloqueadasPolitica,
        llamadasBloqueadasSuministro,
        llamadasBloqueadasLimite,
        llamadasBloqueadasEconomizador,
        registrosLlamadas,
        intervencionesEconomizador,
        storeRechazadas,
        duracionMs: Date.now() - t0,
      };
    } finally {
      await sandbox.close().catch(() => undefined);
    }
  }
}

/** Atajo de un solo uso para ejecutar un script en QuickJS-WASI y cerrar el worker limpiamente. */
export async function ejecutarCodemodeEsme(
  codigo: string,
  opciones: OpcionesCodemodeEsme & { readonly senal?: AbortSignal },
): Promise<ResultadoCodemodeEsme> {
  const motor = new MotorCodemodeEsme(opciones);
  return await motor.ejecutar(codigo, { ...(opciones.senal ? { senal: opciones.senal } : {}) });
}

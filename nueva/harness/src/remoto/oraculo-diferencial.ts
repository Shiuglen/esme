// Oráculo diferencial de equivalencia para proyectos sin pruebas (absorbe la invariante de rust-anything, Apache-2.0).
// Usa la versión «antes» como oráculo de verdad, ejecuta un corpus determinista + entradas borde (CLI, stdin, JSON,
// números límite, cadenas vacías, UTF-8) en jaulas aisladas (`AislamientoBwrap` o `PoolNodosEjecucion`) contra «antes»
// y «después», y emite una certificación SHA-256 de equivalencia observable o el primer contraejemplo mínimo reproducible.
import { createHash, randomBytes } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import type { PerfilAislamiento } from "../contratos/index.js";
import { AislamientoBwrap, type Aislamiento } from "../aislamiento/index.js";
import { diferenciaIntegridad, huellaIntegridad } from "../dirigir/integridad.js";
import type { PoolNodosEjecucion, TareaPool } from "./pool-nodos.js";
import { citarShellPosix, ErrorSeguridadSsh, filtrarEntornoRemoto } from "./transporte-ssh.js";

export type CategoriaCasoDiferencial =
  | "base"
  | "vacio"
  | "limites-numericos"
  | "json"
  | "utf8"
  | "argumentos-cli"
  | "error"
  | "aleatorio-determinista"
  | "personalizado";

export type CasoDiferencial = {
  readonly id: string;
  readonly categoria: CategoriaCasoDiferencial;
  readonly args: readonly string[];
  readonly stdin?: string;
  readonly descripcion?: string;
};

export type ModoCorpusDiferencial = "cli" | "json" | "numerico" | "texto" | "completo";

export type OpcionesGeneradorCorpus = {
  /** Semilla entera determinista (por defecto `20261128`). */
  readonly semilla?: number;
  /** Tipo de entradas borde a generar (por defecto `"completo"`). */
  readonly modo?: ModoCorpusDiferencial;
  /** Número de casos adicionales pseudoaleatorios deterministas (por defecto `6`). */
  readonly casosAleatorios?: number;
  /** Casos propios del usuario (se ejecutan primero y siempre se conservan). */
  readonly casosPersonalizados?: readonly CasoDiferencial[];
  /** Argumentos fijos antepuestos a cada caso generado (p. ej. un subcomando). */
  readonly prefijoArgs?: readonly string[];
};

export type ModoComparacionStderr = "exacto" | "normalizado" | "forma-error";

export type PatronNormalizacion = {
  readonly patron: RegExp;
  readonly reemplazo: string;
};

export type FormaErrorObservable = {
  readonly hayError: boolean;
  readonly clase: string;
  readonly codigoSalida: number | null;
};

export type ObservacionDiferencial = {
  readonly codigoSalida: number | null;
  readonly stdout: string;
  readonly stderrCrudo: string;
  readonly stderrNormalizado: string;
  readonly formaError: FormaErrorObservable;
  readonly ms: number;
  readonly aislado: boolean;
  readonly errorInfra?: string;
};

export type CampoDivergente = "codigoSalida" | "stdout" | "stderr" | "formaError" | "infraestructura";

export type ResultadoCasoDiferencial = {
  readonly casoId: string;
  readonly categoria: CategoriaCasoDiferencial;
  readonly equivalente: boolean;
  readonly camposDivergentes: readonly CampoDivergente[];
  readonly huellaAntes: string;
  readonly huellaDespues: string;
  readonly antes: ObservacionDiferencial;
  readonly despues: ObservacionDiferencial;
};

export type ContraejemploMinimo = {
  readonly casoOriginalId: string;
  readonly categoria: CategoriaCasoDiferencial;
  readonly args: readonly string[];
  readonly stdin: string;
  readonly minimizado: boolean;
  readonly pasosMinimizacion: number;
  readonly camposDivergentes: readonly CampoDivergente[];
  readonly antes: ObservacionDiferencial;
  readonly despues: ObservacionDiferencial;
};

export type EspecificacionObjetivo =
  | { readonly argv: readonly string[]; readonly comando?: never }
  | { readonly comando: string; readonly argv?: never };

export type OpcionesOraculoDiferencial = {
  readonly carpetaAntes: string;
  readonly carpetaDespues: string;
  /** Cómo invocar el programa/módulo en «antes». */
  readonly objetivoAntes: EspecificacionObjetivo;
  /** Cómo invocar el programa/módulo en «después» (por defecto idéntico a `objetivoAntes`). */
  readonly objetivoDespues?: EspecificacionObjetivo;
  /** Corpus explícito; si se omite se genera con `generarCorpusDiferencial(generador)`. */
  readonly corpus?: readonly CasoDiferencial[];
  readonly generador?: OpcionesGeneradorCorpus;
  /** Aislamiento local (por defecto `new AislamientoBwrap()`). Mutuamente opcional con `pool`. */
  readonly aislamiento?: Aislamiento;
  /** Pool multi-nodo (si se entrega, ejecuta las jaulas en paralelo con work-stealing). */
  readonly pool?: PoolNodosEjecucion;
  /** Perfil de aislamiento (por defecto `"solo-lectura"` para máxima seguridad). */
  readonly perfil?: Exclude<PerfilAislamiento, "completo">;
  readonly plazoPorCasoMs?: number;
  readonly topeSalida?: number;
  readonly entornoExtra?: Readonly<Record<string, string>>;
  readonly modoComparacionStderr?: ModoComparacionStderr;
  readonly normalizarRutasEnStdout?: boolean;
  readonly normalizarLineasStack?: boolean;
  readonly patronesNormalizacion?: readonly PatronNormalizacion[];
  /** Minimiza el primer contraejemplo encontrado mediante bisección determinista (por defecto `true`). */
  readonly minimizarContraejemplo?: boolean;
  readonly maxPasosMinimizacion?: number;
  readonly senal?: AbortSignal;
};

export type ResumenCasoCertificado = {
  readonly casoId: string;
  readonly categoria: CategoriaCasoDiferencial;
  readonly equivalente: boolean;
  readonly camposDivergentes: readonly CampoDivergente[];
  readonly huellaAntes: string;
  readonly huellaDespues: string;
};

export type CertificacionOraculoDiferencial = {
  readonly version: 1;
  readonly equivalente: boolean;
  readonly semilla: number;
  readonly modoComparacionStderr: ModoComparacionStderr;
  readonly totalCasos: number;
  readonly casosEquivalentes: number;
  readonly casosDivergentes: number;
  readonly casosErrorInfra: number;
  readonly integridadCarpetasIntacta: boolean;
  readonly huellaCarpetaAntes: string;
  readonly huellaCarpetaDespues: string;
  readonly resumenCasos: readonly ResumenCasoCertificado[];
  readonly contraejemploMinimo?: ContraejemploMinimo;
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
};

export type ResultadoOraculoDiferencial = {
  readonly certificacion: CertificacionOraculoDiferencial;
  readonly resultados: readonly ResultadoCasoDiferencial[];
};

const SEMILLA_POR_DEFECTO = 20261128;
const PLAZO_CASO_DEFECTO_MS = 15_000;
const TOPE_SALIDA_ORACULO = 2 * 1024 * 1024;
const PATRON_CLASE_ERROR = /\b(TypeError|RangeError|SyntaxError|ReferenceError|URIError|EvalError|AssertionError|AggregateError|Error|Exception|Panic|ENOENT|EACCES|EINVAL|EISDIR|EPERM|EPIPE|ERR_[A-Z0-9_]+)\b/;

/** JSON canónico portable (claves ordenadas por código UTF-16, sin `localeCompare`, con guarda contra ciclos). */
function jsonCanonicoPortable(x: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") return Number.isFinite(x) ? JSON.stringify(x) : JSON.stringify(String(x));
  if (typeof x !== "object") return JSON.stringify(x);
  if (vistos.has(x)) throw new Error("ciclo detectado al serializar JSON canónico");
  vistos.add(x);
  try {
    if (Array.isArray(x)) return `[${x.map((item) => jsonCanonicoPortable(item, vistos)).join(",")}]`;
    const o = x as Record<string, unknown>;
    const claves = Object.keys(o)
      .filter((k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${claves.map((k) => `${JSON.stringify(k)}:${jsonCanonicoPortable(o[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(x);
  }
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}

function validarEntero(v: number, campo: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isFinite(v) || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${campo} debe ser un entero entre ${min} y ${max} (recibido: ${String(v)})`);
  }
  return v;
}

/** PRNG determinista mulberry32 (sin depender de Math.random). */
function crearPrng(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validarCaso(caso: CasoDiferencial): void {
  if (!caso.id || caso.id.trim() === "") throw new Error("todo caso diferencial debe tener un id no vacío");
  if (!Array.isArray(caso.args)) throw new Error(`args inválidos en caso ${caso.id}`);
  for (const a of caso.args) {
    if (typeof a !== "string" || a.includes("\0")) {
      throw new ErrorSeguridadSsh("NUL_EN_CASO_DIFERENCIAL", `argumento inválido o con byte NUL en caso ${caso.id}`);
    }
  }
  if (caso.stdin !== undefined && (typeof caso.stdin !== "string" || caso.stdin.includes("\0"))) {
    throw new ErrorSeguridadSsh("NUL_EN_CASO_DIFERENCIAL", `stdin inválido o con byte NUL en caso ${caso.id}`);
  }
}

/** Genera un corpus determinista de entradas borde (vacíos, números límite, JSON, UTF-8, CLI y casos semilla). */
export function generarCorpusDiferencial(opciones: OpcionesGeneradorCorpus = {}): readonly CasoDiferencial[] {
  const semilla = validarEntero(opciones.semilla ?? SEMILLA_POR_DEFECTO, "semilla", 0, 0xffffffff);
  const modo = opciones.modo ?? "completo";
  const casosAleatorios = validarEntero(opciones.casosAleatorios ?? 6, "casosAleatorios", 0, 200);
  const prefijo = [...(opciones.prefijoArgs ?? [])];
  for (const p of prefijo) {
    if (p.includes("\0")) throw new ErrorSeguridadSsh("NUL_EN_PREFIJO", "prefijoArgs no puede contener bytes NUL");
  }

  const lista: CasoDiferencial[] = [];
  const ids = new Set<string>();
  const agregar = (caso: CasoDiferencial) => {
    validarCaso(caso);
    if (ids.has(caso.id)) throw new Error(`id de caso diferencial duplicado: ${caso.id}`);
    ids.add(caso.id);
    lista.push(caso);
  };

  for (const personalizado of opciones.casosPersonalizados ?? []) {
    agregar(personalizado);
  }

  const conPrefijo = (args: readonly string[]) => [...prefijo, ...args];
  const incluye = (m: Exclude<ModoCorpusDiferencial, "completo">) => modo === "completo" || modo === m;

  // 1. Casos vacíos / base
  agregar({ id: "vacio-sin-args", categoria: "vacio", args: conPrefijo([]), stdin: "", descripcion: "sin argumentos ni entrada" });
  agregar({ id: "vacio-espacios", categoria: "vacio", args: conPrefijo([]), stdin: "   \t\n\n", descripcion: "solo espacios y saltos" });

  // 2. Límites numéricos
  if (incluye("numerico")) {
    for (const [sufijo, val] of [
      ["cero", "0"],
      ["menos-cero", "-0"],
      ["uno", "1"],
      ["menos-uno", "-1"],
      ["int32-max", "2147483647"],
      ["int32-min", "-2147483648"],
      ["safe-max", "9007199254740991"],
      ["decimal", "3.141592653589793"],
    ] as const) {
      agregar({ id: `num-${sufijo}`, categoria: "limites-numericos", args: conPrefijo([val]), stdin: `${val}\n` });
    }
  }

  // 3. Entradas JSON (válidas y malformadas)
  if (incluye("json")) {
    const payloads: readonly [string, string][] = [
      ["objeto-vacio", "{}"],
      ["lista-vacia", "[]"],
      ["nulo", "null"],
      ["anidado", '{"a":1,"b":[-1,0,true,false,""],"c":{"u":"café"}}'],
      ["malformado", "{clave_sin_cierre"],
    ];
    for (const [sufijo, cuerpo] of payloads) {
      agregar({
        id: `json-${sufijo}`,
        categoria: sufijo === "malformado" ? "error" : "json",
        args: conPrefijo([]),
        stdin: `${cuerpo}\n`,
      });
    }
  }

  // 4. UTF-8, saltos CRLF y metacaracteres seguros (nunca deben inyectar shell)
  if (incluye("texto")) {
    agregar({ id: "utf8-espanol-emoji", categoria: "utf8", args: conPrefijo(["¡Hola, ñandú! 🚀"]), stdin: "áéíóúñÑüÜ 日本語 café\u0301\n" });
    agregar({ id: "utf8-crlf", categoria: "utf8", args: conPrefijo([]), stdin: "linea1\r\nlinea2\r\n" });
    agregar({ id: "utf8-metacaracteres", categoria: "utf8", args: conPrefijo(["a'b\"c;d$(echo_no)`id`"]), stdin: "texto 'con' \"comillas\" y $VAR\n" });
  }

  // 5. Argumentos CLI borde
  if (incluye("cli")) {
    agregar({ id: "cli-arg-vacio", categoria: "argumentos-cli", args: conPrefijo([""]), stdin: "" });
    agregar({ id: "cli-flag-invalida", categoria: "error", args: conPrefijo(["--esme-bandera-inexistente-xyz"]), stdin: "" });
    agregar({ id: "cli-doble-guion", categoria: "argumentos-cli", args: conPrefijo(["--", "-literal"]), stdin: "" });
  }

  // 6. Casos aleatorios deterministas por semilla
  const rnd = crearPrng(semilla);
  const alfabeto = ["a", "Z", "0", "9", "-", "_", " ", "ñ", "é", "日", "🚀", "'", '"', "\\", "\n"];
  const enterosBorde = [0, 1, -1, 42, -42, 255, 65535, 2147483647, -2147483648];
  for (let i = 0; i < casosAleatorios; i++) {
    const tipo = i % 3;
    if (tipo === 0) {
      const n1 = enterosBorde[Math.floor(rnd() * enterosBorde.length)]!;
      const n2 = Math.floor((rnd() - 0.5) * 10_000);
      agregar({
        id: `rnd-${String(i + 1).padStart(2, "0")}`,
        categoria: "aleatorio-determinista",
        args: conPrefijo([String(n1), String(n2)]),
        stdin: JSON.stringify({ n1, n2, i }) + "\n",
      });
    } else if (tipo === 1) {
      const largo = 1 + Math.floor(rnd() * 32);
      let s = "";
      for (let j = 0; j < largo; j++) s += alfabeto[Math.floor(rnd() * alfabeto.length)]!;
      agregar({
        id: `rnd-${String(i + 1).padStart(2, "0")}`,
        categoria: "aleatorio-determinista",
        args: conPrefijo([s.replace(/\n/g, " ")]),
        stdin: `${s}\n`,
      });
    } else {
      const items = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () =>
        enterosBorde[Math.floor(rnd() * enterosBorde.length)]!,
      );
      agregar({
        id: `rnd-${String(i + 1).padStart(2, "0")}`,
        categoria: "aleatorio-determinista",
        args: conPrefijo([]),
        stdin: JSON.stringify({ items, etiqueta: `caso-${i}`, vacio: "" }) + "\n",
      });
    }
  }

  return lista;
}

/** Normaliza `stderr` (rutas de jaula/carpeta, CRLF, timestamps, líneas de stack) para comparaciones observables estables. */
export function normalizarStderr(
  stderr: string,
  opciones: {
    readonly rutasACubrir?: readonly string[];
    readonly normalizarLineasStack?: boolean;
    readonly patronesExtra?: readonly PatronNormalizacion[];
  } = {},
): string {
  let texto = stderr.replace(/\r\n/g, "\n");
  // Ordena rutas de mayor a menor longitud para evitar reemplazos parciales
  const rutas = [...(opciones.rutasACubrir ?? [])].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const r of rutas) {
    texto = texto.split(r).join("<CARPETA>");
  }
  // Rutas efímeras de copias locales/remotas (cualquier profundidad bajo /tmp)
  texto = texto.replace(/\/tmp\/(?:[A-Za-z0-9._-]+\/)*esme-[A-Za-z0-9._-]+\/trabajo/g, "<CARPETA>");
  // Timestamps ISO-8601
  texto = texto.replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g, "<TIEMPO>");
  // Direcciones hexadecimales de puntero
  texto = texto.replace(/\b0x[0-9a-fA-F]{6,}\b/g, "<HEX>");
  if (opciones.normalizarLineasStack !== false) {
    // Números de línea y columna en trazas (ej. `archivo.ts:42:13` -> `archivo.ts:<L>:<C>`)
    texto = texto.replace(/(\.[a-zA-Z0-9]{1,6}):\d+:\d+/g, "$1:<L>:<C>");
    texto = texto.replace(/(\.[a-zA-Z0-9]{1,6}):\d+\b/g, "$1:<L>");
  }
  for (const p of opciones.patronesExtra ?? []) {
    texto = texto.replace(p.patron, p.reemplazo);
  }
  return texto.trim();
}

/** Extrae la forma estructural de error observable (clase/código + indicador de fallo). */
export function extraerFormaError(codigoSalida: number | null, stderrNormalizado: string): FormaErrorObservable {
  if (codigoSalida === 0) {
    return { hayError: false, clase: "ninguno", codigoSalida: 0 };
  }
  const m = PATRON_CLASE_ERROR.exec(stderrNormalizado);
  const clase = m ? m[1]! : codigoSalida === null ? "sin-codigo" : `codigo-${codigoSalida}`;
  return { hayError: true, clase, codigoSalida };
}

function construirOrdenEnvoltorio(objetivo: EspecificacionObjetivo, argsCaso: readonly string[], nonce: string): string {
  let invocacion: string;
  if ("argv" in objetivo && objetivo.argv !== undefined) {
    if (objetivo.argv.length === 0) throw new Error("objetivo.argv no puede estar vacío");
    invocacion = [...objetivo.argv, ...argsCaso].map(citarShellPosix).join(" ");
  } else {
    if (!objetivo.comando || objetivo.comando.trim() === "") throw new Error("objetivo.comando no puede estar vacío");
    const argsCitados = argsCaso.map(citarShellPosix).join(" ");
    invocacion = `/bin/sh -c ${citarShellPosix(objetivo.comando)} -- ${argsCitados}`;
  }

  const ini = `__ESME_ORACULO_${nonce}_INI__`;
  const fin = `__ESME_ORACULO_${nonce}_FIN__`;
  return [
    "set +e",
    'OUT_F=$(mktemp /tmp/esme-orac-out-XXXXXX)',
    'ERR_F=$(mktemp /tmp/esme-orac-err-XXXXXX)',
    'trap \'rm -f -- "$OUT_F" "$ERR_F"\' EXIT',
    `${invocacion} >"$OUT_F" 2>"$ERR_F"`,
    "RC=$?",
    `printf '\\n%s\\n' ${citarShellPosix(ini)}`,
    'printf "RC=%s\\n" "$RC"',
    'printf "CWD_B64="; printf "%s" "$PWD" | base64 | tr -d "\\n\\r"; printf "\\n"',
    'printf "OUT_B64="; base64 < "$OUT_F" | tr -d "\\n\\r"; printf "\\n"',
    'printf "ERR_B64="; base64 < "$ERR_F" | tr -d "\\n\\r"; printf "\\n"',
    `printf '%s\\n' ${citarShellPosix(fin)}`,
    "exit 0",
  ].join("\n");
}

function parsearEnvoltorio(
  salida: string,
  nonce: string,
  ms: number,
  aislado: boolean,
  normOpts: Parameters<typeof normalizarStderr>[1],
  normalizarRutasEnStdout: boolean,
): ObservacionDiferencial {
  const ini = `__ESME_ORACULO_${nonce}_INI__`;
  const fin = `__ESME_ORACULO_${nonce}_FIN__`;
  const iIni = salida.lastIndexOf(ini);
  const iFin = iIni >= 0 ? salida.indexOf(fin, iIni + ini.length) : -1;
  if (iIni < 0 || iFin < 0) {
    return {
      codigoSalida: null,
      stdout: "",
      stderrCrudo: salida,
      stderrNormalizado: normalizarStderr(salida, normOpts),
      formaError: { hayError: true, clase: "infra-envoltorio", codigoSalida: null },
      ms,
      aislado,
      errorInfra: "no se recibió el sobre de observación completo desde la jaula",
    };
  }
  const cuerpo = salida.slice(iIni + ini.length, iFin);
  const kv = new Map<string, string>();
  for (const linea of cuerpo.split(/\r?\n/)) {
    const eq = linea.indexOf("=");
    if (eq > 0) kv.set(linea.slice(0, eq).trim(), linea.slice(eq + 1).trim());
  }
  const rcStr = kv.get("RC");
  const codigoSalida = rcStr !== undefined && /^-?\d+$/.test(rcStr) ? Number.parseInt(rcStr, 10) : null;
  if (codigoSalida === null || !kv.has("OUT_B64") || !kv.has("ERR_B64")) {
    return {
      codigoSalida: null,
      stdout: "",
      stderrCrudo: salida,
      stderrNormalizado: normalizarStderr(salida, normOpts),
      formaError: { hayError: true, clase: "infra-envoltorio", codigoSalida: null },
      ms,
      aislado,
      errorInfra: "sobre de observación malformado (faltan RC, OUT_B64 o ERR_B64)",
    };
  }
  const cwdReal = kv.has("CWD_B64")
    ? Buffer.from(kv.get("CWD_B64")!, "base64").toString("utf8")
    : (kv.get("CWD") ?? "");
  const rutasEfectivas = [...(normOpts?.rutasACubrir ?? []), ...(cwdReal ? [cwdReal] : [])];
  const normEfectiva = { ...normOpts, rutasACubrir: rutasEfectivas };
  let stdout = Buffer.from(kv.get("OUT_B64")!, "base64").toString("utf8");
  const stderrCrudo = Buffer.from(kv.get("ERR_B64")!, "base64").toString("utf8");
  if (normalizarRutasEnStdout && rutasEfectivas.length > 0) {
    for (const r of [...rutasEfectivas].filter(Boolean).sort((a, b) => b.length - a.length)) {
      stdout = stdout.split(r).join("<CARPETA>");
    }
  }
  const stderrNormalizado = normalizarStderr(stderrCrudo, normEfectiva);
  return {
    codigoSalida,
    stdout,
    stderrCrudo,
    stderrNormalizado,
    formaError: extraerFormaError(codigoSalida, stderrNormalizado),
    ms,
    aislado,
  };
}

function huellaObservacion(obs: ObservacionDiferencial, modoStderr: ModoComparacionStderr): string {
  const base =
    modoStderr === "exacto"
      ? { codigoSalida: obs.codigoSalida, stdout: obs.stdout, stderr: obs.stderrCrudo, formaError: obs.formaError }
      : modoStderr === "normalizado"
        ? { codigoSalida: obs.codigoSalida, stdout: obs.stdout, stderr: obs.stderrNormalizado, formaError: obs.formaError }
        : { codigoSalida: obs.codigoSalida, stdout: obs.stdout, formaError: obs.formaError };
  return sha256Hex(jsonCanonicoPortable(base));
}

/** Compara dos observaciones según la política configurada (`codigoSalida`, `stdout`, `stderr`, `formaError`). */
export function compararObservaciones(
  antes: ObservacionDiferencial,
  despues: ObservacionDiferencial,
  modoStderr: ModoComparacionStderr = "normalizado",
): { readonly equivalente: boolean; readonly camposDivergentes: readonly CampoDivergente[] } {
  const campos: CampoDivergente[] = [];
  if (antes.errorInfra || despues.errorInfra) {
    campos.push("infraestructura");
    return { equivalente: false, camposDivergentes: campos };
  }
  if (antes.codigoSalida !== despues.codigoSalida) campos.push("codigoSalida");
  if (antes.stdout !== despues.stdout) campos.push("stdout");
  if (antes.formaError.hayError !== despues.formaError.hayError || antes.formaError.clase !== despues.formaError.clase) {
    campos.push("formaError");
  }
  if (modoStderr === "exacto" && antes.stderrCrudo !== despues.stderrCrudo) {
    campos.push("stderr");
  } else if (modoStderr === "normalizado" && antes.stderrNormalizado !== despues.stderrNormalizado) {
    campos.push("stderr");
  }
  return { equivalente: campos.length === 0, camposDivergentes: campos };
}

/** Recalcula y verifica la huella SHA-256 de una certificación diferencial emitida previamente. */
export function verificarCertificacionOraculo(cert: CertificacionOraculoDiferencial): {
  readonly valida: boolean;
  readonly huellaEsperada: string;
  readonly huellaCalculada: string;
} {
  if (!cert || typeof cert !== "object" || !cert.huella || typeof cert.huella.valor !== "string") {
    return { valida: false, huellaEsperada: "", huellaCalculada: "" };
  }
  const { huella, ...cuerpo } = cert;
  const calculada = sha256Hex(jsonCanonicoPortable(cuerpo));
  return {
    valida: huella.algoritmo === "sha256" && huella.valor === calculada,
    huellaEsperada: huella.valor,
    huellaCalculada: calculada,
  };
}

/** Ejecuta el oráculo diferencial comparando «antes» y «después» en jaulas aisladas y certifica equivalencia o contraejemplo mínimo. */
export async function ejecutarOraculoDiferencial(
  opciones: OpcionesOraculoDiferencial,
): Promise<ResultadoOraculoDiferencial> {
  const realAntes = await realpath(opciones.carpetaAntes);
  const realDespues = await realpath(opciones.carpetaDespues);
  if (!(await stat(realAntes)).isDirectory()) throw new Error(`carpetaAntes no es un directorio: ${opciones.carpetaAntes}`);
  if (!(await stat(realDespues)).isDirectory()) throw new Error(`carpetaDespues no es un directorio: ${opciones.carpetaDespues}`);

  const perfil = opciones.perfil ?? "solo-lectura";
  if (perfil !== "solo-lectura" && perfil !== "escritura-en-copia") {
    throw new ErrorSeguridadSsh(
      "PERFIL_NO_AISLADO",
      `el oráculo diferencial exige perfil aislado ("solo-lectura" o "escritura-en-copia"); recibido: ${String(perfil)}`,
    );
  }
  const modoStderr = opciones.modoComparacionStderr ?? "normalizado";
  const plazoPorCasoMs = validarEntero(opciones.plazoPorCasoMs ?? PLAZO_CASO_DEFECTO_MS, "plazoPorCasoMs", 50, 15 * 60_000);
  const topeSalida = validarEntero(opciones.topeSalida ?? TOPE_SALIDA_ORACULO, "topeSalida", 1024, 32 * 1024 * 1024);
  const maxPasosMin = validarEntero(opciones.maxPasosMinimizacion ?? 12, "maxPasosMinimizacion", 0, 50);
  const entornoExtraSeguro = opciones.entornoExtra ? filtrarEntornoRemoto({}, opciones.entornoExtra) : undefined;

  const semilla = validarEntero(opciones.generador?.semilla ?? SEMILLA_POR_DEFECTO, "semilla", 0, 0xffffffff);
  const corpus = opciones.corpus ? [...opciones.corpus] : [...generarCorpusDiferencial({ ...opciones.generador, semilla })];
  if (corpus.length === 0) throw new Error("el corpus diferencial no puede estar vacío");
  const idsVistos = new Set<string>();
  for (const c of corpus) {
    validarCaso(c);
    if (idsVistos.has(c.id)) throw new Error(`id de caso diferencial duplicado: ${c.id}`);
    idsVistos.add(c.id);
  }

  const objetivoAntes = opciones.objetivoAntes;
  const objetivoDespues = opciones.objetivoDespues ?? opciones.objetivoAntes;
  const aislamiento = opciones.pool ? undefined : (opciones.aislamiento ?? new AislamientoBwrap());
  const normOpts = {
    rutasACubrir: [realAntes, realDespues, opciones.carpetaAntes, opciones.carpetaDespues],
    normalizarLineasStack: opciones.normalizarLineasStack !== false,
    patronesExtra: opciones.patronesNormalizacion,
  };
  const normalizarStdout = opciones.normalizarRutasEnStdout === true;

  // Huellas SHA-256 de ambas carpetas ANTES de correr cualquier jaula
  const [huellaAntesInicial, huellaDespuesInicial] = await Promise.all([
    huellaIntegridad(realAntes),
    huellaIntegridad(realDespues),
  ]);

  const ejecutarUno = async (
    lado: "antes" | "despues",
    args: readonly string[],
    stdin: string,
  ): Promise<ObservacionDiferencial> => {
    const nonce = randomBytes(8).toString("hex");
    const carpeta = lado === "antes" ? realAntes : realDespues;
    const objetivo = lado === "antes" ? objetivoAntes : objetivoDespues;
    const orden = construirOrdenEnvoltorio(objetivo, args, nonce);

    if (opciones.pool) {
      const lote = await opciones.pool.ejecutarLote(
        [
          {
            id: `${lado}-${nonce}`,
            carpeta,
            orden,
            perfil,
            red: false,
            plazoMs: plazoPorCasoMs,
            topeSalida,
            entornoExtra: entornoExtraSeguro,
            entrada: stdin,
          },
        ],
        { senal: opciones.senal },
      );
      const r = lote.resultados[0]!.resultado;
      if (r.noEjecutada || r.vencio || r.abortado || r.truncada || r.codigo !== 0) {
        return {
          codigoSalida: null,
          stdout: "",
          stderrCrudo: r.salida,
          stderrNormalizado: normalizarStderr(r.salida, normOpts),
          formaError: { hayError: true, clase: r.vencio ? "timeout" : r.abortado ? "abortado" : "infra", codigoSalida: null },
          ms: r.ms,
          aislado: r.aislado,
          errorInfra: r.noEjecutada ?? (r.vencio ? "timeout en jaula" : r.abortado ? "abortado" : r.truncada ? "salida truncada" : `código envoltorio ${String(r.codigo)}`),
        };
      }
      return parsearEnvoltorio(r.salida, nonce, r.ms, r.aislado, normOpts, normalizarStdout);
    }

    const r = await aislamiento!.ejecutar(orden, perfil, {
      carpeta,
      red: false,
      plazoMs: plazoPorCasoMs,
      topeSalida,
      entornoExtra: entornoExtraSeguro,
      entrada: stdin,
      senal: opciones.senal,
    });
    if (r.noEjecutada || r.vencio || r.abortado || r.truncada || r.codigo !== 0) {
      return {
        codigoSalida: null,
        stdout: "",
        stderrCrudo: r.salida,
        stderrNormalizado: normalizarStderr(r.salida, normOpts),
        formaError: { hayError: true, clase: r.vencio ? "timeout" : r.abortado ? "abortado" : "infra", codigoSalida: null },
        ms: r.ms,
        aislado: r.aislado,
        errorInfra: r.noEjecutada ?? (r.vencio ? "timeout en jaula" : r.abortado ? "abortado" : r.truncada ? "salida truncada" : `código envoltorio ${String(r.codigo)}`),
      };
    }
    return parsearEnvoltorio(r.salida, nonce, r.ms, r.aislado, normOpts, normalizarStdout);
  };

  const obsAntes: ObservacionDiferencial[] = [];
  const obsDespues: ObservacionDiferencial[] = [];

  if (opciones.pool) {
    // Ejecuta todo el corpus (antes + después) en paralelo en el pool multi-nodo preservando orden determinista
    const noncesAntes: string[] = [];
    const noncesDespues: string[] = [];
    const tareasPool: TareaPool[] = [];
    for (const c of corpus) {
      const nA = randomBytes(8).toString("hex");
      const nD = randomBytes(8).toString("hex");
      noncesAntes.push(nA);
      noncesDespues.push(nD);
      tareasPool.push({
        id: `antes::${c.id}`,
        carpeta: realAntes,
        orden: construirOrdenEnvoltorio(objetivoAntes, c.args, nA),
        perfil,
        red: false,
        plazoMs: plazoPorCasoMs,
        topeSalida,
        entornoExtra: entornoExtraSeguro,
        entrada: c.stdin ?? "",
      });
      tareasPool.push({
        id: `despues::${c.id}`,
        carpeta: realDespues,
        orden: construirOrdenEnvoltorio(objetivoDespues, c.args, nD),
        perfil,
        red: false,
        plazoMs: plazoPorCasoMs,
        topeSalida,
        entornoExtra: entornoExtraSeguro,
        entrada: c.stdin ?? "",
      });
    }

    const resLote = await opciones.pool.ejecutarLote(tareasPool, { senal: opciones.senal });
    for (let i = 0; i < corpus.length; i++) {
      const rA = resLote.resultados[i * 2]!.resultado;
      const rD = resLote.resultados[i * 2 + 1]!.resultado;
      const conv = (r: typeof rA, nonce: string): ObservacionDiferencial =>
        r.noEjecutada || r.vencio || r.abortado || r.truncada || r.codigo !== 0
          ? {
              codigoSalida: null,
              stdout: "",
              stderrCrudo: r.salida,
              stderrNormalizado: normalizarStderr(r.salida, normOpts),
              formaError: { hayError: true, clase: r.vencio ? "timeout" : r.abortado ? "abortado" : "infra", codigoSalida: null },
              ms: r.ms,
              aislado: r.aislado,
              errorInfra: r.noEjecutada ?? (r.vencio ? "timeout en jaula" : r.abortado ? "abortado" : r.truncada ? "salida truncada" : `código envoltorio ${String(r.codigo)}`),
            }
          : parsearEnvoltorio(r.salida, nonce, r.ms, r.aislado, normOpts, normalizarStdout);
      obsAntes.push(conv(rA, noncesAntes[i]!));
      obsDespues.push(conv(rD, noncesDespues[i]!));
    }
  } else {
    for (const c of corpus) {
      const [a, d] = await Promise.all([
        ejecutarUno("antes", c.args, c.stdin ?? ""),
        ejecutarUno("despues", c.args, c.stdin ?? ""),
      ]);
      obsAntes.push(a);
      obsDespues.push(d);
    }
  }

  const resultados: ResultadoCasoDiferencial[] = [];
  for (let i = 0; i < corpus.length; i++) {
    const c = corpus[i]!;
    const a = obsAntes[i]!;
    const d = obsDespues[i]!;
    const comp = compararObservaciones(a, d, modoStderr);
    resultados.push({
      casoId: c.id,
      categoria: c.categoria,
      equivalente: comp.equivalente,
      camposDivergentes: comp.camposDivergentes,
      huellaAntes: huellaObservacion(a, modoStderr),
      huellaDespues: huellaObservacion(d, modoStderr),
      antes: a,
      despues: d,
    });
  }

  // Minimización determinista del primer contraejemplo reproducible (sin fallos de infraestructura)
  let contraejemploMinimo: ContraejemploMinimo | undefined;
  const idxPrimerFallo = resultados.findIndex((r) => !r.equivalente && !r.camposDivergentes.includes("infraestructura"));
  if (idxPrimerFallo >= 0) {
    const casoOrig = corpus[idxPrimerFallo]!;
    const resOrig = resultados[idxPrimerFallo]!;
    let mejorArgs: readonly string[] = [...casoOrig.args];
    let mejorStdin = casoOrig.stdin ?? "";
    let mejorAntes = resOrig.antes;
    let mejorDespues = resOrig.despues;
    let mejorCampos = resOrig.camposDivergentes;
    let minimizado = false;
    let pasos = 0;

    if (opciones.minimizarContraejemplo !== false && maxPasosMin > 0 && !opciones.senal?.aborted) {
      const probarCandidato = async (argsCand: readonly string[], stdinCand: string): Promise<boolean> => {
        if (pasos >= maxPasosMin || opciones.senal?.aborted) return false;
        pasos++;
        const [a, d] = await Promise.all([
          ejecutarUno("antes", argsCand, stdinCand),
          ejecutarUno("despues", argsCand, stdinCand),
        ]);
        const comp = compararObservaciones(a, d, modoStderr);
        if (!comp.equivalente && !comp.camposDivergentes.includes("infraestructura")) {
          mejorArgs = argsCand;
          mejorStdin = stdinCand;
          mejorAntes = a;
          mejorDespues = d;
          mejorCampos = comp.camposDivergentes;
          minimizado = true;
          return true;
        }
        return false;
      };

      // 1. Intenta vaciar stdin primero si existe
      if (mejorStdin.length > 0) {
        await probarCandidato(mejorArgs, "");
      }
      // 2. Intenta vaciar args completamente (incluyendo cuando mejorArgs.length === 1) y luego reducir número de argumentos
      if (mejorArgs.length >= 1 && pasos < maxPasosMin) {
        await probarCandidato([], mejorStdin);
      }
      while (mejorArgs.length > 1 && pasos < maxPasosMin) {
        const mitad = Math.max(1, Math.floor(mejorArgs.length / 2));
        if (await probarCandidato(mejorArgs.slice(0, mitad), mejorStdin)) continue;
        if (await probarCandidato(mejorArgs.slice(mitad), mejorStdin)) continue;
        break;
      }
      // 3. Intenta biseccionar stdin por líneas o puntos de código Unicode (sin partir pares sustitutos UTF-16)
      while ([...mejorStdin].length > 1 && pasos < maxPasosMin) {
        const lineas = mejorStdin.split("\n");
        if (lineas.length > 2) {
          const midL = Math.floor(lineas.length / 2);
          if (await probarCandidato(mejorArgs, lineas.slice(0, midL).join("\n"))) continue;
          if (await probarCandidato(mejorArgs, lineas.slice(midL).join("\n"))) continue;
        }
        const cps = [...mejorStdin];
        const midC = Math.floor(cps.length / 2);
        if (midC <= 0) break;
        if (await probarCandidato(mejorArgs, cps.slice(0, midC).join(""))) continue;
        if (await probarCandidato(mejorArgs, cps.slice(midC).join(""))) continue;
        break;
      }
      // 4. Intenta acortar el argumento único hasta longitud 1/0 (por puntos de código Unicode)
      if (mejorArgs.length === 1 && [...mejorArgs[0]!].length > 0) {
        while (mejorArgs.length === 1 && [...mejorArgs[0]!].length > 0 && pasos < maxPasosMin) {
          const cps = [...mejorArgs[0]!];
          if (cps.length === 1) {
            await probarCandidato([""], mejorStdin);
            break;
          }
          const mid = Math.floor(cps.length / 2);
          if (await probarCandidato([cps.slice(0, mid).join("")], mejorStdin)) continue;
          if (await probarCandidato([cps.slice(mid).join("")], mejorStdin)) continue;
          break;
        }
      }
    }

    contraejemploMinimo = {
      casoOriginalId: casoOrig.id,
      categoria: casoOrig.categoria,
      args: mejorArgs,
      stdin: mejorStdin,
      minimizado,
      pasosMinimizacion: pasos,
      camposDivergentes: mejorCampos,
      antes: mejorAntes,
      despues: mejorDespues,
    };
  }

  // Integridad SHA-256 de ambas carpetas DESPUÉS de correr el oráculo
  const [huellaAntesFinal, huellaDespuesFinal] = await Promise.all([
    huellaIntegridad(realAntes),
    huellaIntegridad(realDespues),
  ]);
  const integridadCarpetasIntacta =
    huellaAntesInicial.sha256 === huellaAntesFinal.sha256 &&
    diferenciaIntegridad(huellaAntesInicial, huellaAntesFinal).length === 0 &&
    huellaDespuesInicial.sha256 === huellaDespuesFinal.sha256 &&
    diferenciaIntegridad(huellaDespuesInicial, huellaDespuesFinal).length === 0;

  const casosEquivalentes = resultados.filter((r) => r.equivalente).length;
  const casosErrorInfra = resultados.filter((r) => r.camposDivergentes.includes("infraestructura")).length;
  const casosDivergentes = resultados.length - casosEquivalentes - casosErrorInfra;

  const resumenCasos: ResumenCasoCertificado[] = resultados.map((r) => ({
    casoId: r.casoId,
    categoria: r.categoria,
    equivalente: r.equivalente,
    camposDivergentes: r.camposDivergentes,
    huellaAntes: r.huellaAntes,
    huellaDespues: r.huellaDespues,
  }));

  const cuerpoCert: Omit<CertificacionOraculoDiferencial, "huella"> = {
    version: 1,
    equivalente: casosDivergentes === 0 && casosErrorInfra === 0 && integridadCarpetasIntacta,
    semilla,
    modoComparacionStderr: modoStderr,
    totalCasos: resultados.length,
    casosEquivalentes,
    casosDivergentes,
    casosErrorInfra,
    integridadCarpetasIntacta,
    huellaCarpetaAntes: huellaAntesInicial.sha256,
    huellaCarpetaDespues: huellaDespuesInicial.sha256,
    resumenCasos,
    ...(contraejemploMinimo ? { contraejemploMinimo } : {}),
  };

  const certificacion: CertificacionOraculoDiferencial = {
    ...cuerpoCert,
    huella: { algoritmo: "sha256", valor: sha256Hex(jsonCanonicoPortable(cuerpoCert)) },
  };

  return { certificacion, resultados };
}

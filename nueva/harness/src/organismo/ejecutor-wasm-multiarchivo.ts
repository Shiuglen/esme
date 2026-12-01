// Ronda 23 — Ejecutor Determinista Multi-Archivo en Memoria Lineal WebAssembly (QuickJS-WASM).
// Garantías de aislamiento real (sin compartir ningún objeto con V8):
//  - Cada corrida instancia un `QuickJSRuntime` + `QuickJSContext` efímero sobre memoria lineal WASM.
//  - Límite duro de memoria (`memoryLimitBytes`, tope máximo 32 MB) y pila (`512 KiB`).
//  - `interruptHandler` dual (deadline de reloj <= 250 ms + tope de ciclos) contra `while(true){}`.
//  - Cargador de módulos ES estrictamente virtual sobre el mapa `archivos`: 0 FS del anfitrión,
//    0 red, 0 `node:*`, 0 `process`/`require`, 0 traversal (`..`) ni claves de prototipo.
//  - Liberación determinista de todos los handles/contextos/runtimes en `finally` (0 fugas WASM).
import { createHash } from "node:crypto";
import path from "node:path";
import { getQuickJS, type QuickJSWASMModule } from "quickjs-emscripten";

export const VERSION_EJECUTOR_WASM_V3 = "3.23.0" as const;
export const MEMORY_LIMIT_WASM_DEFECTO_BYTES = 32 * 1024 * 1024; // 32 MB máximo
export const MEMORY_LIMIT_WASM_MIN_BYTES = 1 * 1024 * 1024; // 1 MB mínimo
export const TIMEOUT_WASM_DEFECTO_MS = 250; // 250 ms máximo
export const TIMEOUT_WASM_MIN_MS = 10;
export const MAX_STACK_WASM_BYTES = 512 * 1024; // 512 KiB
export const MAX_ARCHIVOS_WASM = 16;
export const MAX_BYTES_ARCHIVO_WASM = 32 * 1024; // 32 KiB por archivo virtual
export const MAX_PRUEBAS_WASM = 16;
const MAX_TICKS_INTERRUPT = 40_000;

const RE_NOMBRE_ARCHIVO_WASM = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}\.(?:m?js)$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

export interface PruebaWasmEntrada {
  readonly nombre: string;
  readonly codigo: string;
}

export interface SolicitudEjecucionWasmMultiarchivo {
  readonly archivos: Readonly<Record<string, string>>;
  readonly entrada: string;
  readonly pruebas?: readonly PruebaWasmEntrada[];
  readonly memoryLimitBytes?: number;
  readonly timeoutMs?: number;
}

export interface ResultadoPruebaWasm {
  readonly nombre: string;
  readonly ok: boolean;
  readonly resultado?: string;
  readonly error?: string;
  readonly duracionMs: number;
}

export interface ResultadoEjecucionWasmMultiarchivo {
  readonly ok: boolean;
  readonly motor: "quickjs-wasm";
  readonly entrada: string;
  readonly archivosVerificados: readonly string[];
  readonly pruebasCorridas: number;
  readonly pruebasPasadas: number;
  readonly resultadosPruebas: readonly ResultadoPruebaWasm[];
  readonly salidaEntrada?: string;
  readonly logsConsola?: string;
  readonly memoriaPicoBytes: number;
  readonly memoryLimitBytes: number;
  readonly duracionMs: number;
  readonly motivoBloqueo?: "timeout" | "memoria" | "sintaxis" | "error-ejecucion" | "validacion";
  readonly error?: string;
  readonly sha256Ejecucion: string;
}

let moduloQuickJsPromesa: Promise<QuickJSWASMModule> | null = null;

async function obtenerQuickJsWasm(): Promise<QuickJSWASMModule> {
  if (!moduloQuickJsPromesa) {
    moduloQuickJsPromesa = getQuickJS().catch((err) => {
      moduloQuickJsPromesa = null;
      throw err;
    });
  }
  return moduloQuickJsPromesa;
}

export async function verificarQuickJsWasmDisponible(): Promise<boolean> {
  try {
    await obtenerQuickJsWasm();
    return true;
  } catch {
    return false;
  }
}

function normalizarRutaVirtual(cruda: string): string | null {
  if (typeof cruda !== "string") return null;
  const sinPrefijo = cruda.trim().replace(/^\.\//, "");
  if (!sinPrefijo || sinPrefijo.includes("..") || sinPrefijo.startsWith("/") || sinPrefijo.includes("\\") || sinPrefijo.includes("\0")) {
    return null;
  }
  const norm = path.posix.normalize(sinPrefijo);
  if (norm.startsWith("..") || norm.startsWith("/") || !RE_NOMBRE_ARCHIVO_WASM.test(norm)) {
    return null;
  }
  const segmentos = norm.split("/");
  if (segmentos.some((s) => CLAVES_PROTOTIPO.has(s))) return null;
  return norm;
}

function resolverImportVirtual(solicitado: string, mapa: Map<string, string>): string | null {
  if (typeof solicitado !== "string") return null;
  const limpio = solicitado.trim();
  // Rechazar imports de host (`node:*`, URLs, absolutos o traversal fuera del mapa)
  if (
    !limpio ||
    limpio.startsWith("node:") ||
    limpio.startsWith("/") ||
    /^[a-z]+:/i.test(limpio) ||
    limpio.includes("\\") ||
    limpio.includes("\0")
  ) {
    return null;
  }
  const norm = path.posix.normalize(limpio.replace(/^\.\//, ""));
  if (norm.startsWith("..")) return null;
  if (mapa.has(norm)) return norm;
  if (mapa.has(`${norm}.js`)) return `${norm}.js`;
  if (mapa.has(`${norm}.mjs`)) return `${norm}.mjs`;
  return null;
}

function clasificarErrorWasm(msg: string): "timeout" | "memoria" | "sintaxis" | "error-ejecucion" {
  const lower = msg.toLowerCase();
  if (lower.includes("interrupted")) return "timeout";
  if (lower.includes("out of memory") || lower.includes("memory") || lower.includes("stack overflow") || lower.includes("maximum call stack")) {
    return "memoria";
  }
  if (lower.includes("syntaxerror") || lower.includes("unexpected token") || lower.includes("expecting")) {
    return "sintaxis";
  }
  return "error-ejecucion";
}

function extraerMensajeErrorQuickJs(dumped: unknown): string {
  if (typeof dumped === "string") return dumped.slice(0, 220);
  if (dumped && typeof dumped === "object") {
    const obj = dumped as Record<string, unknown>;
    const nombre = typeof obj.name === "string" ? obj.name : "Error";
    const msg = typeof obj.message === "string" ? obj.message : JSON.stringify(obj);
    return `${nombre}: ${msg}`.slice(0, 220);
  }
  return String(dumped ?? "Error desconocido en QuickJS-WASM").slice(0, 220);
}

function calcularSha256Ejecucion(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
}

function formatearValorSalida(v: unknown): string {
  if (v === undefined) return "undefined";
  if (typeof v === "string") return v.slice(0, 240);
  if (typeof v === "number" || typeof v === "boolean" || v === null) return String(v);
  try {
    return JSON.stringify(v).slice(0, 240);
  } catch {
    return String(v).slice(0, 240);
  }
}

/**
 * Ejecuta uno o varios módulos JS en memoria lineal WebAssembly completamente aislada (QuickJS-WASM),
 * aplicando límites duros de RAM (<= 32 MB), pila (512 KiB) y tiempo de CPU (<= 250 ms).
 */
export async function ejecutarWasmMultiarchivo(
  solicitud: SolicitudEjecucionWasmMultiarchivo,
): Promise<ResultadoEjecucionWasmMultiarchivo> {
  const t0 = Date.now();
  const memoryLimitBytes = Math.max(
    MEMORY_LIMIT_WASM_MIN_BYTES,
    Math.min(
      MEMORY_LIMIT_WASM_DEFECTO_BYTES,
      typeof solicitud?.memoryLimitBytes === "number" && Number.isFinite(solicitud.memoryLimitBytes)
        ? Math.floor(solicitud.memoryLimitBytes)
        : MEMORY_LIMIT_WASM_DEFECTO_BYTES,
    ),
  );
  const timeoutMs = Math.max(
    TIMEOUT_WASM_MIN_MS,
    Math.min(
      TIMEOUT_WASM_DEFECTO_MS,
      typeof solicitud?.timeoutMs === "number" && Number.isFinite(solicitud.timeoutMs)
        ? Math.floor(solicitud.timeoutMs)
        : TIMEOUT_WASM_DEFECTO_MS,
    ),
  );

  const errorValidacion = (error: string): ResultadoEjecucionWasmMultiarchivo => {
    const duracionMs = Math.max(1, Date.now() - t0);
    return {
      ok: false,
      motor: "quickjs-wasm",
      entrada: String(solicitud?.entrada ?? ""),
      archivosVerificados: [],
      pruebasCorridas: 0,
      pruebasPasadas: 0,
      resultadosPruebas: [],
      memoriaPicoBytes: 0,
      memoryLimitBytes,
      duracionMs,
      motivoBloqueo: "validacion",
      error,
      sha256Ejecucion: calcularSha256Ejecucion({ ok: false, error }),
    };
  };

  if (!solicitud || typeof solicitud !== "object" || !solicitud.archivos || typeof solicitud.archivos !== "object" || Array.isArray(solicitud.archivos)) {
    return errorValidacion("Se requiere un mapa válido de `archivos` para ejecutar en QuickJS-WASM.");
  }

  const entradasCrudas = Object.entries(solicitud.archivos);
  if (entradasCrudas.length === 0) {
    return errorValidacion("El mapa `archivos` está vacío.");
  }
  if (entradasCrudas.length > MAX_ARCHIVOS_WASM) {
    return errorValidacion(`Se superó el máximo de ${MAX_ARCHIVOS_WASM} archivos virtuales permitidos.`);
  }

  const mapaArchivos = new Map<string, string>();
  for (const [nombreCrudo, contenido] of entradasCrudas) {
    if (CLAVES_PROTOTIPO.has(nombreCrudo)) {
      return errorValidacion("Nombre de archivo prohibido detectado.");
    }
    const norm = normalizarRutaVirtual(nombreCrudo);
    if (!norm) {
      return errorValidacion(`Nombre de archivo virtual inválido o inseguro: «${nombreCrudo.slice(0, 60)}»`);
    }
    if (typeof contenido !== "string") {
      return errorValidacion(`El contenido de «${norm}» debe ser texto.`);
    }
    if (Buffer.byteLength(contenido, "utf8") > MAX_BYTES_ARCHIVO_WASM) {
      return errorValidacion(`El archivo «${norm}» excede el límite seguro (${MAX_BYTES_ARCHIVO_WASM} bytes).`);
    }
    mapaArchivos.set(norm, contenido);
  }

  const entradaNorm = normalizarRutaVirtual(solicitud.entrada);
  if (!entradaNorm || !mapaArchivos.has(entradaNorm)) {
    return errorValidacion(`El archivo de entrada «${String(solicitud.entrada ?? "")}» no existe en \`archivos\`.`);
  }

  const pruebas = Array.isArray(solicitud.pruebas)
    ? solicitud.pruebas.slice(0, MAX_PRUEBAS_WASM).filter(
        (p): p is PruebaWasmEntrada =>
          Boolean(p) && typeof p.nombre === "string" && p.nombre.trim().length > 0 && typeof p.codigo === "string",
      )
    : [];

  const QuickJS = await obtenerQuickJsWasm();
  const runtime = QuickJS.newRuntime();
  let ctx: ReturnType<typeof runtime.newContext> | null = null;
  let memoriaPicoBytes = 0;

  const capturarMemoria = (): void => {
    if (!ctx) return;
    try {
      const memHandle = runtime.computeMemoryUsage();
      try {
        const dumped = ctx.dump(memHandle) as { memory_used_size?: number } | null;
        if (dumped && typeof dumped.memory_used_size === "number" && dumped.memory_used_size > memoriaPicoBytes) {
          memoriaPicoBytes = dumped.memory_used_size;
        }
      } finally {
        memHandle.dispose();
      }
    } catch {
      // Si ya estamos en OOM, mantener último pico observado
    }
  };

  try {
    runtime.setMemoryLimit(memoryLimitBytes);
    runtime.setMaxStackSize(MAX_STACK_WASM_BYTES);
    const deadline = Date.now() + timeoutMs;
    let ticks = 0;
    runtime.setInterruptHandler(() => {
      ticks++;
      return ticks > MAX_TICKS_INTERRUPT || Date.now() > deadline;
    });

    const archivosCargados = new Set<string>([entradaNorm]);
    runtime.setModuleLoader((moduleName) => {
      if (moduleName === "__esme_bootstrap__.mjs") {
        return `import * as __mod from "./${entradaNorm}";\nglobalThis.__ESME_MOD = __mod;\n`;
      }
      const resuelto = resolverImportVirtual(moduleName, mapaArchivos);
      if (!resuelto) {
        return { error: new Error(`Módulo no permitido o inexistente en caja WASM: ${moduleName}`) };
      }
      archivosCargados.add(resuelto);
      return mapaArchivos.get(resuelto)!;
    });

    ctx = runtime.newContext();

    // Instalar consola acotada ANTES de cargar cualquier módulo ES para no romper `import ... from` en línea 1
    const initConsola = ctx.evalCode(
      `(() => {
        const logs = [];
        let chars = 0;
        const push = (args) => {
          if (logs.length >= 200 || chars >= 16384) return;
          const linea = args.map((x) => {
            if (typeof x === "string") return x;
            try { return typeof x === "object" && x !== null ? JSON.stringify(x) : String(x); }
            catch { return String(x); }
          }).join(" ").slice(0, 512);
          logs.push(linea);
          chars += linea.length + 1;
        };
        globalThis.__ESME_LOGS = logs;
        if (typeof globalThis.console === "undefined") {
          globalThis.console = {
            log: (...a) => push(a),
            info: (...a) => push(a),
            warn: (...a) => push(a),
            error: (...a) => push(a),
          };
        }
      })();`,
      "__esme_console__.js",
    );
    if ("value" in initConsola && initConsola.value) initConsola.value.dispose();
    else if ("error" in initConsola && initConsola.error) initConsola.error.dispose();

    // Cargar módulo de entrada y exponer sus exportaciones en globalThis.__ESME_MOD dentro de la VM aislada
    const bootstrapCode = `import * as __mod from "./${entradaNorm}";\nglobalThis.__ESME_MOD = __mod;\n`;
    const evalEntrada = ctx.evalCode(bootstrapCode, "__esme_bootstrap__.mjs", { type: "module" });
    capturarMemoria();

    if (evalEntrada.error) {
      const errObj = ctx.dump(evalEntrada.error);
      evalEntrada.error.dispose();
      const mensajeErr = extraerMensajeErrorQuickJs(errObj);
      const motivoBloqueo = clasificarErrorWasm(mensajeErr);
      const duracionMs = Math.max(1, Date.now() - t0);
      const archivosVerificados = [...archivosCargados].sort();
      return {
        ok: false,
        motor: "quickjs-wasm",
        entrada: entradaNorm,
        archivosVerificados,
        pruebasCorridas: Math.max(1, pruebas.length),
        pruebasPasadas: 0,
        resultadosPruebas: [
          {
            nombre: `carga:${entradaNorm}`,
            ok: false,
            error: mensajeErr,
            duracionMs,
          },
        ],
        memoriaPicoBytes,
        memoryLimitBytes,
        duracionMs,
        motivoBloqueo,
        error: mensajeErr,
        sha256Ejecucion: calcularSha256Ejecucion({ entradaNorm, archivosVerificados, ok: false, mensajeErr }),
      };
    }
    evalEntrada.value.dispose();

    // Drenar posibles trabajos pendientes (acotado por el mismo interruptHandler)
    const jobsRes = runtime.executePendingJobs(32);
    if (jobsRes.error) {
      const errObj = ctx.dump(jobsRes.error);
      jobsRes.error.dispose();
      const mensajeErr = extraerMensajeErrorQuickJs(errObj);
      const duracionMs = Math.max(1, Date.now() - t0);
      const archivosVerificados = [...archivosCargados].sort();
      return {
        ok: false,
        motor: "quickjs-wasm",
        entrada: entradaNorm,
        archivosVerificados,
        pruebasCorridas: Math.max(1, pruebas.length),
        pruebasPasadas: 0,
        resultadosPruebas: [{ nombre: `jobs:${entradaNorm}`, ok: false, error: mensajeErr, duracionMs }],
        memoriaPicoBytes,
        memoryLimitBytes,
        duracionMs,
        motivoBloqueo: clasificarErrorWasm(mensajeErr),
        error: mensajeErr,
        sha256Ejecucion: calcularSha256Ejecucion({ entradaNorm, ok: false, mensajeErr }),
      };
    }
    capturarMemoria();

    // Inspeccionar resumen seguro de exportaciones, resultado global y logs capturados
    let salidaEntrada: string | undefined;
    let logsConsola: string | undefined;
    const snapRes = ctx.evalCode(
      `(() => {
        const logs = Array.isArray(globalThis.__ESME_LOGS) ? globalThis.__ESME_LOGS.join("\\n").slice(0, 16384) : "";
        let salida;
        if (globalThis.__ESME_RESULT !== undefined) salida = globalThis.__ESME_RESULT;
        else {
          const m = globalThis.__ESME_MOD || {};
          if (m.default !== undefined && typeof m.default !== "function") salida = m.default;
          else {
            const ks = Object.keys(m);
            salida = ks.length > 0 ? { exports: ks } : "ok";
          }
        }
        return { salida, logs };
      })()`,
      "__esme_inspect__.js",
    );
    if ("value" in snapRes && snapRes.value) {
      const snap = ctx.dump(snapRes.value) as { salida?: unknown; logs?: unknown } | null;
      salidaEntrada = formatearValorSalida(snap?.salida);
      if (typeof snap?.logs === "string" && snap.logs.length > 0) {
        logsConsola = snap.logs;
      }
      snapRes.value.dispose();
    } else if ("error" in snapRes && snapRes.error) {
      snapRes.error.dispose();
    }

    const archivosVerificados = [...archivosCargados].sort();

    // Si no se pasan pruebas explícitas, la carga y ejecución limpia del módulo cuenta como 1/1
    if (pruebas.length === 0) {
      const duracionMs = Math.max(1, Date.now() - t0);
      return {
        ok: true,
        motor: "quickjs-wasm",
        entrada: entradaNorm,
        archivosVerificados,
        pruebasCorridas: 1,
        pruebasPasadas: 1,
        resultadosPruebas: [
          {
            nombre: `modulo:${entradaNorm}`,
            ok: true,
            resultado: salidaEntrada,
            duracionMs,
          },
        ],
        salidaEntrada,
        ...(logsConsola ? { logsConsola } : {}),
        memoriaPicoBytes,
        memoryLimitBytes,
        duracionMs,
        sha256Ejecucion: calcularSha256Ejecucion({
          entradaNorm,
          archivosVerificados,
          salidaEntrada,
          pruebasPasadas: 1,
        }),
      };
    }

    // Ejecutar cada prueba declarada contra `mod` (`globalThis.__ESME_MOD`) con helper `assert`
    const resultadosPruebas: ResultadoPruebaWasm[] = [];
    let pruebasPasadas = 0;
    let primerMotivoBloqueo: ResultadoEjecucionWasmMultiarchivo["motivoBloqueo"];
    let primerError: string | undefined;

    for (const prueba of pruebas) {
      const tP = Date.now();
      const codigoEnvuelto = `"use strict";
(() => {
  const mod = globalThis.__ESME_MOD || {};
  const assert = (cond, msg) => { if (!cond) throw new Error(msg || "Aserción fallida"); };
  const assertEqual = (a, b, msg) => { if (a !== b) throw new Error(msg || ("Esperado " + String(b) + ", recibido " + String(a))); };
  return (function() {
    ${prueba.codigo}
  })();
})()`;

      const rPrueba = ctx.evalCode(codigoEnvuelto, `prueba-${prueba.nombre.slice(0, 32)}.js`);
      capturarMemoria();
      const durP = Math.max(1, Date.now() - tP);

      if (rPrueba.error) {
        const dumped = ctx.dump(rPrueba.error);
        rPrueba.error.dispose();
        const errMsg = extraerMensajeErrorQuickJs(dumped);
        const motivo = clasificarErrorWasm(errMsg);
        if (!primerMotivoBloqueo) {
          primerMotivoBloqueo = motivo;
          primerError = errMsg;
        }
        resultadosPruebas.push({
          nombre: prueba.nombre,
          ok: false,
          error: errMsg,
          duracionMs: durP,
        });
        // Si hubo timeout o OOM global, cortar inmediatamente el resto
        if (motivo === "timeout" || motivo === "memoria") break;
      } else {
        const val = ctx.dump(rPrueba.value);
        rPrueba.value.dispose();
        pruebasPasadas++;
        resultadosPruebas.push({
          nombre: prueba.nombre,
          ok: true,
          resultado: formatearValorSalida(val),
          duracionMs: durP,
        });
      }
    }

    const duracionMs = Math.max(1, Date.now() - t0);
    const todasOk = pruebasPasadas === pruebas.length && resultadosPruebas.length === pruebas.length;

    return {
      ok: todasOk,
      motor: "quickjs-wasm",
      entrada: entradaNorm,
      archivosVerificados,
      pruebasCorridas: pruebas.length,
      pruebasPasadas,
      resultadosPruebas,
      salidaEntrada,
      ...(logsConsola ? { logsConsola } : {}),
      memoriaPicoBytes,
      memoryLimitBytes,
      duracionMs,
      ...(todasOk ? {} : { motivoBloqueo: primerMotivoBloqueo ?? "error-ejecucion", error: primerError }),
      sha256Ejecucion: calcularSha256Ejecucion({
        entradaNorm,
        archivosVerificados,
        pruebasCorridas: pruebas.length,
        pruebasPasadas,
        resultadosPruebas,
      }),
    };
  } catch (err) {
    const mensaje = err instanceof Error ? err.message : String(err);
    const duracionMs = Math.max(1, Date.now() - t0);
    return {
      ok: false,
      motor: "quickjs-wasm",
      entrada: entradaNorm,
      archivosVerificados: [entradaNorm],
      pruebasCorridas: Math.max(1, pruebas.length),
      pruebasPasadas: 0,
      resultadosPruebas: [{ nombre: "runtime", ok: false, error: mensaje.slice(0, 220), duracionMs }],
      memoriaPicoBytes,
      memoryLimitBytes,
      duracionMs,
      motivoBloqueo: clasificarErrorWasm(mensaje),
      error: mensaje.slice(0, 220),
      sha256Ejecucion: calcularSha256Ejecucion({ entradaNorm, ok: false, mensaje }),
    };
  } finally {
    if (ctx) {
      try {
        ctx.dispose();
      } catch {
        // ignorar
      }
    }
    try {
      runtime.dispose();
    } catch {
      // ignorar
    }
  }
}

/**
 * Evalúa una expresión o fragmento JS aislado de un solo archivo dentro de QuickJS-WASM
 * (usado por el Oráculo de `motor-superacion-recursiva.ts`).
 */
export async function ejecutarExpresionWasmRapida(
  codigoCrudo: string,
  opciones: { readonly timeoutMs?: number; readonly memoryLimitBytes?: number } = {},
): Promise<{
  readonly ok: boolean;
  readonly valorTexto?: string;
  readonly motivoFallo?: string;
  readonly memoriaPicoBytes: number;
  readonly duracionMs: number;
}> {
  const codigo = String(codigoCrudo ?? "").trim();
  if (!codigo) {
    return { ok: false, motivoFallo: "Fragmento vacío para evaluar en QuickJS-WASM.", memoriaPicoBytes: 0, duracionMs: 0 };
  }

  // Envolver en módulo que evalúa la última expresión o el bloque completo sin compartir memoria con V8
  const esExpresionSimple = !/[;\n{}]/.test(codigo) && !/^\s*(?:const|let|var|function|class|for|while|if|return|export|import)\b/.test(codigo);
  const cuerpoArchivo = esExpresionSimple
    ? `const __val = (${codigo});\nif (typeof __val === "number" && !Number.isFinite(__val)) throw new Error("Valor no finito (NaN o infinito)");\nglobalThis.__ESME_RESULT = __val;\nexport default __val;\n`
    : `${codigo}\nexport const __ok = true;\n`;

  const res = await ejecutarWasmMultiarchivo({
    archivos: { "oraculo.js": cuerpoArchivo },
    entrada: "oraculo.js",
    timeoutMs: opciones.timeoutMs ?? TIMEOUT_WASM_DEFECTO_MS,
    memoryLimitBytes: opciones.memoryLimitBytes ?? MEMORY_LIMIT_WASM_DEFECTO_BYTES,
  });

  if (!res.ok) {
    return {
      ok: false,
      motivoFallo: res.error ?? "Error en ejecución aislada QuickJS-WASM.",
      memoriaPicoBytes: res.memoriaPicoBytes,
      duracionMs: res.duracionMs,
    };
  }
  return {
    ok: true,
    valorTexto: res.salidaEntrada ?? "ok",
    memoriaPicoBytes: res.memoriaPicoBytes,
    duracionMs: res.duracionMs,
  };
}

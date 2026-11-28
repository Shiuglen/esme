// Adaptador ACP v1 de primera clase para Qwen Code (`qwen --acp`).
// Garantías de seguridad y presupuesto:
//  - Cierra el hueco PROBADO de `qwen sandbox: none` envolviendo OBLIGATORIAMENTE la ejecución en `AislamientoBwrap`.
//    Falla cerrado si `bwrap` no está disponible (solo admite un lanzador de pruebas no aislado cuando el llamador
//    declara explícitamente `permitirLanzadorPruebas: true` junto a `lanzador`).
//  - Valida estrictamente el nombre del modelo (sin inyección de flags ni caracteres de control) y los presupuestos
//    `--max-wall-time` y `--max-tool-calls`.
//  - Normaliza el código de salida determinista `55` (corte por presupuesto de tiempo o llamadas a herramientas).
//  - Valida opcionalmente una guardia externa loopback (`http://127.0.0.1:<puerto>/...`) rechazando SSRF externo.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { AislamientoBwrap } from "../../aislamiento/bwrap.js";
import type { Aprobador, ColaRumbo, Politica, Sesion } from "../../contratos/index.js";
import { buscarEjecutable, instalacionDe, lanzadorAislado, type Lanzador } from "../aislar-motor.js";
import { entornoDeMotor } from "../entorno-motor.js";
import type { ActualizacionSesionHija, CapacidadesSesionAcp } from "./tipos.js";
import type { DependenciasAcp } from "./turno.js";

export const PROVEEDOR_QWEN_CODE = "qwen-code";
export const MODELOS_QWEN_CODE = ["qwen3-coder-plus", "qwen3-coder-flash", "coder-model"] as const;
/** Código de salida determinista de Qwen Code cuando excede `--max-wall-time` o `--max-tool-calls`. */
export const CODIGO_SALIDA_PRESUPUESTO_QWEN = 55;

const MODELO_QWEN_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const MAX_WALL_TIME_SEG = 24 * 24 * 3600; // ~24 días (tope CLI de qwen)
const MAX_TOOL_CALLS = 1_000_000;
const BUCLE_EXACTO = new Set(["127.0.0.1", "::1", "localhost"]);

export type GuardiaExternaQwen = {
  /** En Esme solo se permite modo estricto `required` (fail-closed al arrancar). */
  readonly modo: "required";
  /** Endpoint HTTP estrictamente en bucle local (`http://127.0.0.1:<puerto>/...`). */
  readonly endpoint: string;
};

export type OpcionesArgumentosQwen = {
  readonly modelo?: string;
  /** Presupuesto duro de tiempo real en segundos enteros (>= 1). */
  readonly maxWallTimeSegundos?: number;
  /** Presupuesto duro de llamadas a herramientas (entero en `[0, 1_000_000]`). */
  readonly maxToolCalls?: number;
  /** Configuración opcional de guardia pre-ejecución loopback (solo `http://127.0.0.1|localhost|[::1]`). */
  readonly guardiaExterna?: GuardiaExternaQwen;
};

export function validarModeloQwen(modelo: string): string {
  if (
    typeof modelo !== "string" ||
    !MODELO_QWEN_SEGURO.test(modelo) ||
    modelo.startsWith("-") ||
    modelo.includes("..")
  ) {
    throw new Error(`nombre de modelo Qwen no válido: ${String(modelo)}`);
  }
  return modelo;
}

export function validarEndpointGuardiaLoopback(endpoint: string): string {
  if (typeof endpoint !== "string" || !endpoint.trim() || /[\0\r\n\s]/.test(endpoint)) {
    throw new Error("endpoint de guardia externa Qwen inválido");
  }
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    throw new Error(`endpoint de guardia externa Qwen malformado: ${endpoint}`);
  }
  if (u.protocol !== "http:") {
    throw new Error(`la guardia externa de Qwen debe usar http:// loopback (recibido: ${u.protocol})`);
  }
  if (u.username || u.password) {
    throw new Error("el endpoint de guardia externa de Qwen no puede incluir credenciales en la URL");
  }
  const hostLimpio = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const esBucle =
    BUCLE_EXACTO.has(hostLimpio) ||
    (/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(hostLimpio) &&
      hostLimpio
        .split(".")
        .slice(1)
        .every((oct) => Number.parseInt(oct, 10) <= 255));
  if (!esBucle) {
    throw new Error(`endpoint de guardia externa fuera de bucle local rechazado (SSRF): ${u.hostname}`);
  }
  const puerto = u.port ? Number.parseInt(u.port, 10) : 80;
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error(`puerto inválido en endpoint de guardia externa: ${u.port}`);
  }
  return u.toString();
}

/**
 * Construye los argumentos seguros para lanzar `qwen --acp` con presupuestos duros y sin bypass de permisos
 * (jamás pasa `--yolo`, `--approval-mode yolo` ni `--approval-mode auto`).
 */
export function argumentosQwenAcp(o: OpcionesArgumentosQwen = {}): string[] {
  const args: string[] = ["--acp"];
  if (o.modelo !== undefined) {
    args.push("--model", validarModeloQwen(o.modelo));
  }
  if (o.maxWallTimeSegundos !== undefined) {
    if (
      typeof o.maxWallTimeSegundos !== "number" ||
      !Number.isFinite(o.maxWallTimeSegundos) ||
      !Number.isInteger(o.maxWallTimeSegundos) ||
      o.maxWallTimeSegundos < 1 ||
      o.maxWallTimeSegundos > MAX_WALL_TIME_SEG
    ) {
      throw new Error(`maxWallTimeSegundos debe ser un entero en [1, ${MAX_WALL_TIME_SEG}]`);
    }
    args.push("--max-wall-time", `${o.maxWallTimeSegundos}s`);
  }
  if (o.maxToolCalls !== undefined) {
    if (
      typeof o.maxToolCalls !== "number" ||
      !Number.isFinite(o.maxToolCalls) ||
      !Number.isInteger(o.maxToolCalls) ||
      o.maxToolCalls < 0 ||
      o.maxToolCalls > MAX_TOOL_CALLS
    ) {
      throw new Error(`maxToolCalls debe ser un entero en [0, ${MAX_TOOL_CALLS}]`);
    }
    args.push("--max-tool-calls", String(o.maxToolCalls));
  }
  if (o.guardiaExterna !== undefined) {
    if (o.guardiaExterna.modo !== "required") {
      throw new Error('guardiaExterna.modo debe ser "required" (fail-closed)');
    }
    const urlSegura = validarEndpointGuardiaLoopback(o.guardiaExterna.endpoint);
    args.push("--external-tool-guard-mode", "required", "--external-tool-guard-endpoint", urlSegura);
  }
  return args;
}

export type ResultadoSalidaQwen = {
  readonly ok: boolean;
  readonly motivo: "ok" | "presupuesto-excedido" | "senal" | "error";
  readonly codigo: number | null;
  readonly senal: string | null;
  readonly resumen: string;
  readonly presupuestoExcedido: boolean;
};

/** Normaliza códigos de salida de Qwen Code, destacando el código determinista `55` (corte de presupuesto/herramientas). */
export function normalizarSalidaQwen(
  codigo: number | null,
  senal: string | null = null,
  stderr = "",
): ResultadoSalidaQwen {
  if (codigo === CODIGO_SALIDA_PRESUPUESTO_QWEN) {
    return {
      ok: false,
      motivo: "presupuesto-excedido",
      codigo: CODIGO_SALIDA_PRESUPUESTO_QWEN,
      senal,
      presupuestoExcedido: true,
      resumen:
        "Qwen Code detuvo la ejecución por límite de presupuesto (--max-wall-time o --max-tool-calls, código de salida 55).",
    };
  }
  if (codigo === 0 && !senal) {
    return {
      ok: true,
      motivo: "ok",
      codigo: 0,
      senal: null,
      presupuestoExcedido: false,
      resumen: "Qwen Code terminó correctamente.",
    };
  }
  if (senal) {
    return {
      ok: false,
      motivo: "senal",
      codigo,
      senal,
      presupuestoExcedido: false,
      resumen: `Qwen Code terminó por señal ${senal}.`,
    };
  }
  const detalle = stderr.trim().split("\n").slice(-2).join(" ").slice(0, 200);
  return {
    ok: false,
    motivo: "error",
    codigo,
    senal: null,
    presupuestoExcedido: false,
    resumen: `Qwen Code salió con código ${codigo ?? "desconocido"}${detalle ? ` (${detalle})` : ""}.`,
  };
}

export type ResultadoDeteccionQwenAcp = {
  readonly disponible: boolean;
  readonly ejecutable?: string;
  readonly soportaAcp: boolean;
  readonly soportaPresupuestoDuro: boolean;
  /** Recuerda que `qwen sandbox` por defecto es `none` y Esme impone `AislamientoBwrap`. */
  readonly requiereBwrapObligatorio: true;
  readonly motivo: string;
};

export type OpcionesDeteccionQwenAcp = {
  readonly ejecutable?: string;
  readonly entorno?: NodeJS.ProcessEnv;
  readonly ejecutar?: (cmd: string, args: readonly string[]) => Promise<{ readonly ok: boolean; readonly salida: string }>;
};

const ejecutarAyuda = (cmd: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<{ ok: boolean; salida: string }> =>
  new Promise((res) => {
    execFile(cmd, [...args], { timeout: 10_000, encoding: "utf8", env, maxBuffer: 2_000_000 }, (err, so, se) => {
      res({ ok: !err, salida: `${so ?? ""}\n${se ?? ""}`.trim() });
    });
  });

/** Comprueba de forma segura (`qwen --help` con entorno mínimo) si Qwen Code está instalado y soporta `--acp`. */
export async function detectarQwenAcp(o: OpcionesDeteccionQwenAcp = {}): Promise<ResultadoDeteccionQwenAcp> {
  const origen = o.entorno ?? process.env;
  const exe = o.ejecutable ?? buscarEjecutable("qwen", origen.PATH ?? "");
  if (!exe) {
    return {
      disponible: false,
      soportaAcp: false,
      soportaPresupuestoDuro: false,
      requiereBwrapObligatorio: true,
      motivo: "no se encontró el ejecutable `qwen` en PATH",
    };
  }
  const envMinimo: NodeJS.ProcessEnv = {
    PATH: origen.PATH ?? "",
    HOME: origen.HOME ?? homedir(),
    LANG: origen.LANG ?? "C.UTF-8",
    NO_COLOR: "1",
  };
  const r = o.ejecutar ? await o.ejecutar(exe, ["--help"]) : await ejecutarAyuda(exe, ["--help"], envMinimo);
  if (!r.ok && !r.salida) {
    return {
      disponible: false,
      ejecutable: exe,
      soportaAcp: false,
      soportaPresupuestoDuro: false,
      requiereBwrapObligatorio: true,
      motivo: "no se pudo ejecutar `qwen --help`",
    };
  }
  const soportaAcp = /(?:^|\s)--acp(?:\s|$)/m.test(r.salida);
  const soportaPresupuestoDuro = /--max-wall-time/.test(r.salida) && /--max-tool-calls/.test(r.salida);
  if (!soportaAcp) {
    return {
      disponible: false,
      ejecutable: exe,
      soportaAcp: false,
      soportaPresupuestoDuro,
      requiereBwrapObligatorio: true,
      motivo: "el binario `qwen` encontrado no declara soporte para `--acp`",
    };
  }
  return {
    disponible: true,
    ejecutable: exe,
    soportaAcp: true,
    soportaPresupuestoDuro,
    requiereBwrapObligatorio: true,
    motivo: "Qwen Code disponible con `--acp` (se ejecutará obligatoriamente dentro de AislamientoBwrap)",
  };
}

/**
 * Crea y verifica fail-closed el lanzador obligatorio en `AislamientoBwrap` para Qwen Code.
 * Cierra el hueco PROBADO de `qwen sandbox` (`Tool execution sandbox: none`).
 */
export async function crearLanzadorQwenObligatorio(
  aislamiento: AislamientoBwrap = new AislamientoBwrap(),
  o: {
    readonly lanzador?: Lanzador;
    readonly permitirLanzadorPruebas?: boolean;
    readonly zocalos?: readonly string[];
  } = {},
): Promise<Lanzador> {
  if (o.lanzador) {
    if (!o.lanzador.aislado && o.permitirLanzadorPruebas !== true) {
      throw new Error(
        "Qwen Code rechaza ejecutarse con un lanzador sin aislamiento (qwen sandbox por defecto es none): requiere AislamientoBwrap",
      );
    }
    return o.lanzador;
  }
  const estado = await aislamiento.disponible();
  if (!estado.disponible) {
    throw new Error(
      `Qwen Code bloqueado fail-closed: AislamientoBwrap no disponible (${estado.motivo ?? "desconocido"}) y qwen sandbox por defecto es none`,
    );
  }
  return lanzadorAislado(aislamiento, o.zocalos ? { zocalos: o.zocalos } : {});
}

export type OpcionesDependenciasQwenAcp = {
  readonly ejecutable: string;
  readonly modelo?: string;
  readonly sesion: Sesion;
  readonly carpeta: string;
  readonly politica: Politica;
  readonly aprobador?: Aprobador;
  readonly plazoAprobacionMs?: number;
  /** Aislamiento bwrap obligatorio (si no se inyecta, se crea uno real). */
  readonly aislamiento?: AislamientoBwrap;
  /** Lanzador explícito (si `aislado: false`, requiere además `permitirLanzadorPruebas: true`). */
  readonly lanzador?: Lanzador;
  /** Solo para pruebas unitarias con binario simulado sin bwrap. */
  readonly permitirLanzadorPruebas?: boolean;
  readonly entornoOrigen?: NodeJS.ProcessEnv;
  readonly sistema?: string;
  readonly rumbo?: ColaRumbo;
  readonly maxWallTimeSegundos?: number;
  readonly maxToolCalls?: number;
  readonly guardiaExterna?: GuardiaExternaQwen;
  readonly sesionOrigenFork?: string;
  readonly exigirFork?: boolean;
  readonly cerrarSesionAlTerminar?: boolean;
  readonly alActualizacionHija?: (evento: ActualizacionSesionHija) => void;
  readonly alCapacidades?: (caps: CapacidadesSesionAcp, sessionId: string) => void;
};

/** Construye las dependencias síncronas de `ejecutarTurnoAcp` para Qwen Code, exigiendo aislamiento bwrap fail-closed. */
export function dependenciasQwenAcp(o: OpcionesDependenciasQwenAcp): DependenciasAcp {
  let lanzador: Lanzador;
  if (o.lanzador) {
    if (!o.lanzador.aislado && o.permitirLanzadorPruebas !== true) {
      throw new Error(
        "Qwen Code rechaza ejecutarse con un lanzador sin aislamiento (qwen sandbox por defecto es none): requiere AislamientoBwrap",
      );
    }
    lanzador = o.lanzador;
  } else {
    lanzador = lanzadorAislado(o.aislamiento ?? new AislamientoBwrap());
  }

  const origen = o.entornoOrigen ?? process.env;
  const home = origen.HOME ?? homedir();
  const nodo = buscarEjecutable("node", origen.PATH ?? "");
  const inst = [instalacionDe(o.ejecutable), ...(nodo ? [instalacionDe(nodo)] : [])];
  const { entorno } = entornoDeMotor(origen, { home });
  entorno.PATH = [...new Set([...inst.flatMap((i) => i.binarios), "/usr/local/bin", "/usr/bin", "/bin"])].join(path.delimiter);

  const modeloValidado = o.modelo !== undefined ? validarModeloQwen(o.modelo) : undefined;
  const args = argumentosQwenAcp({
    ...(o.maxWallTimeSegundos !== undefined ? { maxWallTimeSegundos: o.maxWallTimeSegundos } : {}),
    ...(o.maxToolCalls !== undefined ? { maxToolCalls: o.maxToolCalls } : {}),
    ...(o.guardiaExterna !== undefined ? { guardiaExterna: o.guardiaExterna } : {}),
  });

  return {
    argv: [o.ejecutable, ...args],
    nombre: "Qwen Code",
    ...(modeloValidado ? { modelo: modeloValidado } : {}),
    sesion: o.sesion,
    carpeta: o.carpeta,
    politica: o.politica,
    ...(o.aprobador ? { aprobador: o.aprobador } : {}),
    ...(o.plazoAprobacionMs !== undefined ? { plazoAprobacionMs: o.plazoAprobacionMs } : {}),
    lanzador,
    entorno,
    lectura: inst.flatMap((i) => i.lectura),
    estado: [path.join(home, ".qwen")],
    ...(o.sistema ? { sistema: o.sistema } : {}),
    ...(o.rumbo ? { rumbo: o.rumbo } : {}),
    ...(o.sesionOrigenFork ? { sesionOrigenFork: o.sesionOrigenFork } : {}),
    ...(o.exigirFork !== undefined ? { exigirFork: o.exigirFork } : {}),
    ...(o.cerrarSesionAlTerminar !== undefined ? { cerrarSesionAlTerminar: o.cerrarSesionAlTerminar } : {}),
    ...(o.alActualizacionHija ? { alActualizacionHija: o.alActualizacionHija } : {}),
    ...(o.alCapacidades ? { alCapacidades: o.alCapacidades } : {}),
    interpretarCodigoSalida: (codigo, senal, stderr) => {
      const norm = normalizarSalidaQwen(codigo, senal, stderr);
      return norm.presupuestoExcedido ? norm.resumen : undefined;
    },
  };
}

/** Verifica antes de lanzar que `AislamientoBwrap` esté operativo (fail-closed) y construye las dependencias ACP de Qwen Code. */
export async function prepararDependenciasQwenAcp(o: OpcionesDependenciasQwenAcp): Promise<DependenciasAcp> {
  const lanzador = await crearLanzadorQwenObligatorio(o.aislamiento ?? new AislamientoBwrap(), {
    ...(o.lanzador ? { lanzador: o.lanzador } : {}),
    ...(o.permitirLanzadorPruebas !== undefined ? { permitirLanzadorPruebas: o.permitirLanzadorPruebas } : {}),
  });
  return dependenciasQwenAcp({ ...o, lanzador });
}

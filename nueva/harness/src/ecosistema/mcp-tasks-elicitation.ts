// Estándar MCP 2026:
// 1. MCP Tasks (`SEP-1686`): `tasks/create`, `tasks/get`, `tasks/list`, `tasks/cancel`, `tasks/result`
//    con diario JSONL persistente, acotado, atómico (`O_NOFOLLOW`, `0o600`), redactado de secretos y reanudable.
// 2. Elicitation (`elicitation/create`): formularios estructurados para el usuario humano validados con
//    `@earendil-works/pi-schema` zero-eval (jamás auto-aprueba sin manejador humano).
// 3. Invariante MCP 2026 (`SEP-2577`): rechazo explícito de `sampling/createMessage` (deprecado y prohibido).
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import type { JsonSchema } from "@earendil-works/pi-schema";
import {
  compilarValidadorPiSchema,
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
  type ErrorValidacionPiSchema,
} from "./validador-pi-schema.js";

export const VERSION_ESTANDAR_MCP_2026 = "2026-07-28";
export const MAX_BYTES_DIARIO_TASKS_DEFECTO = 4 * 1024 * 1024; // 4 MiB
export const MAX_TAREAS_EN_MEMORIA_DEFECTO = 500;
export const MAX_PAGINA_TASKS_LIST = 100;

export const CODIGO_ERROR_SAMPLING_PROHIBIDO = -32601;
export const ERROR_SAMPLING_PROHIBIDO_SEP_2577 = {
  code: CODIGO_ERROR_SAMPLING_PROHIBIDO,
  message:
    "Método rechazado por política MCP 2026 (SEP-2577): sampling/createMessage está deprecado oficialmente y prohibido en Esme",
  data: { sep: "SEP-2577", motivo: "deprecated-and-forbidden" },
} as const;

export type EstadoTareaMcp = "working" | "input_required" | "completed" | "failed" | "cancelled";

const ESTADOS_TERMINALES = new Set<EstadoTareaMcp>(["completed", "failed", "cancelled"]);
const RE_TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/;

export interface InfoTareaMcp {
  readonly taskId: string;
  readonly name: string;
  readonly status: EstadoTareaMcp;
  readonly statusMessage: string;
  readonly createdAt: string;
  readonly lastUpdatedAt: string;
  readonly ttlMs: number;
  readonly pollIntervalMs: number;
  readonly progress?: { readonly completed: number; readonly total?: number };
}

export interface RegistroTareaMcpInterno extends InfoTareaMcp {
  readonly result?: unknown;
  readonly error?: string;
}

interface EventoDiarioTaskJsonl {
  readonly seq: number;
  readonly ts: string;
  readonly tipo: "created" | "updated" | "completed" | "failed" | "cancelled";
  readonly task: RegistroTareaMcpInterno;
}

export type EjecutorTareaMcp = (ctx: {
  readonly taskId: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly signal: AbortSignal;
  readonly actualizarProgreso: (mensaje: string, completed?: number, total?: number) => void;
}) => Promise<unknown>;

export interface OpcionesGestorTareasMcp {
  readonly rutaDiarioJsonl?: string;
  readonly maxBytesDiario?: number;
  readonly maxTareas?: number;
  readonly ttlMsDefecto?: number;
  readonly pollIntervalMs?: number;
  readonly ejecutor?: EjecutorTareaMcp;
}

const ESQUEMA_CREAR_TAREA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 128 },
    arguments: { type: "object" },
    ttlMs: { type: "integer", minimum: 1000, maximum: 86_400_000 },
    taskId: { type: "string", minLength: 3, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$" },
  },
};

const ESQUEMA_ID_TAREA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["taskId"],
  properties: {
    taskId: { type: "string", minLength: 3, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$" },
  },
};

const ESQUEMA_LISTAR_TAREAS: JsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    cursor: { type: "string", maxLength: 64 },
    limit: { type: "integer", minimum: 1, maximum: MAX_PAGINA_TASKS_LIST },
  },
};

const valCrearTarea = compilarValidadorPiSchema<{
  name: string;
  arguments?: Record<string, unknown>;
  ttlMs?: number;
  taskId?: string;
}>(ESQUEMA_CREAR_TAREA);
const valIdTarea = compilarValidadorPiSchema<{ taskId: string }>(ESQUEMA_ID_TAREA);
const valListarTareas = compilarValidadorPiSchema<{ cursor?: string; limit?: number }>(ESQUEMA_LISTAR_TAREAS);

function proyectarInfo(r: RegistroTareaMcpInterno): InfoTareaMcp {
  return {
    taskId: r.taskId,
    name: r.name,
    status: r.status,
    statusMessage: r.statusMessage,
    createdAt: r.createdAt,
    lastUpdatedAt: r.lastUpdatedAt,
    ttlMs: r.ttlMs,
    pollIntervalMs: r.pollIntervalMs,
    ...(r.progress ? { progress: { ...r.progress } } : {}),
  };
}

const CLAVES_PROTOTIPO_JSONL = new Set(["__proto__", "constructor", "prototype"]);

/** Verifica que ni `ruta` ni ninguno de sus directorios ancestros existentes sea un enlace simbólico. */
function verificarSinSymlinksEnAncestros(ruta: string): void {
  const abs = path.resolve(ruta);
  const { root } = path.parse(abs);
  const rel = abs.slice(root.length);
  const partes = rel.split(path.sep).filter(Boolean);
  let actual = root;
  for (const parte of partes) {
    actual = path.join(actual, parte);
    try {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico prohibido en ruta o directorio ancestro: ${actual}`);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        break;
      }
      throw e;
    }
  }
}

/** Elimina recursivamente claves de contaminación de prototipo al deserializar líneas JSONL. */
function sanearSinPrototiposJsonl(valor: unknown, prof = 0): unknown {
  if (prof > 32) return null;
  if (valor === null || typeof valor !== "object") return valor;
  if (Array.isArray(valor)) {
    return valor.map((x) => sanearSinPrototiposJsonl(x, prof + 1));
  }
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const obj = valor as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROTOTIPO_JSONL.has(k)) continue;
    out[k] = sanearSinPrototiposJsonl(obj[k], prof + 1);
  }
  return out;
}

function leerArchivoSeguroNoFollow(ruta: string, maxBytes: number): string | null {
  verificarSinSymlinksEnAncestros(ruta);
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  let fd: number;
  try {
    fd = openSync(ruta, flags);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${ruta} no es un archivo regular`);
    if (st.size > maxBytes) throw new Error(`${ruta} excede el límite seguro (${maxBytes} bytes)`);
    const uid = process.getuid?.();
    if (uid !== undefined && st.uid !== uid) throw new Error(`${ruta} pertenece a otro usuario`);
    if ((st.mode & 0o022) !== 0) throw new Error(`${ruta} tiene permisos inseguros (escritura de grupo/otros)`);
    return readFileSync(fd, "utf-8");
  } finally {
    closeSync(fd);
  }
}

function anexarLineaJsonlSegura(ruta: string, linea: string, maxBytes: number): void {
  verificarSinSymlinksEnAncestros(ruta);
  mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });
  verificarSinSymlinksEnAncestros(ruta);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(ruta, flags, 0o600);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${ruta} no es un archivo regular`);
    if ((st.mode & 0o022) !== 0) throw new Error(`${ruta} tiene permisos inseguros`);
    const buf = Buffer.from(`${linea}\n`, "utf-8");
    if (st.size + buf.length > maxBytes) {
      throw new Error(`diario JSONL de MCP Tasks alcanzó su tope (${maxBytes} bytes)`);
    }
    writeSync(fd, buf);
  } finally {
    closeSync(fd);
  }
}

export class GestorTareasMcp {
  private readonly rutaDiario?: string;
  private readonly maxBytesDiario: number;
  private readonly maxTareas: number;
  private readonly ttlMsDefecto: number;
  private readonly pollIntervalMs: number;
  private readonly ejecutor?: EjecutorTareaMcp;
  private readonly tareas = new Map<string, RegistroTareaMcpInterno>();
  private readonly ordenIds: string[] = [];
  private readonly controladores = new Map<string, AbortController>();
  private readonly promesasActivas = new Map<string, Promise<void>>();
  private seq = 0;

  constructor(opciones: OpcionesGestorTareasMcp = {}) {
    this.rutaDiario = opciones.rutaDiarioJsonl ? path.resolve(opciones.rutaDiarioJsonl) : undefined;
    this.maxBytesDiario = Math.max(16 * 1024, opciones.maxBytesDiario ?? MAX_BYTES_DIARIO_TASKS_DEFECTO);
    this.maxTareas = Math.max(10, Math.min(5000, opciones.maxTareas ?? MAX_TAREAS_EN_MEMORIA_DEFECTO));
    this.ttlMsDefecto = Math.max(1000, opciones.ttlMsDefecto ?? 600_000);
    this.pollIntervalMs = Math.max(100, opciones.pollIntervalMs ?? 500);
    this.ejecutor = opciones.ejecutor;
    if (this.rutaDiario) {
      this.cargarDiario();
    }
  }

  private cargarDiario(): void {
    if (!this.rutaDiario) return;
    const texto = leerArchivoSeguroNoFollow(this.rutaDiario, this.maxBytesDiario);
    if (!texto) return;
    for (const linea of texto.split("\n")) {
      const limpia = linea.trim();
      if (!limpia) continue;
      let ev: EventoDiarioTaskJsonl;
      try {
        ev = sanearSinPrototiposJsonl(JSON.parse(limpia)) as EventoDiarioTaskJsonl;
      } catch {
        continue;
      }
      if (!ev || typeof ev !== "object" || !ev.task || typeof ev.task.taskId !== "string" || !RE_TASK_ID.test(ev.task.taskId)) {
        continue;
      }
      if (typeof ev.seq === "number" && ev.seq > this.seq) this.seq = ev.seq;
      const existente = this.tareas.has(ev.task.taskId);
      this.tareas.set(ev.task.taskId, ev.task);
      if (!existente) this.ordenIds.push(ev.task.taskId);
    }
    // Al reanudar tras reinicio, cualquier tarea que quedó en estado no terminal se marca recuperable/interrumpida
    const ahora = new Date().toISOString();
    for (const [id, reg] of this.tareas.entries()) {
      if (!ESTADOS_TERMINALES.has(reg.status)) {
        const actualizada: RegistroTareaMcpInterno = {
          ...reg,
          status: "failed",
          statusMessage: "tarea interrumpida tras reinicio del proceso (reanudable creando nuevo intento)",
          lastUpdatedAt: ahora,
          error: "interrumpida tras reinicio del proceso",
        };
        this.tareas.set(id, actualizada);
      }
    }
  }

  private persistir(tipo: EventoDiarioTaskJsonl["tipo"], reg: RegistroTareaMcpInterno): void {
    if (!this.rutaDiario) return;
    this.seq += 1;
    const ev: EventoDiarioTaskJsonl = {
      seq: this.seq,
      ts: new Date().toISOString(),
      tipo,
      task: redactarObjetoEcosistema(reg) as RegistroTareaMcpInterno,
    };
    anexarLineaJsonlSegura(this.rutaDiario, JSON.stringify(ev), this.maxBytesDiario);
  }

  private podarSiExcede(): void {
    while (this.ordenIds.length > this.maxTareas) {
      const masAntigua = this.ordenIds.find((id) => {
        const t = this.tareas.get(id);
        return t && ESTADOS_TERMINALES.has(t.status);
      });
      if (!masAntigua) break;
      this.tareas.delete(masAntigua);
      const idx = this.ordenIds.indexOf(masAntigua);
      if (idx >= 0) this.ordenIds.splice(idx, 1);
    }
  }

  /** `tasks/create` (SEP-1686) */
  crearTarea(
    params: unknown,
    ejecutorOverride?: EjecutorTareaMcp,
  ): { readonly ok: true; readonly task: InfoTareaMcp } | { readonly ok: false; readonly code: number; readonly message: string } {
    const val = valCrearTarea.validate(params);
    if (!val.ok) {
      return {
        ok: false,
        code: -32602,
        message: `tasks/create inválido: ${val.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
      };
    }
    const { name, ttlMs } = val.value;
    const args = (val.value.arguments ?? {}) as Record<string, unknown>;
    const taskId = val.value.taskId ?? `task-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    if (this.tareas.has(taskId)) {
      return { ok: false, code: -32602, message: `taskId ya existe: ${taskId}` };
    }
    this.podarSiExcede();
    if (this.tareas.size >= this.maxTareas) {
      return { ok: false, code: -32000, message: `límite de tareas concurrentes alcanzado (${this.maxTareas})` };
    }

    const ahora = new Date().toISOString();
    const inicial: RegistroTareaMcpInterno = {
      taskId,
      name,
      status: "working",
      statusMessage: `Ejecutando ${name}`,
      createdAt: ahora,
      lastUpdatedAt: ahora,
      ttlMs: ttlMs ?? this.ttlMsDefecto,
      pollIntervalMs: this.pollIntervalMs,
    };
    this.tareas.set(taskId, inicial);
    this.ordenIds.push(taskId);
    try {
      this.persistir("created", inicial);
    } catch (e) {
      this.tareas.delete(taskId);
      this.ordenIds.pop();
      return { ok: false, code: -32603, message: redactarSecretosEcosistema((e as Error).message) };
    }

    const runner = ejecutorOverride ?? this.ejecutor;
    if (runner) {
      const ac = new AbortController();
      this.controladores.set(taskId, ac);
      const promesa = (async () => {
        try {
          const resultado = await runner({
            taskId,
            name,
            args,
            signal: ac.signal,
            actualizarProgreso: (mensaje, completed, total) => {
              this.actualizarEstado(taskId, "working", mensaje, completed !== undefined ? { completed, total } : undefined);
            },
          });
          if (ac.signal.aborted || this.tareas.get(taskId)?.status === "cancelled") return;
          this.completarTarea(taskId, resultado);
        } catch (err) {
          if (ac.signal.aborted || this.tareas.get(taskId)?.status === "cancelled") return;
          this.fallarTarea(taskId, (err as Error)?.message ?? String(err));
        } finally {
          this.controladores.delete(taskId);
          this.promesasActivas.delete(taskId);
        }
      })();
      this.promesasActivas.set(taskId, promesa);
    }

    return { ok: true, task: proyectarInfo(inicial) };
  }

  actualizarEstado(
    taskId: string,
    status: "working" | "input_required",
    statusMessage: string,
    progress?: { readonly completed: number; readonly total?: number },
  ): boolean {
    const actual = this.tareas.get(taskId);
    if (!actual || ESTADOS_TERMINALES.has(actual.status)) return false;
    const act: RegistroTareaMcpInterno = {
      ...actual,
      status,
      statusMessage: redactarSecretosEcosistema(statusMessage).slice(0, 400),
      lastUpdatedAt: new Date().toISOString(),
      ...(progress ? { progress } : {}),
    };
    this.tareas.set(taskId, act);
    try {
      this.persistir("updated", act);
    } catch {
      // No romper ejecución en vuelo por error de log
    }
    return true;
  }

  completarTarea(taskId: string, resultado: unknown): boolean {
    const actual = this.tareas.get(taskId);
    if (!actual || ESTADOS_TERMINALES.has(actual.status)) return false;
    const saneado = redactarObjetoEcosistema(resultado);
    const fin: RegistroTareaMcpInterno = {
      ...actual,
      status: "completed",
      statusMessage: "Completada",
      lastUpdatedAt: new Date().toISOString(),
      result: saneado,
    };
    this.tareas.set(taskId, fin);
    try {
      this.persistir("completed", fin);
    } catch {
      // Estado en memoria ya consistente
    }
    return true;
  }

  fallarTarea(taskId: string, errorMensaje: string): boolean {
    const actual = this.tareas.get(taskId);
    if (!actual || ESTADOS_TERMINALES.has(actual.status)) return false;
    const limpio = redactarSecretosEcosistema(errorMensaje).slice(0, 500);
    const fin: RegistroTareaMcpInterno = {
      ...actual,
      status: "failed",
      statusMessage: limpio,
      lastUpdatedAt: new Date().toISOString(),
      error: limpio,
    };
    this.tareas.set(taskId, fin);
    try {
      this.persistir("failed", fin);
    } catch {
      // Estado en memoria ya consistente
    }
    return true;
  }

  /** `tasks/get` (SEP-1686) */
  obtenerTarea(
    params: unknown,
  ): { readonly ok: true; readonly task: InfoTareaMcp } | { readonly ok: false; readonly code: number; readonly message: string } {
    const val = valIdTarea.validate(params);
    if (!val.ok) {
      return { ok: false, code: -32602, message: "tasks/get requiere taskId válido" };
    }
    const t = this.tareas.get(val.value.taskId);
    if (!t) return { ok: false, code: -32602, message: `tarea no encontrada: ${val.value.taskId}` };
    return { ok: true, task: proyectarInfo(t) };
  }

  /** `tasks/list` (SEP-1686) */
  listarTareas(params: unknown = {}):
    | { readonly ok: true; readonly tasks: readonly InfoTareaMcp[]; readonly nextCursor?: string }
    | { readonly ok: false; readonly code: number; readonly message: string } {
    const val = valListarTareas.validate(params ?? {});
    if (!val.ok) {
      return { ok: false, code: -32602, message: "parámetros de tasks/list inválidos" };
    }
    const limite = val.value.limit ?? 50;
    const inicio = val.value.cursor ? Math.max(0, Number.parseInt(val.value.cursor, 10) || 0) : 0;
    const slice = this.ordenIds.slice(inicio, inicio + limite);
    const tasks = slice
      .map((id) => this.tareas.get(id))
      .filter((t): t is RegistroTareaMcpInterno => t !== undefined)
      .map(proyectarInfo);
    const nextCursor = inicio + limite < this.ordenIds.length ? String(inicio + limite) : undefined;
    return { ok: true, tasks, ...(nextCursor ? { nextCursor } : {}) };
  }

  /** `tasks/cancel` (SEP-1686) */
  cancelarTarea(
    params: unknown,
  ): { readonly ok: true; readonly task: InfoTareaMcp } | { readonly ok: false; readonly code: number; readonly message: string } {
    const val = valIdTarea.validate(params);
    if (!val.ok) {
      return { ok: false, code: -32602, message: "tasks/cancel requiere taskId válido" };
    }
    const actual = this.tareas.get(val.value.taskId);
    if (!actual) return { ok: false, code: -32602, message: `tarea no encontrada: ${val.value.taskId}` };
    if (ESTADOS_TERMINALES.has(actual.status)) {
      return { ok: false, code: -32602, message: `no se puede cancelar tarea en estado terminal (${actual.status})` };
    }
    const ac = this.controladores.get(actual.taskId);
    const cancelada: RegistroTareaMcpInterno = {
      ...actual,
      status: "cancelled",
      statusMessage: "Cancelada por el cliente",
      lastUpdatedAt: new Date().toISOString(),
    };
    this.tareas.set(actual.taskId, cancelada);
    try {
      this.persistir("cancelled", cancelada);
    } catch {
      // Estado en memoria ya cancelado
    }
    ac?.abort();
    return { ok: true, task: proyectarInfo(cancelada) };
  }

  /** `tasks/result` (SEP-1686) */
  obtenerResultado(params: unknown):
    | { readonly ok: true; readonly taskId: string; readonly status: EstadoTareaMcp; readonly result: unknown }
    | { readonly ok: false; readonly code: number; readonly message: string } {
    const val = valIdTarea.validate(params);
    if (!val.ok) {
      return { ok: false, code: -32602, message: "tasks/result requiere taskId válido" };
    }
    const t = this.tareas.get(val.value.taskId);
    if (!t) return { ok: false, code: -32602, message: `tarea no encontrada: ${val.value.taskId}` };
    if (!ESTADOS_TERMINALES.has(t.status)) {
      return { ok: false, code: -32001, message: `la tarea aún no terminó (estado actual: ${t.status})` };
    }
    if (t.status === "completed") {
      return { ok: true, taskId: t.taskId, status: t.status, result: t.result };
    }
    return {
      ok: true,
      taskId: t.taskId,
      status: t.status,
      result: { isError: true, content: [{ type: "text", text: t.error ?? t.statusMessage }] },
    };
  }

  /** Espera a que terminen todas las ejecuciones en curso (útil en cierre limpio y pruebas). */
  async esperarPendientes(): Promise<void> {
    await Promise.allSettled([...this.promesasActivas.values()]);
  }
}

// ── Elicitation (`elicitation/create`) con formularios tipados validados por `pi-schema` ──────────────

export interface SolicitudElicitacionMcp {
  readonly message: string;
  readonly requestedSchema: JsonSchema;
  readonly taskId?: string;
  readonly coerce?: boolean;
}

export type RespuestaManejadorElicitacion =
  | { readonly action: "accept"; readonly content: Record<string, unknown> }
  | { readonly action: "decline"; readonly reason?: string }
  | { readonly action: "cancel"; readonly reason?: string };

export type ManejadorHumanoElicitacion = (
  solicitud: SolicitudElicitacionMcp,
) => Promise<RespuestaManejadorElicitacion> | RespuestaManejadorElicitacion;

export type ResultadoElicitacionMcp =
  | { readonly ok: true; readonly action: "accept"; readonly content: Record<string, unknown> }
  | { readonly ok: true; readonly action: "decline" | "cancel"; readonly reason?: string }
  | { readonly ok: false; readonly code: number; readonly message: string; readonly errores?: readonly ErrorValidacionPiSchema[] };

const ESQUEMA_SOLICITUD_ELICITACION: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["message", "requestedSchema"],
  properties: {
    message: { type: "string", minLength: 1, maxLength: 1000 },
    requestedSchema: { type: "object" },
    taskId: { type: "string", minLength: 3, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$" },
    coerce: { type: "boolean" },
  },
};

const valSolicitudElicitacion = compilarValidadorPiSchema<SolicitudElicitacionMcp>(ESQUEMA_SOLICITUD_ELICITACION);

export class GestorElicitacionMcp {
  private readonly manejadorHumano?: ManejadorHumanoElicitacion;
  private readonly gestorTareas?: GestorTareasMcp;

  constructor(opciones: {
    readonly manejadorHumano?: ManejadorHumanoElicitacion;
    readonly gestorTareas?: GestorTareasMcp;
  } = {}) {
    this.manejadorHumano = opciones.manejadorHumano;
    this.gestorTareas = opciones.gestorTareas;
  }

  /**
   * Procesa `elicitation/create`: compila `requestedSchema` con `pi-schema` zero-eval (exige esquema objeto),
   * solicita confirmación al manejador humano (fail-closed -> `decline` si no hay humano conectado),
   * valida la respuesta del formulario contra `requestedSchema` y enlaza estado `input_required` con `GestorTareasMcp`.
   */
  async crearElicitacion(params: unknown): Promise<ResultadoElicitacionMcp> {
    const valReq = valSolicitudElicitacion.validate(params);
    if (!valReq.ok) {
      return {
        ok: false,
        code: -32602,
        message: `elicitation/create inválido: ${valReq.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
        errores: valReq.errores,
      };
    }

    const solicitud = valReq.value;
    const reqSchemaObj = solicitud.requestedSchema as Record<string, unknown>;
    if (reqSchemaObj["type"] !== "object") {
      return {
        ok: false,
        code: -32602,
        message: "requestedSchema de elicitation/create debe declarar type: 'object'",
      };
    }

    let valFormulario;
    try {
      valFormulario = compilarValidadorPiSchema<Record<string, unknown>>(solicitud.requestedSchema, {
        draft: "2020-12",
        coerce: Boolean(solicitud.coerce),
        unresolvedRefs: "reject",
      });
    } catch (e) {
      return {
        ok: false,
        code: -32602,
        message: `requestedSchema rechazado por pi-schema: ${(e as Error).message}`,
      };
    }

    // Fail-closed: jamás auto-aprobar una elicitación si no hay un manejador humano conectado
    if (!this.manejadorHumano) {
      return { ok: true, action: "decline", reason: "sin manejador humano conectado (fail-closed)" };
    }

    const taskId = solicitud.taskId;
    if (taskId && this.gestorTareas) {
      this.gestorTareas.actualizarEstado(taskId, "input_required", `Esperando respuesta humana: ${solicitud.message}`);
    }

    let respuesta: RespuestaManejadorElicitacion;
    try {
      respuesta = await this.manejadorHumano(solicitud);
    } catch (e) {
      if (taskId && this.gestorTareas) {
        this.gestorTareas.actualizarEstado(taskId, "working", "Elicitación interrumpida");
      }
      return {
        ok: false,
        code: -32603,
        message: redactarSecretosEcosistema(`error en manejador humano de elicitación: ${(e as Error).message}`),
      };
    }

    if (taskId && this.gestorTareas) {
      this.gestorTareas.actualizarEstado(taskId, "working", `Elicitación resuelta (${respuesta.action})`);
    }

    if (!respuesta || typeof respuesta !== "object") {
      return {
        ok: false,
        code: -32603,
        message: "respuesta del manejador humano inválida (se esperaba objeto con action accept|decline|cancel)",
      };
    }

    if (respuesta.action === "decline" || respuesta.action === "cancel") {
      return {
        ok: true,
        action: respuesta.action,
        ...(typeof respuesta.reason === "string" && respuesta.reason
          ? { reason: redactarSecretosEcosistema(respuesta.reason) }
          : {}),
      };
    }

    if (respuesta.action !== "accept") {
      return {
        ok: false,
        code: -32602,
        message: `acción de elicitación no permitida (se exige accept|decline|cancel): ${redactarSecretosEcosistema(String((respuesta as { readonly action?: unknown }).action))}`,
      };
    }

    const validado = solicitud.coerce
      ? valFormulario.parse(respuesta.content)
      : valFormulario.validate(respuesta.content);
    if (!validado.ok) {
      return {
        ok: false,
        code: -32602,
        message: `respuesta del formulario no cumple requestedSchema: ${validado.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")}`,
        errores: validado.errores,
      };
    }

    return { ok: true, action: "accept", content: validado.value };
  }
}

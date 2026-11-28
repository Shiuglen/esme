// JSON-RPC 2.0 en las dos direcciones sobre stdio, como manda ACP (https://agentclientprotocol.com/protocol/v1/transports):
// un mensaje por línea (`\n`), UTF-8, sin saltos de línea dentro. Esme es el cliente: pide al agente (initialize, session/prompt…)
// y CONTESTA lo que el agente le pide (session/request_permission). Un mensaje cortado o que no es JSON se cuenta como ruido y se
// ignora (el agente no debería escribir nada más en su stdout, pero un aviso de arranque no tumba la conexión).
// Garantiza: toda petición propia acaba (respuesta, error, plazo, señal o cierre); una petición del agente sin manejador recibe
// -32601; una línea por encima del tope se descarta entera y no se acumula en memoria.
import type { Readable, Writable } from "node:stream";
import { CODIGOS_ACP } from "./tipos.js";

export type IdRpc = number | string;
type Json = Record<string, unknown>;

export class ErrorRpc extends Error {
  constructor(readonly code: number, message: string, readonly data?: unknown) { super(message); this.name = "ErrorRpc"; }
}

export type ManejadorPeticion = (params: Json) => Promise<unknown> | unknown;
export type ManejadorNotificacion = (params: Json) => void;

export type OpcionesConexion = {
  /** Bytes máximos de una línea (por defecto, 8 MB). */
  readonly topeLinea?: number;
  /** Se llama con cada mensaje que sale y entra (para el registro de pruebas; no debe lanzar). */
  readonly alTrafico?: (direccion: "sale" | "entra", mensaje: Json) => void;
};

/** Parte un flujo en líneas con tope por línea (propio de esta carpeta: no depende del protocolo del servidor). */
export class LineasConTope {
  private trozos: Buffer[] = [];
  private total = 0;
  private descartando = false;
  constructor(private readonly tope: number, private readonly alLinea: (l: string) => void, private readonly alExceder: () => void) {}
  push(chunk: Buffer | string): void {
    const b = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    let inicio = 0;
    for (;;) {
      const i = b.indexOf(10, inicio);
      if (i === -1) { this.acumular(b.subarray(inicio)); return; }
      this.acumular(b.subarray(inicio, i));
      const era = this.descartando;
      const linea = era ? "" : Buffer.concat(this.trozos).toString("utf8");
      this.trozos = []; this.total = 0; this.descartando = false;
      if (!era && linea.trim() !== "") this.alLinea(linea.endsWith("\r") ? linea.slice(0, -1) : linea);
      inicio = i + 1;
    }
  }
  private acumular(b: Buffer): void {
    if (this.descartando || b.length === 0) return;
    this.total += b.length;
    if (this.total > this.tope) { this.descartando = true; this.trozos = []; this.alExceder(); return; }
    this.trozos.push(Buffer.from(b));
  }
}

type Pendiente = { res: (v: unknown) => void; rej: (e: Error) => void; limpiar: () => void };

export class ConexionRpc {
  private siguiente = 0;
  private readonly pendientes = new Map<IdRpc, Pendiente>();
  private readonly peticiones = new Map<string, ManejadorPeticion>();
  private readonly notificaciones = new Map<string, ManejadorNotificacion>();
  private cerrada: Error | undefined;
  /** Líneas que no eran un mensaje JSON-RPC (o que pasaban del tope). */
  ruido = 0;

  constructor(private readonly entrada: Readable, private readonly salida: Writable, private readonly o: OpcionesConexion = {}) {
    const lineas = new LineasConTope(o.topeLinea ?? 8 * 1024 * 1024, (l) => this.alLinea(l), () => { this.ruido++; });
    entrada.on("data", (b: Buffer | string) => lineas.push(b));
    const fin = () => this.cerrar(new Error("el motor cerró su salida"));
    entrada.once("end", fin);
    entrada.once("close", fin);
    entrada.once("error", (e: Error) => this.cerrar(e));
    salida.once?.("error", (e: Error) => this.cerrar(e));
  }

  get abierta(): boolean { return this.cerrada === undefined; }

  alPedir(metodo: string, f: ManejadorPeticion): void { this.peticiones.set(metodo, f); }
  alNotificar(metodo: string, f: ManejadorNotificacion): void { this.notificaciones.set(metodo, f); }

  private escribir(m: Json): void {
    if (this.cerrada) return;
    const msg = { jsonrpc: "2.0", ...m };
    this.o.alTrafico?.("sale", msg);
    try { this.salida.write(JSON.stringify(msg) + "\n"); } catch (e) { this.cerrar(e as Error); }
  }

  notificar(metodo: string, params?: unknown): void { this.escribir({ method: metodo, ...(params !== undefined ? { params } : {}) }); }

  /** Pide algo al agente. Con `senal` abortada se envía `$/cancel_request` y se rechaza con -32800 sin esperar. */
  pedir<T = unknown>(metodo: string, params?: unknown, op: { senal?: AbortSignal; plazoMs?: number } = {}): Promise<T> {
    if (this.cerrada) return Promise.reject(this.cerrada);
    if (op.senal?.aborted) return Promise.reject(new ErrorRpc(CODIGOS_ACP.cancelada, "petición cancelada"));
    const id = ++this.siguiente;
    return new Promise<T>((res, rej) => {
      let timer: NodeJS.Timeout | undefined;
      const alAbortar = () => {
        this.pendientes.get(id)?.limpiar(); this.pendientes.delete(id);
        this.notificar("$/cancel_request", { requestId: id });
        rej(new ErrorRpc(CODIGOS_ACP.cancelada, "petición cancelada"));
      };
      const limpiar = () => { if (timer) clearTimeout(timer); op.senal?.removeEventListener("abort", alAbortar); };
      this.pendientes.set(id, { res: res as (v: unknown) => void, rej, limpiar });
      if (op.plazoMs !== undefined) {
        timer = setTimeout(() => {
          this.pendientes.delete(id); limpiar();
          rej(new ErrorRpc(CODIGOS_ACP.interno, `el motor no contestó a «${metodo}» en ${Math.round(op.plazoMs! / 1000)} s`));
        }, op.plazoMs);
      }
      op.senal?.addEventListener("abort", alAbortar, { once: true });
      this.escribir({ id, method: metodo, ...(params !== undefined ? { params } : {}) });
    });
  }

  private alLinea(linea: string): void {
    let m: Json;
    try { m = JSON.parse(linea) as Json; } catch { this.ruido++; return; }
    if (typeof m !== "object" || m === null || Array.isArray(m) || m.jsonrpc !== "2.0") { this.ruido++; return; }
    this.o.alTrafico?.("entra", m);
    const id = m.id as IdRpc | undefined;
    const metodo = typeof m.method === "string" ? m.method : undefined;
    if (metodo === undefined) {
      // Respuesta a una petición nuestra.
      if (id === undefined || id === null) { this.ruido++; return; }
      const p = this.pendientes.get(id);
      if (!p) return; // tarde (plazo vencido o cancelada): se ignora
      this.pendientes.delete(id); p.limpiar();
      const err = m.error as { code?: unknown; message?: unknown; data?: unknown } | undefined;
      if (err) p.rej(new ErrorRpc(typeof err.code === "number" ? err.code : CODIGOS_ACP.interno, typeof err.message === "string" ? err.message : "error sin mensaje", err.data));
      else p.res(m.result);
      return;
    }
    const params = (m.params && typeof m.params === "object" ? m.params : {}) as Json;
    if (id === undefined || id === null) {
      const f = this.notificaciones.get(metodo);
      if (f) { try { f(params); } catch { /* un suscriptor que falla no tumba la conexión */ } }
      return;
    }
    const f = this.peticiones.get(metodo);
    if (!f) { this.escribir({ id, error: { code: CODIGOS_ACP.metodoNoEncontrado, message: `método no soportado por Esme: ${metodo}` } }); return; }
    void Promise.resolve().then(() => f(params)).then(
      (result) => this.escribir({ id, result: result ?? null }),
      (e: unknown) => this.escribir({ id, error: { code: e instanceof ErrorRpc ? e.code : CODIGOS_ACP.interno, message: (e as Error)?.message ?? String(e), ...(e instanceof ErrorRpc && e.data !== undefined ? { data: e.data } : {}) } }),
    );
  }

  /** Rechaza todo lo pendiente. Idempotente. */
  cerrar(motivo: Error = new Error("conexión cerrada")): void {
    if (this.cerrada) return;
    this.cerrada = motivo;
    for (const [, p] of this.pendientes) { p.limpiar(); p.rej(motivo); }
    this.pendientes.clear();
  }
}

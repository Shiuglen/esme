// Cliente MCP propio (JSON-RPC 2.0): transporte stdio (un mensaje por línea, sobre un proceso ya lanzado, normalmente dentro de
// bwrap) y HTTP (POST; la respuesta es JSON o un flujo SSE). Sin dependencias.
// Garantiza: cada petición tiene plazo; si el transporte se cierra, las peticiones pendientes fallan (no quedan colgadas);
// un servidor que no habla MCP no deja bloqueado al harness.
import type { ChildProcess } from "node:child_process";
import { DivisorLineas } from "../protocolo/mensajes.js";

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type HerramientaMcp = {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: { readonly type: "object"; readonly properties?: Record<string, unknown>; readonly required?: readonly string[] };
  readonly annotations?: { readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean; readonly openWorldHint?: boolean };
};
export type ResultadoLlamadaMcp = { readonly ok: boolean; readonly texto: string };

export interface TransporteMcp {
  enviar(mensaje: object): void | Promise<void>;
  alMensaje(f: (m: Record<string, unknown>) => void): void;
  alCerrar(f: (motivo: string) => void): void;
  cerrar(): Promise<void>;
}

export const VERSION_MCP = "2025-06-18";
export const MAX_LINEA_MCP = 8 * 1024 * 1024;

export function transporteStdio(hijo: ChildProcess, cerrarProceso: () => Promise<void>): TransporteMcp {
  let alM: (m: Record<string, unknown>) => void = () => undefined;
  let alC: (motivo: string) => void = () => undefined;
  const div = new DivisorLineas(MAX_LINEA_MCP, (l) => { try { const m = JSON.parse(l) as unknown; if (m && typeof m === "object") alM(m as Record<string, unknown>); } catch { /* línea que no es JSON: se ignora */ } }, () => alC("línea demasiado larga"));
  hijo.stdout?.on("data", (b: Buffer) => div.push(b));
  hijo.on("close", (codigo, senal) => alC(`el proceso terminó (${senal ?? codigo})`));
  hijo.on("error", (e) => alC(`no se pudo lanzar: ${e.message}`));
  hijo.stdin?.on("error", () => undefined);
  return {
    enviar: (m) => { hijo.stdin?.write(JSON.stringify(m) + "\n"); },
    alMensaje: (f) => { alM = f; },
    alCerrar: (f) => { alC = f; },
    cerrar: cerrarProceso,
  };
}

export function transporteHttp(url: string, cabeceras: Readonly<Record<string, string>> = {}): TransporteMcp {
  let alM: (m: Record<string, unknown>) => void = () => undefined;
  let alC: (motivo: string) => void = () => undefined;
  let sesion: string | undefined;
  const ctrl = new AbortController();
  const entregar = (m: unknown) => { if (m && typeof m === "object" && !Array.isArray(m)) alM(m as Record<string, unknown>); else if (Array.isArray(m)) m.forEach(entregar); };
  return {
    alMensaje: (f) => { alM = f; },
    alCerrar: (f) => { alC = f; },
    async cerrar() { ctrl.abort(); },
    async enviar(m) {
      const id = (m as { id?: unknown }).id;
      try {
        const r = await fetch(url, {
          method: "POST", signal: ctrl.signal,
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": VERSION_MCP, ...(sesion ? { "mcp-session-id": sesion } : {}), ...cabeceras },
          body: JSON.stringify(m),
        });
        sesion = r.headers.get("mcp-session-id") ?? sesion;
        const texto = await r.text();
        if (!r.ok && r.status !== 202) { if (id !== undefined) alM({ jsonrpc: "2.0", id, error: { code: -32000, message: `HTTP ${r.status}` } }); return; }
        if (!texto.trim()) return;
        if ((r.headers.get("content-type") ?? "").includes("text/event-stream")) {
          for (const bloque of texto.split(/\n\n/)) {
            const datos = bloque.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
            if (datos) { try { entregar(JSON.parse(datos)); } catch { /* ignorar */ } }
          }
        } else entregar(JSON.parse(texto));
      } catch (e) {
        if (!ctrl.signal.aborted) { if (id !== undefined) alM({ jsonrpc: "2.0", id, error: { code: -32000, message: `fallo de red: ${(e as Error).message}` } }); else alC((e as Error).message); }
      }
    },
  };
}

export class ErrorMcp extends Error {}

export class ClienteMcp {
  private n = 0;
  private cerrado: string | undefined;
  private readonly pendientes = new Map<number, { res: (v: unknown) => void; rej: (e: Error) => void; t: NodeJS.Timeout }>();
  info: { nombre: string; version: string } | undefined;

  constructor(private readonly t: TransporteMcp, private readonly plazoMs = 15_000) {
    t.alMensaje((m) => {
      const id = m.id;
      if (typeof id !== "number" || !this.pendientes.has(id) || m.method !== undefined) return; // peticiones del servidor al cliente: no se atienden
      const p = this.pendientes.get(id)!;
      this.pendientes.delete(id);
      clearTimeout(p.t);
      if (m.error && typeof m.error === "object") p.rej(new ErrorMcp(String((m.error as { message?: unknown }).message ?? "error")));
      else p.res(m.result);
    });
    t.alCerrar((motivo) => {
      this.cerrado = motivo;
      for (const [id, p] of this.pendientes) { clearTimeout(p.t); p.rej(new ErrorMcp(`transporte cerrado: ${motivo}`)); this.pendientes.delete(id); }
    });
  }

  private pedir(method: string, params?: object, plazoMs = this.plazoMs, senal?: AbortSignal): Promise<unknown> {
    if (this.cerrado) return Promise.reject(new ErrorMcp(`transporte cerrado: ${this.cerrado}`));
    if (senal?.aborted) return Promise.reject(new ErrorMcp(`${method}: cancelada`));
    const id = ++this.n;
    return new Promise((res, rej) => {
      // Cancelar libera la llamada YA (aunque el servidor no conteste nunca) y se lo avisa con `notifications/cancelled`, como dice MCP.
      const alAbortar = () => {
        const p = this.pendientes.get(id);
        if (!p) return;
        clearTimeout(p.t); this.pendientes.delete(id);
        Promise.resolve(this.t.enviar({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason: "cancelada por la persona" } })).catch(() => undefined);
        rej(new ErrorMcp(`${method}: cancelada`));
      };
      const t = setTimeout(() => { senal?.removeEventListener("abort", alAbortar); this.pendientes.delete(id); rej(new ErrorMcp(`${method}: sin respuesta en ${Math.round(plazoMs / 1000)} s`)); }, plazoMs);
      this.pendientes.set(id, { res: (v) => { senal?.removeEventListener("abort", alAbortar); res(v); }, rej: (e) => { senal?.removeEventListener("abort", alAbortar); rej(e); }, t });
      senal?.addEventListener("abort", alAbortar, { once: true });
      Promise.resolve(this.t.enviar({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) })).catch((e: Error) => { clearTimeout(t); senal?.removeEventListener("abort", alAbortar); this.pendientes.delete(id); rej(e); });
    });
  }

  async iniciar(): Promise<void> {
    const r = (await this.pedir("initialize", { protocolVersion: VERSION_MCP, capabilities: {}, clientInfo: { name: "esme-harness", version: "0.0.1" } })) as { serverInfo?: { name?: string; version?: string } } | undefined;
    if (!r || typeof r !== "object") throw new ErrorMcp("respuesta de initialize no válida");
    this.info = { nombre: r.serverInfo?.name ?? "?", version: r.serverInfo?.version ?? "?" };
    await this.t.enviar({ jsonrpc: "2.0", method: "notifications/initialized" });
  }

  async listarHerramientas(): Promise<HerramientaMcp[]> {
    const todas: HerramientaMcp[] = [];
    let cursor: string | undefined;
    for (let pagina = 0; pagina < 50; pagina++) {
      const r = (await this.pedir("tools/list", cursor ? { cursor } : undefined)) as { tools?: unknown; nextCursor?: string } | undefined;
      if (!r || !Array.isArray(r.tools)) throw new ErrorMcp("respuesta de tools/list no válida");
      for (const h of r.tools) if (h && typeof h === "object" && typeof (h as { name?: unknown }).name === "string") todas.push(h as HerramientaMcp);
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return todas;
  }

  async llamar(nombre: string, args: Record<string, unknown>, plazoMs = 60_000, senal?: AbortSignal): Promise<ResultadoLlamadaMcp> {
    const r = (await this.pedir("tools/call", { name: nombre, arguments: args }, plazoMs, senal)) as { content?: unknown; isError?: boolean; structuredContent?: unknown } | undefined;
    const partes: string[] = [];
    for (const c of Array.isArray(r?.content) ? r.content : []) {
      const x = c as { type?: string; text?: string; mimeType?: string; data?: string };
      partes.push(x.type === "text" && typeof x.text === "string" ? x.text : `[${x.type ?? "contenido"}${x.mimeType ? ` ${x.mimeType}` : ""}${x.data ? `, ${x.data.length} car.` : ""}]`);
    }
    if (partes.length === 0 && r?.structuredContent !== undefined) partes.push(JSON.stringify(r.structuredContent));
    return { ok: r?.isError !== true, texto: partes.join("\n") };
  }

  cerrar(): Promise<void> { return this.t.cerrar(); }
}

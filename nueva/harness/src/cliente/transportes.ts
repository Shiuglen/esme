// Transportes del cliente: WebSocket (con `ws`) y stdio (un proceso hijo). Los dos entregan y reciben un mensaje JSON por vez.
import type { ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { DivisorLineas } from "../protocolo/mensajes.js";

export interface Transporte {
  enviar(texto: string): void;
  cerrar(): void;
  alRecibir: (texto: string) => void;
  /** Se llama una vez cuando el transporte se cae o se cierra. */
  alCerrar: (motivo: string) => void;
}

export function abrirWs(url: string, ficha: string, origen?: string): Promise<Transporte> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${ficha}` };
    if (origen) headers.Origin = origen;
    const ws = new WebSocket(url, ["esme.v1"], { headers, maxPayload: 256 * 1024 * 1024 });
    let abierto = false;
    const t: Transporte = {
      enviar: (x) => ws.send(x),
      cerrar: () => { try { ws.close(1000); } catch { ws.terminate(); } setTimeout(() => ws.terminate(), 1500).unref(); },
      alRecibir: () => undefined,
      alCerrar: () => undefined,
    };
    ws.on("unexpected-response", (_req: unknown, res: { statusCode?: number }) => { reject(new Error(`el servidor rechazó la conexión (HTTP ${res.statusCode ?? "?"})`)); ws.terminate(); });
    ws.on("error", (e: Error) => { if (!abierto) reject(e); });
    ws.on("open", () => { abierto = true; resolve(t); });
    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => t.alRecibir(Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8")));
    ws.on("close", (codigo: number) => { if (abierto) t.alCerrar(`WebSocket cerrado (${codigo})`); else reject(new Error(`WebSocket cerrado antes de abrir (${codigo})`)); });
  });
}

export function abrirStdio(proc: Pick<ChildProcess, "stdin" | "stdout" | "on" | "kill">): Transporte {
  const t: Transporte = {
    enviar: (x) => { proc.stdin?.write(x + "\n"); },
    cerrar: () => { try { proc.stdin?.end(); } catch { /* ya cerrado */ } },
    alRecibir: () => undefined,
    alCerrar: () => undefined,
  };
  const divisor = new DivisorLineas(256 * 1024 * 1024, (l) => t.alRecibir(l), () => undefined);
  proc.stdout?.on("data", (b: Buffer) => divisor.push(b));
  let avisado = false;
  const fin = (m: string) => { if (!avisado) { avisado = true; t.alCerrar(m); } };
  proc.stdout?.on("close", () => fin("el servidor cerró su salida"));
  proc.on("close", () => fin("el proceso del servidor terminó"));
  return t;
}

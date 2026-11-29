import { describe, expect, it } from "vitest";
import { ClienteEsme, ErrorHarness } from "@/nucleo/cliente";

class WSFalso {
  static todos: WSFalso[] = [];
  enviados: any[] = []; onopen: any; onmessage: any; onclose: any; onerror: any;
  constructor(public url: string) { WSFalso.todos.push(this); setTimeout(() => this.onopen?.(), 0); }
  send(t: string) {
    const m = JSON.parse(t); this.enviados.push(m);
    if (m.method === "inicializar") queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { versionProtocolo: "1.0" } }) }));
    else if (m.method === "eventos.suscribir") queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { reenviados: 0, cabeza: {} } }) }));
    else if (m.method === "falla") queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32030, message: "la carpeta cambió" } }) }));
  }
  push(o: unknown) { this.onmessage?.({ data: JSON.stringify(o) }); }
  close() { this.onclose?.(); }
}
const espera = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const notif = (sesion: string, seq: number) => ({ jsonrpc: "2.0", method: "evento", params: { sesion, seq, evento: { tipo: "modelo.texto", en: 1, sesion, texto: `t${seq}` } } });

describe("el cliente del harness", () => {
  it("saluda, se suscribe a todas las sesiones desde el principio, y no repite un evento ya visto", async () => {
    WSFalso.todos = [];
    const vistos: number[] = [];
    const c = new ClienteEsme({ url: "ws://x/esme", alEvento: (n) => vistos.push(n.seq), alEstado: () => {}, WS: WSFalso as never });
    await espera();
    const ws = WSFalso.todos[0]!;
    expect(ws.enviados[0]).toMatchObject({ method: "inicializar", params: { cliente: { nombre: "esme-0" }, capacidades: ["aprobaciones"] } });
    expect(ws.enviados[1]).toMatchObject({ method: "eventos.suscribir", params: { todas: true, desde: { "*": 0 } } });
    ws.push(notif("a", 1)); ws.push(notif("a", 2)); ws.push(notif("a", 2)); ws.push(notif("a", 1));
    expect(vistos).toEqual([1, 2]);
    c.cerrar();
  });
  it("al reconectar pide «desde» lo último que vio de cada sesión (sin huecos ni duplicados)", async () => {
    WSFalso.todos = [];
    const c = new ClienteEsme({ url: "ws://x/esme", alEvento: () => {}, alEstado: () => {}, WS: WSFalso as never });
    await espera();
    WSFalso.todos[0]!.push(notif("a", 1)); WSFalso.todos[0]!.push(notif("a", 2)); WSFalso.todos[0]!.push(notif("b", 1));
    WSFalso.todos[0]!.close();
    await espera(900);
    const ws2 = WSFalso.todos[1]!;
    expect(ws2).toBeDefined();
    expect(ws2.enviados.find((m) => m.method === "eventos.suscribir").params.desde).toEqual({ "*": 0, a: 2, b: 1 });
    c.cerrar();
  });
  it("un error del harness llega con su código y su mensaje", async () => {
    WSFalso.todos = [];
    const c = new ClienteEsme({ url: "ws://x/esme", alEvento: () => {}, alEstado: () => {}, WS: WSFalso as never });
    await espera();
    await expect(c.llamar("falla")).rejects.toMatchObject({ codigo: -32030, message: "la carpeta cambió" });
    await expect(c.llamar("falla")).rejects.toBeInstanceOf(ErrorHarness);
    c.cerrar();
  });
});

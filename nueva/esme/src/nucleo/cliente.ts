// Cliente del harness para el navegador: JSON-RPC 2.0 por WebSocket nativo, a través del puente (que pone la ficha; aquí nunca hay ficha).
// Se reconecta solo, vuelve a saludar y pide `desde` lo último que vio de cada sesión: sin huecos ni duplicados.
import type { Notificacion } from "./tipos";

export type EstadoConexion = "conectando" | "lista" | "caida";
export class ErrorHarness extends Error { constructor(readonly codigo: number, mensaje: string, readonly data?: unknown) { super(mensaje); } }

type Opciones = { url: string; alEvento: (n: Notificacion) => void; alEstado: (e: EstadoConexion) => void; WS?: typeof WebSocket };

export class ClienteEsme {
  private ws: WebSocket | undefined;
  private n = 0;
  private esperas = new Map<number, { ok: (v: any) => void; mal: (e: Error) => void }>();
  private ultima = new Map<string, number>();
  private abre: Promise<void>;
  private abrir!: () => void;
  private cerrado = false;
  private reintento = 0;
  estado: EstadoConexion = "conectando";
  constructor(private o: Opciones) { this.abre = new Promise((r) => { this.abrir = r; }); this.conectar(); }

  private poner(e: EstadoConexion) { this.estado = e; this.o.alEstado(e); }

  private conectar() {
    if (this.cerrado) return;
    this.poner("conectando");
    const WS = this.o.WS ?? WebSocket;
    const ws = new WS(this.o.url);
    this.ws = ws;
    ws.onopen = async () => {
      try {
        await this.crudo("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "esme-0", version: "0.0.1" }, capacidades: ["aprobaciones"] });
        const desde: Record<string, number> = { "*": 0 };
        for (const [s, n] of this.ultima) desde[s] = n;
        await this.crudo("eventos.suscribir", { todas: true, desde });
        this.reintento = 0;
        this.poner("lista");
        this.abrir();
      } catch { ws.close(); }
    };
    ws.onmessage = (m) => {
      let j: any; try { j = JSON.parse(String(m.data)); } catch { return; }
      for (const x of Array.isArray(j) ? j : [j]) this.recibir(x);
    };
    const caer = () => {
      if (this.ws !== ws) return;
      for (const [, e] of this.esperas) e.mal(new ErrorHarness(-1, "se cortó la conexión con el harness"));
      this.esperas.clear();
      this.abre = new Promise((r) => { this.abrir = r; });
      this.poner("caida");
      if (!this.cerrado) setTimeout(() => this.conectar(), Math.min(4000, 400 * 2 ** this.reintento++));
    };
    ws.onclose = caer; ws.onerror = () => { try { ws.close(); } catch { /* ya cerrado */ } };
  }

  private recibir(x: any) {
    if (x.method === "evento") {
      const p = x.params as Notificacion;
      const u = this.ultima.get(p.sesion);
      if (u !== undefined && p.seq <= u) return; // ya lo teníamos
      this.ultima.set(p.sesion, p.seq);
      this.o.alEvento(p);
      return;
    }
    if (x.id === undefined) return;
    const e = this.esperas.get(x.id);
    if (!e) return;
    this.esperas.delete(x.id);
    if (x.error) e.mal(new ErrorHarness(x.error.code, x.error.message, x.error.data)); else e.ok(x.result);
  }

  private crudo<T>(metodo: string, params: unknown): Promise<T> {
    return new Promise((ok, mal) => {
      const id = ++this.n;
      this.esperas.set(id, { ok, mal });
      try { this.ws!.send(JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params })); } catch (e) { this.esperas.delete(id); mal(e as Error); }
    });
  }

  /** Llama a un método del harness; si la conexión está caída, espera a que vuelva. */
  async llamar<T = any>(metodo: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.estado !== "lista") await this.abre;
    return this.crudo<T>(metodo, params);
  }

  cerrar() { this.cerrado = true; try { this.ws?.close(); } catch { /* ya cerrado */ } }
}

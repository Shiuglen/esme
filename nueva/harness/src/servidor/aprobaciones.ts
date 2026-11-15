// Aprobaciones de UNA sesión contestadas por clientes remotos.
// Garantiza: una aprobación existe desde que se emite el evento `aprobacion-pedida` hasta que alguien la contesta, vence
// el plazo o se cancela la tarea; contesta la PRIMERA respuesta (las demás reciben «ya contestada»); un id desconocido o
// una respuesta que no se ofreció no consume la aprobación; todo lo que no es una persona contestando es «denegar».
import { randomBytes } from "node:crypto";
import type { Aprobador, PeticionAprobacion, RespuestaAprobacion, ResultadoAprobacion } from "../contratos/index.js";

type Pendiente = {
  readonly posibles: readonly RespuestaAprobacion[];
  resolver(r: ResultadoAprobacion): void;
  readonly promesa: Promise<ResultadoAprobacion>;
  /** Ya tiene respuesta (de una persona, del plazo o de la cancelación). */
  contestada: boolean;
  /** El bucle ya está esperando esta aprobación (`pedir`). */
  pedido: boolean;
};
export type ResultadoResponder = "ok" | "ya-contestada" | "desconocida" | "no-ofrecida";

const TOPE_CONTESTADAS = 1000;

export class Aprobaciones implements Aprobador {
  private readonly pendientes = new Map<string, Pendiente>();
  private readonly contestadas = new Map<string, string>();

  /**
   * El id de una aprobación sale del id de llamada que ELIGE EL MODELO, así que puede repetirse. Si ya hubo una con este id (abierta o
   * contestada), se le añade un sufijo aleatorio: una respuesta tardía a la primera no puede aprobar la segunda orden.
   */
  idUnico(base: string): string {
    let id = base;
    while (this.tiene(id)) id = `${base}-${randomBytes(4).toString("hex")}`;
    return id;
  }

  tiene(id: string): boolean { return this.pendientes.has(id) || this.contestadas.has(id); }
  get abiertas(): number { let n = 0; for (const p of this.pendientes.values()) if (!p.contestada) n++; return n; }

  /** Se llama al emitir el evento `aprobacion-pedida`: desde aquí una respuesta ya es válida (aunque llegue antes de que el bucle espere). */
  ofrecer(id: string, posibles: readonly RespuestaAprobacion[]): void {
    if (this.pendientes.has(id)) return;
    let resolver!: (r: ResultadoAprobacion) => void;
    const promesa = new Promise<ResultadoAprobacion>((r) => { resolver = r; });
    this.pendientes.set(id, { posibles, resolver, promesa, contestada: false, pedido: false });
  }

  private recordar(id: string, como: string): void {
    this.contestadas.set(id, como);
    if (this.contestadas.size > TOPE_CONTESTADAS) this.contestadas.delete(this.contestadas.keys().next().value as string);
  }

  /** Cierra la aprobación con esta respuesta si aún no la tenía. Devuelve si la cerró. */
  private cerrarUna(id: string, p: Pendiente, como: string, r: ResultadoAprobacion): boolean {
    if (p.contestada) return false;
    p.contestada = true;
    this.recordar(id, como);
    p.resolver(r);
    if (p.pedido) this.pendientes.delete(id);
    return true;
  }

  responder(id: string, respuesta: RespuestaAprobacion): ResultadoResponder {
    const p = this.pendientes.get(id);
    if (!p) return this.contestadas.has(id) ? "ya-contestada" : "desconocida";
    if (p.contestada) return "ya-contestada";
    if (!p.posibles.includes(respuesta)) return "no-ofrecida";
    this.cerrarUna(id, p, "persona", { respuesta });
    return "ok";
  }

  /** El bucle llama aquí tras emitir el evento. Plazo o señal abortada: se retira y se deniega. */
  pedir(p: PeticionAprobacion, senal: AbortSignal): Promise<ResultadoAprobacion> {
    const e = this.pendientes.get(p.id);
    if (!e) return Promise.resolve({ respuesta: "denegar", razon: "la aprobación no estaba registrada (falla cerrado)" });
    e.pedido = true;
    if (e.contestada) { this.pendientes.delete(p.id); return e.promesa; } // la respuesta llegó antes de que el bucle esperase
    const alAbortar = () => { this.cerrarUna(p.id, e, "plazo-o-cancelada", { respuesta: "denegar", razon: "plazo vencido o tarea cancelada" }); this.pendientes.delete(p.id); };
    if (senal.aborted) alAbortar(); else senal.addEventListener("abort", alAbortar, { once: true });
    return e.promesa;
  }

  /** Fin del turno: lo que siga abierto se deniega. */
  denegarTodas(razon: string): void {
    for (const [id, p] of [...this.pendientes]) { this.cerrarUna(id, p, "plazo-o-cancelada", { respuesta: "denegar", razon }); this.pendientes.delete(id); }
  }
}

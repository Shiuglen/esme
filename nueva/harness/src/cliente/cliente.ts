// Cliente tipado del protocolo. Garantiza:
//  - cada método tiene los tipos de su esquema (los mismos que valida el servidor);
//  - los eventos llegan como iterador asíncrono, en orden, sin duplicados (se descarta lo que ya se vio) y, si se detecta un
//    hueco, se vuelve a pedir `desde` lo último visto;
//  - con WebSocket, si la conexión se cae se reconecta sola, vuelve a saludar y pide `desde` el último evento de cada sesión
//    seguida: lo perdido llega exactamente una vez. Las peticiones en vuelo al caerse fallan (no se reintentan solas: no
//    sabemos si el servidor las ejecutó).
import type { ChildProcess } from "node:child_process";
import type { Aprobador, PeticionAprobacion } from "../contratos/index.js";
import { CODIGOS, ErrorProtocolo } from "../protocolo/codigos.js";
import {
  VERSION_PROTOCOLO, mayorDe, type EventoProtocolo, type NombreMetodo, type ParamsDe, type ParamsEvento, type ResultadoDe,
} from "../protocolo/esquemas.js";
import { abrirStdio, abrirWs, type Transporte } from "./transportes.js";

export type EventoRecibido = { readonly sesion: string; readonly seq: number; readonly evento: EventoProtocolo };

export type OpcionesConexion = (
  | { readonly ws: string; readonly ficha: string }
  | { readonly stdio: Pick<ChildProcess, "stdin" | "stdout" | "on" | "kill"> }
) & {
  readonly nombre?: string;
  /** Capacidades del cliente. `aprobaciones`: puede contestar aprobaciones. */
  readonly capacidades?: readonly string[];
  /** Reconectar solo (WebSocket). Por defecto sí. */
  readonly reconectar?: boolean;
  readonly reintentos?: number;
  readonly esperaInicialMs?: number;
  readonly esperaMaxMs?: number;
  /** Eventos que se conservan en memoria para los iteradores. */
  readonly maxHistorial?: number;
  /** Cabecera `Origin` (solo para probar el rechazo de navegadores). */
  readonly origen?: string;
  readonly alReconectar?: (intento: number) => void;
};

export class ErrorCliente extends Error {
  constructor(mensaje: string, readonly codigo: "conexionPerdida" | "cerrado" | "version") { super(mensaje); this.name = "ErrorCliente"; }
}

type Pendiente = { resolve(v: unknown): void; reject(e: Error): void };

export async function conectar(o: OpcionesConexion): Promise<ClienteEsme> {
  const c = new ClienteEsme(o);
  await c.iniciar();
  return c;
}

export class ClienteEsme {
  private transporte: Transporte | undefined;
  private pendientes = new Map<number, Pendiente>();
  private siguiente = 1;
  private ultimaSeq = new Map<string, number>();
  private readonly seguidas = new Set<string>();
  private todas = false;
  private historial: EventoRecibido[] = [];
  private inicioHistorial = 0;
  private readonly esperas = new Set<() => void>();
  private cerradoPorUsuario = false;
  private muerto: ErrorCliente | undefined;
  private reconectando: Promise<void> | undefined;
  private resincronizando = new Set<string>();
  info!: ResultadoDe<"inicializar">;
  /** Cuántas veces se reconectó. */
  reconexiones = 0;

  constructor(private readonly o: OpcionesConexion) {}

  // ---- Conexión -----------------------------------------------------------------------------------------------------
  private async abrir(): Promise<Transporte> {
    const t = "ws" in this.o ? await abrirWs(this.o.ws, this.o.ficha, this.o.origen) : abrirStdio(this.o.stdio);
    t.alRecibir = (x) => this.recibir(x);
    t.alCerrar = (m) => this.alCaerse(t, m);
    return t;
  }

  private async saludar(): Promise<void> {
    const r = await this.enviarCrudo<"inicializar">("inicializar", {
      versionProtocolo: VERSION_PROTOCOLO, cliente: { nombre: this.o.nombre ?? "esme-cliente", version: "0.1.0" }, capacidades: [...(this.o.capacidades ?? [])],
    });
    if (mayorDe(r.versionProtocolo) !== mayorDe(VERSION_PROTOCOLO)) throw new ErrorCliente(`el servidor habla el protocolo ${r.versionProtocolo} y este cliente el ${VERSION_PROTOCOLO}`, "version");
    this.info = r;
  }

  async iniciar(): Promise<void> {
    this.transporte = await this.abrir();
    try { await this.saludar(); } catch (e) { this.transporte.cerrar(); this.transporte = undefined; throw e; }
  }

  private alCaerse(t: Transporte, motivo: string): void {
    if (this.transporte !== t) return;
    this.transporte = undefined;
    for (const [, p] of this.pendientes) p.reject(new ErrorCliente(`conexión perdida: ${motivo}`, "conexionPerdida"));
    this.pendientes.clear();
    if (this.cerradoPorUsuario) return;
    if (!("ws" in this.o) || this.o.reconectar === false) { this.morir(new ErrorCliente(`conexión cerrada: ${motivo}`, "cerrado")); return; }
    this.reconectando = this.reconectarBucle(motivo).finally(() => { this.reconectando = undefined; });
  }

  private morir(e: ErrorCliente): void { this.muerto = e; this.despertar(); }

  private async reconectarBucle(motivo: string): Promise<void> {
    const max = this.o.reintentos ?? 50;
    let espera = this.o.esperaInicialMs ?? 100;
    for (let intento = 1; intento <= max; intento++) {
      if (this.cerradoPorUsuario) return;
      await new Promise((r) => setTimeout(r, espera));
      espera = Math.min(espera * 2, this.o.esperaMaxMs ?? 2000);
      try {
        const t = await this.abrir();
        this.transporte = t;
        await this.saludar();
        await this.resuscribir();
        this.reconexiones++;
        this.o.alReconectar?.(intento);
        return;
      } catch (e) {
        const t = this.transporte;
        this.transporte = undefined;
        t?.cerrar();
        if (e instanceof ErrorCliente && e.codigo === "version") { this.morir(e); return; }
      }
    }
    this.morir(new ErrorCliente(`no se pudo reconectar tras ${max} intentos (${motivo})`, "cerrado"));
  }

  /** Vuelve a pedir lo seguido, `desde` lo último visto de cada sesión. */
  private async resuscribir(): Promise<void> {
    for (const s of this.seguidas) await this.enviarCrudo("eventos.suscribir", { sesion: s, desde: this.ultimaSeq.get(s) ?? 0 });
    if (this.todas) {
      const mapa: Record<string, number> = { "*": 0, ...Object.fromEntries(this.ultimaSeq) };
      await this.enviarCrudo("eventos.suscribir", { todas: true, desde: mapa });
    }
  }

  async cerrar(): Promise<void> {
    this.cerradoPorUsuario = true;
    this.transporte?.cerrar();
    this.transporte = undefined;
    for (const [, p] of this.pendientes) p.reject(new ErrorCliente("cliente cerrado", "cerrado"));
    this.pendientes.clear();
    this.morir(new ErrorCliente("cliente cerrado", "cerrado"));
  }

  /** Corta la conexión SIN cerrar el cliente (para probar la reconexión): el cliente se reconecta solo. */
  cortarConexion(): void { this.transporte?.cerrar(); }

  // ---- Peticiones ---------------------------------------------------------------------------------------------------
  private enviarCrudo<M extends NombreMetodo>(metodo: M, params: ParamsDe<M>): Promise<ResultadoDe<M>> {
    const t = this.transporte;
    if (!t) return Promise.reject(new ErrorCliente("no hay conexión", "conexionPerdida"));
    const id = this.siguiente++;
    return new Promise<ResultadoDe<M>>((resolve, reject) => {
      this.pendientes.set(id, { resolve: resolve as (v: unknown) => void, reject });
      try { t.enviar(JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params })); }
      catch (e) { this.pendientes.delete(id); reject(new ErrorCliente(`no se pudo enviar: ${(e as Error).message}`, "conexionPerdida")); }
    });
  }

  /** Llama a un método. Si se está reconectando, espera a que vuelva la conexión. */
  async llamar<M extends NombreMetodo>(metodo: M, params: ParamsDe<M>): Promise<ResultadoDe<M>> {
    if (this.muerto) throw this.muerto;
    if (this.reconectando) { await this.reconectando; if (this.muerto) throw this.muerto; }
    return this.enviarCrudo(metodo, params);
  }

  private recibir(texto: string): void {
    let m: unknown;
    try { m = JSON.parse(texto); } catch { return; }
    for (const x of Array.isArray(m) ? m : [m]) this.procesar(x as Record<string, unknown>);
  }

  private procesar(m: Record<string, unknown>): void {
    if (m.method === "evento" && m.params) { this.recibirEvento(m.params as ParamsEvento); return; }
    if (typeof m.id !== "number") return;
    const p = this.pendientes.get(m.id);
    if (!p) return;
    this.pendientes.delete(m.id);
    if (m.error) { const e = m.error as { code: number; message: string; data?: unknown }; p.reject(new ErrorProtocolo(e.code, e.message, e.data)); }
    else p.resolve(m.result);
  }

  // ---- Eventos ------------------------------------------------------------------------------------------------------
  private recibirEvento(p: ParamsEvento): void {
    const ultima = this.ultimaSeq.get(p.sesion);
    if (ultima !== undefined) {
      if (p.seq <= ultima) return; // ya lo teníamos
      if (p.seq > ultima + 1) { this.resincronizar(p.sesion); return; } // hueco: se vuelve a pedir; este llegará en el reenvío
    }
    this.ultimaSeq.set(p.sesion, p.seq);
    this.historial.push({ sesion: p.sesion, seq: p.seq, evento: p.evento });
    const tope = this.o.maxHistorial ?? 20_000;
    if (this.historial.length > tope) { const sobran = this.historial.length - tope; this.historial.splice(0, sobran); this.inicioHistorial += sobran; }
    this.despertar();
  }

  private resincronizar(sesion: string): void {
    if (this.resincronizando.has(sesion)) return;
    this.resincronizando.add(sesion);
    this.enviarCrudo("eventos.suscribir", { sesion, desde: this.ultimaSeq.get(sesion) ?? 0 })
      .catch(() => undefined)
      .finally(() => this.resincronizando.delete(sesion));
  }

  private despertar(): void { for (const f of [...this.esperas]) f(); }

  /**
   * Los eventos como iterador asíncrono. Con `sesion`: desde el primer evento de esa sesión que aún se conserva y en vivo.
   * Sin `sesion`: solo los nuevos (o todo lo conservado con `desdeInicio`). Termina al cerrar el cliente.
   */
  eventos(o: { sesion?: string; desdeInicio?: boolean; hasta?: (e: EventoRecibido) => boolean } = {}): AsyncIterableIterator<EventoRecibido> {
    let cursor = this.inicioHistorial + this.historial.length;
    if (o.desdeInicio) cursor = this.inicioHistorial;
    else if (o.sesion !== undefined) {
      const i = this.historial.findIndex((e) => e.sesion === o.sesion);
      if (i >= 0) cursor = this.inicioHistorial + i;
    }
    let terminado = false;
    const it: AsyncIterableIterator<EventoRecibido> = {
      [Symbol.asyncIterator]: () => it,
      next: async () => {
        for (;;) {
          if (terminado) return { done: true, value: undefined };
          if (cursor < this.inicioHistorial) cursor = this.inicioHistorial;
          while (cursor < this.inicioHistorial + this.historial.length) {
            const e = this.historial[cursor - this.inicioHistorial]!;
            cursor++;
            if (o.sesion === undefined || e.sesion === o.sesion) {
              if (o.hasta?.(e)) terminado = true;
              return { done: false, value: e };
            }
          }
          if (this.muerto) { terminado = true; if (this.muerto.codigo === "cerrado" && this.cerradoPorUsuario) return { done: true, value: undefined }; throw this.muerto; }
          await new Promise<void>((resolve) => { const f = () => { this.esperas.delete(f); resolve(); }; this.esperas.add(f); });
        }
      },
      return: async () => { terminado = true; return { done: true, value: undefined }; },
    };
    return it;
  }

  /** Espera un evento que cumpla `pred` (de la sesión dada), mirando también lo ya recibido de esa sesión. */
  async esperarEvento(sesion: string, pred: (e: EventoProtocolo) => boolean, ms = 30_000): Promise<EventoRecibido> {
    const it = this.eventos({ sesion });
    const limite = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("se acabó el tiempo esperando un evento")), ms).unref());
    try {
      for (;;) {
        const x = await Promise.race([it.next(), limite]);
        if (x.done) throw new Error("el flujo de eventos terminó");
        if (pred(x.value.evento)) return x.value;
      }
    } finally { await it.return?.(); }
  }

  // ---- Métodos tipados ----------------------------------------------------------------------------------------------
  servidorInfo() { return this.llamar("servidor.info", {}); }
  async crearSesion(p: ParamsDe<"sesion.crear">) {
    const r = await this.llamar("sesion.crear", p);
    this.seguidas.add(r.sesion);
    if (!this.ultimaSeq.has(r.sesion)) this.ultimaSeq.set(r.sesion, 0); // suscrita desde el evento 1
    return r;
  }
  lista() { return this.llamar("sesion.lista", {}); }
  leer(p: ParamsDe<"sesion.leer">) { return this.llamar("sesion.leer", p); }
  async seguir(p: ParamsDe<"sesion.seguir">) {
    const r = await this.llamar("sesion.seguir", p);
    this.seguidas.add(r.sesion);
    if (!this.ultimaSeq.has(r.sesion)) this.ultimaSeq.set(r.sesion, 0);
    return r;
  }
  /** Corrige el rumbo de una tarea en marcha (`despues: true`: no interrumpe, empieza un turno nuevo al acabar). `turno` es la guarda. */
  dirigir(p: ParamsDe<"sesion.dirigir">) { return this.llamar("sesion.dirigir", p); }
  cola(sesion: string) { return this.llamar("sesion.cola", { sesion }); }
  quitarDeCola(sesion: string, id?: string) { return this.llamar("sesion.cola.quitar", { sesion, ...(id ? { id } : {}) }); }
  bifurcar(sesion: string, punto?: string) { return this.llamar("sesion.bifurcar", { sesion, ...(punto ? { punto } : {}) }); }
  futuros(sesiones: string[], verificar?: boolean) { return this.llamar("sesion.futuros", { sesiones, ...(verificar !== undefined ? { verificar } : {}) }); }
  compactar(p: ParamsDe<"sesion.compactar">) { return this.llamar("sesion.compactar", p); }
  modelos(p: ParamsDe<"modelo.listar"> = {}) { return this.llamar("modelo.listar", p); }
  configurar(p: ParamsDe<"sesion.configurar">) { return this.llamar("sesion.configurar", p); }
  volver(sesion: string, punto: string) { return this.llamar("sesion.volver", { sesion, punto }); }
  cancelar(sesion: string) { return this.llamar("sesion.cancelar", { sesion }); }
  diferencia(sesion: string, maxParche?: number) { return this.llamar("copia.diferencia", { sesion, ...(maxParche !== undefined ? { maxParche } : {}) }); }
  avisos(sesion: string) { return this.llamar("copia.avisos", { sesion }); }
  aplicar(sesion: string) { return this.llamar("copia.aplicar", { sesion }); }
  descartar(sesion: string) { return this.llamar("copia.descartar", { sesion }); }
  responderAprobacion(sesion: string, id: string, respuesta: ParamsDe<"aprobacion.responder">["respuesta"]) { return this.llamar("aprobacion.responder", { sesion, id, respuesta }); }
  verificar(sesion: string) { return this.llamar("verificar.ejecutar", { sesion }); }

  /** Sigue una sesión: `desde` = último evento que ya tienes (0: todo; sin `desde`: solo lo nuevo). */
  async suscribir(sesion: string, desde?: number) {
    const r = await this.llamar("eventos.suscribir", { sesion, ...(desde !== undefined ? { desde } : {}) });
    this.seguidas.add(sesion);
    if (!this.ultimaSeq.has(sesion)) this.ultimaSeq.set(sesion, r.cabeza[sesion] ?? 0);
    return r;
  }
  async suscribirTodas(desde?: Record<string, number>) {
    const r = await this.llamar("eventos.suscribir", { todas: true, ...(desde ? { desde } : {}) });
    this.todas = true;
    for (const [id, n] of Object.entries(r.cabeza)) if (!this.ultimaSeq.has(id)) this.ultimaSeq.set(id, n);
    return r;
  }
  ultimoSeq(sesion: string): number { return this.ultimaSeq.get(sesion) ?? 0; }
}

/**
 * Contesta las aprobaciones de una sesión con un `Aprobador` (p. ej. el del terminal). Devuelve una función que lo detiene.
 * Si otro cliente contestó antes, el servidor lo dice y aquí se ignora.
 */
export function atenderAprobaciones(cliente: ClienteEsme, sesion: string, aprobador: Aprobador): () => void {
  const ctrl = new AbortController();
  const it = cliente.eventos({ sesion });
  void (async () => {
    const abiertas = new Map<string, AbortController>();
    try {
      for await (const { evento } of it) {
        if (ctrl.signal.aborted) break;
        if (evento.tipo === "aprobacion-respondida") abiertas.get(evento.id)?.abort();
        if (evento.tipo !== "aprobacion-pedida") continue;
        const peticion: PeticionAprobacion = {
          id: evento.id, idLlamada: evento.idLlamada, herramienta: evento.herramienta, parametros: evento.parametros, ...(evento.orden !== undefined ? { orden: evento.orden } : {}),
          motivo: evento.motivo, perfil: evento.perfil, red: evento.red, ...(evento.prefijo ? { prefijo: evento.prefijo } : {}), respuestasPosibles: evento.respuestasPosibles, vence: evento.vence,
        };
        const aborto = new AbortController();
        abiertas.set(evento.id, aborto);
        void aprobador.pedir(peticion, aborto.signal)
          .then((r) => (aborto.signal.aborted ? undefined : cliente.responderAprobacion(sesion, evento.id, r.respuesta)))
          .catch((e: unknown) => { if (!(e instanceof ErrorProtocolo && (e.codigo === CODIGOS.aprobacionYaContestada || e.codigo === CODIGOS.aprobacionDesconocida))) { /* otro fallo: el servidor denegará por plazo */ } })
          .finally(() => abiertas.delete(evento.id));
      }
    } catch { /* el cliente se cerró */ }
  })();
  return () => { ctrl.abort(); void it.return?.(); };
}

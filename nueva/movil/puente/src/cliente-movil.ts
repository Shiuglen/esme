// Cliente del puente para la app del teléfono (React Native). TypeScript puro: NO importa nada de Node.
// Solo necesita un WebSocket (el global de React Native, o uno que se le pase) y, si el sistema no trae
// `crypto.getRandomValues`, una fuente de bytes aleatorios (react-native-get-random-values). Cifrado: tweetnacl (Unlicense).
//
//   const { emparejamiento, cliente } = await emparejar(textoDelQr, { nombre: "Mi móvil" });   // guarda `emparejamiento` en el llavero
//   const cliente = await conectar(emparejamiento);
//   const { sesiones } = await cliente.lista();
//   for await (const { sesion, seq, evento } of cliente.eventos({ sesion: id })) { … }
import { aBase64, aBase64Url, deBase64, deBase64Url } from "./bytes.js";
import { abrirRespuesta, crearHola, nuevoPar, type EstadoTelefono, type MotivoRechazo, type ParDeClaves } from "./canal.js";
import { leerQr, ErrorQr, type ContenidoQr } from "./contenido-qr.js";
import { METODOS_PERMITIDOS, type MetodoMovil } from "./lista-blanca.js";

export { leerQr, ErrorQr, METODOS_PERMITIDOS };
export type { ContenidoQr, MetodoMovil };

// ---- Tipos -----------------------------------------------------------------------------------------------------------
/** Lo que la app debe guardar (en el llavero) al emparejar. Contiene la clave secreta del teléfono. */
export type Emparejamiento = {
  readonly version: 1;
  readonly puente: { readonly nombre: string; /** clave pública, base64url */ readonly clave: string; readonly direcciones: readonly string[] };
  readonly identidad: { /** base64 */ readonly publica: string; /** base64 */ readonly secreta: string };
  readonly nombreTelefono: string;
  readonly creado: number;
};

export type EstadoConexion = "conectando" | "conectado" | "reconectando" | "cerrado" | "revocado";
export type CodigoError = MotivoRechazo | "sin-conexion" | "conexion-perdida" | "canal-roto" | "cerrado" | "respuesta-invalida" | "tiempo";

const TEXTO_ERROR: Record<CodigoError, string> = {
  "codigo-caducado": "El código caducó. Genera uno nuevo en el ordenador.",
  "codigo-usado": "Ese código ya se usó. Genera uno nuevo en el ordenador.",
  "codigo-invalido": "El código no es correcto.",
  "no-emparejado": "Este teléfono ya no está emparejado con el ordenador.",
  "demasiados-intentos": "Demasiados intentos con este código. Genera uno nuevo en el ordenador.",
  "sin-conexion": "No se pudo llegar al ordenador. Comprueba que estáis en la misma red.",
  "conexion-perdida": "Se perdió la conexión con el ordenador.",
  "canal-roto": "La conexión segura se cortó.",
  cerrado: "La conexión está cerrada.",
  "respuesta-invalida": "El ordenador no contestó como se esperaba.",
  tiempo: "El ordenador tardó demasiado en contestar.",
};
export class ErrorCliente extends Error {
  constructor(readonly codigo: CodigoError) { super(TEXTO_ERROR[codigo]); this.name = "ErrorCliente"; }
}
/** El puente (o Esme) contestó con un error. */
export class ErrorPuente extends Error {
  constructor(readonly codigo: number, mensaje: string, readonly datos?: unknown) { super(mensaje); this.name = "ErrorPuente"; }
}

export interface SocketMinimo {
  send(datos: string): void;
  close(codigo?: number, motivo?: string): void;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code?: number }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}
export type FabricaSocket = (url: string, subprotocolo: string) => SocketMinimo;

export type OpcionesRed = {
  /** Cómo abrir un WebSocket. Por defecto, el `WebSocket` global (React Native lo trae). */
  readonly crearSocket?: FabricaSocket;
  /** Bytes aleatorios seguros. Por defecto, `crypto.getRandomValues`. */
  readonly aleatorio?: (n: number) => Uint8Array;
  readonly plazoSaludoMs?: number;
  readonly plazoPeticionMs?: number;
};
export type OpcionesConexion = OpcionesRed & {
  /** Reconectar solo (por defecto sí). */
  readonly reconectar?: boolean;
  readonly reintentos?: number;
  readonly esperaInicialMs?: number;
  readonly esperaMaxMs?: number;
  /** Otras direcciones donde buscar al puente (p. ej. lo que encontró Bonjour en el teléfono). */
  readonly descubrir?: () => Promise<readonly string[]>;
  readonly alCambiarEstado?: (e: EstadoConexion) => void;
  /** Eventos que se guardan en memoria para los iteradores. */
  readonly maxHistorial?: number;
};

export type EventoMovil = { readonly sesion: string; readonly seq: number; readonly evento: { readonly tipo: string; readonly [k: string]: unknown } };
export type ResumenTarea = { id: string; en: number; origen?: string; entradas: number; primera?: string; estado: string; copiaPendiente: boolean; seq: number };
export type CambioArchivo = { ruta: string; tipo: "anadido" | "modificado" | "borrado" };

// ---- Saludo ----------------------------------------------------------------------------------------------------------
type Canal = { socket: SocketMinimo; sesion: { enviar: { cifrar(t: string): string }; recibir: { abrir(t: string): string | undefined } }; nombrePuente: string };

function socketPorDefecto(url: string, subprotocolo: string): SocketMinimo {
  const W = (globalThis as { WebSocket?: new (u: string, p?: string | string[]) => SocketMinimo }).WebSocket;
  if (!W) throw new ErrorCliente("sin-conexion");
  return new W(url, subprotocolo);
}

/** Abre el WebSocket de una dirección y hace el saludo. Rechazado = `ErrorCliente` con el motivo; sin red = «sin-conexion». */
function saludar(direccion: string, o: OpcionesRed, datos: { fija: ParDeClaves; clavePuente: Uint8Array; nombre: string; codigo?: Uint8Array }): Promise<Canal> {
  return new Promise<Canal>((resolve, reject) => {
    let socket: SocketMinimo;
    try { socket = (o.crearSocket ?? socketPorDefecto)(`ws://${direccion}/`, "esme-movil.v1"); } catch { return reject(new ErrorCliente("sin-conexion")); }
    let hecho = false;
    let estado: EstadoTelefono | undefined;
    const fin = (e?: ErrorCliente, canal?: Canal) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      if (e) { socket.onmessage = null; socket.onclose = null; socket.onerror = null; try { socket.close(1000); } catch { /* ya cerrado */ } reject(e); } else resolve(canal!);
    };
    const reloj = setTimeout(() => fin(new ErrorCliente("tiempo")), o.plazoSaludoMs ?? 10_000);
    socket.onopen = () => {
      try {
        const h = crearHola({ fija: datos.fija, clavePuente: datos.clavePuente, nombre: datos.nombre, ...(datos.codigo ? { codigo: datos.codigo } : {}), ...(o.aleatorio ? { aleatorio: o.aleatorio } : {}) });
        estado = h.estado;
        socket.send(JSON.stringify(h.mensaje));
      } catch { fin(new ErrorCliente("sin-conexion")); }
    };
    socket.onmessage = (e) => {
      if (hecho || typeof e.data !== "string" || !estado) return fin(new ErrorCliente("respuesta-invalida"));
      let m: unknown;
      try { m = JSON.parse(e.data); } catch { return fin(new ErrorCliente("respuesta-invalida")); }
      const r = abrirRespuesta(m, estado);
      if (!r.ok) return fin(new ErrorCliente(r.motivo === "invalida" ? "respuesta-invalida" : r.motivo));
      fin(undefined, { socket, sesion: r.sesion, nombrePuente: r.nombrePuente });
    };
    socket.onerror = () => fin(new ErrorCliente("sin-conexion"));
    socket.onclose = () => fin(new ErrorCliente(estado ? "conexion-perdida" : "sin-conexion"));
  });
}

// ---- Emparejar y conectar --------------------------------------------------------------------------------------------
export type OpcionesEmparejar = OpcionesConexion & { /** Cómo se llamará este teléfono en la lista del ordenador. */ readonly nombre: string; readonly ahora?: () => number };

/** Empareja a partir del texto del QR. Devuelve lo que hay que guardar y el cliente ya conectado. */
export async function emparejar(textoQr: string, o: OpcionesEmparejar): Promise<{ emparejamiento: Emparejamiento; cliente: ClienteMovil }> {
  const q = leerQr(textoQr);
  if (q.x <= (o.ahora?.() ?? Date.now())) throw new ErrorCliente("codigo-caducado");
  const fija = nuevoPar(o.aleatorio);
  const clavePuente = deBase64Url(q.k);
  const codigo = deBase64Url(q.c);
  let ultimo: unknown = new ErrorCliente("sin-conexion");
  for (const d of q.a) {
    try {
      const canal = await saludar(d, o, { fija, clavePuente, nombre: o.nombre, codigo });
      const emparejamiento: Emparejamiento = {
        version: 1, puente: { nombre: canal.nombrePuente, clave: q.k, direcciones: [...q.a] },
        identidad: { publica: aBase64(fija.publica), secreta: aBase64(fija.secreta) }, nombreTelefono: o.nombre, creado: (o.ahora?.() ?? Date.now()),
      };
      return { emparejamiento, cliente: new ClienteMovil(emparejamiento, o, canal, d) };
    } catch (e) {
      ultimo = e;
      if (e instanceof ErrorCliente && e.codigo !== "sin-conexion" && e.codigo !== "tiempo") break; // el puente respondió: no tiene sentido probar otra dirección
    }
  }
  throw ultimo;
}

/** Conecta con un puente ya emparejado. */
export async function conectar(emp: Emparejamiento, o: OpcionesConexion = {}): Promise<ClienteMovil> {
  const c = new ClienteMovil(emp, o);
  await c.abrir();
  return c;
}

type Pendiente = { resolve(v: unknown): void; reject(e: Error): void };

export class ClienteMovil {
  private canal: Canal | undefined;
  private direccionActual: string | undefined;
  private readonly pendientes = new Map<number, Pendiente>();
  private siguiente = 1;
  private readonly ultimaSeq = new Map<string, number>();
  private readonly seguidas = new Set<string>();
  private historial: EventoMovil[] = [];
  private inicioHistorial = 0;
  private readonly esperas = new Set<() => void>();
  private readonly oyentes = new Set<(e: EventoMovil) => void>();
  private cerradoPorUsuario = false;
  private muerto: ErrorCliente | undefined;
  private reconectando: Promise<void> | undefined;
  private readonly resincronizando = new Set<string>();
  private _estado: EstadoConexion = "conectando";
  nombrePuente: string;
  /** Cuántas veces se reconectó. */
  reconexiones = 0;

  constructor(readonly emparejamiento: Emparejamiento, private readonly o: OpcionesConexion = {}, canalInicial?: Canal, direccion?: string) {
    this.nombrePuente = emparejamiento.puente.nombre;
    if (canalInicial) { this.adoptar(canalInicial, direccion); this.poner("conectado"); }
  }

  get estado(): EstadoConexion { return this._estado; }
  private poner(e: EstadoConexion) { if (this._estado !== e) { this._estado = e; try { this.o.alCambiarEstado?.(e); } catch { /* la app no rompe el canal */ } } }

  // ---- Conexión ----
  private fija(): ParDeClaves { return { publica: deBase64(this.emparejamiento.identidad.publica), secreta: deBase64(this.emparejamiento.identidad.secreta) }; }

  private async intentar(direcciones: readonly string[]): Promise<void> {
    let ultimo: unknown = new ErrorCliente("sin-conexion");
    for (const d of direcciones) {
      try {
        const canal = await saludar(d, this.o, { fija: this.fija(), clavePuente: deBase64Url(this.emparejamiento.puente.clave), nombre: this.emparejamiento.nombreTelefono });
        this.adoptar(canal, d);
        return;
      } catch (e) { ultimo = e; if (e instanceof ErrorCliente && e.codigo !== "sin-conexion" && e.codigo !== "tiempo" && e.codigo !== "conexion-perdida") break; }
    }
    throw ultimo;
  }

  async abrir(): Promise<void> {
    this.poner("conectando");
    try { await this.intentar(await this.direcciones()); } catch (e) { this.poner("cerrado"); throw e; }
    this.poner("conectado");
  }

  private async direcciones(): Promise<string[]> {
    const lista = [...(this.direccionActual ? [this.direccionActual] : []), ...this.emparejamiento.puente.direcciones];
    try { lista.push(...((await this.o.descubrir?.()) ?? [])); } catch { /* sin Bonjour: se usan las guardadas */ }
    return [...new Set(lista)];
  }

  private adoptar(canal: Canal, direccion?: string): void {
    this.canal = canal;
    this.direccionActual = direccion;
    canal.socket.onmessage = (e) => { if (this.canal === canal) this.alMensaje(canal, e.data); };
    canal.socket.onclose = () => this.alCaerse(canal);
    canal.socket.onerror = () => undefined;
  }

  private alCaerse(canal: Canal): void {
    if (this.canal !== canal) return;
    this.canal = undefined;
    for (const [, p] of this.pendientes) p.reject(new ErrorCliente("conexion-perdida"));
    this.pendientes.clear();
    if (this.cerradoPorUsuario) return;
    if (this.o.reconectar === false) { this.morir(new ErrorCliente("cerrado"), "cerrado"); return; }
    this.poner("reconectando");
    this.reconectando = this.bucleReconexion().finally(() => { this.reconectando = undefined; });
  }

  private morir(e: ErrorCliente, estado: EstadoConexion): void { this.muerto = e; this.poner(estado); this.despertar(); }

  private async bucleReconexion(): Promise<void> {
    const max = this.o.reintentos ?? 60;
    let espera = this.o.esperaInicialMs ?? 200;
    for (let i = 1; i <= max; i++) {
      if (this.cerradoPorUsuario) return;
      await new Promise((r) => setTimeout(r, espera));
      espera = Math.min(espera * 2, this.o.esperaMaxMs ?? 5000);
      try {
        await this.intentar(await this.direcciones());
        await this.resuscribir();
        this.reconexiones++;
        this.poner("conectado");
        return;
      } catch (e) {
        if (e instanceof ErrorCliente && e.codigo === "no-emparejado") { this.morir(e, "revocado"); return; }
        const c = this.canal; this.canal = undefined; try { (c as Canal | undefined)?.socket.close(1000); } catch { /* ya cerrado */ }
      }
    }
    this.morir(new ErrorCliente("sin-conexion"), "cerrado");
  }

  /** Vuelve a pedir lo que se seguía, `desde` lo último visto de cada sesión. */
  private async resuscribir(): Promise<void> {
    for (const s of this.seguidas) await this.enviarCrudo("eventos.suscribir", { sesion: s, desde: this.ultimaSeq.get(s) ?? 0 });
  }

  async cerrar(): Promise<void> {
    this.cerradoPorUsuario = true;
    const c = this.canal;
    this.canal = undefined;
    try { c?.socket.close(1000, "adiós"); } catch { /* ya cerrado */ }
    for (const [, p] of this.pendientes) p.reject(new ErrorCliente("cerrado"));
    this.pendientes.clear();
    this.morir(new ErrorCliente("cerrado"), "cerrado");
  }

  /** Corta la conexión SIN cerrar el cliente (para probar la reconexión). */
  cortarConexion(): void { try { this.canal?.socket.close(1000); } catch { /* ya cerrado */ } }

  // ---- Peticiones ----
  private enviarCrudo(metodo: MetodoMovil, params: Record<string, unknown>): Promise<unknown> {
    const canal = this.canal;
    if (!canal) return Promise.reject(new ErrorCliente("conexion-perdida"));
    const id = this.siguiente++;
    return new Promise<unknown>((resolve, reject) => {
      const reloj = setTimeout(() => { if (this.pendientes.delete(id)) reject(new ErrorCliente("tiempo")); }, this.o.plazoPeticionMs ?? 60_000);
      this.pendientes.set(id, { resolve: (v) => { clearTimeout(reloj); resolve(v); }, reject: (e) => { clearTimeout(reloj); reject(e); } });
      try { canal.socket.send(canal.sesion.enviar.cifrar(JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params }))); }
      catch { clearTimeout(reloj); this.pendientes.delete(id); reject(new ErrorCliente("conexion-perdida")); }
    });
  }

  /** Llama a un método de la lista blanca. Si se está reconectando, espera a que vuelva la conexión. */
  async llamar<T = unknown>(metodo: MetodoMovil, params: Record<string, unknown> = {}): Promise<T> {
    if (!(METODOS_PERMITIDOS as readonly string[]).includes(metodo)) throw new ErrorPuente(-32601, "el teléfono no puede hacer esto");
    if (this.muerto) throw this.muerto;
    if (this.reconectando) { await this.reconectando; if (this.muerto) throw this.muerto; }
    return this.enviarCrudo(metodo, params) as Promise<T>;
  }

  private alMensaje(canal: Canal, dato: unknown): void {
    if (typeof dato !== "string") return this.romper(canal);
    const claro = canal.sesion.recibir.abrir(dato);
    if (claro === undefined) return this.romper(canal); // repetido, reordenado o manipulado: se corta y se reconecta con claves nuevas
    let m: Record<string, unknown>;
    try { m = JSON.parse(claro) as Record<string, unknown>; } catch { return; }
    if (m.method === "evento" && m.params) { this.recibirEvento(m.params as { sesion: string; seq: number; evento: EventoMovil["evento"] }); return; }
    if (typeof m.id !== "number") return;
    const p = this.pendientes.get(m.id);
    if (!p) return;
    this.pendientes.delete(m.id);
    if (m.error) { const e = m.error as { code: number; message: string; data?: unknown }; p.reject(new ErrorPuente(e.code, e.message, e.data)); }
    else p.resolve(m.result);
  }
  private romper(canal: Canal): void { try { canal.socket.close(4400, "canal roto"); } catch { /* ya cerrado */ } this.alCaerse(canal); }

  // ---- Eventos ----
  private recibirEvento(p: { sesion: string; seq: number; evento: EventoMovil["evento"] }): void {
    const ultima = this.ultimaSeq.get(p.sesion);
    if (ultima !== undefined) {
      if (p.seq <= ultima) return; // ya lo teníamos
      if (p.seq > ultima + 1) { this.resincronizar(p.sesion); return; } // hueco: se vuelve a pedir
    }
    this.ultimaSeq.set(p.sesion, p.seq);
    const e: EventoMovil = { sesion: p.sesion, seq: p.seq, evento: p.evento };
    this.historial.push(e);
    const tope = this.o.maxHistorial ?? 20_000;
    if (this.historial.length > tope) { const sobran = this.historial.length - tope; this.historial.splice(0, sobran); this.inicioHistorial += sobran; }
    for (const f of [...this.oyentes]) { try { f(e); } catch { /* la app no rompe el canal */ } }
    this.despertar();
  }
  private resincronizar(sesion: string): void {
    if (this.resincronizando.has(sesion)) return;
    this.resincronizando.add(sesion);
    this.enviarCrudo("eventos.suscribir", { sesion, desde: this.ultimaSeq.get(sesion) ?? 0 }).catch(() => undefined).finally(() => this.resincronizando.delete(sesion));
  }
  private despertar(): void { for (const f of [...this.esperas]) f(); }

  /** Recibe cada evento nuevo con una función. Devuelve cómo dejar de recibir. */
  alEvento(f: (e: EventoMovil) => void): () => void { this.oyentes.add(f); return () => { this.oyentes.delete(f); }; }

  /** Los eventos como iterador asíncrono (en orden, sin duplicados, también tras reconectar). Termina al cerrar el cliente. */
  eventos(o: { sesion?: string; desdeInicio?: boolean } = {}): AsyncIterableIterator<EventoMovil> {
    let cursor = this.inicioHistorial + this.historial.length;
    if (o.desdeInicio) cursor = this.inicioHistorial;
    else if (o.sesion !== undefined) { const i = this.historial.findIndex((e) => e.sesion === o.sesion); if (i >= 0) cursor = this.inicioHistorial + i; }
    let terminado = false;
    const it: AsyncIterableIterator<EventoMovil> = {
      [Symbol.asyncIterator]: () => it,
      next: async () => {
        for (;;) {
          if (terminado) return { done: true, value: undefined };
          if (cursor < this.inicioHistorial) cursor = this.inicioHistorial;
          while (cursor < this.inicioHistorial + this.historial.length) {
            const e = this.historial[cursor - this.inicioHistorial]!;
            cursor++;
            if (o.sesion === undefined || e.sesion === o.sesion) return { done: false, value: e };
          }
          if (this.muerto) { terminado = true; if (this.cerradoPorUsuario) return { done: true, value: undefined }; throw this.muerto; }
          await new Promise<void>((resolve) => { const f = () => { this.esperas.delete(f); resolve(); }; this.esperas.add(f); });
        }
      },
      return: async () => { terminado = true; return { done: true, value: undefined }; },
    };
    return it;
  }

  /** Espera un evento que cumpla `pred` (de la sesión dada), mirando también lo ya recibido. */
  async esperarEvento(sesion: string, pred: (e: EventoMovil["evento"]) => boolean, ms = 30_000): Promise<EventoMovil> {
    const it = this.eventos({ sesion });
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, rej) => { reloj = setTimeout(() => rej(new ErrorCliente("tiempo")), ms); });
    try {
      for (;;) {
        const x = await Promise.race([it.next(), limite]);
        if (x.done) throw new ErrorCliente("cerrado");
        if (pred(x.value.evento)) return x.value;
      }
    } finally { clearTimeout(reloj); await it.return?.(); }
  }

  // ---- Lo que puede hacer un teléfono (y nada más) ----
  /** Las tareas, con su estado. */
  lista(): Promise<{ sesiones: ResumenTarea[] }> { return this.llamar("sesion.lista"); }
  /** Lo que hizo una tarea (mensajes y usos) desde una posición. */
  leer(p: { sesion: string; desde?: number; limite?: number }): Promise<{ entradas: unknown[]; siguiente: number; total: number; hoja: string | null }> { return this.llamar("sesion.leer", p); }
  /** Lanza una tarea nueva en una carpeta permitida para el móvil. Queda siguiéndola desde su primer evento. */
  async crearSesion(p: { carpeta: string; tarea: string; modelo?: string; razonamiento?: string; verificar?: boolean; modo?: "preguntar-siempre" | "auto-en-aislamiento" }): Promise<{ sesion: string; copia: { id: string; modo: string; ruta: string }; [k: string]: unknown }> {
    const r = await this.llamar<{ sesion: string; copia: { id: string; modo: string; ruta: string } }>("sesion.crear", p);
    this.seguidas.add(r.sesion);
    if (!this.ultimaSeq.has(r.sesion)) this.ultimaSeq.set(r.sesion, 0);
    return r;
  }
  /** Sigue una tarea. `desde` = último evento que ya tienes (0: todo; sin `desde`: solo lo nuevo). */
  async suscribir(sesion: string, desde?: number): Promise<{ reenviados: number; cabeza: Record<string, number> }> {
    const r = await this.llamar<{ reenviados: number; cabeza: Record<string, number> }>("eventos.suscribir", { sesion, ...(desde !== undefined ? { desde } : {}) });
    this.seguidas.add(sesion);
    if (!this.ultimaSeq.has(sesion)) this.ultimaSeq.set(sesion, desde !== undefined ? desde : (r.cabeza[sesion] ?? 0));
    return r;
  }
  async dejarDeSeguir(sesion: string): Promise<{ ok: boolean }> { this.seguidas.delete(sesion); return this.llamar("eventos.cancelar", { sesion }); }
  responderAprobacion(sesion: string, id: string, respuesta: "permitir-una-vez" | "denegar"): Promise<{ ok: boolean }> { return this.llamar("aprobacion.responder", { sesion, id, respuesta }); }
  diferencia(sesion: string, maxParche?: number): Promise<{ archivos: CambioArchivo[]; parche: string; truncado: boolean }> { return this.llamar("copia.diferencia", { sesion, ...(maxParche !== undefined ? { maxParche } : {}) }); }
  avisos(sesion: string): Promise<{ avisos: string[] }> { return this.llamar("copia.avisos", { sesion }); }
  aplicar(sesion: string): Promise<{ aplicados: CambioArchivo[] }> { return this.llamar("copia.aplicar", { sesion }); }
  descartar(sesion: string): Promise<{ ok: boolean }> { return this.llamar("copia.descartar", { sesion }); }
  ultimoSeq(sesion: string): number { return this.ultimaSeq.get(sesion) ?? 0; }
}
export { aBase64Url };

// El puente: corre en el ordenador, habla en local con el harness (esme-servidor) y expone a los teléfonos emparejados un canal
// cifrado de extremo a extremo por la red local. La ficha del harness se lee aquí y NO sale de este proceso.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname } from "node:os";
import { WebSocket, WebSocketServer } from "ws";
import { abrirWs, type Transporte } from "../../../harness/src/cliente/transportes.js";
import { VERSION_PROTOCOLO } from "../../../harness/src/protocolo/esquemas.js";
import { leerFichaConexion } from "../../../harness/src/servidor/ficha.js";
import { Almacen, idDeTelefono, type Telefono } from "./almacen.js";
import { anunciadorBonjour, type Anunciador } from "./anuncio.js";
import { aceptar, abrirHola, crearRespuesta, huella, pruebaDelCodigo, type Contador, type HolaAbierto, type MotivoRechazo } from "./canal.js";
import { aBase64, deBase64Url, iguales } from "./bytes.js";
import { crearQr } from "./qr.js";
import { CODIGOS_MOVIL, ErrorMovil, leerPeticion, revisarPeticion } from "./lista-blanca.js";

export const SUBPROTOCOLO = "esme-movil.v1";
const MAX_MENSAJE = 1024 * 1024; // lo que un teléfono puede enviar por mensaje (ya descifrado)
const MAX_PENDIENTES = 64; // peticiones en vuelo por teléfono
const MAX_CONEXIONES = 16;
const MAX_SIN_SALUDAR = 8; // en total
const MAX_SIN_SALUDAR_POR_ORIGEN = 2; // por dirección de origen: quien calla no puede ocupar todos los sitios
const PLAZO_SALUDO_MS = 5_000;

export type OpcionesPuente = {
  /** Carpeta del puente (clave fija, teléfonos, código, carpetas permitidas). */
  readonly datos: string;
  /** Carpeta de datos del harness donde está `servidor.json`. */
  readonly harnessDatos: string;
  /** Dirección de la red local en la que escuchar (ya resuelta: nunca «0.0.0.0» por defecto). */
  readonly host: string;
  readonly puerto?: number;
  readonly nombre?: string;
  /** `false` (o nada) no anuncia; `true` usa Bonjour; o un anunciador propio. */
  readonly anunciar?: boolean | Anunciador;
  readonly registrar?: (linea: string) => void;
  /** Tiempo para completar el saludo (5 s por defecto). */
  readonly plazoSaludoMs?: number;
  readonly ahora?: () => number;
};

type Conexion = {
  readonly ws: WebSocket;
  fase: "saludo" | "viva" | "cerrada";
  telefono?: Telefono;
  recibir?: Contador;
  enviar?: Contador;
  arriba?: Promise<Transporte>;
  transporteArriba?: Transporte;
  /** id de la petición hacia el harness → id que usó el teléfono. */
  readonly ids: Map<number, number | string>;
  siguienteId: number;
  readonly desde: number;
  readonly origen: string;
};

export class Puente {
  readonly almacen: Almacen;
  readonly puerto: number;
  readonly host: string;
  readonly nombre: string;
  readonly clavePublica: Uint8Array;
  private readonly http: Server;
  private readonly wss: WebSocketServer;
  private readonly conexiones = new Set<Conexion>();
  private anunciador: Anunciador | undefined;
  private barrido: NodeJS.Timeout | undefined;
  private cola: Promise<unknown> = Promise.resolve();
  private cerrado = false;

  private constructor(private readonly o: OpcionesPuente, almacen: Almacen, http: Server, wss: WebSocketServer, puerto: number) {
    this.almacen = almacen;
    this.http = http;
    this.wss = wss;
    this.puerto = puerto;
    this.host = o.host;
    this.nombre = o.nombre ?? `Esme en ${hostname()}`;
    this.clavePublica = almacen.identidad().publica;
  }

  static async crear(o: OpcionesPuente): Promise<Puente> {
    if ((o.host === "0.0.0.0" || o.host === "::") && !(o as { permitirTodas?: boolean }).permitirTodas) throw new Error("el puente no escucha en todas las redes: da la dirección de una interfaz concreta");
    const almacen = new Almacen(o.datos);
    almacen.identidad();
    const http = createServer((_req, res) => { res.writeHead(404, { Connection: "close" }).end(); });
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MENSAJE * 2, perMessageDeflate: false, handleProtocols: (p) => (p.has(SUBPROTOCOLO) ? SUBPROTOCOLO : false) });
    await new Promise<void>((resolve, reject) => { http.once("error", reject); http.listen(o.puerto ?? 0, o.host, () => resolve()); });
    const puerto = (http.address() as AddressInfo).port;
    const p = new Puente(o, almacen, http, wss, puerto);
    http.on("upgrade", (req, socket, head) => {
      const origen = (req.socket.remoteAddress ?? "?").replace(/^::ffff:/, "");
      if (p.cerrado || !p.hacerSitio(origen)) { socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); socket.destroy(); return; }
      wss.handleUpgrade(req, socket, head, (ws) => p.atender(ws, origen));
    });
    almacen.escribirEstado({ pid: process.pid, host: o.host, puerto, direcciones: [`${o.host}:${puerto}`], nombre: p.nombre, desde: new Date().toISOString() });
    if (o.anunciar) {
      p.anunciador = o.anunciar === true ? anunciadorBonjour() : o.anunciar;
      try { p.anunciador.publicar({ nombre: p.nombre, puerto, host: o.host, txt: { v: "1", id: huella(p.clavePublica) } }); } catch (e) { p.registrar(`no se pudo anunciar en la red local: ${(e as Error).message}`); }
    }
    p.barrido = setInterval(() => p.barrer(), 1000);
    p.barrido.unref();
    p.registrar(`escuchando en ${o.host}:${puerto}`);
    return p;
  }

  private registrar(l: string) { this.o.registrar?.(l); }
  private ahora() { return this.o.ahora?.() ?? Date.now(); }

  /** Un código nuevo y el texto del QR que lo lleva. */
  nuevoCodigoQr(): { texto: string; caduca: number } {
    return crearQr(this.almacen, { direcciones: [`${this.host}:${this.puerto}`], nombre: this.nombre }, this.ahora());
  }

  conectados(): { id: string; nombre: string }[] { return [...this.conexiones].filter((c) => c.telefono && c.fase === "viva").map((c) => ({ id: c.telefono!.id, nombre: c.telefono!.nombre })); }

  // ---- Conexiones -----------------------------------------------------------------------------------------------------
  /** Hace sitio para una conexión nueva: si hay demasiadas mudas (de ese origen o en total), echa la muda más vieja en vez de rechazar a la nueva. */
  private hacerSitio(origen: string): boolean {
    const mudas = [...this.conexiones].filter((c) => c.fase === "saludo");
    const masVieja = (l: Conexion[]) => l.reduce((a, b) => (b.desde < a.desde ? b : a));
    let echar: Conexion | undefined;
    const deOrigen = mudas.filter((c) => c.origen === origen);
    if (deOrigen.length >= MAX_SIN_SALUDAR_POR_ORIGEN) echar = masVieja(deOrigen);
    else if (mudas.length >= MAX_SIN_SALUDAR || this.conexiones.size >= MAX_CONEXIONES) {
      if (mudas.length === 0) return false;
      const cuenta = new Map<string, Conexion[]>();
      for (const c of mudas) cuenta.set(c.origen, [...(cuenta.get(c.origen) ?? []), c]);
      echar = masVieja([...cuenta.values()].reduce((a, b) => (b.length > a.length ? b : a))); // la más vieja del origen que más sitios ocupa
    }
    if (echar) { this.cortar(echar, 4408, "saludo demasiado lento"); this.soltar(echar); }
    return this.conexiones.size < MAX_CONEXIONES;
  }

  private atender(ws: WebSocket, origen: string): void {
    const c: Conexion = { ws, fase: "saludo", ids: new Map(), siguienteId: 2, desde: this.ahora(), origen };
    this.conexiones.add(c);
    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[], esBinario: boolean) => {
      if (esBinario) return this.cortar(c, 1003, "solo texto");
      const texto = Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8");
      if (c.fase === "saludo") { c.fase = "cerrada"; void this.saludar(c, texto).catch(() => this.cortar(c, 4401, "rechazado")); } // un solo mensaje de saludo por conexión
      else if (c.fase === "viva") { try { this.alRecibir(c, texto); } catch { this.registrar("mensaje que no se pudo tratar: conexión cortada"); this.cortar(c, 4400, "canal roto"); } }
      else this.cortar(c, 4400, "canal roto");
    });
    ws.on("close", () => this.soltar(c));
    ws.on("error", () => { /* el cierre lo trata 'close' */ });
  }

  private cortar(c: Conexion, codigo: number, motivo: string): void {
    c.fase = "cerrada";
    try { c.ws.close(codigo, motivo); } catch { c.ws.terminate(); }
    setTimeout(() => c.ws.terminate(), 1500).unref();
  }
  private soltar(c: Conexion): void {
    c.fase = "cerrada";
    this.conexiones.delete(c);
    c.ids.clear();
    try { c.transporteArriba?.cerrar(); } catch { /* ya cerrado */ }
    c.arriba?.then((t) => t.cerrar()).catch(() => undefined);
  }

  private barrer(): void {
    const ahora = this.ahora();
    const plazo = this.o.plazoSaludoMs ?? PLAZO_SALUDO_MS;
    for (const c of this.conexiones) {
      if (c.fase === "saludo" && ahora - c.desde > plazo) this.cortar(c, 4408, "saludo demasiado lento");
      if (c.fase === "viva" && c.telefono && !this.vigente(c.telefono)) { this.registrar(`teléfono revocado: ${c.telefono.nombre}`); this.cortar(c, 4403, "revocado"); }
    }
  }
  private vigente(t: Telefono): boolean { const x = this.almacen.telefono(t.id); return x !== undefined && x.publica === t.publica; }

  // ---- Saludo ---------------------------------------------------------------------------------------------------------
  private async saludar(c: Conexion, texto: string): Promise<void> {
    let h: HolaAbierto | undefined;
    try { h = abrirHola(JSON.parse(texto), this.almacen.identidad()); } catch { h = undefined; }
    if (!h) return this.cortar(c, 4401, "rechazado");
    const hola = h;
    // Emparejar y consumir el código es una sección crítica: dos teléfonos con el mismo código no pueden ganar los dos.
    const motivo = await this.serializar((): { telefono: Telefono } | { motivo: MotivoRechazo } => {
      if (hola.prueba) return this.emparejar(hola);
      const t = this.almacen.telefono(idDeTelefono(hola.clavefijaTelefono));
      if (!t || t.publica !== aBase64(hola.clavefijaTelefono)) return { motivo: "no-emparejado" };
      return { telefono: t };
    });
    if (c.ws.readyState !== WebSocket.OPEN) return;
    if ("motivo" in motivo) {
      this.registrar(`saludo rechazado: ${motivo.motivo}`);
      c.ws.send(JSON.stringify(crearRespuesta(hola, { ok: false, motivo: motivo.motivo })));
      return this.cortar(c, 4401, "rechazado");
    }
    const { respuesta, sesion } = aceptar(hola, this.nombre);
    c.telefono = motivo.telefono;
    c.enviar = sesion.enviar;
    c.recibir = sesion.recibir;
    c.fase = "viva";
    c.ws.send(JSON.stringify(respuesta));
    this.almacen.anotarConexion(motivo.telefono.id);
    this.registrar(`teléfono conectado: ${motivo.telefono.nombre}`);
  }

  private serializar<T>(f: () => T): Promise<T> {
    const r = this.cola.then(f, f) as Promise<T>;
    this.cola = r.catch(() => undefined);
    return r;
  }

  private emparejar(h: HolaAbierto): { telefono: Telefono } | { motivo: MotivoRechazo } {
    const p = this.almacen.pendiente();
    if (!p) return { motivo: "codigo-usado" };
    if (p.caduca <= this.ahora()) { this.almacen.quitarPendiente(); return { motivo: "codigo-caducado" }; }
    const esperada = pruebaDelCodigo(deBase64Url(p.codigo), this.clavePublica, h.efimeraTelefono, h.clavefijaTelefono);
    if (!h.prueba || !iguales(esperada, h.prueba)) {
      const n = this.almacen.anotarIntentoFallido();
      return { motivo: n >= 5 ? "demasiados-intentos" : "codigo-invalido" };
    }
    this.almacen.quitarPendiente(); // se gasta ANTES de registrar: un solo uso pase lo que pase después
    const t = this.almacen.registrar(h.nombre, h.clavefijaTelefono);
    this.registrar(`teléfono emparejado: ${t.nombre}`);
    return { telefono: t };
  }

  // ---- Mensajes de un teléfono ya emparejado ----------------------------------------------------------------------------
  private enviarAlTelefono(c: Conexion, obj: unknown): void {
    if (c.fase !== "viva" || !c.enviar || c.ws.readyState !== WebSocket.OPEN) return;
    if (c.ws.bufferedAmount > 16 * 1024 * 1024) return this.cortar(c, 1013, "no lees a tiempo");
    c.ws.send(c.enviar.cifrar(JSON.stringify(obj)));
  }
  private responder(c: Conexion, id: number | string | null, r: { result: unknown } | { error: { code: number; message: string; data?: unknown } }): void {
    this.enviarAlTelefono(c, { jsonrpc: "2.0", id, ...r });
  }

  private alRecibir(c: Conexion, base64: string): void {
    const claro = c.recibir!.abrir(base64);
    // Repetido, reordenado, perdido o manipulado: no descifra. Se corta la conexión (falla cerrado).
    if (claro === undefined) { this.registrar("mensaje que no descifra: conexión cortada"); return this.cortar(c, 4400, "canal roto"); }
    if (!this.vigente(c.telefono!)) return this.cortar(c, 4403, "revocado");
    if (claro.length > MAX_MENSAJE) return this.cortar(c, 1009, "mensaje demasiado grande");
    let id: number | string | null = null;
    try {
      const p = leerPeticion(JSON.parse(claro));
      id = p.id;
      const params = revisarPeticion(p, (carpeta) => this.almacen.resolverCarpeta(carpeta));
      if (c.ids.size >= MAX_PENDIENTES) throw new ErrorMovil(CODIGOS_MOVIL.demasiadasPeticiones, "demasiadas peticiones a la vez");
      const idArriba = c.siguienteId++;
      c.ids.set(idArriba, p.id); // se apunta YA (antes de esperar al harness): así el tope cuenta también las que aún están en camino
      void this.reenviar(c, idArriba, p.id, p.method, params);
    } catch (e) {
      if (e instanceof ErrorMovil) this.responder(c, id, { error: { code: e.codigo, message: e.message } });
      else if (e instanceof SyntaxError) this.responder(c, null, { error: { code: -32700, message: "no se pudo leer el mensaje" } });
      else this.responder(c, id, { error: { code: -32603, message: "error interno" } });
    }
  }

  // ---- Hacia el harness -------------------------------------------------------------------------------------------------
  /** Una conexión al harness por cada teléfono conectado: así `desde` y las suscripciones son de ese teléfono. */
  private abrirArriba(c: Conexion): Promise<Transporte> {
    c.arriba ??= (async () => {
      const f = leerFichaConexion(this.o.harnessDatos); // la ficha se queda en este proceso
      const t = await abrirWs(f.ws, f.ficha);
      c.transporteArriba = t;
      const esperaInicial = new Promise<void>((resolve, reject) => {
        t.alRecibir = (texto) => {
          let m: Record<string, unknown>;
          try { m = JSON.parse(texto) as Record<string, unknown>; } catch { return; }
          if (m.id === 1) { if (m.error) reject(new Error("el harness no aceptó el saludo")); else { t.alRecibir = (x) => this.desdeArriba(c, x); resolve(); } }
        };
        t.alCerrar = () => reject(new Error("el harness cerró la conexión"));
      });
      t.enviar(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "inicializar", params: { versionProtocolo: VERSION_PROTOCOLO, cliente: { nombre: "esme-movil-puente", version: "0.0.1" }, capacidades: ["aprobaciones"] } }));
      await esperaInicial;
      t.alCerrar = () => { c.arriba = undefined; c.transporteArriba = undefined; if (c.fase === "viva") this.cortar(c, 1011, "se perdió la conexión con Esme"); };
      return t;
    })();
    c.arriba.catch(() => { c.arriba = undefined; });
    return c.arriba;
  }

  private async reenviar(c: Conexion, idArriba: number, idTel: number | string, metodo: string, params: Record<string, unknown>): Promise<void> {
    const noDisponible = () => { c.ids.delete(idArriba); this.responder(c, idTel, { error: { code: CODIGOS_MOVIL.harnessNoDisponible, message: "Esme no está disponible en el ordenador" } }); };
    let t: Transporte;
    try { t = await this.abrirArriba(c); } catch { return noDisponible(); }
    if (!c.ids.has(idArriba)) return; // la conexión ya se soltó
    try { t.enviar(JSON.stringify({ jsonrpc: "2.0", id: idArriba, method: metodo, params })); }
    catch { noDisponible(); }
  }

  private desdeArriba(c: Conexion, texto: string): void {
    let m: Record<string, unknown>;
    try { m = JSON.parse(texto) as Record<string, unknown>; } catch { return; }
    if (m.method === "evento" && m.params) { this.enviarAlTelefono(c, { jsonrpc: "2.0", method: "evento", params: m.params }); return; }
    if (typeof m.id !== "number") return;
    const idTel = c.ids.get(m.id);
    if (idTel === undefined) return;
    c.ids.delete(m.id);
    if (m.error) this.responder(c, idTel, { error: m.error as { code: number; message: string; data?: unknown } });
    else this.responder(c, idTel, { result: m.result });
  }

  async cerrar(): Promise<void> {
    if (this.cerrado) return;
    this.cerrado = true;
    if (this.barrido) clearInterval(this.barrido);
    await this.anunciador?.detener().catch(() => undefined);
    for (const c of [...this.conexiones]) { this.cortar(c, 1001, "puente cerrándose"); this.soltar(c); }
    await new Promise<void>((r) => { this.http.close(() => r()); this.http.closeAllConnections(); setTimeout(r, 2000).unref(); });
    this.wss.close();
    this.almacen.borrarEstado();
  }
}

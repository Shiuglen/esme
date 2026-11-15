// WebSocket del servidor. Garantiza:
//  - escucha SOLO en 127.0.0.1 o ::1 salvo que se pida otra dirección de forma explícita (`permitirNoLoopback`);
//  - exige una ficha aleatoria (cabecera `Authorization: Bearer …` o subprotocolo `esme.ficha.<ficha>` para los navegadores), comparada
//    en tiempo constante, ANTES de aceptar la conexión;
//  - rechaza toda conexión con cabecera `Origin` que no esté en la lista de permitidos: una página web cualquiera no maneja el harness;
//  - con la dirección de bucle local, rechaza un `Host` que no sea de bucle local (defensa contra DNS rebinding);
//  - escribe dirección, puerto y ficha en `<datos>/servidor.json` (0600); un solo servidor por carpeta de datos (lo garantiza `ServidorEsme.crear`);
//  - la ficha no se escribe en ningún registro.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import { borrarFichaConexion, escribirFichaConexion, rutaFichaConexion } from "./ficha.js";
import type { ServidorEsme } from "./servidor.js";

export type OpcionesWs = {
  readonly host?: string;
  /** 0 = que elija el sistema. */
  readonly puerto?: number;
  /** Orígenes de navegador admitidos (p. ej. `app://esme`). Vacío: ninguna conexión de navegador. */
  readonly origenesPermitidos?: readonly string[];
  /** Permite escuchar fuera del bucle local. La ficha sigue siendo obligatoria, pero el tráfico no va cifrado. */
  readonly permitirNoLoopback?: boolean;
  readonly maxClientes?: number;
  /** Escribir `<datos>/servidor.json`. Por defecto sí. */
  readonly escribirFicha?: boolean;
  readonly keepaliveMs?: number;
};

export type WsEscuchando = { readonly url: string; readonly host: string; readonly puerto: number; readonly ficha: string; readonly rutaFicha: string | undefined; cerrar(): Promise<void> };

const BUCLE = new Set(["127.0.0.1", "::1", "localhost"]);
const esBucle = (h: string) => BUCLE.has(h) || /^127\.\d+\.\d+\.\d+$/.test(h);
const huella = (s: string) => createHash("sha256").update(s).digest();

export function extraerFicha(req: http.IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === "string") { const m = /^Bearer\s+(\S+)$/i.exec(auth); if (m) return m[1]; }
  const sub = req.headers["sec-websocket-protocol"];
  if (typeof sub === "string") for (const p of sub.split(",").map((x) => x.trim())) if (p.startsWith("esme.ficha.")) return p.slice("esme.ficha.".length);
  return undefined;
}

export async function escucharWs(servidor: ServidorEsme, o: OpcionesWs = {}): Promise<WsEscuchando> {
  const host = o.host ?? "127.0.0.1";
  if (!esBucle(host) && !o.permitirNoLoopback) throw new Error(`no se escucha en ${host}: solo en 127.0.0.1 o ::1 salvo que se pida explícitamente (permitirNoLoopback)`);
  const ficha = randomBytes(32).toString("base64url");
  const huellaFicha = huella(ficha);
  const origenes = new Set(o.origenesPermitidos ?? []);
  const maxClientes = o.maxClientes ?? 64;
  const escribirFicha = o.escribirFicha !== false;

  const wss = new WebSocketServer({
    noServer: true, perMessageDeflate: false,
    maxPayload: Math.max(servidor.limites.maxMensajeBytes * 16, 8 * 1024 * 1024),
    handleProtocols: (protocolos) => (protocolos.has("esme.v1") ? "esme.v1" : false),
  });
  const http1 = http.createServer((_req, res) => { res.writeHead(426, { "Content-Type": "text/plain" }); res.end("esme-servidor: solo WebSocket\n"); });
  const rechazar = (socket: import("node:stream").Duplex, codigo: number, texto: string) => {
    socket.write(`HTTP/1.1 ${codigo} ${texto}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  let puerto = 0;
  http1.on("upgrade", (req, socket, head) => {
    const origen = req.headers.origin;
    if (origen !== undefined && !origenes.has(origen)) { servidor.config.registrar?.(`conexión rechazada: origen no permitido`); return rechazar(socket, 403, "Forbidden"); }
    if (esBucle(host)) {
      const h = (req.headers.host ?? "").toLowerCase();
      const nombre = h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1).replace(/[[\]]/g, "") : h.split(":")[0]!;
      if (!esBucle(nombre)) { servidor.config.registrar?.("conexión rechazada: cabecera Host que no es de bucle local"); return rechazar(socket, 403, "Forbidden"); }
    }
    const recibida = extraerFicha(req);
    if (recibida === undefined || !timingSafeEqual(huella(recibida), huellaFicha)) { servidor.config.registrar?.("conexión rechazada: falta la ficha o no es válida"); return rechazar(socket, 401, "Unauthorized"); }
    if (wss.clients.size >= maxClientes) return rechazar(socket, 503, "Service Unavailable");
    wss.handleUpgrade(req, socket, head, (ws) => atender(ws));
  });

  const atender = (ws: WebSocket) => {
    let vivo = true;
    const c = servidor.abrirConexion({
      etiqueta: "ws",
      enviar: (t) => ws.send(t),
      cerrar: (codigo, motivo) => { try { ws.close(codigo ?? 1000, motivo); } catch { ws.terminate(); } setTimeout(() => ws.terminate(), 2000).unref(); },
      presionado: () => ws.bufferedAmount > 32 * 1024 * 1024,
    });
    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[], esBinario: boolean) => {
      if (esBinario) { ws.close(1003, "solo texto"); return; }
      const texto = Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8");
      void servidor.recibir(c, texto);
    });
    ws.on("pong", () => { vivo = true; });
    const latido = setInterval(() => { if (!vivo) { ws.terminate(); return; } vivo = false; try { ws.ping(); } catch { /* cerrada */ } }, o.keepaliveMs ?? 30_000);
    latido.unref();
    ws.on("close", () => { clearInterval(latido); servidor.cerrarConexion(c); });
    ws.on("error", () => { /* el cierre lo trata 'close' */ });
  };

  await new Promise<void>((resolve, reject) => { http1.once("error", reject); http1.listen(o.puerto ?? 0, host, () => resolve()); });
  puerto = (http1.address() as AddressInfo).port;
  const url = `ws://${host.includes(":") ? `[${host}]` : host}:${puerto}`;
  let rutaFicha: string | undefined;
  if (escribirFicha) rutaFicha = escribirFichaConexion(servidor.datos, { version: 1, pid: process.pid, ws: url, host, puerto, ficha, creado: Date.now() });

  let cerrado: Promise<void> | undefined;
  const cerrar = (): Promise<void> => (cerrado ??= (async () => {
    for (const ws of wss.clients) { try { ws.close(1001, "servidor cerrándose"); } catch { ws.terminate(); } }
    await new Promise<void>((r) => { http1.close(() => r()); http1.closeAllConnections(); setTimeout(r, 3000).unref(); });
    for (const ws of wss.clients) ws.terminate();
    if (escribirFicha) borrarFichaConexion(servidor.datos);
  })());
  servidor.alCerrar(cerrar);
  return { url, host, puerto, ficha, rutaFicha: escribirFicha ? rutaFichaConexion(servidor.datos) : undefined, cerrar };
}

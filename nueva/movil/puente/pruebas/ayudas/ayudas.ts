// Ayudas de las pruebas: el harness de VERDAD (esme-servidor --ws --falso) como proceso, puentes en 127.0.0.1 con puerto 0,
// un espía entre teléfono y puente que apunta todo lo que viaja, y un teléfono «crudo» para probar ataques.
// Todo lo que se abre se cierra solo al acabar. Nada usa el puerto 47321.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { afterAll } from "vitest";
import { Puente, type OpcionesPuente } from "../../src/puente.js";
import { abrirRespuesta, crearHola, nuevoPar, type ParDeClaves } from "../../src/canal.js";
import { deBase64Url } from "../../src/bytes.js";
import { leerQr } from "../../src/contenido-qr.js";
import type { FabricaSocket, SocketMinimo } from "../../src/cliente-movil.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ_PUENTE = path.resolve(AQUI, "..", "..");
export const HARNESS = path.resolve(RAIZ_PUENTE, "..", "..", "harness");

const limpiezas: (() => Promise<void> | void)[] = [];
afterAll(async () => { for (const f of limpiezas.splice(0).reverse()) { try { await f(); } catch { /* ya cerrado */ } } });
export const alAcabar = (f: () => Promise<void> | void) => { limpiezas.push(f); };

export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function esperar(cond: () => boolean | Promise<boolean>, ms = 15_000, que = "la condición"): Promise<void> {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return; await dormir(30); }
  throw new Error(`se acabó el tiempo esperando ${que}`);
}
export function temporal(prefijo: string): string {
  const d = mkdtempSync(path.join(tmpdir(), prefijo));
  alAcabar(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

// ---- El harness de verdad ---------------------------------------------------------------------------------------------
export type HarnessReal = { readonly datos: string; readonly ficha: string; readonly url: string; readonly proc: ChildProcess; cerrar(): Promise<void> };

export async function levantarHarness(): Promise<HarnessReal> {
  const datos = temporal("esme-h-");
  const proc = spawn(process.execPath, [path.join(HARNESS, "bin", "esme-servidor.mjs"), "--ws", "--falso", "--puerto", "0", "--datos", datos, "--sin-verificar", "--plazo-aprobacion", "20"], { stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  proc.stderr?.on("data", (b: Buffer) => { err += b.toString(); });
  const ruta = path.join(datos, "servidor.json");
  await esperar(() => existsSync(ruta) || proc.exitCode !== null, 40_000, "el fichero de conexión del harness").catch((e) => { throw new Error(`${(e as Error).message}\n${err}`); });
  if (proc.exitCode !== null) throw new Error(`el harness no arrancó: ${err}`);
  const j = JSON.parse(readFileSync(ruta, "utf8")) as { ficha: string; ws: string };
  const h: HarnessReal = {
    datos, ficha: j.ficha, url: j.ws, proc,
    async cerrar() {
      if (proc.exitCode !== null) return;
      proc.kill("SIGTERM");
      await new Promise<void>((r) => { proc.once("exit", () => r()); setTimeout(() => { proc.kill("SIGKILL"); r(); }, 20_000).unref(); });
    },
  };
  alAcabar(() => h.cerrar());
  return h;
}

/** Una carpeta de proyecto de mentira (con un fichero) para lanzar tareas. */
export function carpetaDeProyecto(): string {
  const d = temporal("esme-proy-");
  writeFileSync(path.join(d, "LEEME.md"), "# hola\n");
  return d;
}

// ---- El puente ------------------------------------------------------------------------------------------------------
export async function levantarPuente(o: Partial<OpcionesPuente> & { harnessDatos?: string } = {}): Promise<Puente> {
  const datos = o.datos ?? temporal("esme-p-");
  const p = await Puente.crear({ datos, harnessDatos: o.harnessDatos ?? temporal("esme-sin-harness-"), host: "127.0.0.1", puerto: 0, anunciar: false, ...o });
  alAcabar(() => p.cerrar());
  return p;
}

// ---- Teléfono con WebSocket de `ws` (forma de navegador) ---------------------------------------------------------------
export const crearSocketWs: FabricaSocket = (url, sub) => {
  const w = new WebSocket(url, [sub]);
  const s: SocketMinimo = { send: (d) => w.send(d), close: (c, m) => { try { w.close(c, m); } catch { w.terminate(); } }, onopen: null, onmessage: null, onclose: null, onerror: null };
  w.on("open", () => s.onopen?.({}));
  w.on("message", (d: Buffer | ArrayBuffer | Buffer[]) => s.onmessage?.({ data: Array.isArray(d) ? Buffer.concat(d).toString("utf8") : Buffer.from(d as ArrayBuffer).toString("utf8") }));
  w.on("close", (c: number) => s.onclose?.({ code: c }));
  w.on("error", (e: Error) => s.onerror?.(e));
  return s;
};

// ---- Espía: un proxy WebSocket entre el teléfono y el puente que apunta todo lo que viaja ----------------------------------
export type Direccion = "alPuente" | "alTelefono";
export type Espia = {
  readonly direccion: string; // «127.0.0.1:puerto» del espía
  /** Todas las tramas vistas, en orden. */
  readonly tramas: { dir: Direccion; texto: string; binaria: boolean }[];
  /** Todo lo que viajó, junto, para buscar cosas dentro. */
  todo(): string;
  /** Cambia lo que se reenvía: devuelve las tramas a enviar (por defecto, la misma). */
  gancho: ((dir: Direccion, texto: string, n: number) => string[]) | undefined;
  cortarTodo(): void;
  cerrar(): Promise<void>;
};

export async function levantarEspia(destino: string): Promise<Espia> {
  const http: Server = createServer((_q, r) => { r.writeHead(404).end(); });
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (p) => (p.has("esme-movil.v1") ? "esme-movil.v1" : false) });
  const pares = new Set<{ a: WebSocket; b: WebSocket }>();
  const e: Espia = {
    direccion: "", tramas: [], gancho: undefined,
    todo: () => e.tramas.map((t) => t.texto).join("\n"),
    cortarTodo() { for (const p of pares) { p.a.terminate(); p.b.terminate(); } },
    async cerrar() { e.cortarTodo(); await new Promise<void>((r) => { http.close(() => r()); http.closeAllConnections(); setTimeout(r, 1000).unref(); }); wss.close(); },
  };
  const contador: Record<Direccion, number> = { alPuente: 0, alTelefono: 0 };
  http.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (tel) => {
      const puente = new WebSocket(`ws://${destino}/`, ["esme-movil.v1"]);
      const par = { a: tel, b: puente };
      pares.add(par);
      const cola: string[] = [];
      const pasar = (dir: Direccion, a: WebSocket, texto: string, binaria: boolean) => {
        e.tramas.push({ dir, texto, binaria });
        const n = contador[dir]++;
        const salida = e.gancho && !binaria ? e.gancho(dir, texto, n) : [texto];
        for (const t of salida) { if (a.readyState === WebSocket.OPEN) a.send(t); }
      };
      puente.on("open", () => { for (const t of cola.splice(0)) pasar("alPuente", puente, t, false); });
      tel.on("message", (d: Buffer | ArrayBuffer | Buffer[], bin: boolean) => {
        const t = Array.isArray(d) ? Buffer.concat(d).toString("utf8") : Buffer.from(d as ArrayBuffer).toString("utf8");
        if (puente.readyState === WebSocket.OPEN) pasar("alPuente", puente, t, bin); else cola.push(t);
      });
      puente.on("message", (d: Buffer | ArrayBuffer | Buffer[], bin: boolean) => pasar("alTelefono", tel, Array.isArray(d) ? Buffer.concat(d).toString("utf8") : Buffer.from(d as ArrayBuffer).toString("utf8"), bin));
      tel.on("close", (c: number) => { try { puente.close(c === 1005 || c === 1006 ? 1000 : c); } catch { puente.terminate(); } pares.delete(par); });
      puente.on("close", (c: number) => { try { tel.close(c === 1005 || c === 1006 ? 1000 : c); } catch { tel.terminate(); } });
      tel.on("error", () => undefined);
      puente.on("error", () => undefined);
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  (e as { direccion: string }).direccion = `127.0.0.1:${(http.address() as AddressInfo).port}`;
  alAcabar(() => e.cerrar());
  return e;
}

// ---- Teléfono «crudo»: habla el canal a mano, sin las defensas ni la lista blanca del cliente ---------------------------------
export type Crudo = {
  readonly ws: WebSocket;
  readonly fija: ParDeClaves;
  /** Envía una petición (ya cifrada) y espera la respuesta con su id. */
  pedir(metodo: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Envía un objeto cualquiera cifrado, sin esperar. */
  enviarObjeto(o: unknown): void;
  /** Cifra y devuelve la trama sin enviarla (para repetirla o reordenarla). */
  cifrar(o: unknown): string;
  enviarTrama(t: string): void;
  recibidos: Record<string, unknown>[];
  cerrado: Promise<number>;
};

export async function telefonoCrudo(direccion: string, qrTexto: string | undefined, o: { fija?: ParDeClaves; clavePuente: Uint8Array; nombre?: string }): Promise<{ crudo?: Crudo; rechazo?: string; fija: ParDeClaves }> {
  const fija = o.fija ?? nuevoPar();
  const q = qrTexto ? leerQr(qrTexto) : undefined;
  const { mensaje, estado } = crearHola({ fija, clavePuente: o.clavePuente, nombre: o.nombre ?? "crudo", ...(q ? { codigo: deBase64Url(q.c) } : {}) });
  const ws = new WebSocket(`ws://${direccion}/`, ["esme-movil.v1"]);
  const cerrado = new Promise<number>((r) => ws.on("close", (c: number) => r(c)));
  ws.on("error", () => undefined);
  await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", (e: Error) => reject(e)); });
  const primera = new Promise<string>((resolve) => ws.once("message", (d: Buffer) => resolve(d.toString("utf8"))));
  ws.send(JSON.stringify(mensaje));
  const r = await Promise.race([primera, cerrado.then(() => undefined)]);
  if (r === undefined) return { rechazo: "cortado", fija };
  const abierto = abrirRespuesta(JSON.parse(r), estado);
  if (!abierto.ok) return { rechazo: abierto.motivo, fija };
  const { enviar, recibir } = abierto.sesion;
  const recibidos: Record<string, unknown>[] = [];
  const esperas = new Map<number, (m: Record<string, unknown>) => void>();
  ws.on("message", (d: Buffer) => {
    const claro = recibir.abrir(d.toString("utf8"));
    if (claro === undefined) return;
    const m = JSON.parse(claro) as Record<string, unknown>;
    recibidos.push(m);
    if (typeof m.id === "number") esperas.get(m.id)?.(m);
  });
  let id = 1;
  const crudo: Crudo = {
    ws, fija, recibidos, cerrado,
    cifrar: (obj) => enviar.cifrar(JSON.stringify(obj)),
    enviarObjeto: (obj) => ws.send(enviar.cifrar(JSON.stringify(obj))),
    enviarTrama: (t) => ws.send(t),
    pedir: (metodo, params = {}) => new Promise((resolve, reject) => {
      const mi = id++;
      esperas.set(mi, resolve);
      ws.send(enviar.cifrar(JSON.stringify({ jsonrpc: "2.0", id: mi, method: metodo, params })));
      setTimeout(() => reject(new Error(`sin respuesta a ${metodo}`)), 15_000).unref();
    }),
  };
  alAcabar(() => { try { ws.terminate(); } catch { /* ya cerrado */ } });
  return { crudo, fija };
}

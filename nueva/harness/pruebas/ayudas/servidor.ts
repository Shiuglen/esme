// Ayudas de las pruebas del servidor: servidores en 127.0.0.1 con puerto 0, HOME de mentira, modelos falsos guionados.
// Todo servidor y todo cliente que se crea aquí se cierra solo al acabar cada prueba (no queda ningún proceso ni puerto abierto).
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach } from "vitest";
import { conectar, type ClienteEsme, type OpcionesConexion } from "../../src/cliente/index.js";
import { guionEscribirNota, guionIntentarSalir, type Guion } from "../../src/falsos/index.js";
import { ServidorEsme, escucharWs, fabricaFalsa, guionLento, type ConfigServidor, type OpcionesWs, type WsEscuchando } from "../../src/servidor/index.js";
import type { EventoProtocolo } from "../../src/protocolo/esquemas.js";
import { escribirTodo, temporal, temporalVisible } from "./temporales.js";

const servidores: ServidorEsme[] = [];
const clientes: ClienteEsme[] = [];
afterEach(async () => {
  for (const c of clientes.splice(0)) await c.cerrar().catch(() => undefined);
  for (const s of servidores.splice(0)) await s.cerrar();
});

export const comillas = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function esperar(cond: () => boolean | Promise<boolean>, ms = 15_000, que = "la condición"): Promise<void> {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return; await dormir(40); }
  throw new Error(`se acabó el tiempo esperando ${que}`);
}

/** Guion: espera a que exista el fichero `go` (una orden aislada que lo vigila), luego escribe `archivo` y contesta. */
export const guionPausa = (go: string, marca: string, archivo = "NOTA-ESME.md"): Guion => (p) => {
  const n = p.mensajes.filter((m) => m.rol === "herramienta").length;
  if (n === 0) return { texto: "Espero.", llamadas: [{ id: `w-${marca}`, herramienta: "ejecutar", parametros: { command: `sh -c ${comillas(`while [ ! -f ${comillas(go)} ]; do sleep 0.05; done; echo ${marca}`)}` } }] };
  if (n === 1) return { texto: "Escribo.", llamadas: [{ id: `e-${marca}`, herramienta: "escribir", parametros: { path: archivo, content: `hecho por ${marca}\n` } }] };
  return { texto: "Listo (modelo falso)." };
};

/** Guion: intenta escribir fuera de la copia con una redirección a la vista (pide aprobación) con un id de llamada elegido. */
export const guionPedirAprobacion = (fuera: string, idLlamada: string): Guion => (p) => {
  const n = p.mensajes.filter((m) => m.rol === "herramienta").length;
  if (n === 0) return { texto: "Pido permiso.", llamadas: [{ id: idLlamada, herramienta: "ejecutar", parametros: { command: `echo escapado > ${comillas(fuera)}` } }] };
  return { texto: "Listo (modelo falso)." };
};

export type Servidor = {
  readonly servidor: ServidorEsme;
  readonly datos: string;
  readonly home: string;
  /** Marca única del modelo `lento` de este servidor (para buscar sus procesos sin confundirlos con los de otras pruebas). */
  readonly marcaLenta: string;
  readonly ws: WsEscuchando;
  readonly url: string;
  readonly ficha: string;
  conectar(o?: Partial<OpcionesConexion>): Promise<ClienteEsme>;
};

export async function levantar(o: { guiones?: Record<string, Guion>; config?: Partial<ConfigServidor>; ws?: OpcionesWs; datos?: string } = {}): Promise<Servidor> {
  const datos = o.datos ?? (await temporalVisible("esme-srv-"));
  const home = await temporal("esme-home-");
  await escribirTodo(home, { ".ssh/id_falso": "SECRETO-DE-MENTIRA\n" });
  const marcaLenta = `ESME-LENTO-${randomBytes(4).toString("hex")}`;
  const guiones: Record<string, Guion> = {
    nota: guionEscribirNota(), lento: guionLento(marcaLenta), fuera: guionIntentarSalir(path.join(datos, "FUERA-DE-LA-COPIA.txt")), ...o.guiones,
  };
  const servidor = await ServidorEsme.crear({
    datos, home, entorno: { ...process.env, HOME: home }, fabrica: fabricaFalsa(guiones), modeloPorDefecto: "nota",
    plazoComprobacionMs: 60_000, ...o.config,
  });
  servidores.push(servidor);
  const ws = await escucharWs(servidor, { puerto: 0, ...o.ws });
  const s: Servidor = {
    servidor, datos, home, marcaLenta, ws, url: ws.url, ficha: ws.ficha,
    async conectar(opc = {}) {
      const c = await conectar({ ws: ws.url, ficha: ws.ficha, capacidades: ["aprobaciones"], ...opc } as OpcionesConexion);
      clientes.push(c);
      return c;
    },
  };
  return s;
}

/** Los eventos de una sesión tal como quedaron en disco. */
export function leerLog(datos: string, id: string): { seq: number; en: number; evento: EventoProtocolo }[] {
  try { return readFileSync(path.join(datos, "eventos", `${id}.jsonl`), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

export const esEstado = (...estados: string[]) => (e: EventoProtocolo) => e.tipo === "tarea.estado" && estados.includes(e.estado);
export const TERMINALES = ["terminada", "cancelada", "cortada", "error"];

/** Ficheros (rutas) bajo `dir`, recursivo. */
export function ficheros(dir: string): string[] {
  const r: string[] = [];
  const rec = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) rec(p); else r.push(p); } };
  try { rec(dir); } catch { /* no existe */ }
  return r;
}

// ---- Servidor como proceso (la orden `esme-servidor` de verdad) ----------------------------------------------------------
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const procesos: ChildProcess[] = [];
afterEach(async () => {
  for (const p of procesos.splice(0)) {
    if (p.exitCode === null && p.signalCode === null) { p.kill("SIGKILL"); await new Promise((r) => p.once("close", r)); }
  }
});

export type ProcesoServidor = { proc: ChildProcess; salida: () => string; datos: string; home: string; ficha(): string; url(): string; terminar(senal?: NodeJS.Signals): Promise<number | null> };

export async function lanzarServidor(args: string[], o: { datos?: string } = {}): Promise<ProcesoServidor> {
  const datos = o.datos ?? (await temporalVisible("esme-proc-"));
  const home = await temporal("esme-home-");
  await escribirTodo(home, { ".ssh/id_falso": "SECRETO-DE-MENTIRA\n" });
  const proc = spawn(process.execPath, ["--import", "tsx", path.join(RAIZ, "src/cli/esme-servidor.ts"), "--datos", datos, ...args], {
    cwd: RAIZ, env: { ...process.env, HOME: home }, stdio: ["pipe", "pipe", "pipe"],
  });
  procesos.push(proc);
  let acumulado = "";
  proc.stdout!.on("data", (b: Buffer) => { acumulado += b.toString(); });
  proc.stderr!.on("data", (b: Buffer) => { acumulado += b.toString(); });
  const leerFicha = () => JSON.parse(readFileSync(path.join(datos, "servidor.json"), "utf8")) as { ficha: string; ws: string; pid: number };
  if (args.includes("--ws")) await esperar(() => existsSync(path.join(datos, "servidor.json")), 30_000, "el fichero de conexión");
  return {
    proc, datos, home, salida: () => acumulado, ficha: () => leerFicha().ficha, url: () => leerFicha().ws,
    terminar: (senal = "SIGTERM") => new Promise((res) => { proc.once("close", (c) => res(c)); proc.kill(senal); }),
  };
}
export const RAIZ_HARNESS = RAIZ;

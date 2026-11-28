// Puente Vivo del Organismo Esme: expone estado real, recibos verificados + superficies A2UI,
// auditoría de canarios bajo demanda, lanzamiento en vivo de `dirigir()` y transmisión por SSE/WebSocket.
// Garantías de seguridad:
//  - Solo escucha/atiende orígenes y cabeceras `Host` de bucle local (defensa contra DNS rebinding y CSRF/CSWSH).
//  - Exige ficha Bearer / cabecera en tiempo constante (`timingSafeEqual` sobre SHA-256) en todo `/organismo/*`.
//  - Rechaza path traversal y symlinks al leer recibos bajo `<datos>/dirigir/`, verificando siempre SHA-256 con `verificarRecibo`.
//  - Limita tamaño de cuerpo HTTP, concurrencia de `dirigir()`, concurrencia de auditoría de canarios y número de clientes SSE/WS.
//  - Redacta automáticamente patrones de secretos en cualquier mensaje de error o progreso emitido.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import type http from "node:http";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  auditarAislamientoConCanarios,
  type OpcionesAuditoriaCanarios,
  type ResultadoAuditoriaCanarios,
} from "../aislamiento/canarios.js";
import { conectar } from "../cliente/index.js";
import { dirigir, type OpcionesDirigir, type ResultadoDirigir } from "../dirigir/bucle.js";
import type { Motor } from "../dirigir/motor.js";
import { verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import { esSinDato, type ClaseObjetivo } from "../dirigir/tipos.js";
import { reciboASuperficieA2UI, validarSuperficieA2UI, type SuperficieA2UI } from "../ensayo/catalogo-a2ui.js";
import {
  ClienteMente,
  LibroEmpiricoModelos,
  type EstadisticaCubeta,
} from "../memoria/index.js";
import {
  redactarSecretosTexto,
  type PoolNodosEjecucion,
  type TelemetriaNodoPool,
} from "../remoto/index.js";
import type { FabricaTurnos } from "./fabrica.js";
import { GestorPortalUniversal, type OpcionesPortalUniversal } from "./portal-universal.js";
import {
  GestorPtyPersistente,
  esIdPtySeguro,
  type OpcionesGestorPty,
  type ResumenPty,
} from "./pty-persistente.js";
import type { ServidorEsme } from "./servidor.js";

const MAX_BYTES_CUERPO_JSON = 64 * 1024; // 64 KiB
const MAX_BYTES_RECIBO = 4 * 1024 * 1024; // 4 MiB
const MAX_CLIENTES_SSE = 32;
const MAX_CLIENTES_WS_ORGANISMO = 32;
const MAX_CORRIDAS_CONCURRENTES = 2;
const MAX_HISTORIAL_CORRIDAS = 24;
const MAX_LINEAS_PROGRESO = 80;
const ID_RECIBO_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);
const BUCLE_EXACTO = new Set(["127.0.0.1", "::1", "localhost"]);

export type EstadoNodoCabina = {
  readonly id: string;
  readonly tipo: "remoto" | "local";
  readonly estado: "sano" | "cuarentena" | "descartado";
  readonly concurrenciaAsignada: number;
  readonly nucleosDetectados: number | null;
  readonly ramDisponibleMb: number | null;
  readonly motivoDescarte?: string;
};

export type ResumenReciboCabina = {
  readonly id: string;
  readonly creado: string;
  readonly nivel: ReciboDirigir["veredicto"]["nivel"];
  readonly margen: ReciboDirigir["veredicto"]["margen"];
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly modelo: string;
  readonly casa: string;
  readonly fuerzaPorcentaje: number | null;
  readonly cotaBaja: number | null;
  readonly costePagadoUSD: number | null;
  readonly duracionMs: number;
  readonly carpetaIntacta: boolean | null;
  readonly huella: string;
};

export type EstadoCorridaCabina = {
  readonly corridaId: string;
  readonly estado: "en-curso" | "completada" | "error" | "cancelada";
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly modeloSolicitado: string;
  readonly iniciadaEn: string;
  readonly terminadaEn?: string;
  readonly reciboId?: string;
  readonly nivel?: ReciboDirigir["veredicto"]["nivel"];
  readonly error?: string;
  readonly progreso: readonly string[];
};

export type EstadoOrganismoVivo = {
  readonly ok: true;
  readonly generadoEn: string;
  readonly servidor: {
    readonly pid: number;
    readonly iniciadoEn: string;
    readonly uptimeMs: number;
    readonly clientesSse: number;
    readonly clientesWs: number;
  };
  readonly memoria: {
    readonly configurada: boolean;
    readonly disponible: boolean;
    readonly origen: "http" | "mcp" | "ninguna";
    readonly detalle: string;
  };
  readonly libroEmpirico: {
    readonly disponible: boolean;
    readonly totalRecibos: number;
    readonly cubetas: readonly EstadisticaCubeta[];
    readonly error?: string;
  };
  readonly recibos: {
    readonly total: number;
    readonly recientes: readonly ResumenReciboCabina[];
  };
  readonly nodosRemotos: readonly EstadoNodoCabina[];
  readonly ptySesiones: readonly ResumenPty[];
  readonly canarios: ResultadoAuditoriaCanarios | null;
  readonly corridas: readonly EstadoCorridaCabina[];
};

export type EventoOrganismo =
  | { readonly tipo: "estado"; readonly ts: string; readonly datos: EstadoOrganismoVivo }
  | { readonly tipo: "canarios.actualizado"; readonly ts: string; readonly datos: ResultadoAuditoriaCanarios }
  | { readonly tipo: "pty.actualizado"; readonly ts: string; readonly sesion: ResumenPty }
  | { readonly tipo: "dirigir.iniciado"; readonly ts: string; readonly corrida: EstadoCorridaCabina }
  | { readonly tipo: "dirigir.progreso"; readonly ts: string; readonly corridaId: string; readonly linea: string }
  | {
      readonly tipo: "dirigir.completado";
      readonly ts: string;
      readonly corridaId: string;
      readonly recibo: ResumenReciboCabina;
      readonly superficie: SuperficieA2UI;
    }
  | { readonly tipo: "dirigir.error"; readonly ts: string; readonly corridaId: string; readonly error: string };

export type OpcionesPuenteOrganismo = {
  /** Carpeta de datos del harness (por defecto `servidor.datos`). */
  readonly datos?: string;
  /** Fábrica de turnos para lanzar `dirigir()` en vivo (por defecto la del servidor). */
  readonly fabrica?: FabricaTurnos;
  /** Cliente de Mente Viva opcional para mostrar salud de memoria e inyectar en `dirigir()`. */
  readonly mente?: ClienteMente;
  /** Pool multi-nodo opcional para exponer estado en tiempo real de nodos remotos/locales. */
  readonly poolNodos?: PoolNodosEjecucion;
  /** Nodos declarativos opcionales si no se pasa `poolNodos`. */
  readonly nodosRemotos?: readonly EstadoNodoCabina[];
  /** Carpetas permitidas para `POST /organismo/dirigir` y `POST /organismo/pty` (si se indica, restringe estrictamente las rutas). */
  readonly carpetasPermitidas?: readonly string[];
  /** Opciones base adicionales para `dirigir()` (ej. `llamador`, `medirSinAislar`, `raizTemporal`, `tope`). */
  readonly opcionesDirigirBase?: Partial<Omit<OpcionesDirigir, "carpeta" | "objetivo" | "clase" | "datos" | "fabrica" | "alProgreso" | "senal">>;
  /** Opciones por defecto para `POST /organismo/auditar-canarios`. */
  readonly opcionesCanarios?: OpcionesAuditoriaCanarios;
  /** Opciones para el gestor de sesiones PTY persistentes aisladas en `AislamientoBwrap`. */
  readonly opcionesPty?: OpcionesGestorPty;
  /** Opciones y ganchos opcionales del Portal Universal (`/`, `/portal`, `/portal/*`). */
  readonly opcionesPortal?: OpcionesPortalUniversal;
  /** Tope de corridas `dirigir()` simultáneas (por defecto 2). */
  readonly maxCorridasConcurrentes?: number;
  /** Exponer también la Cabina Viva en `GET /cabina` (por defecto `true` en loopback). */
  readonly habilitarCabina?: boolean;
};

type ContextoRedPuente = {
  readonly host: string;
  readonly puerto: () => number;
  readonly wsUrl: () => string;
  readonly ficha: string;
  readonly origenesPermitidos: ReadonlySet<string>;
  readonly servidor: ServidorEsme;
};

const sha256Buf = (s: string): Buffer => createHash("sha256").update(s).digest();

export function esHostBucleValido(hostHeader: string | undefined): boolean {
  if (!hostHeader || typeof hostHeader !== "string") return false;
  const h = hostHeader.trim().toLowerCase();
  if (!h || /[\s/\\@]/.test(h)) return false;
  let nombre: string;
  let puertoStr: string | undefined;
  if (h.startsWith("[")) {
    const fin = h.indexOf("]");
    if (fin < 0) return false;
    nombre = h.slice(1, fin);
    const resto = h.slice(fin + 1);
    if (resto !== "") {
      if (!/^:\d{1,5}$/.test(resto)) return false;
      puertoStr = resto.slice(1);
    }
  } else {
    const partes = h.split(":");
    if (partes.length > 2) return false;
    nombre = partes[0]!;
    if (partes[1] !== undefined) {
      if (!/^\d{1,5}$/.test(partes[1])) return false;
      puertoStr = partes[1];
    }
  }
  if (puertoStr !== undefined) {
    const p = Number.parseInt(puertoStr, 10);
    if (!Number.isInteger(p) || p < 1 || p > 65535) return false;
  }
  if (BUCLE_EXACTO.has(nombre)) return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(nombre);
  if (!m) return false;
  return [m[1], m[2], m[3]].every((oct) => Number.parseInt(oct!, 10) <= 255);
}

export function esOrigenPermitidoCabina(
  origenHeader: string | undefined,
  puertoActual: number,
  origenesExtra: ReadonlySet<string>,
): boolean {
  if (origenHeader === undefined) return true;
  if (origenesExtra.has(origenHeader)) return true;
  if (puertoActual <= 0) return false;
  let parsed: URL;
  try {
    parsed = new URL(origenHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return false;
  const portNum = parsed.port ? Number.parseInt(parsed.port, 10) : 80;
  if (portNum !== puertoActual) return false;
  const hostLimpio = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (BUCLE_EXACTO.has(hostLimpio)) return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostLimpio);
  return m !== null && [m[1], m[2], m[3]].every((oct) => Number.parseInt(oct!, 10) <= 255);
}

export function extraerFichaHttp(req: http.IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === "string") {
    const m = /^Bearer\s+(\S+)$/i.exec(auth.trim());
    if (m) return m[1];
  }
  const xFicha = req.headers["x-esme-ficha"];
  if (typeof xFicha === "string" && xFicha.trim().length > 0) {
    return xFicha.trim();
  }
  const sub = req.headers["sec-websocket-protocol"];
  if (typeof sub === "string") {
    for (const p of sub.split(",").map((x) => x.trim())) {
      if (p.startsWith("esme.ficha.")) return p.slice("esme.ficha.".length);
    }
  }
  return undefined;
}

function estaDentro(padreReal: string, hijoReal: string): boolean {
  const rel = path.relative(padreReal, hijoReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

async function leerArchivoSeguro(ruta: string, maxBytes: number): Promise<string> {
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const fh = await open(ruta, flags);
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error("no es un archivo regular");
    if (st.size > maxBytes) throw new Error(`archivo excede límite (${maxBytes} bytes)`);
    return (await fh.readFile()).toString("utf8");
  } finally {
    await fh.close();
  }
}

function resumirRecibo(r: ReciboDirigir): ResumenReciboCabina {
  const ultimo = r.intentos[r.intentos.length - 1];
  const archivos = esSinDato(r.comprobacion.fuerza) ? [] : r.comprobacion.fuerza.despues.ajustada;
  const conPct = archivos.filter((a) => a.porcentaje !== null);
  const fuerzaPorcentaje =
    conPct.length > 0 ? conPct.reduce((acc, a) => acc + (a.porcentaje ?? 0), 0) / conPct.length : null;
  const cotaBaja =
    conPct.length > 0 ? Math.min(...conPct.map((a) => a.intervalo.bajo)) : null;
  return {
    id: r.id,
    creado: r.creado,
    nivel: r.veredicto.nivel,
    margen: r.veredicto.margen,
    objetivo: r.objetivo.texto,
    clase: r.objetivo.clase,
    modelo: r.reparto.elegida ?? ultimo?.modelo ?? "(sin modelo)",
    casa: ultimo?.casa ?? "(sin casa)",
    fuerzaPorcentaje,
    cotaBaja,
    costePagadoUSD: esSinDato(r.totales.costePagadoUSD) ? null : r.totales.costePagadoUSD,
    duracionMs: r.totales.duracionMs,
    carpetaIntacta: r.comprobacion.integridad.carpetaIntacta,
    huella: r.huella.valor,
  };
}

function cabecerasSeguridadJson(): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
}

function responderJson(
  res: http.ServerResponse,
  codigo: number,
  cuerpo: unknown,
  cabecerasExtra?: Readonly<Record<string, string>>,
): void {
  res.writeHead(codigo, { ...cabecerasSeguridadJson(), ...cabecerasExtra });
  res.end(`${JSON.stringify(cuerpo)}\n`);
}

async function drenarCuerpoConLimite(
  req: http.IncomingMessage,
  maxBytes: number,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string }> {
  const cl = Number.parseInt(String(req.headers["content-length"] ?? "0"), 10);
  if (Number.isFinite(cl) && cl > maxBytes) {
    req.resume();
    return { ok: false, codigo: 413, error: `cuerpo excede límite de ${maxBytes} bytes` };
  }
  return await new Promise((resolve) => {
    let total = 0;
    let resuelto = false;
    const terminar = (r: { readonly ok: true } | { readonly ok: false; readonly codigo: 400 | 413; readonly error: string }) => {
      if (resuelto) return;
      resuelto = true;
      resolve(r);
    };
    req.on("data", (chunk: Buffer) => {
      if (resuelto) return;
      total += chunk.length;
      if (total > maxBytes) {
        terminar({ ok: false, codigo: 413, error: `cuerpo excede límite de ${maxBytes} bytes` });
        req.resume();
      }
    });
    req.on("error", () => terminar({ ok: false, codigo: 400, error: "error leyendo el cuerpo de la petición" }));
    req.on("aborted", () => terminar({ ok: false, codigo: 400, error: "petición abortada antes de completar el cuerpo" }));
    req.on("close", () => {
      if (!req.complete) terminar({ ok: false, codigo: 400, error: "conexión cerrada antes de completar el cuerpo" });
    });
    req.on("end", () => terminar({ ok: true }));
  });
}

async function leerCuerpoJson(req: http.IncomingMessage): Promise<
  | { readonly ok: true; readonly datos: Record<string, unknown> }
  | { readonly ok: false; readonly codigo: number; readonly error: string }
> {
  const cl = Number.parseInt(String(req.headers["content-length"] ?? "0"), 10);
  if (Number.isFinite(cl) && cl > MAX_BYTES_CUERPO_JSON) {
    req.resume();
    return { ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_JSON} bytes` };
  }
  return await new Promise((resolve) => {
    const trozos: Buffer[] = [];
    let total = 0;
    let rechazado = false;
    const terminar = (
      r: { readonly ok: true; readonly datos: Record<string, unknown> } | { readonly ok: false; readonly codigo: number; readonly error: string },
    ) => {
      if (rechazado) return;
      rechazado = true;
      resolve(r);
    };
    req.on("data", (chunk: Buffer) => {
      if (rechazado) return;
      total += chunk.length;
      if (total > MAX_BYTES_CUERPO_JSON) {
        terminar({ ok: false, codigo: 413, error: `cuerpo JSON excede límite de ${MAX_BYTES_CUERPO_JSON} bytes` });
        req.resume();
        return;
      }
      trozos.push(chunk);
    });
    req.on("error", () => terminar({ ok: false, codigo: 400, error: "error leyendo el cuerpo de la petición" }));
    req.on("aborted", () => terminar({ ok: false, codigo: 400, error: "petición abortada antes de completar el cuerpo" }));
    req.on("close", () => {
      if (!req.complete) terminar({ ok: false, codigo: 400, error: "conexión cerrada antes de completar el cuerpo" });
    });
    req.on("end", () => {
      if (rechazado) return;
      const texto = Buffer.concat(trozos).toString("utf8").trim();
      if (!texto) {
        terminar({ ok: true, datos: {} });
        return;
      }
      try {
        const parsed = JSON.parse(texto) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          terminar({ ok: false, codigo: 400, error: "el cuerpo debe ser un objeto JSON" });
          return;
        }
        terminar({ ok: true, datos: parsed as Record<string, unknown> });
      } catch {
        terminar({ ok: false, codigo: 400, error: "JSON malformado" });
      }
    });
  });
}

function esIdReciboSeguro(rawSegmento: string): { readonly ok: boolean; readonly id?: string } {
  if (!rawSegmento || /%2f|%5c|%00|\.\./i.test(rawSegmento)) return { ok: false };
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(rawSegmento);
  } catch {
    return { ok: false };
  }
  if (
    !ID_RECIBO_SEGURO.test(decodificado) ||
    decodificado.includes("..") ||
    decodificado.includes("/") ||
    decodificado.includes("\\") ||
    CLAVES_PROTOTIPO.has(decodificado)
  ) {
    return { ok: false };
  }
  return { ok: true, id: decodificado };
}

type CorridaInterna = {
  readonly corridaId: string;
  estado: EstadoCorridaCabina["estado"];
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly modeloSolicitado: string;
  readonly iniciadaEn: string;
  terminadaEn?: string;
  reciboId?: string;
  nivel?: ReciboDirigir["veredicto"]["nivel"];
  error?: string;
  readonly progreso: string[];
  readonly ac: AbortController;
};

export class PuenteOrganismo {
  readonly datos: string;
  readonly habilitarCabina: boolean;
  private readonly fabrica?: FabricaTurnos;
  private readonly mente?: ClienteMente;
  private readonly poolNodos?: PoolNodosEjecucion;
  private readonly nodosDeclarados: readonly EstadoNodoCabina[];
  private readonly carpetasPermitidas?: readonly string[];
  private readonly opcionesDirigirBase: OpcionesPuenteOrganismo["opcionesDirigirBase"];
  private readonly opcionesCanarios?: OpcionesAuditoriaCanarios;
  private readonly maxCorridasConcurrentes: number;
  private readonly iniciadoEnMs = Date.now();
  private readonly iniciadoEnIso = new Date(this.iniciadoEnMs).toISOString();

  private readonly clientesSse = new Set<http.ServerResponse>();
  private readonly clientesWs = new Set<WebSocket>();
  private readonly wssOrganismo: WebSocketServer;
  readonly gestorPty: GestorPtyPersistente;
  readonly portal: GestorPortalUniversal;
  private readonly corridas: CorridaInterna[] = [];
  private readonly promesasCorridas = new Set<Promise<void>>();
  private corridasActivasCount = 0;
  private ultimaAuditoriaCanarios: ResultadoAuditoriaCanarios | null = null;
  private auditoriaCanariosEnCurso: Promise<ResultadoAuditoriaCanarios> | undefined;
  private ctxRed: ContextoRedPuente | undefined;
  private huellaFicha: Buffer | undefined;
  private cerrado = false;

  constructor(opciones: OpcionesPuenteOrganismo & { readonly datos: string }) {
    this.datos = path.resolve(opciones.datos);
    this.fabrica = opciones.fabrica;
    this.mente = opciones.mente;
    this.poolNodos = opciones.poolNodos;
    this.nodosDeclarados = opciones.nodosRemotos ?? [];
    this.carpetasPermitidas = opciones.carpetasPermitidas?.map((c) => path.resolve(c));
    this.opcionesDirigirBase = opciones.opcionesDirigirBase;
    this.opcionesCanarios = opciones.opcionesCanarios;
    this.maxCorridasConcurrentes = Math.max(1, Math.min(8, Math.floor(opciones.maxCorridasConcurrentes ?? MAX_CORRIDAS_CONCURRENTES)));
    this.habilitarCabina = opciones.habilitarCabina !== false;
    this.gestorPty = new GestorPtyPersistente({
      ...(opciones.opcionesPty ?? {}),
      alCambio: (sesion) => {
        opciones.opcionesPty?.alCambio?.(sesion);
        this.emitirEvento({ tipo: "pty.actualizado", ts: new Date().toISOString(), sesion });
      },
    });
    this.portal = new GestorPortalUniversal({
      ...(opciones.opcionesPortal ?? {}),
      obtenerNodosFaro:
        opciones.opcionesPortal?.obtenerNodosFaro ??
        (() =>
          this.estadoNodosActual().map((n) => ({
            id: n.id,
            tipo: n.tipo,
            estado: n.estado,
          }))),
      obtenerResumenOrganismo:
        opciones.opcionesPortal?.obtenerResumenOrganismo ??
        (async () => {
          const recibos = await this.listarRecibosVerificados(50);
          const ptyActivas = this.gestorPty.listar().filter((s) => s.estado === "activa").length;
          return {
            recibosVerificados: recibos.length,
            canariosOk: this.ultimaAuditoriaCanarios ? this.ultimaAuditoriaCanarios.ok : null,
            canariosFugas: this.ultimaAuditoriaCanarios ? this.ultimaAuditoriaCanarios.fugas : null,
            ptyActivas,
            memoriaDisponible: Boolean(this.mente),
            memoriaOrigen: this.mente ? "mente-viva" : "local",
          };
        }),
    });

    this.wssOrganismo = new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
      maxPayload: 256 * 1024,
      handleProtocols: (protocolos) => (protocolos.has("esme.organismo.v1") ? "esme.organismo.v1" : false),
    });
  }

  /** Vincula el puente con la ficha y puerto reales de `escucharWs`. */
  vincularServidor(ctx: ContextoRedPuente): void {
    this.ctxRed = ctx;
    this.huellaFicha = sha256Buf(ctx.ficha);
  }

  private fichaValida(req: http.IncomingMessage): boolean {
    if (!this.huellaFicha) return false;
    const recibida = extraerFichaHttp(req);
    if (!recibida) return false;
    return timingSafeEqual(sha256Buf(recibida), this.huellaFicha);
  }

  private validarSeguridadHttp(req: http.IncomingMessage, res: http.ServerResponse, exigirFicha: boolean): boolean {
    if (!esHostBucleValido(req.headers.host)) {
      responderJson(res, 403, { ok: false, error: "cabecera Host fuera de bucle local rechazada" });
      return false;
    }
    const puertoActual = this.ctxRed?.puerto() ?? 0;
    const origenesExtra = this.ctxRed?.origenesPermitidos ?? new Set<string>();
    if (!esOrigenPermitidoCabina(req.headers.origin, puertoActual, origenesExtra)) {
      responderJson(res, 403, { ok: false, error: "cabecera Origin ajena rechazada" });
      return false;
    }
    if (exigirFicha && !this.fichaValida(req)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="esme-organismo"');
      responderJson(res, 401, { ok: false, error: "autenticación requerida (Bearer token inválido o ausente)" });
      return false;
    }
    return true;
  }

  private emitirEvento(evento: EventoOrganismo): void {
    const json = JSON.stringify(evento);
    const ssePayload = `event: ${evento.tipo}\ndata: ${json}\n\n`;
    for (const res of [...this.clientesSse]) {
      if (res.writableEnded || res.destroyed) {
        this.clientesSse.delete(res);
        continue;
      }
      if (res.writableLength > 4 * 1024 * 1024) {
        try { res.end(); } catch { /* ya cerrada */ }
        this.clientesSse.delete(res);
        continue;
      }
      try {
        res.write(ssePayload);
      } catch {
        this.clientesSse.delete(res);
      }
    }
    for (const ws of [...this.clientesWs]) {
      if (ws.readyState !== WebSocket.OPEN) {
        this.clientesWs.delete(ws);
        continue;
      }
      if (ws.bufferedAmount > 4 * 1024 * 1024) {
        try { ws.close(1013, "cliente lento"); } catch { ws.terminate(); }
        this.clientesWs.delete(ws);
        continue;
      }
      try {
        ws.send(json);
      } catch {
        this.clientesWs.delete(ws);
      }
    }
  }

  private dirDirigir(): string {
    return path.join(this.datos, "dirigir");
  }

  /** Lista y verifica criptográficamente los recibos reales almacenados bajo `<datos>/dirigir/`. */
  async listarRecibosVerificados(limite = 30): Promise<readonly ResumenReciboCabina[]> {
    const base = this.dirDirigir();
    const stBase = await lstat(base).catch(() => null);
    if (!stBase || stBase.isSymbolicLink() || !stBase.isDirectory()) return [];
    const baseReal = await realpath(base);
    const entradas = await readdir(baseReal, { withFileTypes: true }).catch(() => []);
    const validos: ResumenReciboCabina[] = [];

    for (const e of entradas) {
      if (!ID_RECIBO_SEGURO.test(e.name) || CLAVES_PROTOTIPO.has(e.name)) continue;
      const dirRecibo = path.join(baseReal, e.name);
      const stDir = await lstat(dirRecibo).catch(() => null);
      if (!stDir || stDir.isSymbolicLink() || !stDir.isDirectory()) continue;
      const rutaJson = path.join(dirRecibo, "recibo.json");
      const raw = await leerArchivoSeguro(rutaJson, MAX_BYTES_RECIBO).catch(() => null);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as unknown;
        const verif = verificarRecibo(parsed);
        if (!verif.valido) continue;
        const recibo = parsed as ReciboDirigir;
        if (recibo.id !== e.name) continue;
        validos.push(resumirRecibo(recibo));
      } catch {
        continue;
      }
    }

    validos.sort((a, b) => (a.creado > b.creado ? -1 : a.creado < b.creado ? 1 : a.id < b.id ? -1 : 1));
    return validos.slice(0, limite);
  }

  /** Carga y verifica estrictamente un recibo por ID desde `<datos>/dirigir/<id>/recibo.json`. */
  async cargarReciboVerificado(
    idRaw: string,
  ): Promise<
    | { readonly ok: true; readonly recibo: ReciboDirigir }
    | { readonly ok: false; readonly codigo: 400 | 404 | 422; readonly error: string }
  > {
    const chk = esIdReciboSeguro(idRaw);
    if (!chk.ok || !chk.id) {
      return { ok: false, codigo: 400, error: "identificador de recibo inválido (posible path traversal)" };
    }
    const base = this.dirDirigir();
    const stBase = await lstat(base).catch(() => null);
    if (!stBase || stBase.isSymbolicLink() || !stBase.isDirectory()) {
      return { ok: false, codigo: 404, error: "no hay recibos registrados todavía" };
    }
    const baseReal = await realpath(base);
    const dirRecibo = path.join(baseReal, chk.id);
    const stDir = await lstat(dirRecibo).catch(() => null);
    if (!stDir || stDir.isSymbolicLink() || !stDir.isDirectory()) {
      return { ok: false, codigo: 404, error: `recibo no encontrado: ${chk.id}` };
    }
    const dirReciboReal = await realpath(dirRecibo);
    if (!estaDentro(baseReal, dirReciboReal)) {
      return { ok: false, codigo: 400, error: "ruta de recibo fuera de la carpeta autorizada" };
    }

    const rutaJson = path.join(dirReciboReal, "recibo.json");
    let raw: string;
    try {
      raw = await leerArchivoSeguro(rutaJson, MAX_BYTES_RECIBO);
    } catch {
      return { ok: false, codigo: 404, error: `no existe recibo.json legible para ${chk.id}` };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, codigo: 422, error: `recibo ${chk.id} corrupto (JSON inválido)` };
    }
    const verif = verificarRecibo(parsed);
    if (!verif.valido) {
      return { ok: false, codigo: 422, error: `recibo ${chk.id} falló verificación SHA-256: ${verif.errores.join("; ")}` };
    }
    const recibo = parsed as ReciboDirigir;
    if (recibo.id !== chk.id) {
      return { ok: false, codigo: 422, error: `el id interno del recibo (${recibo.id}) no coincide con la ruta (${chk.id})` };
    }
    return { ok: true, recibo };
  }

  private leerLibroEmpirico(): EstadoOrganismoVivo["libroEmpirico"] {
    const ruta = path.join(this.datos, "libro-empirico.jsonl");
    try {
      const libro = LibroEmpiricoModelos.cargar(ruta);
      return {
        disponible: true,
        totalRecibos: libro.listarRegistros().length,
        cubetas: libro.estadisticas(),
      };
    } catch (err) {
      return {
        disponible: false,
        totalRecibos: 0,
        cubetas: [],
        error: redactarSecretosTexto((err as Error).message),
      };
    }
  }

  private estadoNodosActual(): readonly EstadoNodoCabina[] {
    if (this.poolNodos) {
      return this.poolNodos.estadoNodos().map((n: TelemetriaNodoPool) => ({
        id: n.id,
        tipo: n.tipo,
        estado: n.estado,
        concurrenciaAsignada: n.concurrenciaAsignada,
        nucleosDetectados: n.nucleosDetectados,
        ramDisponibleMb: n.ramDisponibleMb,
        ...(n.motivoDescarte ? { motivoDescarte: n.motivoDescarte } : {}),
      }));
    }
    return this.nodosDeclarados;
  }

  private snapshotCorridas(): readonly EstadoCorridaCabina[] {
    return this.corridas.map((c) => ({
      corridaId: c.corridaId,
      estado: c.estado,
      objetivo: c.objetivo,
      clase: c.clase,
      modeloSolicitado: c.modeloSolicitado,
      iniciadaEn: c.iniciadaEn,
      ...(c.terminadaEn ? { terminadaEn: c.terminadaEn } : {}),
      ...(c.reciboId ? { reciboId: c.reciboId } : {}),
      ...(c.nivel ? { nivel: c.nivel } : {}),
      ...(c.error ? { error: c.error } : {}),
      progreso: [...c.progreso],
    }));
  }

  /** Construye el estado vivo completo del organismo para `GET /organismo/estado`. */
  async obtenerEstado(): Promise<EstadoOrganismoVivo> {
    let memoriaEstado: EstadoOrganismoVivo["memoria"] = {
      configurada: false,
      disponible: false,
      origen: "ninguna",
      detalle: "Sin cliente de Mente Viva configurado",
    };
    if (this.mente) {
      try {
        const resMem = await this.mente.obtenerBloqueSistema({ consulta: "salud organismo", maxFichas: 64, maxChars: 256 });
        memoriaEstado = {
          configurada: true,
          disponible: resMem.disponible,
          origen: resMem.origen === "http" ? "http" : resMem.origen === "mcp" ? "mcp" : "ninguna",
          detalle: resMem.disponible
            ? `Conectada vía ${resMem.origen} (${resMem.recuerdos.length} recuerdos recientes)`
            : redactarSecretosTexto(resMem.motivo ?? "degradada"),
        };
      } catch (err) {
        memoriaEstado = {
          configurada: true,
          disponible: false,
          origen: "ninguna",
          detalle: redactarSecretosTexto((err as Error).message),
        };
      }
    }

    const recibosRecientes = await this.listarRecibosVerificados(25);
    const libroEmpirico = this.leerLibroEmpirico();

    return {
      ok: true,
      generadoEn: new Date().toISOString(),
      servidor: {
        pid: process.pid,
        iniciadoEn: this.iniciadoEnIso,
        uptimeMs: Date.now() - this.iniciadoEnMs,
        clientesSse: this.clientesSse.size,
        clientesWs: this.clientesWs.size,
      },
      memoria: memoriaEstado,
      libroEmpirico,
      recibos: {
        total: recibosRecientes.length,
        recientes: recibosRecientes,
      },
      nodosRemotos: this.estadoNodosActual(),
      ptySesiones: this.gestorPty.listar(),
      canarios: this.ultimaAuditoriaCanarios,
      corridas: this.snapshotCorridas(),
    };
  }

  /** Ejecuta o comparte una auditoría en curso de canarios con 0 fugas. */
  async ejecutarAuditoriaCanarios(): Promise<ResultadoAuditoriaCanarios> {
    if (this.auditoriaCanariosEnCurso) return this.auditoriaCanariosEnCurso;
    this.auditoriaCanariosEnCurso = (async () => {
      const resultado = await auditarAislamientoConCanarios(this.opcionesCanarios);
      this.ultimaAuditoriaCanarios = resultado;
      this.emitirEvento({
        tipo: "canarios.actualizado",
        ts: new Date().toISOString(),
        datos: resultado,
      });
      return resultado;
    })();
    try {
      return await this.auditoriaCanariosEnCurso;
    } finally {
      this.auditoriaCanariosEnCurso = undefined;
    }
  }

  private async validarCarpetaDirigir(carpetaRaw: string): Promise<{ readonly ok: true; readonly real: string } | { readonly ok: false; readonly codigo: 400 | 403; readonly error: string }> {
    if (!carpetaRaw || typeof carpetaRaw !== "string" || carpetaRaw.includes("\0") || carpetaRaw.length > 512) {
      return { ok: false, codigo: 400, error: "carpeta inválida" };
    }
    let real: string;
    try {
      real = await realpath(carpetaRaw);
      const st = await lstat(real);
      if (!st.isDirectory()) return { ok: false, codigo: 400, error: "carpeta no es un directorio" };
    } catch {
      return { ok: false, codigo: 400, error: "carpeta no existe o no es accesible" };
    }
    const raizFs = path.parse(real).root;
    const hogarReal = await realpath(homedir()).catch(() => path.resolve(homedir()));
    const datosReal = await realpath(this.datos).catch(() => path.resolve(this.datos));
    if (real === raizFs || real === hogarReal) {
      return { ok: false, codigo: 403, error: "carpeta raíz o directorio personal completo prohibido para dirigir" };
    }
    const sufijoMenteV2 = `${path.sep}data${path.sep}mente_v2`;
    if (real.endsWith(sufijoMenteV2) || real.includes(`${sufijoMenteV2}${path.sep}`) || path.basename(real) === "mente_v2") {
      return { ok: false, codigo: 403, error: "carpeta de memoria protegida (mente_v2) prohibida para dirigir" };
    }
    const RUTAS_SISTEMA_PROHIBIDAS = [
      "/etc",
      "/proc",
      "/sys",
      "/dev",
      "/root",
      "/boot",
      datosReal,
      path.join(hogarReal, ".ssh"),
      path.join(hogarReal, ".gnupg"),
      path.join(hogarReal, ".aws"),
      path.join(hogarReal, ".claude"),
      path.join(hogarReal, ".netrc"),
      path.join(hogarReal, ".config", "Esme", "mente"),
      path.join(hogarReal, "Daimon", "data", "mente_v2"),
    ];
    for (const prohibida of RUTAS_SISTEMA_PROHIBIDAS) {
      const prohibidaReal = await realpath(prohibida).catch(() => path.resolve(prohibida));
      if (estaDentro(prohibidaReal, real) || estaDentro(real, prohibidaReal)) {
        return { ok: false, codigo: 403, error: "carpeta de sistema, datos del servidor, credenciales o ancestro protegido prohibido para dirigir" };
      }
    }
    if (this.carpetasPermitidas !== undefined) {
      let autorizada = false;
      for (const permitida of this.carpetasPermitidas) {
        const permReal = await realpath(permitida).catch(() => permitida);
        if (estaDentro(permReal, real)) {
          autorizada = true;
          break;
        }
      }
      if (!autorizada) {
        return { ok: false, codigo: 403, error: "carpeta fuera de las rutas permitidas por el servidor" };
      }
    }
    return { ok: true, real };
  }

  private lanzarDirigirEnSegundoPlano(params: {
    readonly carpetaReal: string;
    readonly objetivo: string;
    readonly clase: ClaseObjetivo;
    readonly modelo?: string;
    readonly archivos?: readonly string[];
    readonly liston?: number;
    readonly intentos?: number;
  }): EstadoCorridaCabina {
    const corridaId = `cor-${randomBytes(5).toString("hex")}`;
    const ac = new AbortController();
    const interna: CorridaInterna = {
      corridaId,
      estado: "en-curso",
      objetivo: params.objetivo,
      clase: params.clase,
      modeloSolicitado: params.modelo ?? "auto",
      iniciadaEn: new Date().toISOString(),
      progreso: [],
      ac,
    };
    this.corridas.unshift(interna);
    if (this.corridas.length > MAX_HISTORIAL_CORRIDAS) this.corridas.length = MAX_HISTORIAL_CORRIDAS;
    // El cupo `corridasActivasCount` ya fue reservado atómicamente en `POST /organismo/dirigir` antes del primer `await`.

    const snapInicial = this.snapshotCorridas().find((c) => c.corridaId === corridaId)!;
    this.emitirEvento({ tipo: "dirigir.iniciado", ts: interna.iniciadaEn, corrida: snapInicial });

    const alProgreso = (lineaCruda: string) => {
      const linea = redactarSecretosTexto(lineaCruda);
      interna.progreso.push(linea);
      if (interna.progreso.length > MAX_LINEAS_PROGRESO) interna.progreso.shift();
      this.emitirEvento({ tipo: "dirigir.progreso", ts: new Date().toISOString(), corridaId, linea });
    };

    const tarea = (async () => {
      let clientePropio: Awaited<ReturnType<typeof conectar>> | undefined;
      try {
        let motorParaDirigir: Motor | undefined = this.opcionesDirigirBase?.motor;
        if (!motorParaDirigir && this.ctxRed) {
          clientePropio = await conectar({
            ws: this.ctxRed.wsUrl(),
            ficha: this.ctxRed.ficha,
            nombre: `esme-cabina-${corridaId}`,
            capacidades: ["aprobaciones"],
          });
          const c = clientePropio;
          motorParaDirigir = {
            servidor: this.ctxRed.servidor,
            cliente: c,
            datos: this.datos,
            cerrar: async () => { await c.cerrar().catch(() => undefined); },
          };
        }
        const res: ResultadoDirigir = await dirigir({
          ...this.opcionesDirigirBase,
          carpeta: params.carpetaReal,
          objetivo: params.objetivo,
          clase: params.clase,
          datos: this.datos,
          fabrica: this.fabrica!,
          ...(motorParaDirigir ? { motor: motorParaDirigir } : {}),
          ...(this.mente ? { mente: this.mente } : {}),
          ...(params.modelo ? { modelo: params.modelo } : {}),
          ...(params.archivos ? { archivos: params.archivos } : {}),
          ...(params.liston !== undefined ? { liston: params.liston } : {}),
          ...(params.intentos !== undefined ? { intentos: params.intentos } : {}),
          alProgreso,
          senal: ac.signal,
        });
        interna.estado = "completada";
        interna.terminadaEn = new Date().toISOString();
        interna.reciboId = res.recibo.id;
        interna.nivel = res.recibo.veredicto.nivel;
        const resumen = resumirRecibo(res.recibo);
        const superficie = reciboASuperficieA2UI(res.recibo);
        this.emitirEvento({
          tipo: "dirigir.completado",
          ts: interna.terminadaEn,
          corridaId,
          recibo: resumen,
          superficie,
        });
      } catch (err) {
        interna.estado = ac.signal.aborted ? "cancelada" : "error";
        interna.terminadaEn = new Date().toISOString();
        interna.error = redactarSecretosTexto((err as Error).message || "error al ejecutar dirigir");
        this.emitirEvento({
          tipo: "dirigir.error",
          ts: interna.terminadaEn,
          corridaId,
          error: interna.error,
        });
      } finally {
        if (clientePropio) await clientePropio.cerrar().catch(() => undefined);
        this.corridasActivasCount = Math.max(0, this.corridasActivasCount - 1);
      }
    })();
    this.promesasCorridas.add(tarea);
    void tarea.finally(() => { this.promesasCorridas.delete(tarea); });

    return snapInicial;
  }

  /** Atiende peticiones HTTP bajo `/organismo/*` y `/portal/*`. Devuelve `true` si manejó la ruta. */
  async manejarPeticionHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
    const rawUrl = req.url ?? "/";
    const qIdx = rawUrl.indexOf("?");
    const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    const esOrganismo = pathname.startsWith("/organismo");
    const esPortalApi = pathname.startsWith("/portal/");
    if (!esOrganismo && !esPortalApi) return false;

    if (!this.validarSeguridadHttp(req, res, true)) return true;

    if (esPortalApi) {
      return await this.portal.manejarPeticionHttp(req, res, pathname);
    }

    const metodo = (req.method ?? "GET").toUpperCase();

    // GET /organismo/estado
    if (metodo === "GET" && pathname === "/organismo/estado") {
      const estado = await this.obtenerEstado();
      responderJson(res, 200, estado);
      return true;
    }

    // GET /organismo/recibos
    if (metodo === "GET" && pathname === "/organismo/recibos") {
      const recibos = await this.listarRecibosVerificados(50);
      responderJson(res, 200, { ok: true, total: recibos.length, recibos });
      return true;
    }

    // GET /organismo/recibos/:id/a2ui
    if (metodo === "GET" && pathname.startsWith("/organismo/recibos/") && pathname.endsWith("/a2ui")) {
      const rawId = pathname.slice("/organismo/recibos/".length, -"/a2ui".length);
      const cargado = await this.cargarReciboVerificado(rawId);
      if (!cargado.ok) {
        responderJson(res, cargado.codigo, { ok: false, error: cargado.error });
        return true;
      }
      const superficie = reciboASuperficieA2UI(cargado.recibo);
      const val = validarSuperficieA2UI(superficie);
      if (!val.ok) {
        responderJson(res, 500, { ok: false, error: `superficie A2UI inválida: ${val.errores.join("; ")}` });
        return true;
      }
      responderJson(res, 200, {
        ok: true,
        reciboId: cargado.recibo.id,
        huella: cargado.recibo.huella.valor,
        resumen: resumirRecibo(cargado.recibo),
        superficie,
      });
      return true;
    }

    // GET /organismo/eventos (Server-Sent Events)
    if (metodo === "GET" && pathname === "/organismo/eventos") {
      if (this.clientesSse.size >= MAX_CLIENTES_SSE) {
        responderJson(res, 503, { ok: false, error: "límite de clientes SSE alcanzado" });
        return true;
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      this.clientesSse.add(res);
      const latido = setInterval(() => {
        if (res.writableEnded || res.destroyed) return;
        try { res.write(": latido\n\n"); } catch { /* cerrado */ }
      }, 25_000);
      latido.unref();
      const limpiar = () => {
        clearInterval(latido);
        this.clientesSse.delete(res);
      };
      req.once("close", limpiar);
      res.once("close", limpiar);
      res.once("error", limpiar);

      try {
        const estado = await this.obtenerEstado();
        if (!res.writableEnded && !res.destroyed) {
          const eventoInicial: EventoOrganismo = { tipo: "estado", ts: estado.generadoEn, datos: estado };
          res.write(`event: estado\ndata: ${JSON.stringify(eventoInicial)}\n\n`);
        }
      } catch {
        limpiar();
        if (!res.writableEnded && !res.destroyed) {
          try { res.end(); } catch { /* ya cerrada */ }
        }
      }
      return true;
    }

    // POST /organismo/auditar-canarios
    if (metodo === "POST" && pathname === "/organismo/auditar-canarios") {
      if (this.cerrado) {
        req.resume();
        responderJson(res, 503, { ok: false, error: "servidor cerrándose" });
        return true;
      }
      const drenado = await drenarCuerpoConLimite(req, MAX_BYTES_CUERPO_JSON);
      if (!drenado.ok) {
        if (drenado.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: drenado.error }, { Connection: "close" });
        } else {
          responderJson(res, drenado.codigo, { ok: false, error: drenado.error });
        }
        return true;
      }
      try {
        const resultado = await this.ejecutarAuditoriaCanarios();
        responderJson(res, 200, { ok: true, resultado });
      } catch (err) {
        responderJson(res, 500, { ok: false, error: redactarSecretosTexto((err as Error).message) });
      }
      return true;
    }

    // POST /organismo/dirigir
    if (metodo === "POST" && pathname === "/organismo/dirigir") {
      if (this.cerrado) {
        req.resume();
        responderJson(res, 503, { ok: false, error: "servidor cerrándose" });
        return true;
      }
      if (!this.fabrica) {
        req.resume();
        responderJson(res, 503, { ok: false, error: "no hay fábrica de modelos configurada para dirigir" });
        return true;
      }
      const ctRaw = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
      const tipoMedia = ctRaw.split(";", 1)[0]?.trim() ?? "";
      if (tipoMedia !== "application/json") {
        req.resume();
        responderJson(res, 415, { ok: false, error: 'Content-Type obligatorio: "application/json"' });
        return true;
      }
      if (this.corridasActivasCount >= this.maxCorridasConcurrentes) {
        req.resume();
        responderJson(res, 429, { ok: false, error: `límite de corridas simultáneas alcanzado (${this.maxCorridasConcurrentes})` });
        return true;
      }
      // Reserva atómica antes de cualquier `await` para cerrar la condición de carrera TOCTOU.
      this.corridasActivasCount++;
      let slotTransferido = false;
      try {
        const cuerpo = await leerCuerpoJson(req);
        if (!cuerpo.ok) {
          if (cuerpo.codigo === 413) {
            res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
            responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
          } else {
            responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
          }
          return true;
        }
        const d = cuerpo.datos;
        const objetivo = typeof d.objetivo === "string" ? d.objetivo.trim() : "";
        if (!objetivo || objetivo.length > 2000 || objetivo.includes("\0")) {
          responderJson(res, 400, { ok: false, error: "objetivo obligatorio (1..2000 caracteres)" });
          return true;
        }
        const clase = d.clase === "reforzar" || d.clase === "cambiar" ? d.clase : undefined;
        if (!clase) {
          responderJson(res, 400, { ok: false, error: 'clase debe ser "reforzar" o "cambiar"' });
          return true;
        }
        const carpetaVal = await this.validarCarpetaDirigir(typeof d.carpeta === "string" ? d.carpeta : "");
        if (!carpetaVal.ok) {
          responderJson(res, carpetaVal.codigo, { ok: false, error: carpetaVal.error });
          return true;
        }
        let modelo: string | undefined;
        if (d.modelo !== undefined) {
          if (typeof d.modelo !== "string") {
            responderJson(res, 400, { ok: false, error: "modelo debe ser una cadena de texto" });
            return true;
          }
          const m = d.modelo.trim();
          if (m.length > 128 || /[\0\r\n\s]/.test(m)) {
            responderJson(res, 400, { ok: false, error: "nombre de modelo inválido" });
            return true;
          }
          if (m) modelo = m;
        }
        let archivos: string[] | undefined;
        if (d.archivos !== undefined) {
          if (
            !Array.isArray(d.archivos) ||
            d.archivos.length > 64 ||
            !d.archivos.every(
              (x) =>
                typeof x === "string" &&
                x.length > 0 &&
                x.length <= 256 &&
                !path.isAbsolute(x) &&
                !x.startsWith("/") &&
                !x.startsWith("\\") &&
                !x.includes("..") &&
                !x.includes("\0"),
            )
          ) {
            responderJson(res, 400, { ok: false, error: "archivos debe ser un arreglo de rutas relativas válidas (máx. 64)" });
            return true;
          }
          archivos = d.archivos;
        }
        let liston: number | undefined;
        if (d.liston !== undefined) {
          if (typeof d.liston !== "number" || !Number.isFinite(d.liston) || d.liston <= 0 || d.liston > 1) {
            responderJson(res, 400, { ok: false, error: "liston debe ser un número finito en (0, 1]" });
            return true;
          }
          liston = d.liston;
        }
        let intentos: number | undefined;
        if (d.intentos !== undefined) {
          if (typeof d.intentos !== "number" || !Number.isInteger(d.intentos) || d.intentos < 1 || d.intentos > 6) {
            responderJson(res, 400, { ok: false, error: "intentos debe ser un entero entre 1 y 6" });
            return true;
          }
          intentos = d.intentos;
        }

        const corrida = this.lanzarDirigirEnSegundoPlano({
          carpetaReal: carpetaVal.real,
          objetivo,
          clase,
          modelo,
          archivos,
          liston,
          intentos,
        });
        slotTransferido = true;
        responderJson(res, 202, { ok: true, corridaId: corrida.corridaId, corrida });
        return true;
      } finally {
        if (!slotTransferido) {
          this.corridasActivasCount = Math.max(0, this.corridasActivasCount - 1);
        }
      }
    }

    // POST /organismo/pty — crea sesión de terminal persistente aislada en AislamientoBwrap
    if (metodo === "POST" && pathname === "/organismo/pty") {
      if (this.cerrado) {
        req.resume();
        responderJson(res, 503, { ok: false, error: "servidor cerrándose" });
        return true;
      }
      const ctRaw = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
      const tipoMedia = ctRaw.split(";", 1)[0]?.trim() ?? "";
      if (tipoMedia !== "application/json") {
        req.resume();
        responderJson(res, 415, { ok: false, error: 'Content-Type obligatorio: "application/json"' });
        return true;
      }
      const cuerpo = await leerCuerpoJson(req);
      if (!cuerpo.ok) {
        if (cuerpo.codigo === 413) {
          res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
          responderJson(res, 413, { ok: false, error: cuerpo.error }, { Connection: "close" });
        } else {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
        }
        return true;
      }
      const d = cuerpo.datos;
      const carpetaVal = await this.validarCarpetaDirigir(typeof d.carpeta === "string" ? d.carpeta : "");
      if (!carpetaVal.ok) {
        responderJson(res, carpetaVal.codigo, { ok: false, error: carpetaVal.error });
        return true;
      }
      let orden: string | undefined;
      if (d.orden !== undefined) {
        if (typeof d.orden !== "string" || d.orden.includes("\0") || d.orden.length > 4096) {
          responderJson(res, 400, { ok: false, error: "orden PTY inválida" });
          return true;
        }
        orden = d.orden;
      }
      let etiqueta: string | undefined;
      if (d.etiqueta !== undefined) {
        if (typeof d.etiqueta !== "string" || d.etiqueta.includes("\0") || d.etiqueta.length > 80) {
          responderJson(res, 400, { ok: false, error: "etiqueta PTY inválida" });
          return true;
        }
        etiqueta = d.etiqueta;
      }
      let maxBytesBuffer: number | undefined;
      if (d.maxBytesBuffer !== undefined) {
        if (typeof d.maxBytesBuffer !== "number" || !Number.isInteger(d.maxBytesBuffer) || d.maxBytesBuffer < 4096 || d.maxBytesBuffer > 2 * 1024 * 1024) {
          responderJson(res, 400, { ok: false, error: "maxBytesBuffer debe ser un entero en [4096, 2097152]" });
          return true;
        }
        maxBytesBuffer = d.maxBytesBuffer;
      }
      const soloLectura = d.soloLectura === true;
      const red = d.red === true;
      try {
        const sesion = await this.gestorPty.crear({
          carpeta: carpetaVal.real,
          ...(etiqueta ? { etiqueta } : {}),
          ...(orden !== undefined ? { orden } : {}),
          ...(maxBytesBuffer !== undefined ? { maxBytesBuffer } : {}),
          soloLectura,
          red,
        });
        responderJson(res, 201, { ok: true, sesion });
      } catch (err) {
        const msg = redactarSecretosTexto((err as Error).message);
        const cod = /límite de sesiones/i.test(msg) ? 429 : /permitirRed|red rechazada/i.test(msg) ? 403 : /no disponible/i.test(msg) ? 503 : 400;
        responderJson(res, cod, { ok: false, error: msg });
      }
      return true;
    }

    // Rutas /organismo/pty/:id/{snapshot,token,handoff,cerrar}
    if (pathname.startsWith("/organismo/pty/")) {
      const resto = pathname.slice("/organismo/pty/".length);
      const barra = resto.indexOf("/");
      if (barra <= 0) {
        responderJson(res, 400, { ok: false, error: "ruta PTY inválida" });
        return true;
      }
      const rawId = resto.slice(0, barra);
      const accion = resto.slice(barra + 1);
      if (rawId.includes("%") || !esIdPtySeguro(rawId)) {
        responderJson(res, 400, { ok: false, error: "identificador de sesión PTY inválido" });
        return true;
      }

      if (metodo === "GET" && accion === "snapshot") {
        const snap = this.gestorPty.snapshot(rawId);
        if (!snap) {
          responderJson(res, 404, { ok: false, error: `sesión PTY no encontrada: ${rawId}` });
          return true;
        }
        responderJson(res, 200, { ok: true, snapshot: snap });
        return true;
      }

      if (metodo === "POST" && accion === "token") {
        if (this.cerrado) {
          req.resume();
          responderJson(res, 503, { ok: false, error: "servidor cerrándose" });
          return true;
        }
        const ctRaw = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
        const tipoMedia = ctRaw.split(";", 1)[0]?.trim() ?? "";
        let ttlMs: number | undefined;
        if (tipoMedia === "application/json") {
          const cuerpo = await leerCuerpoJson(req);
          if (!cuerpo.ok) {
            responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
            return true;
          }
          if (cuerpo.datos.ttlMs !== undefined) {
            if (typeof cuerpo.datos.ttlMs !== "number" || !Number.isFinite(cuerpo.datos.ttlMs) || cuerpo.datos.ttlMs < 1000 || cuerpo.datos.ttlMs > 120_000) {
              responderJson(res, 400, { ok: false, error: "ttlMs debe ser un número en [1000, 120000]" });
              return true;
            }
            ttlMs = cuerpo.datos.ttlMs;
          }
        } else {
          const drenado = await drenarCuerpoConLimite(req, MAX_BYTES_CUERPO_JSON);
          if (!drenado.ok) {
            if (drenado.codigo === 413) {
              res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
              responderJson(res, 413, { ok: false, error: drenado.error }, { Connection: "close" });
            } else {
              responderJson(res, drenado.codigo, { ok: false, error: drenado.error });
            }
            return true;
          }
        }
        try {
          const emitido = this.gestorPty.emitirTokenConexion(rawId, ttlMs);
          responderJson(res, 200, { ok: true, ...emitido });
        } catch (err) {
          const msg = redactarSecretosTexto((err as Error).message);
          responderJson(res, /no encontrada/i.test(msg) ? 404 : 409, { ok: false, error: msg });
        }
        return true;
      }

      if (metodo === "POST" && accion === "handoff") {
        if (this.cerrado) {
          req.resume();
          responderJson(res, 503, { ok: false, error: "servidor cerrándose" });
          return true;
        }
        const ctRaw = typeof req.headers["content-type"] === "string" ? req.headers["content-type"].trim().toLowerCase() : "";
        const tipoMedia = ctRaw.split(";", 1)[0]?.trim() ?? "";
        if (tipoMedia !== "application/json") {
          req.resume();
          responderJson(res, 415, { ok: false, error: 'Content-Type obligatorio: "application/json"' });
          return true;
        }
        const cuerpo = await leerCuerpoJson(req);
        if (!cuerpo.ok) {
          responderJson(res, cuerpo.codigo, { ok: false, error: cuerpo.error });
          return true;
        }
        const token = typeof cuerpo.datos.token === "string" ? cuerpo.datos.token : "";
        const consumidor = typeof cuerpo.datos.consumidor === "string" ? cuerpo.datos.consumidor : "cabina";
        const rHandoff = this.gestorPty.handoff(rawId, token, consumidor);
        if (!rHandoff.ok) {
          const cod = rHandoff.motivo === "pty-no-encontrado" ? 404 : rHandoff.motivo === "pty-cerrado" ? 409 : 401;
          responderJson(res, cod, { ok: false, motivo: rHandoff.motivo, error: rHandoff.error });
          return true;
        }
        responderJson(res, 200, rHandoff);
        return true;
      }

      if (metodo === "POST" && accion === "cerrar") {
        const drenado = await drenarCuerpoConLimite(req, MAX_BYTES_CUERPO_JSON);
        if (!drenado.ok) {
          if (drenado.codigo === 413) {
            res.once("finish", () => { if (!req.complete) req.socket?.destroy(); });
            responderJson(res, 413, { ok: false, error: drenado.error }, { Connection: "close" });
          } else {
            responderJson(res, drenado.codigo, { ok: false, error: drenado.error });
          }
          return true;
        }
        const cerrada = await this.gestorPty.cerrarSesion(rawId);
        if (!cerrada) {
          responderJson(res, 404, { ok: false, error: `sesión PTY no encontrada: ${rawId}` });
          return true;
        }
        responderJson(res, 200, { ok: true, sesion: cerrada });
        return true;
      }
    }

    responderJson(res, 404, { ok: false, error: `ruta no encontrada: ${pathname}` });
    return true;
  }

  /** Atiende upgrades WebSocket en `/organismo/ws` (validando Host, Origin loopback y ficha en tiempo constante). */
  manejarUpgradeWs(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const rawUrl = req.url ?? "/";
    const pathname = rawUrl.includes("?") ? rawUrl.slice(0, rawUrl.indexOf("?")) : rawUrl;
    if (pathname !== "/organismo/ws") return false;

    const rechazar = (codigo: number, texto: string) => {
      socket.write(`HTTP/1.1 ${codigo} ${texto}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    if (!esHostBucleValido(req.headers.host)) {
      rechazar(403, "Forbidden");
      return true;
    }
    const puertoActual = this.ctxRed?.puerto() ?? 0;
    const origenesExtra = this.ctxRed?.origenesPermitidos ?? new Set<string>();
    if (!esOrigenPermitidoCabina(req.headers.origin, puertoActual, origenesExtra)) {
      rechazar(403, "Forbidden");
      return true;
    }
    if (!this.fichaValida(req)) {
      rechazar(401, "Unauthorized");
      return true;
    }
    if (this.cerrado) {
      rechazar(503, "Service Unavailable");
      return true;
    }
    if (this.clientesWs.size >= MAX_CLIENTES_WS_ORGANISMO) {
      rechazar(503, "Service Unavailable");
      return true;
    }

    this.wssOrganismo.handleUpgrade(req, socket, head, (ws) => {
      this.clientesWs.add(ws);
      ws.on("close", () => { this.clientesWs.delete(ws); });
      ws.on("error", () => { this.clientesWs.delete(ws); });
      ws.on("message", (data: Buffer | ArrayBuffer | Buffer[], esBinario: boolean) => {
        if (esBinario) {
          ws.close(1003, "solo texto");
          return;
        }
        const txt = Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8");
        try {
          const msg = JSON.parse(txt) as { tipo?: string };
          if (msg.tipo === "ping") {
            ws.send(JSON.stringify({ tipo: "pong", ts: new Date().toISOString() }));
          } else if (msg.tipo === "estado.pedir") {
            void this.obtenerEstado()
              .then((est) => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ tipo: "estado", ts: est.generadoEn, datos: est }));
                }
              })
              .catch(() => { /* no propagar rechazo no manejado */ });
          }
        } catch {
          /* ignora mensaje malformado */
        }
      });

      void this.obtenerEstado()
        .then((est) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ tipo: "estado", ts: est.generadoEn, datos: est }));
          }
        })
        .catch(() => { /* no propagar rechazo no manejado */ });
    });
    return true;
  }

  /** Cierra limpiamente conexiones SSE/WS y cancela cualquier corrida `dirigir()` en curso. */
  async cerrar(): Promise<void> {
    if (this.cerrado) return;
    this.cerrado = true;
    for (const c of this.corridas) {
      if (c.estado === "en-curso") c.ac.abort(new Error("servidor cerrándose"));
    }
    for (const res of [...this.clientesSse]) {
      try { res.end(); } catch { /* ya cerrada */ }
    }
    this.clientesSse.clear();
    for (const ws of [...this.clientesWs]) {
      try { ws.close(1001, "servidor cerrándose"); } catch { ws.terminate(); }
    }
    this.clientesWs.clear();
    this.wssOrganismo.close();
    await this.gestorPty.cerrarTodo();
    if (this.promesasCorridas.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.promesasCorridas]),
        new Promise<void>((r) => { setTimeout(r, 10_000).unref(); }),
      ]);
    }
  }
}

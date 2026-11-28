// Cabina Terminal Diferencial de Esme construida sobre `@earendil-works/pi-tui` (MIT, ya instalado).
// Diseñada para sesiones locales o SSH sin navegador: <30 MB RSS, 0 % CPU en reposo (0 timers de animación,
// solo redibuja ante eventos o comandos) y modo dual JSONL (`--json-fd` / `--json-file` / `--input-file`)
// inspirado clean-room en `QwenLM/qwen-code` v0.26.1 (Apache-2.0) para orquestadores y CI.
//
// Garantías de seguridad:
//  - Redacta secretos antes de renderizar en terminal o emitir por canal JSONL.
//  - Neutraliza secuencias de escape ANSI/OSC/APC/CSI (`stripTerminalSequences` + `replaceControlCharacters`)
//    contra inyección de terminal en cualquier dato entrante.
//  - Rechaza symlinks (`O_NOFOLLOW` + verificación de ancestros) en `--json-file` e `--input-file`.
//  - Acota tamaño de línea (64 KiB por defecto) con lectura por trozos sin cargar ficheros gigantes en RAM.
//  - Rechaza claves de prototipo (`__proto__`, `constructor`, `prototype`) y comandos no permitidos.
//  - Limpieza determinista e idempotente de descriptores y watchers (`cerrar()`).

import "../adaptadores/pi/sin-telemetria.js";
import {
  closeSync,
  constants as FS_CONST,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  watch,
  writeSync,
  type FSWatcher,
} from "node:fs";
import path from "node:path";
import {
  Box,
  Text,
  TuiMainScreen,
  VStack,
  replaceControlCharacters,
  stripTerminalSequences,
  truncateToWidth,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import type { Evento } from "../contratos/index.js";
import {
  esClaveSensibleTelemetria,
  redactarSecretosTelemetria,
  type ResumenFiabilidadLocal,
  type TelemetriaLocal,
} from "../nucleo/telemetria-local.js";

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const MAX_BYTES_LINEA_DEFECTO = 64 * 1024;
const MAX_LINEAS_POR_LECTURA = 256;
const TAM_TROZO_LECTURA = 16 * 1024;
const MAX_EVENTOS_RING_DEFECTO = 50;
const MAX_RECIBOS_RING_DEFECTO = 20;
const MAX_COMANDO_TEXTO = 2048;

export type EstadoOrganismoTui = {
  readonly modo?: string;
  readonly memoriaConectada?: boolean;
  readonly canariosFugas?: number | null;
  readonly nodosActivos?: number;
  readonly pausado?: boolean;
  readonly costeUsd?: number;
  readonly modeloActivo?: string;
};

export type ReciboResumidoTui = {
  readonly id: string;
  readonly veredicto: string;
  readonly modelo?: string;
  readonly wilson?: number;
  readonly huellaSha256?: string;
  readonly costeUsd?: number;
};

export type EntradaEventoTui = {
  readonly en: number;
  readonly tipo: string;
  readonly resumen: string;
};

export type ComandoEntradaDual =
  | { readonly tipo: "estado" }
  | { readonly tipo: "pausar"; readonly motivo?: string }
  | { readonly tipo: "reanudar" }
  | { readonly tipo: "rumbo"; readonly texto: string }
  | { readonly tipo: "refrescar" }
  | { readonly tipo: "cerrar" };

export type MensajeSalidaDual = {
  readonly ts: number;
  readonly tipo:
    | "estado"
    | "recibo"
    | "evento"
    | "fiabilidad"
    | "comando-recibido"
    | "error-entrada"
    | "cierre";
  readonly datos: Record<string, unknown>;
};

export type OpcionesArgsCabinaTui = {
  readonly jsonFd?: number;
  readonly jsonFile?: string;
  readonly inputFile?: string;
  readonly ancho?: number;
  readonly maxEventos?: number;
};

export type OpcionesCanalDual = {
  readonly jsonFd?: number;
  readonly jsonFile?: string;
  readonly inputFile?: string;
  readonly maxBytesLinea?: number;
  readonly observarInput?: boolean;
  readonly alComando?: (cmd: ComandoEntradaDual) => void;
  readonly alErrorEntrada?: (codigo: string, motivo: string) => void;
};

export type OpcionesCabinaTui = OpcionesCanalDual & {
  readonly terminal?: Terminal;
  readonly telemetria?: TelemetriaLocal;
  readonly anchoPorDefecto?: number;
  readonly maxEventosVisibles?: number;
  readonly maxRecibosVisibles?: number;
  readonly estadoInicial?: EstadoOrganismoTui;
};

/** Neutraliza secretos y secuencias ANSI/OSC/APC/control para mostrar cualquier texto con seguridad en TTY/SSH. */
export function sanearTextoTerminal(texto: string, maxChars = 240): string {
  if (typeof texto !== "string") return "";
  const sinSecretos = redactarSecretosTelemetria(texto);
  const sinAnsi = stripTerminalSequences(sinSecretos);
  const sinControl = replaceControlCharacters(sinAnsi).trim();
  return sinControl.length > maxChars ? `${sinControl.slice(0, maxChars)}…` : sinControl;
}

function validarRutaSinControl(ruta: string, bandera: string): string {
  if (!ruta || ruta.includes("\0") || /[\r\n\u0000-\u001F\u007F]/.test(ruta)) {
    throw new Error(`ruta inválida para ${bandera}`);
  }
  return ruta;
}

/** Verifica que ningún componente ancestro existente en `ruta` sea un symlink (anti-symlink-parent). */
function verificarSinSymlinkAncestros(ruta: string): void {
  const abs = path.resolve(ruta);
  const partes = abs.split(path.sep);
  let actual = abs.startsWith(path.sep) ? path.sep : "";
  for (let i = 0; i < partes.length - 1; i++) {
    const seg = partes[i];
    if (!seg) continue;
    actual = actual === path.sep ? `${path.sep}${seg}` : path.join(actual, seg);
    try {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new Error(`componente ancestro es enlace simbólico prohibido: ${actual}`);
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") break;
      throw e;
    }
  }
}

/**
 * Parsea argumentos CLI de la Cabina TUI y su canal dual JSONL (`--json-fd`, `--json-file`, `--input-file`).
 * Rechaza FDs estándar (0/1/2), valores no enteros, rutas con control/NUL y banderas desconocidas.
 */
export function parsearArgsCabinaTui(argv: readonly string[]): OpcionesArgsCabinaTui {
  let jsonFd: number | undefined;
  let jsonFile: string | undefined;
  let inputFile: string | undefined;
  let ancho: number | undefined;
  let maxEventos: number | undefined;

  const leerValor = (i: number, flag: string, inline?: string): { valor: string; siguiente: number } => {
    if (inline !== undefined) return { valor: inline, siguiente: i };
    const next = argv[i + 1];
    if (next === undefined) throw new Error(`falta valor para ${flag}`);
    return { valor: next, siguiente: i + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;

    if (flag === "--json-fd") {
      const { valor, siguiente } = leerValor(i, flag, inline);
      i = siguiente;
      if (!/^\d+$/.test(valor)) throw new Error(`--json-fd debe ser un entero positivo (>= 3): ${valor}`);
      const n = Number(valor);
      if (!Number.isSafeInteger(n) || n < 3 || n > 4096) {
        throw new Error(`--json-fd fuera de rango seguro (3..4096): ${valor}`);
      }
      jsonFd = n;
    } else if (flag === "--json-file") {
      const { valor, siguiente } = leerValor(i, flag, inline);
      i = siguiente;
      jsonFile = validarRutaSinControl(valor, "--json-file");
    } else if (flag === "--input-file") {
      const { valor, siguiente } = leerValor(i, flag, inline);
      i = siguiente;
      inputFile = validarRutaSinControl(valor, "--input-file");
    } else if (flag === "--ancho") {
      const { valor, siguiente } = leerValor(i, flag, inline);
      i = siguiente;
      const n = Number(valor);
      if (!Number.isInteger(n) || n < 40 || n > 400) throw new Error(`--ancho inválido (40..400): ${valor}`);
      ancho = n;
    } else if (flag === "--max-eventos") {
      const { valor, siguiente } = leerValor(i, flag, inline);
      i = siguiente;
      const n = Number(valor);
      if (!Number.isInteger(n) || n < 5 || n > 500) throw new Error(`--max-eventos inválido (5..500): ${valor}`);
      maxEventos = n;
    } else {
      throw new Error(`opción desconocida para cabina-tui: ${flag}`);
    }
  }

  return {
    ...(jsonFd !== undefined ? { jsonFd } : {}),
    ...(jsonFile !== undefined ? { jsonFile } : {}),
    ...(inputFile !== undefined ? { inputFile } : {}),
    ...(ancho !== undefined ? { ancho } : {}),
    ...(maxEventos !== undefined ? { maxEventos } : {}),
  };
}

function contieneClavePrototipoProfunda(valor: unknown, prof = 0): boolean {
  if (prof > 16) return true;
  if (!valor || typeof valor !== "object") return false;
  if (Array.isArray(valor)) {
    for (const item of valor) {
      if (contieneClavePrototipoProfunda(item, prof + 1)) return true;
    }
    return false;
  }
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipoProfunda((valor as Record<string, unknown>)[k], prof + 1)) return true;
  }
  return false;
}

function sanearParaJsonl(valor: unknown, prof = 0): unknown {
  if (prof > 8) return "[profundidad-max]";
  if (valor === null || valor === undefined) return valor;
  if (typeof valor === "string") return redactarSecretosTelemetria(valor);
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor === "boolean") return valor;
  if (Array.isArray(valor)) return valor.slice(0, 64).map((x) => sanearParaJsonl(x, prof + 1));
  if (typeof valor === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CLAVES_PROTOTIPO.has(k)) continue;
      const claveLimpia = redactarSecretosTelemetria(k).slice(0, 128);
      if (CLAVES_PROTOTIPO.has(claveLimpia)) continue;
      if (esClaveSensibleTelemetria(k) || esClaveSensibleTelemetria(claveLimpia)) {
        out[claveLimpia] = "[REDACTADO]";
      } else {
        out[claveLimpia] = sanearParaJsonl(v, prof + 1);
      }
    }
    return out;
  }
  return String(valor);
}

/** Valida una línea JSONL recibida por `--input-file`. Rechaza JSON inválido, prototipos y comandos desconocidos. */
export function parsearComandoDual(
  linea: string,
  maxBytes = MAX_BYTES_LINEA_DEFECTO,
): { ok: true; comando: ComandoEntradaDual } | { ok: false; codigo: string; motivo: string } {
  const bytes = Buffer.byteLength(linea, "utf8");
  if (bytes > maxBytes) {
    return { ok: false, codigo: "LINEA_EXCEDE_LIMITE", motivo: `línea excede el límite de ${maxBytes} bytes` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(linea);
  } catch {
    return { ok: false, codigo: "JSON_INVALIDO", motivo: "línea JSONL malformada" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, codigo: "OBJETO_REQUERIDO", motivo: "cada comando JSONL debe ser un objeto" };
  }
  if (contieneClavePrototipoProfunda(parsed)) {
    return { ok: false, codigo: "CLAVE_PROTOTIPO_PROHIBIDA", motivo: "clave de prototipo prohibida en comando JSONL" };
  }
  const obj = parsed as Record<string, unknown>;
  const tipo = obj.tipo;
  if (typeof tipo !== "string") {
    return { ok: false, codigo: "TIPO_REQUERIDO", motivo: "falta el campo `tipo` de tipo string" };
  }
  switch (tipo) {
    case "estado":
    case "reanudar":
    case "refrescar":
    case "cerrar":
      return { ok: true, comando: { tipo } };
    case "pausar": {
      const motivo = typeof obj.motivo === "string" ? sanearTextoTerminal(obj.motivo, 200) : undefined;
      return { ok: true, comando: motivo ? { tipo: "pausar", motivo } : { tipo: "pausar" } };
    }
    case "rumbo": {
      if (typeof obj.texto !== "string" || obj.texto.trim().length === 0) {
        return { ok: false, codigo: "RUMBO_VACIO", motivo: "el comando `rumbo` requiere `texto` no vacío" };
      }
      if (Buffer.byteLength(obj.texto, "utf8") > MAX_COMANDO_TEXTO) {
        return { ok: false, codigo: "RUMBO_EXCEDE_LIMITE", motivo: `el texto de \`rumbo\` supera ${MAX_COMANDO_TEXTO} bytes` };
      }
      return { ok: true, comando: { tipo: "rumbo", texto: sanearTextoTerminal(obj.texto, MAX_COMANDO_TEXTO) } };
    }
    default:
      return { ok: false, codigo: "COMANDO_DESCONOCIDO", motivo: `comando no soportado: ${sanearTextoTerminal(tipo, 48)}` };
  }
}

/**
 * Canal dual JSONL seguro (`--json-fd` / `--json-file` salida, `--input-file` entrada).
 * - Lee `--input-file` por trozos acotados (jamás carga archivos gigantes en memoria).
 * - Rechaza enlaces simbólicos (`O_NOFOLLOW`) y valida propietario/permisos.
 * - Redacta secretos en toda línea emitida.
 */
export class CanalDualJsonl {
  private readonly fdExterno?: number;
  private fdSalidaPropio?: number;
  private fdEntradaPropio?: number;
  private entradaEsFifo = false;
  private watcher?: FSWatcher;
  private posicionEntrada = 0;
  private restoEntrada: Buffer = Buffer.alloc(0);
  private descartandoLineaGigante = false;
  private readonly maxBytesLinea: number;
  private readonly alComando?: (cmd: ComandoEntradaDual) => void;
  private readonly alErrorEntrada?: (codigo: string, motivo: string) => void;
  private cerrado = false;
  readonly eventosEmitidos: MensajeSalidaDual[] = [];

  constructor(opciones: OpcionesCanalDual = {}) {
    this.maxBytesLinea = Math.max(256, Math.min(256 * 1024, Math.floor(opciones.maxBytesLinea ?? MAX_BYTES_LINEA_DEFECTO)));
    this.alComando = opciones.alComando;
    this.alErrorEntrada = opciones.alErrorEntrada;

    if (opciones.jsonFd !== undefined) {
      if (!Number.isSafeInteger(opciones.jsonFd) || opciones.jsonFd < 3 || opciones.jsonFd > 4096) {
        throw new Error(`jsonFd fuera de rango seguro (3..4096): ${opciones.jsonFd}`);
      }
      this.fdExterno = opciones.jsonFd;
    }

    if (opciones.jsonFile !== undefined) {
      const ruta = validarRutaSinControl(opciones.jsonFile, "--json-file");
      verificarSinSymlinkAncestros(ruta);
      const fd = openSync(
        ruta,
        FS_CONST.O_WRONLY | FS_CONST.O_CREAT | FS_CONST.O_APPEND | FS_CONST.O_NOFOLLOW,
        0o600,
      );
      try {
        const st = fstatSync(fd);
        if (!st.isFile() && !st.isFIFO()) {
          throw new Error(`--json-file debe ser fichero regular o FIFO: ${ruta}`);
        }
        if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
          throw new Error(`--json-file pertenece a otro usuario: ${ruta}`);
        }
        if ((st.mode & 0o022) !== 0) {
          throw new Error(`--json-file tiene permisos inseguros (escritura de grupo/otros): ${ruta}`);
        }
        this.fdSalidaPropio = fd;
      } catch (e) {
        try { closeSync(fd); } catch { /* noop */ }
        throw e;
      }
    }

    if (opciones.inputFile !== undefined) {
      const ruta = validarRutaSinControl(opciones.inputFile, "--input-file");
      verificarSinSymlinkAncestros(ruta);
      const flagsEntrada =
        FS_CONST.O_RDONLY | FS_CONST.O_NOFOLLOW | (typeof FS_CONST.O_NONBLOCK === "number" ? FS_CONST.O_NONBLOCK : 0);
      const fd = openSync(ruta, flagsEntrada);
      try {
        const st = fstatSync(fd);
        if (!st.isFile() && !st.isFIFO()) {
          throw new Error(`--input-file debe ser fichero regular o FIFO: ${ruta}`);
        }
        if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
          throw new Error(`--input-file pertenece a otro usuario: ${ruta}`);
        }
        if ((st.mode & 0o022) !== 0) {
          throw new Error(`--input-file tiene permisos inseguros (escritura de grupo/otros): ${ruta}`);
        }
        this.fdEntradaPropio = fd;
        this.entradaEsFifo = st.isFIFO();
        if (opciones.observarInput !== false && st.isFile()) {
          this.watcher = watch(ruta, { persistent: false }, () => {
            this.leerEntradasPendientes();
          });
          this.watcher.on("error", () => {
            /* degradación segura si el fichero desaparece en caliente */
          });
        }
      } catch (e) {
        try { closeSync(fd); } catch { /* noop */ }
        this.cerrar();
        throw e;
      }
    }
  }

  emitir(tipo: MensajeSalidaDual["tipo"], datos: Record<string, unknown>): MensajeSalidaDual {
    const mensaje: MensajeSalidaDual = {
      ts: Date.now(),
      tipo,
      datos: sanearParaJsonl(datos) as Record<string, unknown>,
    };
    if (this.eventosEmitidos.length >= 200) this.eventosEmitidos.shift();
    this.eventosEmitidos.push(mensaje);
    if (this.cerrado) return mensaje;

    const linea = `${JSON.stringify(mensaje)}\n`;
    const buf = Buffer.from(linea, "utf8");
    if (this.fdExterno !== undefined) {
      try { writeSync(this.fdExterno, buf); } catch { /* consumidor desconectado */ }
    }
    if (this.fdSalidaPropio !== undefined) {
      try { writeSync(this.fdSalidaPropio, buf); } catch { /* fallo de disco/pipe */ }
    }
    return mensaje;
  }

  /**
   * Lee incrementalmente nuevas líneas JSONL desde `--input-file` en trozos acotados.
   * Jamás almacena en RAM líneas mayores a `maxBytesLinea`.
   */
  leerEntradasPendientes(): readonly ComandoEntradaDual[] {
    if (this.cerrado || this.fdEntradaPropio === undefined) return [];
    if (!this.entradaEsFifo) {
      try {
        const st = fstatSync(this.fdEntradaPropio);
        if (st.isFile() && st.size < this.posicionEntrada) {
          this.posicionEntrada = 0;
          this.restoEntrada = Buffer.alloc(0);
          this.descartandoLineaGigante = false;
        }
      } catch {
        return [];
      }
    }
    const comandos: ComandoEntradaDual[] = [];
    const trozo = Buffer.allocUnsafe(Math.min(TAM_TROZO_LECTURA, this.maxBytesLinea));
    let lineasProcesadas = 0;

    while (lineasProcesadas < MAX_LINEAS_POR_LECTURA && !this.cerrado) {
      let leidos = 0;
      try {
        leidos = readSync(
          this.fdEntradaPropio,
          trozo,
          0,
          trozo.length,
          this.entradaEsFifo ? null : this.posicionEntrada,
        );
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === "EAGAIN" || code === "EWOULDBLOCK") break;
        break;
      }
      if (leidos <= 0) break;
      if (!this.entradaEsFifo) this.posicionEntrada += leidos;

      const slice = trozo.subarray(0, leidos);
      let cursor = 0;
      while (cursor < slice.length && lineasProcesadas < MAX_LINEAS_POR_LECTURA && !this.cerrado) {
        const nl = slice.indexOf(0x0a, cursor);
        if (this.descartandoLineaGigante) {
          if (nl === -1) {
            cursor = slice.length;
            continue;
          }
          // Fin de la línea gigante descartada
          this.descartandoLineaGigante = false;
          cursor = nl + 1;
          continue;
        }

        const fin = nl === -1 ? slice.length : nl;
        const segmento = slice.subarray(cursor, fin);
        if (this.restoEntrada.length + segmento.length > this.maxBytesLinea) {
          this.restoEntrada = Buffer.alloc(0);
          this.descartandoLineaGigante = nl === -1;
          lineasProcesadas++;
          const motivo = `línea excede el límite de ${this.maxBytesLinea} bytes`;
          this.emitir("error-entrada", { codigo: "LINEA_EXCEDE_LIMITE", motivo, maxBytes: this.maxBytesLinea });
          this.alErrorEntrada?.("LINEA_EXCEDE_LIMITE", motivo);
          cursor = nl === -1 ? slice.length : nl + 1;
          continue;
        }

        if (nl === -1) {
          this.restoEntrada = Buffer.concat([this.restoEntrada, segmento]);
          cursor = slice.length;
        } else {
          const completa =
            this.restoEntrada.length > 0 ? Buffer.concat([this.restoEntrada, segmento]) : segmento;
          this.restoEntrada = Buffer.alloc(0);
          cursor = nl + 1;
          lineasProcesadas++;

          const texto = completa.toString("utf8").replace(/\r$/, "").trim();
          if (!texto) continue;
          const res = parsearComandoDual(texto, this.maxBytesLinea);
          if (!res.ok) {
            this.emitir("error-entrada", { codigo: res.codigo, motivo: res.motivo });
            this.alErrorEntrada?.(res.codigo, res.motivo);
          } else {
            comandos.push(res.comando);
            this.emitir("comando-recibido", { comando: res.comando });
            this.alComando?.(res.comando);
          }
        }
      }
    }

    return comandos;
  }

  get estaCerrado(): boolean {
    return this.cerrado;
  }

  /** Cierra todos los descriptores y watchers propios de forma idempotente (nunca cierra un `--json-fd` ajeno). */
  cerrar(): void {
    if (this.cerrado) return;
    this.cerrado = true;
    if (this.watcher) {
      try { this.watcher.close(); } catch { /* noop */ }
      this.watcher = undefined;
    }
    if (this.fdEntradaPropio !== undefined) {
      try { closeSync(this.fdEntradaPropio); } catch { /* noop */ }
      this.fdEntradaPropio = undefined;
    }
    if (this.fdSalidaPropio !== undefined) {
      try { closeSync(this.fdSalidaPropio); } catch { /* noop */ }
      this.fdSalidaPropio = undefined;
    }
    this.restoEntrada = Buffer.alloc(0);
  }
}

// -----------------------------------------------------------------------------
// Componente visual diferencial en `@earendil-works/pi-tui`
// -----------------------------------------------------------------------------

export class CabinaTuiVista implements Component {
  private estado: EstadoOrganismoTui;
  private readonly recibos: ReciboResumidoTui[] = [];
  private readonly eventos: EntradaEventoTui[] = [];
  private fiabilidad?: ResumenFiabilidadLocal;
  private readonly maxEventos: number;
  private readonly maxRecibos: number;
  private modoDualEtiqueta: string;

  constructor(opciones: {
    readonly estadoInicial?: EstadoOrganismoTui;
    readonly maxEventosVisibles?: number;
    readonly maxRecibosVisibles?: number;
    readonly modoDualEtiqueta?: string;
  } = {}) {
    this.estado = { ...(opciones.estadoInicial ?? {}) };
    this.maxEventos = Math.max(5, Math.min(200, Math.floor(opciones.maxEventosVisibles ?? MAX_EVENTOS_RING_DEFECTO)));
    this.maxRecibos = Math.max(3, Math.min(100, Math.floor(opciones.maxRecibosVisibles ?? MAX_RECIBOS_RING_DEFECTO)));
    this.modoDualEtiqueta = opciones.modoDualEtiqueta ?? "solo-tui";
  }

  actualizarEstado(parcial: Partial<EstadoOrganismoTui>): void {
    this.estado = { ...this.estado, ...parcial };
  }

  actualizarFiabilidad(resumen: ResumenFiabilidadLocal): void {
    this.fiabilidad = resumen;
  }

  registrarRecibo(r: ReciboResumidoTui): void {
    const idx = this.recibos.findIndex((x) => x.id === r.id);
    if (idx >= 0) this.recibos.splice(idx, 1);
    this.recibos.unshift(r);
    if (this.recibos.length > this.maxRecibos) this.recibos.length = this.maxRecibos;
  }

  registrarEvento(ev: EntradaEventoTui): void {
    this.eventos.push(ev);
    if (this.eventos.length > this.maxEventos) this.eventos.shift();
  }

  invalidate(): void {
    /* render determinista desde estado en memoria; sin cachés obsoletas */
  }

  render(width: number): string[] {
    const ancho = Math.max(40, Math.min(400, Math.floor(Number.isFinite(width) ? width : 100)));
    const interior = Math.max(36, ancho - 2);
    const sep = "─".repeat(interior);

    const mem = this.estado.memoriaConectada ? "ON" : "OFF";
    const canarios =
      this.estado.canariosFugas === 0
        ? "0 fugas"
        : typeof this.estado.canariosFugas === "number"
          ? `${this.estado.canariosFugas} fugas`
          : "pendiente";
    const coste = Number.isFinite(this.estado.costeUsd)
      ? `$${this.estado.costeUsd!.toFixed(4)}`
      : `$${(this.fiabilidad?.totales.costeTotalUsd ?? 0).toFixed(4)}`;
    const pausa = this.estado.pausado ? "PAUSADA" : "ACTIVA";

    const cabeceraTexto = [
      truncateToWidth(`ESME CABINA TUI [${pausa}] · canal=${this.modoDualEtiqueta} · 0% CPU idle`, interior),
      truncateToWidth(
        `Mente=${mem} | Canarios=${canarios} | Nodos=${this.estado.nodosActivos ?? 1} | Coste=${coste}${this.estado.modeloActivo ? ` | Modelo=${sanearTextoTerminal(this.estado.modeloActivo, 48)}` : ""}`,
        interior,
      ),
      sep,
    ].join("\n");

    const lineasRecibos =
      this.recibos.length === 0
        ? ["Recibos verificados: (ninguno todavía)"]
        : [
            `Recibos verificados (${this.recibos.length}):`,
            ...this.recibos.slice(0, 6).map((r) => {
              const wil = typeof r.wilson === "number" && Number.isFinite(r.wilson) ? ` W=${(r.wilson * 100).toFixed(1)}%` : "";
              const sha = r.huellaSha256 ? ` sha=${sanearTextoTerminal(r.huellaSha256, 12)}` : "";
              return truncateToWidth(
                `  · ${sanearTextoTerminal(r.id, 32)} [${sanearTextoTerminal(r.veredicto, 24)}]${wil}${sha}`,
                interior,
              );
            }),
          ];

    const lineasFiab: string[] = [];
    if (this.fiabilidad && (this.fiabilidad.herramientas.length > 0 || this.fiabilidad.proveedores.length > 0)) {
      lineasFiab.push(
        `Telemetría local (spans=${this.fiabilidad.totalSpans}, meds=${this.fiabilidad.totalMediciones}):`,
      );
      for (const h of this.fiabilidad.herramientas.slice(0, 6)) {
        lineasFiab.push(
          truncateToWidth(
            `  [tool] ${sanearTextoTerminal(h.herramienta, 24)} n=${h.llamadas} ok=${(h.tasaExito * 100).toFixed(0)}% W=${(h.cotaInferiorWilson * 100).toFixed(0)}% p50=${h.p50Ms}ms p95=${h.p95Ms}ms`,
            interior,
          ),
        );
      }
      for (const p of this.fiabilidad.proveedores.slice(0, 4)) {
        lineasFiab.push(
          truncateToWidth(
            `  [prov] ${sanearTextoTerminal(p.clave, 28)} t=${p.turnos} ok=${(p.tasaExito * 100).toFixed(0)}% cache=${(p.tasaAciertoCache * 100).toFixed(0)}% $${p.costeTotalUsd.toFixed(4)}`,
            interior,
          ),
        );
      }
    } else {
      lineasFiab.push("Telemetría local: sin muestras todavía");
    }

    const lineasEv =
      this.eventos.length === 0
        ? ["Eventos en vivo: (en espera — 0 timers en reposo)"]
        : [
            `Eventos recientes (${this.eventos.length}):`,
            ...this.eventos.slice(-8).map((e) =>
              truncateToWidth(
                `  [${sanearTextoTerminal(e.tipo, 24)}] ${sanearTextoTerminal(e.resumen, 160)}`,
                interior,
              ),
            ),
          ];

    const boxCabecera = new Box(1, 0);
    boxCabecera.addChild(new Text(cabeceraTexto, 0, 0));

    const boxRecibos = new Box(1, 0);
    boxRecibos.addChild(new Text(lineasRecibos.join("\n"), 0, 0));

    const boxFiab = new Box(1, 0);
    boxFiab.addChild(new Text(lineasFiab.join("\n"), 0, 0));

    const boxEv = new Box(1, 0);
    boxEv.addChild(new Text(lineasEv.join("\n"), 0, 0));

    const pila = new VStack([boxCabecera, boxRecibos, boxFiab, boxEv]);
    return pila.render(ancho);
  }
}

/**
 * Controlador completo de la Cabina Terminal Diferencial (`pi-tui` + `TelemetriaLocal` + `CanalDualJsonl`).
 * No inicia intervalos ni animaciones en reposo (0 % CPU idle).
 */
export class CabinaTui {
  readonly vista: CabinaTuiVista;
  readonly canalDual: CanalDualJsonl;
  readonly telemetria?: TelemetriaLocal;
  private readonly tui?: TuiMainScreen;
  private readonly anchoPorDefecto: number;
  private estadoActual: EstadoOrganismoTui;
  private iniciada = false;
  private cerrada = false;

  constructor(opciones: OpcionesCabinaTui = {}) {
    this.telemetria = opciones.telemetria;
    this.anchoPorDefecto = Math.max(40, Math.min(400, Math.floor(opciones.anchoPorDefecto ?? 100)));
    this.estadoActual = { ...(opciones.estadoInicial ?? {}) };

    const modos: string[] = [];
    if (opciones.jsonFd !== undefined) modos.push(`fd:${opciones.jsonFd}`);
    if (opciones.jsonFile !== undefined) modos.push("json-file");
    if (opciones.inputFile !== undefined) modos.push("input-file");

    this.vista = new CabinaTuiVista({
      estadoInicial: this.estadoActual,
      maxEventosVisibles: opciones.maxEventosVisibles,
      maxRecibosVisibles: opciones.maxRecibosVisibles,
      modoDualEtiqueta: modos.length > 0 ? modos.join("+") : "solo-tui",
    });

    this.canalDual = new CanalDualJsonl({
      jsonFd: opciones.jsonFd,
      jsonFile: opciones.jsonFile,
      inputFile: opciones.inputFile,
      maxBytesLinea: opciones.maxBytesLinea,
      observarInput: opciones.observarInput,
      alComando: (cmd) => {
        this.aplicarComando(cmd);
        opciones.alComando?.(cmd);
      },
      alErrorEntrada: opciones.alErrorEntrada,
    });

    if (opciones.terminal) {
      this.tui = new TuiMainScreen(opciones.terminal, false);
      this.tui.addChild(this.vista);
    }
  }

  private aplicarComando(cmd: ComandoEntradaDual): void {
    if (cmd.tipo === "pausar") {
      this.actualizarEstado({ pausado: true });
      this.registrarEventoLibre("comando.pausar", cmd.motivo ?? "pausa solicitada por canal dual");
    } else if (cmd.tipo === "reanudar") {
      this.actualizarEstado({ pausado: false });
      this.registrarEventoLibre("comando.reanudar", "reanudación solicitada por canal dual");
    } else if (cmd.tipo === "rumbo") {
      this.registrarEventoLibre("comando.rumbo", cmd.texto);
    } else if (cmd.tipo === "estado") {
      this.canalDual.emitir("estado", {
        estado: this.estadoActual,
        ...(this.telemetria ? { fiabilidad: this.telemetria.resumenFiabilidad() } : {}),
      });
    } else if (cmd.tipo === "refrescar") {
      this.sincronizarTelemetria();
      this.solicitarRender();
    } else if (cmd.tipo === "cerrar") {
      this.cerrar();
    }
  }

  iniciar(): void {
    if (this.iniciada || this.cerrada) return;
    this.iniciada = true;
    this.sincronizarTelemetria();
    if (this.tui) {
      this.tui.start();
      this.tui.renderNow(true);
    }
    this.canalDual.emitir("estado", { estado: this.estadoActual });
    this.canalDual.leerEntradasPendientes();
  }

  actualizarEstado(parcial: Partial<EstadoOrganismoTui>): void {
    if (this.cerrada) return;
    this.estadoActual = { ...this.estadoActual, ...parcial };
    this.vista.actualizarEstado(parcial);
    this.canalDual.emitir("estado", { estado: this.estadoActual });
    this.solicitarRender();
  }

  registrarRecibo(r: ReciboResumidoTui): void {
    if (this.cerrada) return;
    this.vista.registrarRecibo(r);
    this.canalDual.emitir("recibo", { ...r });
    this.solicitarRender();
  }

  registrarEventoLibre(tipo: string, resumen: string): void {
    if (this.cerrada) return;
    const limpio = sanearTextoTerminal(resumen, 240);
    const entrada: EntradaEventoTui = { en: Date.now(), tipo: sanearTextoTerminal(tipo, 64), resumen: limpio };
    this.vista.registrarEvento(entrada);
    this.canalDual.emitir("evento", { ...entrada });
    this.solicitarRender();
  }

  observarEvento(ev: Evento): void {
    if (this.cerrada) return;
    this.telemetria?.observarEvento(ev);
    let resumen: string = ev.tipo;
    if (ev.tipo === "turno.inicio") resumen = `modelo=${ev.modelo} tarea=${ev.tarea}`;
    else if (ev.tipo === "herramienta.llamada") resumen = `tool=${ev.herramienta} id=${ev.idLlamada}`;
    else if (ev.tipo === "herramienta.resultado") resumen = `id=${ev.idLlamada} ok=${ev.ok} ${ev.salida.slice(0, 100)}`;
    else if (ev.tipo === "coste.turno") resumen = `USD=${ev.coste.total.toFixed(4)} in=${ev.uso.entrada} cache=${ev.uso.cacheLeida}`;
    else if (ev.tipo === "recibo") resumen = `resultado=${ev.recibo.resultado} llamadas=${ev.recibo.llamadasAlModelo}`;
    else if (ev.tipo === "modelo.corte") resumen = `corte=${ev.clase} relevo=${ev.relevo} ${ev.error}`;
    this.sincronizarTelemetria();
    this.registrarEventoLibre(ev.tipo, resumen);
  }

  sincronizarTelemetria(): ResumenFiabilidadLocal | undefined {
    if (!this.telemetria) return undefined;
    const res = this.telemetria.resumenFiabilidad();
    this.vista.actualizarFiabilidad(res);
    return res;
  }

  leerEntradas(): readonly ComandoEntradaDual[] {
    return this.canalDual.leerEntradasPendientes();
  }

  renderizarLineas(ancho = this.anchoPorDefecto): string[] {
    this.sincronizarTelemetria();
    return this.vista.render(ancho);
  }

  private solicitarRender(): void {
    if (this.tui && this.iniciada && !this.cerrada) {
      this.tui.renderNow();
    }
  }

  cerrar(): void {
    if (this.cerrada) return;
    this.cerrada = true;
    this.canalDual.emitir("cierre", { motivo: "cabina-cerrada" });
    if (this.tui && this.iniciada) {
      try { this.tui.stop(); } catch { /* noop */ }
    }
    this.canalDual.cerrar();
  }
}

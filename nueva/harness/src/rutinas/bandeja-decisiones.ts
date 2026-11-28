// Bandeja Unificada «Te Necesita» de Esme:
// - 5 estados canónicos: `te-necesita`, `trabajando`, `para-revisar`, `hecho`, `parado`.
// - Ordenación determinista por prioridad real (estado > riesgo > prioridad > caducidad).
// - Cada tarjeta explica el porqué en 1 línea clara, origen, qué toca, coste estimado y riesgo.
// - Decisiones atómicas auditadas: `permitir-una-vez`, `permitir-siempre`, `rechazar`, `deshacer`.
// - TTL fail-closed (caducada = rechazada automáticamente) y garantía anti doble-ejecución
//   (lock síncrono por tarjeta + idempotencia exacta por `idDecision`).
// - Diario JSONL opcional atómico (`O_NOFOLLOW`, verificación de ancestros sin symlinks, `0o600`),
//   con redacción de secretos y cadena SHA-256 verificable.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import {
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";

export const ESTADOS_BANDEJA = ["te-necesita", "trabajando", "para-revisar", "hecho", "parado"] as const;
export type EstadoTarjetaBandeja = (typeof ESTADOS_BANDEJA)[number];

export const RIESGOS_BANDEJA = ["bajo", "medio", "alto", "critico"] as const;
export type RiesgoTarjetaBandeja = (typeof RIESGOS_BANDEJA)[number];

export const ORIGENES_BANDEJA = ["rutina", "chat", "flota", "proyecto", "sistema"] as const;
export type TipoOrigenBandeja = (typeof ORIGENES_BANDEJA)[number];

export const ACCIONES_DECISION_BANDEJA = [
  "permitir-una-vez",
  "permitir-siempre",
  "rechazar",
  "deshacer",
] as const;
export type AccionDecisionBandeja = (typeof ACCIONES_DECISION_BANDEJA)[number];

export const MAX_BYTES_DIARIO_BANDEJA_DEFECTO = 4 * 1024 * 1024; // 4 MiB

const PRIORIDAD_ESTADO: Readonly<Record<EstadoTarjetaBandeja, number>> = {
  "te-necesita": 5,
  "para-revisar": 4,
  trabajando: 3,
  parado: 2,
  hecho: 1,
};

const PRIORIDAD_RIESGO: Readonly<Record<RiesgoTarjetaBandeja, number>> = {
  critico: 4,
  alto: 3,
  medio: 2,
  bajo: 1,
};

const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

export interface OrigenTarjetaBandeja {
  readonly tipo: TipoOrigenBandeja;
  readonly referenciaId: string;
}

export interface TarjetaBandeja {
  readonly id: string;
  readonly estado: EstadoTarjetaBandeja;
  readonly titulo: string;
  /** Explicación clara en una sola línea (sin saltos ni secretos). */
  readonly porque: string;
  readonly origen: OrigenTarjetaBandeja;
  readonly queToca: readonly string[];
  readonly costeEstimadoUSD: number;
  readonly riesgo: RiesgoTarjetaBandeja;
  readonly irreversible: boolean;
  readonly prioridad: number;
  readonly patronPermiso?: string;
  readonly creadaEn: string;
  readonly actualizadaEn: string;
  readonly caducaEn: string | null;
  readonly ultimaDecision?: {
    readonly idDecision: string;
    readonly accion: AccionDecisionBandeja;
    readonly decididaEn: string;
    readonly nota?: string;
  };
  readonly motivoParado?: string;
}

export interface EntradaNuevaTarjetaBandeja {
  readonly id?: string;
  readonly estado?: EstadoTarjetaBandeja;
  readonly titulo: string;
  readonly porque: string;
  readonly origen: OrigenTarjetaBandeja;
  readonly queToca?: readonly string[];
  readonly costeEstimadoUSD?: number;
  readonly riesgo?: RiesgoTarjetaBandeja;
  readonly irreversible?: boolean;
  readonly prioridad?: number;
  readonly patronPermiso?: string;
  /** Tiempo de vida en ms (fail-closed: al vencer se rechaza automáticamente). */
  readonly ttlMs?: number | null;
  readonly caducaEn?: string | null;
  readonly ejecutarAlPermitir?: () => Promise<unknown> | unknown;
  readonly deshacerEjecucion?: () => Promise<unknown> | unknown;
}

export interface EntradaDecisionBandeja {
  readonly tarjetaId: string;
  /** Identificador único de decisión para idempotencia estricta anti doble-ejecución. */
  readonly idDecision: string;
  readonly accion: AccionDecisionBandeja;
  readonly nota?: string;
}

export interface ResultadoDecisionBandeja {
  readonly ok: boolean;
  readonly idempotente: boolean;
  readonly tarjetaId: string;
  readonly idDecision: string;
  readonly accion: AccionDecisionBandeja;
  readonly estadoResultante?: EstadoTarjetaBandeja;
  readonly resultadoEjecucion?: unknown;
  readonly codigo?: "NO_ENCONTRADA" | "TARJETA_CADUCADA" | "CONFLICTO_DECISION" | "ACCION_NO_PERMITIDA" | "ERROR_EJECUCION";
  readonly motivo?: string;
  readonly huellaAuditoria?: string;
}

export interface EntradaAuditoriaBandeja {
  readonly seq: number;
  readonly ts: string;
  readonly tipo: "creada" | "decision" | "caducada" | "estado";
  readonly tarjetaId: string;
  readonly idDecision?: string;
  readonly accion?: AccionDecisionBandeja;
  readonly estadoAntes?: EstadoTarjetaBandeja;
  readonly estadoDespues: EstadoTarjetaBandeja;
  readonly motivo?: string;
  readonly huellaAnterior: string;
  readonly huella: string;
}

export interface OpcionesBandejaTeNecesita {
  readonly rutaDiarioJsonl?: string;
  readonly maxBytesDiario?: number;
  readonly ahora?: () => Date;
}

function limpiarUnaLinea(texto: string, maxLen: number): string {
  const sinCtrl = String(texto ?? "").replace(RE_CONTROL, "");
  const redactado = redactarSecretosEcosistema(sinCtrl);
  return redactado.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function jsonCanonicoSimple(x: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") return Number.isFinite(x) ? JSON.stringify(x) : "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (vistos.has(x)) return '"[CICLO]"';
  vistos.add(x);
  try {
    if (Array.isArray(x)) return `[${x.map((i) => jsonCanonicoSimple(i, vistos)).join(",")}]`;
    const o = x as Record<string, unknown>;
    const ks = Object.keys(o)
      .filter((k) => !CLAVES_PROTOTIPO.has(k) && o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoSimple(o[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(x);
  }
}

function sha256Texto(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function sanearSinPrototipos(v: unknown, prof = 0): unknown {
  if (prof > 32) return null;
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((i) => sanearSinPrototipos(i, prof + 1));
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const obj = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (CLAVES_PROTOTIPO.has(k)) continue;
    out[k] = sanearSinPrototipos(obj[k], prof + 1);
  }
  return out;
}

/** Verifica que ni `ruta` ni ningún directorio ancestro existente sea enlace simbólico. */
export function verificarSinSymlinksAncestrosRuta(ruta: string): void {
  const abs = path.resolve(ruta);
  const { root } = path.parse(abs);
  const partes = abs.slice(root.length).split(path.sep).filter(Boolean);
  let cur = root;
  for (const parte of partes) {
    cur = path.join(cur, parte);
    try {
      const st = lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico prohibido en ruta o ancestro: ${cur}`);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") break;
      throw e;
    }
  }
}

export function leerJsonlSeguroSinSymlinks(ruta: string, maxBytes: number): string | null {
  verificarSinSymlinksAncestrosRuta(ruta);
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  let fd: number;
  try {
    fd = openSync(ruta, flags);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${ruta} no es un archivo regular`);
    if (st.size > maxBytes) throw new Error(`${ruta} excede el tamaño máximo (${maxBytes} bytes)`);
    const uid = process.getuid?.();
    if (uid !== undefined && st.uid !== uid) throw new Error(`${ruta} pertenece a otro usuario`);
    if ((st.mode & 0o022) !== 0) throw new Error(`${ruta} tiene permisos inseguros`);
    return readFileSync(fd, "utf-8");
  } finally {
    closeSync(fd);
  }
}

export function anexarJsonlSeguro0600(ruta: string, linea: string, maxBytes: number): void {
  verificarSinSymlinksAncestrosRuta(ruta);
  mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });
  verificarSinSymlinksAncestrosRuta(ruta);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | (fsConstants.O_NOFOLLOW ?? 0);
  const fd = openSync(ruta, flags, 0o600);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${ruta} no es un archivo regular`);
    if ((st.mode & 0o022) !== 0) throw new Error(`${ruta} tiene permisos inseguros`);
    const buf = Buffer.from(`${linea}\n`, "utf-8");
    if (st.size + buf.length > maxBytes) {
      throw new Error(`el diario JSONL alcanzó su tope (${maxBytes} bytes)`);
    }
    writeSync(fd, buf);
  } finally {
    closeSync(fd);
  }
}

interface SnapshotReversionTarjeta {
  readonly estadoAnterior: EstadoTarjetaBandeja;
  readonly patronPermisoAgregado?: string;
}

export class BandejaTeNecesita {
  private readonly tarjetas = new Map<string, TarjetaBandeja>();
  private readonly callbacks = new Map<
    string,
    {
      readonly ejecutar?: () => Promise<unknown> | unknown;
      readonly deshacer?: () => Promise<unknown> | unknown;
    }
  >();
  private readonly snapshotsDeshacer = new Map<string, SnapshotReversionTarjeta>();
  private readonly permisosPermanentes = new Set<string>();
  private readonly decisionesPorId = new Map<string, ResultadoDecisionBandeja>();
  private readonly promesasPorIdDecision = new Map<string, Promise<ResultadoDecisionBandeja>>();
  private readonly tarjetasBloqueadas = new Set<string>();
  private readonly auditoria: EntradaAuditoriaBandeja[] = [];
  private readonly rutaDiario?: string;
  private readonly maxBytesDiario: number;
  private readonly ahora: () => Date;
  private ultimaHuella = "0".repeat(64);
  private seq = 0;

  constructor(opciones: OpcionesBandejaTeNecesita = {}) {
    this.rutaDiario = opciones.rutaDiarioJsonl ? path.resolve(opciones.rutaDiarioJsonl) : undefined;
    this.maxBytesDiario = Math.max(16 * 1024, opciones.maxBytesDiario ?? MAX_BYTES_DIARIO_BANDEJA_DEFECTO);
    this.ahora = opciones.ahora ?? (() => new Date());
    if (this.rutaDiario) {
      this.cargarDiario();
    }
  }

  private cargarDiario(): void {
    if (!this.rutaDiario) return;
    const raw = leerJsonlSeguroSinSymlinks(this.rutaDiario, this.maxBytesDiario);
    if (!raw) return;
    for (const linea of raw.split("\n")) {
      const limpia = linea.trim();
      if (!limpia) continue;
      let parsed: unknown;
      try {
        parsed = sanearSinPrototipos(JSON.parse(limpia));
      } catch {
        continue;
      }
      const ev = parsed as Partial<EntradaAuditoriaBandeja>;
      if (typeof ev.seq === "number" && typeof ev.huella === "string") {
        this.auditoria.push(ev as EntradaAuditoriaBandeja);
        if (ev.seq > this.seq) this.seq = ev.seq;
        this.ultimaHuella = ev.huella;
      }
    }
  }

  private registrarAuditoria(
    entrada: Omit<EntradaAuditoriaBandeja, "seq" | "ts" | "huellaAnterior" | "huella">,
  ): EntradaAuditoriaBandeja {
    this.seq += 1;
    const sinHuella = {
      seq: this.seq,
      ts: this.ahora().toISOString(),
      ...redactarObjetoEcosistema(entrada) as Omit<EntradaAuditoriaBandeja, "seq" | "ts" | "huellaAnterior" | "huella">,
      huellaAnterior: this.ultimaHuella,
    };
    const huella = sha256Texto(jsonCanonicoSimple(sinHuella));
    const completa: EntradaAuditoriaBandeja = { ...sinHuella, huella };
    this.ultimaHuella = huella;
    this.auditoria.push(completa);
    if (this.rutaDiario) {
      anexarJsonlSeguro0600(this.rutaDiario, JSON.stringify(completa), this.maxBytesDiario);
    }
    return completa;
  }

  /** Verifica la cadena SHA-256 del historial de auditoría de la bandeja (y en disco si persiste en JSONL). */
  verificarIntegridadAuditoria(): { readonly integra: boolean; readonly entradas: number; readonly error?: string } {
    let lista: readonly EntradaAuditoriaBandeja[] = this.auditoria;
    if (this.rutaDiario) {
      const raw = leerJsonlSeguroSinSymlinks(this.rutaDiario, this.maxBytesDiario);
      if (raw !== null) {
        const leidas: EntradaAuditoriaBandeja[] = [];
        for (const linea of raw.split("\n")) {
          const limpia = linea.trim();
          if (!limpia) continue;
          try {
            leidas.push(sanearSinPrototipos(JSON.parse(limpia)) as EntradaAuditoriaBandeja);
          } catch {
            return { integra: false, entradas: leidas.length, error: "línea JSONL corrupta en disco" };
          }
        }
        lista = leidas;
      }
    }
    let prev = "0".repeat(64);
    for (const e of lista) {
      if (e.huellaAnterior !== prev) {
        return { integra: false, entradas: lista.length, error: `cadena rota en seq=${e.seq}` };
      }
      const { huella, ...sinHuella } = e;
      const calc = sha256Texto(jsonCanonicoSimple(sinHuella));
      if (calc !== huella) {
        return { integra: false, entradas: lista.length, error: `huella alterada en seq=${e.seq}` };
      }
      prev = huella;
    }
    return { integra: true, entradas: lista.length };
  }

  /** Crea y añade una tarjeta a la bandeja (por defecto en estado `te-necesita`). */
  crearTarjeta(entrada: EntradaNuevaTarjetaBandeja): TarjetaBandeja {
    const id = entrada.id ? entrada.id.trim() : `dec-${randomUUID().replace(/-/g, "").slice(0, 14)}`;
    if (!RE_ID_SEGURO.test(id)) {
      throw new Error(`id de tarjeta inválido: ${String(entrada.id)}`);
    }
    if (this.tarjetas.has(id)) {
      throw new Error(`ya existe una tarjeta con id «${id}»`);
    }
    const estado: EstadoTarjetaBandeja = entrada.estado ?? "te-necesita";
    if (!ESTADOS_BANDEJA.includes(estado)) {
      throw new Error(`estado de tarjeta inválido: ${String(estado)}`);
    }
    const riesgo: RiesgoTarjetaBandeja = entrada.riesgo ?? (entrada.irreversible ? "alto" : "medio");
    if (!RIESGOS_BANDEJA.includes(riesgo)) {
      throw new Error(`riesgo de tarjeta inválido: ${String(riesgo)}`);
    }
    if (!entrada.origen || !ORIGENES_BANDEJA.includes(entrada.origen.tipo) || !entrada.origen.referenciaId?.trim()) {
      throw new Error("origen inválido en tarjeta de bandeja");
    }
    const titulo = limpiarUnaLinea(entrada.titulo, 140);
    const porque = limpiarUnaLinea(entrada.porque, 240);
    if (!titulo || !porque) {
      throw new Error("la tarjeta requiere título y explicación «porque» no vacíos");
    }
    const coste = entrada.costeEstimadoUSD ?? 0;
    if (typeof coste !== "number" || !Number.isFinite(coste) || coste < 0) {
      throw new Error("costeEstimadoUSD debe ser un número finito >= 0");
    }
    const prioridad = Math.max(1, Math.min(100, Math.round(entrada.prioridad ?? (riesgo === "critico" ? 95 : 50))));
    const ahora = this.ahora();
    const ahoraIso = ahora.toISOString();

    let caducaEn: string | null = null;
    if (entrada.caducaEn !== undefined && entrada.caducaEn !== null) {
      const ts = Date.parse(entrada.caducaEn);
      if (!Number.isFinite(ts)) throw new Error("caducaEn no es una fecha ISO válida");
      caducaEn = new Date(ts).toISOString();
    } else if (typeof entrada.ttlMs === "number") {
      if (!Number.isFinite(entrada.ttlMs) || entrada.ttlMs <= 0) {
        throw new Error("ttlMs debe ser un número finito positivo");
      }
      caducaEn = new Date(ahora.getTime() + entrada.ttlMs).toISOString();
    }

    const queToca = (entrada.queToca ?? [])
      .map((s) => limpiarUnaLinea(s, 180))
      .filter(Boolean)
      .slice(0, 32);

    const patronPermiso = entrada.patronPermiso ? limpiarUnaLinea(entrada.patronPermiso, 120) : undefined;

    const tarjeta: TarjetaBandeja = {
      id,
      estado,
      titulo,
      porque,
      origen: {
        tipo: entrada.origen.tipo,
        referenciaId: limpiarUnaLinea(entrada.origen.referenciaId, 128),
      },
      queToca,
      costeEstimadoUSD: coste,
      riesgo,
      irreversible: Boolean(entrada.irreversible),
      prioridad,
      ...(patronPermiso ? { patronPermiso } : {}),
      creadaEn: ahoraIso,
      actualizadaEn: ahoraIso,
      caducaEn,
    };

    this.tarjetas.set(id, tarjeta);
    if (entrada.ejecutarAlPermitir || entrada.deshacerEjecucion) {
      this.callbacks.set(id, {
        ejecutar: entrada.ejecutarAlPermitir,
        deshacer: entrada.deshacerEjecucion,
      });
    }
    this.registrarAuditoria({
      tipo: "creada",
      tarjetaId: id,
      estadoDespues: estado,
      motivo: porque,
    });
    return structuredClone(tarjeta);
  }

  /** Evalúa y expira (fail-closed -> `parado`) todas las tarjetas pendientes cuyo TTL venció. */
  purgarCaducadas(): readonly string[] {
    const ahoraMs = this.ahora().getTime();
    const ahoraIso = new Date(ahoraMs).toISOString();
    const caducadas: string[] = [];
    for (const [id, t] of this.tarjetas.entries()) {
      if ((t.estado === "te-necesita" || t.estado === "para-revisar") && t.caducaEn !== null) {
        if (ahoraMs >= Date.parse(t.caducaEn)) {
          const antes = t.estado;
          const actualizada: TarjetaBandeja = {
            ...t,
            estado: "parado",
            actualizadaEn: ahoraIso,
            motivoParado: "caducada-fail-closed",
          };
          this.tarjetas.set(id, actualizada);
          caducadas.push(id);
          this.registrarAuditoria({
            tipo: "caducada",
            tarjetaId: id,
            estadoAntes: antes,
            estadoDespues: "parado",
            motivo: "TTL expirado (fail-closed: rechazada automáticamente)",
          });
        }
      }
    }
    return caducadas;
  }

  obtenerTarjeta(id: string): TarjetaBandeja | null {
    this.purgarCaducadas();
    const t = this.tarjetas.get(id);
    return t ? structuredClone(t) : null;
  }

  tienePermisoPermanente(patronPermiso: string): boolean {
    return this.permisosPermanentes.has(patronPermiso);
  }

  obtenerAuditoria(): readonly EntradaAuditoriaBandeja[] {
    return this.auditoria.map((e) => ({ ...e }));
  }

  /** Lista tarjetas ordenadas por prioridad real: estado canónico > riesgo > prioridad > caducidad > creación. */
  listarTarjetas(filtro?: { readonly estado?: EstadoTarjetaBandeja }): readonly TarjetaBandeja[] {
    this.purgarCaducadas();
    let lista = [...this.tarjetas.values()];
    if (filtro?.estado) {
      lista = lista.filter((t) => t.estado === filtro.estado);
    }
    lista.sort((a, b) => {
      const pe = PRIORIDAD_ESTADO[b.estado] - PRIORIDAD_ESTADO[a.estado];
      if (pe !== 0) return pe;
      const pr = PRIORIDAD_RIESGO[b.riesgo] - PRIORIDAD_RIESGO[a.riesgo];
      if (pr !== 0) return pr;
      if (b.prioridad !== a.prioridad) return b.prioridad - a.prioridad;
      const ca = a.caducaEn ? Date.parse(a.caducaEn) : Number.POSITIVE_INFINITY;
      const cb = b.caducaEn ? Date.parse(b.caducaEn) : Number.POSITIVE_INFINITY;
      if (ca !== cb) return ca - cb;
      return a.creadaEn.localeCompare(b.creadaEn);
    });
    return lista.map((t) => structuredClone(t));
  }

  /** Actualiza estado operativo no-decisional (p. ej. `trabajando` -> `para-revisar` o `hecho`). */
  actualizarEstado(tarjetaId: string, nuevoEstado: EstadoTarjetaBandeja, motivo?: string): TarjetaBandeja {
    if (!ESTADOS_BANDEJA.includes(nuevoEstado)) {
      throw new Error(`estado inválido: ${String(nuevoEstado)}`);
    }
    const actual = this.tarjetas.get(tarjetaId);
    if (!actual) throw new Error(`tarjeta no encontrada: ${tarjetaId}`);
    const actualizada: TarjetaBandeja = {
      ...actual,
      estado: nuevoEstado,
      actualizadaEn: this.ahora().toISOString(),
      ...(nuevoEstado === "parado" && motivo ? { motivoParado: limpiarUnaLinea(motivo, 200) } : {}),
    };
    this.tarjetas.set(tarjetaId, actualizada);
    this.registrarAuditoria({
      tipo: "estado",
      tarjetaId,
      estadoAntes: actual.estado,
      estadoDespues: nuevoEstado,
      ...(motivo ? { motivo: limpiarUnaLinea(motivo, 200) } : {}),
    });
    return structuredClone(actualizada);
  }

  /**
   * Aplica una decisión atómica (`permitir-una-vez`, `permitir-siempre`, `rechazar`, `deshacer`):
   * - Idempotente por `idDecision` (jamás ejecuta doble aunque lleguen llamadas concurrentes).
   * - Lock síncrono por `tarjetaId` antes del primer `await` (rechaza carreras concurrentes).
   * - Fail-closed ante caducidad TTL (caducada = rechazada).
   * - `permitir-siempre` prohibido en tarjetas `irreversible: true` (las acciones irreversibles exigen aprobación puntual).
   */
  async decidir(entrada: EntradaDecisionBandeja): Promise<ResultadoDecisionBandeja> {
    if (!entrada || typeof entrada !== "object") {
      return {
        ok: false,
        idempotente: false,
        tarjetaId: "",
        idDecision: "",
        accion: "rechazar",
        codigo: "ACCION_NO_PERMITIDA",
        motivo: "solicitud de decisión inválida",
      };
    }
    const { tarjetaId, idDecision, accion } = entrada;
    if (!RE_ID_SEGURO.test(idDecision)) {
      return {
        ok: false,
        idempotente: false,
        tarjetaId: String(tarjetaId ?? ""),
        idDecision: String(idDecision ?? ""),
        accion,
        codigo: "ACCION_NO_PERMITIDA",
        motivo: "idDecision inválido",
      };
    }
    if (!ACCIONES_DECISION_BANDEJA.includes(accion)) {
      return {
        ok: false,
        idempotente: false,
        tarjetaId,
        idDecision,
        accion,
        codigo: "ACCION_NO_PERMITIDA",
        motivo: `acción desconocida: ${String(accion)}`,
      };
    }

    // 1. Idempotencia exacta por `idDecision` (ya terminada o en vuelo; rechaza reutilizar el mismo id con otra tarjeta/acción)
    const previa = this.decisionesPorId.get(idDecision);
    if (previa) {
      if (previa.tarjetaId !== tarjetaId || previa.accion !== accion) {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          codigo: "CONFLICTO_DECISION",
          motivo: "idDecision ya fue utilizado con otra tarjeta o acción",
        };
      }
      return { ...structuredClone(previa), idempotente: true };
    }
    const enVueloMismoId = this.promesasPorIdDecision.get(idDecision);
    if (enVueloMismoId) {
      const r = await enVueloMismoId;
      if (r.tarjetaId !== tarjetaId || r.accion !== accion) {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          codigo: "CONFLICTO_DECISION",
          motivo: "idDecision en vuelo pertenece a otra tarjeta o acción",
        };
      }
      return { ...structuredClone(r), idempotente: true };
    }

    // 2. Lock síncrono por `tarjetaId` ANTES del primer await (cierra toda condición de carrera)
    if (this.tarjetasBloqueadas.has(tarjetaId)) {
      return {
        ok: false,
        idempotente: false,
        tarjetaId,
        idDecision,
        accion,
        codigo: "CONFLICTO_DECISION",
        motivo: "ya existe otra decisión en curso sobre esta tarjeta (bloqueo anti doble-ejecución)",
      };
    }

    // 3. Expirar tarjetas vencidas antes de decidir
    this.purgarCaducadas();

    const tarjeta = this.tarjetas.get(tarjetaId);
    if (!tarjeta) {
      return {
        ok: false,
        idempotente: false,
        tarjetaId,
        idDecision,
        accion,
        codigo: "NO_ENCONTRADA",
        motivo: `tarjeta no encontrada: ${tarjetaId}`,
      };
    }

    // Comprobar caducidad explícita (fail-closed)
    if (tarjeta.motivoParado === "caducada-fail-closed" && accion !== "deshacer") {
      return {
        ok: false,
        idempotente: false,
        tarjetaId,
        idDecision,
        accion,
        estadoResultante: "parado",
        codigo: "TARJETA_CADUCADA",
        motivo: "la tarjeta caducó y fue rechazada automáticamente (fail-closed)",
      };
    }

    if (accion === "deshacer") {
      const snap = this.snapshotsDeshacer.get(tarjetaId);
      if (!snap) {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: tarjeta.estado,
          codigo: "ACCION_NO_PERMITIDA",
          motivo: "no existe una decisión reversible registrada para esta tarjeta",
        };
      }
      if (tarjeta.irreversible && tarjeta.estado === "hecho") {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: tarjeta.estado,
          codigo: "ACCION_NO_PERMITIDA",
          motivo: "una acción irreversible ya ejecutada no puede deshacerse automáticamente",
        };
      }
      if (tarjeta.caducaEn !== null && this.ahora().getTime() >= Date.parse(tarjeta.caducaEn)) {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: tarjeta.estado,
          codigo: "TARJETA_CADUCADA",
          motivo: "no se puede deshacer hacia una tarjeta cuyo TTL ya expiró (fail-closed)",
        };
      }
    } else {
      if (tarjeta.estado !== "te-necesita" && tarjeta.estado !== "para-revisar") {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: tarjeta.estado,
          codigo: "CONFLICTO_DECISION",
          motivo: `la tarjeta ya no admite nuevas decisiones (estado actual: ${tarjeta.estado})`,
        };
      }
      if (accion === "permitir-siempre" && tarjeta.irreversible) {
        return {
          ok: false,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: tarjeta.estado,
          codigo: "ACCION_NO_PERMITIDA",
          motivo: "las acciones irreversibles jamás admiten permitir-siempre (usa permitir-una-vez)",
        };
      }
    }

    // Adquirir lock síncrono
    this.tarjetasBloqueadas.add(tarjetaId);
    const notaLimpia = entrada.nota ? limpiarUnaLinea(entrada.nota, 240) : undefined;

    const promesa = (async (): Promise<ResultadoDecisionBandeja> => {
      try {
        const estadoAntes = tarjeta.estado;
        const ahoraIso = this.ahora().toISOString();

        if (accion === "deshacer") {
          const snap = this.snapshotsDeshacer.get(tarjetaId)!;
          const cb = this.callbacks.get(tarjetaId)?.deshacer;
          let resDeshacer: unknown;
          if (cb) {
            try {
              resDeshacer = redactarObjetoEcosistema(await cb());
            } catch (err) {
              const msg = redactarSecretosEcosistema((err as Error)?.message ?? String(err));
              const audErr = this.registrarAuditoria({
                tipo: "decision",
                tarjetaId,
                idDecision,
                accion,
                estadoAntes,
                estadoDespues: tarjeta.estado,
                motivo: msg,
              });
              const resErr: ResultadoDecisionBandeja = {
                ok: false,
                idempotente: false,
                tarjetaId,
                idDecision,
                accion,
                estadoResultante: tarjeta.estado,
                codigo: "ERROR_EJECUCION",
                motivo: msg,
                huellaAuditoria: audErr.huella,
              };
              this.decisionesPorId.set(idDecision, resErr);
              return resErr;
            }
          }
          if (snap.patronPermisoAgregado) {
            this.permisosPermanentes.delete(snap.patronPermisoAgregado);
          }
          this.snapshotsDeshacer.delete(tarjetaId);
          const revertida: TarjetaBandeja = {
            ...tarjeta,
            estado: snap.estadoAnterior,
            actualizadaEn: ahoraIso,
            motivoParado: undefined,
            ultimaDecision: { idDecision, accion, decididaEn: ahoraIso, ...(notaLimpia ? { nota: notaLimpia } : {}) },
          };
          this.tarjetas.set(tarjetaId, revertida);
          const aud = this.registrarAuditoria({
            tipo: "decision",
            tarjetaId,
            idDecision,
            accion,
            estadoAntes,
            estadoDespues: snap.estadoAnterior,
            ...(notaLimpia ? { motivo: notaLimpia } : {}),
          });
          const res: ResultadoDecisionBandeja = {
            ok: true,
            idempotente: false,
            tarjetaId,
            idDecision,
            accion,
            estadoResultante: snap.estadoAnterior,
            ...(resDeshacer !== undefined ? { resultadoEjecucion: resDeshacer } : {}),
            huellaAuditoria: aud.huella,
          };
          this.decisionesPorId.set(idDecision, res);
          return res;
        }

        if (accion === "rechazar") {
          this.snapshotsDeshacer.set(tarjetaId, { estadoAnterior: estadoAntes });
          const parada: TarjetaBandeja = {
            ...tarjeta,
            estado: "parado",
            actualizadaEn: ahoraIso,
            motivoParado: notaLimpia ?? "rechazada-por-usuario",
            ultimaDecision: { idDecision, accion, decididaEn: ahoraIso, ...(notaLimpia ? { nota: notaLimpia } : {}) },
          };
          this.tarjetas.set(tarjetaId, parada);
          const aud = this.registrarAuditoria({
            tipo: "decision",
            tarjetaId,
            idDecision,
            accion,
            estadoAntes,
            estadoDespues: "parado",
            motivo: notaLimpia ?? "rechazada por el usuario",
          });
          const res: ResultadoDecisionBandeja = {
            ok: true,
            idempotente: false,
            tarjetaId,
            idDecision,
            accion,
            estadoResultante: "parado",
            huellaAuditoria: aud.huella,
          };
          this.decisionesPorId.set(idDecision, res);
          return res;
        }

        // `permitir-una-vez` o `permitir-siempre`
        let patronAgregado: string | undefined;
        if (accion === "permitir-siempre" && tarjeta.patronPermiso) {
          this.permisosPermanentes.add(tarjeta.patronPermiso);
          patronAgregado = tarjeta.patronPermiso;
        }
        const cb = this.callbacks.get(tarjetaId)?.ejecutar;
        let resultadoEjecucion: unknown;
        if (cb) {
          try {
            resultadoEjecucion = redactarObjetoEcosistema(await cb());
          } catch (err) {
            if (patronAgregado) this.permisosPermanentes.delete(patronAgregado);
            const msg = redactarSecretosEcosistema((err as Error)?.message ?? String(err));
            const fallida: TarjetaBandeja = {
              ...tarjeta,
              estado: "parado",
              actualizadaEn: this.ahora().toISOString(),
              motivoParado: `error: ${msg.slice(0, 180)}`,
            };
            this.tarjetas.set(tarjetaId, fallida);
            const audErr = this.registrarAuditoria({
              tipo: "decision",
              tarjetaId,
              idDecision,
              accion,
              estadoAntes,
              estadoDespues: "parado",
              motivo: msg,
            });
            const resErr: ResultadoDecisionBandeja = {
              ok: false,
              idempotente: false,
              tarjetaId,
              idDecision,
              accion,
              estadoResultante: "parado",
              codigo: "ERROR_EJECUCION",
              motivo: msg,
              huellaAuditoria: audErr.huella,
            };
            this.decisionesPorId.set(idDecision, resErr);
            return resErr;
          }
        }

        this.snapshotsDeshacer.set(tarjetaId, {
          estadoAnterior: estadoAntes,
          ...(patronAgregado ? { patronPermisoAgregado: patronAgregado } : {}),
        });
        const hecha: TarjetaBandeja = {
          ...tarjeta,
          estado: "hecho",
          actualizadaEn: this.ahora().toISOString(),
          ultimaDecision: { idDecision, accion, decididaEn: ahoraIso, ...(notaLimpia ? { nota: notaLimpia } : {}) },
        };
        this.tarjetas.set(tarjetaId, hecha);
        const aud = this.registrarAuditoria({
          tipo: "decision",
          tarjetaId,
          idDecision,
          accion,
          estadoAntes,
          estadoDespues: "hecho",
          ...(notaLimpia ? { motivo: notaLimpia } : {}),
        });
        const resOk: ResultadoDecisionBandeja = {
          ok: true,
          idempotente: false,
          tarjetaId,
          idDecision,
          accion,
          estadoResultante: "hecho",
          ...(resultadoEjecucion !== undefined ? { resultadoEjecucion } : {}),
          huellaAuditoria: aud.huella,
        };
        this.decisionesPorId.set(idDecision, resOk);
        return resOk;
      } finally {
        this.tarjetasBloqueadas.delete(tarjetaId);
        this.promesasPorIdDecision.delete(idDecision);
      }
    })();

    this.promesasPorIdDecision.set(idDecision, promesa);
    return promesa;
  }
}

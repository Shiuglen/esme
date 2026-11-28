// Motor de Rutinas 24/7 y Tareas Programadas de Esme:
// - Parser determinista de cron 5 campos + intervalos (0 `eval`, 0 regex complejas, 0 ReDoS) con
//   cálculo exacto de `proximaEjecucion` en UTC (años bisiestos y semántica estándar dom/dow).
// - Tope de presupuesto por ejecución y por día (`presupuestoMaxEjecucionUSD`, `presupuestoMaxDiaUSD`).
// - Bloqueo síncrono de concurrencia por rutina.
// - Puerta fail-closed para acciones irreversibles (`dinero`, `envio-externo`, `borrado-destructivo`,
//   `publicacion-publica`, `cambio-permisos`): JAMÁS se ejecutan solas; siempre se retienen en `BandejaTeNecesita`.
// - «Regla de Silencio» (`evaluarSilencio`): si una corrida no aporta señal nueva (huella idéntica a la anterior,
//   sin alertas ni acciones retenidas), registra silenciosamente con `notificarUsuario: false`.
// - Diario JSONL atómico (`O_NOFOLLOW`, sin symlinks ancestros, `0o600`), redacción de secretos y verificación SHA-256.
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import {
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";
import {
  BandejaTeNecesita,
  anexarJsonlSeguro0600,
  leerJsonlSeguroSinSymlinks,
  type RiesgoTarjetaBandeja,
} from "./bandeja-decisiones.js";

export const MAX_LONGITUD_CRON = 128;
export const MAX_SEGMENTOS_CAMPO_CRON = 32;
export const MAX_BYTES_DIARIO_RUTINAS_DEFECTO = 4 * 1024 * 1024; // 4 MiB
export const TTL_ACCION_IRREVERSIBLE_DEFECTO_MS = 24 * 60 * 60 * 1000; // 24 h

export const CATEGORIAS_IRREVERSIBLES = [
  "dinero",
  "envio-externo",
  "borrado-destructivo",
  "publicacion-publica",
  "cambio-permisos",
] as const;
export type CategoriaIrreversible = (typeof CATEGORIAS_IRREVERSIBLES)[number];

const SET_IRREVERSIBLES = new Set<string>(CATEGORIAS_IRREVERSIBLES);
const RE_ID_RUTINA = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_ENTERO_PURO = /^\d{1,4}$/;
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

const MACROS_CRON: Readonly<Record<string, string>> = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
};

export interface CronCompilado {
  readonly expresion: string;
  readonly minutos: ReadonlySet<number>;
  readonly horas: ReadonlySet<number>;
  readonly diasMes: ReadonlySet<number>;
  readonly meses: ReadonlySet<number>;
  readonly diasSemana: ReadonlySet<number>;
  readonly domEsComodin: boolean;
  readonly dowEsComodin: boolean;
}

export type ProgramacionRutina =
  | { readonly tipo: "cron"; readonly expresion: string }
  | { readonly tipo: "intervalo"; readonly cadaMs: number };

export interface AccionPropuestaRutina {
  readonly id?: string;
  readonly titulo: string;
  readonly porque: string;
  readonly categoria: CategoriaIrreversible | "lectura" | "borrador-local";
  readonly irreversible?: boolean;
  readonly queToca?: readonly string[];
  readonly costeEstimadoUSD?: number;
  readonly riesgo?: RiesgoTarjetaBandeja;
  readonly ejecutarAlAprobar?: () => Promise<unknown> | unknown;
}

export interface ResultadoEjecutorRutina {
  /** Datos deterministas sobre los que se calcula la huella de la Regla de Silencio. */
  readonly resumen: unknown;
  readonly costeUSD?: number;
  readonly alertas?: readonly string[];
  readonly hallazgosUtiles?: number;
  readonly accionesPropuestas?: readonly AccionPropuestaRutina[];
}

export type EjecutorRutina = (ctx: {
  readonly rutinaId: string;
  readonly corridaId: string;
  readonly ahora: Date;
}) => Promise<ResultadoEjecutorRutina> | ResultadoEjecutorRutina;

export interface DefinicionRutina {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly programacion: ProgramacionRutina;
  readonly presupuestoMaxEjecucionUSD: number;
  readonly presupuestoMaxDiaUSD: number;
  readonly costeEstimadoEjecucionUSD?: number;
  /** Si la rutina en sí ejecuta una acción irreversible, SIEMPRE se retiene en BandejaTeNecesita antes de ejecutarse. */
  readonly accionIrreversible?: {
    readonly categoria: CategoriaIrreversible;
    readonly porque: string;
    readonly queToca?: readonly string[];
    readonly riesgo?: RiesgoTarjetaBandeja;
    readonly ttlMs?: number;
  };
  readonly habilitada?: boolean;
  readonly ejecutar: EjecutorRutina;
}

export interface EvaluacionSilencio {
  readonly silenciar: boolean;
  readonly notificarUsuario: boolean;
  readonly motivo: string;
}

export interface ResultadoCorridaRutina {
  readonly corridaId: string;
  readonly rutinaId: string;
  readonly estado:
    | "ejecutada"
    | "silenciada"
    | "retenida-bandeja"
    | "bloqueada-presupuesto"
    | "omitida-concurrencia"
    | "deshabilitada"
    | "error";
  readonly notificarUsuario: boolean;
  readonly motivoSilencio?: string;
  readonly huellaResultado?: string;
  readonly costeUSD: number;
  readonly tarjetasBandejaIds: readonly string[];
  readonly alertas: readonly string[];
  readonly hallazgosUtiles: number;
  readonly error?: string;
  readonly proximaEjecucionEn: string;
}

export interface EntradaDiarioRutina {
  readonly seq: number;
  readonly ts: string;
  readonly corridaId: string;
  readonly rutinaId: string;
  readonly estado: ResultadoCorridaRutina["estado"];
  readonly notificarUsuario: boolean;
  readonly costeUSD: number;
  readonly huellaResultado?: string;
  readonly tarjetasBandejaIds: readonly string[];
  readonly resumen?: unknown;
  readonly error?: string;
  readonly huellaAnterior: string;
  readonly huella: string;
}

export interface OpcionesProgramadorRutinas {
  readonly bandeja?: BandejaTeNecesita;
  readonly rutaDiarioJsonl?: string;
  readonly maxBytesDiario?: number;
  readonly presupuestoMaxDiaGlobalUSD?: number;
  readonly ahora?: () => Date;
}

function jsonCanonicoRutina(x: unknown, vistos: WeakSet<object> = new WeakSet()): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") return Number.isFinite(x) ? JSON.stringify(x) : "null";
  if (typeof x !== "object") return JSON.stringify(x);
  if (vistos.has(x)) return '"[CICLO]"';
  vistos.add(x);
  try {
    if (Array.isArray(x)) return `[${x.map((i) => jsonCanonicoRutina(i, vistos)).join(",")}]`;
    const o = x as Record<string, unknown>;
    const ks = Object.keys(o)
      .filter((k) => !CLAVES_PROTOTIPO.has(k) && o[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoRutina(o[k], vistos)}`).join(",")}}`;
  } finally {
    vistos.delete(x);
  }
}

function sanearJsonlSinPrototipos(v: unknown, prof = 0): unknown {
  if (prof > 32 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => sanearJsonlSinPrototipos(x, prof + 1));
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const o = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (CLAVES_PROTOTIPO.has(k)) continue;
    out[k] = sanearJsonlSinPrototipos(o[k], prof + 1);
  }
  return out;
}

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function parsearCampoCron(
  campo: string,
  min: number,
  max: number,
  permitirDomingo7: boolean,
): { readonly valores: ReadonlySet<number>; readonly esComodin: boolean } {
  if (!campo || campo.length > 64) {
    throw new Error(`campo cron inválido o demasiado largo: «${campo}»`);
  }
  const partes = campo.split(",");
  if (partes.length > MAX_SEGMENTOS_CAMPO_CRON) {
    throw new Error(`demasiados segmentos en campo cron (${partes.length} > ${MAX_SEGMENTOS_CAMPO_CRON})`);
  }
  const out = new Set<number>();
  const esComodin = campo === "*";
  const maxAceptado = permitirDomingo7 ? 7 : max;

  for (const parte of partes) {
    if (!parte) throw new Error(`segmento cron vacío en «${campo}»`);
    const trozosPaso = parte.split("/");
    if (trozosPaso.length > 2) throw new Error(`demasiadas barras '/' en «${parte}»`);
    const base = trozosPaso[0]!;
    let paso = 1;
    if (trozosPaso.length === 2) {
      const pasoStr = trozosPaso[1]!;
      if (!RE_ENTERO_PURO.test(pasoStr)) throw new Error(`paso cron inválido: «${pasoStr}»`);
      paso = Number.parseInt(pasoStr, 10);
      if (paso < 1 || paso > maxAceptado - min + 1) {
        throw new Error(`paso cron fuera de rango: ${paso}`);
      }
    }

    let inicio: number;
    let fin: number;
    if (base === "*") {
      inicio = min;
      fin = max;
    } else if (base.includes("-")) {
      const lim = base.split("-");
      if (lim.length !== 2 || !RE_ENTERO_PURO.test(lim[0]!) || !RE_ENTERO_PURO.test(lim[1]!)) {
        throw new Error(`rango cron inválido: «${base}»`);
      }
      inicio = Number.parseInt(lim[0]!, 10);
      fin = Number.parseInt(lim[1]!, 10);
      if (inicio < min || fin > maxAceptado || inicio > fin) {
        throw new Error(`rango cron fuera de límites [${min}..${maxAceptado}]: «${base}»`);
      }
    } else {
      if (!RE_ENTERO_PURO.test(base)) throw new Error(`valor cron inválido: «${base}»`);
      inicio = Number.parseInt(base, 10);
      if (inicio < min || inicio > maxAceptado) {
        throw new Error(`valor cron fuera de límites [${min}..${maxAceptado}]: ${inicio}`);
      }
      // En Vixie cron, `5/15` comienza en 5 hasta max; `5` sin paso es solo 5
      fin = trozosPaso.length === 2 ? max : inicio;
    }

    for (let v = inicio; v <= fin; v += paso) {
      out.add(permitirDomingo7 && v === 7 ? 0 : v);
    }
  }

  if (out.size === 0) throw new Error(`campo cron sin valores válidos: «${campo}»`);
  return { valores: out, esComodin };
}

/** Parser determinista O(n) de expresiones cron de 5 campos (0 `eval`, 0 ReDoS). */
export function parsearCron5(expresionCruda: string): CronCompilado {
  if (typeof expresionCruda !== "string") {
    throw new Error("la expresión cron debe ser texto");
  }
  const limpia = expresionCruda.trim();
  if (!limpia || limpia.length > MAX_LONGITUD_CRON || /[\x00-\x1f\x7f]/.test(limpia)) {
    throw new Error("expresión cron vacía, demasiado larga o con caracteres de control");
  }
  const expandida = MACROS_CRON[limpia.toLowerCase()] ?? limpia;
  const campos = expandida.split(/\s+/);
  if (campos.length !== 5) {
    throw new Error(`la expresión cron debe tener exactamente 5 campos (recibidos: ${campos.length})`);
  }
  const min = parsearCampoCron(campos[0]!, 0, 59, false);
  const hora = parsearCampoCron(campos[1]!, 0, 23, false);
  const dom = parsearCampoCron(campos[2]!, 1, 31, false);
  const mes = parsearCampoCron(campos[3]!, 1, 12, false);
  const dow = parsearCampoCron(campos[4]!, 0, 6, true);
  return {
    expresion: expandida,
    minutos: min.valores,
    horas: hora.valores,
    diasMes: dom.valores,
    meses: mes.valores,
    diasSemana: dow.valores,
    domEsComodin: dom.esComodin,
    dowEsComodin: dow.esComodin,
  };
}

function diasEnMesUtc(anio: number, mes1a12: number): number {
  return new Date(Date.UTC(anio, mes1a12, 0)).getUTCDate();
}

function diaCasaCron(cron: CronCompilado, anio: number, mes1a12: number, dia: number): boolean {
  const dow = new Date(Date.UTC(anio, mes1a12 - 1, dia)).getUTCDay();
  const domOk = cron.diasMes.has(dia);
  const dowOk = cron.diasSemana.has(dow);
  if (cron.domEsComodin && cron.dowEsComodin) return true;
  if (cron.domEsComodin) return dowOk;
  if (cron.dowEsComodin) return domOk;
  // Semántica estándar Vixie cron: si ambos dom y dow están restringidos, coincide si cumple cualquiera
  return domOk || dowOk;
}

/** Calcula de forma determinista la próxima ejecución UTC estrictamente posterior a `desde`. */
export function proximaEjecucion(programacion: ProgramacionRutina, desde: Date = new Date()): Date {
  if (!(desde instanceof Date) || !Number.isFinite(desde.getTime())) {
    throw new Error("fecha base `desde` inválida");
  }
  if (programacion.tipo === "intervalo") {
    const ms = programacion.cadaMs;
    if (typeof ms !== "number" || !Number.isInteger(ms) || ms < 1000 || ms > 365 * 86_400_000) {
      throw new Error("intervalo cadaMs debe ser entero entre 1.000 ms y 365 días");
    }
    return new Date(desde.getTime() + ms);
  }

  const cron = parsearCron5(programacion.expresion);
  // Empezar en el siguiente minuto exacto (segundos = 0, ms = 0)
  const inicioMs = Math.floor(desde.getTime() / 60_000) * 60_000 + 60_000;
  const cursor = new Date(inicioMs);
  const anioMax = cursor.getUTCFullYear() + 5;

  let anio = cursor.getUTCFullYear();
  let mes = cursor.getUTCMonth() + 1;
  let dia = cursor.getUTCDate();
  let hora = cursor.getUTCHours();
  let minuto = cursor.getUTCMinutes();

  while (anio <= anioMax) {
    if (!cron.meses.has(mes)) {
      mes += 1;
      if (mes > 12) {
        mes = 1;
        anio += 1;
      }
      dia = 1;
      hora = 0;
      minuto = 0;
      continue;
    }

    const maxDia = diasEnMesUtc(anio, mes);
    if (dia > maxDia || !diaCasaCron(cron, anio, mes, dia)) {
      dia += 1;
      if (dia > maxDia) {
        dia = 1;
        mes += 1;
        if (mes > 12) {
          mes = 1;
          anio += 1;
        }
      }
      hora = 0;
      minuto = 0;
      continue;
    }

    if (!cron.horas.has(hora)) {
      hora += 1;
      if (hora > 23) {
        hora = 0;
        dia += 1;
      }
      minuto = 0;
      continue;
    }

    if (!cron.minutos.has(minuto)) {
      minuto += 1;
      if (minuto > 59) {
        minuto = 0;
        hora += 1;
        if (hora > 23) {
          hora = 0;
          dia += 1;
        }
      }
      continue;
    }

    return new Date(Date.UTC(anio, mes - 1, dia, hora, minuto, 0, 0));
  }

  throw new Error(`la expresión cron «${cron.expresion}» no produce ninguna fecha válida en los próximos 5 años`);
}

/**
 * «Regla de Silencio» de Esme:
 * Si una corrida no tiene alertas, ni acciones retenidas, y además no aporta señal nueva
 * (0 hallazgos útiles o huella idéntica a la corrida anterior), se silencia (`notificarUsuario: false`).
 */
export function evaluarSilencio(entrada: {
  readonly huellaActual: string;
  readonly huellaAnterior: string | null;
  readonly alertas: readonly string[];
  readonly hallazgosUtiles: number;
  readonly accionesRetenidas: number;
}): EvaluacionSilencio {
  if (entrada.accionesRetenidas > 0) {
    return {
      silenciar: false,
      notificarUsuario: true,
      motivo: `${entrada.accionesRetenidas} acción(es) irreversible(s) retenida(s) en bandeja «Te necesita»`,
    };
  }
  if (entrada.alertas.length > 0) {
    return {
      silenciar: false,
      notificarUsuario: true,
      motivo: `${entrada.alertas.length} alerta(s) activa(s) requieren atención`,
    };
  }
  if (entrada.huellaAnterior !== null && entrada.huellaActual === entrada.huellaAnterior) {
    return {
      silenciar: true,
      notificarUsuario: false,
      motivo: "huella idéntica a la corrida anterior sin alertas (Regla de Silencio)",
    };
  }
  if (entrada.hallazgosUtiles <= 0) {
    return {
      silenciar: true,
      notificarUsuario: false,
      motivo: "sin hallazgos útiles ni alertas (Regla de Silencio)",
    };
  }
  return {
    silenciar: false,
    notificarUsuario: true,
    motivo: `${entrada.hallazgosUtiles} hallazgo(s) nuevo(s) verificados`,
  };
}

function esAccionIrreversible(accion: AccionPropuestaRutina): boolean {
  const coste = accion.costeEstimadoUSD;
  // Fail-closed: cualquier coste != 0 (incluyendo NaN, Infinity, -Infinity o negativos) es irreversible
  const costePeligroso =
    coste !== undefined && (typeof coste !== "number" || !Number.isFinite(coste) || coste !== 0);
  return Boolean(accion.irreversible) || SET_IRREVERSIBLES.has(accion.categoria) || costePeligroso;
}

function claveDiaUtc(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

interface EstadoInternoRutina {
  readonly def: DefinicionRutina;
  habilitada: boolean;
  ultimaHuellaResultado: string | null;
  proximaEjecucion: Date;
  readonly gastoPorDia: Map<string, number>;
}

export class ProgramadorRutinas {
  readonly bandeja: BandejaTeNecesita;
  private readonly rutinas = new Map<string, EstadoInternoRutina>();
  private readonly enEjecucion = new Set<string>();
  private readonly gastoGlobalPorDia = new Map<string, number>();
  private readonly presupuestoMaxDiaGlobalUSD: number | null;
  private readonly rutaDiario?: string;
  private readonly maxBytesDiario: number;
  private readonly ahora: () => Date;
  private readonly diario: EntradaDiarioRutina[] = [];
  private ultimaHuellaDiario = "0".repeat(64);
  private seq = 0;

  constructor(opciones: OpcionesProgramadorRutinas = {}) {
    this.ahora = opciones.ahora ?? (() => new Date());
    this.bandeja = opciones.bandeja ?? new BandejaTeNecesita({ ahora: this.ahora });
    this.rutaDiario = opciones.rutaDiarioJsonl ? path.resolve(opciones.rutaDiarioJsonl) : undefined;
    this.maxBytesDiario = Math.max(16 * 1024, opciones.maxBytesDiario ?? MAX_BYTES_DIARIO_RUTINAS_DEFECTO);
    if (opciones.presupuestoMaxDiaGlobalUSD !== undefined) {
      if (!Number.isFinite(opciones.presupuestoMaxDiaGlobalUSD) || opciones.presupuestoMaxDiaGlobalUSD < 0) {
        throw new Error("presupuestoMaxDiaGlobalUSD debe ser finito >= 0");
      }
      this.presupuestoMaxDiaGlobalUSD = opciones.presupuestoMaxDiaGlobalUSD;
    } else {
      this.presupuestoMaxDiaGlobalUSD = null;
    }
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
      try {
        const parsed = sanearJsonlSinPrototipos(JSON.parse(limpia)) as EntradaDiarioRutina;
        if (parsed && typeof parsed.seq === "number" && typeof parsed.huella === "string") {
          this.diario.push(parsed);
          if (parsed.seq > this.seq) this.seq = parsed.seq;
          this.ultimaHuellaDiario = parsed.huella;
        }
      } catch {
        // Ignorar línea truncada si existiera
      }
    }
  }

  private registrarDiario(
    entrada: Omit<EntradaDiarioRutina, "seq" | "ts" | "huellaAnterior" | "huella">,
  ): EntradaDiarioRutina {
    this.seq += 1;
    const saneada = redactarObjetoEcosistema(entrada) as Omit<
      EntradaDiarioRutina,
      "seq" | "ts" | "huellaAnterior" | "huella"
    >;
    const sinHuella = {
      seq: this.seq,
      ts: this.ahora().toISOString(),
      ...saneada,
      huellaAnterior: this.ultimaHuellaDiario,
    };
    const huella = sha256(jsonCanonicoRutina(sinHuella));
    const completa: EntradaDiarioRutina = { ...sinHuella, huella };
    this.ultimaHuellaDiario = huella;
    this.diario.push(completa);
    if (this.rutaDiario) {
      anexarJsonlSeguro0600(this.rutaDiario, JSON.stringify(completa), this.maxBytesDiario);
    }
    return completa;
  }

  /** Verifica la cadena SHA-256 del diario JSONL de rutinas (en memoria y, si existe, en disco). */
  verificarIntegridadDiario(): { readonly integro: boolean; readonly entradas: number; readonly error?: string } {
    let lista: readonly EntradaDiarioRutina[] = this.diario;
    if (this.rutaDiario) {
      const raw = leerJsonlSeguroSinSymlinks(this.rutaDiario, this.maxBytesDiario);
      if (raw !== null) {
        const leidas: EntradaDiarioRutina[] = [];
        for (const linea of raw.split("\n")) {
          const limpia = linea.trim();
          if (!limpia) continue;
          try {
            leidas.push(sanearJsonlSinPrototipos(JSON.parse(limpia)) as EntradaDiarioRutina);
          } catch {
            return { integro: false, entradas: leidas.length, error: "línea JSONL corrupta en disco" };
          }
        }
        lista = leidas;
      }
    }
    let prev = "0".repeat(64);
    for (const e of lista) {
      if (e.huellaAnterior !== prev) {
        return { integro: false, entradas: lista.length, error: `cadena SHA-256 rota en seq=${e.seq}` };
      }
      const { huella, ...sinHuella } = e;
      if (sha256(jsonCanonicoRutina(sinHuella)) !== huella) {
        return { integro: false, entradas: lista.length, error: `huella SHA-256 alterada en seq=${e.seq}` };
      }
      prev = huella;
    }
    return { integro: true, entradas: lista.length };
  }

  obtenerDiario(): readonly EntradaDiarioRutina[] {
    return this.diario.map((e) => structuredClone(e));
  }

  registrarRutina(def: DefinicionRutina): { readonly id: string; readonly proximaEjecucionEn: string } {
    if (!RE_ID_RUTINA.test(def.id)) {
      throw new Error(`id de rutina inválido: ${String(def.id)}`);
    }
    if (
      !Number.isFinite(def.presupuestoMaxEjecucionUSD) ||
      def.presupuestoMaxEjecucionUSD < 0 ||
      !Number.isFinite(def.presupuestoMaxDiaUSD) ||
      def.presupuestoMaxDiaUSD < 0
    ) {
      throw new Error("los presupuestos de la rutina deben ser números finitos >= 0");
    }
    const estimado = def.costeEstimadoEjecucionUSD ?? 0;
    if (!Number.isFinite(estimado) || estimado < 0) {
      throw new Error("costeEstimadoEjecucionUSD debe ser finito >= 0");
    }
    // Valida la programación inmediatamente (rechaza cron malicioso/inválido al registrar)
    const prox = proximaEjecucion(def.programacion, this.ahora());
    this.rutinas.set(def.id, {
      def,
      habilitada: def.habilitada !== false,
      ultimaHuellaResultado: null,
      proximaEjecucion: prox,
      gastoPorDia: new Map(),
    });
    return { id: def.id, proximaEjecucionEn: prox.toISOString() };
  }

  pausarRutina(id: string): void {
    const r = this.rutinas.get(id);
    if (!r) throw new Error(`rutina no encontrada: ${id}`);
    r.habilitada = false;
  }

  reanudarRutina(id: string): void {
    const r = this.rutinas.get(id);
    if (!r) throw new Error(`rutina no encontrada: ${id}`);
    r.habilitada = true;
    r.proximaEjecucion = proximaEjecucion(r.def.programacion, this.ahora());
  }

  obtenerGastoHoyUSD(id: string): number {
    const r = this.rutinas.get(id);
    if (!r) return 0;
    return r.gastoPorDia.get(claveDiaUtc(this.ahora())) ?? 0;
  }

  /**
   * Ejecuta el cuerpo de una rutina bajo gobernanza completa:
   * lock síncrono de concurrencia, reserva atómica de presupuesto por día/global antes del primer `await`,
   * reconciliación de gasto real (o liberación si falla), puerta post-propuesta y diario JSONL SHA-256.
   */
  private async ejecutarCuerpoGobernado(
    id: string,
    st: EstadoInternoRutina,
    corridaId: string,
    ahora: Date,
    proxIso: string,
    opciones: { readonly desdeAprobacionBandeja?: boolean } = {},
  ): Promise<ResultadoCorridaRutina> {
    // 1. Lock síncrono de concurrencia por rutina ANTES de cualquier `await`
    if (this.enEjecucion.has(id)) {
      return {
        corridaId,
        rutinaId: id,
        estado: "omitida-concurrencia",
        notificarUsuario: false,
        motivoSilencio: "corrida previa de la misma rutina aún en curso",
        costeUSD: 0,
        tarjetasBandejaIds: [],
        alertas: [],
        hallazgosUtiles: 0,
        proximaEjecucionEn: proxIso,
      };
    }

    // 2. Verificación y RESERVA SÍNCRONA de presupuesto por ejecución, día y global ANTES del primer `await`
    const dia = claveDiaUtc(ahora);
    const estimado = st.def.costeEstimadoEjecucionUSD ?? 0;
    const gastadoHoy = st.gastoPorDia.get(dia) ?? 0;
    const gastadoGlobalHoy = this.gastoGlobalPorDia.get(dia) ?? 0;
    const sumaDia = gastadoHoy + estimado;
    const sumaGlobal = gastadoGlobalHoy + estimado;
    if (
      !Number.isFinite(estimado) ||
      !Number.isFinite(sumaDia) ||
      !Number.isFinite(sumaGlobal) ||
      estimado > st.def.presupuestoMaxEjecucionUSD ||
      sumaDia > st.def.presupuestoMaxDiaUSD ||
      (this.presupuestoMaxDiaGlobalUSD !== null && sumaGlobal > this.presupuestoMaxDiaGlobalUSD)
    ) {
      const motivo = `tope de presupuesto excedido (estimado=${estimado} USD, hoy=${gastadoHoy}/${st.def.presupuestoMaxDiaUSD} USD, global=${gastadoGlobalHoy}/${this.presupuestoMaxDiaGlobalUSD ?? "∞"} USD)`;
      this.registrarDiario({
        corridaId,
        rutinaId: id,
        estado: "bloqueada-presupuesto",
        notificarUsuario: true,
        costeUSD: 0,
        tarjetasBandejaIds: [],
        error: motivo,
      });
      return {
        corridaId,
        rutinaId: id,
        estado: "bloqueada-presupuesto",
        notificarUsuario: true,
        costeUSD: 0,
        tarjetasBandejaIds: [],
        alertas: [motivo],
        hallazgosUtiles: 0,
        error: motivo,
        proximaEjecucionEn: proxIso,
      };
    }

    // Adquirir lock y reservar presupuesto atómicamente ANTES del primer `await` (cierra TOCTOU)
    this.enEjecucion.add(id);
    st.gastoPorDia.set(dia, sumaDia);
    this.gastoGlobalPorDia.set(dia, sumaGlobal);
    let reservaReconciliada = false;

    try {
      const resEjec = await st.def.ejecutar({ rutinaId: id, corridaId, ahora });
      const costeInvalido =
        resEjec.costeUSD !== undefined &&
        (typeof resEjec.costeUSD !== "number" || !Number.isFinite(resEjec.costeUSD) || resEjec.costeUSD < 0);
      const costeReal = !costeInvalido && resEjec.costeUSD !== undefined ? resEjec.costeUSD : estimado;

      // Reconciliar reserva `estimado` -> `costeReal` con protección anti-overflow
      const delta = costeReal - estimado;
      const nuevoDia = (st.gastoPorDia.get(dia) ?? 0) + delta;
      const nuevoGlobal = (this.gastoGlobalPorDia.get(dia) ?? 0) + delta;
      st.gastoPorDia.set(dia, Number.isFinite(nuevoDia) ? Math.max(0, nuevoDia) : Number.MAX_SAFE_INTEGER);
      this.gastoGlobalPorDia.set(dia, Number.isFinite(nuevoGlobal) ? Math.max(0, nuevoGlobal) : Number.MAX_SAFE_INTEGER);
      reservaReconciliada = true;

      // 4. PUERTA FAIL-CLOSED POST-PROPUESTA: cualquier acción irreversible propuesta va a `BandejaTeNecesita`
      const tarjetasIds: string[] = [];
      for (const prop of resEjec.accionesPropuestas ?? []) {
        if (esAccionIrreversible(prop)) {
          const costePropInvalido =
            prop.costeEstimadoUSD !== undefined &&
            (typeof prop.costeEstimadoUSD !== "number" ||
              !Number.isFinite(prop.costeEstimadoUSD) ||
              prop.costeEstimadoUSD < 0);
          const costeSeguroTarjeta =
            !costePropInvalido && prop.costeEstimadoUSD !== undefined
              ? prop.costeEstimadoUSD
              : st.def.presupuestoMaxEjecucionUSD;
          const porqueTarjeta = costePropInvalido
            ? `${prop.porque} [costeEstimadoUSD no finito/negativo retenido fail-closed]`
            : prop.porque;
          const tarjeta = this.bandeja.crearTarjeta({
            estado: "te-necesita",
            titulo: prop.titulo,
            porque: porqueTarjeta,
            origen: { tipo: "rutina", referenciaId: id },
            queToca: prop.queToca ?? [],
            costeEstimadoUSD: costeSeguroTarjeta,
            riesgo:
              costePropInvalido || prop.categoria === "borrado-destructivo" || prop.categoria === "dinero"
                ? "critico"
                : (prop.riesgo ?? "alto"),
            irreversible: true,
            ttlMs: TTL_ACCION_IRREVERSIBLE_DEFECTO_MS,
            ejecutarAlPermitir: prop.ejecutarAlAprobar,
          });
          tarjetasIds.push(tarjeta.id);
        }
      }

      const resumenSaneado = redactarObjetoEcosistema(resEjec.resumen);
      const alertas = (resEjec.alertas ?? []).map((a) => redactarSecretosEcosistema(String(a)).slice(0, 300));
      if (costeInvalido) {
        alertas.push("costeUSD no finito o negativo reportado por ejecutor (retenido como alerta)");
      }
      if (costeReal > st.def.presupuestoMaxEjecucionUSD) {
        alertas.push(
          `coste real (${costeReal} USD) superó presupuestoMaxEjecucionUSD (${st.def.presupuestoMaxEjecucionUSD} USD)`,
        );
      }
      const hallazgosUtiles =
        typeof resEjec.hallazgosUtiles === "number" && Number.isFinite(resEjec.hallazgosUtiles)
          ? Math.max(0, Math.floor(resEjec.hallazgosUtiles))
          : 0;
      const huellaActual = sha256(jsonCanonicoRutina({ resumen: resumenSaneado, alertas }));

      const silencio = opciones.desdeAprobacionBandeja
        ? { silenciar: false, notificarUsuario: true, motivo: "acción irreversible aprobada y ejecutada" }
        : evaluarSilencio({
            huellaActual,
            huellaAnterior: st.ultimaHuellaResultado,
            alertas,
            hallazgosUtiles,
            accionesRetenidas: tarjetasIds.length,
          });

      st.ultimaHuellaResultado = huellaActual;
      st.proximaEjecucion = new Date(proxIso);

      const estadoFinal: ResultadoCorridaRutina["estado"] =
        tarjetasIds.length > 0 ? "retenida-bandeja" : silencio.silenciar ? "silenciada" : "ejecutada";

      this.registrarDiario({
        corridaId,
        rutinaId: id,
        estado: estadoFinal,
        notificarUsuario: silencio.notificarUsuario,
        costeUSD: costeReal,
        huellaResultado: huellaActual,
        tarjetasBandejaIds: tarjetasIds,
        resumen: resumenSaneado,
      });

      return {
        corridaId,
        rutinaId: id,
        estado: estadoFinal,
        notificarUsuario: silencio.notificarUsuario,
        motivoSilencio: silencio.motivo,
        huellaResultado: huellaActual,
        costeUSD: costeReal,
        tarjetasBandejaIds: tarjetasIds,
        alertas,
        hallazgosUtiles,
        proximaEjecucionEn: proxIso,
      };
    } catch (err) {
      const msg = redactarSecretosEcosistema((err as Error)?.message ?? String(err));
      st.proximaEjecucion = new Date(proxIso);
      this.registrarDiario({
        corridaId,
        rutinaId: id,
        estado: "error",
        notificarUsuario: true,
        costeUSD: 0,
        tarjetasBandejaIds: [],
        error: msg,
      });
      return {
        corridaId,
        rutinaId: id,
        estado: "error",
        notificarUsuario: true,
        costeUSD: 0,
        tarjetasBandejaIds: [],
        alertas: [msg],
        hallazgosUtiles: 0,
        error: msg,
        proximaEjecucionEn: proxIso,
      };
    } finally {
      if (!reservaReconciliada) {
        st.gastoPorDia.set(dia, Math.max(0, (st.gastoPorDia.get(dia) ?? 0) - estimado));
        this.gastoGlobalPorDia.set(dia, Math.max(0, (this.gastoGlobalPorDia.get(dia) ?? 0) - estimado));
      }
      this.enEjecucion.delete(id);
    }
  }

  /** Ejecuta una rutina específica respetando concurrencia, presupuesto, puerta irreversible y Regla de Silencio. */
  async ejecutarRutina(id: string): Promise<ResultadoCorridaRutina> {
    const st = this.rutinas.get(id);
    if (!st) throw new Error(`rutina no encontrada: ${id}`);
    const ahora = this.ahora();
    const corridaId = `run-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const proxIso = proximaEjecucion(st.def.programacion, ahora).toISOString();

    if (!st.habilitada) {
      return {
        corridaId,
        rutinaId: id,
        estado: "deshabilitada",
        notificarUsuario: false,
        costeUSD: 0,
        tarjetasBandejaIds: [],
        alertas: [],
        hallazgosUtiles: 0,
        proximaEjecucionEn: proxIso,
      };
    }

    // 3. PUERTA FAIL-CLOSED PRE-EJECUCIÓN: si la rutina realiza una acción irreversible, JAMÁS se ejecuta sola
    if (st.def.accionIrreversible) {
      if (this.enEjecucion.has(id)) {
        return {
          corridaId,
          rutinaId: id,
          estado: "omitida-concurrencia",
          notificarUsuario: false,
          motivoSilencio: "corrida previa de la misma rutina aún en curso",
          costeUSD: 0,
          tarjetasBandejaIds: [],
          alertas: [],
          hallazgosUtiles: 0,
          proximaEjecucionEn: proxIso,
        };
      }
      const irr = st.def.accionIrreversible;
      const estimado = st.def.costeEstimadoEjecucionUSD ?? 0;
      const tarjeta = this.bandeja.crearTarjeta({
        estado: "te-necesita",
        titulo: `${st.def.nombre} (${irr.categoria})`,
        porque: irr.porque,
        origen: { tipo: "rutina", referenciaId: id },
        queToca: irr.queToca ?? [id],
        costeEstimadoUSD: estimado,
        riesgo: irr.riesgo ?? (irr.categoria === "borrado-destructivo" || irr.categoria === "dinero" ? "critico" : "alto"),
        irreversible: true,
        ttlMs: irr.ttlMs ?? TTL_ACCION_IRREVERSIBLE_DEFECTO_MS,
        // Al aprobar en bandeja, pasa SIEMPRE por lock de concurrencia + presupuesto + diario JSONL SHA-256
        ejecutarAlPermitir: async () => {
          const ahoraAprob = this.ahora();
          const proxAprob = proximaEjecucion(st.def.programacion, ahoraAprob).toISOString();
          const res = await this.ejecutarCuerpoGobernado(id, st, `${corridaId}-aprob`, ahoraAprob, proxAprob, {
            desdeAprobacionBandeja: true,
          });
          if (res.estado === "bloqueada-presupuesto" || res.estado === "error" || res.estado === "omitida-concurrencia") {
            throw new Error(res.error ?? res.motivoSilencio ?? `ejecución rechazada (${res.estado})`);
          }
          return res;
        },
      });
      st.proximaEjecucion = new Date(proxIso);
      this.registrarDiario({
        corridaId,
        rutinaId: id,
        estado: "retenida-bandeja",
        notificarUsuario: true,
        costeUSD: 0,
        tarjetasBandejaIds: [tarjeta.id],
      });
      return {
        corridaId,
        rutinaId: id,
        estado: "retenida-bandeja",
        notificarUsuario: true,
        motivoSilencio: `acción irreversible (${irr.categoria}) retenida en bandeja «Te necesita»`,
        costeUSD: 0,
        tarjetasBandejaIds: [tarjeta.id],
        alertas: [],
        hallazgosUtiles: 0,
        proximaEjecucionEn: proxIso,
      };
    }

    return this.ejecutarCuerpoGobernado(id, st, corridaId, ahora, proxIso);
  }

  /** Evalúa y dispara todas las rutinas habilitadas cuya `proximaEjecucion <= ahora`. */
  async pulsarPendientes(): Promise<readonly ResultadoCorridaRutina[]> {
    const ahoraMs = this.ahora().getTime();
    const vencidas: string[] = [];
    for (const [id, st] of this.rutinas.entries()) {
      if (st.habilitada && st.proximaEjecucion.getTime() <= ahoraMs) {
        vencidas.push(id);
      }
    }
    vencidas.sort();
    const resultados: ResultadoCorridaRutina[] = [];
    for (const id of vencidas) {
      resultados.push(await this.ejecutarRutina(id));
    }
    return resultados;
  }
}

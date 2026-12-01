// Ronda 27 (v3.27.0) — Almacén Cognitivo ACE Persistente de 4 Niveles (SQLite WAL + fallback JSON atómico).
// Inspirado en Stanford ACE + Letta/MemGPT + Mem0:
//  - Nivel 1 (Working Memory): contexto efímero del turno activo.
//  - Nivel 2 (Procedural / Skill Memory, tabla `reglas_ace`): reglas ACE verificadas y curadas.
//  - Nivel 3 (Episodic Memory, tabla `episodios_ace`): episodios recientes con poda FIFO automática (tope 500).
//  - Nivel 4 (Semantic Memory, tabla `hechos_semanticos`): hechos entidad-atributo-valor con resolución
//    de contradicciones estilo Mem0 (`activo = 0, sustituido_por = nuevoId`).
// Garantías fail-closed:
//  - Sanitización contra secretos (`redactarSecretosPuenteCasas`), ANSI, bidi/control y prompt-injection
//    antes de escribir en disco.
//  - Límites de tamaño estrictos (`<= 4096` chars de entrada, `<= 240` chars de estrategia).
//  - Rutas privadas saneadas a `~` (JAMÁS expone `/home/<usuario>` ni `os.homedir()`).
//  - Snapshots portables firmados con SHA-256 canónico verificado con `timingSafeEqual`.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync as NodeSqliteDatabaseSync } from "node:sqlite";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";
import type {
  DominioPlaybookAceV3,
  OrigenPlaybookAceV3,
  ReglaPlaybookAceV3,
} from "./tipos-playbook-ace.js";

export const VERSION_ALMACEN_ACE_V3 = "3.29.0" as const;
export const FORMATO_SNAPSHOT_ACE_V1 = "esme-ace-cognitivo-v1" as const;
export const MAX_EPISODIOS_ACE = 500;
export const MAX_REGLAS_ALMACEN_ACE = 48;
export const MAX_HECHOS_ACTIVOS_ACE = 500;
export const MAX_CHARS_ENTRADA_ALMACEN_ACE = 4096;
export const MAX_CHARS_ESTRATEGIA_ALMACEN_ACE = 240;

export type MotorPersistenciaAceV3 = "sqlite-wal" | "json-atomico" | "memoria";

export interface EpisodioAceV3 {
  readonly id: string;
  readonly pregunta: string;
  readonly dominio: DominioPlaybookAceV3;
  readonly exito: boolean;
  readonly autorreparado: boolean;
  readonly intentos: number;
  readonly costeUsd: number;
  readonly ahorroPct: number;
  readonly duracionMs: number;
  readonly reciboSha256: string;
  readonly creadoEn: string;
}

export interface EntradaEpisodioAceV3 {
  readonly id?: string;
  readonly pregunta: string;
  readonly dominio?: DominioPlaybookAceV3;
  readonly exito: boolean;
  readonly autorreparado?: boolean;
  readonly intentos?: number;
  readonly costeUsd?: number;
  readonly ahorroPct?: number;
  readonly duracionMs?: number;
  readonly reciboSha256?: string;
  readonly creadoEn?: string;
}

export interface ResultadoGuardarReglaAceV3 {
  readonly ok: boolean;
  readonly regla?: ReglaPlaybookAceV3;
  readonly motivo?: string;
}

export interface ResultadoRegistrarEpisodioAceV3 {
  readonly ok: boolean;
  readonly episodio?: EpisodioAceV3;
  readonly motivo?: string;
}

export interface HechoSemanticoAceV3 {
  readonly id: string;
  readonly entidad: string;
  readonly atributo: string;
  readonly valor: string;
  readonly confianza: number;
  readonly origen: string;
  readonly activo: boolean;
  readonly sustituidoPor: string | null;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
}

export interface EntradaHechoSemanticoAceV3 {
  readonly entidad: string;
  readonly atributo: string;
  readonly valor: string;
  readonly confianza?: number;
  readonly origen?: string;
}

export interface ResultadoUpsertHechoSemanticoV3 {
  readonly ok: boolean;
  readonly accion: "insertado" | "actualizado-sin-cambio" | "contradiccion-resuelta" | "rechazado";
  readonly hecho?: HechoSemanticoAceV3;
  readonly hechoSustituido?: HechoSemanticoAceV3;
  readonly motivo?: string;
}

export interface TotalesCognitivosAceV3 {
  readonly reglasProcedimentales: number;
  readonly curadasAutomaticamente: number;
  readonly episodiosRegistrados: number;
  readonly tasaExitoEpisodicaPct: number;
  readonly hechosActivos: number;
  readonly contradiccionesResueltas: number;
}

export interface ResumenCognitivoAceV3 {
  readonly ok: true;
  readonly version: typeof VERSION_ALMACEN_ACE_V3;
  readonly motorPersistencia: MotorPersistenciaAceV3;
  readonly rutaPersistida: string | null;
  readonly totales: TotalesCognitivosAceV3;
  readonly episodiosRecientes: readonly EpisodioAceV3[];
  readonly hechosActivos: readonly HechoSemanticoAceV3[];
  readonly reglasTop: readonly ReglaPlaybookAceV3[];
  readonly actualizadoEn: string;
}

export interface DatosSnapshotPortableAceV1 {
  readonly reglas: readonly ReglaPlaybookAceV3[];
  readonly episodios: readonly EpisodioAceV3[];
  readonly hechos: readonly HechoSemanticoAceV3[];
}

export interface SnapshotPortableAceV1 {
  readonly version: typeof VERSION_ALMACEN_ACE_V3;
  readonly formato: typeof FORMATO_SNAPSHOT_ACE_V1;
  readonly exportadoEn: string;
  readonly datos: DatosSnapshotPortableAceV1;
  readonly sha256: string;
}

export interface ResultadoImportarSnapshotAceV3 {
  readonly ok: boolean;
  readonly reglasImportadas: number;
  readonly episodiosImportados: number;
  readonly hechosImportados: number;
  readonly rechazados: number;
  readonly motivo?: string;
}

export interface OpcionesAlmacenCognitivoAceV3 {
  readonly rutaArchivo?: string;
  readonly ahora?: () => Date;
  readonly forzarMotor?: MotorPersistenciaAceV3;
  readonly maxEpisodios?: number;
}

export interface AlmacenCognitivoAceV3 {
  readonly motorPersistencia: MotorPersistenciaAceV3;
  readonly rutaPersistida: string | null;
  readonly cargarReglas: () => readonly ReglaPlaybookAceV3[];
  readonly guardarRegla: (regla: ReglaPlaybookAceV3) => ResultadoGuardarReglaAceV3;
  readonly eliminarRegla: (id: string) => boolean;
  readonly registrarEpisodio: (ep: EntradaEpisodioAceV3) => ResultadoRegistrarEpisodioAceV3;
  readonly listarEpisodiosRecientes: (limite?: number) => readonly EpisodioAceV3[];
  readonly upsertHechoSemantico: (entrada: EntradaHechoSemanticoAceV3) => ResultadoUpsertHechoSemanticoV3;
  readonly buscarHechosSemanticos: (consulta: string, limite?: number) => readonly HechoSemanticoAceV3[];
  readonly listarHechosSemanticos: (opciones?: {
    readonly incluirInactivos?: boolean;
    readonly limite?: number;
  }) => readonly HechoSemanticoAceV3[];
  readonly obtenerResumenCognitivo: () => ResumenCognitivoAceV3;
  readonly exportarSnapshotPortable: () => SnapshotPortableAceV1;
  readonly importarSnapshotPortable: (snapshot: unknown) => ResultadoImportarSnapshotAceV3;
  readonly cerrar: () => void;
}

const DOMINIOS_VALIDOS = new Set<DominioPlaybookAceV3>([
  "finanzas",
  "codigo",
  "sql",
  "seguridad",
  "investigacion",
  "general",
]);

const ORIGENES_REGLA_VALIDOS = new Set<OrigenPlaybookAceV3>([
  "semilla-verificada",
  "curada-por-autorreparacion",
  "curada-por-benchmark",
]);

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const RE_CONTROLES_Y_BIDI = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const RE_MARCA_SECRETO = /\[(?:SECRETO|TOKEN|CRED)_REDACTAD[OA]\]|\[REDACTADO\]/i;
const RE_SECRETOS_ADICIONALES_ACE: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
];
const RE_ID_SEGURO = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,95}$/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;

const STOP_WORDS_BUSQUEDA_HECHOS = new Set([
  "para", "como", "pero", "este", "esta", "esto", "sobre", "desde", "hasta", "entre",
  "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "with", "from", "that",
  "this", "have", "will", "your", "into", "about",
]);

type DatabaseSyncConstructor = new (
  location: string,
  options?: { open?: boolean; readOnly?: boolean },
) => NodeSqliteDatabaseSync;

function cargarConstructorSqliteNativo(): DatabaseSyncConstructor | null {
  try {
    const req = createRequire(import.meta.url);
    const mod = req("node:sqlite") as { DatabaseSync?: DatabaseSyncConstructor };
    if (typeof mod?.DatabaseSync === "function") {
      return mod.DatabaseSync;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sanea una ruta privada reemplazando el directorio home del host o `/home/<usuario>` por `~`.
 * JAMÁS expone `/home/<usuario>` ni `/Users/<usuario>`.
 */
export function sanearRutaPrivadaAce(ruta: string | null | undefined): string | null {
  if (!ruta || typeof ruta !== "string") return null;
  const limpia = ruta.replace(RE_ANSI, "").replace(RE_CONTROLES_Y_BIDI, "").trim();
  if (!limpia || limpia === ":memory:") return null;
  const home = os.homedir();
  let resultado = limpia;
  if (home && home.length >= 2 && (resultado === home || resultado.startsWith(`${home}${path.sep}`))) {
    resultado = `~${resultado.slice(home.length)}`;
  }
  resultado = resultado.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
  resultado = resultado.replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, "~");
  return resultado;
}

function sanearRutasPrivadasEnTexto(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4 && out.includes(home)) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/g, "~");
  return out;
}

function normalizarClaveCanonica(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizarTextoBuscable(texto: string): string[] {
  const norm = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const crudos = norm.match(/[a-z0-9]{2,}/g) ?? [];
  const salida: string[] = [];
  for (const tok of crudos) {
    if (!STOP_WORDS_BUSQUEDA_HECHOS.has(tok)) {
      salida.push(tok);
    }
  }
  return salida;
}

function calcularWilson95Local(exitos: number, fallos: number): number {
  const total = exitos + fallos;
  if (total <= 0) return 0.5;
  const z = 1.96;
  const p = Math.max(0, Math.min(1, exitos / total));
  const denom = 1 + (z * z) / total;
  const centro = p + (z * z) / (2 * total);
  const margen = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return Math.max(0, Math.min(1, (centro - margen) / denom));
}

function validarYSanearTextoFailClosed(
  valorCrudo: unknown,
  opciones: {
    readonly campo: string;
    readonly maxEntrada?: number;
    readonly maxSalida: number;
    readonly minSalida: number;
  },
): { readonly ok: true; readonly texto: string } | { readonly ok: false; readonly motivo: string } {
  if (typeof valorCrudo !== "string") {
    return { ok: false, motivo: `Campo '${opciones.campo}' debe ser una cadena válida.` };
  }
  const maxEntrada = opciones.maxEntrada ?? MAX_CHARS_ENTRADA_ALMACEN_ACE;
  if (valorCrudo.length > maxEntrada) {
    return {
      ok: false,
      motivo: `Campo '${opciones.campo}' excede el límite máximo permitido (${maxEntrada} chars).`,
    };
  }

  const sinAnsi = valorCrudo.replace(RE_ANSI, "").replace(RE_CONTROLES_Y_BIDI, " ");

  // 1. Detección fail-closed de secretos antes de escribir en SQLite/disco
  const sinSecretos = redactarSecretosPuenteCasas(sinAnsi);
  if (sinSecretos !== sinAnsi || RE_MARCA_SECRETO.test(sinSecretos)) {
    return {
      ok: false,
      motivo: `Campo '${opciones.campo}' rechazado fail-closed por contener credenciales o secretos.`,
    };
  }
  for (const re of RE_SECRETOS_ADICIONALES_ACE) {
    re.lastIndex = 0;
    if (re.test(sinAnsi)) {
      return {
        ok: false,
        motivo: `Campo '${opciones.campo}' rechazado fail-closed por patrón de credencial o secreto.`,
      };
    }
  }

  // 2. Detección fail-closed de prompt-injection
  const saneado = sanearTextoEvidenciaWeb(sinAnsi);
  if (saneado.inyeccionesNeutralizadas > 0) {
    return {
      ok: false,
      motivo: `Campo '${opciones.campo}' rechazado fail-closed por contener inyección de instrucciones.`,
    };
  }
  if (RE_MARCA_SECRETO.test(saneado.texto)) {
    return {
      ok: false,
      motivo: `Campo '${opciones.campo}' rechazado fail-closed por credencial incrustada.`,
    };
  }

  // 3. Sanitización de rutas privadas (/home/<usuario> -> ~) y recorte estricto
  const limpio = sanearRutasPrivadasEnTexto(saneado.texto)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, opciones.maxSalida)
    .trim();

  if (limpio.length < opciones.minSalida) {
    return {
      ok: false,
      motivo: `Campo '${opciones.campo}' es demasiado corto o vacío tras sanitizar (mínimo ${opciones.minSalida}).`,
    };
  }

  return { ok: true, texto: limpio };
}

function esObjetoPlanoSeguro(valor: unknown): valor is Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return false;
  if (Object.getOwnPropertySymbols(valor).length > 0) return false;
  const nombres = Object.getOwnPropertyNames(valor);
  for (const k of nombres) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

function normalizarFechaIso(valor: unknown, defectoIso: string): string {
  if (typeof valor !== "string" || valor.trim().length < 10) return defectoIso;
  const ts = Date.parse(valor);
  return Number.isFinite(ts) ? new Date(ts).toISOString() : defectoIso;
}

function normalizarEntero(valor: unknown, defecto: number, min: number, max: number): number {
  const n = typeof valor === "number" && Number.isFinite(valor) ? Math.floor(valor) : defecto;
  return Math.max(min, Math.min(max, n));
}

function normalizarFlotante(
  valor: unknown,
  defecto: number,
  min: number,
  max: number,
  decimales: number,
): number {
  const n = typeof valor === "number" && Number.isFinite(valor) ? valor : defecto;
  const acotado = Math.max(min, Math.min(max, n));
  const factor = 10 ** decimales;
  return Math.round(acotado * factor) / factor;
}

function serializarJsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => serializarJsonCanonico(item)).join(",")}]`;
  }
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj).sort();
  const partes: string[] = [];
  for (const k of claves) {
    const v = obj[k];
    if (v === undefined) continue;
    partes.push(`${JSON.stringify(k)}:${serializarJsonCanonico(v)}`);
  }
  return `{${partes.join(",")}}`;
}

function calcularSha256Snapshot(payload: {
  readonly version: typeof VERSION_ALMACEN_ACE_V3;
  readonly formato: typeof FORMATO_SNAPSHOT_ACE_V1;
  readonly exportadoEn: string;
  readonly datos: DatosSnapshotPortableAceV1;
}): string {
  return createHash("sha256").update(serializarJsonCanonico(payload)).digest("hex");
}

function validarYNormalizarRegla(
  cruda: unknown,
  ahoraIso: string,
): { readonly ok: true; readonly regla: ReglaPlaybookAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(cruda)) {
    return { ok: false, motivo: "Regla ACE inválida (no es un objeto seguro)." };
  }
  const id = typeof cruda.id === "string" ? cruda.id.trim() : "";
  if (!RE_ID_SEGURO.test(id)) {
    return { ok: false, motivo: "Identificador de regla ACE inválido." };
  }
  const dominio = cruda.dominio as DominioPlaybookAceV3;
  if (!DOMINIOS_VALIDOS.has(dominio)) {
    return { ok: false, motivo: "Dominio de regla ACE inválido." };
  }
  const origen = cruda.origen as OrigenPlaybookAceV3;
  if (!ORIGENES_REGLA_VALIDOS.has(origen)) {
    return { ok: false, motivo: "Origen de regla ACE inválido." };
  }
  const est = validarYSanearTextoFailClosed(cruda.estrategia, {
    campo: "estrategia",
    maxEntrada: MAX_CHARS_ENTRADA_ALMACEN_ACE,
    maxSalida: MAX_CHARS_ESTRATEGIA_ALMACEN_ACE,
    minSalida: 12,
  });
  if (!est.ok) return est;

  return {
    ok: true,
    regla: {
      id,
      dominio,
      estrategia: est.texto,
      origen,
      exitos: normalizarEntero(cruda.exitos, 1, 0, 1_000_000),
      fallos: normalizarEntero(cruda.fallos, 0, 0, 1_000_000),
      creadaEn: normalizarFechaIso(cruda.creadaEn, ahoraIso),
      ultimoUsoEn: normalizarFechaIso(cruda.ultimoUsoEn, ahoraIso),
    },
  };
}

function validarYNormalizarEpisodio(
  crudo: unknown,
  ahoraIso: string,
  secuencia: number,
): { readonly ok: true; readonly episodio: EpisodioAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(crudo)) {
    return { ok: false, motivo: "Episodio ACE inválido (no es un objeto seguro)." };
  }
  const domRaw = crudo.dominio === undefined ? "general" : crudo.dominio;
  if (typeof domRaw !== "string" || !DOMINIOS_VALIDOS.has(domRaw as DominioPlaybookAceV3)) {
    return { ok: false, motivo: "Dominio de episodio ACE inválido." };
  }
  const dominio = domRaw as DominioPlaybookAceV3;

  const preg = validarYSanearTextoFailClosed(crudo.pregunta, {
    campo: "pregunta",
    maxEntrada: MAX_CHARS_ENTRADA_ALMACEN_ACE,
    maxSalida: 320,
    minSalida: 2,
  });
  if (!preg.ok) return preg;

  const creadoEn = normalizarFechaIso(crudo.creadoEn, ahoraIso);
  let id: string;
  if (typeof crudo.id === "string" && crudo.id.trim().length > 0) {
    id = crudo.id.trim();
    if (!RE_ID_SEGURO.test(id)) {
      return { ok: false, motivo: "Identificador de episodio ACE inválido." };
    }
  } else {
    const sufijo = createHash("sha256")
      .update(`${dominio}:${preg.texto}:${creadoEn}:${secuencia}`)
      .digest("hex")
      .slice(0, 12);
    id = `ep-${sufijo}`;
  }

  const exito = Boolean(crudo.exito);
  const autorreparado = Boolean(crudo.autorreparado);
  const intentos = normalizarEntero(crudo.intentos, 1, 1, 50);
  const costeUsd = normalizarFlotante(crudo.costeUsd, 0, 0, 10_000, 6);
  const ahorroPct = normalizarFlotante(crudo.ahorroPct, 0, 0, 100, 1);
  const duracionMs = normalizarEntero(crudo.duracionMs, 0, 0, 3_600_000);

  let reciboSha256: string;
  if (typeof crudo.reciboSha256 === "string" && /^[a-f0-9]{16,64}$/i.test(crudo.reciboSha256.trim())) {
    reciboSha256 = crudo.reciboSha256.trim().toLowerCase();
  } else {
    reciboSha256 = createHash("sha256")
      .update(`${id}|${dominio}|${preg.texto}|${exito}|${intentos}|${costeUsd}|${creadoEn}`)
      .digest("hex");
  }

  return {
    ok: true,
    episodio: {
      id,
      pregunta: preg.texto,
      dominio,
      exito,
      autorreparado,
      intentos,
      costeUsd,
      ahorroPct,
      duracionMs,
      reciboSha256,
      creadoEn,
    },
  };
}

function validarYNormalizarHechoCompleto(
  crudo: unknown,
  ahoraIso: string,
): { readonly ok: true; readonly hecho: HechoSemanticoAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(crudo)) {
    return { ok: false, motivo: "Hecho semántico inválido (no es un objeto seguro)." };
  }
  const id = typeof crudo.id === "string" ? crudo.id.trim() : "";
  if (!RE_ID_SEGURO.test(id)) {
    return { ok: false, motivo: "Identificador de hecho semántico inválido." };
  }
  const ent = validarYSanearTextoFailClosed(crudo.entidad, {
    campo: "entidad",
    maxSalida: 120,
    minSalida: 1,
  });
  if (!ent.ok) return ent;

  const atr = validarYSanearTextoFailClosed(crudo.atributo, {
    campo: "atributo",
    maxSalida: 120,
    minSalida: 1,
  });
  if (!atr.ok) return atr;

  const val = validarYSanearTextoFailClosed(crudo.valor, {
    campo: "valor",
    maxSalida: 240,
    minSalida: 1,
  });
  if (!val.ok) return val;

  const org = validarYSanearTextoFailClosed(
    typeof crudo.origen === "string" && crudo.origen.trim().length > 0 ? crudo.origen : "snapshot-importado",
    { campo: "origen", maxSalida: 120, minSalida: 1 },
  );
  if (!org.ok) return org;

  let sustituidoPor: string | null = null;
  if (crudo.sustituidoPor !== null && crudo.sustituidoPor !== undefined) {
    if (typeof crudo.sustituidoPor !== "string" || !RE_ID_SEGURO.test(crudo.sustituidoPor.trim())) {
      return { ok: false, motivo: "Referencia sustituidoPor inválida en hecho semántico." };
    }
    sustituidoPor = crudo.sustituidoPor.trim();
  }

  return {
    ok: true,
    hecho: {
      id,
      entidad: ent.texto,
      atributo: atr.texto,
      valor: val.texto,
      confianza: normalizarFlotante(crudo.confianza, 0.85, 0, 1, 3),
      origen: org.texto,
      activo: Boolean(crudo.activo),
      sustituidoPor,
      creadoEn: normalizarFechaIso(crudo.creadoEn, ahoraIso),
      actualizadoEn: normalizarFechaIso(crudo.actualizadoEn, ahoraIso),
    },
  };
}

interface EstadoJsonInterno {
  reglas: ReglaPlaybookAceV3[];
  episodios: EpisodioAceV3[];
  hechos: HechoSemanticoAceV3[];
}

function escribirArchivoJsonAtomico(rutaArchivo: string, estado: EstadoJsonInterno): void {
  const dir = path.dirname(rutaArchivo);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rutaTmp = `${rutaArchivo}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const contenido = JSON.stringify(
    {
      version: VERSION_ALMACEN_ACE_V3,
      formato: FORMATO_SNAPSHOT_ACE_V1,
      datos: estado,
    },
    null,
    2,
  );
  writeFileSync(rutaTmp, contenido, { encoding: "utf8", mode: 0o600 });
  renameSync(rutaTmp, rutaArchivo);
}

function inicializarEsquemaSqlite(db: NodeSqliteDatabaseSync, usarWal: boolean): void {
  if (usarWal) {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
    db.exec("PRAGMA busy_timeout = 3000;");
  }
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS reglas_ace (
      id TEXT PRIMARY KEY,
      dominio TEXT NOT NULL,
      estrategia TEXT NOT NULL,
      origen TEXT NOT NULL,
      exitos INTEGER NOT NULL DEFAULT 1,
      fallos INTEGER NOT NULL DEFAULT 0,
      creada_en TEXT NOT NULL,
      ultimo_uso_en TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reglas_ace_dominio ON reglas_ace(dominio);
    CREATE INDEX IF NOT EXISTS idx_reglas_ace_ultimo_uso ON reglas_ace(ultimo_uso_en DESC);

    CREATE TABLE IF NOT EXISTS episodios_ace (
      id TEXT PRIMARY KEY,
      pregunta TEXT NOT NULL,
      dominio TEXT NOT NULL,
      exito INTEGER NOT NULL,
      autorreparado INTEGER NOT NULL,
      intentos INTEGER NOT NULL,
      coste_usd REAL NOT NULL,
      ahorro_pct REAL NOT NULL,
      duracion_ms INTEGER NOT NULL,
      recibo_sha256 TEXT NOT NULL,
      creado_en TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_episodios_ace_creado ON episodios_ace(creado_en DESC);

    CREATE TABLE IF NOT EXISTS hechos_semanticos (
      id TEXT PRIMARY KEY,
      entidad TEXT NOT NULL,
      atributo TEXT NOT NULL,
      valor TEXT NOT NULL,
      confianza REAL NOT NULL DEFAULT 0.85,
      origen TEXT NOT NULL,
      activo INTEGER NOT NULL DEFAULT 1,
      sustituido_por TEXT,
      creado_en TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hechos_entidad_atributo ON hechos_semanticos(entidad, atributo, activo);
  `);
}

function mapearFilaRegla(row: Record<string, unknown>): ReglaPlaybookAceV3 {
  const dom = String(row.dominio ?? "general") as DominioPlaybookAceV3;
  const orig = String(row.origen ?? "curada-por-benchmark") as OrigenPlaybookAceV3;
  return {
    id: String(row.id ?? ""),
    dominio: DOMINIOS_VALIDOS.has(dom) ? dom : "general",
    estrategia: sanearRutasPrivadasEnTexto(String(row.estrategia ?? "")).slice(
      0,
      MAX_CHARS_ESTRATEGIA_ALMACEN_ACE,
    ),
    origen: ORIGENES_REGLA_VALIDOS.has(orig) ? orig : "curada-por-benchmark",
    exitos: Number(row.exitos ?? 0) || 0,
    fallos: Number(row.fallos ?? 0) || 0,
    creadaEn: String(row.creada_en ?? ""),
    ultimoUsoEn: String(row.ultimo_uso_en ?? ""),
  };
}

function mapearFilaEpisodio(row: Record<string, unknown>): EpisodioAceV3 {
  const dom = String(row.dominio ?? "general") as DominioPlaybookAceV3;
  return {
    id: String(row.id ?? ""),
    pregunta: sanearRutasPrivadasEnTexto(String(row.pregunta ?? "")),
    dominio: DOMINIOS_VALIDOS.has(dom) ? dom : "general",
    exito: Number(row.exito ?? 0) === 1,
    autorreparado: Number(row.autorreparado ?? 0) === 1,
    intentos: Number(row.intentos ?? 1) || 1,
    costeUsd: Number(row.coste_usd ?? 0) || 0,
    ahorroPct: Number(row.ahorro_pct ?? 0) || 0,
    duracionMs: Number(row.duracion_ms ?? 0) || 0,
    reciboSha256: String(row.recibo_sha256 ?? ""),
    creadoEn: String(row.creado_en ?? ""),
  };
}

function mapearFilaHecho(row: Record<string, unknown>): HechoSemanticoAceV3 {
  return {
    id: String(row.id ?? ""),
    entidad: sanearRutasPrivadasEnTexto(String(row.entidad ?? "")),
    atributo: sanearRutasPrivadasEnTexto(String(row.atributo ?? "")),
    valor: sanearRutasPrivadasEnTexto(String(row.valor ?? "")),
    confianza: Number(row.confianza ?? 0.85) || 0,
    origen: sanearRutasPrivadasEnTexto(String(row.origen ?? "")),
    activo: Number(row.activo ?? 0) === 1,
    sustituidoPor: row.sustituido_por === null || row.sustituido_por === undefined ? null : String(row.sustituido_por),
    creadoEn: String(row.creado_en ?? ""),
    actualizadoEn: String(row.actualizado_en ?? ""),
  };
}

function ordenarReglasTop(reglas: readonly ReglaPlaybookAceV3[], limite: number): readonly ReglaPlaybookAceV3[] {
  return [...reglas]
    .sort((a, b) => {
      const wa = calcularWilson95Local(a.exitos, a.fallos);
      const wb = calcularWilson95Local(b.exitos, b.fallos);
      if (wb !== wa) return wb - wa;
      if (b.exitos !== a.exitos) return b.exitos - a.exitos;
      return (Date.parse(b.ultimoUsoEn) || 0) - (Date.parse(a.ultimoUsoEn) || 0);
    })
    .slice(0, limite);
}

/**
 * Crea un Almacén Cognitivo ACE Persistente de 4 niveles respaldado por SQLite WAL nativo (`node:sqlite`),
 * con fallback limpio a archivo JSON atómico (`.tmp` + `renameSync`) o memoria efímera.
 */
export function crearAlmacenCognitivoAce(
  opciones: OpcionesAlmacenCognitivoAceV3 = {},
): AlmacenCognitivoAceV3 {
  const ahora: () => Date = opciones.ahora ?? (() => new Date());
  const maxEpisodios = normalizarEntero(opciones.maxEpisodios, MAX_EPISODIOS_ACE, 1, MAX_EPISODIOS_ACE);
  const rutaCruda = typeof opciones.rutaArchivo === "string" ? opciones.rutaArchivo.trim() : "";

  if (rutaCruda.includes("\0")) {
    throw new Error("Ruta inválida para Almacén Cognitivo ACE (contiene byte nulo).");
  }

  const esArchivoReal =
    rutaCruda.length > 0 && rutaCruda !== ":memory:" && opciones.forzarMotor !== "memoria";
  const rutaResuelta = esArchivoReal ? path.resolve(rutaCruda) : null;

  if (rutaResuelta) {
    const rutasProtegidas = [
      path.resolve(os.homedir(), "Daimon/data/mente_v2"),
      path.resolve(os.homedir(), ".ssh"),
      path.resolve(os.homedir(), "rea"),
      path.resolve(os.homedir(), ".config/Esme/mente"),
    ];
    const esRutaProtegida = (candidata: string): boolean => {
      const norm = path.resolve(candidata);
      if (/(?:^|\/)(?:mente_v2|\.ssh)(?:\/|$)/.test(norm)) return true;
      return rutasProtegidas.some((p) => norm === p || norm.startsWith(`${p}${path.sep}`));
    };
    const verificarNoSymlink = (objetivo: string, permitirDir: boolean): void => {
      try {
        const st = lstatSync(objetivo);
        if (st.isSymbolicLink() || (!permitirDir && st.isDirectory())) {
          throw new Error("Ruta de Almacén Cognitivo ACE rechazada fail-closed (symlink o directorio).");
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
          throw err;
        }
      }
    };

    if (esRutaProtegida(rutaResuelta)) {
      throw new Error("Ruta de Almacén Cognitivo ACE rechazada fail-closed (directorio protegido).");
    }

    // Bloquear symlinks (incluidos dangling symlinks) en el archivo destino y sidecars WAL/SHM
    verificarNoSymlink(rutaResuelta, false);
    verificarNoSymlink(`${rutaResuelta}-wal`, false);
    verificarNoSymlink(`${rutaResuelta}-shm`, false);

    // Recorrer ancestros existentes hacia arriba bloqueando directorios symlink y destinos protegidos
    const tmpBase = path.resolve(os.tmpdir());
    let actual = path.dirname(rutaResuelta);
    const ancestrosVistos = new Set<string>();
    while (actual && !ancestrosVistos.has(actual)) {
      ancestrosVistos.add(actual);
      if (esRutaProtegida(actual)) {
        throw new Error("Ruta de Almacén Cognitivo ACE rechazada fail-closed (directorio protegido).");
      }
      const esRaizOSistema = actual === path.parse(actual).root || actual === tmpBase;
      if (!esRaizOSistema) {
        verificarNoSymlink(actual, true);
      }
      if (existsSync(actual)) {
        const real = realpathSync(actual);
        if (esRutaProtegida(real)) {
          throw new Error("Ruta de Almacén Cognitivo ACE rechazada fail-closed (realpath protegido).");
        }
      }
      const padre = path.dirname(actual);
      if (padre === actual) break;
      actual = padre;
    }

    mkdirSync(path.dirname(rutaResuelta), { recursive: true, mode: 0o700 });
  }

  const DatabaseSyncCtor =
    opciones.forzarMotor === "json-atomico" ? null : cargarConstructorSqliteNativo();

  let db: NodeSqliteDatabaseSync | null = null;
  let motorPersistencia: MotorPersistenciaAceV3;
  let estadoJson: EstadoJsonInterno = { reglas: [], episodios: [], hechos: [] };
  let cerrado = false;
  let contadorSecuencia = 0;

  if (rutaResuelta) {
    if (DatabaseSyncCtor && opciones.forzarMotor !== "json-atomico") {
      try {
        db = new DatabaseSyncCtor(rutaResuelta);
        inicializarEsquemaSqlite(db, true);
        motorPersistencia = "sqlite-wal";
      } catch {
        db = null;
        motorPersistencia = "json-atomico";
      }
    } else {
      motorPersistencia = "json-atomico";
    }
  } else {
    if (DatabaseSyncCtor && opciones.forzarMotor !== "json-atomico") {
      db = new DatabaseSyncCtor(":memory:");
      inicializarEsquemaSqlite(db, false);
    }
    motorPersistencia = "memoria";
  }

  if (motorPersistencia === "json-atomico" && rutaResuelta && existsSync(rutaResuelta)) {
    try {
      const texto = readFileSync(rutaResuelta, "utf8");
      const parsed = JSON.parse(texto) as unknown;
      if (esObjetoPlanoSeguro(parsed) && esObjetoPlanoSeguro(parsed.datos)) {
        const datos = parsed.datos;
        const ahoraIso = ahora().toISOString();
        if (Array.isArray(datos.reglas)) {
          for (const item of datos.reglas.slice(0, MAX_REGLAS_ALMACEN_ACE)) {
            const v = validarYNormalizarRegla(item, ahoraIso);
            if (v.ok) estadoJson.reglas.push(v.regla);
          }
        }
        if (Array.isArray(datos.episodios)) {
          for (const item of datos.episodios.slice(0, maxEpisodios)) {
            const v = validarYNormalizarEpisodio(item, ahoraIso, ++contadorSecuencia);
            if (v.ok) estadoJson.episodios.push(v.episodio);
          }
        }
        if (Array.isArray(datos.hechos)) {
          for (const item of datos.hechos.slice(0, MAX_HECHOS_ACTIVOS_ACE * 4)) {
            const v = validarYNormalizarHechoCompleto(item, ahoraIso);
            if (v.ok) estadoJson.hechos.push(v.hecho);
          }
        }
      }
    } catch {
      // Archivo vacío o corrupto: arranca limpio fail-closed sin propagar datos inválidos
      estadoJson = { reglas: [], episodios: [], hechos: [] };
    }
  }

  const rutaPersistida = rutaResuelta ? sanearRutaPrivadaAce(rutaResuelta) : null;

  const persistirJsonSiAplica = (): void => {
    if (motorPersistencia === "json-atomico" && rutaResuelta) {
      escribirArchivoJsonAtomico(rutaResuelta, estadoJson);
    }
  };

  const verificarAbierto = (): void => {
    if (cerrado) {
      throw new Error("El Almacén Cognitivo ACE ya fue cerrado.");
    }
  };

  const cargarReglas = (): readonly ReglaPlaybookAceV3[] => {
    verificarAbierto();
    if (db) {
      const filas = db
        .prepare(
          `SELECT id, dominio, estrategia, origen, exitos, fallos, creada_en, ultimo_uso_en
           FROM reglas_ace
           ORDER BY CASE WHEN origen = 'semilla-verificada' THEN 0 ELSE 1 END, ultimo_uso_en DESC, rowid ASC`,
        )
        .all() as Record<string, unknown>[];
      return filas.map(mapearFilaRegla);
    }
    return estadoJson.reglas.map((r) => ({ ...r }));
  };

  const guardarRegla = (regla: ReglaPlaybookAceV3): ResultadoGuardarReglaAceV3 => {
    verificarAbierto();
    const validada = validarYNormalizarRegla(regla, ahora().toISOString());
    if (!validada.ok) {
      return { ok: false, motivo: validada.motivo };
    }
    const r = validada.regla;
    if (db) {
      db.prepare(
        `INSERT INTO reglas_ace (id, dominio, estrategia, origen, exitos, fallos, creada_en, ultimo_uso_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           dominio = excluded.dominio,
           estrategia = excluded.estrategia,
           origen = excluded.origen,
           exitos = excluded.exitos,
           fallos = excluded.fallos,
           creada_en = excluded.creada_en,
           ultimo_uso_en = excluded.ultimo_uso_en`,
      ).run(r.id, r.dominio, r.estrategia, r.origen, r.exitos, r.fallos, r.creadaEn, r.ultimoUsoEn);
      return { ok: true, regla: r };
    }

    const idx = estadoJson.reglas.findIndex((item) => item.id === r.id);
    if (idx >= 0) {
      estadoJson.reglas[idx] = r;
    } else {
      estadoJson.reglas.push(r);
    }
    persistirJsonSiAplica();
    return { ok: true, regla: r };
  };

  const eliminarRegla = (id: string): boolean => {
    verificarAbierto();
    if (typeof id !== "string" || !RE_ID_SEGURO.test(id.trim())) return false;
    const idLimpio = id.trim();
    if (db) {
      const res = db.prepare("DELETE FROM reglas_ace WHERE id = ?").run(idLimpio);
      return Number(res.changes ?? 0) > 0;
    }
    const antes = estadoJson.reglas.length;
    estadoJson.reglas = estadoJson.reglas.filter((r) => r.id !== idLimpio);
    const eliminado = estadoJson.reglas.length < antes;
    if (eliminado) persistirJsonSiAplica();
    return eliminado;
  };

  const podarEpisodiosFifo = (): void => {
    if (db) {
      db.prepare(
        `DELETE FROM episodios_ace
         WHERE rowid NOT IN (
           SELECT rowid FROM episodios_ace
           ORDER BY creado_en DESC, rowid DESC
           LIMIT ?
         )`,
      ).run(maxEpisodios);
      return;
    }
    if (estadoJson.episodios.length > maxEpisodios) {
      estadoJson.episodios = estadoJson.episodios.slice(-maxEpisodios);
    }
  };

  const registrarEpisodio = (ep: EntradaEpisodioAceV3): ResultadoRegistrarEpisodioAceV3 => {
    verificarAbierto();
    const validado = validarYNormalizarEpisodio(ep, ahora().toISOString(), ++contadorSecuencia);
    if (!validado.ok) {
      return { ok: false, motivo: validado.motivo };
    }
    const item = validado.episodio;

    if (db) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(
          `INSERT INTO episodios_ace
             (id, pregunta, dominio, exito, autorreparado, intentos, coste_usd, ahorro_pct, duracion_ms, recibo_sha256, creado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             pregunta = excluded.pregunta,
             dominio = excluded.dominio,
             exito = excluded.exito,
             autorreparado = excluded.autorreparado,
             intentos = excluded.intentos,
             coste_usd = excluded.coste_usd,
             ahorro_pct = excluded.ahorro_pct,
             duracion_ms = excluded.duracion_ms,
             recibo_sha256 = excluded.recibo_sha256,
             creado_en = excluded.creado_en`,
        ).run(
          item.id,
          item.pregunta,
          item.dominio,
          item.exito ? 1 : 0,
          item.autorreparado ? 1 : 0,
          item.intentos,
          item.costeUsd,
          item.ahorroPct,
          item.duracionMs,
          item.reciboSha256,
          item.creadoEn,
        );
        podarEpisodiosFifo();
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
      return { ok: true, episodio: item };
    }

    const idx = estadoJson.episodios.findIndex((e) => e.id === item.id);
    if (idx >= 0) {
      estadoJson.episodios.splice(idx, 1);
    }
    estadoJson.episodios.push(item);
    podarEpisodiosFifo();
    persistirJsonSiAplica();
    return { ok: true, episodio: item };
  };

  const listarEpisodiosRecientes = (limite = 20): readonly EpisodioAceV3[] => {
    verificarAbierto();
    const lim = normalizarEntero(limite, 20, 1, maxEpisodios);
    if (db) {
      const filas = db
        .prepare(
          `SELECT id, pregunta, dominio, exito, autorreparado, intentos, coste_usd, ahorro_pct, duracion_ms, recibo_sha256, creado_en
           FROM episodios_ace
           ORDER BY creado_en DESC, rowid DESC
           LIMIT ?`,
        )
        .all(lim) as Record<string, unknown>[];
      return filas.map(mapearFilaEpisodio);
    }
    return [...estadoJson.episodios]
      .reverse()
      .sort((a, b) => (Date.parse(b.creadoEn) || 0) - (Date.parse(a.creadoEn) || 0))
      .slice(0, lim)
      .map((e) => ({ ...e }));
  };

  const leerTodosHechosInterno = (soloActivos: boolean): HechoSemanticoAceV3[] => {
    if (db) {
      const sql = soloActivos
        ? `SELECT id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en
           FROM hechos_semanticos
           WHERE activo = 1
           ORDER BY actualizado_en DESC, rowid DESC`
        : `SELECT id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en
           FROM hechos_semanticos
           ORDER BY actualizado_en DESC, rowid DESC`;
      const filas = db.prepare(sql).all() as Record<string, unknown>[];
      return filas.map(mapearFilaHecho);
    }
    const filtrados = soloActivos ? estadoJson.hechos.filter((h) => h.activo) : estadoJson.hechos;
    return [...filtrados]
      .reverse()
      .sort((a, b) => (Date.parse(b.actualizadoEn) || 0) - (Date.parse(a.actualizadoEn) || 0))
      .map((h) => ({ ...h }));
  };

  const upsertHechoSemantico = (
    entrada: EntradaHechoSemanticoAceV3,
  ): ResultadoUpsertHechoSemanticoV3 => {
    verificarAbierto();
    if (!esObjetoPlanoSeguro(entrada)) {
      return { ok: false, accion: "rechazado", motivo: "Entrada de hecho semántico inválida." };
    }
    const ent = validarYSanearTextoFailClosed(entrada.entidad, {
      campo: "entidad",
      maxSalida: 120,
      minSalida: 1,
    });
    if (!ent.ok) return { ok: false, accion: "rechazado", motivo: ent.motivo };

    const atr = validarYSanearTextoFailClosed(entrada.atributo, {
      campo: "atributo",
      maxSalida: 120,
      minSalida: 1,
    });
    if (!atr.ok) return { ok: false, accion: "rechazado", motivo: atr.motivo };

    const val = validarYSanearTextoFailClosed(entrada.valor, {
      campo: "valor",
      maxSalida: 240,
      minSalida: 1,
    });
    if (!val.ok) return { ok: false, accion: "rechazado", motivo: val.motivo };

    const orgRaw =
      typeof entrada.origen === "string" && entrada.origen.trim().length > 0
        ? entrada.origen
        : "memoria-semantica";
    const org = validarYSanearTextoFailClosed(orgRaw, {
      campo: "origen",
      maxSalida: 120,
      minSalida: 1,
    });
    if (!org.ok) return { ok: false, accion: "rechazado", motivo: org.motivo };

    const confianza = normalizarFlotante(entrada.confianza, 0.85, 0, 1, 3);
    const tsAhora = ahora().toISOString();
    const canonEnt = normalizarClaveCanonica(ent.texto);
    const canonAtr = normalizarClaveCanonica(atr.texto);
    const canonVal = normalizarClaveCanonica(val.texto);

    const activos = leerTodosHechosInterno(true);
    const existente = activos.find(
      (h) =>
        normalizarClaveCanonica(h.entidad) === canonEnt &&
        normalizarClaveCanonica(h.atributo) === canonAtr,
    );

    if (existente && normalizarClaveCanonica(existente.valor) === canonVal) {
      const confianzaActualizada = Math.max(existente.confianza, confianza);
      const actualizado: HechoSemanticoAceV3 = {
        ...existente,
        confianza: confianzaActualizada,
        origen: org.texto,
        actualizadoEn: tsAhora,
      };
      if (db) {
        db.prepare(
          `UPDATE hechos_semanticos
           SET confianza = ?, origen = ?, actualizado_en = ?
           WHERE id = ?`,
        ).run(actualizado.confianza, actualizado.origen, actualizado.actualizadoEn, actualizado.id);
      } else {
        const idx = estadoJson.hechos.findIndex((h) => h.id === existente.id);
        if (idx >= 0) estadoJson.hechos[idx] = actualizado;
        persistirJsonSiAplica();
      }
      return {
        ok: true,
        accion: "actualizado-sin-cambio",
        hecho: actualizado,
      };
    }

    const hashId = createHash("sha256")
      .update(`${canonEnt}|${canonAtr}|${canonVal}|${tsAhora}|${++contadorSecuencia}`)
      .digest("hex")
      .slice(0, 12);
    const nuevoHecho: HechoSemanticoAceV3 = {
      id: `hecho-${hashId}`,
      entidad: ent.texto,
      atributo: atr.texto,
      valor: val.texto,
      confianza,
      origen: org.texto,
      activo: true,
      sustituidoPor: null,
      creadoEn: tsAhora,
      actualizadoEn: tsAhora,
    };

    if (existente) {
      const hechoSustituido: HechoSemanticoAceV3 = {
        ...existente,
        activo: false,
        sustituidoPor: nuevoHecho.id,
        actualizadoEn: tsAhora,
      };
      if (db) {
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(
            `UPDATE hechos_semanticos
             SET activo = 0, sustituido_por = ?, actualizado_en = ?
             WHERE id = ?`,
          ).run(nuevoHecho.id, tsAhora, existente.id);
          db.prepare(
            `INSERT INTO hechos_semanticos
               (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
             VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
          ).run(
            nuevoHecho.id,
            nuevoHecho.entidad,
            nuevoHecho.atributo,
            nuevoHecho.valor,
            nuevoHecho.confianza,
            nuevoHecho.origen,
            nuevoHecho.creadoEn,
            nuevoHecho.actualizadoEn,
          );
          db.exec("COMMIT");
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }
      } else {
        const idx = estadoJson.hechos.findIndex((h) => h.id === existente.id);
        if (idx >= 0) estadoJson.hechos[idx] = hechoSustituido;
        estadoJson.hechos.push(nuevoHecho);
        persistirJsonSiAplica();
      }
      return {
        ok: true,
        accion: "contradiccion-resuelta",
        hecho: nuevoHecho,
        hechoSustituido,
      };
    }

    if (db) {
      db.prepare(
        `INSERT INTO hechos_semanticos
           (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
         VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
      ).run(
        nuevoHecho.id,
        nuevoHecho.entidad,
        nuevoHecho.atributo,
        nuevoHecho.valor,
        nuevoHecho.confianza,
        nuevoHecho.origen,
        nuevoHecho.creadoEn,
        nuevoHecho.actualizadoEn,
      );
    } else {
      estadoJson.hechos.push(nuevoHecho);
      persistirJsonSiAplica();
    }

    return {
      ok: true,
      accion: "insertado",
      hecho: nuevoHecho,
    };
  };

  const buscarHechosSemanticos = (consulta: string, limite = 6): readonly HechoSemanticoAceV3[] => {
    verificarAbierto();
    const lim = normalizarEntero(limite, 6, 1, 50);
    const activos = leerTodosHechosInterno(true);
    if (activos.length === 0) return [];

    const consultaTexto = typeof consulta === "string" ? consulta.trim() : "";
    const tokensConsulta = [...new Set(tokenizarTextoBuscable(consultaTexto))];
    if (tokensConsulta.length === 0) {
      return [...activos]
        .sort(
          (a, b) =>
            b.confianza - a.confianza ||
            (Date.parse(b.actualizadoEn) || 0) - (Date.parse(a.actualizadoEn) || 0),
        )
        .slice(0, lim);
    }

    const canonConsulta = normalizarClaveCanonica(consultaTexto);
    const ahoraMs = ahora().getTime();
    const docs = activos.map((h) => {
      const toks = tokenizarTextoBuscable(`${h.entidad} ${h.atributo} ${h.valor} ${h.origen}`);
      return { hecho: h, toks };
    });
    const avgdl = docs.reduce((acc, d) => acc + d.toks.length, 0) / Math.max(1, docs.length);
    const nDocs = docs.length;

    const df = new Map<string, number>();
    for (const q of tokensConsulta) {
      let c = 0;
      for (const d of docs) {
        if (d.toks.includes(q)) c++;
      }
      df.set(q, c);
    }

    const k1 = 1.2;
    const b = 0.75;
    const puntuados: { hecho: HechoSemanticoAceV3; puntaje: number }[] = [];

    for (const d of docs) {
      const canonEnt = normalizarClaveCanonica(d.hecho.entidad);
      const canonAtr = normalizarClaveCanonica(d.hecho.atributo);
      const canonVal = normalizarClaveCanonica(d.hecho.valor);

      let bm25 = 0;
      for (const q of tokensConsulta) {
        let tf = 0;
        for (const t of d.toks) {
          if (t === q) tf++;
        }
        if (tf > 0) {
          const freqDoc = df.get(q) ?? 0;
          const idf = Math.log(1 + (nDocs - freqDoc + 0.5) / (freqDoc + 0.5));
          bm25 += (idf * (tf * (k1 + 1))) / (tf + k1 * (1 - b + (b * d.toks.length) / Math.max(1, avgdl)));
        }
      }

      let bonoExacto = 0;
      if (canonEnt.length >= 2 && canonConsulta.includes(canonEnt)) bonoExacto += 3.0;
      if (canonAtr.length >= 2 && canonConsulta.includes(canonAtr)) bonoExacto += 2.2;
      if (canonVal.length >= 2 && canonConsulta.includes(canonVal)) bonoExacto += 1.5;

      const relevanciaLexica = bm25 * 2.5 + bonoExacto;
      if (relevanciaLexica <= 0) continue;

      const edadDias = Math.max(0, (ahoraMs - (Date.parse(d.hecho.actualizadoEn) || ahoraMs)) / 86_400_000);
      const recencia = Math.exp(-edadDias / 30);
      const puntaje = relevanciaLexica + d.hecho.confianza * 1.5 + recencia * 0.5;
      puntuados.push({ hecho: d.hecho, puntaje });
    }

    puntuados.sort(
      (a, b) =>
        b.puntaje - a.puntaje ||
        b.hecho.confianza - a.hecho.confianza ||
        (Date.parse(b.hecho.actualizadoEn) || 0) - (Date.parse(a.hecho.actualizadoEn) || 0),
    );
    return puntuados.slice(0, lim).map((p) => p.hecho);
  };

  const listarHechosSemanticos = (
    opts: { readonly incluirInactivos?: boolean; readonly limite?: number } = {},
  ): readonly HechoSemanticoAceV3[] => {
    verificarAbierto();
    const lim = normalizarEntero(opts.limite, 100, 1, 2000);
    return leerTodosHechosInterno(!opts.incluirInactivos).slice(0, lim);
  };

  const obtenerResumenCognitivo = (): ResumenCognitivoAceV3 => {
    verificarAbierto();
    const reglas = cargarReglas();
    const curadasAutomaticamente = reglas.filter((r) => r.origen !== "semilla-verificada").length;
    const episodiosRecientes = listarEpisodiosRecientes(12);
    const hechosActivosTodos = leerTodosHechosInterno(true);

    let episodiosRegistrados = 0;
    let episodiosExitosos = 0;
    let contradiccionesResueltas = 0;

    if (db) {
      const filaEp = db
        .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(exito), 0) AS exitos FROM episodios_ace")
        .get() as Record<string, unknown> | undefined;
      episodiosRegistrados = Number(filaEp?.total ?? 0) || 0;
      episodiosExitosos = Number(filaEp?.exitos ?? 0) || 0;

      const filaContr = db
        .prepare(
          "SELECT COUNT(*) AS total FROM hechos_semanticos WHERE activo = 0 AND sustituido_por IS NOT NULL",
        )
        .get() as Record<string, unknown> | undefined;
      contradiccionesResueltas = Number(filaContr?.total ?? 0) || 0;
    } else {
      episodiosRegistrados = estadoJson.episodios.length;
      episodiosExitosos = estadoJson.episodios.filter((e) => e.exito).length;
      contradiccionesResueltas = estadoJson.hechos.filter(
        (h) => !h.activo && h.sustituidoPor !== null,
      ).length;
    }

    const tasaExitoEpisodicaPct =
      episodiosRegistrados > 0
        ? Math.round((episodiosExitosos / episodiosRegistrados) * 1000) / 10
        : 0;

    return {
      ok: true,
      version: VERSION_ALMACEN_ACE_V3,
      motorPersistencia,
      rutaPersistida,
      totales: {
        reglasProcedimentales: reglas.length,
        curadasAutomaticamente,
        episodiosRegistrados,
        tasaExitoEpisodicaPct,
        hechosActivos: hechosActivosTodos.length,
        contradiccionesResueltas,
      },
      episodiosRecientes,
      hechosActivos: hechosActivosTodos.slice(0, 20),
      reglasTop: ordenarReglasTop(reglas, 12),
      actualizadoEn: ahora().toISOString(),
    };
  };

  const exportarSnapshotPortable = (): SnapshotPortableAceV1 => {
    verificarAbierto();
    const exportadoEn = ahora().toISOString();
    const datos: DatosSnapshotPortableAceV1 = {
      reglas: cargarReglas(),
      episodios: listarEpisodiosRecientes(maxEpisodios),
      hechos: leerTodosHechosInterno(false),
    };
    const cuerpoBase = {
      version: VERSION_ALMACEN_ACE_V3,
      formato: FORMATO_SNAPSHOT_ACE_V1,
      exportadoEn,
      datos,
    };
    const sha256 = calcularSha256Snapshot(cuerpoBase);
    return {
      ...cuerpoBase,
      sha256,
    };
  };

  const importarSnapshotPortable = (snapshot: unknown): ResultadoImportarSnapshotAceV3 => {
    verificarAbierto();
    const fallo = (motivo: string, rechazados = 0): ResultadoImportarSnapshotAceV3 => ({
      ok: false,
      reglasImportadas: 0,
      episodiosImportados: 0,
      hechosImportados: 0,
      rechazados,
      motivo,
    });

    if (!esObjetoPlanoSeguro(snapshot)) {
      return fallo("Snapshot portable inválido (objeto malformado o inseguro).");
    }
    if (snapshot.formato !== FORMATO_SNAPSHOT_ACE_V1) {
      return fallo(`Formato de snapshot no soportado: se esperaba '${FORMATO_SNAPSHOT_ACE_V1}'.`);
    }
    if (snapshot.version !== VERSION_ALMACEN_ACE_V3) {
      return fallo(`Versión de snapshot no soportada: se esperaba '${VERSION_ALMACEN_ACE_V3}'.`);
    }
    if (typeof snapshot.exportadoEn !== "string" || !Number.isFinite(Date.parse(snapshot.exportadoEn))) {
      return fallo("Marca temporal 'exportadoEn' inválida en snapshot.");
    }
    if (typeof snapshot.sha256 !== "string" || !RE_SHA256_HEX.test(snapshot.sha256)) {
      return fallo("Firma SHA-256 ausente o malformada en snapshot.");
    }
    if (!esObjetoPlanoSeguro(snapshot.datos)) {
      return fallo("Bloque 'datos' inválido en snapshot.");
    }
    const { reglas: rawReglas, episodios: rawEpisodios, hechos: rawHechos } = snapshot.datos;
    if (!Array.isArray(rawReglas) || !Array.isArray(rawEpisodios) || !Array.isArray(rawHechos)) {
      return fallo("El snapshot debe incluir arreglos 'reglas', 'episodios' y 'hechos'.");
    }
    if (
      rawReglas.length > MAX_REGLAS_ALMACEN_ACE ||
      rawEpisodios.length > MAX_EPISODIOS_ACE ||
      rawHechos.length > MAX_HECHOS_ACTIVOS_ACE * 4
    ) {
      return fallo("Snapshot excede los límites máximos de capacidad permitidos.");
    }

    const shaCalculado = calcularSha256Snapshot({
      version: VERSION_ALMACEN_ACE_V3,
      formato: FORMATO_SNAPSHOT_ACE_V1,
      exportadoEn: snapshot.exportadoEn,
      datos: snapshot.datos as unknown as DatosSnapshotPortableAceV1,
    });

    const bufEsperado = Buffer.from(snapshot.sha256, "hex");
    const bufCalculado = Buffer.from(shaCalculado, "hex");
    if (bufEsperado.length !== bufCalculado.length || !timingSafeEqual(bufEsperado, bufCalculado)) {
      return fallo("Integridad SHA-256 inválida: snapshot adulterado o corrupto.");
    }

    // Fase 1: pre-validación y sanitización estricta fail-closed antes de mutar disco/SQLite
    const ahoraIso = ahora().toISOString();
    const reglasValidadas: ReglaPlaybookAceV3[] = [];
    const episodiosValidados: EpisodioAceV3[] = [];
    const hechosValidados: HechoSemanticoAceV3[] = [];
    let rechazados = 0;
    const motivosRechazo: string[] = [];

    for (const r of rawReglas) {
      const v = validarYNormalizarRegla(r, ahoraIso);
      if (!v.ok) {
        rechazados++;
        if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
      } else {
        reglasValidadas.push(v.regla);
      }
    }
    for (const e of rawEpisodios) {
      const v = validarYNormalizarEpisodio(e, ahoraIso, ++contadorSecuencia);
      if (!v.ok) {
        rechazados++;
        if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
      } else {
        episodiosValidados.push(v.episodio);
      }
    }
    for (const h of rawHechos) {
      const v = validarYNormalizarHechoCompleto(h, ahoraIso);
      if (!v.ok) {
        rechazados++;
        if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
      } else {
        hechosValidados.push(v.hecho);
      }
    }

    if (rechazados > 0) {
      return fallo(
        `Snapshot rechazado fail-closed (${rechazados} elemento(s) inseguro(s)): ${motivosRechazo.join(" | ")}`,
        rechazados,
      );
    }

    // Fase 2: fusión atómica de reglas, episodios y hechos
    let reglasImportadas = 0;
    let episodiosImportados = 0;
    let hechosImportados = 0;

    const existentesReglas = new Map(cargarReglas().map((r) => [r.id, r]));
    for (const r of reglasValidadas) {
      const previa = existentesReglas.get(r.id);
      if (previa) {
        const fusionada: ReglaPlaybookAceV3 = {
          ...previa,
          exitos: Math.max(previa.exitos, r.exitos),
          fallos: Math.max(previa.fallos, r.fallos),
          ultimoUsoEn:
            (Date.parse(r.ultimoUsoEn) || 0) >= (Date.parse(previa.ultimoUsoEn) || 0)
              ? r.ultimoUsoEn
              : previa.ultimoUsoEn,
        };
        const g = guardarRegla(fusionada);
        if (g.ok) reglasImportadas++;
      } else if (existentesReglas.size < MAX_REGLAS_ALMACEN_ACE) {
        const g = guardarRegla(r);
        if (g.ok) {
          existentesReglas.set(r.id, r);
          reglasImportadas++;
        }
      }
    }

    // Importar episodios del más antiguo al más reciente para conservar orden FIFO
    const episodiosOrdenados = [...episodiosValidados].sort(
      (a, b) => (Date.parse(a.creadoEn) || 0) - (Date.parse(b.creadoEn) || 0),
    );
    for (const ep of episodiosOrdenados) {
      const resEp = registrarEpisodio(ep);
      if (resEp.ok) episodiosImportados++;
    }

    // Importar primero hechos inactivos (traza histórica de contradicciones) y luego activos vía Mem0 upsert
    const hechosInactivos = hechosValidados.filter((h) => !h.activo);
    const hechosActivos = hechosValidados.filter((h) => h.activo);

    for (const h of hechosInactivos) {
      if (db) {
        const res = db
          .prepare(
            `INSERT OR IGNORE INTO hechos_semanticos
               (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          )
          .run(
            h.id,
            h.entidad,
            h.atributo,
            h.valor,
            h.confianza,
            h.origen,
            h.sustituidoPor,
            h.creadoEn,
            h.actualizadoEn,
          );
        if (Number(res.changes ?? 0) > 0) hechosImportados++;
      } else if (!estadoJson.hechos.some((ex) => ex.id === h.id)) {
        estadoJson.hechos.push(h);
        hechosImportados++;
      }
    }
    if (!db && hechosInactivos.length > 0) {
      persistirJsonSiAplica();
    }

    for (const h of hechosActivos) {
      const canonEnt = normalizarClaveCanonica(h.entidad);
      const canonAtr = normalizarClaveCanonica(h.atributo);
      const activosActuales = leerTodosHechosInterno(true);
      const conflicto = activosActuales.find(
        (ex) =>
          normalizarClaveCanonica(ex.entidad) === canonEnt &&
          normalizarClaveCanonica(ex.atributo) === canonAtr,
      );

      if (!conflicto) {
        if (db) {
          const yaExisteId = db
            .prepare("SELECT 1 AS ok FROM hechos_semanticos WHERE id = ?")
            .get(h.id) as Record<string, unknown> | undefined;
          if (!yaExisteId) {
            db.prepare(
              `INSERT INTO hechos_semanticos
                 (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
               VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
            ).run(
              h.id,
              h.entidad,
              h.atributo,
              h.valor,
              h.confianza,
              h.origen,
              h.creadoEn,
              h.actualizadoEn,
            );
            hechosImportados++;
            continue;
          }
        } else if (!estadoJson.hechos.some((ex) => ex.id === h.id)) {
          estadoJson.hechos.push({ ...h, activo: true, sustituidoPor: null });
          persistirJsonSiAplica();
          hechosImportados++;
          continue;
        }
      }

      const resH = upsertHechoSemantico({
        entidad: h.entidad,
        atributo: h.atributo,
        valor: h.valor,
        confianza: h.confianza,
        origen: h.origen,
      });
      if (resH.ok) hechosImportados++;
    }

    return {
      ok: true,
      reglasImportadas,
      episodiosImportados,
      hechosImportados,
      rechazados: 0,
    };
  };

  const cerrar = (): void => {
    if (cerrado) return;
    cerrado = true;
    if (db) {
      try {
        if (motorPersistencia === "sqlite-wal") {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        }
      } catch {
        // Ignorar si la DB estaba en modo lectura o ya sin WAL pendiente
      }
      db.close();
      db = null;
    }
  };

  return {
    motorPersistencia,
    rutaPersistida,
    cargarReglas,
    guardarRegla,
    eliminarRegla,
    registrarEpisodio,
    listarEpisodiosRecientes,
    upsertHechoSemantico,
    buscarHechosSemanticos,
    listarHechosSemanticos,
    obtenerResumenCognitivo,
    exportarSnapshotPortable,
    importarSnapshotPortable,
    cerrar,
  };
}

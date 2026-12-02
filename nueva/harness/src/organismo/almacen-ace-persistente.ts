// Ronda 27/31 — Almacén Cognitivo ACE Persistente de 4 Niveles (SQLite WAL + fallback JSON atómico).
// Inspirado en Stanford ACE + Letta/MemGPT + Mem0:
//  - Nivel 1 (Working Memory): contexto efímero del turno activo.
//  - Nivel 2 (Procedural / Skill Memory, tabla `reglas_ace`): reglas ACE verificadas y curadas.
//  - Nivel 3 (Episodic Memory, tabla `episodios_ace`): episodios recientes con poda FIFO automática (tope 500).
//  - Nivel 4 (Semantic Memory, tabla `hechos_semanticos`): hechos entidad-atributo-valor con resolución
//    de contradicciones estilo Mem0 (`activo = 0, sustituido_por = nuevoId`).
// Guardias anti-symlink/rutas y validación/firma SHA-256 de snapshots delegadas a `ace-seguridad-y-snapshots.ts` (0 ciclos AST).

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DatabaseSync as NodeSqliteDatabaseSync } from "node:sqlite";
import {
  calcularWilson95AceLocal,
  construirSnapshotPortableAce,
  DOMINIOS_ACE_VALIDOS,
  escribirArchivoJsonAtomicoAce,
  esObjetoPlanoSeguroAce,
  FORMATO_SNAPSHOT_ACE_V1,
  MAX_CHARS_ENTRADA_ALMACEN_ACE,
  MAX_CHARS_ESTRATEGIA_ALMACEN_ACE,
  MAX_EPISODIOS_ACE,
  MAX_HECHOS_ACTIVOS_ACE,
  MAX_REGLAS_ALMACEN_ACE,
  normalizarClaveCanonicaAce,
  normalizarEnteroAce,
  normalizarFlotanteAce,
  ORIGENES_REGLA_ACE_VALIDOS,
  RE_ID_SEGURO_ACE,
  sanearRutaPrivadaAce,
  sanearRutasPrivadasEnTextoAce,
  tokenizarTextoBuscableAce,
  validarYDecodificarSnapshotPortableAce,
  validarYNormalizarEpisodioAce,
  validarYNormalizarHechoCompletoAce,
  validarYNormalizarReglaAce,
  validarYPrepararRutaAlmacenAce,
  validarYSanearTextoAceFailClosed,
  type DatosSnapshotPortableAceV1,
  type EntradaEpisodioAceV3,
  type EpisodioAceV3,
  type EstadoJsonAlmacenAce,
  type HechoSemanticoAceV3,
  type SnapshotPortableAceGenericoV1,
} from "./ace-seguridad-y-snapshots.js";
import type {
  DominioPlaybookAceV3,
  OrigenPlaybookAceV3,
  ReglaPlaybookAceV3,
} from "./tipos-playbook-ace.js";

export {
  FORMATO_SNAPSHOT_ACE_V1,
  MAX_CHARS_ENTRADA_ALMACEN_ACE,
  MAX_CHARS_ESTRATEGIA_ALMACEN_ACE,
  MAX_EPISODIOS_ACE,
  MAX_HECHOS_ACTIVOS_ACE,
  MAX_REGLAS_ALMACEN_ACE,
  sanearRutaPrivadaAce,
  type DatosSnapshotPortableAceV1,
  type EntradaEpisodioAceV3,
  type EpisodioAceV3,
  type HechoSemanticoAceV3,
} from "./ace-seguridad-y-snapshots.js";

export const VERSION_ALMACEN_ACE_V3 = "3.29.0" as const;

export type MotorPersistenciaAceV3 = "sqlite-wal" | "json-atomico" | "memoria";

export type SnapshotPortableAceV1 = SnapshotPortableAceGenericoV1<typeof VERSION_ALMACEN_ACE_V3>;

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
  readonly eliminarHechoSemantico?: (id: string) => boolean;
  readonly obtenerResumenCognitivo: () => ResumenCognitivoAceV3;
  readonly exportarSnapshotPortable: () => SnapshotPortableAceV1;
  readonly importarSnapshotPortable: (snapshot: unknown) => ResultadoImportarSnapshotAceV3;
  readonly cerrar: () => void;
}

type DatabaseSyncConstructor = new (
  location: string,
  options?: { open?: boolean; readOnly?: boolean },
) => NodeSqliteDatabaseSync;

function cargarConstructorSqliteNativo(): DatabaseSyncConstructor | null {
  try {
    const req = createRequire(import.meta.url);
    const mod = req("node:sqlite") as { DatabaseSync?: DatabaseSyncConstructor };
    return typeof mod?.DatabaseSync === "function" ? mod.DatabaseSync : null;
  } catch {
    return null;
  }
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
    dominio: DOMINIOS_ACE_VALIDOS.has(dom) ? dom : "general",
    estrategia: sanearRutasPrivadasEnTextoAce(String(row.estrategia ?? "")).slice(
      0,
      MAX_CHARS_ESTRATEGIA_ALMACEN_ACE,
    ),
    origen: ORIGENES_REGLA_ACE_VALIDOS.has(orig) ? orig : "curada-por-benchmark",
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
    pregunta: sanearRutasPrivadasEnTextoAce(String(row.pregunta ?? "")),
    dominio: DOMINIOS_ACE_VALIDOS.has(dom) ? dom : "general",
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
    entidad: sanearRutasPrivadasEnTextoAce(String(row.entidad ?? "")),
    atributo: sanearRutasPrivadasEnTextoAce(String(row.atributo ?? "")),
    valor: sanearRutasPrivadasEnTextoAce(String(row.valor ?? "")),
    confianza: Number(row.confianza ?? 0.85) || 0,
    origen: sanearRutasPrivadasEnTextoAce(String(row.origen ?? "")),
    activo: Number(row.activo ?? 0) === 1,
    sustituidoPor:
      row.sustituido_por === null || row.sustituido_por === undefined ? null : String(row.sustituido_por),
    creadoEn: String(row.creado_en ?? ""),
    actualizadoEn: String(row.actualizado_en ?? ""),
  };
}

function ordenarReglasTop(reglas: readonly ReglaPlaybookAceV3[], limite: number): readonly ReglaPlaybookAceV3[] {
  return [...reglas]
    .sort((a, b) => {
      const wa = calcularWilson95AceLocal(a.exitos, a.fallos);
      const wb = calcularWilson95AceLocal(b.exitos, b.fallos);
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
  const maxEpisodios = normalizarEnteroAce(opciones.maxEpisodios, MAX_EPISODIOS_ACE, 1, MAX_EPISODIOS_ACE);
  const rutaCruda = typeof opciones.rutaArchivo === "string" ? opciones.rutaArchivo.trim() : "";

  if (rutaCruda.includes("\0")) {
    throw new Error("Ruta inválida para Almacén Cognitivo ACE (contiene byte nulo).");
  }

  const esArchivoReal =
    rutaCruda.length > 0 && rutaCruda !== ":memory:" && opciones.forzarMotor !== "memoria";
  const rutaResuelta = esArchivoReal ? path.resolve(rutaCruda) : null;

  if (rutaResuelta) {
    validarYPrepararRutaAlmacenAce(rutaResuelta);
  }

  const DatabaseSyncCtor =
    opciones.forzarMotor === "json-atomico" ? null : cargarConstructorSqliteNativo();

  let db: NodeSqliteDatabaseSync | null = null;
  let motorPersistencia: MotorPersistenciaAceV3;
  let estadoJson: EstadoJsonAlmacenAce = { reglas: [], episodios: [], hechos: [] };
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
      const parsed = JSON.parse(readFileSync(rutaResuelta, "utf8")) as unknown;
      if (esObjetoPlanoSeguroAce(parsed) && esObjetoPlanoSeguroAce(parsed.datos)) {
        const datos = parsed.datos;
        const ahoraIso = ahora().toISOString();
        if (Array.isArray(datos.reglas)) {
          for (const item of datos.reglas.slice(0, MAX_REGLAS_ALMACEN_ACE)) {
            const v = validarYNormalizarReglaAce(item, ahoraIso);
            if (v.ok) estadoJson.reglas.push(v.regla);
          }
        }
        if (Array.isArray(datos.episodios)) {
          for (const item of datos.episodios.slice(0, maxEpisodios)) {
            const v = validarYNormalizarEpisodioAce(item, ahoraIso, ++contadorSecuencia);
            if (v.ok) estadoJson.episodios.push(v.episodio);
          }
        }
        if (Array.isArray(datos.hechos)) {
          for (const item of datos.hechos.slice(0, MAX_HECHOS_ACTIVOS_ACE * 4)) {
            const v = validarYNormalizarHechoCompletoAce(item, ahoraIso);
            if (v.ok) estadoJson.hechos.push(v.hecho);
          }
        }
      }
    } catch {
      estadoJson = { reglas: [], episodios: [], hechos: [] };
    }
  }

  const rutaPersistida = rutaResuelta ? sanearRutaPrivadaAce(rutaResuelta) : null;

  const persistirJsonSiAplica = (): void => {
    if (motorPersistencia === "json-atomico" && rutaResuelta) {
      escribirArchivoJsonAtomicoAce(rutaResuelta, VERSION_ALMACEN_ACE_V3, estadoJson);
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
    const validada = validarYNormalizarReglaAce(regla, ahora().toISOString());
    if (!validada.ok) return { ok: false, motivo: validada.motivo };
    const r = validada.regla;
    if (db) {
      db.prepare(
        `INSERT INTO reglas_ace (id, dominio, estrategia, origen, exitos, fallos, creada_en, ultimo_uso_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           dominio = excluded.dominio, estrategia = excluded.estrategia, origen = excluded.origen,
           exitos = excluded.exitos, fallos = excluded.fallos,
           creada_en = excluded.creada_en, ultimo_uso_en = excluded.ultimo_uso_en`,
      ).run(r.id, r.dominio, r.estrategia, r.origen, r.exitos, r.fallos, r.creadaEn, r.ultimoUsoEn);
      return { ok: true, regla: r };
    }
    const idx = estadoJson.reglas.findIndex((item) => item.id === r.id);
    if (idx >= 0) estadoJson.reglas[idx] = r;
    else estadoJson.reglas.push(r);
    persistirJsonSiAplica();
    return { ok: true, regla: r };
  };

  const eliminarRegla = (id: string): boolean => {
    verificarAbierto();
    if (typeof id !== "string" || !RE_ID_SEGURO_ACE.test(id.trim())) return false;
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
         WHERE rowid NOT IN (SELECT rowid FROM episodios_ace ORDER BY creado_en DESC, rowid DESC LIMIT ?)`,
      ).run(maxEpisodios);
      return;
    }
    if (estadoJson.episodios.length > maxEpisodios) {
      estadoJson.episodios = estadoJson.episodios.slice(-maxEpisodios);
    }
  };

  const registrarEpisodio = (ep: EntradaEpisodioAceV3): ResultadoRegistrarEpisodioAceV3 => {
    verificarAbierto();
    const validado = validarYNormalizarEpisodioAce(ep, ahora().toISOString(), ++contadorSecuencia);
    if (!validado.ok) return { ok: false, motivo: validado.motivo };
    const item = validado.episodio;

    if (db) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare(
          `INSERT INTO episodios_ace
             (id, pregunta, dominio, exito, autorreparado, intentos, coste_usd, ahorro_pct, duracion_ms, recibo_sha256, creado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             pregunta = excluded.pregunta, dominio = excluded.dominio, exito = excluded.exito,
             autorreparado = excluded.autorreparado, intentos = excluded.intentos, coste_usd = excluded.coste_usd,
             ahorro_pct = excluded.ahorro_pct, duracion_ms = excluded.duracion_ms,
             recibo_sha256 = excluded.recibo_sha256, creado_en = excluded.creado_en`,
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
    if (idx >= 0) estadoJson.episodios.splice(idx, 1);
    estadoJson.episodios.push(item);
    podarEpisodiosFifo();
    persistirJsonSiAplica();
    return { ok: true, episodio: item };
  };

  const listarEpisodiosRecientes = (limite = 20): readonly EpisodioAceV3[] => {
    verificarAbierto();
    const lim = normalizarEnteroAce(limite, 20, 1, maxEpisodios);
    if (db) {
      const filas = db
        .prepare(
          `SELECT id, pregunta, dominio, exito, autorreparado, intentos, coste_usd, ahorro_pct, duracion_ms, recibo_sha256, creado_en
           FROM episodios_ace ORDER BY creado_en DESC, rowid DESC LIMIT ?`,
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
           FROM hechos_semanticos WHERE activo = 1 ORDER BY actualizado_en DESC, rowid DESC`
        : `SELECT id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en
           FROM hechos_semanticos ORDER BY actualizado_en DESC, rowid DESC`;
      return (db.prepare(sql).all() as Record<string, unknown>[]).map(mapearFilaHecho);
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
    if (!esObjetoPlanoSeguroAce(entrada)) {
      return { ok: false, accion: "rechazado", motivo: "Entrada de hecho semántico inválida." };
    }
    const ent = validarYSanearTextoAceFailClosed(entrada.entidad, { campo: "entidad", maxSalida: 120, minSalida: 1 });
    if (!ent.ok) return { ok: false, accion: "rechazado", motivo: ent.motivo };
    const atr = validarYSanearTextoAceFailClosed(entrada.atributo, { campo: "atributo", maxSalida: 120, minSalida: 1 });
    if (!atr.ok) return { ok: false, accion: "rechazado", motivo: atr.motivo };
    const val = validarYSanearTextoAceFailClosed(entrada.valor, { campo: "valor", maxSalida: 240, minSalida: 1 });
    if (!val.ok) return { ok: false, accion: "rechazado", motivo: val.motivo };
    const orgRaw = typeof entrada.origen === "string" && entrada.origen.trim().length > 0 ? entrada.origen : "memoria-semantica";
    const org = validarYSanearTextoAceFailClosed(orgRaw, { campo: "origen", maxSalida: 120, minSalida: 1 });
    if (!org.ok) return { ok: false, accion: "rechazado", motivo: org.motivo };

    const confianza = normalizarFlotanteAce(entrada.confianza, 0.85, 0, 1, 3);
    const tsAhora = ahora().toISOString();
    const canonEnt = normalizarClaveCanonicaAce(ent.texto);
    const canonAtr = normalizarClaveCanonicaAce(atr.texto);
    const canonVal = normalizarClaveCanonicaAce(val.texto);

    const existente = leerTodosHechosInterno(true).find(
      (h) =>
        normalizarClaveCanonicaAce(h.entidad) === canonEnt &&
        normalizarClaveCanonicaAce(h.atributo) === canonAtr,
    );

    if (existente && normalizarClaveCanonicaAce(existente.valor) === canonVal) {
      const actualizado: HechoSemanticoAceV3 = {
        ...existente,
        confianza: Math.max(existente.confianza, confianza),
        origen: org.texto,
        actualizadoEn: tsAhora,
      };
      if (db) {
        db.prepare("UPDATE hechos_semanticos SET confianza = ?, origen = ?, actualizado_en = ? WHERE id = ?").run(
          actualizado.confianza,
          actualizado.origen,
          actualizado.actualizadoEn,
          actualizado.id,
        );
      } else {
        const idx = estadoJson.hechos.findIndex((h) => h.id === existente.id);
        if (idx >= 0) estadoJson.hechos[idx] = actualizado;
        persistirJsonSiAplica();
      }
      return { ok: true, accion: "actualizado-sin-cambio", hecho: actualizado };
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
          db.prepare("UPDATE hechos_semanticos SET activo = 0, sustituido_por = ?, actualizado_en = ? WHERE id = ?").run(
            nuevoHecho.id,
            tsAhora,
            existente.id,
          );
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
      return { ok: true, accion: "contradiccion-resuelta", hecho: nuevoHecho, hechoSustituido };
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
    return { ok: true, accion: "insertado", hecho: nuevoHecho };
  };

  const buscarHechosSemanticos = (consulta: string, limite = 6): readonly HechoSemanticoAceV3[] => {
    verificarAbierto();
    const lim = normalizarEnteroAce(limite, 6, 1, 50);
    const activos = leerTodosHechosInterno(true);
    if (activos.length === 0) return [];

    const consultaTexto = typeof consulta === "string" ? consulta.trim() : "";
    const tokensConsulta = [...new Set(tokenizarTextoBuscableAce(consultaTexto))];
    if (tokensConsulta.length === 0) {
      return [...activos]
        .sort((a, b) => b.confianza - a.confianza || (Date.parse(b.actualizadoEn) || 0) - (Date.parse(a.actualizadoEn) || 0))
        .slice(0, lim);
    }

    const canonConsulta = normalizarClaveCanonicaAce(consultaTexto);
    const ahoraMs = ahora().getTime();
    const docs = activos.map((h) => ({
      hecho: h,
      toks: tokenizarTextoBuscableAce(`${h.entidad} ${h.atributo} ${h.valor} ${h.origen}`),
    }));
    const avgdl = docs.reduce((acc, d) => acc + d.toks.length, 0) / Math.max(1, docs.length);
    const nDocs = docs.length;
    const df = new Map<string, number>();
    for (const q of tokensConsulta) {
      let c = 0;
      for (const d of docs) if (d.toks.includes(q)) c++;
      df.set(q, c);
    }

    const k1 = 1.2;
    const b = 0.75;
    const puntuados: { hecho: HechoSemanticoAceV3; puntaje: number }[] = [];
    for (const d of docs) {
      const canonEnt = normalizarClaveCanonicaAce(d.hecho.entidad);
      const canonAtr = normalizarClaveCanonicaAce(d.hecho.atributo);
      const canonVal = normalizarClaveCanonicaAce(d.hecho.valor);

      let bm25 = 0;
      for (const q of tokensConsulta) {
        let tf = 0;
        for (const t of d.toks) if (t === q) tf++;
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
      const puntaje = relevanciaLexica + d.hecho.confianza * 1.5 + Math.exp(-edadDias / 30) * 0.5;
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
    const lim = normalizarEnteroAce(opts.limite, 100, 1, 2000);
    return leerTodosHechosInterno(!opts.incluirInactivos).slice(0, lim);
  };

  const eliminarHechoSemantico = (id: string): boolean => {
    verificarAbierto();
    if (typeof id !== "string" || !RE_ID_SEGURO_ACE.test(id)) return false;
    if (db) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("UPDATE hechos_semanticos SET sustituido_por = NULL WHERE sustituido_por = ?").run(id);
        const res = db.prepare("DELETE FROM hechos_semanticos WHERE id = ?").run(id);
        db.exec("COMMIT");
        return Number(res.changes ?? 0) > 0;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    }
    const antes = estadoJson.hechos.length;
    estadoJson.hechos = estadoJson.hechos
      .filter((h) => h.id !== id)
      .map((h) => (h.sustituidoPor === id ? { ...h, sustituidoPor: null } : h));
    const eliminado = estadoJson.hechos.length < antes;
    if (eliminado) persistirJsonSiAplica();
    return eliminado;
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
        .prepare("SELECT COUNT(*) AS total FROM hechos_semanticos WHERE activo = 0 AND sustituido_por IS NOT NULL")
        .get() as Record<string, unknown> | undefined;
      contradiccionesResueltas = Number(filaContr?.total ?? 0) || 0;
    } else {
      episodiosRegistrados = estadoJson.episodios.length;
      episodiosExitosos = estadoJson.episodios.filter((e) => e.exito).length;
      contradiccionesResueltas = estadoJson.hechos.filter((h) => !h.activo && h.sustituidoPor !== null).length;
    }

    const tasaExitoEpisodicaPct =
      episodiosRegistrados > 0 ? Math.round((episodiosExitosos / episodiosRegistrados) * 1000) / 10 : 0;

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
    const datos: DatosSnapshotPortableAceV1 = {
      reglas: cargarReglas(),
      episodios: listarEpisodiosRecientes(maxEpisodios),
      hechos: leerTodosHechosInterno(false),
    };
    return construirSnapshotPortableAce({
      version: VERSION_ALMACEN_ACE_V3,
      exportadoEn: ahora().toISOString(),
      datos,
    });
  };

  const importarSnapshotPortable = (snapshot: unknown): ResultadoImportarSnapshotAceV3 => {
    verificarAbierto();
    const decodificado = validarYDecodificarSnapshotPortableAce(snapshot, {
      versionEsperada: VERSION_ALMACEN_ACE_V3,
      ahoraIso: ahora().toISOString(),
      siguienteSecuencia: () => ++contadorSecuencia,
    });
    if (!decodificado.ok) {
      return {
        ok: false,
        reglasImportadas: 0,
        episodiosImportados: 0,
        hechosImportados: 0,
        rechazados: decodificado.rechazados,
        motivo: decodificado.motivo,
      };
    }

    let reglasImportadas = 0;
    let episodiosImportados = 0;
    let hechosImportados = 0;

    const existentesReglas = new Map(cargarReglas().map((r) => [r.id, r]));
    for (const r of decodificado.reglas) {
      const previa = existentesReglas.get(r.id);
      if (previa) {
        const g = guardarRegla({
          ...previa,
          exitos: Math.max(previa.exitos, r.exitos),
          fallos: Math.max(previa.fallos, r.fallos),
          ultimoUsoEn:
            (Date.parse(r.ultimoUsoEn) || 0) >= (Date.parse(previa.ultimoUsoEn) || 0)
              ? r.ultimoUsoEn
              : previa.ultimoUsoEn,
        });
        if (g.ok) reglasImportadas++;
      } else if (existentesReglas.size < MAX_REGLAS_ALMACEN_ACE) {
        const g = guardarRegla(r);
        if (g.ok) {
          existentesReglas.set(r.id, r);
          reglasImportadas++;
        }
      }
    }

    const episodiosOrdenados = [...decodificado.episodios].sort(
      (a, b) => (Date.parse(a.creadoEn) || 0) - (Date.parse(b.creadoEn) || 0),
    );
    for (const ep of episodiosOrdenados) {
      if (registrarEpisodio(ep).ok) episodiosImportados++;
    }

    const hechosInactivos = decodificado.hechos.filter((h) => !h.activo);
    const hechosActivos = decodificado.hechos.filter((h) => h.activo);

    for (const h of hechosInactivos) {
      if (db) {
        const res = db
          .prepare(
            `INSERT OR IGNORE INTO hechos_semanticos
               (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          )
          .run(h.id, h.entidad, h.atributo, h.valor, h.confianza, h.origen, h.sustituidoPor, h.creadoEn, h.actualizadoEn);
        if (Number(res.changes ?? 0) > 0) hechosImportados++;
      } else if (!estadoJson.hechos.some((ex) => ex.id === h.id)) {
        estadoJson.hechos.push(h);
        hechosImportados++;
      }
    }
    if (!db && hechosInactivos.length > 0) persistirJsonSiAplica();

    for (const h of hechosActivos) {
      const canonEnt = normalizarClaveCanonicaAce(h.entidad);
      const canonAtr = normalizarClaveCanonicaAce(h.atributo);
      const conflicto = leerTodosHechosInterno(true).find(
        (ex) =>
          normalizarClaveCanonicaAce(ex.entidad) === canonEnt &&
          normalizarClaveCanonicaAce(ex.atributo) === canonAtr,
      );

      if (!conflicto) {
        if (db) {
          const yaExisteId = db.prepare("SELECT 1 AS ok FROM hechos_semanticos WHERE id = ?").get(h.id) as
            | Record<string, unknown>
            | undefined;
          if (!yaExisteId) {
            db.prepare(
              `INSERT INTO hechos_semanticos
                 (id, entidad, atributo, valor, confianza, origen, activo, sustituido_por, creado_en, actualizado_en)
               VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
            ).run(h.id, h.entidad, h.atributo, h.valor, h.confianza, h.origen, h.creadoEn, h.actualizadoEn);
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

      if (
        upsertHechoSemantico({
          entidad: h.entidad,
          atributo: h.atributo,
          valor: h.valor,
          confianza: h.confianza,
          origen: h.origen,
        }).ok
      ) {
        hechosImportados++;
      }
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
        // Ignorar si no hay WAL pendiente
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
    eliminarHechoSemantico,
    obtenerResumenCognitivo,
    exportarSnapshotPortable,
    importarSnapshotPortable,
    cerrar,
  };
}

// Esme v4.0.0 — Almacén Persistente de Conversaciones, Proyectos, Artefactos y Gasto (SQLite WAL + respaldo JSON atómico).
// Tablas: `proyectos_v4`, `hilos_v4`, `mensajes_v4`, `artefactos_v4`, `gasto_v4`, `config_v4`.
// Compactación real de ventana de contexto (> 65 %) y saneamiento contra secretos, rutas privadas y prompt-injection.

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DatabaseSync as NodeSqliteDatabaseSync } from "node:sqlite";
import { neutralizarPromptInjection } from "../rutinas/absorcion-fuentes.js";
import {
  contieneSecretoCaseInsensitiveV4,
  esObjetoPlanoSeguroV4,
  sanearMultilineaSinSecretosV4,
  sanearTextoSinSecretosV4,
} from "./boveda-llaves-nube.js";

export type MotorPersistenciaV4 = "sqlite-wal" | "json-atomico" | "memoria";
export type TipoArtefactoV4 = "html-interactivo" | "svg-diagrama" | "documento-md" | "codigo";
export type CategoriaMemoriaV4 = "preferencia" | "decision" | "hecho" | "regla";
export interface MemoriaPortableV4 {
  readonly id: string; readonly proyectoId: string | null; readonly categoria: CategoriaMemoriaV4;
  readonly contenido: string; readonly origenModelo: string | null; readonly activa: boolean;
  readonly creadoEn: string; readonly actualizadoEn: string;
}
export interface ArchivoProyectoV4 { readonly nombre: string; readonly contenido: string }
export interface ProyectoV4 {
  readonly id: string; readonly nombre: string; readonly descripcion: string; readonly instrucciones: string;
  readonly archivos: readonly ArchivoProyectoV4[]; readonly creadoEn: string; readonly actualizadoEn: string;
}
export interface HiloResumenV4 {
  readonly id: string; readonly titulo: string; readonly proyectoId: string | null; readonly padreHiloId: string | null;
  readonly modeloId: string; readonly esfuerzoId: string; readonly totalMensajes: number; readonly creadoEn: string; readonly actualizadoEn: string;
}
export interface PasoHerramientaMensajeV4 {
  readonly id: string; readonly nombre: string; readonly ok: boolean; readonly resumen: string;
  readonly citas?: readonly { readonly titulo: string; readonly url: string }[]; readonly salida?: string;
}
export interface UsoMensajeV4 {
  readonly ttftMs: number; readonly duracionMs: number; readonly tokensEntrada: number; readonly tokensSalida: number;
  readonly tokensCache: number; readonly tokensPorSegundo: number; readonly costoUsd: number;
}
export interface ArtefactoV4 {
  readonly id: string; readonly titulo: string; readonly tipo: TipoArtefactoV4; readonly lenguaje: string;
  readonly codigo: string; readonly vistaUrl?: string; readonly sha256: string; readonly version: number;
  readonly hiloId?: string | null; readonly creadoEn: string;
}
export interface MensajeV4 {
  readonly id: string; readonly hiloId: string; readonly rol: "usuario" | "asistente"; readonly contenido: string;
  readonly pensamiento?: string; readonly herramientas?: readonly PasoHerramientaMensajeV4[];
  readonly artefactoId?: string | null; readonly uso?: UsoMensajeV4 | null; readonly creadoEn: string;
}
export interface ResumenGastoV4 {
  readonly hoyUsd: number; readonly mesUsd: number; readonly limiteDiarioUsd: number; readonly limiteMensualUsd: number;
}
export interface VentanaContextoV4 {
  readonly mensajes: readonly { readonly rol: "user" | "assistant"; readonly contenido: string }[];
  readonly compactado: boolean; readonly resumenPrevio: string | null; readonly tokensEstimados: number;
}
export interface OpcionesAlmacenV4 {
  readonly rutaArchivo?: string; readonly soloMemoria?: boolean; readonly ahora?: () => Date;
  readonly tokensOcultos?: () => readonly string[];
}
interface RegistroGastoInterno {
  readonly id: string; readonly hiloId: string | null; readonly proveedor: string; readonly modeloId: string;
  readonly tokensEntrada: number; readonly tokensSalida: number; readonly tokensCache: number;
  readonly costoUsd: number; readonly creadoEn: string;
}
export interface AlmacenConversacionesV4 {
  readonly motorPersistencia: MotorPersistenciaV4;
  readonly listarProyectos: () => readonly ProyectoV4[];
  readonly obtenerProyecto: (id: string) => ProyectoV4 | null;
  readonly crearProyecto: (e: { readonly nombre: string; readonly descripcion?: string; readonly instrucciones?: string; readonly archivos?: readonly ArchivoProyectoV4[] }) => { readonly ok: true; readonly proyecto: ProyectoV4 } | { readonly ok: false; readonly error: string };
  readonly actualizarProyecto: (id: string, p: { readonly nombre?: string; readonly descripcion?: string; readonly instrucciones?: string; readonly archivos?: readonly ArchivoProyectoV4[] }) => { readonly ok: true; readonly proyecto: ProyectoV4 } | { readonly ok: false; readonly error: string };
  readonly eliminarProyecto: (id: string) => boolean;
  readonly listarHilos: (f?: { readonly q?: string; readonly proyectoId?: string }) => readonly HiloResumenV4[];
  readonly obtenerHilo: (id: string) => HiloResumenV4 | null;
  readonly crearHilo: (e?: { readonly titulo?: string; readonly proyectoId?: string | null; readonly padreHiloId?: string | null; readonly modeloId?: string; readonly esfuerzoId?: string }) => HiloResumenV4;
  readonly actualizarHilo: (id: string, p: { readonly titulo?: string; readonly proyectoId?: string | null; readonly modeloId?: string; readonly esfuerzoId?: string }) => HiloResumenV4 | null;
  readonly eliminarHilo: (id: string) => boolean;
  readonly listarMensajes: (hiloId: string) => readonly MensajeV4[];
  readonly agregarMensaje: (e: Omit<MensajeV4, "id" | "creadoEn"> & { readonly id?: string }) => MensajeV4;
  readonly ramificarHilo: (hiloId: string, hastaMensajeId: string) => { readonly ok: true; readonly hilo: HiloResumenV4; readonly mensajes: readonly MensajeV4[] } | { readonly ok: false; readonly error: string };
  readonly listarArtefactos: (hiloId?: string) => readonly ArtefactoV4[];
  readonly guardarArtefacto: (a: ArtefactoV4) => ArtefactoV4;
  readonly registrarGasto: (e: Omit<RegistroGastoInterno, "id" | "creadoEn">) => void;
  readonly obtenerResumenGasto: () => ResumenGastoV4;
  readonly actualizarLimitesGasto: (p: { readonly limiteDiarioUsd?: number; readonly limiteMensualUsd?: number }) => { readonly ok: true; readonly gasto: ResumenGastoV4 } | { readonly ok: false; readonly error: string };
  readonly obtenerConteos: () => { readonly hilos: number; readonly proyectos: number; readonly artefactos: number; readonly memorias: number };
  readonly listarMemorias: (opts?: { readonly proyectoId?: string | null; readonly soloActivas?: boolean }) => readonly MemoriaPortableV4[];
  readonly guardarMemoria: (e: { readonly contenido: string; readonly categoria?: CategoriaMemoriaV4; readonly proyectoId?: string | null; readonly origenModelo?: string | null }) => { readonly ok: true; readonly memoria: MemoriaPortableV4 } | { readonly ok: false; readonly error: string };
  readonly actualizarMemoria: (id: string, p: { readonly activa?: boolean; readonly contenido?: string; readonly categoria?: CategoriaMemoriaV4 }) => { readonly ok: true; readonly memoria: MemoriaPortableV4 } | { readonly ok: false; readonly error: string };
  readonly eliminarMemoria: (id: string) => boolean;
  readonly construirVentanaContexto: (hiloId: string, limiteTokensContexto?: number) => VentanaContextoV4;
  readonly cerrar: () => void;
}

const RE_ID_V4 = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,95}$/;
const RE_CONTROL_RUTA = /[\x00-\x1f\x7f]/;
const RE_CONTROL_BIDI_MEM = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const RE_RUTA_PRIVADA_MEM = /(?:\/(?:home|users|root)(?![a-z0-9_-])|[a-z]:\\users(?![a-z0-9_-])|~[\\/])/i;
const RE_GPU_LOCAL_MEM = /(?:\b(?:ollama|vllm|llamacpp|llama\.cpp|lmstudio|lm-studio|localai|local-ai|mlx|koboldcpp|gpt4all|localhost)\b|\.gguf\b|\bgguf\b|\.(?:lan|local|home|internal)\b|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])/i;
const CATEGORIAS_MEMORIA_V4 = new Set<CategoriaMemoriaV4>(["preferencia", "decision", "hecho", "regla"]);
const MAX_MEMORIAS_V4 = 120;
const requireCjs = createRequire(import.meta.url);
const crearIdV4 = (p: string): string => `${p}-${randomBytes(6).toString("hex")}`;
const estimarTokens = (t: string): number => Math.max(1, Math.ceil(t.length / 4));
const redondearUsd = (v: number): number => Math.round(Math.max(0, v) * 1_000_000) / 1_000_000;
const parseJsonSeguro = <T>(raw: unknown, def: T): T => {
  if (typeof raw !== "string" || !raw) return def;
  try { return JSON.parse(raw) as T; } catch { return def; }
};

function abrirSqliteSiDisponible(ruta: string): NodeSqliteDatabaseSync | null {
  try {
    const mod = requireCjs("node:sqlite") as { DatabaseSync?: new (r: string) => NodeSqliteDatabaseSync };
    if (typeof mod.DatabaseSync !== "function") return null;
    const db = new mod.DatabaseSync(ruta);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
    return db;
  } catch { return null; }
}

function normalizarArchivos(archivos: readonly ArchivoProyectoV4[] | undefined, tokens: readonly string[]): readonly ArchivoProyectoV4[] {
  if (!Array.isArray(archivos)) return [];
  const res: ArchivoProyectoV4[] = [];
  for (const a of archivos.slice(0, 24)) {
    if (!a || typeof a.nombre !== "string" || typeof a.contenido !== "string") continue;
    const nombre = sanearTextoSinSecretosV4(a.nombre, tokens, 120);
    if (!nombre) continue;
    const limpio = sanearMultilineaSinSecretosV4(a.contenido, tokens, 32_000);
    res.push({ nombre, contenido: neutralizarPromptInjection(limpio, 32_000).textoNeutralizado });
  }
  return res;
}

const SQL_ESQUEMA_V4 = `
CREATE TABLE IF NOT EXISTS proyectos_v4 (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, descripcion TEXT NOT NULL, instrucciones TEXT NOT NULL, archivos_json TEXT NOT NULL, creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hilos_v4 (id TEXT PRIMARY KEY, titulo TEXT NOT NULL, proyecto_id TEXT, padre_hilo_id TEXT, modelo_id TEXT NOT NULL, esfuerzo_id TEXT NOT NULL, creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mensajes_v4 (id TEXT PRIMARY KEY, hilo_id TEXT NOT NULL, rol TEXT NOT NULL, contenido TEXT NOT NULL, pensamiento TEXT, herramientas_json TEXT, artefacto_id TEXT, uso_json TEXT, creado_en TEXT NOT NULL, FOREIGN KEY(hilo_id) REFERENCES hilos_v4(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS idx_mensajes_v4_hilo ON mensajes_v4(hilo_id, creado_en);
CREATE TABLE IF NOT EXISTS artefactos_v4 (id TEXT PRIMARY KEY, hilo_id TEXT, titulo TEXT NOT NULL, tipo TEXT NOT NULL, lenguaje TEXT NOT NULL, codigo TEXT NOT NULL, vista_url TEXT, sha256 TEXT NOT NULL, version INTEGER NOT NULL, creado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gasto_v4 (id TEXT PRIMARY KEY, hilo_id TEXT, proveedor TEXT NOT NULL, modelo_id TEXT NOT NULL, tokens_entrada INTEGER NOT NULL, tokens_salida INTEGER NOT NULL, tokens_cache INTEGER NOT NULL, costo_usd REAL NOT NULL, creado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS config_v4 (clave TEXT PRIMARY KEY, valor TEXT NOT NULL, actualizado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memorias_v4 (id TEXT PRIMARY KEY, proyecto_id TEXT, categoria TEXT NOT NULL, contenido TEXT NOT NULL, origen_modelo TEXT, activa INTEGER NOT NULL DEFAULT 1, creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL);`;

/** Crea el almacén conversacional Esme v4 (SQLite WAL por defecto, respaldo JSON atómico o memoria). */
export function crearAlmacenConversacionesV4(opciones: OpcionesAlmacenV4 = {}): AlmacenConversacionesV4 {
  const ahora = opciones.ahora ?? (() => new Date());
  const obtenerTokens = opciones.tokensOcultos ?? (() => []);
  const proyectos = new Map<string, ProyectoV4>();
  const hilos = new Map<string, Omit<HiloResumenV4, "totalMensajes">>();
  const mensajesPorHilo = new Map<string, MensajeV4[]>();
  const artefactos = new Map<string, ArtefactoV4>();
  const memorias = new Map<string, MemoriaPortableV4>();
  const gastos: RegistroGastoInterno[] = [];
  let limiteDiarioUsd = 10;
  let limiteMensualUsd = 100;
  let db: NodeSqliteDatabaseSync | null = null;
  let rutaJson: string | null = null;
  let motorPersistencia: MotorPersistenciaV4 = "memoria";

  if (!opciones.soloMemoria && typeof opciones.rutaArchivo === "string" && opciones.rutaArchivo.trim().length > 0) {
    if (RE_CONTROL_RUTA.test(opciones.rutaArchivo) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(opciones.rutaArchivo)) {
      throw new Error("Ruta de almacén v4 rechazada por control o traversal '..'.");
    }
    const rutaResuelta = path.resolve(opciones.rutaArchivo);
    mkdirSync(path.dirname(rutaResuelta), { recursive: true, mode: 0o700 });
    if (existsSync(rutaResuelta) && lstatSync(rutaResuelta).isSymbolicLink()) throw new Error("Almacén v4 rechazado por symlink.");
    db = abrirSqliteSiDisponible(rutaResuelta);
    if (db) {
      motorPersistencia = "sqlite-wal";
      db.exec(SQL_ESQUEMA_V4);
      try { db.exec("ALTER TABLE hilos_v4 ADD COLUMN padre_hilo_id TEXT"); } catch { /* ya existe */ }
      for (const r of db.prepare("SELECT * FROM proyectos_v4").all() as Record<string, unknown>[]) {
        proyectos.set(String(r.id), { id: String(r.id), nombre: String(r.nombre), descripcion: String(r.descripcion), instrucciones: String(r.instrucciones), archivos: parseJsonSeguro<ArchivoProyectoV4[]>(r.archivos_json, []), creadoEn: String(r.creado_en), actualizadoEn: String(r.actualizado_en) });
      }
      for (const r of db.prepare("SELECT * FROM hilos_v4").all() as Record<string, unknown>[]) {
        hilos.set(String(r.id), { id: String(r.id), titulo: String(r.titulo), proyectoId: r.proyecto_id ? String(r.proyecto_id) : null, padreHiloId: r.padre_hilo_id ? String(r.padre_hilo_id) : null, modeloId: String(r.modelo_id), esfuerzoId: String(r.esfuerzo_id), creadoEn: String(r.creado_en), actualizadoEn: String(r.actualizado_en) });
      }
      for (const r of db.prepare("SELECT * FROM mensajes_v4 ORDER BY rowid ASC").all() as Record<string, unknown>[]) {
        const hid = String(r.hilo_id);
        const lista = mensajesPorHilo.get(hid) ?? [];
        lista.push({
          id: String(r.id), hiloId: hid, rol: r.rol === "asistente" ? "asistente" : "usuario", contenido: String(r.contenido),
          ...(typeof r.pensamiento === "string" ? { pensamiento: r.pensamiento } : {}),
          ...(typeof r.herramientas_json === "string" ? { herramientas: parseJsonSeguro<PasoHerramientaMensajeV4[]>(r.herramientas_json, []) } : {}),
          ...(r.artefacto_id ? { artefactoId: String(r.artefacto_id) } : {}),
          ...(typeof r.uso_json === "string" ? { uso: parseJsonSeguro<UsoMensajeV4 | null>(r.uso_json, null) } : {}),
          creadoEn: String(r.creado_en),
        });
        mensajesPorHilo.set(hid, lista);
      }
      for (const r of db.prepare("SELECT * FROM artefactos_v4").all() as Record<string, unknown>[]) {
        artefactos.set(String(r.id), {
          id: String(r.id), titulo: String(r.titulo), tipo: String(r.tipo) as TipoArtefactoV4, lenguaje: String(r.lenguaje), codigo: String(r.codigo),
          ...(typeof r.vista_url === "string" ? { vistaUrl: r.vista_url } : {}), sha256: String(r.sha256), version: Number(r.version) || 1,
          hiloId: r.hilo_id ? String(r.hilo_id) : null, creadoEn: String(r.creado_en),
        });
      }
      for (const r of db.prepare("SELECT * FROM gasto_v4").all() as Record<string, unknown>[]) {
        gastos.push({ id: String(r.id), hiloId: r.hilo_id ? String(r.hilo_id) : null, proveedor: String(r.proveedor), modeloId: String(r.modelo_id), tokensEntrada: Number(r.tokens_entrada) || 0, tokensSalida: Number(r.tokens_salida) || 0, tokensCache: Number(r.tokens_cache) || 0, costoUsd: Number(r.costo_usd) || 0, creadoEn: String(r.creado_en) });
      }
      for (const r of db.prepare("SELECT clave, valor FROM config_v4").all() as Record<string, unknown>[]) {
        const n = Number(r.valor);
        if (r.clave === "limiteDiarioUsd" && Number.isFinite(n) && n > 0) limiteDiarioUsd = n;
        if (r.clave === "limiteMensualUsd" && Number.isFinite(n) && n > 0) limiteMensualUsd = n;
      }
      for (const r of db.prepare("SELECT * FROM memorias_v4").all() as Record<string, unknown>[]) {
        const cat = String(r.categoria) as CategoriaMemoriaV4;
        memorias.set(String(r.id), {
          id: String(r.id), proyectoId: r.proyecto_id ? String(r.proyecto_id) : null,
          categoria: CATEGORIAS_MEMORIA_V4.has(cat) ? cat : "decision",
          contenido: String(r.contenido), origenModelo: r.origen_modelo ? String(r.origen_modelo) : null,
          activa: Number(r.activa) !== 0, creadoEn: String(r.creado_en), actualizadoEn: String(r.actualizado_en),
        });
      }
    } else {
      motorPersistencia = "json-atomico";
      rutaJson = rutaResuelta.endsWith(".json") ? rutaResuelta : `${rutaResuelta}.json`;
      if (existsSync(rutaJson) && !lstatSync(rutaJson).isSymbolicLink()) {
        const raw = parseJsonSeguro<Record<string, unknown>>(readFileSync(rutaJson, "utf8"), {});
        if (Array.isArray(raw.proyectos)) for (const p of raw.proyectos as ProyectoV4[]) proyectos.set(p.id, p);
        if (Array.isArray(raw.hilos)) for (const h of raw.hilos as Omit<HiloResumenV4, "totalMensajes">[]) hilos.set(h.id, h);
        if (Array.isArray(raw.mensajes)) for (const m of raw.mensajes as MensajeV4[]) { const l = mensajesPorHilo.get(m.hiloId) ?? []; l.push(m); mensajesPorHilo.set(m.hiloId, l); }
        if (Array.isArray(raw.artefactos)) for (const a of raw.artefactos as ArtefactoV4[]) artefactos.set(a.id, a);
        if (Array.isArray(raw.memorias)) for (const mem of raw.memorias as MemoriaPortableV4[]) memorias.set(mem.id, mem);
        if (Array.isArray(raw.gastos)) gastos.push(...(raw.gastos as RegistroGastoInterno[]));
        if (esObjetoPlanoSeguroV4(raw.config)) {
          if (typeof raw.config.limiteDiarioUsd === "number") limiteDiarioUsd = raw.config.limiteDiarioUsd;
          if (typeof raw.config.limiteMensualUsd === "number") limiteMensualUsd = raw.config.limiteMensualUsd;
        }
      }
    }
  }

  const guardarJson = (): void => {
    if (!rutaJson) return;
    const tmp = `${rutaJson}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
    writeFileSync(tmp, JSON.stringify({ proyectos: [...proyectos.values()], hilos: [...hilos.values()], mensajes: [...mensajesPorHilo.values()].flat(), artefactos: [...artefactos.values()], memorias: [...memorias.values()], gastos, config: { limiteDiarioUsd, limiteMensualUsd } }), { encoding: "utf8", mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, rutaJson);
  };
  const aResumen = (h: Omit<HiloResumenV4, "totalMensajes">): HiloResumenV4 => ({ ...h, totalMensajes: (mensajesPorHilo.get(h.id) ?? []).length });
  const obtenerResumenGasto = (): ResumenGastoV4 => {
    const iso = ahora().toISOString();
    const dia = iso.slice(0, 10);
    const mes = iso.slice(0, 7);
    let hoy = 0; let totalMes = 0;
    for (const g of gastos) { if (g.creadoEn.startsWith(mes)) totalMes += g.costoUsd; if (g.creadoEn.startsWith(dia)) hoy += g.costoUsd; }
    return { hoyUsd: redondearUsd(hoy), mesUsd: redondearUsd(totalMes), limiteDiarioUsd, limiteMensualUsd };
  };

  const almacen: AlmacenConversacionesV4 = {
    motorPersistencia,
    listarProyectos: () => [...proyectos.values()].sort((a, b) => b.actualizadoEn.localeCompare(a.actualizadoEn)),
    obtenerProyecto: (id) => (RE_ID_V4.test(id) ? proyectos.get(id) ?? null : null),
    crearProyecto(e) {
      const tokens = obtenerTokens();
      const nombre = sanearTextoSinSecretosV4(e.nombre, tokens, 120);
      if (nombre.length < 2) return { ok: false, error: "Nombre de proyecto mínimo 2 caracteres." };
      const iso = ahora().toISOString();
      const proyecto: ProyectoV4 = {
        id: crearIdV4("proy"), nombre, descripcion: sanearTextoSinSecretosV4(e.descripcion ?? "", tokens, 480),
        instrucciones: neutralizarPromptInjection(sanearMultilineaSinSecretosV4(e.instrucciones ?? "", tokens, 8_000), 8_000).textoNeutralizado,
        archivos: normalizarArchivos(e.archivos, tokens), creadoEn: iso, actualizadoEn: iso,
      };
      proyectos.set(proyecto.id, proyecto);
      if (db) db.prepare("INSERT INTO proyectos_v4 VALUES (?,?,?,?,?,?,?)").run(proyecto.id, proyecto.nombre, proyecto.descripcion, proyecto.instrucciones, JSON.stringify(proyecto.archivos), proyecto.creadoEn, proyecto.actualizadoEn);
      else guardarJson();
      return { ok: true, proyecto };
    },
    actualizarProyecto(id, p) {
      const act = almacen.obtenerProyecto(id);
      if (!act) return { ok: false, error: "Proyecto no encontrado." };
      const tokens = obtenerTokens();
      const nombre = p.nombre !== undefined ? sanearTextoSinSecretosV4(p.nombre, tokens, 120) : act.nombre;
      if (nombre.length < 2) return { ok: false, error: "Nombre de proyecto inválido." };
      const proyecto: ProyectoV4 = {
        ...act, nombre, descripcion: p.descripcion !== undefined ? sanearTextoSinSecretosV4(p.descripcion, tokens, 480) : act.descripcion,
        instrucciones: p.instrucciones !== undefined ? neutralizarPromptInjection(sanearMultilineaSinSecretosV4(p.instrucciones, tokens, 8_000), 8_000).textoNeutralizado : act.instrucciones,
        archivos: p.archivos !== undefined ? normalizarArchivos(p.archivos, tokens) : act.archivos, actualizadoEn: ahora().toISOString(),
      };
      proyectos.set(id, proyecto);
      if (db) db.prepare("UPDATE proyectos_v4 SET nombre=?,descripcion=?,instrucciones=?,archivos_json=?,actualizado_en=? WHERE id=?").run(proyecto.nombre, proyecto.descripcion, proyecto.instrucciones, JSON.stringify(proyecto.archivos), proyecto.actualizadoEn, id);
      else guardarJson();
      return { ok: true, proyecto };
    },
    eliminarProyecto(id) {
      if (!proyectos.delete(id)) return false;
      for (const [hid, h] of hilos.entries()) if (h.proyectoId === id) hilos.set(hid, { ...h, proyectoId: null });
      for (const [mid, m] of memorias.entries()) if (m.proyectoId === id) memorias.set(mid, { ...m, proyectoId: null });
      if (db) {
        db.prepare("UPDATE hilos_v4 SET proyecto_id = NULL WHERE proyecto_id = ?").run(id);
        db.prepare("UPDATE memorias_v4 SET proyecto_id = NULL WHERE proyecto_id = ?").run(id);
        db.prepare("DELETE FROM proyectos_v4 WHERE id = ?").run(id);
      } else guardarJson();
      return true;
    },
    listarHilos(f = {}) {
      const q = (f.q ?? "").trim().toLowerCase();
      const pid = f.proyectoId?.trim() || "";
      return [...hilos.values()]
        .filter((h) => (!pid || h.proyectoId === pid) && (!q || h.titulo.toLowerCase().includes(q) || (mensajesPorHilo.get(h.id) ?? []).some((m) => m.contenido.toLowerCase().includes(q))))
        .map(aResumen).sort((a, b) => b.actualizadoEn.localeCompare(a.actualizadoEn));
    },
    obtenerHilo: (id) => (RE_ID_V4.test(id) && hilos.has(id) ? aResumen(hilos.get(id)!) : null),
    crearHilo(e = {}) {
      const tokens = obtenerTokens();
      const iso = ahora().toISOString();
      const h: Omit<HiloResumenV4, "totalMensajes"> = {
        id: crearIdV4("hilo"), titulo: sanearTextoSinSecretosV4(e.titulo?.trim() || "Nuevo chat", tokens, 120) || "Nuevo chat",
        proyectoId: e.proyectoId && proyectos.has(e.proyectoId) ? e.proyectoId : null,
        padreHiloId: e.padreHiloId && hilos.has(e.padreHiloId) ? e.padreHiloId : null,
        modeloId: sanearTextoSinSecretosV4(e.modeloId?.trim() || "esme/auto", tokens, 80) || "esme/auto",
        esfuerzoId: sanearTextoSinSecretosV4(e.esfuerzoId?.trim() || "equilibrado", tokens, 40) || "equilibrado",
        creadoEn: iso, actualizadoEn: iso,
      };
      hilos.set(h.id, h);
      if (db) db.prepare("INSERT INTO hilos_v4 VALUES (?,?,?,?,?,?,?,?)").run(h.id, h.titulo, h.proyectoId, h.padreHiloId, h.modeloId, h.esfuerzoId, h.creadoEn, h.actualizadoEn);
      else guardarJson();
      return aResumen(h);
    },
    actualizarHilo(id, p) {
      const act = hilos.get(id);
      if (!act) return null;
      const tokens = obtenerTokens();
      const h: Omit<HiloResumenV4, "totalMensajes"> = {
        ...act,
        titulo: p.titulo !== undefined ? sanearTextoSinSecretosV4(p.titulo, tokens, 120) || act.titulo : act.titulo,
        proyectoId: p.proyectoId !== undefined ? (p.proyectoId && proyectos.has(p.proyectoId) ? p.proyectoId : null) : act.proyectoId,
        modeloId: p.modeloId !== undefined ? sanearTextoSinSecretosV4(p.modeloId, tokens, 80) || act.modeloId : act.modeloId,
        esfuerzoId: p.esfuerzoId !== undefined ? sanearTextoSinSecretosV4(p.esfuerzoId, tokens, 40) || act.esfuerzoId : act.esfuerzoId,
        actualizadoEn: ahora().toISOString(),
      };
      hilos.set(id, h);
      if (db) db.prepare("UPDATE hilos_v4 SET titulo=?,proyecto_id=?,modelo_id=?,esfuerzo_id=?,actualizado_en=? WHERE id=?").run(h.titulo, h.proyectoId, h.modeloId, h.esfuerzoId, h.actualizadoEn, id);
      else guardarJson();
      return aResumen(h);
    },
    eliminarHilo(id) {
      if (!hilos.delete(id)) return false;
      mensajesPorHilo.delete(id);
      if (db) db.prepare("DELETE FROM hilos_v4 WHERE id = ?").run(id);
      else guardarJson();
      return true;
    },
    listarMensajes: (hid) => (RE_ID_V4.test(hid) ? [...(mensajesPorHilo.get(hid) ?? [])] : []),
    agregarMensaje(e) {
      const tokens = obtenerTokens();
      const iso = ahora().toISOString();
      const msg: MensajeV4 = {
        id: e.id && RE_ID_V4.test(e.id) ? e.id : crearIdV4("msg"), hiloId: e.hiloId, rol: e.rol,
        contenido: sanearMultilineaSinSecretosV4(e.contenido, tokens, 64_000),
        ...(e.pensamiento ? { pensamiento: sanearMultilineaSinSecretosV4(e.pensamiento, tokens, 32_000) } : {}),
        ...(e.herramientas && e.herramientas.length > 0 ? { herramientas: e.herramientas } : {}),
        ...(e.artefactoId ? { artefactoId: e.artefactoId } : {}),
        ...(e.uso ? { uso: e.uso } : {}), creadoEn: iso,
      };
      const lista = mensajesPorHilo.get(msg.hiloId) ?? [];
      lista.push(msg);
      mensajesPorHilo.set(msg.hiloId, lista);
      const h = hilos.get(msg.hiloId);
      if (h) {
        const upd = { ...h, titulo: h.titulo === "Nuevo chat" && msg.rol === "usuario" ? sanearTextoSinSecretosV4(msg.contenido, tokens, 64) || h.titulo : h.titulo, actualizadoEn: iso };
        hilos.set(msg.hiloId, upd);
        if (db) db.prepare("UPDATE hilos_v4 SET titulo=?,actualizado_en=? WHERE id=?").run(upd.titulo, upd.actualizadoEn, msg.hiloId);
      }
      if (db) db.prepare("INSERT INTO mensajes_v4 VALUES (?,?,?,?,?,?,?,?,?)").run(msg.id, msg.hiloId, msg.rol, msg.contenido, msg.pensamiento ?? null, msg.herramientas ? JSON.stringify(msg.herramientas) : null, msg.artefactoId ?? null, msg.uso ? JSON.stringify(msg.uso) : null, msg.creadoEn);
      else guardarJson();
      return msg;
    },
    ramificarHilo(hiloId, hastaMensajeId) {
      const orig = hilos.get(hiloId);
      if (!orig) return { ok: false, error: "Hilo origen no encontrado." };
      const msgs = mensajesPorHilo.get(hiloId) ?? [];
      const idx = msgs.findIndex((m) => m.id === hastaMensajeId);
      if (idx < 0) return { ok: false, error: "Mensaje punto de ramificación no encontrado." };
      const nuevo = almacen.crearHilo({ titulo: `${orig.titulo.slice(0, 90)} (rama)`, proyectoId: orig.proyectoId, padreHiloId: orig.id, modeloId: orig.modeloId, esfuerzoId: orig.esfuerzoId });
      const copiados = msgs.slice(0, idx + 1).map((m) => almacen.agregarMensaje({
        hiloId: nuevo.id, rol: m.rol, contenido: m.contenido,
        ...(m.pensamiento ? { pensamiento: m.pensamiento } : {}), ...(m.herramientas ? { herramientas: m.herramientas } : {}),
        ...(m.artefactoId ? { artefactoId: m.artefactoId } : {}), ...(m.uso ? { uso: m.uso } : {}),
      }));
      return { ok: true, hilo: almacen.obtenerHilo(nuevo.id)!, mensajes: copiados };
    },
    listarArtefactos: (hid) => [...artefactos.values()].filter((a) => !hid || a.hiloId === hid).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn)),
    guardarArtefacto(art) {
      artefactos.set(art.id, art);
      if (db) db.prepare("INSERT OR REPLACE INTO artefactos_v4 VALUES (?,?,?,?,?,?,?,?,?,?)").run(art.id, art.hiloId ?? null, art.titulo, art.tipo, art.lenguaje, art.codigo, art.vistaUrl ?? null, art.sha256, art.version, art.creadoEn);
      else guardarJson();
      return art;
    },
    registrarGasto(e) {
      const reg: RegistroGastoInterno = { id: crearIdV4("gasto"), ...e, costoUsd: redondearUsd(e.costoUsd), creadoEn: ahora().toISOString() };
      gastos.push(reg);
      if (db) db.prepare("INSERT INTO gasto_v4 VALUES (?,?,?,?,?,?,?,?,?)").run(reg.id, reg.hiloId, reg.proveedor, reg.modeloId, reg.tokensEntrada, reg.tokensSalida, reg.tokensCache, reg.costoUsd, reg.creadoEn);
      else guardarJson();
    },
    obtenerResumenGasto,
    actualizarLimitesGasto(p) {
      if (p.limiteDiarioUsd !== undefined) {
        if (typeof p.limiteDiarioUsd !== "number" || !Number.isFinite(p.limiteDiarioUsd) || p.limiteDiarioUsd <= 0 || p.limiteDiarioUsd > 10_000) return { ok: false, error: "limiteDiarioUsd inválido (0..10000]." };
        limiteDiarioUsd = Math.round(p.limiteDiarioUsd * 100) / 100;
      }
      if (p.limiteMensualUsd !== undefined) {
        if (typeof p.limiteMensualUsd !== "number" || !Number.isFinite(p.limiteMensualUsd) || p.limiteMensualUsd <= 0 || p.limiteMensualUsd > 100_000) return { ok: false, error: "limiteMensualUsd inválido (0..100000]." };
        limiteMensualUsd = Math.round(p.limiteMensualUsd * 100) / 100;
      }
      const iso = ahora().toISOString();
      if (db) {
        db.prepare("INSERT OR REPLACE INTO config_v4 VALUES (?,?,?)").run("limiteDiarioUsd", String(limiteDiarioUsd), iso);
        db.prepare("INSERT OR REPLACE INTO config_v4 VALUES (?,?,?)").run("limiteMensualUsd", String(limiteMensualUsd), iso);
      } else guardarJson();
      return { ok: true, gasto: obtenerResumenGasto() };
    },
    obtenerConteos: () => ({
      hilos: hilos.size,
      proyectos: proyectos.size,
      artefactos: artefactos.size,
      memorias: [...memorias.values()].filter((m) => m.activa).length,
    }),
    listarMemorias(opts = {}) {
      const pid = opts.proyectoId?.trim() || null;
      return [...memorias.values()]
        .filter((m) => (!opts.soloActivas || m.activa) && (!pid || m.proyectoId === null || m.proyectoId === pid))
        .sort((a, b) => b.actualizadoEn.localeCompare(a.actualizadoEn));
    },
    guardarMemoria(e) {
      const tokens = obtenerTokens();
      if (typeof e.contenido !== "string" || !e.contenido.trim() || e.contenido.trim().length > 600) {
        return { ok: false, error: "Campo 'contenido' requerido (1..600 caracteres)." };
      }
      if (RE_CONTROL_BIDI_MEM.test(e.contenido)) return { ok: false, error: "Memoria rechazada por caracteres de control o bidi." };
      if (contieneSecretoCaseInsensitiveV4(e.contenido, tokens)) return { ok: false, error: "Memoria rechazada fail-closed por secreto detectado." };
      if (RE_RUTA_PRIVADA_MEM.test(e.contenido)) return { ok: false, error: "Memoria rechazada fail-closed por ruta privada." };
      if (RE_GPU_LOCAL_MEM.test(e.contenido)) return { ok: false, error: "Política cero GPU local: referencia local prohibida en memoria." };
      if (memorias.size >= MAX_MEMORIAS_V4) return { ok: false, error: `Límite máximo de ${MAX_MEMORIAS_V4} notas en memoria alcanzado.` };
      const cat = e.categoria ?? "decision";
      if (!CATEGORIAS_MEMORIA_V4.has(cat)) return { ok: false, error: "Categoría de memoria inválida." };
      const limpio = neutralizarPromptInjection(sanearTextoSinSecretosV4(e.contenido, tokens, 600), 600).textoNeutralizado.trim();
      if (!limpio) return { ok: false, error: "Contenido de memoria vacío tras saneamiento." };
      const iso = ahora().toISOString();
      const mem: MemoriaPortableV4 = {
        id: crearIdV4("mem"),
        proyectoId: e.proyectoId && proyectos.has(e.proyectoId) ? e.proyectoId : null,
        categoria: cat,
        contenido: limpio,
        origenModelo: e.origenModelo ? sanearTextoSinSecretosV4(e.origenModelo, tokens, 80) || null : null,
        activa: true,
        creadoEn: iso,
        actualizadoEn: iso,
      };
      memorias.set(mem.id, mem);
      if (db) db.prepare("INSERT INTO memorias_v4 VALUES (?,?,?,?,?,?,?,?)").run(mem.id, mem.proyectoId, mem.categoria, mem.contenido, mem.origenModelo, 1, mem.creadoEn, mem.actualizadoEn);
      else guardarJson();
      return { ok: true, memoria: mem };
    },
    actualizarMemoria(id, p) {
      const act = RE_ID_V4.test(id) ? memorias.get(id) : undefined;
      if (!act) return { ok: false, error: "Nota de memoria no encontrada." };
      const tokens = obtenerTokens();
      let contenido = act.contenido;
      if (p.contenido !== undefined) {
        if (typeof p.contenido !== "string" || !p.contenido.trim() || p.contenido.trim().length > 600) {
          return { ok: false, error: "Campo 'contenido' inválido (1..600 caracteres)." };
        }
        if (RE_CONTROL_BIDI_MEM.test(p.contenido)) return { ok: false, error: "Memoria rechazada por caracteres de control o bidi." };
        if (contieneSecretoCaseInsensitiveV4(p.contenido, tokens)) return { ok: false, error: "Memoria rechazada fail-closed por secreto detectado." };
        if (RE_RUTA_PRIVADA_MEM.test(p.contenido)) return { ok: false, error: "Memoria rechazada fail-closed por ruta privada." };
        if (RE_GPU_LOCAL_MEM.test(p.contenido)) return { ok: false, error: "Política cero GPU local: referencia local prohibida en memoria." };
        contenido = neutralizarPromptInjection(sanearTextoSinSecretosV4(p.contenido, tokens, 600), 600).textoNeutralizado.trim();
        if (!contenido) return { ok: false, error: "Contenido vacío tras saneamiento." };
      }
      const categoria = p.categoria ?? act.categoria;
      if (!CATEGORIAS_MEMORIA_V4.has(categoria)) return { ok: false, error: "Categoría de memoria inválida." };
      const activa = typeof p.activa === "boolean" ? p.activa : act.activa;
      const upd: MemoriaPortableV4 = { ...act, contenido, categoria, activa, actualizadoEn: ahora().toISOString() };
      memorias.set(id, upd);
      if (db) db.prepare("UPDATE memorias_v4 SET categoria=?,contenido=?,activa=?,actualizado_en=? WHERE id=?").run(upd.categoria, upd.contenido, upd.activa ? 1 : 0, upd.actualizadoEn, id);
      else guardarJson();
      return { ok: true, memoria: upd };
    },
    eliminarMemoria(id) {
      if (!RE_ID_V4.test(id) || !memorias.delete(id)) return false;
      if (db) db.prepare("DELETE FROM memorias_v4 WHERE id = ?").run(id);
      else guardarJson();
      return true;
    },
    construirVentanaContexto(hiloId, limiteTokensContexto = 128_000) {
      const mapeados = (mensajesPorHilo.get(hiloId) ?? []).map((m) => ({ rol: m.rol === "asistente" ? ("assistant" as const) : ("user" as const), contenido: m.contenido }));
      const total = mapeados.reduce((acc, m) => acc + estimarTokens(m.contenido), 0);
      const umbral = Math.max(256, Math.floor(limiteTokensContexto * 0.65));
      if (total <= umbral || mapeados.length <= 2) return { mensajes: mapeados, compactado: false, resumenPrevio: null, tokensEstimados: total };
      const recientes: { rol: "user" | "assistant"; contenido: string }[] = [];
      const presupuestoRec = Math.floor(umbral * 0.65);
      let usados = 0; let idxCorte = mapeados.length;
      for (let i = mapeados.length - 1; i >= 0; i -= 1) {
        const t = estimarTokens(mapeados[i]!.contenido);
        if (recientes.length >= 2 && usados + t > presupuestoRec) break;
        recientes.unshift(mapeados[i]!);
        usados += t;
        idxCorte = i;
      }
      const antiguos = mapeados.slice(0, idxCorte);
      const resumenPrevio = antiguos.map((m) => `[${m.rol === "user" ? "Usuario" : "Asistente"}] ${m.contenido.replace(/\s+/g, " ").slice(0, 180)}`).join("\n").slice(0, 2_400);
      return { mensajes: recientes, compactado: antiguos.length > 0, resumenPrevio: antiguos.length > 0 ? resumenPrevio : null, tokensEstimados: usados + (antiguos.length > 0 ? estimarTokens(resumenPrevio) : 0) };
    },
    cerrar() { if (db) { try { db.close(); } catch { /* ignorar */ } db = null; } },
  };
  return almacen;
}

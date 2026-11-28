// Detector de bucles estériles y aprendizaje de cadencia «solo en verde»
// (absorbiendo la práctica de `microsoft/TokenEconomizer`, MIT, arXiv 2610.22732).
// - Aprende la cadencia normal de un repositorio (turnos, llamadas a herramientas, ratio lectura/edición
//   y fichas de caché releída) EXCLUSIVAMENTE desde corridas cuyo veredicto final fue verde.
// - Vigila eventos en tiempo real durante un turno: ante un bucle estéril (misma herramienta+objetivo fallando N veces,
//   espiral de lectura sin avance o explosión de fichas de caché releídas sin cambio en diff), genera una intervención
//   quirúrgica de redirección lista para inyectarse en `ColaRumbo` (nunca aborta a ciegas).
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { Evento } from "../contratos/evento.js";
import type { ColaRumbo, Rumbo } from "../contratos/rumbo.js";
import { jsonCanonico, verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";

const CLAVES_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_ARCHIVO_PERFIL_BYTES = 8 * 1024 * 1024;

const HERRAMIENTAS_LECTURA = new Set([
  "read", "leer", "read_file", "grep", "glob", "search", "find", "ls", "list_dir",
  "find_by_name", "grep_search", "view_file", "view_file_outline",
]);
const HERRAMIENTAS_EDICION = new Set([
  "edit", "write", "write_file", "edit_file", "multiedit", "multi_replace_file_content",
  "replace_file_content", "notebookedit", "patch", "apply_patch", "editar", "escribir",
]);

const PATRONES_SECRETO: readonly { readonly rx: RegExp; readonly rep: string | ((m: string, ...args: string[]) => string) }[] = [
  { rx: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, rep: "[REDACTADO]" },
  { rx: /([a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)([^@\s]+)(@)/gi, rep: "$1[REDACTADO]$3" },
  { rx: /\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/-]{8,}=*/gi, rep: "$1[REDACTADO]" },
  { rx: /\b([A-Za-z0-9_.-]*(?:API_?KEY|TOKEN|SECRET|PASS(?:WORD|WD)?|CREDENTIAL)[A-Za-z0-9_.-]*\s*[:=]\s*["']?)([^\s"',;}\]]{4,})/gi, rep: "$1[REDACTADO]" },
  { rx: /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, rep: "[REDACTADO]" },
  { rx: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, rep: "[REDACTADO]" },
  { rx: /\bglpat-[A-Za-z0-9_-]{16,}\b/g, rep: "[REDACTADO]" },
  { rx: /\bAIza[0-9A-Za-z_-]{20,}\b/g, rep: "[REDACTADO]" },
  { rx: /\bAKIA[0-9A-Z]{16}\b/g, rep: "[REDACTADO]" },
  { rx: /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g, rep: "[REDACTADO]" },
  { rx: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, rep: "[REDACTADO]" },
];

export function redactarSecretosTexto(texto: string): string {
  let limpio = texto.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ");
  for (const { rx, rep } of PATRONES_SECRETO) {
    limpio = typeof rep === "string" ? limpio.replace(rx, rep) : limpio.replace(rx, rep);
  }
  return limpio.trim();
}

export type MuestraCadenciaVerde = {
  readonly repositorio: string;
  readonly clase?: "reforzar" | "cambiar" | "otra";
  readonly veredictoVerde: boolean;
  readonly turnos: number;
  readonly llamadasHerramientas: number | null;
  readonly lecturas?: number | null;
  readonly ediciones?: number | null;
  readonly fichasCacheReleida: number | null;
  readonly reciboId?: string;
  readonly huellaRecibo?: string;
  readonly registradaEn?: string;
};

export type RegistroMuestraResultado =
  | { readonly aceptada: true; readonly muestra: MuestraCadenciaVerde }
  | { readonly aceptada: false; readonly motivo: string };

export type EstadisticasMetricas = {
  readonly n: number;
  readonly mediana: number | null;
  readonly p90: number | null;
  readonly media: number | null;
  readonly maximo: number | null;
};

export type PerfilCadenciaRepo = {
  readonly repositorio: string;
  readonly corridasVerdes: number;
  readonly turnos: EstadisticasMetricas;
  readonly llamadasHerramientas: EstadisticasMetricas;
  readonly ratioLecturaEdicion: EstadisticasMetricas;
  readonly fichasCacheReleida: EstadisticasMetricas;
};

export type UmbralesEconomizador = {
  /** Fallos repetidos de la misma `(herramienta, objetivo)` antes de redirigir (por defecto 3). */
  readonly maxFallosMismoObjetivo: number;
  /** Fichas de caché releída sin avance en diff antes de redirigir. */
  readonly maxFichasCacheSinAvance: number;
  /** Mínimo de llamadas a herramientas sin avance antes de disparar alerta de explosión de caché (por defecto 3). */
  readonly minLlamadasSinAvance: number;
  /** Lecturas consecutivas sin ninguna edición antes de redirigir por espiral de lectura. */
  readonly maxLecturasSinEdicion: number;
  /** Eventos de enfriamiento tras una redirección para el mismo motivo/clave (por defecto 3). */
  readonly enfriamientoEventos: number;
};

export const UMBRALES_ECONOMIZADOR_DEFECTO: UmbralesEconomizador = {
  maxFallosMismoObjetivo: 3,
  maxFichasCacheSinAvance: 120_000,
  minLlamadasSinAvance: 3,
  maxLecturasSinEdicion: 8,
  enfriamientoEventos: 3,
};

function normalizarRepo(repo: string): string {
  const limpio = repo.normalize("NFC").trim().replace(/[\\/]+$/, "");
  if (!limpio) throw new Error("el identificador de repositorio no puede estar vacío");
  return limpio;
}

function esSinDato(x: unknown): x is { readonly sinDato: true; readonly motivo: string } {
  return typeof x === "object" && x !== null && "sinDato" in x && (x as { sinDato?: unknown }).sinDato === true;
}

function validarOpcionalNoNegativo(v: number | null | undefined, campo: string): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    throw new RangeError(`${campo} debe ser número finito >= 0, recibido ${v}`);
  }
  return v;
}

function percentil(ordenados: readonly number[], p: number): number | null {
  if (ordenados.length === 0) return null;
  if (ordenados.length === 1) return ordenados[0]!;
  const pos = (ordenados.length - 1) * p;
  const bajo = Math.floor(pos);
  const alto = Math.ceil(pos);
  if (bajo === alto) return ordenados[bajo]!;
  return ordenados[bajo]! + (ordenados[alto]! - ordenados[bajo]!) * (pos - bajo);
}

function resumirValores(valores: readonly number[]): EstadisticasMetricas {
  if (valores.length === 0) {
    return { n: 0, mediana: null, p90: null, media: null, maximo: null };
  }
  const ord = [...valores].sort((a, b) => a - b);
  const suma = ord.reduce((acc, x) => acc + x, 0);
  return {
    n: ord.length,
    mediana: percentil(ord, 0.5),
    p90: percentil(ord, 0.9),
    media: suma / ord.length,
    maximo: ord[ord.length - 1]!,
  };
}

function auditarObjetoSinPrototipo(valor: unknown, profundidad = 0): void {
  if (profundidad > 16 || valor === null || typeof valor !== "object") return;
  if (Array.isArray(valor)) {
    for (const item of valor) auditarObjetoSinPrototipo(item, profundidad + 1);
    return;
  }
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROHIBIDAS.has(k)) throw new Error(`clave prohibida en perfil economizador: ${k}`);
    auditarObjetoSinPrototipo((valor as Record<string, unknown>)[k], profundidad + 1);
  }
}

/**
 * Aprendiz de cadencia «solo en verde» por repositorio.
 * Jamás incorpora muestras de corridas fallidas o verdes flojos para evitar contaminar la línea base.
 */
export class AprendizCadenciaVerde {
  private readonly muestrasPorRepo = new Map<string, MuestraCadenciaVerde[]>();
  private readonly recibosVistos = new Set<string>();

  /** Registra una muestra solo si `veredictoVerde === true`. Las corridas fallidas se rechazan sin contaminar. */
  registrarCorrida(entrada: MuestraCadenciaVerde): RegistroMuestraResultado {
    if (!entrada || typeof entrada !== "object") {
      return { aceptada: false, motivo: "muestra inválida" };
    }
    if (entrada.veredictoVerde !== true) {
      return { aceptada: false, motivo: "solo se aprende de corridas con veredicto final verde" };
    }
    if (!Number.isInteger(entrada.turnos) || entrada.turnos < 1) {
      return { aceptada: false, motivo: `turnos inválido (${entrada.turnos})` };
    }
    let repositorio: string;
    let llamadasHerramientas: number | null;
    let lecturas: number | null;
    let ediciones: number | null;
    let fichasCacheReleida: number | null;
    try {
      repositorio = normalizarRepo(entrada.repositorio);
      llamadasHerramientas = validarOpcionalNoNegativo(entrada.llamadasHerramientas, "llamadasHerramientas");
      lecturas = validarOpcionalNoNegativo(entrada.lecturas, "lecturas");
      ediciones = validarOpcionalNoNegativo(entrada.ediciones, "ediciones");
      fichasCacheReleida = validarOpcionalNoNegativo(entrada.fichasCacheReleida, "fichasCacheReleida");
    } catch (err) {
      return { aceptada: false, motivo: err instanceof Error ? err.message : String(err) };
    }

    const claveDedup = entrada.huellaRecibo
      ? `huella:${entrada.huellaRecibo}`
      : entrada.reciboId
      ? `id:${repositorio}:${entrada.reciboId}`
      : null;
    if (claveDedup && this.recibosVistos.has(claveDedup)) {
      return { aceptada: false, motivo: "recibo ya registrado en el perfil" };
    }

    const muestra: MuestraCadenciaVerde = {
      repositorio,
      clase: entrada.clase ?? "otra",
      veredictoVerde: true,
      turnos: entrada.turnos,
      llamadasHerramientas,
      lecturas,
      ediciones,
      fichasCacheReleida,
      ...(entrada.reciboId ? { reciboId: entrada.reciboId } : {}),
      ...(entrada.huellaRecibo ? { huellaRecibo: entrada.huellaRecibo } : {}),
      registradaEn: entrada.registradaEn ?? new Date().toISOString(),
    };

    const lista = this.muestrasPorRepo.get(repositorio) ?? [];
    lista.push(muestra);
    this.muestrasPorRepo.set(repositorio, lista);
    if (claveDedup) this.recibosVistos.add(claveDedup);
    return { aceptada: true, muestra };
  }

  /**
   * Aprende desde un `ReciboDirigir` verificando su esquema y huella SHA-256.
   * Solo acepta recibos con veredicto `"comprobado-con-fuerza"` y pruebas `"comprobado"`.
   */
  registrarRecibo(
    recibo: ReciboDirigir,
    extra: { readonly repositorio?: string; readonly lecturas?: number | null; readonly ediciones?: number | null } = {},
  ): RegistroMuestraResultado {
    const verif = verificarRecibo(recibo);
    if (!verif.valido) {
      return { aceptada: false, motivo: `recibo inválido o alterado: ${verif.errores.join("; ")}` };
    }
    if (recibo.veredicto.nivel !== "comprobado-con-fuerza") {
      return {
        aceptada: false,
        motivo: `veredicto no verde (${recibo.veredicto.nivel}): no se aprende de corridas fallidas o verdes flojos`,
      };
    }
    if (recibo.comprobacion.pruebas.veredicto !== "comprobado") {
      return {
        aceptada: false,
        motivo: `pruebas no comprobadas (${recibo.comprobacion.pruebas.veredicto})`,
      };
    }
    if (recibo.comprobacion.integridad.carpetaIntacta !== true) {
      return {
        aceptada: false,
        motivo: "la integridad de la carpeta no estuvo intacta: no se aprende de esta corrida",
      };
    }

    let llamadas: number | null = null;
    if (!esSinDato(recibo.totales.llamadas)) {
      llamadas = recibo.totales.llamadas;
    } else {
      const validas = recibo.intentos.map((i) => i.llamadas).filter((x): x is number => !esSinDato(x) && Number.isFinite(x));
      if (validas.length > 0) llamadas = validas.reduce((a, b) => a + b, 0);
    }

    let cacheLeida: number | null = null;
    if (!esSinDato(recibo.totales.fichas)) {
      cacheLeida = recibo.totales.fichas.cacheLeida;
    } else {
      const validas = recibo.intentos
        .map((i) => i.fichas)
        .filter((f): f is Exclude<typeof f, { sinDato: true; motivo: string }> => !esSinDato(f) && Number.isFinite(f.cacheLeida));
      if (validas.length > 0) cacheLeida = validas.reduce((a, f) => a + f.cacheLeida, 0);
    }

    const ediciones = extra.ediciones !== undefined
      ? extra.ediciones
      : recibo.cambio.archivos.length > 0
      ? recibo.cambio.archivos.length
      : null;

    return this.registrarCorrida({
      repositorio: extra.repositorio ?? recibo.objetivo.carpeta,
      clase: recibo.objetivo.clase,
      veredictoVerde: true,
      turnos: Math.max(1, recibo.intentos.length),
      llamadasHerramientas: llamadas,
      lecturas: extra.lecturas ?? null,
      ediciones,
      fichasCacheReleida: cacheLeida,
      reciboId: recibo.id,
      huellaRecibo: recibo.huella.valor,
      registradaEn: recibo.creado,
    });
  }

  /** Devuelve el perfil estadístico aprendido (solo de corridas verdes) para un repositorio. */
  perfilDe(repositorio: string): PerfilCadenciaRepo {
    const repo = normalizarRepo(repositorio);
    const lista = this.muestrasPorRepo.get(repo) ?? [];

    const turnos: number[] = [];
    const llamadas: number[] = [];
    const ratios: number[] = [];
    const caches: number[] = [];

    for (const m of lista) {
      turnos.push(m.turnos);
      if (m.llamadasHerramientas !== null) llamadas.push(m.llamadasHerramientas);
      if (m.fichasCacheReleida !== null) caches.push(m.fichasCacheReleida);
      if (m.lecturas !== null && m.lecturas !== undefined && m.ediciones !== null && m.ediciones !== undefined && m.ediciones > 0) {
        ratios.push(m.lecturas / m.ediciones);
      }
    }

    return {
      repositorio: repo,
      corridasVerdes: lista.length,
      turnos: resumirValores(turnos),
      llamadasHerramientas: resumirValores(llamadas),
      ratioLecturaEdicion: resumirValores(ratios),
      fichasCacheReleida: resumirValores(caches),
    };
  }

  /**
   * Deriva umbrales adaptativos desde las corridas verdes del repositorio (con suelos seguros para evitar
   * falsos positivos cuando hay pocas muestras).
   */
  umbralesPara(repositorio: string, base: Partial<UmbralesEconomizador> = {}): UmbralesEconomizador {
    const perfil = this.perfilDe(repositorio);
    const merged: UmbralesEconomizador = {
      maxFallosMismoObjetivo: base.maxFallosMismoObjetivo ?? UMBRALES_ECONOMIZADOR_DEFECTO.maxFallosMismoObjetivo,
      maxFichasCacheSinAvance: base.maxFichasCacheSinAvance ?? UMBRALES_ECONOMIZADOR_DEFECTO.maxFichasCacheSinAvance,
      minLlamadasSinAvance: base.minLlamadasSinAvance ?? UMBRALES_ECONOMIZADOR_DEFECTO.minLlamadasSinAvance,
      maxLecturasSinEdicion: base.maxLecturasSinEdicion ?? UMBRALES_ECONOMIZADOR_DEFECTO.maxLecturasSinEdicion,
      enfriamientoEventos: base.enfriamientoEventos ?? UMBRALES_ECONOMIZADOR_DEFECTO.enfriamientoEventos,
    };

    if (perfil.corridasVerdes < 2) return merged;

    const maxFichasAdaptado = base.maxFichasCacheSinAvance !== undefined
      ? base.maxFichasCacheSinAvance
      : perfil.fichasCacheReleida.p90 !== null
      ? Math.max(15_000, Math.round(perfil.fichasCacheReleida.p90 * 1.5))
      : merged.maxFichasCacheSinAvance;

    const maxLecturasAdaptado = base.maxLecturasSinEdicion !== undefined
      ? base.maxLecturasSinEdicion
      : perfil.ratioLecturaEdicion.p90 !== null
      ? Math.max(4, Math.ceil(perfil.ratioLecturaEdicion.p90 * 2))
      : merged.maxLecturasSinEdicion;

    return {
      ...merged,
      maxFichasCacheSinAvance: maxFichasAdaptado,
      maxLecturasSinEdicion: maxLecturasAdaptado,
    };
  }

  muestras(repositorio?: string): readonly MuestraCadenciaVerde[] {
    if (repositorio !== undefined) {
      return [...(this.muestrasPorRepo.get(normalizarRepo(repositorio)) ?? [])];
    }
    const todas: MuestraCadenciaVerde[] = [];
    for (const lista of this.muestrasPorRepo.values()) todas.push(...lista);
    return todas;
  }

  /** Persiste el perfil en disco de forma atómica y endurecida (O_CREAT|O_EXCL|O_NOFOLLOW, 0600, rechazo de symlink destino y huella SHA-256). */
  async guardar(rutaArchivo: string): Promise<void> {
    const abs = path.resolve(rutaArchivo);
    const destinoExistente = await lstat(abs).catch(() => null);
    if (destinoExistente && (destinoExistente.isSymbolicLink() || !destinoExistente.isFile())) {
      throw new Error(`ruta de destino insegura (enlace simbólico o no-archivo): ${abs}`);
    }
    await mkdir(path.dirname(abs), { recursive: true, mode: 0o700 });
    const tmp = `${abs}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    const muestras = this.muestras();
    const cuerpo = { version: 1 as const, muestras };
    const huella = createHash("sha256").update(jsonCanonico(cuerpo)).digest("hex");
    const payload = JSON.stringify({ ...cuerpo, huella }, null, 2);
    let fh: Awaited<ReturnType<typeof open>> | null = null;
    try {
      fh = await open(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW, 0o600);
      await fh.writeFile(payload, { encoding: "utf8" });
      await fh.close();
      fh = null;
      await rename(tmp, abs);
    } catch (err) {
      if (fh) await fh.close().catch(() => undefined);
      await rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /** Carga un perfil desde disco rechazando symlinks, propietario ajeno, permisos 0o022, claves prohibidas, huella alterada y muestras no verdes. */
  static async cargar(rutaArchivo: string): Promise<AprendizCadenciaVerde> {
    const aprendiz = new AprendizCadenciaVerde();
    const abs = path.resolve(rutaArchivo);
    let fh: Awaited<ReturnType<typeof open>>;
    try {
      fh = await open(abs, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return aprendiz;
      throw err;
    }
    try {
      const st = await fh.stat();
      if (!st.isFile()) throw new Error(`el perfil economizador no es un archivo regular: ${abs}`);
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
        throw new Error(`el perfil economizador pertenece a otro usuario: ${abs}`);
      }
      if ((st.mode & 0o022) !== 0) {
        throw new Error(`permisos inseguros en perfil economizador (escribible por grupo u otros): ${abs}`);
      }
      if (st.size > MAX_ARCHIVO_PERFIL_BYTES) throw new Error(`perfil economizador excede el límite de tamaño`);
      const crudo = await fh.readFile({ encoding: "utf8" });
      const parsed = JSON.parse(crudo) as unknown;
      auditarObjetoSinPrototipo(parsed);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        (parsed as { version?: unknown }).version !== 1 ||
        !Array.isArray((parsed as { muestras?: unknown }).muestras) ||
        typeof (parsed as { huella?: unknown }).huella !== "string"
      ) {
        throw new Error("formato de perfil economizador inválido");
      }
      const { muestras, huella } = parsed as { version: 1; muestras: unknown[]; huella: string };
      const esperada = createHash("sha256").update(jsonCanonico({ version: 1, muestras })).digest("hex");
      if (huella !== esperada) {
        throw new Error("huella SHA-256 inválida: el perfil economizador fue alterado en disco");
      }
      for (const m of muestras) {
        aprendiz.registrarCorrida(m as MuestraCadenciaVerde);
      }
      return aprendiz;
    } finally {
      await fh.close();
    }
  }
}

// ---- Vigilante en tiempo real + redirección quirúrgica para `ColaRumbo` ---------------------------------------------

export type MotivoIntervencionEconomizador =
  | "bucle-herramienta-fallida"
  | "explosion-cache-sin-avance"
  | "espiral-lectura-sin-edicion";

export type IntervencionRedireccion = {
  readonly id: string;
  readonly motivo: MotivoIntervencionEconomizador;
  readonly paso: number;
  readonly herramienta?: string;
  readonly objetivo?: string;
  readonly fallosConsecutivos?: number;
  readonly fichasCacheSinAvance: number;
  readonly resumenFallo: string;
  readonly sugerencia: string;
  /** Mensaje listo para inyectarse directamente en `ColaRumbo`. */
  readonly rumbo: Rumbo;
};

export type OpcionesVigilanteEconomizador = {
  readonly repositorio?: string;
  readonly aprendiz?: AprendizCadenciaVerde;
  readonly umbrales?: Partial<UmbralesEconomizador>;
  readonly alIntervenir?: (intervencion: IntervencionRedireccion) => void;
};

export type TelemetriaTurnoEconomizador = {
  readonly llamadasTotales: number;
  readonly lecturas: number;
  readonly ediciones: number;
  readonly fallosTotales: number;
  readonly fichasCacheTotales: number;
  readonly fichasCacheSinAvance: number;
  readonly cambiosDiffObservados: number;
  readonly intervenciones: readonly IntervencionRedireccion[];
};

function extraerObjetivoHerramienta(herramienta: string, parametros: unknown): string {
  if (typeof parametros === "string") return redactarSecretosTexto(parametros).slice(0, 120) || "*";
  if (parametros === null || typeof parametros !== "object") return "*";
  const obj = parametros as Record<string, unknown>;
  const candidatos = [
    "file_path", "path", "ruta", "archivo", "command", "orden", "cmd", "pattern", "query", "target", "url",
  ];
  for (const k of candidatos) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    const v = obj[k];
    if (typeof v === "string" && v.trim()) {
      return redactarSecretosTexto(v.trim()).slice(0, 120);
    }
  }
  const claveFallback = createHash("sha256")
    .update(`${herramienta}:${Object.keys(obj).sort().join(",")}`)
    .digest("hex")
    .slice(0, 10);
  return `params#${claveFallback}`;
}

function clasificarHerramienta(nombre: string): "lectura" | "edicion" | "otra" {
  const bajo = nombre.trim().toLowerCase();
  if (HERRAMIENTAS_LECTURA.has(bajo)) return "lectura";
  if (HERRAMIENTAS_EDICION.has(bajo)) return "edicion";
  return "otra";
}

function validarUmbrales(u: UmbralesEconomizador): UmbralesEconomizador {
  if (!Number.isInteger(u.maxFallosMismoObjetivo) || u.maxFallosMismoObjetivo < 2) {
    throw new RangeError("maxFallosMismoObjetivo debe ser entero >= 2");
  }
  if (!Number.isFinite(u.maxFichasCacheSinAvance) || u.maxFichasCacheSinAvance <= 0) {
    throw new RangeError("maxFichasCacheSinAvance debe ser finito > 0");
  }
  if (!Number.isInteger(u.minLlamadasSinAvance) || u.minLlamadasSinAvance < 1) {
    throw new RangeError("minLlamadasSinAvance debe ser entero >= 1");
  }
  if (!Number.isInteger(u.maxLecturasSinEdicion) || u.maxLecturasSinEdicion < 2) {
    throw new RangeError("maxLecturasSinEdicion debe ser entero >= 2");
  }
  if (!Number.isInteger(u.enfriamientoEventos) || u.enfriamientoEventos < 0) {
    throw new RangeError("enfriamientoEventos debe ser entero >= 0");
  }
  return u;
}

/**
 * Vigila un turno en tiempo real (eventos del harness + avance de diff) y emite redirecciones quirúrgicas
 * compatibles con `ColaRumbo` en cuanto detecta un bucle estéril.
 */
export class VigilanteEconomizador {
  readonly umbrales: UmbralesEconomizador;
  private readonly alIntervenir?: (i: IntervencionRedireccion) => void;

  private paso = 0;
  private llamadasTotales = 0;
  private lecturas = 0;
  private ediciones = 0;
  private lecturasConsecutivasSinEdicion = 0;
  private fallosTotales = 0;
  private llamadasSinAvance = 0;
  private fichasCacheTotales = 0;
  private fichasCacheSinAvance = 0;
  private ultimoTurnoCoste: number | null = null;
  private cacheEnTurnoActual = 0;
  private ultimaHuellaDiff: string | null = null;
  private cambiosDiffObservados = 0;

  private readonly llamadasEnCurso = new Map<string, { herramienta: string; objetivo: string; clase: "lectura" | "edicion" | "otra" }>();
  private readonly fallosPorObjetivo = new Map<string, { conteo: number; ultimaSalida: string }>();
  private readonly ultimoPasoIntervencion = new Map<string, number>();
  private readonly historialIntervenciones: IntervencionRedireccion[] = [];
  private readonly colaPendiente: Rumbo[] = [];

  constructor(opciones: OpcionesVigilanteEconomizador = {}) {
    const resueltos = opciones.aprendiz && opciones.repositorio
      ? opciones.aprendiz.umbralesPara(opciones.repositorio, opciones.umbrales)
      : {
          ...UMBRALES_ECONOMIZADOR_DEFECTO,
          ...opciones.umbrales,
        };
    this.umbrales = validarUmbrales(resueltos);
    this.alIntervenir = opciones.alIntervenir;
  }

  /** Registra una instantánea de huella del diff en disco: si cambió, reinicia el contador de estancamiento. */
  registrarHuellaDiff(huellaDiff: string): boolean {
    if (this.ultimaHuellaDiff === null) {
      this.ultimaHuellaDiff = huellaDiff;
      return false;
    }
    if (huellaDiff !== this.ultimaHuellaDiff) {
      this.ultimaHuellaDiff = huellaDiff;
      this.cambiosDiffObservados++;
      this.marcarAvance();
      return true;
    }
    return false;
  }

  /** Registra fichas de caché releídas de forma incremental (útil para telemetría en vivo a mitad de turno). */
  registrarUsoCache(deltaFichasCache: number): IntervencionRedireccion | null {
    if (!Number.isFinite(deltaFichasCache) || deltaFichasCache <= 0) return null;
    this.fichasCacheTotales += deltaFichasCache;
    this.fichasCacheSinAvance += deltaFichasCache;
    return this.verificarExplosionCache();
  }

  private verificarExplosionCache(): IntervencionRedireccion | null {
    if (
      this.fichasCacheSinAvance >= this.umbrales.maxFichasCacheSinAvance &&
      this.llamadasSinAvance >= this.umbrales.minLlamadasSinAvance
    ) {
      return this.emitir("explosion-cache-sin-avance", "explosion-cache", {
        resumenFallo: `Se han releído ${this.fichasCacheSinAvance.toLocaleString("en-US")} fichas de caché en ${this.llamadasSinAvance} llamadas sin ningún avance en el diff.`,
        sugerencia: "Detén la exploración circular, resume en 2 líneas qué te bloquea y realiza una edición directa o cambia de enfoque de prueba.",
      });
    }
    return null;
  }
  private marcarAvance(): void {
    this.fichasCacheSinAvance = 0;
    this.llamadasSinAvance = 0;
    this.lecturasConsecutivasSinEdicion = 0;
  }

  private puedeEmitir(claveEnfriamiento: string): boolean {
    const ultimo = this.ultimoPasoIntervencion.get(claveEnfriamiento);
    if (ultimo === undefined) return true;
    return this.paso - ultimo > this.umbrales.enfriamientoEventos;
  }

  private emitir(
    motivo: MotivoIntervencionEconomizador,
    claveEnfriamiento: string,
    detalle: {
      herramienta?: string;
      objetivo?: string;
      fallosConsecutivos?: number;
      resumenFallo: string;
      sugerencia: string;
    },
  ): IntervencionRedireccion | null {
    if (!this.puedeEmitir(claveEnfriamiento)) return null;
    this.ultimoPasoIntervencion.set(claveEnfriamiento, this.paso);
    const id = `eco-redir-${this.historialIntervenciones.length + 1}`;
    const texto = [
      `[Intervención de redirección Esme · ${motivo}]`,
      `Qué ocurrió: ${detalle.resumenFallo}`,
      `Siguiente paso sugerido: ${detalle.sugerencia}`,
    ].join("\n");

    const intervencion: IntervencionRedireccion = {
      id,
      motivo,
      paso: this.paso,
      ...(detalle.herramienta ? { herramienta: detalle.herramienta } : {}),
      ...(detalle.objetivo ? { objetivo: detalle.objetivo } : {}),
      ...(detalle.fallosConsecutivos !== undefined ? { fallosConsecutivos: detalle.fallosConsecutivos } : {}),
      fichasCacheSinAvance: this.fichasCacheSinAvance,
      resumenFallo: detalle.resumenFallo,
      sugerencia: detalle.sugerencia,
      rumbo: { id, texto },
    };

    this.historialIntervenciones.push(intervencion);
    this.colaPendiente.push(intervencion.rumbo);
    this.alIntervenir?.(intervencion);
    return intervencion;
  }

  /** Observa un evento tipado del flujo de Esme (`Evento`) y devuelve una redirección quirúrgica si detecta bucle estéril. */
  observarEvento(evento: Evento): IntervencionRedireccion | null {
    if (evento.tipo === "herramienta.llamada") {
      this.llamadasTotales++;
      this.llamadasSinAvance++;
      const clase = clasificarHerramienta(evento.herramienta);
      const objetivo = extraerObjetivoHerramienta(evento.herramienta, evento.parametros);
      // Limitar el mapa de llamadas pendientes ante llamadas huérfanas sin `herramienta.resultado`.
      if (this.llamadasEnCurso.size >= 512) {
        const masAntigua = this.llamadasEnCurso.keys().next().value;
        if (masAntigua !== undefined) this.llamadasEnCurso.delete(masAntigua);
      }
      this.llamadasEnCurso.set(evento.idLlamada, { herramienta: evento.herramienta, objetivo, clase });
      if (clase === "lectura") {
        this.lecturas++;
        this.lecturasConsecutivasSinEdicion++;
      }
      return null;
    }

    if (evento.tipo === "herramienta.resultado") {
      this.paso++;
      const llamada = this.llamadasEnCurso.get(evento.idLlamada);
      this.llamadasEnCurso.delete(evento.idLlamada);
      const herramienta = llamada?.herramienta ?? "herramienta";
      const objetivo = llamada?.objetivo ?? evento.idLlamada;
      const claveObj = `${herramienta}\0${objetivo}`;

      if (evento.ok) {
        this.fallosPorObjetivo.delete(claveObj);
        if (llamada?.clase === "edicion") {
          this.ediciones++;
          this.marcarAvance();
          return null;
        }
        if (
          llamada?.clase === "lectura" &&
          this.lecturasConsecutivasSinEdicion >= this.umbrales.maxLecturasSinEdicion
        ) {
          return this.emitir("espiral-lectura-sin-edicion", "espiral-lectura", {
            herramienta,
            objetivo,
            resumenFallo: `Llevas ${this.lecturasConsecutivasSinEdicion} lecturas consecutivas sin editar ningún archivo ni avanzar el diff (último objetivo: ${objetivo}).`,
            sugerencia: "Formula una hipótesis concreta con la información ya leída y aplica un cambio mínimo comprobable en vez de seguir leyendo más archivos.",
          });
        }
        return null;
      }

      // Fallo de herramienta
      this.fallosTotales++;
      const prev = this.fallosPorObjetivo.get(claveObj);
      const conteo = (prev?.conteo ?? 0) + 1;
      const salidaSegura = redactarSecretosTexto(evento.salida).slice(0, 180) || "sin detalle de salida";
      this.fallosPorObjetivo.set(claveObj, { conteo, ultimaSalida: salidaSegura });

      if (conteo >= this.umbrales.maxFallosMismoObjetivo) {
        return this.emitir("bucle-herramienta-fallida", `bucle:${claveObj}`, {
          herramienta,
          objetivo,
          fallosConsecutivos: conteo,
          resumenFallo: `${herramienta} sobre "${objetivo}" falló ${conteo} veces seguidas (último error: ${salidaSegura}).`,
          sugerencia: `No repitas la misma llamada a ${herramienta} sobre "${objetivo}". Cambia de estrategia: inspecciona la causa raíz en otra capa, divide el cambio o verifica prerequisitos antes de reintentar.`,
        });
      }
      return null;
    }

    if (evento.tipo === "coste.turno") {
      const leida = Number.isFinite(evento.uso.cacheLeida) && evento.uso.cacheLeida >= 0 ? evento.uso.cacheLeida : 0;
      let delta: number;
      if (this.ultimoTurnoCoste === evento.turno) {
        delta = leida > this.cacheEnTurnoActual ? leida - this.cacheEnTurnoActual : 0;
        this.cacheEnTurnoActual = Math.max(this.cacheEnTurnoActual, leida);
      } else {
        // `coste.turno` en el harness es aditivo entre turnos distintos.
        this.ultimoTurnoCoste = evento.turno;
        this.cacheEnTurnoActual = leida;
        delta = leida;
      }
      if (delta <= 0) return null;
      this.fichasCacheTotales += delta;
      this.fichasCacheSinAvance += delta;
      return this.verificarExplosionCache();
    }

    return null;
  }

  /** Devuelve un adaptador `ColaRumbo` que entrega las redirecciones quirúrgicas (y opcionalmente conserva la cola de la persona). */
  comoColaRumbo(colaBase?: ColaRumbo): ColaRumbo {
    return {
      tomar: (): readonly Rumbo[] => {
        const dePersona = colaBase ? colaBase.tomar() : [];
        const propias = this.colaPendiente.splice(0, this.colaPendiente.length);
        return dePersona.length === 0 ? propias : [...dePersona, ...propias];
      },
    };
  }

  telemetria(): TelemetriaTurnoEconomizador {
    return {
      llamadasTotales: this.llamadasTotales,
      lecturas: this.lecturas,
      ediciones: this.ediciones,
      fallosTotales: this.fallosTotales,
      fichasCacheTotales: this.fichasCacheTotales,
      fichasCacheSinAvance: this.fichasCacheSinAvance,
      cambiosDiffObservados: this.cambiosDiffObservados,
      intervenciones: [...this.historialIntervenciones],
    };
  }
}

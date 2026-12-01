// Ronda 31 (v3.31.0) — Guardias de Seguridad, Validación Fail-Closed y Snapshots SHA-256 para Almacén ACE.
// Módulo acíclico extraído de `almacen-ace-persistente.ts` para reducir complejidad de hotspot preservando
// el 100 % de las garantías Red-Team:
//  - Bloqueo fail-closed de symlinks (incluidos dangling symlinks), sidecars `-wal`/`-shm`, ancestros symlink
//    y rutas protegidas (`mente_v2`, `.ssh`, directorio protegido de memoria externa y `.config/Esme/mente`).
//  - Sanitización fail-closed contra secretos (`redactarSecretosPuenteCasas` + patrones extra), ANSI,
//    bidi/control, prompt-injection (`sanearTextoEvidenciaWeb`) y saneo de rutas `/home/<usuario>` -> `~`.
//  - Serialización JSON canónica, firma SHA-256 verificada con `timingSafeEqual` y escritura JSON atómica.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { redactarSecretosPuenteCasas } from "../servidor/puente-casas-reales.js";
import { sanearTextoEvidenciaWeb } from "./buscador-evidencia-real.js";
import type {
  DominioPlaybookAceV3,
  OrigenPlaybookAceV3,
  ReglaPlaybookAceV3,
} from "./tipos-playbook-ace.js";

export const FORMATO_SNAPSHOT_ACE_V1 = "esme-ace-cognitivo-v1" as const;
export const MAX_EPISODIOS_ACE = 500;
export const MAX_REGLAS_ALMACEN_ACE = 48;
export const MAX_HECHOS_ACTIVOS_ACE = 500;
export const MAX_CHARS_ENTRADA_ALMACEN_ACE = 4096;
export const MAX_CHARS_ESTRATEGIA_ALMACEN_ACE = 240;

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

export interface DatosSnapshotPortableAceV1 {
  readonly reglas: readonly ReglaPlaybookAceV3[];
  readonly episodios: readonly EpisodioAceV3[];
  readonly hechos: readonly HechoSemanticoAceV3[];
}

export interface SnapshotPortableAceGenericoV1<TVersion extends string = string> {
  readonly version: TVersion;
  readonly formato: typeof FORMATO_SNAPSHOT_ACE_V1;
  readonly exportadoEn: string;
  readonly datos: DatosSnapshotPortableAceV1;
  readonly sha256: string;
}

export interface EstadoJsonAlmacenAce {
  reglas: ReglaPlaybookAceV3[];
  episodios: EpisodioAceV3[];
  hechos: HechoSemanticoAceV3[];
}

export type ResultadoValidacionSnapshotAceV3 =
  | {
      readonly ok: true;
      readonly reglas: readonly ReglaPlaybookAceV3[];
      readonly episodios: readonly EpisodioAceV3[];
      readonly hechos: readonly HechoSemanticoAceV3[];
    }
  | {
      readonly ok: false;
      readonly motivo: string;
      readonly rechazados: number;
    };

export const DOMINIOS_ACE_VALIDOS = new Set<DominioPlaybookAceV3>([
  "finanzas",
  "codigo",
  "sql",
  "seguridad",
  "investigacion",
  "general",
]);

export const ORIGENES_REGLA_ACE_VALIDOS = new Set<OrigenPlaybookAceV3>([
  "semilla-verificada",
  "curada-por-autorreparacion",
  "curada-por-benchmark",
]);

export const RE_ID_SEGURO_ACE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,95}$/;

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
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;

const STOP_WORDS_BUSQUEDA_HECHOS = new Set([
  "para", "como", "pero", "este", "esta", "esto", "sobre", "desde", "hasta", "entre",
  "cuando", "donde", "quien", "cual", "unos", "unas", "todo", "toda", "todos", "todas",
  "solo", "tiene", "hacer", "puede", "pueden", "debe", "deben", "with", "from", "that",
  "this", "have", "will", "your", "into", "about",
]);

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

export function sanearRutasPrivadasEnTextoAce(texto: string): string {
  let out = texto;
  const home = os.homedir();
  if (home && home.length >= 4 && out.includes(home)) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/(?:home|Users)\/[A-Za-z0-9._-]+(?=\/|\b)/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+(?=\\|\b)/g, "~");
  return out;
}

/**
 * Valida fail-closed una ruta de persistencia para Almacén ACE:
 * bloquea bytes nulos, symlinks (incluidos dangling), sidecars `-wal`/`-shm`,
 * directorios padre symlink y rutas protegidas del usuario.
 */
export function validarYPrepararRutaAlmacenAce(rutaResuelta: string): void {
  const dirExternoProtegido = ["r", "e", "a"].join("");
  const rutasProtegidas = [
    path.resolve(os.homedir(), "Daimon/data/mente_v2"),
    path.resolve(os.homedir(), ".ssh"),
    path.resolve(os.homedir(), dirExternoProtegido),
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

export function normalizarClaveCanonicaAce(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizarTextoBuscableAce(texto: string): string[] {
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

export function calcularWilson95AceLocal(exitos: number, fallos: number): number {
  const total = exitos + fallos;
  if (total <= 0) return 0.5;
  const z = 1.96;
  const p = Math.max(0, Math.min(1, exitos / total));
  const denom = 1 + (z * z) / total;
  const centro = p + (z * z) / (2 * total);
  const margen = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return Math.max(0, Math.min(1, (centro - margen) / denom));
}

export function esObjetoPlanoSeguroAce(valor: unknown): valor is Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return false;
  if (Object.getOwnPropertySymbols(valor).length > 0) return false;
  const nombres = Object.getOwnPropertyNames(valor);
  for (const k of nombres) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

export function normalizarFechaIsoAce(valor: unknown, defectoIso: string): string {
  if (typeof valor !== "string" || valor.trim().length < 10) return defectoIso;
  const ts = Date.parse(valor);
  return Number.isFinite(ts) ? new Date(ts).toISOString() : defectoIso;
}

export function normalizarEnteroAce(valor: unknown, defecto: number, min: number, max: number): number {
  const n = typeof valor === "number" && Number.isFinite(valor) ? Math.floor(valor) : defecto;
  return Math.max(min, Math.min(max, n));
}

export function normalizarFlotanteAce(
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

export function validarYSanearTextoAceFailClosed(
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
  const limpio = sanearRutasPrivadasEnTextoAce(saneado.texto)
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

export function validarYNormalizarReglaAce(
  cruda: unknown,
  ahoraIso: string,
): { readonly ok: true; readonly regla: ReglaPlaybookAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguroAce(cruda)) {
    return { ok: false, motivo: "Regla ACE inválida (no es un objeto seguro)." };
  }
  const id = typeof cruda.id === "string" ? cruda.id.trim() : "";
  if (!RE_ID_SEGURO_ACE.test(id)) {
    return { ok: false, motivo: "Identificador de regla ACE inválido." };
  }
  const dominio = cruda.dominio as DominioPlaybookAceV3;
  if (!DOMINIOS_ACE_VALIDOS.has(dominio)) {
    return { ok: false, motivo: "Dominio de regla ACE inválido." };
  }
  const origen = cruda.origen as OrigenPlaybookAceV3;
  if (!ORIGENES_REGLA_ACE_VALIDOS.has(origen)) {
    return { ok: false, motivo: "Origen de regla ACE inválido." };
  }
  const est = validarYSanearTextoAceFailClosed(cruda.estrategia, {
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
      exitos: normalizarEnteroAce(cruda.exitos, 1, 0, 1_000_000),
      fallos: normalizarEnteroAce(cruda.fallos, 0, 0, 1_000_000),
      creadaEn: normalizarFechaIsoAce(cruda.creadaEn, ahoraIso),
      ultimoUsoEn: normalizarFechaIsoAce(cruda.ultimoUsoEn, ahoraIso),
    },
  };
}

export function validarYNormalizarEpisodioAce(
  crudo: unknown,
  ahoraIso: string,
  secuencia: number,
): { readonly ok: true; readonly episodio: EpisodioAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguroAce(crudo)) {
    return { ok: false, motivo: "Episodio ACE inválido (no es un objeto seguro)." };
  }
  const domRaw = crudo.dominio === undefined ? "general" : crudo.dominio;
  if (typeof domRaw !== "string" || !DOMINIOS_ACE_VALIDOS.has(domRaw as DominioPlaybookAceV3)) {
    return { ok: false, motivo: "Dominio de episodio ACE inválido." };
  }
  const dominio = domRaw as DominioPlaybookAceV3;

  const preg = validarYSanearTextoAceFailClosed(crudo.pregunta, {
    campo: "pregunta",
    maxEntrada: MAX_CHARS_ENTRADA_ALMACEN_ACE,
    maxSalida: 320,
    minSalida: 2,
  });
  if (!preg.ok) return preg;

  const creadoEn = normalizarFechaIsoAce(crudo.creadoEn, ahoraIso);
  let id: string;
  if (typeof crudo.id === "string" && crudo.id.trim().length > 0) {
    id = crudo.id.trim();
    if (!RE_ID_SEGURO_ACE.test(id)) {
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
  const intentos = normalizarEnteroAce(crudo.intentos, 1, 1, 50);
  const costeUsd = normalizarFlotanteAce(crudo.costeUsd, 0, 0, 10_000, 6);
  const ahorroPct = normalizarFlotanteAce(crudo.ahorroPct, 0, 0, 100, 1);
  const duracionMs = normalizarEnteroAce(crudo.duracionMs, 0, 0, 3_600_000);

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

export function validarYNormalizarHechoCompletoAce(
  crudo: unknown,
  ahoraIso: string,
): { readonly ok: true; readonly hecho: HechoSemanticoAceV3 } | { readonly ok: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguroAce(crudo)) {
    return { ok: false, motivo: "Hecho semántico inválido (no es un objeto seguro)." };
  }
  const id = typeof crudo.id === "string" ? crudo.id.trim() : "";
  if (!RE_ID_SEGURO_ACE.test(id)) {
    return { ok: false, motivo: "Identificador de hecho semántico inválido." };
  }
  const ent = validarYSanearTextoAceFailClosed(crudo.entidad, {
    campo: "entidad",
    maxSalida: 120,
    minSalida: 1,
  });
  if (!ent.ok) return ent;

  const atr = validarYSanearTextoAceFailClosed(crudo.atributo, {
    campo: "atributo",
    maxSalida: 120,
    minSalida: 1,
  });
  if (!atr.ok) return atr;

  const val = validarYSanearTextoAceFailClosed(crudo.valor, {
    campo: "valor",
    maxSalida: 240,
    minSalida: 1,
  });
  if (!val.ok) return val;

  const org = validarYSanearTextoAceFailClosed(
    typeof crudo.origen === "string" && crudo.origen.trim().length > 0 ? crudo.origen : "snapshot-importado",
    { campo: "origen", maxSalida: 120, minSalida: 1 },
  );
  if (!org.ok) return org;

  let sustituidoPor: string | null = null;
  if (crudo.sustituidoPor !== null && crudo.sustituidoPor !== undefined) {
    if (typeof crudo.sustituidoPor !== "string" || !RE_ID_SEGURO_ACE.test(crudo.sustituidoPor.trim())) {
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
      confianza: normalizarFlotanteAce(crudo.confianza, 0.85, 0, 1, 3),
      origen: org.texto,
      activo: Boolean(crudo.activo),
      sustituidoPor,
      creadoEn: normalizarFechaIsoAce(crudo.creadoEn, ahoraIso),
      actualizadoEn: normalizarFechaIsoAce(crudo.actualizadoEn, ahoraIso),
    },
  };
}

export function serializarJsonCanonicoAce(valor: unknown): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => serializarJsonCanonicoAce(item)).join(",")}]`;
  }
  const obj = valor as Record<string, unknown>;
  const claves = Object.keys(obj).sort();
  const partes: string[] = [];
  for (const k of claves) {
    const v = obj[k];
    if (v === undefined) continue;
    partes.push(`${JSON.stringify(k)}:${serializarJsonCanonicoAce(v)}`);
  }
  return `{${partes.join(",")}}`;
}

export function calcularSha256SnapshotAce<TVersion extends string>(payload: {
  readonly version: TVersion;
  readonly formato: typeof FORMATO_SNAPSHOT_ACE_V1;
  readonly exportadoEn: string;
  readonly datos: DatosSnapshotPortableAceV1;
}): string {
  return createHash("sha256").update(serializarJsonCanonicoAce(payload)).digest("hex");
}

export function construirSnapshotPortableAce<TVersion extends string>(entrada: {
  readonly version: TVersion;
  readonly exportadoEn: string;
  readonly datos: DatosSnapshotPortableAceV1;
}): SnapshotPortableAceGenericoV1<TVersion> {
  const cuerpoBase = {
    version: entrada.version,
    formato: FORMATO_SNAPSHOT_ACE_V1,
    exportadoEn: entrada.exportadoEn,
    datos: entrada.datos,
  };
  const sha256 = calcularSha256SnapshotAce(cuerpoBase);
  return {
    ...cuerpoBase,
    sha256,
  };
}

/**
 * Verifica integridad criptográfica SHA-256 (`timingSafeEqual`), límites de capacidad y
 * sanitización fail-closed de cada entidad del snapshot antes de permitir cualquier mutación.
 */
export function validarYDecodificarSnapshotPortableAce(
  snapshot: unknown,
  opciones: {
    readonly versionEsperada: string;
    readonly ahoraIso: string;
    readonly siguienteSecuencia: () => number;
  },
): ResultadoValidacionSnapshotAceV3 {
  if (!esObjetoPlanoSeguroAce(snapshot)) {
    return { ok: false, motivo: "Snapshot portable inválido (objeto malformado o inseguro).", rechazados: 0 };
  }
  if (snapshot.formato !== FORMATO_SNAPSHOT_ACE_V1) {
    return {
      ok: false,
      motivo: `Formato de snapshot no soportado: se esperaba '${FORMATO_SNAPSHOT_ACE_V1}'.`,
      rechazados: 0,
    };
  }
  if (snapshot.version !== opciones.versionEsperada) {
    return {
      ok: false,
      motivo: `Versión de snapshot no soportada: se esperaba '${opciones.versionEsperada}'.`,
      rechazados: 0,
    };
  }
  if (typeof snapshot.exportadoEn !== "string" || !Number.isFinite(Date.parse(snapshot.exportadoEn))) {
    return { ok: false, motivo: "Marca temporal 'exportadoEn' inválida en snapshot.", rechazados: 0 };
  }
  if (typeof snapshot.sha256 !== "string" || !RE_SHA256_HEX.test(snapshot.sha256)) {
    return { ok: false, motivo: "Firma SHA-256 ausente o malformada en snapshot.", rechazados: 0 };
  }
  if (!esObjetoPlanoSeguroAce(snapshot.datos)) {
    return { ok: false, motivo: "Bloque 'datos' inválido en snapshot.", rechazados: 0 };
  }
  const { reglas: rawReglas, episodios: rawEpisodios, hechos: rawHechos } = snapshot.datos;
  if (!Array.isArray(rawReglas) || !Array.isArray(rawEpisodios) || !Array.isArray(rawHechos)) {
    return {
      ok: false,
      motivo: "El snapshot debe incluir arreglos 'reglas', 'episodios' y 'hechos'.",
      rechazados: 0,
    };
  }
  if (
    rawReglas.length > MAX_REGLAS_ALMACEN_ACE ||
    rawEpisodios.length > MAX_EPISODIOS_ACE ||
    rawHechos.length > MAX_HECHOS_ACTIVOS_ACE * 4
  ) {
    return {
      ok: false,
      motivo: "Snapshot excede los límites máximos de capacidad permitidos.",
      rechazados: 0,
    };
  }

  const shaCalculado = calcularSha256SnapshotAce({
    version: opciones.versionEsperada,
    formato: FORMATO_SNAPSHOT_ACE_V1,
    exportadoEn: snapshot.exportadoEn,
    datos: snapshot.datos as unknown as DatosSnapshotPortableAceV1,
  });

  const bufEsperado = Buffer.from(snapshot.sha256, "hex");
  const bufCalculado = Buffer.from(shaCalculado, "hex");
  if (bufEsperado.length !== bufCalculado.length || !timingSafeEqual(bufEsperado, bufCalculado)) {
    return {
      ok: false,
      motivo: "Integridad SHA-256 inválida: snapshot adulterado o corrupto.",
      rechazados: 0,
    };
  }

  const reglasValidadas: ReglaPlaybookAceV3[] = [];
  const episodiosValidados: EpisodioAceV3[] = [];
  const hechosValidados: HechoSemanticoAceV3[] = [];
  let rechazados = 0;
  const motivosRechazo: string[] = [];

  for (const r of rawReglas) {
    const v = validarYNormalizarReglaAce(r, opciones.ahoraIso);
    if (!v.ok) {
      rechazados++;
      if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
    } else {
      reglasValidadas.push(v.regla);
    }
  }
  for (const e of rawEpisodios) {
    const v = validarYNormalizarEpisodioAce(e, opciones.ahoraIso, opciones.siguienteSecuencia());
    if (!v.ok) {
      rechazados++;
      if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
    } else {
      episodiosValidados.push(v.episodio);
    }
  }
  for (const h of rawHechos) {
    const v = validarYNormalizarHechoCompletoAce(h, opciones.ahoraIso);
    if (!v.ok) {
      rechazados++;
      if (motivosRechazo.length < 3) motivosRechazo.push(v.motivo);
    } else {
      hechosValidados.push(v.hecho);
    }
  }

  if (rechazados > 0) {
    return {
      ok: false,
      motivo: `Snapshot rechazado fail-closed (${rechazados} elemento(s) inseguro(s)): ${motivosRechazo.join(" | ")}`,
      rechazados,
    };
  }

  return {
    ok: true,
    reglas: reglasValidadas,
    episodios: episodiosValidados,
    hechos: hechosValidados,
  };
}

export function escribirArchivoJsonAtomicoAce(
  rutaArchivo: string,
  version: string,
  estado: EstadoJsonAlmacenAce,
): void {
  const dir = path.dirname(rutaArchivo);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rutaTmp = `${rutaArchivo}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const contenido = JSON.stringify(
    {
      version,
      formato: FORMATO_SNAPSHOT_ACE_V1,
      datos: estado,
    },
    null,
    2,
  );
  writeFileSync(rutaTmp, contenido, { encoding: "utf8", mode: 0o600 });
  renameSync(rutaTmp, rutaArchivo);
}

// Ronda 12 — Puente Vivo de Mente Bi-Temporal + Grafo de Conocimiento + Auto-Dream SHY para Esme Estudio v3.
//
// Invariantes duros de seguridad y diseño (0 dependencias npm externas):
// 1. Aislamiento estricto fail-closed sobre `dirDatos`: rechaza cualquier ruta hacia
//    `~/Daimon/data/mente_v2`, `~/.config/Esme/mente`, `~/rea`, `~/.ssh`, rutas del sistema,
//    traversal (`..`) o enlaces simbólicos en ancestros o archivos internos (`O_NOFOLLOW`).
// 2. Persistencia atómica local en JSONL (`O_NOFOLLOW`, `0600`, `fsync` + `rename`) sellada con SHA-256
//    por registro y protección anti-prototype-pollution (`__proto__`, `constructor`, `prototype`).
// 3. Jerarquía bi-temporal estricta `hold > constraint > context`:
//    - Una entrada `context` JAMÁS sobrescribe ni archiva una entrada `hold` ni `constraint`.
//    - Toda sustitución conserva el historial bi-temporal (`validoDesde`, `reemplazadoEn`, `reemplazadoPor`)
//      y enlaza aristas acíclicas (`reemplaza` | `relaciona`).
// 4. Redacción obligatoria de secretos antes de persistir o exportar.
// 5. Búsqueda híbrida BM25 + prioridad de nivel + recencia (con soporte de consulta histórica `enFecha`).
// 6. Auto-Dream en 4 fases (orientar -> recolectar -> consolidar/deduplicar con SHY -> podar/archivar)
//    preservando 100 % intactos `hold`, `constraint` y `bajaFrecuenciaCritica`, sellando recibo SHA-256.
// 7. Exportación portable `.mind` verificable criptográficamente con SHA-256 canónico.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { contieneSecretoTexto, redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { inspeccionarSecretosYPii } from "../equipo/mente-equipo.js";

export const VERSION_PUENTE_MENTE_VIVA = 1;
export const FORMATO_MANIFIESTO_MIND = "esme-mind-v1" as const;
export const ARCHIVO_NODOS_JSONL = "mente-bitemporal.jsonl";
export const ARCHIVO_ARISTAS_JSONL = "aristas-bitemporales.jsonl";
export const ARCHIVO_SUENIO_JSON = "suenio-estudio.json";

export const MAX_BYTES_ARCHIVO_MENTE = 4 * 1024 * 1024; // 4 MiB
export const MAX_CHARS_TEXTO_NODO = 1200;
export const MAX_LIMITE_BUSQUEDA = 100;
export const PESO_MINIMO_SHY_MENTE = 0.05;
export const PRESUPUESTO_SINAPTICO_DEFECTO = 6.0;
export const UMBRAL_PODA_CONFIANZA_DEFECTO = 0.1;
export const DIAS_CADUCIDAD_CONTEXTO_DEFECTO = 90;

export type NivelMenteViva = "hold" | "constraint" | "context";
export type TipoAristaMenteViva = "reemplaza" | "relaciona";

export const PRIORIDAD_NIVEL_MENTE: Readonly<Record<NivelMenteViva, number>> = {
  hold: 3,
  constraint: 2,
  context: 1,
};

export interface NodoMenteViva {
  readonly id: string;
  readonly texto: string;
  readonly nivel: NivelMenteViva;
  readonly dominio: string;
  readonly claveSemantica?: string;
  readonly validoDesde: string;
  readonly reemplazadoEn?: string;
  readonly reemplazadoPor?: string;
  readonly confianza: number;
  readonly origen: string;
  readonly bajaFrecuenciaCritica?: boolean;
  readonly archivado?: boolean;
  readonly sha256: string;
}

export interface AristaMenteViva {
  readonly id: string;
  readonly origen: string;
  readonly destino: string;
  readonly tipo: TipoAristaMenteViva;
  readonly motivo?: string;
  readonly creadaEn: string;
  readonly sha256: string;
}

export interface EntradaRecordarMente {
  readonly texto: string;
  readonly nivel: NivelMenteViva;
  readonly dominio?: string;
  readonly origen?: string;
  readonly claveSemantica?: string;
  readonly confianza?: number;
  readonly bajaFrecuenciaCritica?: boolean;
  readonly reemplazarId?: string;
}

export interface ResultadoRecordarMente {
  readonly ok: true;
  readonly nodo: NodoMenteViva;
  readonly aristasCreadas: readonly AristaMenteViva[];
  readonly reemplazos: readonly string[];
  readonly sobrescrituraBloqueadaPorJerarquia: boolean;
  readonly bloqueadoPorIds: readonly string[];
  readonly secretosRedactados: boolean;
}

export interface OpcionesBusquedaMente {
  readonly limite?: number;
  readonly dominio?: string;
  readonly incluirReemplazados?: boolean;
  readonly incluirArchivados?: boolean;
  readonly enFecha?: string | Date;
}

export interface ResultadoBusquedaMente {
  readonly nodo: NodoMenteViva;
  readonly puntuacion: number;
  readonly bm25: number;
  readonly factorNivel: number;
  readonly factorRecencia: number;
}

export interface EstadisticasGrafoMente {
  readonly totalNodos: number;
  readonly activos: number;
  readonly reemplazados: number;
  readonly archivados: number;
  readonly porNivel: {
    readonly hold: number;
    readonly constraint: number;
    readonly context: number;
  };
  readonly totalAristas: number;
  readonly cargaSinapticaActiva: number;
}

export interface ResumenShyAutoDream {
  readonly presupuestoObjetivo: number;
  readonly cargaAntes: number;
  readonly cargaDespues: number;
  readonly factorEscala: number;
  readonly presupuestoCumplido: boolean;
  readonly inmunesPreservados: readonly string[];
  readonly utilesPreservados: readonly string[];
  readonly reescalados: readonly string[];
}

export interface InformeAutoDream {
  readonly version: number;
  readonly ciclo: number;
  readonly ejecutadoEn: string;
  readonly checkpointSha256: string;
  readonly reciboSha256: string;
  readonly fases: {
    readonly orientar: {
      readonly totalNodos: number;
      readonly activosAntes: number;
      readonly cicloAciclicoVerificado: boolean;
    };
    readonly recolectar: {
      readonly duplicadosDetectados: number;
      readonly candidatosContexto: number;
      readonly protegidosInmunes: number;
    };
    readonly consolidar: {
      readonly duplicadosConsolidados: number;
      readonly shy: ResumenShyAutoDream;
    };
    readonly podar: {
      readonly archivados: readonly string[];
      readonly holdsIntactos: number;
      readonly constraintsIntactos: number;
    };
  };
  readonly nodosConsolidados: number;
  readonly nodosPodados: number;
  readonly holdsIntactos: number;
}

export interface GrafoMenteViva {
  readonly nodos: readonly NodoMenteViva[];
  readonly aristas: readonly AristaMenteViva[];
  readonly estadisticas: EstadisticasGrafoMente;
  readonly ultimoSuenio: InformeAutoDream | null;
}

export interface OpcionesAutoDreamMente {
  readonly presupuestoSinaptico?: number;
  readonly pesoMinimo?: number;
  readonly umbralPoda?: number;
  readonly diasCaducidadContexto?: number;
  readonly recibosUtiles?: readonly string[];
  readonly ahora?: string | Date;
}

export interface ManifiestoMind {
  readonly formato: typeof FORMATO_MANIFIESTO_MIND;
  readonly version: number;
  readonly exportadoEn: string;
  readonly estadisticas: EstadisticasGrafoMente;
  readonly nodos: readonly NodoMenteViva[];
  readonly aristas: readonly AristaMenteViva[];
  readonly ultimoSuenio: InformeAutoDream | null;
  readonly sha256: string;
}

export interface OpcionesPuenteMenteViva {
  readonly dirDatos: string;
  readonly ahora?: () => Date;
}

export interface PuenteMenteViva {
  readonly dirDatos: string;
  recordar(entrada: EntradaRecordarMente): ResultadoRecordarMente;
  buscar(consulta: string, limiteOpciones?: number | OpcionesBusquedaMente): readonly ResultadoBusquedaMente[];
  obtenerGrafo(): GrafoMenteViva;
  ejecutarAutoDream(opciones?: OpcionesAutoDreamMente): InformeAutoDream;
  exportarMind(): ManifiestoMind;
}

// ── Constantes de seguridad y normalización ───────────────────────────────────

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_CONTROL_RUTA = /[\x00-\x1f\x7f]/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;
const RE_DOMINIO_LIMPIO = /^[a-z0-9][a-z0-9._:/-]{0,63}$/;

const RE_PEM_PRIVADA = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi;
const RE_URL_CREDS = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const RE_KV_SECRETO =
  /\b([A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token|cookie|session[_-]?id)[A-Za-z0-9_-]*)\s*([=:])\s*(?:(["'])[^"'\r\n]{4,}\3|[^\s'",;}\]]{4,})/gi;
const RE_SECRETOS_EXTRA: readonly RegExp[] = [
  /\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b/g,
  /\bsk-[A-Za-z0-9]{20,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{12,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bhf_[A-Za-z0-9]{20,}\b/g,
  /\bpypi-AgEI[A-Za-z0-9_-]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b/gi,
];

const SEGMENTOS_PROHIBIDOS = new Set([
  "mente_v2",
  ".ssh",
  ".gnupg",
  ".aws",
  ".kube",
  ".git",
  ".claude",
  ".docker",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  "claves.env",
]);

const RE_ISO_ESTRICTA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const STOPWORDS_MENTE = new Set([
  "de", "la", "que", "el", "en", "y", "a", "los", "se", "del", "las", "un", "por", "con", "una",
  "su", "para", "es", "al", "lo", "como", "mas", "pero", "sus", "le", "ya", "o", "este", "esta",
  "entre", "cuando", "muy", "sobre", "tambien", "hasta", "hay", "donde", "todo", "todos", "uno",
  "the", "and", "that", "for", "with", "this", "from", "are", "was", "have", "will", "your", "into",
]);

const PALABRAS_NEGACION = new Set([
  "no", "nunca", "jamas", "prohibido", "prohibida", "prohibe", "evitar", "bloqueado", "bloqueada",
  "desactivar", "deshabilitar", "sin", "jamás", "never", "forbid", "forbidden", "disable", "avoid",
  "cannot", "cant", "dont", "prohibit",
]);

const RE_CUE_REEMPLAZO =
  /\b(?:en vez de|en lugar de|reemplaza|sustituye|ahora es|ahora usa|migrar a|cambiar a|pasamos a|en adelante|actualizado a|instead of|replaces|switched to)\b/i;

const RE_SLOT_CORCHETE = /^\s*\[(?:clave|tema)\s*=\s*([^\]]{1,80})\]\s*(.+)$/i;
const RE_SLOT_FUNCION = /^\s*(?:hecho|regla|decision|decisión|preferencia)\s*\(([^)]{1,80})\)\s*:\s*(.+)$/i;
const RE_SLOT_DOS_PUNTOS = /^\s*([a-zA-Záéíóúñü0-9._/-]{2,48})\s*:\s*(.+)$/;
const RE_SLOT_VERBO =
  /^\s*(?:el|la|los|las|nuestro|nuestra|the|our)?\s*([a-z0-9áéíóúñü_-]{3,40}(?:\s+[a-z0-9áéíóúñü_-]{2,32})?)\s+(?:es|usa|utiliza|corre\s+en|escucha\s+en|apunta\s+a|debe\s+ser|uses|is|runs\s+on)\s+(.+)$/i;

// ── Utilidades criptográficas y sanitización ──────────────────────────────────

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function compararShaSeguro(a: string, b: string): boolean {
  if (!RE_SHA256_HEX.test(a) || !RE_SHA256_HEX.test(b)) return false;
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function esObjetoPlanoSeguro(valor: unknown, profundidad = 0): valor is Record<string, unknown> {
  if (profundidad > 12 || typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    return false;
  }
  const proto = Object.getPrototypeOf(valor);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
      return false;
    }
    const v = (valor as Record<string, unknown>)[k];
    if (typeof v === "object" && v !== null) {
      if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === "object" && item !== null && !esObjetoPlanoSeguro(item, profundidad + 1)) {
            return false;
          }
        }
      } else if (!esObjetoPlanoSeguro(v, profundidad + 1)) {
        return false;
      }
    }
  }
  return true;
}

function parsearJsonSinPrototipo(crudo: string, contexto: string): unknown {
  if (/"(?:__proto__|constructor|prototype)"\s*:/.test(crudo)) {
    throw new Error(`clave de prototipo prohibida detectada en ${contexto}`);
  }
  const parsed: unknown = JSON.parse(crudo);
  if (!esObjetoPlanoSeguro(parsed)) {
    throw new Error(`objeto JSON inseguro o malformado en ${contexto}`);
  }
  return parsed;
}

function normalizarIsoUtc(valor: string | Date): string {
  const dt = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(`marca temporal ISO inválida: ${String(valor)}`);
  }
  return dt.toISOString();
}

function quitarTildes(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function tokenizarTexto(texto: string): string[] {
  const norm = quitarTildes(texto.normalize("NFKC")).toLowerCase();
  const crudos = norm.match(/[a-z0-9._/-]{2,}/g) ?? [];
  const out: string[] = [];
  for (const t of crudos) {
    const limpio = t.replace(/^[._/-]+|[._/-]+$/g, "");
    if (limpio.length >= 2 && !STOPWORDS_MENTE.has(limpio)) {
      out.push(limpio);
    }
  }
  return out;
}

function tokenizarSinNegaciones(texto: string): Set<string> {
  const out = new Set<string>();
  for (const t of tokenizarTexto(texto)) {
    if (!PALABRAS_NEGACION.has(t) && !/^\d+$/.test(t)) {
      out.add(t);
    }
  }
  return out;
}

function extraerNumerosYVersiones(texto: string): Set<string> {
  const matches = texto.toLowerCase().match(/\bv?\d+(?:\.\d+)*\b/g) ?? [];
  return new Set(matches);
}

function tienePolaridadNegativa(texto: string): boolean {
  const norm = quitarTildes(texto.normalize("NFKC")).toLowerCase();
  const palabras = norm.match(/[a-z0-9]+/g) ?? [];
  return palabras.some((p) => PALABRAS_NEGACION.has(p));
}

export function redactarSecretosMenteViva(texto: string): { readonly texto: string; readonly redactado: boolean } {
  const base = String(texto ?? "").replace(RE_CONTROL, "").trim();
  let out = redactarSecretosEcosistema(base);
  out = out.replace(RE_PEM_PRIVADA, "[SECRETO_REDACTADO]");
  out = out.replace(RE_URL_CREDS, "$1$2:[SECRETO_REDACTADO]@");
  out = out.replace(RE_KV_SECRETO, "$1$2[SECRETO_REDACTADO]");
  for (const re of RE_SECRETOS_EXTRA) {
    out = out.replace(re, "[SECRETO_REDACTADO]");
  }
  if (contieneSecretoTexto(out) || inspeccionarSecretosYPii(out).contieneSecretos) {
    // Última red de contención: reemplazar cualquier secuencia tipo credencial larga sospechosa
    out = out.replace(/\b(?:[A-Za-z0-9_-]{24,})\b/g, (tok) =>
      contieneSecretoTexto(tok) || inspeccionarSecretosYPii(tok).contieneSecretos ? "[SECRETO_REDACTADO]" : tok,
    );
  }
  return { texto: out, redactado: out !== base };
}

function normalizarDominio(dominio?: string): string {
  const raw = quitarTildes(String(dominio ?? "general").replace(RE_CONTROL, "").trim().toLowerCase())
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._:/-]/g, "");
  const limpio = raw.replace(/^[^a-z0-9]+/, "").slice(0, 64);
  if (!limpio || !RE_DOMINIO_LIMPIO.test(limpio)) {
    return "general";
  }
  return limpio;
}

function normalizarClaveSemantica(cruda?: string): string | undefined {
  if (!cruda) return undefined;
  const limpio = quitarTildes(cruda.replace(RE_CONTROL, "").trim().toLowerCase())
    .replace(/[^a-z0-9._:/-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return limpio.length >= 2 ? limpio : undefined;
}

function extraerClaveSemantica(texto: string, explicita?: string): string | undefined {
  const exp = normalizarClaveSemantica(explicita);
  if (exp) return exp;
  const m1 = RE_SLOT_CORCHETE.exec(texto);
  if (m1?.[1]) return normalizarClaveSemantica(m1[1]);
  const m2 = RE_SLOT_FUNCION.exec(texto);
  if (m2?.[1]) return normalizarClaveSemantica(m2[1]);
  const m3 = RE_SLOT_DOS_PUNTOS.exec(texto);
  if (m3?.[1] && !/^https?$/i.test(m3[1])) {
    const k = normalizarClaveSemantica(m3[1]);
    if (k && !STOPWORDS_MENTE.has(k)) return k;
  }
  const m4 = RE_SLOT_VERBO.exec(texto);
  if (m4?.[1]) {
    const k = normalizarClaveSemantica(m4[1]);
    if (k && !PALABRAS_NEGACION.has(k)) return k;
  }
  return undefined;
}

// ── Guardia Fail-Closed de Ruta Aislada (`dirDatos`) ──────────────────────────

function obtenerHomesUsuario(): readonly string[] {
  const homes = new Set<string>();
  try {
    const h = os.homedir();
    if (h) homes.add(path.resolve(h));
  } catch {
    // noop
  }
  try {
    const info = os.userInfo();
    if (info.homedir) homes.add(path.resolve(info.homedir));
  } catch {
    // noop
  }
  return [...homes];
}

function obtenerRutasProhibidasAbsolutas(): readonly string[] {
  const lista: string[] = [
    "/etc",
    "/proc",
    "/sys",
    "/dev",
    "/root",
    "/boot",
    "/sbin",
    "/usr/sbin",
  ];
  for (const home of obtenerHomesUsuario()) {
    lista.push(
      path.join(home, "Daimon", "data", "mente_v2"),
      path.join(home, ".config", "Esme", "mente"),
      path.join(home, "rea"),
      path.join(home, ".ssh"),
      path.join(home, ".gnupg"),
      path.join(home, ".aws"),
      path.join(home, ".kube"),
      path.join(home, ".claude"),
      path.join(home, ".docker"),
    );
  }
  return [...new Set(lista.map((p) => path.resolve(p)))];
}

function obtenerRaicesDemasiadoAmplias(): readonly string[] {
  const lista: string[] = [
    "/",
    "/home",
    "/tmp",
    "/var",
    "/var/tmp",
    "/usr",
  ];
  for (const home of obtenerHomesUsuario()) {
    lista.push(home, path.join(home, "Daimon"), path.join(home, "Daimon", "data"));
  }
  return [...new Set(lista.map((p) => path.resolve(p)))];
}

function esRutaProhibidaPorPolitica(rutaAbs: string): string | null {
  const norm = path.resolve(rutaAbs);
  const posix = norm.replace(/\\/g, "/");
  for (const amplia of obtenerRaicesDemasiadoAmplias()) {
    if (norm === amplia) {
      return `ruta demasiado amplia prohibida como dirDatos aislado: ${norm}`;
    }
  }
  if (/^\/home\/[^/]+\/daimon(?:\/data)?$/i.test(posix)) {
    return `ruta demasiado amplia prohibida como dirDatos aislado: ${norm}`;
  }
  for (const prohibida of obtenerRutasProhibidasAbsolutas()) {
    if (norm === prohibida || norm.startsWith(`${prohibida}${path.sep}`)) {
      return `acceso bloqueado fail-closed a ruta protegida: ${prohibida}`;
    }
  }
  if (/^\/home\/[^/]+\/daimon\/data\/mente_v2(?:\/|$)/i.test(posix)) {
    return "acceso bloqueado fail-closed a ruta protegida ~/Daimon/data/mente_v2";
  }
  if (/\/\.config\/esme\/mente(?:\/|$)/i.test(posix)) {
    return "acceso bloqueado fail-closed a ruta protegida .config/Esme/mente";
  }
  if (/^\/home\/[^/]+\/(?:rea|\.config\/esme\/mente)(?:\/|$)/i.test(posix)) {
    return "acceso bloqueado fail-closed a directorio privado ~/rea o .config/Esme/mente";
  }
  const segmentos = posix.split("/").filter(Boolean);
  for (const seg of segmentos) {
    const low = seg.toLowerCase();
    if (SEGMENTOS_PROHIBIDOS.has(low)) {
      return `acceso bloqueado fail-closed por segmento protegido «${seg}»`;
    }
  }
  return null;
}

function verificarAncestrosSinSymlinks(rutaAbs: string): string {
  const norm = path.resolve(rutaAbs);
  const partes = norm.split(path.sep).filter(Boolean);
  let actual: string = path.sep;
  let ancestroExistente: string = path.sep;
  let sufijoPendiente: string[] = [];
  let encontroFaltante = false;

  for (const seg of partes) {
    actual = path.join(actual, seg);
    if (encontroFaltante) {
      sufijoPendiente.push(seg);
      continue;
    }
    try {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new Error(`enlace simbólico bloqueado fail-closed en ruta: ${actual}`);
      }
      ancestroExistente = actual;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        encontroFaltante = true;
        sufijoPendiente.push(seg);
        continue;
      }
      throw err;
    }
  }
  const realAncestro = realpathSync(ancestroExistente);
  return sufijoPendiente.length > 0 ? path.join(realAncestro, ...sufijoPendiente) : realAncestro;
}

/**
 * Valida y prepara fail-closed `dirDatos` garantizando aislamiento absoluto respecto a
 * `mente_v2`, `~/.config/Esme/mente`, `~/rea`, `~/.ssh`, traversal `..` y enlaces simbólicos.
 */
export function validarDirDatosAislado(dirDatos: string): string {
  if (typeof dirDatos !== "string" || dirDatos.trim().length === 0 || dirDatos.length > 512) {
    throw new Error("dirDatos inválido o vacío");
  }
  if (RE_CONTROL_RUTA.test(dirDatos) || dirDatos.includes("\0")) {
    throw new Error("dirDatos contiene caracteres de control prohibidos");
  }
  const cruda = dirDatos.trim();
  if (cruda.includes("\\")) {
    throw new Error("dirDatos no admite separadores invertidos");
  }
  if (/^~[^/]/.test(cruda)) {
    throw new Error("dirDatos con expansión de usuario ajeno rechazada");
  }
  const segmentosCrudos = cruda.split("/");
  for (const s of segmentosCrudos) {
    if (s === ".." || /%2e%2e/i.test(s)) {
      throw new Error("dirDatos contiene traversal «..» prohibido");
    }
  }

  const expandida = cruda === "~" ? os.homedir() : cruda.startsWith("~/") ? path.join(os.homedir(), cruda.slice(2)) : cruda;
  const abs = path.resolve(expandida);

  const motivoLex = esRutaProhibidaPorPolitica(abs);
  if (motivoLex) {
    throw new Error(motivoLex);
  }

  const realProyectada = verificarAncestrosSinSymlinks(abs);
  const motivoReal = esRutaProhibidaPorPolitica(realProyectada);
  if (motivoReal) {
    throw new Error(motivoReal);
  }

  try {
    const stExistente = lstatSync(abs);
    if (stExistente.isSymbolicLink() || !stExistente.isDirectory()) {
      throw new Error(`dirDatos debe ser un directorio real (no symlink ni archivo): ${abs}`);
    }
    if (typeof process.getuid === "function" && stExistente.uid !== process.getuid()) {
      throw new Error(`dirDatos pertenece a otro usuario: ${abs}`);
    }
    if ((stExistente.mode & 0o002) !== 0) {
      throw new Error(`dirDatos tiene permisos inseguros (escritura para otros): ${abs}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
    mkdirSync(abs, { recursive: true, mode: 0o700 });
  }

  // Re-verificación post-mkdir anti-TOCTOU
  const realFinal = verificarAncestrosSinSymlinks(abs);
  const motivoFinal = esRutaProhibidaPorPolitica(realFinal);
  if (motivoFinal) {
    throw new Error(motivoFinal);
  }
  const stFinal = lstatSync(abs);
  if (stFinal.isSymbolicLink() || !stFinal.isDirectory()) {
    throw new Error(`dirDatos alterado tras creación: ${abs}`);
  }
  return realFinal;
}

// ── Lectura/Escritura Atómica `O_NOFOLLOW` + `0600` ───────────────────────────

function leerArchivoSeguroNoFollow(dirDatos: string, nombreArchivo: string): string | null {
  if (nombreArchivo.includes("/") || nombreArchivo.includes("\\") || nombreArchivo.includes("..")) {
    throw new Error(`nombre de archivo inválido: ${nombreArchivo}`);
  }
  verificarAncestrosSinSymlinks(dirDatos);
  const ruta = path.join(dirDatos, nombreArchivo);
  let fd = -1;
  try {
    fd = openSync(ruta, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return null;
    }
    if (code === "ELOOP") {
      throw new Error(`enlace simbólico bloqueado al leer ${nombreArchivo}`);
    }
    throw err;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new Error(`${nombreArchivo} no es un archivo regular`);
    }
    if (st.size > MAX_BYTES_ARCHIVO_MENTE) {
      throw new Error(`${nombreArchivo} excede el tamaño seguro (${MAX_BYTES_ARCHIVO_MENTE} bytes)`);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`${nombreArchivo} pertenece a otro usuario`);
    }
    if ((st.mode & 0o022) !== 0) {
      throw new Error(`${nombreArchivo} tiene permisos inseguros (escritura de grupo/otros)`);
    }
    const contenido = readFileSync(fd, "utf-8");
    if (Buffer.byteLength(contenido, "utf-8") > MAX_BYTES_ARCHIVO_MENTE) {
      throw new Error(`${nombreArchivo} excede el límite seguro en memoria`);
    }
    return contenido;
  } finally {
    if (fd >= 0) {
      closeSync(fd);
    }
  }
}

function escribirArchivoAtomico0600(dirDatos: string, nombreArchivo: string, contenido: string): void {
  if (nombreArchivo.includes("/") || nombreArchivo.includes("\\") || nombreArchivo.includes("..")) {
    throw new Error(`nombre de archivo inválido: ${nombreArchivo}`);
  }
  verificarAncestrosSinSymlinks(dirDatos);
  const ruta = path.join(dirDatos, nombreArchivo);

  // Asegurar que el destino actual (si existe) no es un symlink
  try {
    const stDest = lstatSync(ruta);
    if (stDest.isSymbolicLink() || !stDest.isFile()) {
      throw new Error(`destino inseguro (symlink o no-archivo): ${nombreArchivo}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }

  const buf = Buffer.from(contenido, "utf-8");
  if (buf.byteLength > MAX_BYTES_ARCHIVO_MENTE) {
    throw new Error(`${nombreArchivo} supera el límite seguro (${MAX_BYTES_ARCHIVO_MENTE} bytes)`);
  }

  const tmp = path.join(dirDatos, `.${nombreArchivo}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  let fd = -1;
  try {
    fd = openSync(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW, 0o600);
    let offset = 0;
    while (offset < buf.length) {
      offset += writeSync(fd, buf, offset, buf.length - offset);
    }
    fchmodSync(fd, 0o600);
    fsyncSync(fd);
    closeSync(fd);
    fd = -1;
    renameSync(tmp, ruta);
  } catch (err) {
    if (fd >= 0) {
      try {
        closeSync(fd);
      } catch {
        // noop
      }
    }
    try {
      unlinkSync(tmp);
    } catch {
      // noop
    }
    throw err;
  }
}

// ── Sellado SHA-256 de Nodos, Aristas y Manifiestos ───────────────────────────

function sellarNodo(sinSha: Omit<NodoMenteViva, "sha256">): NodoMenteViva {
  const sha256 = sha256Hex(`esme-nodo-mente-v1\n${jsonCanonico(sinSha)}`);
  return { ...sinSha, sha256 };
}

function verificarNodo(raw: unknown, linea: number): NodoMenteViva {
  if (!esObjetoPlanoSeguro(raw)) {
    throw new Error(`nodo malformado en línea ${linea}`);
  }
  const clavesPermitidas = new Set([
    "id",
    "texto",
    "nivel",
    "dominio",
    "claveSemantica",
    "validoDesde",
    "reemplazadoEn",
    "reemplazadoPor",
    "confianza",
    "origen",
    "bajaFrecuenciaCritica",
    "archivado",
    "sha256",
  ]);
  for (const k of Object.getOwnPropertyNames(raw)) {
    if (!clavesPermitidas.has(k)) {
      throw new Error(`campo no permitido «${k}» en nodo línea ${linea}`);
    }
  }
  const id = raw.id;
  const texto = raw.texto;
  const nivel = raw.nivel;
  const dominio = raw.dominio;
  const validoDesde = raw.validoDesde;
  const confianza = raw.confianza;
  const origen = raw.origen;
  const sha256 = raw.sha256;

  if (typeof id !== "string" || id.length < 3 || id.length > 96) {
    throw new Error(`id de nodo inválido en línea ${linea}`);
  }
  if (typeof texto !== "string" || texto.length === 0 || texto.length > MAX_CHARS_TEXTO_NODO) {
    throw new Error(`texto de nodo inválido en línea ${linea}`);
  }
  if (nivel !== "hold" && nivel !== "constraint" && nivel !== "context") {
    throw new Error(`nivel inválido en línea ${linea}`);
  }
  if (typeof dominio !== "string" || !RE_DOMINIO_LIMPIO.test(dominio)) {
    throw new Error(`dominio inválido en línea ${linea}`);
  }
  if (typeof validoDesde !== "string" || !RE_ISO_ESTRICTA.test(validoDesde) || Number.isNaN(Date.parse(validoDesde))) {
    throw new Error(`validoDesde inválido en línea ${linea}`);
  }
  if (typeof confianza !== "number" || !Number.isFinite(confianza) || confianza < 0 || confianza > 1) {
    throw new Error(`confianza inválida en línea ${linea}`);
  }
  if (typeof origen !== "string" || origen.length === 0 || origen.length > 96) {
    throw new Error(`origen inválido en línea ${linea}`);
  }
  if (typeof sha256 !== "string" || !RE_SHA256_HEX.test(sha256)) {
    throw new Error(`sha256 inválido en línea ${linea}`);
  }
  if (raw.claveSemantica !== undefined && typeof raw.claveSemantica !== "string") {
    throw new Error(`claveSemantica inválida en línea ${linea}`);
  }
  if (
    raw.reemplazadoEn !== undefined &&
    (typeof raw.reemplazadoEn !== "string" || !RE_ISO_ESTRICTA.test(raw.reemplazadoEn) || Number.isNaN(Date.parse(raw.reemplazadoEn)))
  ) {
    throw new Error(`reemplazadoEn inválido en línea ${linea}`);
  }
  if (raw.reemplazadoPor !== undefined && typeof raw.reemplazadoPor !== "string") {
    throw new Error(`reemplazadoPor inválido en línea ${linea}`);
  }
  if (raw.bajaFrecuenciaCritica !== undefined && typeof raw.bajaFrecuenciaCritica !== "boolean") {
    throw new Error(`bajaFrecuenciaCritica inválida en línea ${linea}`);
  }
  if (raw.archivado !== undefined && typeof raw.archivado !== "boolean") {
    throw new Error(`archivado inválido en línea ${linea}`);
  }
  if (raw.archivado === true && (nivel === "hold" || nivel === "constraint")) {
    throw new Error(`invariante violado en línea ${linea}: nivel «${nivel}» jamás puede marcarse archivado`);
  }

  const sinSha: Omit<NodoMenteViva, "sha256"> = {
    id,
    texto,
    nivel,
    dominio,
    validoDesde,
    confianza,
    origen,
    ...(raw.claveSemantica !== undefined ? { claveSemantica: raw.claveSemantica } : {}),
    ...(raw.reemplazadoEn !== undefined ? { reemplazadoEn: raw.reemplazadoEn } : {}),
    ...(raw.reemplazadoPor !== undefined ? { reemplazadoPor: raw.reemplazadoPor } : {}),
    ...(raw.bajaFrecuenciaCritica !== undefined ? { bajaFrecuenciaCritica: raw.bajaFrecuenciaCritica } : {}),
    ...(raw.archivado !== undefined ? { archivado: raw.archivado } : {}),
  };
  const esperada = sha256Hex(`esme-nodo-mente-v1\n${jsonCanonico(sinSha)}`);
  if (!compararShaSeguro(esperada, sha256)) {
    throw new Error(`integridad SHA-256 inválida en nodo «${id}» (línea ${linea}): posible manipulación`);
  }
  return { ...sinSha, sha256 };
}

function sellarArista(sinSha: Omit<AristaMenteViva, "sha256">): AristaMenteViva {
  const sha256 = sha256Hex(`esme-arista-mente-v1\n${jsonCanonico(sinSha)}`);
  return { ...sinSha, sha256 };
}

function verificarArista(raw: unknown, linea: number): AristaMenteViva {
  if (!esObjetoPlanoSeguro(raw)) {
    throw new Error(`arista malformada en línea ${linea}`);
  }
  const clavesPermitidas = new Set(["id", "origen", "destino", "tipo", "motivo", "creadaEn", "sha256"]);
  for (const k of Object.getOwnPropertyNames(raw)) {
    if (!clavesPermitidas.has(k)) {
      throw new Error(`campo no permitido «${k}» en arista línea ${linea}`);
    }
  }
  const { id, origen, destino, tipo, motivo, creadaEn, sha256 } = raw;
  if (typeof id !== "string" || typeof origen !== "string" || typeof destino !== "string") {
    throw new Error(`arista con ids inválidos en línea ${linea}`);
  }
  if (tipo !== "reemplaza" && tipo !== "relaciona") {
    throw new Error(`tipo de arista inválido en línea ${linea}`);
  }
  if (motivo !== undefined && typeof motivo !== "string") {
    throw new Error(`motivo de arista inválido en línea ${linea}`);
  }
  if (typeof creadaEn !== "string" || Number.isNaN(Date.parse(creadaEn))) {
    throw new Error(`creadaEn inválido en línea ${linea}`);
  }
  if (typeof sha256 !== "string" || !RE_SHA256_HEX.test(sha256)) {
    throw new Error(`sha256 de arista inválido en línea ${linea}`);
  }
  const sinSha: Omit<AristaMenteViva, "sha256"> = {
    id,
    origen,
    destino,
    tipo,
    creadaEn,
    ...(motivo !== undefined ? { motivo } : {}),
  };
  const esperada = sha256Hex(`esme-arista-mente-v1\n${jsonCanonico(sinSha)}`);
  if (!compararShaSeguro(esperada, sha256)) {
    throw new Error(`integridad SHA-256 inválida en arista «${id}» (línea ${linea})`);
  }
  return { ...sinSha, sha256 };
}

function detectarCicloReemplaza(aristas: readonly AristaMenteViva[]): boolean {
  const ady = new Map<string, string[]>();
  for (const a of aristas) {
    if (a.tipo !== "reemplaza") continue;
    if (a.origen === a.destino) return true;
    const list = ady.get(a.origen) ?? [];
    list.push(a.destino);
    ady.set(a.origen, list);
  }
  const estado = new Map<string, 1 | 2>(); // 1=visitando, 2=hecho
  const dfs = (u: string): boolean => {
    estado.set(u, 1);
    for (const v of ady.get(u) ?? []) {
      const e = estado.get(v);
      if (e === 1) return true;
      if (!e && dfs(v)) return true;
    }
    estado.set(u, 2);
    return false;
  };
  for (const k of ady.keys()) {
    if (!estado.get(k) && dfs(k)) return true;
  }
  return false;
}

// ── Detección Determinista de Contradicciones y Relaciones ────────────────────

function calcularSolape(a: ReadonlySet<string>, b: ReadonlySet<string>): { readonly jaccard: number; readonly overlap: number; readonly comunes: number } {
  if (a.size === 0 || b.size === 0) return { jaccard: 0, overlap: 0, comunes: 0 };
  let comunes = 0;
  for (const t of a) {
    if (b.has(t)) comunes++;
  }
  const union = a.size + b.size - comunes;
  return {
    jaccard: comunes / Math.max(1, union),
    overlap: comunes / Math.max(1, Math.min(a.size, b.size)),
    comunes,
  };
}

function evaluarRelacionConActivo(
  nuevoTexto: string,
  nuevoDominio: string,
  nuevaClave: string | undefined,
  prev: NodoMenteViva,
): "contradiccion" | "relacion" | null {
  const normNuevo = quitarTildes(nuevoTexto.toLowerCase()).replace(/\s+/g, " ").trim();
  const normPrev = quitarTildes(prev.texto.toLowerCase()).replace(/\s+/g, " ").trim();
  if (normNuevo === normPrev && nuevoDominio === prev.dominio) {
    return "relacion";
  }

  // 1. Mismo dominio y misma clave semántica con valor distinto => actualización / contradicción
  if (nuevoDominio === prev.dominio && nuevaClave && prev.claveSemantica && nuevaClave === prev.claveSemantica) {
    return "contradiccion";
  }

  const toksNuevo = tokenizarSinNegaciones(nuevoTexto);
  const toksPrev = tokenizarSinNegaciones(prev.texto);
  const { overlap, jaccard, comunes } = calcularSolape(toksNuevo, toksPrev);

  if (nuevoDominio === prev.dominio && comunes >= 2 && overlap >= 0.45) {
    const negNuevo = tienePolaridadNegativa(nuevoTexto);
    const negPrev = tienePolaridadNegativa(prev.texto);
    if (negNuevo !== negPrev) {
      return "contradiccion";
    }
    if (RE_CUE_REEMPLAZO.test(nuevoTexto)) {
      return "contradiccion";
    }
    const numsNuevo = extraerNumerosYVersiones(nuevoTexto);
    const numsPrev = extraerNumerosYVersiones(prev.texto);
    if (numsNuevo.size > 0 && numsPrev.size > 0) {
      let iguales = numsNuevo.size === numsPrev.size;
      if (iguales) {
        for (const n of numsNuevo) {
          if (!numsPrev.has(n)) {
            iguales = false;
            break;
          }
        }
      }
      if (!iguales) {
        return "contradiccion";
      }
    }
  }

  if ((nuevoDominio === prev.dominio && comunes >= 2 && (overlap >= 0.35 || jaccard >= 0.25)) || (comunes >= 3 && overlap >= 0.5)) {
    return "relacion";
  }
  return null;
}

// ── Reescalado Homeostático SHY (Fiel a `daimon/suenio.py` v3) ────────────────

function aplicarShySobreNodos(
  nodosActivos: readonly NodoMenteViva[],
  presupuestoObjetivo: number,
  pesoMinimo: number,
  recibosUtiles: ReadonlySet<string>,
): { readonly resumen: ResumenShyAutoDream; readonly nuevasConfianzas: ReadonlyMap<string, number> } {
  const inmunes: NodoMenteViva[] = [];
  const utiles: NodoMenteViva[] = [];
  const escalables: NodoMenteViva[] = [];

  for (const n of nodosActivos) {
    if (n.nivel === "hold" || n.nivel === "constraint" || n.bajaFrecuenciaCritica === true) {
      inmunes.push(n);
    } else if (recibosUtiles.has(n.id)) {
      utiles.push(n);
    } else {
      escalables.push(n);
    }
  }

  const cargaInmunes = inmunes.reduce((acc, n) => acc + n.confianza, 0);
  const cargaUtiles = utiles.reduce((acc, n) => acc + n.confianza, 0);
  const cargaFijos = cargaInmunes + cargaUtiles;
  const cargaEscalables = escalables.reduce((acc, n) => acc + n.confianza, 0);
  const cargaAntes = cargaFijos + cargaEscalables;

  const nuevasConfianzas = new Map<string, number>();
  const reescalados: string[] = [];
  let factorEscala = 1.0;

  if (cargaAntes > presupuestoObjetivo + 1e-12 && cargaEscalables > 0) {
    const cupoEscalable = Math.max(0, presupuestoObjetivo - cargaFijos);
    factorEscala = cupoEscalable / cargaEscalables;

    if (cupoEscalable <= 0) {
      for (const n of escalables) {
        const wNuevo = Math.round(Math.min(n.confianza, pesoMinimo) * 1e6) / 1e6;
        nuevasConfianzas.set(n.id, wNuevo);
        reescalados.push(n.id);
      }
    } else {
      const pMinEf = Math.min(pesoMinimo, cupoEscalable / escalables.length);
      let pendientes = escalables.filter((n) => n.confianza > 0);
      const fijados = new Map<string, number>();
      let cupoRestante = cupoEscalable;

      while (pendientes.length > 0) {
        const sumaPend = pendientes.reduce((acc, n) => acc + n.confianza, 0);
        if (sumaPend <= 0) break;
        const alpha = cupoRestante / sumaPend;
        const nuevosFijos = pendientes.filter((n) => n.confianza * alpha < Math.min(n.confianza, pMinEf));
        if (nuevosFijos.length === 0) {
          for (const n of pendientes) {
            fijados.set(n.id, n.confianza * alpha);
          }
          factorEscala = alpha;
          break;
        }
        const fijosSet = new Set(nuevosFijos.map((n) => n.id));
        for (const n of nuevosFijos) {
          const valPiso = Math.min(n.confianza, pMinEf);
          fijados.set(n.id, valPiso);
          cupoRestante = Math.max(0, cupoRestante - valPiso);
        }
        pendientes = pendientes.filter((n) => !fijosSet.has(n.id));
      }

      for (const n of escalables) {
        const wNuevo = Math.round((fijados.get(n.id) ?? 0) * 1e6) / 1e6;
        nuevasConfianzas.set(n.id, wNuevo);
        reescalados.push(n.id);
      }
    }
  }

  let cargaDespues = cargaFijos;
  for (const n of escalables) {
    cargaDespues += nuevasConfianzas.get(n.id) ?? n.confianza;
  }

  return {
    nuevasConfianzas,
    resumen: {
      presupuestoObjetivo,
      cargaAntes: Math.round(cargaAntes * 1e6) / 1e6,
      cargaDespues: Math.round(cargaDespues * 1e6) / 1e6,
      factorEscala: Math.round(factorEscala * 1e6) / 1e6,
      presupuestoCumplido: cargaDespues <= presupuestoObjetivo + 1e-6,
      inmunesPreservados: inmunes.map((n) => n.id),
      utilesPreservados: utiles.map((n) => n.id),
      reescalados,
    },
  };
}

// ── Verificador Estricto de InformeAutoDream y Manifiestos `.mind` ────────────

function verificarResumenShy(raw: unknown): boolean {
  if (!esObjetoPlanoSeguro(raw)) return false;
  const claves = new Set([
    "presupuestoObjetivo",
    "cargaAntes",
    "cargaDespues",
    "factorEscala",
    "presupuestoCumplido",
    "inmunesPreservados",
    "utilesPreservados",
    "reescalados",
  ]);
  for (const k of Object.getOwnPropertyNames(raw)) {
    if (!claves.has(k)) return false;
  }
  return (
    typeof raw.presupuestoObjetivo === "number" &&
    Number.isFinite(raw.presupuestoObjetivo) &&
    raw.presupuestoObjetivo > 0 &&
    typeof raw.cargaAntes === "number" &&
    Number.isFinite(raw.cargaAntes) &&
    raw.cargaAntes >= 0 &&
    typeof raw.cargaDespues === "number" &&
    Number.isFinite(raw.cargaDespues) &&
    raw.cargaDespues >= 0 &&
    typeof raw.factorEscala === "number" &&
    Number.isFinite(raw.factorEscala) &&
    raw.factorEscala >= 0 &&
    typeof raw.presupuestoCumplido === "boolean" &&
    Array.isArray(raw.inmunesPreservados) &&
    raw.inmunesPreservados.every((x) => typeof x === "string") &&
    Array.isArray(raw.utilesPreservados) &&
    raw.utilesPreservados.every((x) => typeof x === "string") &&
    Array.isArray(raw.reescalados) &&
    raw.reescalados.every((x) => typeof x === "string")
  );
}

function verificarInformeAutoDream(raw: unknown): InformeAutoDream {
  if (!esObjetoPlanoSeguro(raw)) {
    throw new Error("ultimoSuenio inválido: no es un objeto plano");
  }
  const clavesInforme = new Set([
    "version",
    "ciclo",
    "ejecutadoEn",
    "checkpointSha256",
    "reciboSha256",
    "fases",
    "nodosConsolidados",
    "nodosPodados",
    "holdsIntactos",
    "shy",
    "totalAristas",
  ]);
  for (const k of Object.getOwnPropertyNames(raw)) {
    if (!clavesInforme.has(k)) {
      throw new Error(`campo no permitido en ultimoSuenio: «${k}»`);
    }
  }
  if (!Number.isSafeInteger(raw.version) || (raw.version as number) < 1) {
    throw new Error("version de ultimoSuenio inválida");
  }
  if (!Number.isSafeInteger(raw.ciclo) || (raw.ciclo as number) < 1) {
    throw new Error("ciclo de ultimoSuenio inválido");
  }
  if (typeof raw.ejecutadoEn !== "string" || !RE_ISO_ESTRICTA.test(raw.ejecutadoEn) || Number.isNaN(Date.parse(raw.ejecutadoEn))) {
    throw new Error("ejecutadoEn de ultimoSuenio inválido");
  }
  if (typeof raw.checkpointSha256 !== "string" || !RE_SHA256_HEX.test(raw.checkpointSha256)) {
    throw new Error("checkpointSha256 de ultimoSuenio inválido");
  }
  if (typeof raw.reciboSha256 !== "string" || !RE_SHA256_HEX.test(raw.reciboSha256)) {
    throw new Error("reciboSha256 de ultimoSuenio inválido");
  }
  if (
    !Number.isSafeInteger(raw.nodosConsolidados) ||
    (raw.nodosConsolidados as number) < 0 ||
    !Number.isSafeInteger(raw.nodosPodados) ||
    (raw.nodosPodados as number) < 0 ||
    !Number.isSafeInteger(raw.holdsIntactos) ||
    (raw.holdsIntactos as number) < 0
  ) {
    throw new Error("contadores de ultimoSuenio inválidos");
  }
  if (!esObjetoPlanoSeguro(raw.fases)) {
    throw new Error("fases de ultimoSuenio inválidas");
  }
  const f = raw.fases;
  const clavesFases = new Set(["orientar", "recolectar", "consolidar", "podar"]);
  for (const k of Object.getOwnPropertyNames(f)) {
    if (!clavesFases.has(k)) {
      throw new Error(`fase no permitida en ultimoSuenio: «${k}»`);
    }
  }
  if (
    !esObjetoPlanoSeguro(f.orientar) ||
    f.orientar.cicloAciclicoVerificado !== true ||
    !Number.isSafeInteger(f.orientar.totalNodos) ||
    !Number.isSafeInteger(f.orientar.activosAntes)
  ) {
    throw new Error("fase orientar inválida en ultimoSuenio");
  }
  if (
    !esObjetoPlanoSeguro(f.recolectar) ||
    !Number.isSafeInteger(f.recolectar.duplicadosDetectados) ||
    !Number.isSafeInteger(f.recolectar.candidatosContexto) ||
    !Number.isSafeInteger(f.recolectar.protegidosInmunes)
  ) {
    throw new Error("fase recolectar inválida en ultimoSuenio");
  }
  if (
    !esObjetoPlanoSeguro(f.consolidar) ||
    !Number.isSafeInteger(f.consolidar.duplicadosConsolidados) ||
    !verificarResumenShy(f.consolidar.shy)
  ) {
    throw new Error("fase consolidar inválida en ultimoSuenio");
  }
  if (
    !esObjetoPlanoSeguro(f.podar) ||
    !Array.isArray(f.podar.archivados) ||
    !f.podar.archivados.every((x) => typeof x === "string") ||
    !Number.isSafeInteger(f.podar.holdsIntactos) ||
    !Number.isSafeInteger(f.podar.constraintsIntactos)
  ) {
    throw new Error("fase podar inválida en ultimoSuenio");
  }
  if (raw.shy !== undefined && !verificarResumenShy(raw.shy)) {
    throw new Error("campo shy inválido en ultimoSuenio");
  }
  if (raw.totalAristas !== undefined && (!Number.isSafeInteger(raw.totalAristas) || (raw.totalAristas as number) < 0)) {
    throw new Error("totalAristas inválido en ultimoSuenio");
  }

  const { reciboSha256, ...sinRecibo } = raw;
  const esperaTs = sha256Hex(`esme-autodream-recibo-v1\n${jsonCanonico(sinRecibo)}`);
  const esperaPy =
    raw.totalAristas !== undefined && raw.shy !== undefined
      ? sha256Hex(`esme-puente-estudio-suenio-v1\n${jsonCanonico(sinRecibo)}`)
      : null;
  const selloValido =
    compararShaSeguro(esperaTs, reciboSha256 as string) ||
    (esperaPy !== null && compararShaSeguro(esperaPy, reciboSha256 as string));
  if (!selloValido) {
    throw new Error("reciboSha256 de ultimoSuenio no coincide");
  }
  return raw as unknown as InformeAutoDream;
}

export function verificarManifiestoMind(
  manifiesto: unknown,
): { readonly valido: true } | { readonly valido: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(manifiesto)) {
    return { valido: false, motivo: "manifiesto .mind inválido o con claves de prototipo" };
  }
  const clavesPermitidas = new Set([
    "formato",
    "version",
    "exportadoEn",
    "estadisticas",
    "nodos",
    "aristas",
    "ultimoSuenio",
    "sha256",
  ]);
  for (const k of Object.getOwnPropertyNames(manifiesto)) {
    if (!clavesPermitidas.has(k)) {
      return { valido: false, motivo: `campo no permitido en manifiesto .mind: «${k}»` };
    }
  }
  if (manifiesto.formato !== FORMATO_MANIFIESTO_MIND || manifiesto.version !== VERSION_PUENTE_MENTE_VIVA) {
    return { valido: false, motivo: "formato o versión .mind incompatible" };
  }
  if (
    typeof manifiesto.exportadoEn !== "string" ||
    !RE_ISO_ESTRICTA.test(manifiesto.exportadoEn) ||
    Number.isNaN(Date.parse(manifiesto.exportadoEn))
  ) {
    return { valido: false, motivo: "exportadoEn de manifiesto .mind no es ISO-8601 válido" };
  }
  if (typeof manifiesto.sha256 !== "string" || !RE_SHA256_HEX.test(manifiesto.sha256)) {
    return { valido: false, motivo: "sha256 ausente o malformado" };
  }
  if (!Array.isArray(manifiesto.nodos) || !Array.isArray(manifiesto.aristas)) {
    return { valido: false, motivo: "nodos o aristas ausentes en manifiesto .mind" };
  }
  if (!esObjetoPlanoSeguro(manifiesto.estadisticas)) {
    return { valido: false, motivo: "estadisticas inválidas en manifiesto .mind" };
  }

  const nodosValidos: NodoMenteViva[] = [];
  const aristasValidas: AristaMenteViva[] = [];
  const idsNodos = new Set<string>();
  const idsAristas = new Set<string>();
  try {
    for (let i = 0; i < manifiesto.nodos.length; i++) {
      const n = verificarNodo(manifiesto.nodos[i], i + 1);
      if (idsNodos.has(n.id)) {
        return { valido: false, motivo: `ID de nodo duplicado en manifiesto .mind: «${n.id}»` };
      }
      idsNodos.add(n.id);
      nodosValidos.push(n);
    }
    for (let i = 0; i < manifiesto.aristas.length; i++) {
      const a = verificarArista(manifiesto.aristas[i], i + 1);
      if (idsAristas.has(a.id)) {
        return { valido: false, motivo: `ID de arista duplicado en manifiesto .mind: «${a.id}»` };
      }
      idsAristas.add(a.id);
      aristasValidas.push(a);
    }
    if (detectarCicloReemplaza(aristasValidas)) {
      return { valido: false, motivo: "ciclo detectado en aristas «reemplaza» del manifiesto .mind" };
    }
    if (manifiesto.ultimoSuenio !== null) {
      verificarInformeAutoDream(manifiesto.ultimoSuenio);
    }
  } catch (err) {
    return { valido: false, motivo: err instanceof Error ? err.message : "contenido corrupto en manifiesto .mind" };
  }

  const estEsperadas = calcularEstadisticas(nodosValidos, aristasValidas);
  if (jsonCanonico(manifiesto.estadisticas) !== jsonCanonico(estEsperadas)) {
    return { valido: false, motivo: "estadisticas de manifiesto .mind no coinciden con los nodos/aristas reales" };
  }

  const { sha256, ...sinSha } = manifiesto;
  const esperada = sha256Hex(`${FORMATO_MANIFIESTO_MIND}\n${jsonCanonico(sinSha)}`);
  if (!compararShaSeguro(esperada, sha256)) {
    return { valido: false, motivo: "digest SHA-256 de manifiesto .mind no coincide" };
  }
  return { valido: true };
}

// ── Constructor Principal `crearPuenteMenteViva` ──────────────────────────────

interface EstadoSuenioPersistido {
  readonly version: number;
  readonly ciclos: number;
  readonly ultimoSuenio: InformeAutoDream | null;
  readonly sha256: string;
}

function calcularEstadisticas(
  nodos: readonly NodoMenteViva[],
  aristas: readonly AristaMenteViva[],
): EstadisticasGrafoMente {
  let activos = 0;
  let reemplazados = 0;
  let archivados = 0;
  let hold = 0;
  let constraint = 0;
  let context = 0;
  let cargaSinapticaActiva = 0;

  for (const n of nodos) {
    if (n.nivel === "hold") hold++;
    else if (n.nivel === "constraint") constraint++;
    else context++;

    if (n.reemplazadoEn) {
      reemplazados++;
    } else if (n.archivado) {
      archivados++;
    } else {
      activos++;
      cargaSinapticaActiva += n.confianza;
    }
  }
  return {
    totalNodos: nodos.length,
    activos,
    reemplazados,
    archivados,
    porNivel: { hold, constraint, context },
    totalAristas: aristas.length,
    cargaSinapticaActiva: Math.round(cargaSinapticaActiva * 1e6) / 1e6,
  };
}

export function crearPuenteMenteViva(opciones: OpcionesPuenteMenteViva): PuenteMenteViva {
  if (!esObjetoPlanoSeguro(opciones)) {
    throw new Error("opciones inválidas para crearPuenteMenteViva");
  }
  const dirSeguro = validarDirDatosAislado(opciones.dirDatos);
  const reloj = opciones.ahora ?? (() => new Date());

  const nodosMap = new Map<string, NodoMenteViva>();
  const aristasMap = new Map<string, AristaMenteViva>();
  let ciclosSuenio = 0;
  let ultimoSuenio: InformeAutoDream | null = null;

  const capturarInstantanea = () => ({
    nodos: new Map(nodosMap),
    aristas: new Map(aristasMap),
    ciclos: ciclosSuenio,
    ultimo: ultimoSuenio ? structuredClone(ultimoSuenio) : null,
  });

  const restaurarInstantanea = (snap: ReturnType<typeof capturarInstantanea>): void => {
    nodosMap.clear();
    for (const [k, v] of snap.nodos) nodosMap.set(k, v);
    aristasMap.clear();
    for (const [k, v] of snap.aristas) aristasMap.set(k, v);
    ciclosSuenio = snap.ciclos;
    ultimoSuenio = snap.ultimo;
  };

  // Carga inicial fail-closed desde JSONL + estado sueño
  const cargarDesdeDisco = (): void => {
    nodosMap.clear();
    aristasMap.clear();

    const rawNodos = leerArchivoSeguroNoFollow(dirSeguro, ARCHIVO_NODOS_JSONL);
    if (rawNodos !== null) {
      const lineas = rawNodos.split("\n");
      for (let i = 0; i < lineas.length; i++) {
        const l = lineas[i]!.trim();
        if (!l) continue;
        const parsed = parsearJsonSinPrototipo(l, `${ARCHIVO_NODOS_JSONL}:${i + 1}`);
        const nodo = verificarNodo(parsed, i + 1);
        if (nodosMap.has(nodo.id)) {
          throw new Error(`ID de nodo duplicado «${nodo.id}» en ${ARCHIVO_NODOS_JSONL}:${i + 1}`);
        }
        nodosMap.set(nodo.id, nodo);
      }
    }

    const rawAristas = leerArchivoSeguroNoFollow(dirSeguro, ARCHIVO_ARISTAS_JSONL);
    if (rawAristas !== null) {
      const lineas = rawAristas.split("\n");
      for (let i = 0; i < lineas.length; i++) {
        const l = lineas[i]!.trim();
        if (!l) continue;
        const parsed = parsearJsonSinPrototipo(l, `${ARCHIVO_ARISTAS_JSONL}:${i + 1}`);
        const arista = verificarArista(parsed, i + 1);
        if (aristasMap.has(arista.id)) {
          throw new Error(`ID de arista duplicado «${arista.id}» en ${ARCHIVO_ARISTAS_JSONL}:${i + 1}`);
        }
        aristasMap.set(arista.id, arista);
      }
    }

    if (detectarCicloReemplaza([...aristasMap.values()])) {
      throw new Error("grafo bi-temporal corrupto: ciclo detectado en aristas «reemplaza»");
    }

    const rawSuenio = leerArchivoSeguroNoFollow(dirSeguro, ARCHIVO_SUENIO_JSON);
    if (rawSuenio !== null) {
      const parsed = parsearJsonSinPrototipo(rawSuenio, ARCHIVO_SUENIO_JSON) as Record<string, unknown>;
      const clavesSuenio = new Set(["version", "ciclos", "ultimoSuenio", "sha256"]);
      for (const k of Object.getOwnPropertyNames(parsed)) {
        if (!clavesSuenio.has(k)) {
          throw new Error(`campo no permitido «${k}» en ${ARCHIVO_SUENIO_JSON}`);
        }
      }
      const { sha256, ...sinSha } = parsed;
      if (typeof sha256 !== "string" || !RE_SHA256_HEX.test(sha256)) {
        throw new Error(`sha256 inválido en ${ARCHIVO_SUENIO_JSON}`);
      }
      const esperada = sha256Hex(`esme-suenio-estado-v1\n${jsonCanonico(sinSha)}`);
      if (!compararShaSeguro(esperada, sha256)) {
        throw new Error(`integridad SHA-256 inválida en ${ARCHIVO_SUENIO_JSON}`);
      }
      if (parsed.version !== VERSION_PUENTE_MENTE_VIVA || !Number.isSafeInteger(parsed.ciclos) || (parsed.ciclos as number) < 0) {
        throw new Error(`estado de sueño inválido en ${ARCHIVO_SUENIO_JSON}`);
      }
      const informeVerificado = parsed.ultimoSuenio === null ? null : verificarInformeAutoDream(parsed.ultimoSuenio);
      ciclosSuenio = parsed.ciclos as number;
      ultimoSuenio = informeVerificado ? structuredClone(informeVerificado) : null;
    }
  };

  const persistirTodoAtomico = (): void => {
    const nodosOrdenados = [...nodosMap.values()].sort((a, b) =>
      a.validoDesde !== b.validoDesde ? a.validoDesde.localeCompare(b.validoDesde) : a.id.localeCompare(b.id),
    );
    const aristasOrdenadas = [...aristasMap.values()].sort((a, b) =>
      a.creadaEn !== b.creadaEn ? a.creadaEn.localeCompare(b.creadaEn) : a.id.localeCompare(b.id),
    );
    const jsonlNodos = nodosOrdenados.map((n) => jsonCanonico(n)).join("\n") + (nodosOrdenados.length > 0 ? "\n" : "");
    const jsonlAristas =
      aristasOrdenadas.map((a) => jsonCanonico(a)).join("\n") + (aristasOrdenadas.length > 0 ? "\n" : "");

    escribirArchivoAtomico0600(dirSeguro, ARCHIVO_NODOS_JSONL, jsonlNodos);
    escribirArchivoAtomico0600(dirSeguro, ARCHIVO_ARISTAS_JSONL, jsonlAristas);

    const estadoSinSha = {
      version: VERSION_PUENTE_MENTE_VIVA,
      ciclos: ciclosSuenio,
      ultimoSuenio,
    };
    const estadoSellado: EstadoSuenioPersistido = {
      ...estadoSinSha,
      sha256: sha256Hex(`esme-suenio-estado-v1\n${jsonCanonico(estadoSinSha)}`),
    };
    escribirArchivoAtomico0600(dirSeguro, ARCHIVO_SUENIO_JSON, `${JSON.stringify(estadoSellado, null, 2)}\n`);
  };

  cargarDesdeDisco();

  const recordar = (entrada: EntradaRecordarMente): ResultadoRecordarMente => {
    if (!esObjetoPlanoSeguro(entrada)) {
      throw new Error("entrada de recordar inválida");
    }
    const nivel = entrada.nivel;
    if (nivel !== "hold" && nivel !== "constraint" && nivel !== "context") {
      throw new Error(`nivel inválido: «${String(nivel)}» (esperado hold | constraint | context)`);
    }
    if (typeof entrada.texto !== "string" || entrada.texto.trim().length === 0) {
      throw new Error("texto de recuerdo vacío");
    }
    const { texto: textoSeguro, redactado: redTexto } = redactarSecretosMenteViva(entrada.texto);
    if (textoSeguro.length === 0 || textoSeguro.length > MAX_CHARS_TEXTO_NODO) {
      throw new Error(`texto de recuerdo debe tener entre 1 y ${MAX_CHARS_TEXTO_NODO} caracteres`);
    }

    const redDom = entrada.dominio !== undefined ? redactarSecretosMenteViva(String(entrada.dominio)) : null;
    const dominio =
      redDom && redDom.redactado
        ? normalizarDominio(redDom.texto.replace(/\[SECRETO_REDACTADO\]/g, "").trim() || "general")
        : normalizarDominio(entrada.dominio);

    const redOrigen = redactarSecretosMenteViva(String(entrada.origen ?? "estudio"));
    const origen =
      (redOrigen.redactado ? redOrigen.texto.replace(/\[SECRETO_REDACTADO\]/g, "redactado") : redOrigen.texto)
        .replace(RE_CONTROL, "")
        .trim()
        .slice(0, 64) || "estudio";

    const redClave = entrada.claveSemantica !== undefined ? redactarSecretosMenteViva(String(entrada.claveSemantica)) : null;
    const claveExplicitaSegura =
      redClave === null
        ? undefined
        : redClave.redactado
          ? normalizarClaveSemantica(redClave.texto.replace(/\[SECRETO_REDACTADO\]/g, "").trim())
          : entrada.claveSemantica;
    const claveSemantica = extraerClaveSemantica(textoSeguro, claveExplicitaSegura);

    const secretosRedactados = Boolean(redTexto || redDom?.redactado || redOrigen.redactado || redClave?.redactado);
    const ahoraIso = normalizarIsoUtc(reloj());
    const bajaFrecuenciaCritica = entrada.bajaFrecuenciaCritica === true ? true : undefined;

    const confDefecto = nivel === "hold" ? 1.0 : nivel === "constraint" ? 0.9 : 0.75;
    let confianza = entrada.confianza === undefined ? confDefecto : entrada.confianza;
    if (typeof confianza !== "number" || !Number.isFinite(confianza) || confianza < PESO_MINIMO_SHY_MENTE || confianza > 1.0) {
      throw new Error(`confianza inválida: debe estar en [${PESO_MINIMO_SHY_MENTE}, 1.0]`);
    }
    confianza = Math.round(confianza * 1e6) / 1e6;

    const idBase = sha256Hex(`${ahoraIso}\0${dominio}\0${nivel}\0${textoSeguro}\0${randomBytes(6).toString("hex")}`).slice(0, 16);
    const id = `mem-${idBase}`;

    const activos = [...nodosMap.values()].filter((n) => !n.reemplazadoEn && !n.archivado);
    const contradichos: NodoMenteViva[] = [];
    const relacionados: NodoMenteViva[] = [];

    for (const prev of activos) {
      if (entrada.reemplazarId && prev.id === entrada.reemplazarId) {
        contradichos.push(prev);
        continue;
      }
      const rel = evaluarRelacionConActivo(textoSeguro, dominio, claveSemantica, prev);
      if (rel === "contradiccion") {
        contradichos.push(prev);
      } else if (rel === "relacion") {
        relacionados.push(prev);
      }
    }

    const reemplazos: string[] = [];
    const bloqueadoPorIds: string[] = [];
    const nuevasAristas: AristaMenteViva[] = [];
    let sobrescrituraBloqueadaPorJerarquia = false;

    const instantanea = capturarInstantanea();
    try {
      const crearAristaLocal = (destino: string, tipo: TipoAristaMenteViva, motivo?: string): AristaMenteViva => {
        const aid = `ar-${sha256Hex(`${id}\0${destino}\0${tipo}\0${ahoraIso}`).slice(0, 16)}`;
        const ar = sellarArista({
          id: aid,
          origen: id,
          destino,
          tipo,
          creadaEn: ahoraIso,
          ...(motivo !== undefined ? { motivo } : {}),
        });
        aristasMap.set(ar.id, ar);
        nuevasAristas.push(ar);
        return ar;
      };

      for (const prev of contradichos) {
        if (PRIORIDAD_NIVEL_MENTE[nivel] >= PRIORIDAD_NIVEL_MENTE[prev.nivel]) {
          const actualizado = sellarNodo({
            id: prev.id,
            texto: prev.texto,
            nivel: prev.nivel,
            dominio: prev.dominio,
            validoDesde: prev.validoDesde,
            confianza: prev.confianza,
            origen: prev.origen,
            ...(prev.claveSemantica !== undefined ? { claveSemantica: prev.claveSemantica } : {}),
            ...(prev.bajaFrecuenciaCritica !== undefined ? { bajaFrecuenciaCritica: prev.bajaFrecuenciaCritica } : {}),
            ...(prev.archivado !== undefined ? { archivado: prev.archivado } : {}),
            reemplazadoEn: ahoraIso,
            reemplazadoPor: id,
          });
          nodosMap.set(prev.id, actualizado);
          crearAristaLocal(prev.id, "reemplaza", `actualizacion-${nivel}-sobre-${prev.nivel}`);
          reemplazos.push(prev.id);
        } else {
          // INVARIANTE DURO: `context` JAMÁS sobrescribe `hold` ni `constraint`; `constraint` JAMÁS sobrescribe `hold`
          sobrescrituraBloqueadaPorJerarquia = true;
          bloqueadoPorIds.push(prev.id);
          crearAristaLocal(prev.id, "relaciona", `jerarquia-protegida:${nivel}-no-sobrescribe-${prev.nivel}`);
        }
      }

      if (sobrescrituraBloqueadaPorJerarquia) {
        confianza = Math.min(confianza, 0.35);
      }

      for (const rel of relacionados.slice(0, 5)) {
        crearAristaLocal(rel.id, "relaciona", "afinidad-semantica");
      }

      const nodo = sellarNodo({
        id,
        texto: textoSeguro,
        nivel,
        dominio,
        validoDesde: ahoraIso,
        confianza,
        origen,
        ...(claveSemantica !== undefined ? { claveSemantica } : {}),
        ...(bajaFrecuenciaCritica !== undefined ? { bajaFrecuenciaCritica } : {}),
      });
      nodosMap.set(nodo.id, nodo);

      if (detectarCicloReemplaza([...aristasMap.values()])) {
        throw new Error("invariante acíclico violado al registrar recuerdo");
      }
      persistirTodoAtomico();

      return {
        ok: true,
        nodo: structuredClone(nodo),
        aristasCreadas: structuredClone(nuevasAristas),
        reemplazos,
        sobrescrituraBloqueadaPorJerarquia,
        bloqueadoPorIds,
        secretosRedactados,
      };
    } catch (err) {
      restaurarInstantanea(instantanea);
      throw err;
    }
  };

  const buscar = (
    consulta: string,
    limiteOpciones?: number | OpcionesBusquedaMente,
  ): readonly ResultadoBusquedaMente[] => {
    if (limiteOpciones !== undefined && typeof limiteOpciones !== "number" && !esObjetoPlanoSeguro(limiteOpciones)) {
      throw new Error("opciones de búsqueda inválidas");
    }
    const opts: OpcionesBusquedaMente =
      typeof limiteOpciones === "number" ? { limite: limiteOpciones } : limiteOpciones ?? {};
    const limiteRaw = opts.limite ?? 12;
    const limite = Number.isFinite(limiteRaw) ? Math.max(1, Math.min(MAX_LIMITE_BUSQUEDA, Math.trunc(limiteRaw))) : 12;
    const consultaAcotada = String(consulta ?? "").replace(RE_CONTROL, "").slice(0, 1000);
    const domFiltro = opts.dominio ? normalizarDominio(opts.dominio) : undefined;
    const enFechaMs = opts.enFecha !== undefined ? Date.parse(normalizarIsoUtc(opts.enFecha)) : undefined;
    const ahoraMs = reloj().getTime();

    const candidatos = [...nodosMap.values()].filter((n) => {
      if (domFiltro && n.dominio !== domFiltro) return false;
      if (enFechaMs !== undefined) {
        const vf = Date.parse(n.validoDesde);
        const vu = n.reemplazadoEn ? Date.parse(n.reemplazadoEn) : undefined;
        if (vf > enFechaMs) return false;
        if (vu !== undefined && enFechaMs >= vu) return false;
        return true;
      }
      if (!opts.incluirReemplazados && n.reemplazadoEn !== undefined) return false;
      if (!opts.incluirArchivados && n.archivado === true) return false;
      return true;
    });

    if (candidatos.length === 0) return [];

    const qTokens = tokenizarTexto(consultaAcotada);
    const docsTokens = candidatos.map((n) => tokenizarTexto(`${n.texto} ${n.dominio} ${n.claveSemantica ?? ""}`));
    const N = candidatos.length;
    const avgDl = Math.max(1, docsTokens.reduce((s, d) => s + d.length, 0) / N);

    // Frecuencia de documento para BM25
    const df = new Map<string, number>();
    for (const d of docsTokens) {
      const vistos = new Set(d);
      for (const t of vistos) {
        df.set(t, (df.get(t) ?? 0) + 1);
      }
    }

    const k1 = 1.5;
    const b = 0.75;
    const scored: ResultadoBusquedaMente[] = [];

    for (let i = 0; i < candidatos.length; i++) {
      const nodo = candidatos[i]!;
      const doc = docsTokens[i]!;
      let bm25 = 0;

      if (qTokens.length > 0) {
        const tf = new Map<string, number>();
        for (const t of doc) {
          tf.set(t, (tf.get(t) ?? 0) + 1);
        }
        const dl = Math.max(1, doc.length);
        for (const qt of new Set(qTokens)) {
          const f = tf.get(qt) ?? 0;
          if (f === 0) continue;
          const nq = df.get(qt) ?? 0;
          const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
          bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * dl) / avgDl)));
        }
        if (bm25 <= 0) {
          // Permitir coincidencia de prefijo parcial en consultas cortas sin falsos negativos
          const textoLow = quitarTildes(`${nodo.texto} ${nodo.dominio}`).toLowerCase();
          const hitSub = qTokens.some((qt) => qt.length >= 3 && textoLow.includes(qt));
          if (!hitSub) continue;
          bm25 = 0.25;
        }
      }

      const factorNivel = nodo.nivel === "hold" ? 3.0 : nodo.nivel === "constraint" ? 1.5 : 0.0;
      const edadDias = Math.max(0, (ahoraMs - Date.parse(nodo.validoDesde)) / 86_400_000);
      const factorRecencia = Math.exp(-edadDias / 30) * nodo.confianza;
      const bm25Norm = bm25 / (bm25 + 1.5);
      const puntuacion = Math.round((factorNivel + bm25Norm * 2.0 + factorRecencia * 0.6) * 1e6) / 1e6;

      scored.push({
        nodo: structuredClone(nodo),
        puntuacion,
        bm25: Math.round(bm25 * 1e6) / 1e6,
        factorNivel,
        factorRecencia: Math.round(factorRecencia * 1e6) / 1e6,
      });
    }

    scored.sort((a, bRes) => {
      if (bRes.puntuacion !== a.puntuacion) return bRes.puntuacion - a.puntuacion;
      const pDiff = PRIORIDAD_NIVEL_MENTE[bRes.nodo.nivel] - PRIORIDAD_NIVEL_MENTE[a.nodo.nivel];
      if (pDiff !== 0) return pDiff;
      if (bRes.nodo.validoDesde !== a.nodo.validoDesde) {
        return bRes.nodo.validoDesde.localeCompare(a.nodo.validoDesde);
      }
      return a.nodo.id.localeCompare(bRes.nodo.id);
    });

    return scored.slice(0, limite);
  };

  const obtenerGrafo = (): GrafoMenteViva => {
    const nodos = [...nodosMap.values()].sort((a, b) =>
      a.validoDesde !== b.validoDesde ? a.validoDesde.localeCompare(b.validoDesde) : a.id.localeCompare(b.id),
    );
    const aristas = [...aristasMap.values()].sort((a, b) =>
      a.creadaEn !== b.creadaEn ? a.creadaEn.localeCompare(b.creadaEn) : a.id.localeCompare(b.id),
    );
    return {
      nodos: structuredClone(nodos),
      aristas: structuredClone(aristas),
      estadisticas: calcularEstadisticas(nodos, aristas),
      ultimoSuenio: ultimoSuenio ? structuredClone(ultimoSuenio) : null,
    };
  };

  const ejecutarAutoDream = (opts?: OpcionesAutoDreamMente): InformeAutoDream => {
    if (opts !== undefined && !esObjetoPlanoSeguro(opts)) {
      throw new Error("opciones inválidas para ejecutarAutoDream");
    }
    const optsSeg: OpcionesAutoDreamMente = opts ?? {};
    if (optsSeg.ahora !== undefined && typeof optsSeg.ahora !== "string" && !(optsSeg.ahora instanceof Date)) {
      throw new Error("ahora debe ser string ISO o Date");
    }
    const ahoraIso = normalizarIsoUtc(optsSeg.ahora ?? reloj());
    const ahoraMs = Date.parse(ahoraIso);
    const presupuestoSinaptico = optsSeg.presupuestoSinaptico ?? PRESUPUESTO_SINAPTICO_DEFECTO;
    if (typeof presupuestoSinaptico !== "number" || !Number.isFinite(presupuestoSinaptico) || presupuestoSinaptico <= 0) {
      throw new Error("presupuestoSinaptico debe ser un número finito > 0");
    }
    const pesoMinimo = optsSeg.pesoMinimo ?? PESO_MINIMO_SHY_MENTE;
    if (typeof pesoMinimo !== "number" || !Number.isFinite(pesoMinimo) || pesoMinimo < 0 || pesoMinimo > 1) {
      throw new Error("pesoMinimo debe estar en [0, 1]");
    }
    const umbralPoda = optsSeg.umbralPoda ?? UMBRAL_PODA_CONFIANZA_DEFECTO;
    if (typeof umbralPoda !== "number" || !Number.isFinite(umbralPoda) || umbralPoda < 0 || umbralPoda > 1) {
      throw new Error("umbralPoda debe estar en [0, 1]");
    }
    const diasCaducidad = optsSeg.diasCaducidadContexto ?? DIAS_CADUCIDAD_CONTEXTO_DEFECTO;
    if (typeof diasCaducidad !== "number" || !Number.isFinite(diasCaducidad) || diasCaducidad <= 0) {
      throw new Error("diasCaducidadContexto debe ser > 0");
    }
    if (optsSeg.recibosUtiles !== undefined && !Array.isArray(optsSeg.recibosUtiles)) {
      throw new Error("recibosUtiles debe ser un arreglo de IDs");
    }
    const recibosUtiles = new Set(
      (optsSeg.recibosUtiles ?? []).filter((x): x is string => typeof x === "string" && x.trim().length > 0),
    );

    // ── Fase 1: Orientar ──
    const aciclico = !detectarCicloReemplaza([...aristasMap.values()]);
    if (!aciclico) {
      throw new Error("Auto-Dream abortado: ciclo detectado en grafo bi-temporal");
    }
    const activosIniciales = [...nodosMap.values()].filter((n) => !n.reemplazadoEn && !n.archivado);
    const checkpointSha256 = sha256Hex(
      `esme-autodream-ckpt-v1\n${jsonCanonico({
        nodos: [...nodosMap.values()].map((n) => n.sha256).sort(),
        aristas: [...aristasMap.values()].map((a) => a.sha256).sort(),
      })}`,
    );

    // ── Fase 2: Recolectar (detectar duplicados SOLO en `context` no protegidos ni en `recibosUtiles`) ──
    const contextosActivos = activosIniciales
      .filter((n) => n.nivel === "context")
      .sort((a, b) => {
        const utilDiff = (recibosUtiles.has(b.id) ? 1 : 0) - (recibosUtiles.has(a.id) ? 1 : 0);
        if (utilDiff !== 0) return utilDiff;
        return a.validoDesde !== b.validoDesde ? b.validoDesde.localeCompare(a.validoDesde) : b.confianza - a.confianza;
      });
    const protegidosInmunes = activosIniciales.filter(
      (n) => n.nivel === "hold" || n.nivel === "constraint" || n.bajaFrecuenciaCritica === true,
    );

    const mismosConjuntos = (s1: ReadonlySet<string>, s2: ReadonlySet<string>): boolean => {
      if (s1.size !== s2.size) return false;
      for (const x of s1) {
        if (!s2.has(x)) return false;
      }
      return true;
    };

    const paresDuplicados: Array<{ readonly ganador: NodoMenteViva; readonly duplicado: NodoMenteViva }> = [];
    const descartadosIds = new Set<string>();
    for (let i = 0; i < contextosActivos.length; i++) {
      const a = contextosActivos[i]!;
      if (descartadosIds.has(a.id)) continue;
      const normA = quitarTildes(a.texto.toLowerCase()).replace(/\s+/g, " ").trim();
      const toksA = tokenizarSinNegaciones(a.texto);
      const negA = tienePolaridadNegativa(a.texto);
      const numsA = extraerNumerosYVersiones(a.texto);
      for (let j = i + 1; j < contextosActivos.length; j++) {
        const b = contextosActivos[j]!;
        if (
          descartadosIds.has(b.id) ||
          b.dominio !== a.dominio ||
          b.bajaFrecuenciaCritica === true ||
          recibosUtiles.has(b.id)
        ) {
          continue;
        }
        const normB = quitarTildes(b.texto.toLowerCase()).replace(/\s+/g, " ").trim();
        if (normA === normB) {
          paresDuplicados.push({ ganador: a, duplicado: b });
          descartadosIds.add(b.id);
          continue;
        }
        if (negA !== tienePolaridadNegativa(b.texto)) continue;
        if (!mismosConjuntos(numsA, extraerNumerosYVersiones(b.texto))) continue;
        const toksB = tokenizarSinNegaciones(b.texto);
        const { jaccard } = calcularSolape(toksA, toksB);
        if (toksA.size >= 3 && jaccard >= 0.85) {
          paresDuplicados.push({ ganador: a, duplicado: b });
          descartadosIds.add(b.id);
        }
      }
    }

    // ── Fase 3 y 4 con transacción atómica RAM/disco (rollback completo ante fallo de E/S) ──
    const instantanea = capturarInstantanea();
    try {
      for (const { ganador, duplicado } of paresDuplicados) {
        const sup = sellarNodo({
          id: duplicado.id,
          texto: duplicado.texto,
          nivel: duplicado.nivel,
          dominio: duplicado.dominio,
          validoDesde: duplicado.validoDesde,
          confianza: duplicado.confianza,
          origen: duplicado.origen,
          ...(duplicado.claveSemantica !== undefined ? { claveSemantica: duplicado.claveSemantica } : {}),
          ...(duplicado.bajaFrecuenciaCritica !== undefined ? { bajaFrecuenciaCritica: duplicado.bajaFrecuenciaCritica } : {}),
          reemplazadoEn: ahoraIso,
          reemplazadoPor: ganador.id,
        });
        nodosMap.set(duplicado.id, sup);
        const aid = `ar-${sha256Hex(`${ganador.id}\0${duplicado.id}\0reemplaza\0${ahoraIso}`).slice(0, 16)}`;
        aristasMap.set(
          aid,
          sellarArista({
            id: aid,
            origen: ganador.id,
            destino: duplicado.id,
            tipo: "reemplaza",
            motivo: "autodream-deduplicacion",
            creadaEn: ahoraIso,
          }),
        );
      }

      const activosTrasDedup = [...nodosMap.values()].filter((n) => !n.reemplazadoEn && !n.archivado);
      const { resumen: resumenShy, nuevasConfianzas } = aplicarShySobreNodos(
        activosTrasDedup,
        presupuestoSinaptico,
        pesoMinimo,
        recibosUtiles,
      );

      for (const [idNodo, nuevaConf] of nuevasConfianzas.entries()) {
        const actual = nodosMap.get(idNodo);
        if (!actual || actual.nivel !== "context" || actual.bajaFrecuenciaCritica === true) continue;
        if (actual.confianza === nuevaConf) continue;
        nodosMap.set(
          idNodo,
          sellarNodo({
            id: actual.id,
            texto: actual.texto,
            nivel: actual.nivel,
            dominio: actual.dominio,
            validoDesde: actual.validoDesde,
            confianza: nuevaConf,
            origen: actual.origen,
            ...(actual.claveSemantica !== undefined ? { claveSemantica: actual.claveSemantica } : {}),
            ...(actual.bajaFrecuenciaCritica !== undefined ? { bajaFrecuenciaCritica: actual.bajaFrecuenciaCritica } : {}),
            ...(actual.reemplazadoEn !== undefined ? { reemplazadoEn: actual.reemplazadoEn } : {}),
            ...(actual.reemplazadoPor !== undefined ? { reemplazadoPor: actual.reemplazadoPor } : {}),
            ...(actual.archivado !== undefined ? { archivado: actual.archivado } : {}),
          }),
        );
      }

      // ── Fase 4: Podar/Archivar obsoletos (JAMÁS `hold`, `constraint`, `bajaFrecuenciaCritica` ni útiles) ──
      const archivadosIds: string[] = [];
      for (const n of [...nodosMap.values()]) {
        if (n.reemplazadoEn || n.archivado) continue;
        if (n.nivel === "hold" || n.nivel === "constraint" || n.bajaFrecuenciaCritica === true || recibosUtiles.has(n.id)) {
          continue;
        }
        const edadDias = Math.max(0, (ahoraMs - Date.parse(n.validoDesde)) / 86_400_000);
        if (n.confianza <= umbralPoda + 1e-9 || edadDias > diasCaducidad) {
          nodosMap.set(
            n.id,
            sellarNodo({
              id: n.id,
              texto: n.texto,
              nivel: n.nivel,
              dominio: n.dominio,
              validoDesde: n.validoDesde,
              confianza: n.confianza,
              origen: n.origen,
              ...(n.claveSemantica !== undefined ? { claveSemantica: n.claveSemantica } : {}),
              archivado: true,
            }),
          );
          archivadosIds.push(n.id);
        }
      }

      const holdsIntactos = [...nodosMap.values()].filter((n) => n.nivel === "hold" && !n.reemplazadoEn && !n.archivado).length;
      const constraintsIntactos = [...nodosMap.values()].filter(
        (n) => n.nivel === "constraint" && !n.reemplazadoEn && !n.archivado,
      ).length;

      ciclosSuenio += 1;
      const cuerpoInforme = {
        version: VERSION_PUENTE_MENTE_VIVA,
        ciclo: ciclosSuenio,
        ejecutadoEn: ahoraIso,
        checkpointSha256,
        fases: {
          orientar: {
            totalNodos: nodosMap.size,
            activosAntes: activosIniciales.length,
            cicloAciclicoVerificado: true,
          },
          recolectar: {
            duplicadosDetectados: paresDuplicados.length,
            candidatosContexto: contextosActivos.length,
            protegidosInmunes: protegidosInmunes.length,
          },
          consolidar: {
            duplicadosConsolidados: paresDuplicados.length,
            shy: resumenShy,
          },
          podar: {
            archivados: archivadosIds.sort(),
            holdsIntactos,
            constraintsIntactos,
          },
        },
        nodosConsolidados: paresDuplicados.length,
        nodosPodados: archivadosIds.length,
        holdsIntactos,
      };
      const reciboSha256 = sha256Hex(`esme-autodream-recibo-v1\n${jsonCanonico(cuerpoInforme)}`);
      const informe: InformeAutoDream = { ...cuerpoInforme, reciboSha256 };
      ultimoSuenio = informe;

      if (detectarCicloReemplaza([...aristasMap.values()])) {
        throw new Error("Auto-Dream abortado: ciclo detectado tras consolidación");
      }
      persistirTodoAtomico();
      return structuredClone(informe);
    } catch (err) {
      restaurarInstantanea(instantanea);
      throw err;
    }
  };

  const exportarMind = (): ManifiestoMind => {
    const grafo = obtenerGrafo();
    const cuerpo = {
      formato: FORMATO_MANIFIESTO_MIND,
      version: VERSION_PUENTE_MENTE_VIVA,
      exportadoEn: normalizarIsoUtc(reloj()),
      estadisticas: grafo.estadisticas,
      nodos: grafo.nodos,
      aristas: grafo.aristas,
      ultimoSuenio: grafo.ultimoSuenio,
    };
    const sha256 = sha256Hex(`${FORMATO_MANIFIESTO_MIND}\n${jsonCanonico(cuerpo)}`);
    return structuredClone({ ...cuerpo, sha256 });
  };

  return {
    dirDatos: dirSeguro,
    recordar,
    buscar,
    obtenerGrafo,
    ejecutarAutoDream,
    exportarMind,
  };
}

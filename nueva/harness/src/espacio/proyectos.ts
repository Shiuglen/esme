// Motor de Proyectos Universales de Esme (7 dominios, local-first, cero cautiverio).
// Unifica por proyecto: nombre, descripción, instrucciones del sistema, espacio de memoria gobernada
// (`namespaceMemoria`), adjuntos y carpetas permitidas (validados contra secretos/traversal/symlinks),
// oficio/plantilla activa, conversaciones en hilos JSONL encadenados por SHA-256 con bifurcación y búsqueda,
// enlaces a recibos verificados y exportación/importación portátil completa con sello SHA-256.
//
// Garantías de seguridad fail-closed:
//  - Toda lectura/escritura verifica ancestros sin symlinks, usa `O_NOFOLLOW` + permisos `0600` + `fsync`,
//    escritura atómica (`tmp` con `O_EXCL` + `rename`) y tope estricto de bytes (rechaza FIFOs y bombas OOM).
//  - Cero path-traversal, cero prototype pollution (`__proto__`/`constructor`/`prototype`), cero fugas de secretos.
//  - Bloquea `/`, `$HOME`, `/etc`, `/proc`, `/sys`, `/dev`, `/root`, `mente_v2`, `~/.config/Esme`, `~/rea`,
//    `.env*`, `SECRETOS_POR_DEFECTO`, `PATRON_SECRETO`, `zocalosPorDefecto()` y enlaces simbólicos hacia ellos.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  constants as FS_CONSTANTS,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PATRON_SECRETO, SECRETOS_POR_DEFECTO, zocalosPorDefecto } from "../aislamiento/secretos.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { esClaveSensibleTelemetria, redactarSecretosTelemetria } from "../nucleo/telemetria-local.js";

export const VERSION_PROYECTO_UNIVERSAL = 1;
export const FORMATO_PAQUETE_PROYECTO = "esme-proyecto-portatil-v1";

export const DOMINIOS_PROYECTO = [
  "codigo",
  "escritos",
  "investigacion",
  "datos",
  "diseno",
  "automatizacion",
  "personal",
] as const;

export type DominioProyecto = (typeof DOMINIOS_PROYECTO)[number];

const DOMINIOS_SET = new Set<string>(DOMINIOS_PROYECTO);
const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);

const RE_ID_PROYECTO = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const RE_ID_HILO = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const RE_ID_MENSAJE = /^[a-z0-9][a-z0-9_.:-]{0,95}$/;
const RE_NAMESPACE_MEMORIA = /^[a-z0-9][a-z0-9._:-]{0,95}$/;
const RE_SHA256 = /^[0-9a-f]{64}$/;

const MAX_BYTES_PROYECTO_JSON_DEFECTO = 2 * 1024 * 1024; // 2 MiB
const MAX_BYTES_HILO_JSONL_DEFECTO = 8 * 1024 * 1024; // 8 MiB
const MAX_BYTES_PAQUETE_DEFECTO = 16 * 1024 * 1024; // 16 MiB
const MAX_BYTES_INSTRUCCIONES = 64 * 1024;
const MAX_BYTES_MENSAJE = 128 * 1024;
const MAX_ADJUNTOS = 128;
const MAX_CARPETAS = 32;
const MAX_RECIBOS = 512;
const MAX_HILOS = 256;
const MAX_PROFUNDIDAD_JSON = 16;
const GENESIS_HILO_SHA256 = "0".repeat(64);

const RUTAS_SISTEMA_PROHIBIDAS = new Set([
  "/",
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/root",
  "/boot",
  "/run",
  "/var/run",
]);

export const PLANTILLAS_DOMINIO: Readonly<Record<DominioProyecto, OficioProyecto>> = {
  codigo: {
    id: "oficio-codigo",
    nombre: "Ingeniería verificada",
    dominio: "codigo",
    reglas: ["Trabajar siempre en copia aislada", "Verificar con pruebas y fuerza de mutación"],
  },
  escritos: {
    id: "oficio-escritos",
    nombre: "Redacción y edición rigurosa",
    dominio: "escritos",
    reglas: ["Distinguir hechos verificados de hipótesis", "Mantener estilo claro y sin relleno"],
  },
  investigacion: {
    id: "oficio-investigacion",
    nombre: "Investigación con fuentes",
    dominio: "investigacion",
    reglas: ["Citar fuente comprobable por afirmación", "Separar evidencia directa de inferencia"],
  },
  datos: {
    id: "oficio-datos",
    nombre: "Análisis cuantitativo auditable",
    dominio: "datos",
    reglas: ["Validar esquemas y nulos/NaN", "Conservar totales y reproducibilidad"],
  },
  diseno: {
    id: "oficio-diseno",
    nombre: "Diseño accesible y sobrio",
    dominio: "diseno",
    reglas: ["Contraste WCAG >= 4.5:1", "Cero animaciones infinitas en reposo"],
  },
  automatizacion: {
    id: "oficio-automatizacion",
    nombre: "Rutinas y flujos gobernados",
    dominio: "automatizacion",
    reglas: ["Simulación dry-run previa", "Confirmación explícita ante acciones irreversibles"],
  },
  personal: {
    id: "oficio-personal",
    nombre: "Asistente personal privado",
    dominio: "personal",
    reglas: ["Cero fugas de secretos o datos personales", "Confirmación antes de envíos externos"],
  },
};

export interface OficioProyecto {
  readonly id: string;
  readonly nombre: string;
  readonly dominio: DominioProyecto;
  readonly reglas?: readonly string[];
  readonly plantilla?: string;
}

export interface AdjuntoProyecto {
  readonly id: string;
  readonly nombre: string;
  readonly ruta: string;
  readonly mime?: string;
  readonly sha256?: string;
  readonly bytes?: number;
  readonly etiquetas?: readonly string[];
}

export interface EnlaceReciboVerificado {
  readonly idRecibo: string;
  readonly huellaSha256: string;
  readonly dominio: DominioProyecto;
  readonly veredicto: string;
  readonly resumen: string;
  readonly enlazadoEn: string;
  readonly rutaRecibo?: string;
}

export type RolMensajeHilo = "persona" | "asistente" | "sistema" | "herramienta";
export type EstadoMensajeHilo = "ok" | "negativa" | "cuota" | "error";

export interface MensajeHilo {
  readonly id: string;
  readonly seq: number;
  readonly padreId: string | null;
  readonly rol: RolMensajeHilo;
  readonly contenido: string;
  readonly modelo?: string;
  readonly casa?: string;
  readonly estado?: EstadoMensajeHilo;
  readonly creadoEn: string;
  readonly metadatos?: Readonly<Record<string, unknown>>;
  readonly sha256Previo: string;
  readonly sha256: string;
}

export interface ResumenHiloProyecto {
  readonly id: string;
  readonly titulo: string;
  readonly creadoEn: string;
  readonly actualizadoEn: string;
  readonly mensajes: number;
  readonly bifurcacionDe?: {
    readonly hiloId: string;
    readonly mensajeId: string;
  };
}

export interface ProyectoUniversal {
  readonly version: 1;
  readonly id: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly dominio: DominioProyecto;
  readonly dominiosSecundarios: readonly DominioProyecto[];
  readonly instruccionesSistema: string;
  readonly namespaceMemoria: string;
  readonly oficioActivo: OficioProyecto;
  readonly carpetasPermitidas: readonly string[];
  readonly adjuntos: readonly AdjuntoProyecto[];
  readonly recibosVerificados: readonly EnlaceReciboVerificado[];
  readonly hilos: readonly ResumenHiloProyecto[];
  readonly etiquetas: readonly string[];
  readonly creadoEn: string;
  readonly actualizadoEn: string;
}

export interface PaqueteProyectoSinSello {
  readonly formato: typeof FORMATO_PAQUETE_PROYECTO;
  readonly exportadoEn: string;
  readonly proyecto: ProyectoUniversal;
  readonly hilos: Readonly<Record<string, readonly MensajeHilo[]>>;
}

export interface PaqueteProyectoPortatil extends PaqueteProyectoSinSello {
  readonly sello: {
    readonly algoritmo: "sha256";
    readonly valor: string;
  };
}

export interface EntradaCrearProyecto {
  readonly id: string;
  readonly nombre: string;
  readonly descripcion?: string;
  readonly dominio: DominioProyecto;
  readonly dominiosSecundarios?: readonly DominioProyecto[];
  readonly instruccionesSistema?: string;
  readonly namespaceMemoria?: string;
  readonly oficioActivo?: OficioProyecto;
  readonly carpetasPermitidas?: readonly string[];
  readonly adjuntos?: readonly AdjuntoProyecto[];
  readonly etiquetas?: readonly string[];
}

export interface EntradaActualizarProyecto {
  readonly nombre?: string;
  readonly descripcion?: string;
  readonly dominio?: DominioProyecto;
  readonly dominiosSecundarios?: readonly DominioProyecto[];
  readonly instruccionesSistema?: string;
  readonly namespaceMemoria?: string;
  readonly oficioActivo?: OficioProyecto;
  readonly carpetasPermitidas?: readonly string[];
  readonly adjuntos?: readonly AdjuntoProyecto[];
  readonly etiquetas?: readonly string[];
}

export interface EntradaMensajeHilo {
  readonly id?: string;
  readonly rol: RolMensajeHilo;
  readonly contenido: string;
  readonly modelo?: string;
  readonly casa?: string;
  readonly estado?: EstadoMensajeHilo;
  readonly padreId?: string | null;
  readonly metadatos?: Readonly<Record<string, unknown>>;
}

export interface CoincidenciaBusquedaHilo {
  readonly proyectoId: string;
  readonly hiloId: string;
  readonly mensajeId: string;
  readonly seq: number;
  readonly rol: RolMensajeHilo;
  readonly extracto: string;
  readonly puntuacion: number;
}

export interface OpcionesAlmacenProyectos {
  readonly raizDatos: string;
  /** Si se fija, todas las carpetas permitidas y adjuntos deben vivir dentro de esta raíz segura. */
  readonly basePermitida?: string;
  readonly home?: string;
  readonly maxBytesProyectoJson?: number;
  readonly maxBytesHiloJsonl?: number;
  readonly maxBytesPaquete?: number;
}

export type CodigoErrorProyecto =
  | "ID_INVALIDO"
  | "DOMINIO_INVALIDO"
  | "RUTA_PROHIBIDA"
  | "SYMLINK_DETECTADO"
  | "LIMITE_TAMANO"
  | "NO_ENCONTRADO"
  | "YA_EXISTE"
  | "INTEGRIDAD_INVALIDA"
  | "DATO_INVALIDO";

export class ErrorProyectoUniversal extends Error {
  constructor(
    mensaje: string,
    readonly codigo: CodigoErrorProyecto,
  ) {
    super(mensaje);
    this.name = "ErrorProyectoUniversal";
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Redacción de secretos, saneamiento anti-prototipo y validación de rutas
// ═════════════════════════════════════════════════════════════════════════════

export function esDominioProyectoValido(valor: unknown): valor is DominioProyecto {
  return typeof valor === "string" && DOMINIOS_SET.has(valor);
}

/**
 * Redacta secretos en texto libre cubriendo bloques PEM (completos y truncados), cabeceras
 * `Authorization`/`Cookie`/`Set-Cookie`/`X-Api-Key` completas, tokens de proveedores, JWT,
 * URIs con credenciales y pares JSON/env en snake_case, UPPER_SNAKE o camelCase.
 */
export function redactarSecretosTextoEspacio(texto: string): string {
  if (typeof texto !== "string" || texto.length === 0) return "";
  // Cubre primero cabeceras Cookie/Set-Cookie completas con múltiples pares `;` antes del redactor base.
  let out = texto.replace(/\b(Cookie|Set-Cookie)\s*:\s*[^"'\r\n]{4,}/gi, "$1: [REDACTADO]");
  out = redactarSecretosTelemetria(out);
  // Refuerza bloques PEM sin pie END (por truncamiento).
  out = out.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g, "[REDACTADO:PEM]");
  return out;
}

/** Comprueba recursivamente si un objeto JSON contiene claves de contaminación de prototipo. */
export function contieneClavePrototipo(valor: unknown, profundidad = 0, enPila = new WeakSet<object>()): boolean {
  if (profundidad > MAX_PROFUNDIDAD_JSON) return true;
  if (valor === null || typeof valor !== "object") return false;
  if (enPila.has(valor)) return true;
  enPila.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.some((v) => contieneClavePrototipo(v, profundidad + 1, enPila));
    }
    for (const k of Object.keys(valor as Record<string, unknown>)) {
      if (CLAVES_PROTOTIPO.has(k)) return true;
      if (contieneClavePrototipo((valor as Record<string, unknown>)[k], profundidad + 1, enPila)) return true;
    }
    return false;
  } finally {
    enPila.delete(valor);
  }
}

/**
 * Clona profundamente un valor eliminando claves de prototipo (`__proto__`/`constructor`/`prototype`),
 * preservando DAGs no cíclicos y opcionalmente redactando secretos en claves y valores.
 */
export function sanearValorSinPrototiposEspacio(
  valor: unknown,
  redactar = true,
  profundidad = 0,
  enPila = new WeakSet<object>(),
): unknown {
  if (profundidad > MAX_PROFUNDIDAD_JSON) return "[profundidad-max]";
  if (valor === null || valor === undefined) return valor;
  if (typeof valor === "string") return redactar ? redactarSecretosTextoEspacio(valor) : valor;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor === "boolean") return valor;
  if (typeof valor !== "object") return redactar ? redactarSecretosTextoEspacio(String(valor)) : String(valor);
  if (enPila.has(valor)) return "[ciclo]";
  enPila.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.map((item) => sanearValorSinPrototiposEspacio(item, redactar, profundidad + 1, enPila));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CLAVES_PROTOTIPO.has(k) || k.length === 0) continue;
      if (v === undefined) continue;
      const claveLimpia = redactar ? redactarSecretosTextoEspacio(k) : k;
      if (CLAVES_PROTOTIPO.has(claveLimpia)) continue;
      if (redactar && (esClaveSensibleTelemetria(k) || esClaveSensibleTelemetria(claveLimpia))) {
        out[claveLimpia] = "[REDACTADO]";
      } else {
        out[claveLimpia] = sanearValorSinPrototiposEspacio(v, redactar, profundidad + 1, enPila);
      }
    }
    return out;
  } finally {
    enPila.delete(valor);
  }
}

function quitarControles(s: string, permitirSaltos: boolean): string {
  return permitirSaltos
    ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    : s.replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").trim();
}

function esSubrutaDe(base: string, objetivo: string): boolean {
  const rel = path.relative(base, objetivo);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Verifica que ningún ancestro existente (ni el propio nodo si existe) sea un symlink. */
function verificarSinSymlinksEnAncestros(rutaAbsoluta: string): void {
  const resuelta = path.resolve(rutaAbsoluta);
  const parsed = path.parse(resuelta);
  const segmentos = resuelta.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let actual = parsed.root;
  for (const seg of segmentos) {
    actual = path.join(actual, seg);
    let st;
    try {
      st = lstatSync(actual);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") break;
      throw new ErrorProyectoUniversal(`no se pudo inspeccionar ${actual}: ${code ?? "error"}`, "RUTA_PROHIBIDA");
    }
    if (st.isSymbolicLink()) {
      throw new ErrorProyectoUniversal(`enlace simbólico prohibido en ruta: ${actual}`, "SYMLINK_DETECTADO");
    }
  }
}

/** Resuelve el prefijo existente más largo con `realpathSync` para detectar enlaces simbólicos hacia rutas prohibidas. */
function resolverRutaRealExistente(rutaAbsoluta: string): string {
  const resuelta = path.resolve(rutaAbsoluta);
  const cola: string[] = [];
  let cursor = resuelta;
  while (true) {
    try {
      const real = realpathSync(cursor);
      return cola.length > 0 ? path.resolve(real, ...cola.reverse()) : real;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw new ErrorProyectoUniversal(`no se pudo resolver ruta ${cursor}: ${code ?? "error"}`, "RUTA_PROHIBIDA");
      }
      const padre = path.dirname(cursor);
      if (padre === cursor) return resuelta;
      cola.push(path.basename(cursor));
      cursor = padre;
    }
  }
}

function motivoRutaProhibida(rutaNorm: string, homeNorm: string): string | undefined {
  if (RUTAS_SISTEMA_PROHIBIDAS.has(rutaNorm)) {
    return `ruta de sistema prohibida: ${rutaNorm}`;
  }
  for (const sys of ["/etc", "/proc", "/sys", "/dev", "/root", "/boot"]) {
    if (esSubrutaDe(sys, rutaNorm)) return `ruta dentro de directorio de sistema prohibido (${sys})`;
  }
  if (rutaNorm === homeNorm) {
    return "no se permite exponer el directorio HOME completo";
  }

  // Bloqueo absoluto de `mente_v2`, `.git`, ficheros de claves/entorno y secretos por nombre
  const segmentos = rutaNorm.split(path.sep).filter(Boolean);
  for (let i = 0; i < segmentos.length; i++) {
    const seg = segmentos[i]!;
    const segLower = seg.toLowerCase();
    if (segLower === "mente_v2") return "ruta protegida de memoria persistente (mente_v2)";
    if (segLower === ".git") return "acceso directo a .git prohibido";
    if (/^\.env(?:rc|\..+)?$/i.test(seg) || /(?:^|[._-])claves\.env$/i.test(seg)) {
      return `fichero de entorno o claves prohibido (${seg})`;
    }
    if (/^id_(?:rsa|dsa|ecdsa|ed25519)$/i.test(seg) || /\.(?:pem|key|p12|pfx|kdbx)$/i.test(seg)) {
      return `material criptográfico privado prohibido (${seg})`;
    }
    if (
      PATRON_SECRETO.test(seg) &&
      (seg.startsWith(".") || segLower.includes("secret") || segLower.includes("credential") || segLower.includes("token"))
    ) {
      return `nombre de secreto prohibido (${seg})`;
    }
  }

  // Bloqueo de todos los secretos de `SECRETOS_POR_DEFECTO` bajo HOME
  for (const sec of SECRETOS_POR_DEFECTO) {
    const secAbs = path.isAbsolute(sec) ? path.resolve(sec) : path.resolve(homeNorm, sec);
    if (esSubrutaDe(secAbs, rutaNorm)) {
      return `ruta protegida por guarda de secretos (${sec})`;
    }
  }

  // Bloqueo de zócalos de sistema / usuario
  for (const z of zocalosPorDefecto()) {
    if (esSubrutaDe(path.resolve(z), rutaNorm)) {
      return `zócalo protegido prohibido (${z})`;
    }
  }
  return undefined;
}

/**
 * Valida una ruta de adjunto, carpeta permitida o destino de exportación de forma estrictamente fail-closed:
 *  - Rechaza NUL, controles, `~usuario/...`, URIs `file://` remotas/inválidas y cualquier symlink en la cadena.
 *  - Rechaza rutas de sistema, `$HOME`, `mente_v2`, `~/.config/Esme`, `~/rea`, `.env*`, `.git`, `SECRETOS_POR_DEFECTO` y zócalos.
 *  - Si `basePermitida` está configurada, exige contención real dentro de `basePermitida`.
 */
export function validarRutaSeguraEspacio(
  rutaCruda: string,
  opciones: { readonly basePermitida?: string; readonly home?: string; readonly exigirSinSymlinks?: boolean } = {},
): { readonly ok: true; readonly rutaReal: string } | { readonly ok: false; readonly motivo: string } {
  if (typeof rutaCruda !== "string" || rutaCruda.trim().length === 0) {
    return { ok: false, motivo: "ruta vacía" };
  }
  if (rutaCruda.includes("\u0000") || /[\r\n]/.test(rutaCruda)) {
    return { ok: false, motivo: "ruta contiene caracteres de control o NUL" };
  }

  const homeBase = path.resolve(opciones.home ?? homedir());
  let homeNorm = homeBase;
  try {
    homeNorm = realpathSync(homeBase);
  } catch {
    homeNorm = homeBase;
  }

  const limpia = rutaCruda.trim();
  let candidata: string;
  if (/^file:/i.test(limpia)) {
    try {
      const desdeUri = fileURLToPath(limpia);
      if (desdeUri.includes("\u0000")) return { ok: false, motivo: "URI file:// contiene byte NUL" };
      candidata = path.resolve(desdeUri);
    } catch {
      return { ok: false, motivo: "URI file:// inválida o no local" };
    }
  } else if (limpia === "~") {
    candidata = homeNorm;
  } else if (limpia.startsWith("~/")) {
    candidata = path.resolve(homeNorm, limpia.slice(2));
  } else if (limpia.startsWith("~")) {
    return { ok: false, motivo: "expansión ~usuario no permitida" };
  } else if (path.isAbsolute(limpia)) {
    candidata = path.resolve(limpia);
  } else if (opciones.basePermitida) {
    candidata = path.resolve(opciones.basePermitida, limpia);
  } else {
    return { ok: false, motivo: "la ruta debe ser absoluta o relativa a una basePermitida explícita" };
  }

  // Comprueba primero la ruta léxica
  const falloLexico = motivoRutaProhibida(candidata, homeNorm);
  if (falloLexico) return { ok: false, motivo: falloLexico };

  // Comprueba ausencia de symlinks en ancestros y hoja (si existen)
  if (opciones.exigirSinSymlinks !== false) {
    try {
      verificarSinSymlinksEnAncestros(candidata);
    } catch (err) {
      return { ok: false, motivo: (err as Error).message };
    }
  }

  // Resuelve prefijo real para detectar cualquier desvío por symlink hacia secretos o fuera de basePermitida
  let rutaReal: string;
  try {
    rutaReal = resolverRutaRealExistente(candidata);
  } catch (err) {
    return { ok: false, motivo: (err as Error).message };
  }

  const falloReal = motivoRutaProhibida(rutaReal, homeNorm);
  if (falloReal) return { ok: false, motivo: falloReal };

  if (opciones.basePermitida) {
    let baseReal: string;
    try {
      baseReal = resolverRutaRealExistente(path.resolve(opciones.basePermitida));
    } catch (err) {
      return { ok: false, motivo: (err as Error).message };
    }
    if (!esSubrutaDe(baseReal, rutaReal)) {
      return { ok: false, motivo: `la ruta escapa fuera de basePermitida (${baseReal})` };
    }
  }

  return { ok: true, rutaReal };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Primitivas seguras de disco (`O_NOFOLLOW`, `0600`, `fsync`, atomic write)
// ═════════════════════════════════════════════════════════════════════════════

function leerArchivoSeguroUtf8(ruta: string, maxBytes: number): string {
  verificarSinSymlinksEnAncestros(ruta);
  const flags =
    FS_CONSTANTS.O_RDONLY |
    (FS_CONSTANTS.O_NOFOLLOW ?? 0) |
    (FS_CONSTANTS.O_NONBLOCK ?? 0);
  let fd: number;
  try {
    fd = openSync(ruta, flags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP") {
      throw new ErrorProyectoUniversal(`enlace simbólico bloqueado por O_NOFOLLOW: ${ruta}`, "SYMLINK_DETECTADO");
    }
    if (code === "ENOENT") {
      throw new ErrorProyectoUniversal(`archivo no encontrado: ${ruta}`, "NO_ENCONTRADO");
    }
    throw new ErrorProyectoUniversal(`error abriendo ${ruta}: ${code ?? (err as Error).message}`, "RUTA_PROHIBIDA");
  }

  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new ErrorProyectoUniversal(`el objetivo no es un archivo regular: ${ruta}`, "RUTA_PROHIBIDA");
    }
    if (st.size > maxBytes) {
      throw new ErrorProyectoUniversal(`archivo excede límite de ${maxBytes} bytes (${st.size})`, "LIMITE_TAMANO");
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const buf = Buffer.allocUnsafe(Math.min(64 * 1024, Math.max(4096, maxBytes + 1)));
    while (true) {
      const leidos = readSync(fd, buf, 0, buf.length, null);
      if (leidos === 0) break;
      total += leidos;
      if (total > maxBytes) {
        throw new ErrorProyectoUniversal(`lectura excede límite de ${maxBytes} bytes`, "LIMITE_TAMANO");
      }
      chunks.push(Buffer.from(buf.subarray(0, leidos)));
    }
    return Buffer.concat(chunks, total).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

function escribirArchivoAtomico0600(ruta: string, contenido: string, maxBytes: number): void {
  const bytes = Buffer.from(contenido, "utf8");
  if (bytes.byteLength > maxBytes) {
    throw new ErrorProyectoUniversal(`escritura excede límite de ${maxBytes} bytes (${bytes.byteLength})`, "LIMITE_TAMANO");
  }
  const dir = path.dirname(ruta);
  verificarSinSymlinksEnAncestros(dir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  verificarSinSymlinksEnAncestros(ruta);

  const tmp = `${ruta}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const flags =
    FS_CONSTANTS.O_WRONLY |
    FS_CONSTANTS.O_CREAT |
    FS_CONSTANTS.O_EXCL |
    (FS_CONSTANTS.O_NOFOLLOW ?? 0);
  let fd: number | undefined;
  try {
    fd = openSync(tmp, flags, 0o600);
    let offset = 0;
    while (offset < bytes.byteLength) {
      const escritos = writeSync(fd, bytes, offset, bytes.byteLength - offset);
      offset += escritos;
    }
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;

    verificarSinSymlinksEnAncestros(ruta);
    renameSync(tmp, ruta);
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* noop */ }
    }
    try { unlinkSync(tmp); } catch { /* noop */ }
    if (err instanceof ErrorProyectoUniversal) throw err;
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP") {
      throw new ErrorProyectoUniversal(`symlink bloqueado al escribir ${ruta}`, "SYMLINK_DETECTADO");
    }
    throw new ErrorProyectoUniversal(`fallo al escribir ${ruta}: ${(err as Error).message}`, "RUTA_PROHIBIDA");
  }
}

function anexarLineaJsonlSegura0600(ruta: string, lineaJson: string, maxBytesArchivo: number): void {
  const dir = path.dirname(ruta);
  verificarSinSymlinksEnAncestros(dir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  verificarSinSymlinksEnAncestros(ruta);

  const payload = Buffer.from(`${lineaJson}\n`, "utf8");
  const flags =
    FS_CONSTANTS.O_WRONLY |
    FS_CONSTANTS.O_CREAT |
    FS_CONSTANTS.O_APPEND |
    (FS_CONSTANTS.O_NOFOLLOW ?? 0);
  let fd: number;
  try {
    fd = openSync(ruta, flags, 0o600);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP") {
      throw new ErrorProyectoUniversal(`symlink bloqueado al anexar ${ruta}`, "SYMLINK_DETECTADO");
    }
    throw new ErrorProyectoUniversal(`fallo al abrir ${ruta}: ${(err as Error).message}`, "RUTA_PROHIBIDA");
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) {
      throw new ErrorProyectoUniversal(`el hilo JSONL no es un archivo regular: ${ruta}`, "RUTA_PROHIBIDA");
    }
    if (st.size + payload.byteLength > maxBytesArchivo) {
      throw new ErrorProyectoUniversal(`el hilo excede el límite máximo de ${maxBytesArchivo} bytes`, "LIMITE_TAMANO");
    }
    let offset = 0;
    while (offset < payload.byteLength) {
      const escritos = writeSync(fd, payload, offset, payload.byteLength - offset);
      offset += escritos;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. Sellado SHA-256 de mensajes de hilo y paquetes portátiles
// ═════════════════════════════════════════════════════════════════════════════

function calcularSha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function compararSha256TiempoConstante(a: string, b: string): boolean {
  if (!RE_SHA256.test(a) || !RE_SHA256.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function huellaMensajeHilo(m: Omit<MensajeHilo, "sha256">): string {
  return calcularSha256Hex(jsonCanonico(m));
}

function validarCadenaMensajesHilo(mensajes: readonly MensajeHilo[]): readonly string[] {
  const errores: string[] = [];
  let previo = GENESIS_HILO_SHA256;
  const idsVistos = new Set<string>();
  for (let i = 0; i < mensajes.length; i++) {
    const m = mensajes[i]!;
    if (!m || typeof m !== "object") {
      errores.push(`mensaje[${i}] inválido`);
      continue;
    }
    if (!RE_ID_MENSAJE.test(m.id) || idsVistos.has(m.id)) {
      errores.push(`mensaje[${i}] id inválido o duplicado (${String(m.id)})`);
    }
    idsVistos.add(m.id);
    if (m.seq !== i + 1) {
      errores.push(`mensaje[${i}] secuencia esperada ${i + 1}, recibida ${String(m.seq)}`);
    }
    if (m.sha256Previo !== previo) {
      errores.push(`mensaje[${i}] cadena SHA-256 rota en sha256Previo`);
    }
    const { sha256, ...sinSha } = m;
    const esperada = huellaMensajeHilo(sinSha);
    if (typeof sha256 !== "string" || !compararSha256TiempoConstante(sha256, esperada)) {
      errores.push(`mensaje[${i}] sello SHA-256 alterado`);
    }
    previo = m.sha256;
  }
  return errores;
}

function validarIdSeguro(id: unknown, patron: RegExp, etiqueta: string): string {
  if (typeof id !== "string" || !patron.test(id) || CLAVES_PROTOTIPO.has(id)) {
    throw new ErrorProyectoUniversal(`${etiqueta} inválido: ${String(id)}`, "ID_INVALIDO");
  }
  return id;
}

function validarAdjunto(
  raw: AdjuntoProyecto,
  optsRuta: { readonly basePermitida?: string; readonly home?: string },
): AdjuntoProyecto {
  if (!raw || typeof raw !== "object" || contieneClavePrototipo(raw)) {
    throw new ErrorProyectoUniversal("adjunto contiene estructura o claves de prototipo inválidas", "DATO_INVALIDO");
  }
  const id = validarIdSeguro(raw.id, RE_ID_MENSAJE, "id de adjunto");
  const nombre = redactarSecretosTextoEspacio(quitarControles(String(raw.nombre ?? ""), false)).slice(0, 180).trim();
  if (nombre.length === 0) {
    throw new ErrorProyectoUniversal(`nombre de adjunto inválido (${id})`, "DATO_INVALIDO");
  }
  const vr = validarRutaSeguraEspacio(raw.ruta, optsRuta);
  if (!vr.ok) {
    throw new ErrorProyectoUniversal(`adjunto rechazado (${nombre}): ${vr.motivo}`, "RUTA_PROHIBIDA");
  }
  if (raw.sha256 !== undefined && (typeof raw.sha256 !== "string" || !RE_SHA256.test(raw.sha256))) {
    throw new ErrorProyectoUniversal(`sha256 de adjunto inválido (${id})`, "DATO_INVALIDO");
  }
  if (raw.bytes !== undefined && (typeof raw.bytes !== "number" || !Number.isInteger(raw.bytes) || raw.bytes < 0)) {
    throw new ErrorProyectoUniversal(`bytes de adjunto inválido (${id})`, "DATO_INVALIDO");
  }
  const etiquetas = Array.isArray(raw.etiquetas)
    ? [
        ...new Set(
          raw.etiquetas
            .map((e) => redactarSecretosTextoEspacio(quitarControles(String(e), false)).slice(0, 48).trim())
            .filter((e) => e.length > 0),
        ),
      ].slice(0, 16)
    : undefined;
  const mimeLimpio =
    raw.mime !== undefined
      ? redactarSecretosTextoEspacio(quitarControles(String(raw.mime), false)).slice(0, 96).trim()
      : undefined;
  return {
    id,
    nombre,
    ruta: vr.rutaReal,
    ...(mimeLimpio ? { mime: mimeLimpio } : {}),
    ...(raw.sha256 ? { sha256: raw.sha256 } : {}),
    ...(raw.bytes !== undefined ? { bytes: raw.bytes } : {}),
    ...(etiquetas && etiquetas.length > 0 ? { etiquetas } : {}),
  };
}

function validarOficio(raw: OficioProyecto | undefined, dominioPorDefecto: DominioProyecto): OficioProyecto {
  if (!raw) return PLANTILLAS_DOMINIO[dominioPorDefecto];
  if (typeof raw !== "object" || contieneClavePrototipo(raw)) {
    throw new ErrorProyectoUniversal("oficioActivo inválido", "DATO_INVALIDO");
  }
  const id = validarIdSeguro(raw.id, RE_ID_PROYECTO, "id de oficio");
  const nombre = redactarSecretosTextoEspacio(quitarControles(String(raw.nombre ?? ""), false)).slice(0, 120).trim();
  if (nombre.length === 0) {
    throw new ErrorProyectoUniversal("nombre de oficio inválido", "DATO_INVALIDO");
  }
  if (!esDominioProyectoValido(raw.dominio)) {
    throw new ErrorProyectoUniversal(`dominio de oficio inválido: ${String(raw.dominio)}`, "DOMINIO_INVALIDO");
  }
  const reglas = Array.isArray(raw.reglas)
    ? raw.reglas.map((r) => redactarSecretosTextoEspacio(quitarControles(String(r), false)).slice(0, 300)).filter(Boolean).slice(0, 24)
    : undefined;
  const plantilla =
    typeof raw.plantilla === "string"
      ? redactarSecretosTextoEspacio(quitarControles(raw.plantilla, true)).slice(0, 16_384)
      : undefined;
  return {
    id,
    nombre,
    dominio: raw.dominio,
    ...(reglas && reglas.length > 0 ? { reglas } : {}),
    ...(plantilla ? { plantilla } : {}),
  };
}

function normalizarBusqueda(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenizarBusqueda(texto: string): string[] {
  return [...new Set(normalizarBusqueda(texto).split(/[^a-z0-9]+/).filter((t) => t.length >= 2))];
}

/**
 * Verifica integridad y seguridad completa de un `PaqueteProyectoPortatil`:
 *  - Ausencia total de claves de prototipo en cualquier nivel.
 *  - Sello SHA-256 canónico verificado con `timingSafeEqual`.
 *  - Validez de IDs, 7 dominios, recibos verificados, rutas de carpetas/adjuntos (sin secretos ni symlinks)
 *    y cadena SHA-256 íntegra en todos los hilos JSONL.
 */
export function verificarPaqueteProyecto(
  paquete: unknown,
  opciones: { readonly home?: string; readonly basePermitida?: string } = {},
): { readonly valido: boolean; readonly errores: readonly string[] } {
  const errores: string[] = [];
  if (!paquete || typeof paquete !== "object" || Array.isArray(paquete)) {
    return { valido: false, errores: ["paquete debe ser un objeto JSON"] };
  }
  if (contieneClavePrototipo(paquete)) {
    return { valido: false, errores: ["paquete contiene claves prohibidas de prototype pollution"] };
  }

  const p = paquete as Partial<PaqueteProyectoPortatil>;
  if (p.formato !== FORMATO_PAQUETE_PROYECTO) {
    errores.push(`formato no soportado: ${String(p.formato)}`);
  }
  if (typeof p.exportadoEn !== "string" || p.exportadoEn.length === 0) {
    errores.push("exportadoEn faltante");
  }
  if (!p.sello || p.sello.algoritmo !== "sha256" || typeof p.sello.valor !== "string" || !RE_SHA256.test(p.sello.valor)) {
    errores.push("sello SHA-256 ausente o malformado");
  }
  if (!p.proyecto || typeof p.proyecto !== "object") {
    errores.push("proyecto ausente en el paquete");
  }
  if (!p.hilos || typeof p.hilos !== "object" || Array.isArray(p.hilos)) {
    errores.push("mapa de hilos ausente o inválido");
  }
  if (errores.length > 0) return { valido: false, errores };

  const sinSello: PaqueteProyectoSinSello = {
    formato: p.formato!,
    exportadoEn: p.exportadoEn!,
    proyecto: p.proyecto!,
    hilos: p.hilos!,
  };
  const calculado = calcularSha256Hex(jsonCanonico(sinSello));
  if (!compararSha256TiempoConstante(p.sello!.valor, calculado)) {
    errores.push("el sello SHA-256 del paquete no coincide: contenido alterado");
    return { valido: false, errores };
  }

  // Validación semántica y de seguridad de todo el contenido sellado
  const proj = p.proyecto!;
  if (proj.version !== VERSION_PROYECTO_UNIVERSAL) errores.push(`version de proyecto inválida: ${String(proj.version)}`);
  if (!RE_ID_PROYECTO.test(proj.id)) errores.push(`id de proyecto inválido: ${String(proj.id)}`);
  if (typeof proj.nombre !== "string" || quitarControles(proj.nombre, false).length === 0 || proj.nombre.length > 120) {
    errores.push("nombre de proyecto inválido");
  }
  if (!esDominioProyectoValido(proj.dominio)) errores.push(`dominio inválido: ${String(proj.dominio)}`);
  if (!Array.isArray(proj.dominiosSecundarios) || proj.dominiosSecundarios.some((d) => !esDominioProyectoValido(d))) {
    errores.push("dominiosSecundarios inválidos");
  }
  if (!RE_NAMESPACE_MEMORIA.test(proj.namespaceMemoria)) {
    errores.push(`namespaceMemoria inválido: ${String(proj.namespaceMemoria)}`);
  }
  if (Buffer.byteLength(String(proj.instruccionesSistema ?? ""), "utf8") > MAX_BYTES_INSTRUCCIONES) {
    errores.push("instruccionesSistema excede el límite de tamaño");
  }
  try {
    validarOficio(proj.oficioActivo, esDominioProyectoValido(proj.dominio) ? proj.dominio : "codigo");
  } catch (err) {
    errores.push((err as Error).message);
  }

  if (!Array.isArray(proj.carpetasPermitidas) || proj.carpetasPermitidas.length > MAX_CARPETAS) {
    errores.push("carpetasPermitidas inválido o excede máximo");
  } else {
    for (const c of proj.carpetasPermitidas) {
      const vr = validarRutaSeguraEspacio(c, opciones);
      if (!vr.ok) errores.push(`carpetaPermitida insegura (${c}): ${vr.motivo}`);
    }
  }
  if (!Array.isArray(proj.adjuntos) || proj.adjuntos.length > MAX_ADJUNTOS) {
    errores.push("adjuntos inválido o excede máximo");
  } else {
    const idsAdj = new Set<string>();
    for (const a of proj.adjuntos) {
      try {
        const v = validarAdjunto(a, opciones);
        if (idsAdj.has(v.id)) errores.push(`id de adjunto duplicado: ${v.id}`);
        idsAdj.add(v.id);
      } catch (err) {
        errores.push((err as Error).message);
      }
    }
  }
  for (const r of proj.recibosVerificados ?? []) {
    if (!r || typeof r.idRecibo !== "string" || !RE_SHA256.test(r.huellaSha256) || !esDominioProyectoValido(r.dominio)) {
      errores.push(`recibo verificado inválido (${String(r?.idRecibo)})`);
    }
    if (r?.rutaRecibo !== undefined) {
      const vr = validarRutaSeguraEspacio(r.rutaRecibo, opciones);
      if (!vr.ok) errores.push(`rutaRecibo insegura: ${vr.motivo}`);
    }
  }

  const hilosEntries = Object.entries(p.hilos!);
  if (hilosEntries.length > MAX_HILOS) {
    errores.push(`demasiados hilos (${hilosEntries.length} > ${MAX_HILOS})`);
  }
  const hilosEnMapa = new Set<string>();
  for (const [hiloId, mensajes] of hilosEntries) {
    if (!RE_ID_HILO.test(hiloId) || CLAVES_PROTOTIPO.has(hiloId)) {
      errores.push(`hiloId inválido en paquete: ${hiloId}`);
      continue;
    }
    hilosEnMapa.add(hiloId);
    if (!Array.isArray(mensajes)) {
      errores.push(`mensajes de hilo ${hiloId} inválidos`);
      continue;
    }
    for (let i = 0; i < mensajes.length; i++) {
      const m = mensajes[i];
      if (!m || !["persona", "asistente", "sistema", "herramienta"].includes(m.rol)) {
        errores.push(`hilo ${hiloId}: mensaje[${i}] rol inválido`);
      } else if (Buffer.byteLength(String(m.contenido ?? ""), "utf8") > MAX_BYTES_MENSAJE) {
        errores.push(`hilo ${hiloId}: mensaje[${i}] excede límite de tamaño`);
      }
    }
    const errsCadena = validarCadenaMensajesHilo(mensajes);
    for (const e of errsCadena) errores.push(`hilo ${hiloId}: ${e}`);
  }
  if (!Array.isArray(proj.hilos) || proj.hilos.length > MAX_HILOS) {
    errores.push("resumen de hilos inválido");
  } else {
    for (const rh of proj.hilos) {
      if (!rh || !RE_ID_HILO.test(rh.id) || !hilosEnMapa.has(rh.id)) {
        errores.push(`resumen de hilo incoherente o inválido: ${String(rh?.id)}`);
      } else if (rh.mensajes !== p.hilos![rh.id]!.length) {
        errores.push(`conteo de mensajes incoherente en hilo ${rh.id}`);
      }
      if (rh?.bifurcacionDe && (!RE_ID_HILO.test(rh.bifurcacionDe.hiloId) || !RE_ID_MENSAJE.test(rh.bifurcacionDe.mensajeId))) {
        errores.push(`bifurcacionDe inválida en hilo ${String(rh.id)}`);
      }
    }
    if (proj.hilos.length !== hilosEnMapa.size) {
      errores.push("el índice de hilos no coincide con los hilos presentes en el paquete");
    }
  }

  return { valido: errores.length === 0, errores };
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. Almacén de Proyectos Universales (`AlmacenProyectos`)
// ═════════════════════════════════════════════════════════════════════════════

export class AlmacenProyectos {
  readonly raizDatos: string;
  private readonly basePermitida?: string;
  private readonly home: string;
  private readonly maxBytesProyectoJson: number;
  private readonly maxBytesHiloJsonl: number;
  private readonly maxBytesPaquete: number;

  constructor(opciones: OpcionesAlmacenProyectos) {
    if (!opciones || typeof opciones.raizDatos !== "string" || opciones.raizDatos.trim().length === 0) {
      throw new ErrorProyectoUniversal("raizDatos es obligatoria", "RUTA_PROHIBIDA");
    }
    this.home = path.resolve(opciones.home ?? homedir());
    const vrRaiz = validarRutaSeguraEspacio(opciones.raizDatos, { home: this.home, exigirSinSymlinks: true });
    if (!vrRaiz.ok) {
      throw new ErrorProyectoUniversal(`raizDatos prohibida: ${vrRaiz.motivo}`, "RUTA_PROHIBIDA");
    }
    mkdirSync(vrRaiz.rutaReal, { recursive: true, mode: 0o700 });
    verificarSinSymlinksEnAncestros(vrRaiz.rutaReal);
    this.raizDatos = realpathSync(vrRaiz.rutaReal);

    if (opciones.basePermitida !== undefined) {
      const vrBase = validarRutaSeguraEspacio(opciones.basePermitida, { home: this.home, exigirSinSymlinks: true });
      if (!vrBase.ok) {
        throw new ErrorProyectoUniversal(`basePermitida prohibida: ${vrBase.motivo}`, "RUTA_PROHIBIDA");
      }
      this.basePermitida = vrBase.rutaReal;
    }

    this.maxBytesProyectoJson = Math.min(
      16 * 1024 * 1024,
      Math.max(4096, Math.floor(opciones.maxBytesProyectoJson ?? MAX_BYTES_PROYECTO_JSON_DEFECTO)),
    );
    this.maxBytesHiloJsonl = Math.min(
      32 * 1024 * 1024,
      Math.max(4096, Math.floor(opciones.maxBytesHiloJsonl ?? MAX_BYTES_HILO_JSONL_DEFECTO)),
    );
    this.maxBytesPaquete = Math.min(
      32 * 1024 * 1024,
      Math.max(8192, Math.floor(opciones.maxBytesPaquete ?? MAX_BYTES_PAQUETE_DEFECTO)),
    );
  }

  private opcionesRuta(): { readonly basePermitida?: string; readonly home: string } {
    return {
      home: this.home,
      ...(this.basePermitida ? { basePermitida: this.basePermitida } : {}),
    };
  }

  private dirProyecto(proyectoId: string): string {
    const id = validarIdSeguro(proyectoId, RE_ID_PROYECTO, "id de proyecto");
    const destino = path.resolve(this.raizDatos, id);
    if (!esSubrutaDe(this.raizDatos, destino) || destino === this.raizDatos) {
      throw new ErrorProyectoUniversal(`traversal bloqueado para proyecto ${id}`, "RUTA_PROHIBIDA");
    }
    return destino;
  }

  private archivoProyecto(proyectoId: string): string {
    return path.join(this.dirProyecto(proyectoId), "proyecto.json");
  }

  private archivoHilo(proyectoId: string, hiloId: string): string {
    const hid = validarIdSeguro(hiloId, RE_ID_HILO, "id de hilo");
    const dirHilos = path.join(this.dirProyecto(proyectoId), "hilos");
    const destino = path.resolve(dirHilos, `${hid}.jsonl`);
    if (!esSubrutaDe(dirHilos, destino)) {
      throw new ErrorProyectoUniversal(`traversal bloqueado para hilo ${hid}`, "RUTA_PROHIBIDA");
    }
    return destino;
  }

  private validarCarpetas(carpetas?: readonly string[]): string[] {
    if (!carpetas) return [];
    if (!Array.isArray(carpetas) || carpetas.length > MAX_CARPETAS) {
      throw new ErrorProyectoUniversal(`carpetasPermitidas excede el máximo (${MAX_CARPETAS})`, "DATO_INVALIDO");
    }
    const opts = this.opcionesRuta();
    const unicas = new Set<string>();
    for (const c of carpetas) {
      const vr = validarRutaSeguraEspacio(c, opts);
      if (!vr.ok) {
        throw new ErrorProyectoUniversal(`carpetaPermitida rechazada (${c}): ${vr.motivo}`, "RUTA_PROHIBIDA");
      }
      unicas.add(vr.rutaReal);
    }
    return [...unicas];
  }

  private validarAdjuntos(adjuntos?: readonly AdjuntoProyecto[]): AdjuntoProyecto[] {
    if (!adjuntos) return [];
    if (!Array.isArray(adjuntos) || adjuntos.length > MAX_ADJUNTOS) {
      throw new ErrorProyectoUniversal(`adjuntos excede el máximo (${MAX_ADJUNTOS})`, "DATO_INVALIDO");
    }
    const opts = this.opcionesRuta();
    const vistos = new Set<string>();
    const limpios: AdjuntoProyecto[] = [];
    for (const a of adjuntos) {
      const validado = validarAdjunto(a, opts);
      if (vistos.has(validado.id)) {
        throw new ErrorProyectoUniversal(`id de adjunto duplicado: ${validado.id}`, "DATO_INVALIDO");
      }
      vistos.add(validado.id);
      limpios.push(validado);
    }
    return limpios;
  }

  private persistirProyecto(proyecto: ProyectoUniversal): void {
    const dir = this.dirProyecto(proyecto.id);
    verificarSinSymlinksEnAncestros(dir);
    mkdirSync(path.join(dir, "hilos"), { recursive: true, mode: 0o700 });
    escribirArchivoAtomico0600(
      this.archivoProyecto(proyecto.id),
      JSON.stringify(proyecto, null, 2),
      this.maxBytesProyectoJson,
    );
  }

  /** Crea un nuevo proyecto universal cubriendo uno de los 7 dominios. */
  crearProyecto(entrada: EntradaCrearProyecto): ProyectoUniversal {
    if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
      throw new ErrorProyectoUniversal("entrada de proyecto inválida o con claves de prototipo", "DATO_INVALIDO");
    }
    const id = validarIdSeguro(entrada.id, RE_ID_PROYECTO, "id de proyecto");
    if (existsSync(this.archivoProyecto(id))) {
      throw new ErrorProyectoUniversal(`el proyecto ${id} ya existe`, "YA_EXISTE");
    }
    if (!esDominioProyectoValido(entrada.dominio)) {
      throw new ErrorProyectoUniversal(`dominio inválido: ${String(entrada.dominio)}`, "DOMINIO_INVALIDO");
    }
    const nombre = redactarSecretosTextoEspacio(quitarControles(String(entrada.nombre ?? ""), false)).slice(0, 120).trim();
    if (nombre.length === 0) {
      throw new ErrorProyectoUniversal("nombre de proyecto debe tener entre 1 y 120 caracteres", "DATO_INVALIDO");
    }
    const descripcion = redactarSecretosTextoEspacio(quitarControles(String(entrada.descripcion ?? ""), true)).slice(0, 2000);
    const instrucciones = redactarSecretosTextoEspacio(quitarControles(String(entrada.instruccionesSistema ?? ""), true));
    if (Buffer.byteLength(instrucciones, "utf8") > MAX_BYTES_INSTRUCCIONES) {
      throw new ErrorProyectoUniversal(`instruccionesSistema excede ${MAX_BYTES_INSTRUCCIONES} bytes`, "LIMITE_TAMANO");
    }
    const namespaceMemoria = validarIdSeguro(
      entrada.namespaceMemoria ?? `proyecto:${id}`,
      RE_NAMESPACE_MEMORIA,
      "namespaceMemoria",
    );
    const dominiosSecundarios = [...new Set(entrada.dominiosSecundarios ?? [])].filter((d) => d !== entrada.dominio);
    for (const d of dominiosSecundarios) {
      if (!esDominioProyectoValido(d)) {
        throw new ErrorProyectoUniversal(`dominio secundario inválido: ${String(d)}`, "DOMINIO_INVALIDO");
      }
    }
    const etiquetas = [
      ...new Set(
        (entrada.etiquetas ?? [])
          .map((e) => redactarSecretosTextoEspacio(quitarControles(String(e), false)).slice(0, 48).trim())
          .filter((e) => e.length > 0),
      ),
    ].slice(0, 32);

    const ahora = new Date().toISOString();
    const proyecto: ProyectoUniversal = {
      version: VERSION_PROYECTO_UNIVERSAL,
      id,
      nombre,
      descripcion,
      dominio: entrada.dominio,
      dominiosSecundarios,
      instruccionesSistema: instrucciones,
      namespaceMemoria,
      oficioActivo: validarOficio(entrada.oficioActivo, entrada.dominio),
      carpetasPermitidas: this.validarCarpetas(entrada.carpetasPermitidas),
      adjuntos: this.validarAdjuntos(entrada.adjuntos),
      recibosVerificados: [],
      hilos: [],
      etiquetas,
      creadoEn: ahora,
      actualizadoEn: ahora,
    };

    this.persistirProyecto(proyecto);
    return proyecto;
  }

  /** Obtiene un proyecto existente verificando seguridad de disco y esquema. */
  obtenerProyecto(proyectoId: string): ProyectoUniversal {
    const ruta = this.archivoProyecto(proyectoId);
    const crudo = leerArchivoSeguroUtf8(ruta, this.maxBytesProyectoJson);
    let parsed: unknown;
    try {
      parsed = JSON.parse(crudo);
    } catch {
      throw new ErrorProyectoUniversal(`JSON corrupto en proyecto ${proyectoId}`, "INTEGRIDAD_INVALIDA");
    }
    if (!parsed || typeof parsed !== "object" || contieneClavePrototipo(parsed)) {
      throw new ErrorProyectoUniversal(`proyecto ${proyectoId} contiene claves prohibidas`, "INTEGRIDAD_INVALIDA");
    }
    const proj = sanearValorSinPrototiposEspacio(parsed, false) as ProyectoUniversal;
    if (proj.version !== VERSION_PROYECTO_UNIVERSAL || proj.id !== proyectoId || !esDominioProyectoValido(proj.dominio)) {
      throw new ErrorProyectoUniversal(`metadatos inválidos en proyecto ${proyectoId}`, "INTEGRIDAD_INVALIDA");
    }
    return proj;
  }

  /** Lista proyectos persistidos con filtro opcional por dominio o texto libre. */
  listarProyectos(filtro: { readonly dominio?: DominioProyecto; readonly texto?: string } = {}): ProyectoUniversal[] {
    verificarSinSymlinksEnAncestros(this.raizDatos);
    const entradas = readdirSync(this.raizDatos, { withFileTypes: true });
    const lista: ProyectoUniversal[] = [];
    const tokens = filtro.texto ? tokenizarBusqueda(filtro.texto) : [];

    for (const ent of entradas) {
      if (ent.isSymbolicLink() || !ent.isDirectory() || !RE_ID_PROYECTO.test(ent.name)) continue;
      if (!existsSync(path.join(this.raizDatos, ent.name, "proyecto.json"))) continue;
      const proj = this.obtenerProyecto(ent.name);
      if (filtro.dominio && proj.dominio !== filtro.dominio && !proj.dominiosSecundarios.includes(filtro.dominio)) {
        continue;
      }
      if (tokens.length > 0) {
        const corpus = normalizarBusqueda(`${proj.nombre} ${proj.descripcion} ${proj.dominio} ${proj.etiquetas.join(" ")}`);
        if (!tokens.every((t) => corpus.includes(t))) continue;
      }
      lista.push(proj);
    }
    return lista.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Actualiza campos de un proyecto validando todas las invariantes de seguridad. */
  actualizarProyecto(proyectoId: string, cambios: EntradaActualizarProyecto): ProyectoUniversal {
    if (!cambios || typeof cambios !== "object" || contieneClavePrototipo(cambios)) {
      throw new ErrorProyectoUniversal("cambios de proyecto inválidos", "DATO_INVALIDO");
    }
    const actual = this.obtenerProyecto(proyectoId);
    const dominio = cambios.dominio !== undefined ? cambios.dominio : actual.dominio;
    if (!esDominioProyectoValido(dominio)) {
      throw new ErrorProyectoUniversal(`dominio inválido: ${String(dominio)}`, "DOMINIO_INVALIDO");
    }
    const nombre =
      cambios.nombre !== undefined
        ? redactarSecretosTextoEspacio(quitarControles(String(cambios.nombre), false)).slice(0, 120).trim()
        : actual.nombre;
    if (nombre.length === 0) {
      throw new ErrorProyectoUniversal("nombre de proyecto inválido", "DATO_INVALIDO");
    }
    const descripcion =
      cambios.descripcion !== undefined
        ? redactarSecretosTextoEspacio(quitarControles(String(cambios.descripcion), true)).slice(0, 2000)
        : actual.descripcion;
    const instruccionesSistema =
      cambios.instruccionesSistema !== undefined
        ? redactarSecretosTextoEspacio(quitarControles(String(cambios.instruccionesSistema), true))
        : actual.instruccionesSistema;
    if (Buffer.byteLength(instruccionesSistema, "utf8") > MAX_BYTES_INSTRUCCIONES) {
      throw new ErrorProyectoUniversal(`instruccionesSistema excede ${MAX_BYTES_INSTRUCCIONES} bytes`, "LIMITE_TAMANO");
    }
    const namespaceMemoria =
      cambios.namespaceMemoria !== undefined
        ? validarIdSeguro(cambios.namespaceMemoria, RE_NAMESPACE_MEMORIA, "namespaceMemoria")
        : actual.namespaceMemoria;
    const dominiosSecundarios =
      cambios.dominiosSecundarios !== undefined
        ? [...new Set(cambios.dominiosSecundarios)].filter((d) => {
            if (!esDominioProyectoValido(d)) {
              throw new ErrorProyectoUniversal(`dominio secundario inválido: ${String(d)}`, "DOMINIO_INVALIDO");
            }
            return d !== dominio;
          })
        : actual.dominiosSecundarios.filter((d) => d !== dominio);
    const oficioActivo =
      cambios.oficioActivo !== undefined
        ? validarOficio(cambios.oficioActivo, dominio)
        : actual.oficioActivo;
    const carpetasPermitidas =
      cambios.carpetasPermitidas !== undefined
        ? this.validarCarpetas(cambios.carpetasPermitidas)
        : actual.carpetasPermitidas;
    const adjuntos =
      cambios.adjuntos !== undefined
        ? this.validarAdjuntos(cambios.adjuntos)
        : actual.adjuntos;
    const etiquetas =
      cambios.etiquetas !== undefined
        ? [
            ...new Set(
              cambios.etiquetas
                .map((e) => redactarSecretosTextoEspacio(quitarControles(String(e), false)).slice(0, 48).trim())
                .filter((e) => e.length > 0),
            ),
          ].slice(0, 32)
        : actual.etiquetas;

    const actualizado: ProyectoUniversal = {
      ...actual,
      nombre,
      descripcion,
      dominio,
      dominiosSecundarios,
      instruccionesSistema,
      namespaceMemoria,
      oficioActivo,
      carpetasPermitidas,
      adjuntos,
      etiquetas,
      actualizadoEn: new Date().toISOString(),
    };
    this.persistirProyecto(actualizado);
    return actualizado;
  }

  /** Elimina un proyecto completo verificando ausencia de symlinks y contención estricta. */
  eliminarProyecto(proyectoId: string): boolean {
    const dir = this.dirProyecto(proyectoId);
    if (!existsSync(dir)) return false;
    verificarSinSymlinksEnAncestros(dir);
    rmSync(dir, { recursive: true, force: true });
    return true;
  }

  /** Enlaza un recibo verificado con huella SHA-256 obligatoria (detecta conflictos fail-closed). */
  enlazarReciboVerificado(
    proyectoId: string,
    enlace: Omit<EnlaceReciboVerificado, "enlazadoEn"> & { readonly enlazadoEn?: string },
  ): ProyectoUniversal {
    if (!enlace || typeof enlace !== "object" || contieneClavePrototipo(enlace)) {
      throw new ErrorProyectoUniversal("enlace de recibo inválido", "DATO_INVALIDO");
    }
    const proj = this.obtenerProyecto(proyectoId);
    if (proj.recibosVerificados.length >= MAX_RECIBOS) {
      throw new ErrorProyectoUniversal(`límite de ${MAX_RECIBOS} recibos enlazados alcanzado`, "LIMITE_TAMANO");
    }
    const idRecibo = validarIdSeguro(enlace.idRecibo, RE_ID_MENSAJE, "idRecibo");
    if (typeof enlace.huellaSha256 !== "string" || !RE_SHA256.test(enlace.huellaSha256)) {
      throw new ErrorProyectoUniversal("huellaSha256 de recibo debe ser SHA-256 hex de 64 caracteres", "INTEGRIDAD_INVALIDA");
    }
    if (!esDominioProyectoValido(enlace.dominio)) {
      throw new ErrorProyectoUniversal(`dominio de recibo inválido: ${String(enlace.dominio)}`, "DOMINIO_INVALIDO");
    }
    let rutaRecibo: string | undefined;
    if (enlace.rutaRecibo !== undefined) {
      const vr = validarRutaSeguraEspacio(enlace.rutaRecibo, this.opcionesRuta());
      if (!vr.ok) {
        throw new ErrorProyectoUniversal(`rutaRecibo prohibida: ${vr.motivo}`, "RUTA_PROHIBIDA");
      }
      rutaRecibo = vr.rutaReal;
    }

    const existente = proj.recibosVerificados.find((r) => r.idRecibo === idRecibo);
    if (existente) {
      if (compararSha256TiempoConstante(existente.huellaSha256, enlace.huellaSha256)) {
        return proj;
      }
      throw new ErrorProyectoUniversal(
        `conflicto de integridad: el recibo ${idRecibo} ya estaba enlazado con otra huella SHA-256`,
        "INTEGRIDAD_INVALIDA",
      );
    }

    const nuevo: EnlaceReciboVerificado = {
      idRecibo,
      huellaSha256: enlace.huellaSha256,
      dominio: enlace.dominio,
      veredicto: quitarControles(String(enlace.veredicto ?? ""), false).slice(0, 64),
      resumen: redactarSecretosTextoEspacio(quitarControles(String(enlace.resumen ?? ""), false)).slice(0, 500),
      enlazadoEn: enlace.enlazadoEn ?? new Date().toISOString(),
      ...(rutaRecibo ? { rutaRecibo } : {}),
    };
    const actualizado: ProyectoUniversal = {
      ...proj,
      recibosVerificados: [...proj.recibosVerificados, nuevo],
      actualizadoEn: new Date().toISOString(),
    };
    this.persistirProyecto(actualizado);
    return actualizado;
  }

  /** Crea un nuevo hilo de conversación JSONL dentro del proyecto. */
  crearHilo(
    proyectoId: string,
    entrada: { readonly id?: string; readonly titulo: string; readonly mensajeInicial?: EntradaMensajeHilo },
  ): { readonly hilo: ResumenHiloProyecto; readonly mensajes: readonly MensajeHilo[] } {
    const proj = this.obtenerProyecto(proyectoId);
    if (proj.hilos.length >= MAX_HILOS) {
      throw new ErrorProyectoUniversal(`límite de ${MAX_HILOS} hilos alcanzado`, "LIMITE_TAMANO");
    }
    const hiloId = validarIdSeguro(
      entrada.id ?? `hilo-${Date.now()}-${randomBytes(3).toString("hex")}`,
      RE_ID_HILO,
      "id de hilo",
    );
    if (proj.hilos.some((h) => h.id === hiloId) || existsSync(this.archivoHilo(proyectoId, hiloId))) {
      throw new ErrorProyectoUniversal(`el hilo ${hiloId} ya existe en ${proyectoId}`, "YA_EXISTE");
    }
    const titulo = redactarSecretosTextoEspacio(quitarControles(String(entrada.titulo ?? ""), false)).slice(0, 160);
    if (titulo.length === 0) {
      throw new ErrorProyectoUniversal("título de hilo obligatorio", "DATO_INVALIDO");
    }

    const ahora = new Date().toISOString();
    const resumen: ResumenHiloProyecto = {
      id: hiloId,
      titulo,
      creadoEn: ahora,
      actualizadoEn: ahora,
      mensajes: 0,
    };
    // Crea archivo JSONL vacío de forma segura y atómica
    escribirArchivoAtomico0600(this.archivoHilo(proyectoId, hiloId), "", this.maxBytesHiloJsonl);

    const actualizado: ProyectoUniversal = {
      ...proj,
      hilos: [...proj.hilos, resumen],
      actualizadoEn: ahora,
    };
    this.persistirProyecto(actualizado);

    if (entrada.mensajeInicial) {
      const m = this.anadirMensaje(proyectoId, hiloId, entrada.mensajeInicial);
      const projAct = this.obtenerProyecto(proyectoId);
      return { hilo: projAct.hilos.find((h) => h.id === hiloId)!, mensajes: [m] };
    }
    return { hilo: resumen, mensajes: [] };
  }

  /** Añade un mensaje redactado y encadenado por SHA-256 al hilo JSONL. */
  anadirMensaje(proyectoId: string, hiloId: string, entrada: EntradaMensajeHilo): MensajeHilo {
    if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
      throw new ErrorProyectoUniversal("mensaje inválido", "DATO_INVALIDO");
    }
    const proj = this.obtenerProyecto(proyectoId);
    const idxHilo = proj.hilos.findIndex((h) => h.id === hiloId);
    if (idxHilo < 0) {
      throw new ErrorProyectoUniversal(`hilo ${hiloId} no encontrado en ${proyectoId}`, "NO_ENCONTRADO");
    }
    if (!["persona", "asistente", "sistema", "herramienta"].includes(entrada.rol)) {
      throw new ErrorProyectoUniversal(`rol de mensaje inválido: ${String(entrada.rol)}`, "DATO_INVALIDO");
    }
    if (entrada.estado !== undefined && !["ok", "negativa", "cuota", "error"].includes(entrada.estado)) {
      throw new ErrorProyectoUniversal(`estado de mensaje inválido: ${String(entrada.estado)}`, "DATO_INVALIDO");
    }

    const contenido = redactarSecretosTextoEspacio(quitarControles(String(entrada.contenido ?? ""), true));
    if (Buffer.byteLength(contenido, "utf8") > MAX_BYTES_MENSAJE) {
      throw new ErrorProyectoUniversal(`mensaje excede ${MAX_BYTES_MENSAJE} bytes`, "LIMITE_TAMANO");
    }

    const previos = this.leerHilo(proyectoId, hiloId);
    const ultimo = previos.at(-1);
    const seq = previos.length + 1;
    const id = validarIdSeguro(entrada.id ?? `m-${seq}-${randomBytes(3).toString("hex")}`, RE_ID_MENSAJE, "id de mensaje");
    if (previos.some((m) => m.id === id)) {
      throw new ErrorProyectoUniversal(`id de mensaje duplicado: ${id}`, "YA_EXISTE");
    }

    const padreId = entrada.padreId !== undefined ? entrada.padreId : (ultimo?.id ?? null);
    if (padreId !== null && !previos.some((m) => m.id === padreId)) {
      throw new ErrorProyectoUniversal(`padreId ${padreId} no existe en hilo ${hiloId}`, "NO_ENCONTRADO");
    }

    const metadatos =
      entrada.metadatos !== undefined
        ? (sanearValorSinPrototiposEspacio(entrada.metadatos, true) as Record<string, unknown>)
        : undefined;

    const creadoEn = new Date().toISOString();
    const sinSha: Omit<MensajeHilo, "sha256"> = {
      id,
      seq,
      padreId,
      rol: entrada.rol,
      contenido,
      ...(entrada.modelo ? { modelo: quitarControles(entrada.modelo, false).slice(0, 128) } : {}),
      ...(entrada.casa ? { casa: quitarControles(entrada.casa, false).slice(0, 64) } : {}),
      ...(entrada.estado ? { estado: entrada.estado } : {}),
      creadoEn,
      ...(metadatos && Object.keys(metadatos).length > 0 ? { metadatos } : {}),
      sha256Previo: ultimo ? ultimo.sha256 : GENESIS_HILO_SHA256,
    };
    const mensaje: MensajeHilo = { ...sinSha, sha256: huellaMensajeHilo(sinSha) };

    anexarLineaJsonlSegura0600(
      this.archivoHilo(proyectoId, hiloId),
      JSON.stringify(mensaje),
      this.maxBytesHiloJsonl,
    );

    const hilosAct = proj.hilos.map((h, i) =>
      i === idxHilo ? { ...h, mensajes: seq, actualizadoEn: creadoEn } : h,
    );
    this.persistirProyecto({ ...proj, hilos: hilosAct, actualizadoEn: creadoEn });
    return mensaje;
  }

  /** Lee y verifica la cadena SHA-256 completa de un hilo JSONL. */
  leerHilo(proyectoId: string, hiloId: string): MensajeHilo[] {
    const ruta = this.archivoHilo(proyectoId, hiloId);
    const texto = leerArchivoSeguroUtf8(ruta, this.maxBytesHiloJsonl);
    if (texto.trim().length === 0) return [];
    const lineas = texto.split("\n").filter((l) => l.trim().length > 0);
    const mensajes: MensajeHilo[] = [];
    for (let i = 0; i < lineas.length; i++) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(lineas[i]!);
      } catch {
        throw new ErrorProyectoUniversal(`línea ${i + 1} corrupta en hilo ${hiloId}`, "INTEGRIDAD_INVALIDA");
      }
      if (!parsed || typeof parsed !== "object" || contieneClavePrototipo(parsed)) {
        throw new ErrorProyectoUniversal(`línea ${i + 1} en hilo ${hiloId} contiene claves prohibidas`, "INTEGRIDAD_INVALIDA");
      }
      mensajes.push(sanearValorSinPrototiposEspacio(parsed, false) as MensajeHilo);
    }
    const errores = validarCadenaMensajesHilo(mensajes);
    if (errores.length > 0) {
      throw new ErrorProyectoUniversal(`integridad de hilo ${hiloId} rota: ${errores[0]}`, "INTEGRIDAD_INVALIDA");
    }
    return mensajes;
  }

  /**
   * Bifurca un hilo a partir de `desdeMensajeId` creando una rama JSONL independiente
   * con cadena SHA-256 propia y trazabilidad explícita hacia el hilo y mensaje de origen.
   */
  bifurcarHilo(
    proyectoId: string,
    hiloOrigenId: string,
    opciones: { readonly desdeMensajeId: string; readonly nuevoHiloId?: string; readonly titulo?: string },
  ): { readonly hilo: ResumenHiloProyecto; readonly mensajes: readonly MensajeHilo[] } {
    const proj = this.obtenerProyecto(proyectoId);
    const origen = proj.hilos.find((h) => h.id === hiloOrigenId);
    if (!origen) {
      throw new ErrorProyectoUniversal(`hilo origen ${hiloOrigenId} no encontrado`, "NO_ENCONTRADO");
    }
    const mensajesOrigen = this.leerHilo(proyectoId, hiloOrigenId);
    const idxCorte = mensajesOrigen.findIndex((m) => m.id === opciones.desdeMensajeId);
    if (idxCorte < 0) {
      throw new ErrorProyectoUniversal(
        `mensaje ${opciones.desdeMensajeId} no existe en hilo ${hiloOrigenId}`,
        "NO_ENCONTRADO",
      );
    }
    if (proj.hilos.length >= MAX_HILOS) {
      throw new ErrorProyectoUniversal(`límite de ${MAX_HILOS} hilos alcanzado`, "LIMITE_TAMANO");
    }

    const nuevoId = validarIdSeguro(
      opciones.nuevoHiloId ?? `${hiloOrigenId}-rama-${randomBytes(3).toString("hex")}`,
      RE_ID_HILO,
      "nuevoHiloId",
    );
    if (proj.hilos.some((h) => h.id === nuevoId) || existsSync(this.archivoHilo(proyectoId, nuevoId))) {
      throw new ErrorProyectoUniversal(`el hilo ${nuevoId} ya existe`, "YA_EXISTE");
    }

    const prefijo = mensajesOrigen.slice(0, idxCorte + 1);
    const reencadenados: MensajeHilo[] = [];
    let prevSha = GENESIS_HILO_SHA256;
    for (let i = 0; i < prefijo.length; i++) {
      const m = prefijo[i]!;
      const { sha256: _ign, ...resto } = m;
      const sinSha: Omit<MensajeHilo, "sha256"> = {
        ...resto,
        seq: i + 1,
        sha256Previo: prevSha,
      };
      const sha256 = huellaMensajeHilo(sinSha);
      reencadenados.push({ ...sinSha, sha256 });
      prevSha = sha256;
    }

    const jsonl = reencadenados.map((m) => JSON.stringify(m)).join("\n") + (reencadenados.length > 0 ? "\n" : "");
    escribirArchivoAtomico0600(this.archivoHilo(proyectoId, nuevoId), jsonl, this.maxBytesHiloJsonl);

    const ahora = new Date().toISOString();
    const resumen: ResumenHiloProyecto = {
      id: nuevoId,
      titulo: redactarSecretosTextoEspacio(quitarControles(opciones.titulo ?? `Rama de ${origen.titulo}`, false)).slice(0, 160),
      creadoEn: ahora,
      actualizadoEn: ahora,
      mensajes: reencadenados.length,
      bifurcacionDe: { hiloId: hiloOrigenId, mensajeId: opciones.desdeMensajeId },
    };
    this.persistirProyecto({
      ...proj,
      hilos: [...proj.hilos, resumen],
      actualizadoEn: ahora,
    });
    return { hilo: resumen, mensajes: reencadenados };
  }

  /** Busca de forma determinista y sin ReDoS en los hilos de un proyecto (o en todos si `proyectoId` es omitido). */
  buscarEnConversaciones(
    consulta: string,
    opciones: { readonly proyectoId?: string; readonly hiloId?: string; readonly limite?: number } = {},
  ): CoincidenciaBusquedaHilo[] {
    const terminos = tokenizarBusqueda(consulta);
    if (terminos.length === 0) return [];
    const limite = Math.min(100, Math.max(1, Math.floor(opciones.limite ?? 20)));
    const proyectos = opciones.proyectoId ? [this.obtenerProyecto(opciones.proyectoId)] : this.listarProyectos();
    const coincidencias: CoincidenciaBusquedaHilo[] = [];

    for (const proj of proyectos) {
      const hilos = opciones.hiloId ? proj.hilos.filter((h) => h.id === opciones.hiloId) : proj.hilos;
      for (const h of hilos) {
        const mensajes = this.leerHilo(proj.id, h.id);
        for (const m of mensajes) {
          const norm = normalizarBusqueda(m.contenido);
          let encontrados = 0;
          let ocurrencias = 0;
          let primeraPos = -1;
          for (const t of terminos) {
            const pos = norm.indexOf(t);
            if (pos >= 0) {
              encontrados++;
              if (primeraPos < 0 || pos < primeraPos) primeraPos = pos;
              let cursor = pos;
              while (cursor >= 0 && ocurrencias < 50) {
                ocurrencias++;
                cursor = norm.indexOf(t, cursor + t.length);
              }
            }
          }
          if (encontrados === 0) continue;
          const cobertura = encontrados / terminos.length;
          const puntuacion = Number((cobertura * 10 + Math.min(ocurrencias, 10) * 0.25).toFixed(4));
          const inicio = Math.max(0, primeraPos - 40);
          const extracto = m.contenido.slice(inicio, inicio + 180).replace(/\s+/g, " ").trim();
          coincidencias.push({
            proyectoId: proj.id,
            hiloId: h.id,
            mensajeId: m.id,
            seq: m.seq,
            rol: m.rol,
            extracto,
            puntuacion,
          });
        }
      }
    }

    return coincidencias
      .sort((a, b) => b.puntuacion - a.puntuacion || a.proyectoId.localeCompare(b.proyectoId) || a.hiloId.localeCompare(b.hiloId) || a.seq - b.seq)
      .slice(0, limite);
  }

  /**
   * Exporta un proyecto completo (metadatos, instrucciones, adjuntos, recibos y todos los hilos JSONL)
   * en un paquete JSON portátil sellado con SHA-256 canónico (cero cautiverio).
   */
  exportarProyecto(proyectoId: string, rutaDestino?: string): PaqueteProyectoPortatil {
    const proyecto = this.obtenerProyecto(proyectoId);
    const hilos: Record<string, readonly MensajeHilo[]> = {};
    for (const h of proyecto.hilos) {
      hilos[h.id] = this.leerHilo(proyecto.id, h.id);
    }
    const sinSello: PaqueteProyectoSinSello = {
      formato: FORMATO_PAQUETE_PROYECTO,
      exportadoEn: new Date().toISOString(),
      proyecto,
      hilos,
    };
    const paquete: PaqueteProyectoPortatil = {
      ...sinSello,
      sello: {
        algoritmo: "sha256",
        valor: calcularSha256Hex(jsonCanonico(sinSello)),
      },
    };

    if (rutaDestino !== undefined) {
      const vr = validarRutaSeguraEspacio(rutaDestino, { home: this.home, exigirSinSymlinks: true });
      if (!vr.ok) {
        throw new ErrorProyectoUniversal(`rutaDestino de exportación prohibida: ${vr.motivo}`, "RUTA_PROHIBIDA");
      }
      escribirArchivoAtomico0600(vr.rutaReal, JSON.stringify(paquete, null, 2), this.maxBytesPaquete);
    }
    return paquete;
  }

  /**
   * Importa un paquete portátil verificando obligatoriamente su sello SHA-256 (`timingSafeEqual`),
   * ausencia de prototype pollution, integridad de hilos y seguridad local de todas sus rutas.
   */
  importarProyecto(
    paqueteORuta: PaqueteProyectoPortatil | string,
    opciones: { readonly nuevoId?: string; readonly sobrescribir?: boolean } = {},
  ): ProyectoUniversal {
    let bruto: unknown;
    if (typeof paqueteORuta === "string") {
      const vr = validarRutaSeguraEspacio(paqueteORuta, { home: this.home, exigirSinSymlinks: true });
      if (!vr.ok) {
        throw new ErrorProyectoUniversal(`ruta de importación prohibida: ${vr.motivo}`, "RUTA_PROHIBIDA");
      }
      const texto = leerArchivoSeguroUtf8(vr.rutaReal, this.maxBytesPaquete);
      try {
        bruto = JSON.parse(texto);
      } catch {
        throw new ErrorProyectoUniversal("JSON de paquete portátil corrupto", "INTEGRIDAD_INVALIDA");
      }
    } else {
      bruto = paqueteORuta;
    }

    const verif = verificarPaqueteProyecto(bruto, this.opcionesRuta());
    if (!verif.valido) {
      throw new ErrorProyectoUniversal(
        `paquete portátil rechazado: ${verif.errores.join("; ")}`,
        "INTEGRIDAD_INVALIDA",
      );
    }

    const paquete = sanearValorSinPrototiposEspacio(bruto, false) as PaqueteProyectoPortatil;
    const idFinal =
      opciones.nuevoId !== undefined
        ? validarIdSeguro(opciones.nuevoId, RE_ID_PROYECTO, "nuevoId")
        : paquete.proyecto.id;

    if (!opciones.sobrescribir && existsSync(this.archivoProyecto(idFinal))) {
      throw new ErrorProyectoUniversal(`el proyecto ${idFinal} ya existe (usa sobrescribir o nuevoId)`, "YA_EXISTE");
    }

    const proyectoFinal: ProyectoUniversal = {
      ...paquete.proyecto,
      id: idFinal,
      nombre: redactarSecretosTextoEspacio(quitarControles(paquete.proyecto.nombre, false)).slice(0, 120).trim(),
      descripcion: redactarSecretosTextoEspacio(quitarControles(paquete.proyecto.descripcion, true)).slice(0, 2000),
      instruccionesSistema: redactarSecretosTextoEspacio(quitarControles(paquete.proyecto.instruccionesSistema, true)),
      namespaceMemoria:
        opciones.nuevoId !== undefined ? `proyecto:${idFinal}` : paquete.proyecto.namespaceMemoria,
      oficioActivo: validarOficio(paquete.proyecto.oficioActivo, paquete.proyecto.dominio),
      carpetasPermitidas: this.validarCarpetas(paquete.proyecto.carpetasPermitidas),
      adjuntos: this.validarAdjuntos(paquete.proyecto.adjuntos),
      etiquetas: [
        ...new Set(
          (paquete.proyecto.etiquetas ?? [])
            .map((e) => redactarSecretosTextoEspacio(quitarControles(String(e), false)).slice(0, 48).trim())
            .filter((e) => e.length > 0),
        ),
      ].slice(0, 32),
      actualizadoEn: new Date().toISOString(),
    };

    if (opciones.sobrescribir && existsSync(this.dirProyecto(idFinal))) {
      this.eliminarProyecto(idFinal);
    }

    this.persistirProyecto(proyectoFinal);
    for (const [hiloId, mensajes] of Object.entries(paquete.hilos)) {
      const jsonl = mensajes.map((m) => JSON.stringify(m)).join("\n") + (mensajes.length > 0 ? "\n" : "");
      escribirArchivoAtomico0600(this.archivoHilo(idFinal, hiloId), jsonl, this.maxBytesHiloJsonl);
    }
    return proyectoFinal;
  }
}

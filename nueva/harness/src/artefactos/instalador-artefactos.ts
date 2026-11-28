// Gestor de Artefactos Versionados e Instalador de Aplicaciones Locales de Esme:
//  - Soporta artefactos tipados (`documento`, `tabla`, `codigo`, `panel-a2ui`, `app-interactiva`, `presentacion`)
//    con historial inmutable de versiones, diff exacto y rollback en 1 clic.
//  - `empaquetarArtefactoComoAppLocal`: genera un paquete de app local instalable (HTML/A2UI autocontenido con CSP
//    hermética `default-src 'none'; script-src 'none'`, 0 red externa, 0 `eval`, anti-XSS y anti-comentario HTML,
//    manifiesto PWA `manifest.webmanifest`, lanzador `.desktop` seguro sin inyección de comandos en `Exec=`),
//    verificación obligatoria con `GuardiaSuministro` SHA-256, lista explícita de permisos y desinstalación sin residuos.
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";
import { validarSuperficieA2UI, type SuperficieA2UI } from "../ensayo/catalogo-a2ui.js";
import { GuardiaSuministro, type PinSkill } from "../remoto/guardia-suministro.js";

export const TIPOS_ARTEFACTO = [
  "documento",
  "tabla",
  "codigo",
  "panel-a2ui",
  "app-interactiva",
  "presentacion",
] as const;

export type TipoArtefacto = (typeof TIPOS_ARTEFACTO)[number];

/** CSP hermética para aplicaciones locales instaladas: 0 scripts, 0 red externa, 0 eval, 0 frames/objetos. */
export const CSP_APP_LOCAL_ARTEFACTO =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

export type PermisosArtefacto = {
  /** Las aplicaciones locales de artefactos tienen la red externa siempre desactivada. */
  readonly redExterna: false;
  /** Jamás pueden ejecutar comandos de sistema. */
  readonly ejecutarComandos: false;
  /** Rutas relativas declaradas (sin traversal ni dotfiles sensibles) que el artefacto referencia. */
  readonly lecturaArchivos: readonly string[];
  /** Rutas relativas de escritura declaradas (vacío por defecto). */
  readonly escrituraArchivos: readonly string[];
  /** Si solicita almacenamiento local acotado en el visor. */
  readonly almacenamientoLocal: boolean;
};

export type VersionArtefacto = {
  readonly version: number;
  readonly creadoEn: string;
  readonly titulo: string;
  readonly descripcion: string;
  readonly tipo: TipoArtefacto;
  readonly contenido: string;
  readonly permisos: PermisosArtefacto;
  readonly notaCambio?: string;
  readonly origenRollback?: number;
  readonly sha256Contenido: string;
  readonly sha256Version: string;
};

export type ArtefactoVersionado = {
  readonly id: string;
  readonly tipo: TipoArtefacto;
  readonly versionActual: number;
  readonly versiones: readonly VersionArtefacto[];
};

export type LineaDiffArtefacto = {
  readonly tipo: "contexto" | "anadida" | "eliminada";
  readonly lineaAnterior: number | null;
  readonly lineaNueva: number | null;
  readonly texto: string;
};

export type DiffVersionesArtefacto = {
  readonly id: string;
  readonly versionA: number;
  readonly versionB: number;
  readonly sinCambios: boolean;
  readonly lineasAnadidas: number;
  readonly lineasEliminadas: number;
  readonly lineas: readonly LineaDiffArtefacto[];
  readonly textoUnificado: string;
};

export type OpcionesCrearArtefacto = {
  readonly id: string;
  readonly tipo: TipoArtefacto;
  readonly titulo: string;
  readonly descripcion?: string;
  readonly contenido: string;
  readonly permisos?: Partial<PermisosArtefacto>;
  readonly notaCambio?: string;
};

export type OpcionesActualizarArtefacto = {
  readonly titulo?: string;
  readonly descripcion?: string;
  readonly contenido: string;
  readonly permisos?: Partial<PermisosArtefacto>;
  readonly notaCambio?: string;
};

export type OpcionesEmpaquetarAppLocal = {
  readonly artefacto: VersionArtefacto & { readonly id: string };
  /** Directorio raíz donde se instalará el subdirectorio `<id>/` de la aplicación local. */
  readonly carpetaRaizApps: string;
  /** `GuardiaSuministro` obligatorio para fijar/verificar la huella SHA-256 de la app (incluyendo HTML, manifest y `.desktop`). */
  readonly guardiaSuministro: GuardiaSuministro;
  /** Si es `true`, exige que el artefacto ya estuviera aprobado previamente en `guardiaSuministro` con la misma huella. */
  readonly exigirAprobacionPrevia?: boolean;
  /** Binario lanzador absoluto de lista blanca para `Exec=` en `.desktop` (por defecto `/usr/bin/xdg-open`). */
  readonly visorBinario?: string;
  /** Reloj determinista opcional para pruebas. */
  readonly ahoraIso?: () => string;
};

export type SelloAppLocal = {
  readonly version: 1;
  readonly id: string;
  readonly versionArtefacto: number;
  readonly tipo: TipoArtefacto;
  readonly empaquetadoEn: string;
  readonly csp: string;
  readonly permisos: PermisosArtefacto;
  readonly sha256ContenidoArtefacto: string;
  readonly nombrePinGuardia: string;
  readonly sha256Guardia: string;
  readonly archivosSha256: Readonly<Record<string, string>>;
  readonly selloSha256: string;
};

export type PaqueteAppLocalInstalado = {
  readonly id: string;
  readonly versionArtefacto: number;
  readonly carpetaRaizApps: string;
  readonly carpetaApp: string;
  readonly rutaHtml: string;
  readonly rutaManifestPwa: string;
  readonly rutaDesktop: string;
  readonly rutaSello: string;
  readonly csp: string;
  readonly permisos: PermisosArtefacto;
  readonly pinGuardia: PinSkill;
  readonly sello: SelloAppLocal;
};

export type ResultadoVerificacionAppLocal = {
  readonly valida: boolean;
  readonly errores: readonly string[];
  readonly sello?: SelloAppLocal;
};

const ID_ARTEFACTO_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const MAX_BYTES_CONTENIDO_ARTEFACTO = 2 * 1024 * 1024;
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const VISORES_PERMITIDOS_DESKTOP = new Set([
  "/usr/bin/xdg-open",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/firefox",
]);

const PREFIJOS_SISTEMA_PROHIBIDOS = [
  "/etc",
  "/bin",
  "/sbin",
  "/usr",
  "/lib",
  "/lib64",
  "/proc",
  "/sys",
  "/dev",
  "/boot",
  "/root",
] as const;

function esRutaRaizProhibida(rutaAbs: string): boolean {
  const normRuta = path.resolve(rutaAbs);
  if (normRuta === "/") return true;
  const home = path.resolve(homedir());
  if (normRuta === home) return true;
  for (const pref of PREFIJOS_SISTEMA_PROHIBIDOS) {
    if (normRuta === pref || normRuta.startsWith(`${pref}${path.sep}`)) return true;
  }
  const sensiblesHome = [
    path.join(home, ".ssh"),
    path.join(home, ".claude"),
    path.join(home, ".gnupg"),
    path.join(home, ".aws"),
    path.join(home, ".config", "Esme", "mente"),
  ];
  for (const s of sensiblesHome) {
    if (normRuta === s || normRuta.startsWith(`${s}${path.sep}`)) return true;
  }
  if (normRuta.split(path.sep).includes("mente_v2")) return true;
  return false;
}

/** Recorre todos los ancestros existentes desde `/` hasta `rutaAbs` y rechaza cualquier enlace simbólico. */
async function verificarSinSymlinksEnAncestros(rutaAbs: string): Promise<void> {
  const resuelta = path.resolve(rutaAbs);
  const { root } = path.parse(resuelta);
  const resto = resuelta.slice(root.length);
  const segmentos = resto.split(path.sep).filter(Boolean);
  let actual = root;
  for (const seg of segmentos) {
    actual = path.join(actual, seg);
    const st = await lstat(actual).catch(() => null);
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error(`enlace simbólico prohibido en ruta o ancestro: ${actual}`);
    }
  }
}

function sha256(texto: string | Buffer): string {
  return createHash("sha256").update(texto).digest("hex");
}

function auditarSinPrototipo(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): void {
  if (prof > 64) throw new Error("profundidad JSON excesiva en artefacto");
  if (valor === null || typeof valor !== "object") return;
  if (vistos.has(valor)) throw new Error("ciclo detectado en estructura de artefacto");
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      for (const x of valor) auditarSinPrototipo(x, vistos, prof + 1);
      return;
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error("prototipo no estándar prohibido en artefacto");
    }
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        throw new Error(`clave de prototipo prohibida en artefacto: ${k}`);
      }
      auditarSinPrototipo((valor as Record<string, unknown>)[k], vistos, prof + 1);
    }
  } finally {
    vistos.delete(valor);
  }
}

export function validarIdArtefacto(id: string): string {
  if (typeof id !== "string" || !ID_ARTEFACTO_RE.test(id) || CLAVES_PROTOTIPO_PROHIBIDAS.has(id) || id.includes("..")) {
    throw new Error(`id de artefacto inválido (use [a-z0-9][a-z0-9._-]{0,63} sin '..'): ${String(id)}`);
  }
  return id;
}

function validarRutaPermisoArtefacto(ruta: string): string {
  const s = ruta.trim();
  if (!s || s.includes("\0") || s.includes("\\") || s.startsWith("/") || /^[A-Za-z]:/.test(s)) {
    throw new Error(`ruta de permiso inválida en artefacto: ${ruta}`);
  }
  const segs = s.split("/");
  for (const seg of segs) {
    if (seg === ".." || seg === "" || seg.startsWith(".")) {
      throw new Error(`segmento de ruta prohibido en permisos de artefacto (traversal/dotfile): ${ruta}`);
    }
  }
  return path.posix.normalize(s);
}

/** Valida y normaliza la declaración de permisos de un artefacto (fail-closed: 0 red externa, 0 comandos). */
export function normalizarPermisosArtefacto(parcial?: Partial<PermisosArtefacto>): PermisosArtefacto {
  if (parcial !== undefined) auditarSinPrototipo(parcial);
  const raw = (parcial ?? {}) as Record<string, unknown>;
  if (raw["redExterna"] !== undefined && raw["redExterna"] !== false) {
    throw new Error("permiso `redExterna: true` prohibido en aplicaciones locales de artefactos (0 red externa)");
  }
  if (raw["ejecutarComandos"] !== undefined && raw["ejecutarComandos"] !== false) {
    throw new Error("permiso `ejecutarComandos: true` prohibido en aplicaciones locales de artefactos");
  }
  const lecturaRaw = raw["lecturaArchivos"];
  const escrituraRaw = raw["escrituraArchivos"];
  const lecturaArchivos = Array.isArray(lecturaRaw)
    ? [...new Set(lecturaRaw.map((x) => {
        if (typeof x !== "string") throw new Error("lecturaArchivos debe contener cadenas");
        return validarRutaPermisoArtefacto(x);
      }))].sort(cmpUtf16)
    : [];
  const escrituraArchivos = Array.isArray(escrituraRaw)
    ? [...new Set(escrituraRaw.map((x) => {
        if (typeof x !== "string") throw new Error("escrituraArchivos debe contener cadenas");
        return validarRutaPermisoArtefacto(x);
      }))].sort(cmpUtf16)
    : [];
  const almacenamientoLocal = raw["almacenamientoLocal"] === true;
  return {
    redExterna: false,
    ejecutarComandos: false,
    lecturaArchivos,
    escrituraArchivos,
    almacenamientoLocal,
  };
}

/** Escape HTML estricto (anti-XSS y anti-ruptura de comentarios/atributos). */
export function escaparHtmlEstricto(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const REGLAS_BLOQUEO_HTML_APP: readonly { readonly rx: RegExp; readonly motivo: string }[] = [
  { rx: /<\s*\/?\s*script\b/i, motivo: "etiqueta <script> prohibida" },
  { rx: /<!--|-->/g, motivo: "comentario HTML (<!-- / -->) prohibido por riesgo de ruptura de contexto" },
  { rx: /<\s*\/?\s*(?:iframe|object|embed|applet|base|meta|link|form|svg|math)\b/i, motivo: "etiqueta HTML activa/embebida prohibida" },
  { rx: /\bon[a-z]{2,32}\s*=/i, motivo: "manejador de eventos inline (on*=) prohibido" },
  { rx: /\b(?:javascript|vbscript|file)\s*:/i, motivo: "esquema de URI peligroso prohibido" },
  { rx: /\bdata\s*:\s*(?!image\/(?:png|jpeg|webp|gif);base64,|font\/)/i, motivo: "esquema data: activo o no permitido prohibido" },
  { rx: /\b(?:https?|wss?)\s*:\/\/|(?:src|href)\s*=\s*["']?\s*\/\//i, motivo: "recurso o URL de red externa prohibido (0 red externa)" },
  { rx: /\b(?:eval|Function)\s*\(|document\.(?:write|cookie|domain)|innerHTML|outerHTML|insertAdjacentHTML|fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/i, motivo: "ejecución dinámica (eval/DOM/red) prohibida" },
  { rx: /@import\b|expression\s*\(|url\s*\(\s*["']?\s*(?:https?:|\/\/|javascript:|data:text\/html)/i, motivo: "directiva CSS externa o dinámica prohibida" },
  { rx: /animation[^;{}]*\binfinite\b|animation-iteration-count\s*:\s*infinite/i, motivo: "animación infinita en reposo prohibida" },
];

/** Audita la seguridad del contenido según el tipo de artefacto (fail-closed contra XSS, comentarios HTML, eval y red externa). */
export function auditarSeguridadArtefacto(tipo: TipoArtefacto, contenido: string): {
  readonly seguro: boolean;
  readonly motivos: readonly string[];
} {
  const motivos: string[] = [];
  if (typeof contenido !== "string") {
    return { seguro: false, motivos: ["contenido debe ser una cadena"] };
  }
  if (Buffer.byteLength(contenido, "utf8") > MAX_BYTES_CONTENIDO_ARTEFACTO) {
    motivos.push(`contenido excede el límite seguro (${MAX_BYTES_CONTENIDO_ARTEFACTO} bytes)`);
  }
  if (contenido.includes("\0")) {
    motivos.push("contenido contiene byte nulo (\\0)");
  }

  if (tipo === "panel-a2ui") {
    try {
      const parsed = JSON.parse(contenido) as unknown;
      auditarSinPrototipo(parsed);
      const val = validarSuperficieA2UI(parsed);
      if (!val.ok) {
        motivos.push(`superficie A2UI inválida: ${val.errores.slice(0, 4).join("; ")}`);
      }
    } catch (err) {
      motivos.push(`panel-a2ui JSON inválido: ${(err as Error).message}`);
    }
  } else if (tipo === "app-interactiva") {
    for (const { rx, motivo } of REGLAS_BLOQUEO_HTML_APP) {
      rx.lastIndex = 0;
      if (rx.test(contenido)) motivos.push(motivo);
    }
  } else if (tipo === "tabla") {
    const t = contenido.trim();
    if (t.startsWith("[") || t.startsWith("{")) {
      try {
        const parsed = JSON.parse(t) as unknown;
        auditarSinPrototipo(parsed);
      } catch (err) {
        motivos.push(`tabla JSON inválida: ${(err as Error).message}`);
      }
    }
  }

  return { seguro: motivos.length === 0, motivos };
}

function validarTextoMetadatoSeguro(valor: string, campo: string, maxLen = 200): string {
  const s = valor.trim();
  if (!s) throw new Error(`${campo} no puede estar vacío`);
  if (s.length > maxLen) throw new Error(`${campo} excede ${maxLen} caracteres`);
  if (/[\x00-\x1f\x7f\u0085\u2028\u2029]/.test(s)) {
    throw new Error(`${campo} contiene caracteres de control o saltos de línea prohibidos`);
  }
  if (/<!--|-->|<\s*\/?\s*script\b/i.test(s)) {
    throw new Error(`${campo} contiene secuencias HTML peligrosas`);
  }
  return s;
}

/** Valida que un texto para archivo FreeDesktop `.desktop` no pueda inyectar claves INI, comandos ni códigos de campo `%`. */
function validarCampoDesktopSeguro(valor: string, campo: string): string {
  const s = validarTextoMetadatoSeguro(valor, campo, 160);
  if (/[`$;&|<>'"\\*?~#%\[\]=]/.test(s)) {
    throw new Error(`campo .desktop «${campo}» contiene metacaracteres de shell, INI o códigos de campo prohibidos: ${s}`);
  }
  return s;
}

/** Calcula diff determinista línea a línea entre dos textos (LCS acotado). */
export function calcularDiffLineas(textoA: string, textoB: string): {
  readonly sinCambios: boolean;
  readonly lineasAnadidas: number;
  readonly lineasEliminadas: number;
  readonly lineas: readonly LineaDiffArtefacto[];
  readonly textoUnificado: string;
} {
  if (textoA === textoB) {
    const ls = textoA === "" ? [] : textoA.replace(/\r\n/g, "\n").split("\n");
    return {
      sinCambios: true,
      lineasAnadidas: 0,
      lineasEliminadas: 0,
      lineas: ls.map((texto, idx) => ({ tipo: "contexto", lineaAnterior: idx + 1, lineaNueva: idx + 1, texto })),
      textoUnificado: "",
    };
  }
  const a = textoA === "" ? [] : textoA.replace(/\r\n/g, "\n").split("\n");
  const b = textoB === "" ? [] : textoB.replace(/\r\n/g, "\n").split("\n");
  const n = a.length;
  const m = b.length;

  const lineas: LineaDiffArtefacto[] = [];
  if (n * m <= 250_000) {
    // LCS exacto
    const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      const fila = dp[i]!;
      const sig = dp[i + 1]!;
      for (let j = m - 1; j >= 0; j--) {
        fila[j] = a[i] === b[j] ? sig[j + 1]! + 1 : Math.max(sig[j]!, fila[j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        lineas.push({ tipo: "contexto", lineaAnterior: i + 1, lineaNueva: j + 1, texto: a[i]! });
        i++;
        j++;
      } else if (j < m && (i === n || dp[i]![j + 1]! >= dp[i + 1]![j]!)) {
        lineas.push({ tipo: "anadida", lineaAnterior: null, lineaNueva: j + 1, texto: b[j]! });
        j++;
      } else {
        lineas.push({ tipo: "eliminada", lineaAnterior: i + 1, lineaNueva: null, texto: a[i]! });
        i++;
      }
    }
  } else {
    // Respaldo lineal para archivos muy grandes
    const maxL = Math.max(n, m);
    for (let i = 0; i < maxL; i++) {
      if (i < n && i < m && a[i] === b[i]) {
        lineas.push({ tipo: "contexto", lineaAnterior: i + 1, lineaNueva: i + 1, texto: a[i]! });
      } else {
        if (i < n) lineas.push({ tipo: "eliminada", lineaAnterior: i + 1, lineaNueva: null, texto: a[i]! });
        if (i < m) lineas.push({ tipo: "anadida", lineaAnterior: null, lineaNueva: i + 1, texto: b[i]! });
      }
    }
  }

  let lineasAnadidas = 0;
  let lineasEliminadas = 0;
  const textoOut: string[] = [];
  for (const l of lineas) {
    if (l.tipo === "anadida") {
      lineasAnadidas++;
      textoOut.push(`+${l.texto}`);
    } else if (l.tipo === "eliminada") {
      lineasEliminadas++;
      textoOut.push(`-${l.texto}`);
    } else {
      textoOut.push(` ${l.texto}`);
    }
  }
  return {
    sinCambios: lineasAnadidas === 0 && lineasEliminadas === 0,
    lineasAnadidas,
    lineasEliminadas,
    lineas,
    textoUnificado: textoOut.join("\n"),
  };
}

/**
 * Gestor en memoria de artefactos versionados con auditoría de seguridad, diff y rollback en 1 clic.
 */
export class GestorArtefactos {
  private readonly store = new Map<string, { tipo: TipoArtefacto; versiones: VersionArtefacto[] }>();
  private readonly ahoraIso: () => string;

  constructor(opciones: { readonly ahoraIso?: () => string } = {}) {
    this.ahoraIso = opciones.ahoraIso ?? (() => new Date().toISOString());
  }

  crearArtefacto(o: OpcionesCrearArtefacto): VersionArtefacto & { readonly id: string } {
    const id = validarIdArtefacto(o.id);
    if (this.store.has(id)) throw new Error(`ya existe un artefacto con id «${id}»`);
    if (!TIPOS_ARTEFACTO.includes(o.tipo)) throw new Error(`tipo de artefacto inválido: ${String(o.tipo)}`);
    const titulo = validarTextoMetadatoSeguro(o.titulo, "titulo");
    const descripcion = o.descripcion ? validarTextoMetadatoSeguro(o.descripcion, "descripcion", 400) : titulo;
    const permisos = normalizarPermisosArtefacto(o.permisos);
    const audit = auditarSeguridadArtefacto(o.tipo, o.contenido);
    if (!audit.seguro) {
      throw new Error(`artefacto «${id}» rechazado por seguridad: ${audit.motivos.join("; ")}`);
    }

    const creadoEn = this.ahoraIso();
    const sha256Contenido = sha256(o.contenido);
    const baseVer = {
      version: 1,
      creadoEn,
      titulo,
      descripcion,
      tipo: o.tipo,
      contenido: o.contenido,
      permisos,
      ...(o.notaCambio ? { notaCambio: validarTextoMetadatoSeguro(o.notaCambio, "notaCambio", 200) } : {}),
      sha256Contenido,
    };
    const ver: VersionArtefacto = {
      ...baseVer,
      sha256Version: sha256(jsonCanonico({ id, ...baseVer })),
    };
    this.store.set(id, { tipo: o.tipo, versiones: [ver] });
    return { id, ...ver };
  }

  actualizarArtefacto(id: string, o: OpcionesActualizarArtefacto): VersionArtefacto & { readonly id: string } {
    const idLimpio = validarIdArtefacto(id);
    const reg = this.store.get(idLimpio);
    if (!reg) throw new Error(`artefacto no encontrado: ${idLimpio}`);
    const prev = reg.versiones.at(-1)!;
    const titulo = o.titulo !== undefined ? validarTextoMetadatoSeguro(o.titulo, "titulo") : prev.titulo;
    const descripcion = o.descripcion !== undefined ? validarTextoMetadatoSeguro(o.descripcion, "descripcion", 400) : prev.descripcion;
    const permisos = o.permisos !== undefined ? normalizarPermisosArtefacto(o.permisos) : prev.permisos;
    const audit = auditarSeguridadArtefacto(reg.tipo, o.contenido);
    if (!audit.seguro) {
      throw new Error(`actualización de artefacto «${idLimpio}» rechazada por seguridad: ${audit.motivos.join("; ")}`);
    }

    const creadoEn = this.ahoraIso();
    const sha256Contenido = sha256(o.contenido);
    const baseVer = {
      version: prev.version + 1,
      creadoEn,
      titulo,
      descripcion,
      tipo: reg.tipo,
      contenido: o.contenido,
      permisos,
      ...(o.notaCambio ? { notaCambio: validarTextoMetadatoSeguro(o.notaCambio, "notaCambio", 200) } : {}),
      sha256Contenido,
    };
    const ver: VersionArtefacto = {
      ...baseVer,
      sha256Version: sha256(jsonCanonico({ id: idLimpio, prevSha: prev.sha256Version, ...baseVer })),
    };
    reg.versiones.push(ver);
    return { id: idLimpio, ...ver };
  }

  /** Rollback en 1 clic: restaura una versión histórica como una nueva versión inmutable preservando trazabilidad completa. */
  rollbackArtefacto(id: string, versionDestino: number, notaCambio?: string): VersionArtefacto & { readonly id: string } {
    const idLimpio = validarIdArtefacto(id);
    const reg = this.store.get(idLimpio);
    if (!reg) throw new Error(`artefacto no encontrado: ${idLimpio}`);
    const destino = reg.versiones.find((v) => v.version === versionDestino);
    if (!destino) throw new Error(`versión ${versionDestino} no existe en artefacto «${idLimpio}»`);
    const prev = reg.versiones.at(-1)!;
    const creadoEn = this.ahoraIso();
    const nota = notaCambio
      ? validarTextoMetadatoSeguro(notaCambio, "notaCambio", 200)
      : `Rollback en 1 clic a la versión ${versionDestino}`;
    const baseVer = {
      version: prev.version + 1,
      creadoEn,
      titulo: destino.titulo,
      descripcion: destino.descripcion,
      tipo: destino.tipo,
      contenido: destino.contenido,
      permisos: destino.permisos,
      notaCambio: nota,
      origenRollback: versionDestino,
      sha256Contenido: destino.sha256Contenido,
    };
    const ver: VersionArtefacto = {
      ...baseVer,
      sha256Version: sha256(jsonCanonico({ id: idLimpio, prevSha: prev.sha256Version, ...baseVer })),
    };
    reg.versiones.push(ver);
    return { id: idLimpio, ...ver };
  }

  obtenerArtefacto(id: string): ArtefactoVersionado | undefined {
    const reg = this.store.get(id);
    if (!reg) return undefined;
    return {
      id,
      tipo: reg.tipo,
      versionActual: reg.versiones.at(-1)!.version,
      versiones: [...reg.versiones],
    };
  }

  obtenerVersion(id: string, version?: number): (VersionArtefacto & { readonly id: string }) | undefined {
    const reg = this.store.get(id);
    if (!reg) return undefined;
    const v = version === undefined ? reg.versiones.at(-1) : reg.versiones.find((x) => x.version === version);
    return v ? { id, ...v } : undefined;
  }

  diffVersiones(id: string, versionA: number, versionB: number): DiffVersionesArtefacto {
    const va = this.obtenerVersion(id, versionA);
    const vb = this.obtenerVersion(id, versionB);
    if (!va || !vb) throw new Error(`no existen las versiones ${versionA} / ${versionB} del artefacto «${id}»`);
    const d = calcularDiffLineas(va.contenido, vb.contenido);
    return { id, versionA, versionB, ...d };
  }
}

// =====================================================================================================================
// Renderizado HTML autocontenido hermético (0 scripts, 0 red externa, anti-XSS, anti-comentario HTML)
// =====================================================================================================================

function renderizarCuerpoSeguroHtml(artefacto: VersionArtefacto & { readonly id: string }): string {
  if (artefacto.tipo === "codigo") {
    return `<section class="bloque"><h2>Código fuente</h2><pre class="codigo"><code>${escaparHtmlEstricto(artefacto.contenido)}</code></pre></section>`;
  }
  if (artefacto.tipo === "documento") {
    const parrafos = artefacto.contenido
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .filter((p) => p.trim().length > 0)
      .map((p) => `<p>${escaparHtmlEstricto(p).replace(/\n/g, "<br>")}</p>`)
      .join("\n");
    return `<article class="bloque documento">${parrafos || "<p>(vacío)</p>"}</article>`;
  }
  if (artefacto.tipo === "presentacion") {
    const diapositivas = artefacto.contenido
      .replace(/\r\n/g, "\n")
      .split(/\n---\n/)
      .map(
        (slide, idx) =>
          `<section class="diapositiva"><header class="num-diapositiva">Diapositiva ${idx + 1}</header><div class="cuerpo-diapositiva">${escaparHtmlEstricto(slide.trim()).replace(/\n/g, "<br>")}</div></section>`,
      )
      .join("\n");
    return `<div class="presentacion">${diapositivas}</div>`;
  }
  if (artefacto.tipo === "tabla") {
    const trimmed = artefacto.contenido.trim();
    if (trimmed.startsWith("[")) {
      const filas = JSON.parse(trimmed) as unknown;
      if (Array.isArray(filas) && filas.length > 0 && filas.every((f) => f && typeof f === "object" && !Array.isArray(f))) {
        const cols = [...new Set(filas.flatMap((f) => Object.keys(f as Record<string, unknown>)))].sort(cmpUtf16);
        const head = cols.map((c) => `<th>${escaparHtmlEstricto(c)}</th>`).join("");
        const body = filas
          .map((f) => {
            const rec = f as Record<string, unknown>;
            return `<tr>${cols.map((c) => `<td>${escaparHtmlEstricto(String(rec[c] ?? ""))}</td>`).join("")}</tr>`;
          })
          .join("\n");
        return `<section class="bloque"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
      }
    }
    const lineas = trimmed.split(/\r?\n/).filter((l) => l.length > 0);
    const rows = lineas
      .map((l, idx) => {
        const celdas = l.split(",").map((c) => (idx === 0 ? `<th>${escaparHtmlEstricto(c.trim())}</th>` : `<td>${escaparHtmlEstricto(c.trim())}</td>`));
        return `<tr>${celdas.join("")}</tr>`;
      })
      .join("\n");
    return `<section class="bloque"><table>${rows}</table></section>`;
  }
  if (artefacto.tipo === "panel-a2ui") {
    const sup = JSON.parse(artefacto.contenido) as SuperficieA2UI;
    const tarjetas = sup.componentes
      .map((c) => {
        const tituloComp = "titulo" in c && typeof c.titulo === "string" ? c.titulo : c.id;
        return `<section class="tarjeta-a2ui"><div class="etiqueta">${escaparHtmlEstricto(c.tipo)}</div><h3>${escaparHtmlEstricto(tituloComp)}</h3><pre class="codigo"><code>${escaparHtmlEstricto(JSON.stringify(c, null, 2))}</code></pre></section>`;
      })
      .join("\n");
    return `<div class="panel-a2ui">${tarjetas}</div>`;
  }
  // `app-interactiva`: contenido ya auditado (0 scripts, 0 comentarios HTML, 0 eventos on*, 0 URLs externas);
  // renderizado dentro de contenedor escapado en texto estructurado o secciones seguras sin JS.
  return `<section class="bloque app-interactiva"><pre class="codigo">${escaparHtmlEstricto(artefacto.contenido)}</pre></section>`;
}

/** Genera HTML autocontenido con CSP estricta, 0 red externa, 0 eval, 0 animaciones en reposo y 0 comentarios HTML. */
export function renderizarHtmlAppLocal(artefacto: VersionArtefacto & { readonly id: string }): string {
  const tituloEsc = escaparHtmlEstricto(artefacto.titulo);
  const descEsc = escaparHtmlEstricto(artefacto.descripcion);
  const cuerpo = renderizarCuerpoSeguroHtml(artefacto);
  const permisosTexto = [
    `Red externa: bloqueada`,
    `Ejecución de comandos: bloqueada`,
    `Lectura declarada: ${artefacto.permisos.lecturaArchivos.length > 0 ? artefacto.permisos.lecturaArchivos.join(", ") : "ninguna"}`,
    `Escritura declarada: ${artefacto.permisos.escrituraArchivos.length > 0 ? artefacto.permisos.escrituraArchivos.join(", ") : "ninguna"}`,
  ]
    .map((p) => `<li>${escaparHtmlEstricto(p)}</li>`)
    .join("");

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP_APP_LOCAL_ARTEFACTO}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${tituloEsc}</title>
<style>
:root { color-scheme: dark; --fondo: #070A10; --panel: #101622; --borde: #2A3548; --texto: #EEF3FA; --secundario: #A7B4C7; --acento: #FFB224; }
* { box-sizing: border-box; }
body { margin: 0; padding: 24px; background: var(--fondo); color: var(--texto); font-family: system-ui, -apple-system, sans-serif; line-height: 1.5; }
header.cabecera { border-bottom: 1px solid var(--borde); padding-bottom: 16px; margin-bottom: 20px; }
h1 { margin: 0 0 6px; font-size: 1.4rem; }
.meta { color: var(--secundario); font-size: 0.9rem; }
.bloque, .tarjeta-a2ui, .diapositiva { background: var(--panel); border: 1px solid var(--borde); border-radius: 8px; padding: 16px; margin-bottom: 16px; }
.etiqueta { color: var(--acento); font-size: 0.8rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
pre.codigo { overflow-x: auto; background: #0A0E16; border: 1px solid var(--borde); padding: 12px; border-radius: 6px; font-family: ui-monospace, monospace; font-size: 0.88rem; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--borde); }
th { color: var(--acento); }
details.permisos { margin-top: 20px; background: var(--panel); border: 1px solid var(--borde); border-radius: 8px; padding: 12px 16px; }
details.permisos summary { cursor: pointer; font-weight: 600; color: var(--acento); }
</style>
</head>
<body>
<header class="cabecera">
  <div class="etiqueta">Esme App Local · ${escaparHtmlEstricto(artefacto.tipo)} · v${artefacto.version}</div>
  <h1>${tituloEsc}</h1>
  <div class="meta">${descEsc}</div>
</header>
<main>${cuerpo}</main>
<details class="permisos">
  <summary>Permisos declarados y verificados</summary>
  <ul>${permisosTexto}</ul>
</details>
</body>
</html>
`;

  // Invariante final anti-comentario HTML y anti-script en el documento emitido
  if (html.includes("<!--") || html.includes("-->") || /<\s*script\b/i.test(html)) {
    throw new Error("fallo interno de invariante de seguridad al renderizar HTML de app local");
  }
  return html;
}

/** Genera una entrada FreeDesktop `.desktop` segura sin inyección de claves, comandos ni códigos `%`. */
export function generarEntradaDesktopSegura(o: {
  readonly id: string;
  readonly titulo: string;
  readonly descripcion: string;
  readonly rutaHtmlAbs: string;
  readonly sha256Paquete: string;
  readonly visorBinario?: string;
}): string {
  const id = validarIdArtefacto(o.id);
  const nombre = validarCampoDesktopSeguro(o.titulo, "Name");
  const comentario = validarCampoDesktopSeguro(o.descripcion, "Comment");
  const visor = (o.visorBinario ?? "/usr/bin/xdg-open").trim();
  if (!VISORES_PERMITIDOS_DESKTOP.has(visor)) {
    throw new Error(`visor binario no permitido en .desktop (fuera de lista blanca): ${visor}`);
  }
  if (!path.isAbsolute(o.rutaHtmlAbs) || !/^[A-Za-z0-9/._-]+$/.test(o.rutaHtmlAbs) || o.rutaHtmlAbs.includes("..")) {
    throw new Error(`ruta HTML insegura para Exec= en .desktop: ${o.rutaHtmlAbs}`);
  }
  if (!/^[0-9a-f]{64}$/.test(o.sha256Paquete)) {
    throw new Error("sha256Paquete inválido para .desktop");
  }
  return [
    "[Desktop Entry]",
    "Version=1.0",
    "Type=Application",
    `Name=${nombre}`,
    `Comment=${comentario}`,
    `Exec=${visor} ${o.rutaHtmlAbs}`,
    "Terminal=false",
    "NoDisplay=false",
    "Categories=Utility;Esme;",
    `StartupWMClass=esme-app-${id}`,
    `X-Esme-Artifact-Id=${id}`,
    `X-Esme-Artifact-Sha256=${o.sha256Paquete}`,
    "",
  ].join("\n");
}

function estaDentroDe(raizReal: string, destinoReal: string): boolean {
  const rel = path.relative(raizReal, destinoReal);
  return rel !== "" && !rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel);
}

async function escribirAtomicoSeguro(rutaDestino: string, contenido: string): Promise<void> {
  const existente = await lstat(rutaDestino).catch(() => null);
  if (existente?.isSymbolicLink()) {
    throw new Error(`se rechaza sobreescribir un enlace simbólico: ${rutaDestino}`);
  }
  const tmp = `${rutaDestino}.tmp-${process.pid}-${Date.now()}`;
  const fh = await open(tmp, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW, 0o600);
  try {
    await fh.writeFile(contenido, "utf8");
    await fh.sync();
  } finally {
    await fh.close();
  }
  await rename(tmp, rutaDestino);
}

async function leerSinSymlink(ruta: string): Promise<string> {
  const fh = await open(ruta, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size > MAX_BYTES_CONTENIDO_ARTEFACTO * 2) {
      throw new Error(`archivo inválido o sobredimensionado: ${ruta}`);
    }
    return await fh.readFile({ encoding: "utf8" });
  } finally {
    await fh.close();
  }
}

/** Valida estrictamente el contenido de un archivo `.desktop` leído desde disco (anti-RCE en `Exec=`). */
function validarContenidoDesktopEnDisco(contenido: string, idEsperado: string, rutaHtmlEsperada: string): readonly string[] {
  const errores: string[] = [];
  if (/[\x00-\x08\x0b-\x1f\x7f\u0085\u2028\u2029]/.test(contenido)) {
    errores.push("archivo .desktop contiene caracteres de control o separadores de línea Unicode prohibidos");
    return errores;
  }
  const lineas = contenido.split("\n").filter((l) => l.length > 0);
  if (lineas[0] !== "[Desktop Entry]") {
    errores.push("archivo .desktop no comienza con [Desktop Entry]");
  }
  const lineasExec: string[] = [];
  let terminalOk = false;
  let typeOk = false;
  let idOk = false;
  for (let i = 1; i < lineas.length; i++) {
    const l = lineas[i]!;
    if (l.startsWith("[")) {
      errores.push(`sección INI inesperada en .desktop: ${l}`);
      continue;
    }
    const idxEq = l.indexOf("=");
    if (idxEq <= 0) {
      errores.push(`línea malformada en .desktop: ${l.slice(0, 40)}`);
      continue;
    }
    const clave = l.slice(0, idxEq);
    const valor = l.slice(idxEq + 1);
    if (clave === "TryExec" || clave === "Path" || clave === "URL") {
      errores.push(`clave .desktop no permitida: ${clave}`);
    } else if (clave === "Exec") {
      lineasExec.push(valor);
    } else if (clave === "Terminal") {
      terminalOk = valor === "false";
      if (!terminalOk) errores.push(`Terminal debe ser false en .desktop (recibido: ${valor})`);
    } else if (clave === "Type") {
      typeOk = valor === "Application";
      if (!typeOk) errores.push(`Type debe ser Application en .desktop (recibido: ${valor})`);
    } else if (clave === "X-Esme-Artifact-Id") {
      idOk = valor === idEsperado;
      if (!idOk) errores.push(`X-Esme-Artifact-Id no coincide en .desktop`);
    }
  }
  if (lineasExec.length !== 1) {
    errores.push(`archivo .desktop debe contener exactamente una línea Exec= (encontradas ${lineasExec.length})`);
  } else {
    const execVal = lineasExec[0]!;
    const partes = execVal.split(" ");
    if (partes.length !== 2 || !VISORES_PERMITIDOS_DESKTOP.has(partes[0]!) || partes[1] !== rutaHtmlEsperada) {
      errores.push(`línea Exec= en .desktop alterada o fuera de lista blanca: ${execVal.slice(0, 120)}`);
    }
  }
  if (!terminalOk || !typeOk || !idOk) {
    errores.push("faltan claves obligatorias (Type=Application, Terminal=false, X-Esme-Artifact-Id) en .desktop");
  }
  return errores;
}

function descriptorSuministroDesdePartes(p: {
  readonly id: string;
  readonly version: number;
  readonly tipo: TipoArtefacto;
  readonly sha256Contenido: string;
  readonly sha256Html: string;
  readonly sha256Manifest: string;
  readonly sha256Desktop: string;
  readonly permisos: PermisosArtefacto;
}): string {
  return [
    `# Esme Artefacto App Local: ${p.id}`,
    `version: ${p.version}`,
    `tipo: ${p.tipo}`,
    `csp: ${CSP_APP_LOCAL_ARTEFACTO}`,
    `sha256Contenido: ${p.sha256Contenido}`,
    `sha256Html: ${p.sha256Html}`,
    `sha256Manifest: ${p.sha256Manifest}`,
    `sha256Desktop: ${p.sha256Desktop}`,
    `permisos: ${jsonCanonico(p.permisos)}`,
    "",
  ].join("\n");
}

function descriptorSuministroArtefacto(
  artefacto: VersionArtefacto & { readonly id: string },
  html: string,
  manifestPwa: string,
  desktopTexto: string,
): string {
  return descriptorSuministroDesdePartes({
    id: artefacto.id,
    version: artefacto.version,
    tipo: artefacto.tipo,
    sha256Contenido: artefacto.sha256Contenido,
    sha256Html: sha256(html),
    sha256Manifest: sha256(manifestPwa),
    sha256Desktop: sha256(desktopTexto),
    permisos: artefacto.permisos,
  });
}

function calcularSelloAppLocal(base: Omit<SelloAppLocal, "selloSha256">): string {
  return sha256(jsonCanonico(base));
}

/**
 * Empaqueta e instala un artefacto versionado como aplicación local verificada:
 *  - Audita seguridad del artefacto (0 scripts, 0 eval, 0 red externa, 0 XSS/comentarios HTML).
 *  - Verifica que ningún ancestro de `carpetaRaizApps` sea symlink ni ruta sensible/sistema.
 *  - Genera `index.html`, `manifest.webmanifest` y `<id>.desktop` (visor absoluto en lista blanca, 0 inyección).
 *  - Fija y verifica obligatoriamente su huella SHA-256 (incluyendo `.desktop`) mediante `GuardiaSuministro`.
 */
export async function empaquetarArtefactoComoAppLocal(o: OpcionesEmpaquetarAppLocal): Promise<PaqueteAppLocalInstalado> {
  if (!o.guardiaSuministro || !(o.guardiaSuministro instanceof GuardiaSuministro)) {
    throw new Error("empaquetarArtefactoComoAppLocal exige una instancia válida de `guardiaSuministro` (verificación SHA-256 obligatoria)");
  }
  const id = validarIdArtefacto(o.artefacto.id);
  const ahoraIso = o.ahoraIso ?? (() => new Date().toISOString());

  // 1. Auditoría de seguridad, integridad y permisos fail-closed ANTES de tocar disco o GuardiaSuministro
  const permisos = normalizarPermisosArtefacto(o.artefacto.permisos);
  const audit = auditarSeguridadArtefacto(o.artefacto.tipo, o.artefacto.contenido);
  if (!audit.seguro) {
    throw new Error(`empaquetado bloqueado por seguridad en «${id}»: ${audit.motivos.join("; ")}`);
  }
  if (sha256(o.artefacto.contenido) !== o.artefacto.sha256Contenido) {
    throw new Error(`integridad rota en artefacto «${id}»: sha256Contenido no coincide con el contenido`);
  }
  const artefactoValidado: VersionArtefacto & { readonly id: string } = {
    ...o.artefacto,
    id,
    titulo: validarTextoMetadatoSeguro(o.artefacto.titulo, "titulo"),
    descripcion: validarTextoMetadatoSeguro(o.artefacto.descripcion, "descripcion", 400),
    permisos,
  };

  // 2. Validar carpeta raíz y TODOS sus ancestros ANTES de llamar `mkdir` (bloquea symlink-parent y rutas sensibles)
  const raizResuelta = path.resolve(o.carpetaRaizApps);
  if (esRutaRaizProhibida(raizResuelta)) {
    throw new Error(`carpetaRaizApps prohibida: ${raizResuelta}`);
  }
  await verificarSinSymlinksEnAncestros(raizResuelta);
  const carpetaAppPrev = path.join(raizResuelta, id);
  await verificarSinSymlinksEnAncestros(carpetaAppPrev);

  const rutaHtmlPrev = path.join(carpetaAppPrev, "index.html");
  const rutaManifestPrev = path.join(carpetaAppPrev, "manifest.webmanifest");
  const rutaDesktopPrev = path.join(carpetaAppPrev, `${id}.desktop`);
  const rutaSelloPrev = path.join(carpetaAppPrev, "esme-app-sello.json");

  // 3. Construir y validar TODOS los archivos en memoria ANTES de crear directorios o mutar disco
  const html = renderizarHtmlAppLocal(artefactoValidado);
  const shaHtml = sha256(html);
  const manifestObj = {
    name: artefactoValidado.titulo,
    short_name: id,
    description: artefactoValidado.descripcion,
    start_url: "./index.html",
    scope: "./",
    display: "standalone",
    background_color: "#070A10",
    theme_color: "#070A10",
    icons: [],
    esme: {
      id,
      version: artefactoValidado.version,
      tipo: artefactoValidado.tipo,
      csp: CSP_APP_LOCAL_ARTEFACTO,
      permisos,
      sha256Html: shaHtml,
    },
  };
  const manifestPwa = `${JSON.stringify(manifestObj, null, 2)}\n`;
  const shaPaquetePreDesktop = sha256(
    jsonCanonico({ id, version: artefactoValidado.version, sha256Contenido: artefactoValidado.sha256Contenido, shaHtml, shaManifest: sha256(manifestPwa) }),
  );
  const desktopTexto = generarEntradaDesktopSegura({
    id,
    titulo: artefactoValidado.titulo,
    descripcion: artefactoValidado.descripcion,
    rutaHtmlAbs: rutaHtmlPrev,
    sha256Paquete: shaPaquetePreDesktop,
    ...(o.visorBinario ? { visorBinario: o.visorBinario } : {}),
  });

  const descriptorGuardia = descriptorSuministroArtefacto(artefactoValidado, html, manifestPwa, desktopTexto);
  const nombrePinGuardia = `artefacto-app:${id}`;

  // 4. Verificación/Fijación obligatoria en GuardiaSuministro (primero en cuarentena; cubre HTML + manifest + `.desktop`)
  let pinGuardia: PinSkill;
  if (o.exigirAprobacionPrevia) {
    const verifPrev = await o.guardiaSuministro.verificarSkill({
      nombre: nombrePinGuardia,
      contenidoSkillMd: descriptorGuardia,
    });
    if (!verifPrev.permitido) {
      throw new Error(
        `artefacto «${id}» bloqueado por GuardiaSuministro: ${verifPrev.mutaciones.map((m) => m.detalle).join("; ")}`,
      );
    }
    const pinExistente = o.guardiaSuministro.obtenerPinSkill(nombrePinGuardia);
    if (!pinExistente) throw new Error(`pin faltante en GuardiaSuministro para «${nombrePinGuardia}»`);
    pinGuardia = pinExistente;
  } else {
    const guardiaCuarentena = new GuardiaSuministro({ ahoraIso });
    pinGuardia = await guardiaCuarentena.aprobarSkill({
      nombre: nombrePinGuardia,
      contenidoSkillMd: descriptorGuardia,
    });
    const verifCuar = await guardiaCuarentena.verificarSkill({
      nombre: nombrePinGuardia,
      contenidoSkillMd: descriptorGuardia,
    });
    if (!verifCuar.permitido) {
      throw new Error(`verificación en cuarentena de GuardiaSuministro falló para «${id}»`);
    }
  }

  // 5. Crear directorios verificando ausencia de symlinks antes y después, y escribir paquete atómicamente
  await mkdir(raizResuelta, { recursive: true, mode: 0o700 });
  await verificarSinSymlinksEnAncestros(raizResuelta);
  const raizReal = await realpath(raizResuelta);
  if (raizReal !== raizResuelta || esRutaRaizProhibida(raizReal)) {
    throw new Error(`carpetaRaizApps real inválida o redirigida: ${raizReal}`);
  }

  const carpetaApp = path.join(raizReal, id);
  const lstAppPrev = await lstat(carpetaApp).catch(() => null);
  if (lstAppPrev?.isSymbolicLink()) {
    throw new Error(`la carpeta destino de la app es un enlace simbólico: ${carpetaApp}`);
  }
  await mkdir(carpetaApp, { recursive: true, mode: 0o700 });
  await verificarSinSymlinksEnAncestros(carpetaApp);
  const carpetaAppReal = await realpath(carpetaApp);
  if (carpetaAppReal !== carpetaAppPrev || !estaDentroDe(raizReal, carpetaAppReal)) {
    throw new Error(`la carpeta de instalación escapa de carpetaRaizApps: ${carpetaAppReal}`);
  }

  await escribirAtomicoSeguro(rutaHtmlPrev, html);
  await escribirAtomicoSeguro(rutaManifestPrev, manifestPwa);
  await escribirAtomicoSeguro(rutaDesktopPrev, desktopTexto);

  const archivosSha256: Record<string, string> = {
    "index.html": sha256(html),
    "manifest.webmanifest": sha256(manifestPwa),
    [`${id}.desktop`]: sha256(desktopTexto),
  };

  // Fijar en el GuardiaSuministro del llamador solo tras validar y escribir todo limpio
  if (!o.exigirAprobacionPrevia) {
    pinGuardia = await o.guardiaSuministro.aprobarSkill({
      nombre: nombrePinGuardia,
      contenidoSkillMd: descriptorGuardia,
    });
  }

  const baseSello: Omit<SelloAppLocal, "selloSha256"> = {
    version: 1,
    id,
    versionArtefacto: artefactoValidado.version,
    tipo: artefactoValidado.tipo,
    empaquetadoEn: ahoraIso(),
    csp: CSP_APP_LOCAL_ARTEFACTO,
    permisos,
    sha256ContenidoArtefacto: artefactoValidado.sha256Contenido,
    nombrePinGuardia,
    sha256Guardia: pinGuardia.sha256Global,
    archivosSha256,
  };
  const sello: SelloAppLocal = {
    ...baseSello,
    selloSha256: calcularSelloAppLocal(baseSello),
  };
  await escribirAtomicoSeguro(rutaSelloPrev, `${JSON.stringify(sello, null, 2)}\n`);

  return {
    id,
    versionArtefacto: artefactoValidado.version,
    carpetaRaizApps: raizReal,
    carpetaApp: carpetaAppReal,
    rutaHtml: rutaHtmlPrev,
    rutaManifestPwa: rutaManifestPrev,
    rutaDesktop: rutaDesktopPrev,
    rutaSello: rutaSelloPrev,
    csp: CSP_APP_LOCAL_ARTEFACTO,
    permisos,
    pinGuardia,
    sello,
  };
}

/** Verifica integridad SHA-256 en disco de una app local instalada (anti-tampering, anti-symlink ancestro, `.desktop` + `GuardiaSuministro`). */
export async function verificarAppLocalInstalada(
  carpetaApp: string,
  guardiaSuministro?: GuardiaSuministro,
): Promise<ResultadoVerificacionAppLocal> {
  const errores: string[] = [];
  const carpetaResuelta = path.resolve(carpetaApp);
  try {
    await verificarSinSymlinksEnAncestros(carpetaResuelta);
  } catch (err) {
    return { valida: false, errores: [(err as Error).message] };
  }
  const lst = await lstat(carpetaResuelta).catch(() => null);
  if (!lst || lst.isSymbolicLink() || !lst.isDirectory()) {
    return { valida: false, errores: ["la carpeta de la app instalada no existe o es un enlace simbólico"] };
  }
  const rutaSello = path.join(carpetaResuelta, "esme-app-sello.json");
  let sello: SelloAppLocal;
  try {
    const raw = JSON.parse(await leerSinSymlink(rutaSello)) as unknown;
    auditarSinPrototipo(raw);
    sello = raw as SelloAppLocal;
  } catch (err) {
    return { valida: false, errores: [`no se pudo leer esme-app-sello.json: ${(err as Error).message}`] };
  }

  let idValido = "";
  try {
    idValido = validarIdArtefacto(sello.id);
  } catch (err) {
    errores.push((err as Error).message);
  }

  const { selloSha256, ...resto } = sello;
  if (calcularSelloAppLocal(resto) !== selloSha256) {
    errores.push("el sello SHA-256 de esme-app-sello.json fue alterado");
  }
  if (sello.csp !== CSP_APP_LOCAL_ARTEFACTO) {
    errores.push("la CSP declarada en el sello no coincide con CSP_APP_LOCAL_ARTEFACTO");
  }

  const archivosRequeridos = idValido ? [`${idValido}.desktop`, "index.html", "manifest.webmanifest"].sort(cmpUtf16) : [];
  const clavesSello = Object.keys(sello.archivosSha256 ?? {}).sort(cmpUtf16);
  if (idValido && jsonCanonico(clavesSello) !== jsonCanonico(archivosRequeridos)) {
    errores.push(`lista de archivos en el sello alterada o con rutas no permitidas: ${clavesSello.join(", ")}`);
  }

  const entradas = (await readdir(carpetaResuelta)).sort(cmpUtf16);
  const esperados = new Set([...archivosRequeridos, "esme-app-sello.json"]);
  for (const nombre of entradas) {
    if (!esperados.has(nombre)) {
      errores.push(`archivo no autorizado presente en el paquete instalado: ${nombre}`);
    }
  }

  const contenidosLeidos: Record<string, string> = {};
  for (const nombre of archivosRequeridos) {
    const hashEsperado = sello.archivosSha256?.[nombre];
    const abs = path.join(carpetaResuelta, nombre);
    try {
      const contenido = await leerSinSymlink(abs);
      contenidosLeidos[nombre] = contenido;
      if (!hashEsperado || sha256(contenido) !== hashEsperado) {
        errores.push(`archivo mutado tras instalación: ${nombre}`);
      }
    } catch (err) {
      errores.push(`archivo faltante o symlink en paquete instalado (${nombre}): ${(err as Error).message}`);
    }
  }

  const htmlDisco = contenidosLeidos["index.html"];
  if (htmlDisco !== undefined) {
    if (!htmlDisco.includes(CSP_APP_LOCAL_ARTEFACTO) || htmlDisco.includes("<!--") || /<\s*script\b/i.test(htmlDisco)) {
      errores.push("index.html incumple las invariantes de CSP/anti-XSS/anti-comentario HTML");
    }
  }

  const desktopNombre = idValido ? `${idValido}.desktop` : "";
  const desktopDisco = desktopNombre ? contenidosLeidos[desktopNombre] : undefined;
  if (desktopDisco !== undefined && idValido) {
    const errsDesktop = validarContenidoDesktopEnDisco(desktopDisco, idValido, path.join(carpetaResuelta, "index.html"));
    errores.push(...errsDesktop);
  }

  if (
    guardiaSuministro &&
    htmlDisco !== undefined &&
    contenidosLeidos["manifest.webmanifest"] !== undefined &&
    desktopDisco !== undefined &&
    idValido
  ) {
    const descriptorDisco = descriptorSuministroDesdePartes({
      id: idValido,
      version: sello.versionArtefacto,
      tipo: sello.tipo,
      sha256Contenido: sello.sha256ContenidoArtefacto,
      sha256Html: sha256(htmlDisco),
      sha256Manifest: sha256(contenidosLeidos["manifest.webmanifest"]!),
      sha256Desktop: sha256(desktopDisco),
      permisos: sello.permisos,
    });
    const verifGuardia = await guardiaSuministro.verificarSkill({
      nombre: sello.nombrePinGuardia,
      contenidoSkillMd: descriptorDisco,
    });
    if (!verifGuardia.permitido || verifGuardia.huellaActual !== sello.sha256Guardia || verifGuardia.huellaEsperada !== sello.sha256Guardia) {
      errores.push(
        `verificación criptográfica en GuardiaSuministro falló para «${sello.nombrePinGuardia}» (posible alteración o re-empaquetado no autorizado)`,
      );
    }
  }

  return { valida: errores.length === 0, errores, sello };
}

/** Desinstala limpiamente una app local verificando ausencia de symlinks en ancestros y dejando 0 residuos. */
export async function desinstalarAppLocal(paquete: {
  readonly id: string;
  readonly carpetaRaizApps: string;
  readonly carpetaApp: string;
}): Promise<{ readonly desinstalada: boolean; readonly archivosEliminados: number }> {
  const id = validarIdArtefacto(paquete.id);
  const raizResuelta = path.resolve(paquete.carpetaRaizApps);
  if (esRutaRaizProhibida(raizResuelta)) {
    throw new Error(`carpetaRaizApps prohibida para desinstalación: ${raizResuelta}`);
  }
  await verificarSinSymlinksEnAncestros(raizResuelta);
  const objetivoEsperado = path.join(raizResuelta, id);
  await verificarSinSymlinksEnAncestros(objetivoEsperado);

  const lstRaiz = await lstat(raizResuelta).catch(() => null);
  if (!lstRaiz || lstRaiz.isSymbolicLink() || !lstRaiz.isDirectory()) {
    throw new Error(`carpetaRaizApps inválida o symlink: ${raizResuelta}`);
  }
  const raizReal = await realpath(raizResuelta);
  if (raizReal !== raizResuelta || esRutaRaizProhibida(raizReal)) {
    throw new Error(`carpetaRaizApps real inválida o redirigida: ${raizReal}`);
  }

  const lst = await lstat(objetivoEsperado).catch(() => null);
  if (!lst) return { desinstalada: true, archivosEliminados: 0 };
  if (lst.isSymbolicLink() || !lst.isDirectory()) {
    throw new Error(`se rechaza desinstalar ruta no regular o symlink: ${objetivoEsperado}`);
  }
  const realObj = await realpath(objetivoEsperado);
  if (realObj !== objetivoEsperado || realObj !== path.resolve(paquete.carpetaApp) || !estaDentroDe(raizReal, realObj)) {
    throw new Error(`la ruta de desinstalación escapa de carpetaRaizApps o no coincide: ${realObj}`);
  }

  const entradas = await readdir(realObj);
  await rm(realObj, { recursive: true, force: true });
  const aunExiste = await stat(realObj).then(() => true, () => false);
  if (aunExiste) {
    throw new Error(`quedaron residuos tras desinstalar la app local «${id}»`);
  }
  return { desinstalada: true, archivosEliminados: entradas.length };
}

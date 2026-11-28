// Diario JSONL append-only con encadenamiento SHA-256 y cursores `after` para flotas reanudables.
// Patrón de cursor `after` inspirado en OpenCode (MIT), endurecido con apertura `O_NOFOLLOW`,
// permisos `0600`, redacción preventiva de secretos y cadena de integridad SHA-256.
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { jsonCanonico } from "../dirigir/recibo.js";

export type TipoEventoFlota =
  | "flota.iniciada"
  | "flota.pausada-presupuesto"
  | "flota.reanudada"
  | "flota.completada"
  | "flota.fallida"
  | "nodo.listo"
  | "nodo.iniciado"
  | "nodo.completado"
  | "nodo.fallido"
  | "nodo.omitido"
  | "arena.candidato.iniciado"
  | "arena.candidato.completado"
  | "arena.ganador"
  | "fusion.evaluada";

export type EventoDiarioFlota = {
  readonly seq: number;
  readonly ts: string;
  readonly flotaId: string;
  readonly tipo: TipoEventoFlota;
  readonly nodoId?: string;
  readonly datos: Readonly<Record<string, unknown>>;
  readonly sha256Prev: string;
  readonly sha256: string;
};

export type EntradaEventoFlota = {
  readonly flotaId: string;
  readonly tipo: TipoEventoFlota;
  readonly nodoId?: string;
  readonly datos?: Readonly<Record<string, unknown>>;
};

export type OpcionesLecturaDiario = {
  /** Devuelve únicamente eventos con `seq > after` (por defecto `0`: desde el inicio). */
  readonly after?: number;
  /** Máximo de eventos a devolver (por defecto todos). */
  readonly limite?: number;
  /** Filtra eventos de una flota específica. */
  readonly flotaId?: string;
};

export type ResultadoLecturaDiario = {
  readonly eventos: readonly EventoDiarioFlota[];
  readonly ultimoSeq: number;
  readonly hayMas: boolean;
};

export type EstadoNodoDiario = {
  readonly estado: "iniciado" | "completado" | "fallido";
  readonly resultado?: unknown;
  readonly verificado?: boolean;
  readonly error?: string;
  readonly costeUSD?: number;
  readonly duracionMs?: number;
  readonly seq: number;
};

export class ErrorDiarioFlota extends Error {
  constructor(
    mensaje: string,
    readonly codigo:
      | "SYMLINK_RECHAZADO"
      | "PERMISOS_INSEGUROS"
      | "INTEGRIDAD_ROTA"
      | "PARAMETRO_INVALIDO",
  ) {
    super(mensaje);
    this.name = "ErrorDiarioFlota";
  }
}

const HASH_GENESIS = "0".repeat(64);
const MAX_LINEA_BYTES = 2 * 1024 * 1024;
const MAX_DIARIO_BYTES = 32 * 1024 * 1024;

const RE_CLAVE_SENSIBLE =
  /(?:^|[_.-])(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret|password|passwd|pwd|credential|credentials|private[_-]?key|authorization|cookie|bearer|token|key)(?:$|[_.-])|(?:apiKey|accessToken|refreshToken|authToken|clientSecret|privateKey|secretKey|passWord)/i;

const PATRONES_SECRETO: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi,
  /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]{1,128}):([^/\s@]{1,256})@/gi,
  /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|AKIA[0-9A-Z]{16})\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /(["'])([^"'\n\\]{0,64}(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|APIKEY)[^"'\n\\]{0,32})\1\s*:\s*(["'])((?:\\.|(?!\3)[^\\]){2,})\3/gi,
  /\b([A-Za-z0-9_-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)[A-Za-z0-9_-]*)\s*([:=])\s*([^\s"'`,}\]]{4,})/gi,
];

/** Redacta posibles secretos antes de persistir eventos en el diario JSONL. */
export function redactarSecretosTexto(texto: string): string {
  let out = texto;
  out = out.replace(PATRONES_SECRETO[0]!, "[REDACTADO_PEM]");
  out = out.replace(PATRONES_SECRETO[1]!, "[REDACTADO_AUTH]");
  out = out.replace(PATRONES_SECRETO[2]!, "$1[REDACTADO]@");
  out = out.replace(PATRONES_SECRETO[3]!, "[REDACTADO_TOKEN]");
  out = out.replace(PATRONES_SECRETO[4]!, "[REDACTADO_JWT]");
  out = out.replace(PATRONES_SECRETO[5]!, "$1$2$1:$3[REDACTADO]$3");
  out = out.replace(PATRONES_SECRETO[6]!, "$1$2[REDACTADO]");
  return out;
}

function redactarValorSensible(valor: unknown, profundidad = 0, enPila = new WeakSet<object>()): unknown {
  if (profundidad > 12) return "[PROFUNDIDAD_MAX]";
  if (valor === null || valor === undefined) return valor;
  if (typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean") return "[REDACTADO]";
  if (Array.isArray(valor)) {
    if (enPila.has(valor)) return "[CICLO]";
    enPila.add(valor);
    try {
      return valor.map((v) => redactarValorSensible(v, profundidad + 1, enPila));
    } finally {
      enPila.delete(valor);
    }
  }
  if (typeof valor === "object") {
    if (enPila.has(valor)) return "[CICLO]";
    enPila.add(valor);
    try {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(valor as Record<string, unknown>)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        const claveSegura = redactarSecretosTexto(k);
        out[claveSegura] = redactarValorSensible((valor as Record<string, unknown>)[k], profundidad + 1, enPila);
      }
      return out;
    } finally {
      enPila.delete(valor);
    }
  }
  return "[REDACTADO]";
}

function tieneClaveProhibida(valor: unknown, profundidad = 0): boolean {
  if (profundidad > 16 || valor === null || typeof valor !== "object") return false;
  if (Array.isArray(valor)) return valor.some((v) => tieneClaveProhibida(v, profundidad + 1));
  const obj = valor as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") return true;
    if (tieneClaveProhibida(obj[k], profundidad + 1)) return true;
  }
  return false;
}

function sanitizarValor(valor: unknown, profundidad = 0, enPila = new WeakSet<object>()): unknown {
  if (profundidad > 12) return "[PROFUNDIDAD_MAX]";
  if (typeof valor === "string") return redactarSecretosTexto(valor);
  if (valor === null || typeof valor === "boolean") return valor;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (Array.isArray(valor)) {
    if (enPila.has(valor)) return "[CICLO]";
    enPila.add(valor);
    try {
      return valor.map((v) => sanitizarValor(v, profundidad + 1, enPila));
    } finally {
      enPila.delete(valor);
    }
  }
  if (typeof valor === "object") {
    if (enPila.has(valor)) return "[CICLO]";
    enPila.add(valor);
    try {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(valor as Record<string, unknown>)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
        const v = (valor as Record<string, unknown>)[k];
        if (v === undefined) continue;
        const claveSegura = redactarSecretosTexto(k);
        if (RE_CLAVE_SENSIBLE.test(k) || claveSegura !== k) {
          out[claveSegura] = redactarValorSensible(v, profundidad + 1, enPila);
        } else {
          out[claveSegura] = sanitizarValor(v, profundidad + 1, enPila);
        }
      }
      return out;
    } finally {
      enPila.delete(valor);
    }
  }
  return redactarSecretosTexto(String(valor));
}

const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

function calcularHashEvento(sinSha: Omit<EventoDiarioFlota, "sha256">): string {
  return sha256Hex(jsonCanonico(sinSha));
}

function verificarAncestrosSinSymlink(rutaAbs: string): void {
  const parsed = path.parse(rutaAbs);
  const partes = rutaAbs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let actual = parsed.root;
  for (const parte of partes) {
    actual = path.join(actual, parte);
    try {
      const st = lstatSync(actual);
      if (st.isSymbolicLink()) {
        throw new ErrorDiarioFlota(
          `El diario rechaza rutas con enlaces simbólicos: ${actual}`,
          "SYMLINK_RECHAZADO",
        );
      }
    } catch (e) {
      if (e instanceof ErrorDiarioFlota) throw e;
      if ((e as NodeJS.ErrnoException).code === "ENOENT") break;
      throw e;
    }
  }
}

function validarMetadatosFd(fd: number, ruta: string): void {
  const st = fstatSync(fd);
  if (!st.isFile()) {
    throw new ErrorDiarioFlota(`El diario debe ser un fichero regular: ${ruta}`, "SYMLINK_RECHAZADO");
  }
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    throw new ErrorDiarioFlota(`Propietario del diario no coincide con el proceso actual: ${ruta}`, "PERMISOS_INSEGUROS");
  }
  if ((st.mode & 0o022) !== 0) {
    throw new ErrorDiarioFlota(
      `Permisos inseguros en diario (${(st.mode & 0o777).toString(8)}): no se permite escritura para grupo u otros`,
      "PERMISOS_INSEGUROS",
    );
  }
  if (st.size > MAX_DIARIO_BYTES) {
    throw new ErrorDiarioFlota(
      `El diario excede el límite seguro de tamaño (${st.size} > ${MAX_DIARIO_BYTES} bytes): ${ruta}`,
      "INTEGRIDAD_ROTA",
    );
  }
}

/**
 * Diario JSONL append-only con integridad encadenada SHA-256 y cursores `after`.
 * Permite reanudar flotas/DAGs tras un corte o pausa de presupuesto sin repetir nodos completados.
 */
export class DiarioFlota {
  private readonly ruta: string;
  private readonly eventos: EventoDiarioFlota[] = [];
  private ultimoHash = HASH_GENESIS;
  private colaEscritura: Promise<void> = Promise.resolve();

  private constructor(rutaAbs: string, iniciales: readonly EventoDiarioFlota[]) {
    this.ruta = rutaAbs;
    for (const ev of iniciales) {
      this.eventos.push(ev);
      this.ultimoHash = ev.sha256;
    }
  }

  /** Abre (o crea perezosamente al escribir) un diario JSONL verificando toda la cadena SHA-256 existente. */
  static abrir(ruta: string): DiarioFlota {
    if (!ruta || ruta.includes("\u0000")) {
      throw new ErrorDiarioFlota("La ruta del diario no puede estar vacía ni contener bytes NUL.", "PARAMETRO_INVALIDO");
    }
    const rutaAbs = path.resolve(ruta);
    verificarAncestrosSinSymlink(rutaAbs);

    let fd: number;
    try {
      fd = openSync(rutaAbs, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return new DiarioFlota(rutaAbs, []);
      if (code === "ELOOP") {
        throw new ErrorDiarioFlota(`El diario no puede ser un enlace simbólico: ${rutaAbs}`, "SYMLINK_RECHAZADO");
      }
      throw e;
    }

    let contenido: string;
    try {
      validarMetadatosFd(fd, rutaAbs);
      contenido = readFileSync(fd, "utf8");
    } finally {
      closeSync(fd);
    }

    const iniciales: EventoDiarioFlota[] = [];
    let hashPrevEsperado = HASH_GENESIS;
    let seqEsperado = 1;
    const lineas = contenido.split("\n");
    for (let idx = 0; idx < lineas.length; idx++) {
      const linea = lineas[idx]!;
      if (linea === "" && idx === lineas.length - 1) continue;
      if (Buffer.byteLength(linea, "utf8") > MAX_LINEA_BYTES) {
        throw new ErrorDiarioFlota(`Línea ${idx + 1} excede el tamaño máximo permitido.`, "INTEGRIDAD_ROTA");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(linea);
      } catch (e) {
        throw new ErrorDiarioFlota(`JSON corrupto en línea ${idx + 1}: ${(e as Error).message}`, "INTEGRIDAD_ROTA");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || tieneClaveProhibida(parsed)) {
        throw new ErrorDiarioFlota(`Registro inválido o con claves prohibidas en línea ${idx + 1}.`, "INTEGRIDAD_ROTA");
      }
      const ev = parsed as Record<string, unknown>;
      if (
        ev["seq"] !== seqEsperado ||
        typeof ev["ts"] !== "string" ||
        typeof ev["flotaId"] !== "string" ||
        typeof ev["tipo"] !== "string" ||
        typeof ev["sha256Prev"] !== "string" ||
        typeof ev["sha256"] !== "string" ||
        !ev["datos"] ||
        typeof ev["datos"] !== "object" ||
        Array.isArray(ev["datos"])
      ) {
        throw new ErrorDiarioFlota(`Estructura o secuencia inválida en línea ${idx + 1} (esperado seq=${seqEsperado}).`, "INTEGRIDAD_ROTA");
      }
      if (ev["sha256Prev"] !== hashPrevEsperado) {
        throw new ErrorDiarioFlota(`Cadena SHA-256 rota en línea ${idx + 1} (sha256Prev no coincide).`, "INTEGRIDAD_ROTA");
      }
      const sinSha: Omit<EventoDiarioFlota, "sha256"> = {
        seq: ev["seq"] as number,
        ts: ev["ts"] as string,
        flotaId: ev["flotaId"] as string,
        tipo: ev["tipo"] as TipoEventoFlota,
        ...(typeof ev["nodoId"] === "string" ? { nodoId: ev["nodoId"] } : {}),
        datos: ev["datos"] as Readonly<Record<string, unknown>>,
        sha256Prev: ev["sha256Prev"] as string,
      };
      const esperado = calcularHashEvento(sinSha);
      if (ev["sha256"] !== esperado) {
        throw new ErrorDiarioFlota(`Firma SHA-256 alterada en línea ${idx + 1}.`, "INTEGRIDAD_ROTA");
      }
      const eventoValido: EventoDiarioFlota = { ...sinSha, sha256: esperado };
      iniciales.push(eventoValido);
      hashPrevEsperado = esperado;
      seqEsperado++;
    }

    return new DiarioFlota(rutaAbs, iniciales);
  }

  get rutaArchivo(): string {
    return this.ruta;
  }

  ultimoSeq(): number {
    return this.eventos.length;
  }

  /** Anexa de forma serializada, duradera (`fsync`) y segura (`O_NOFOLLOW`, `0600`) un evento al diario. */
  anexar(entrada: EntradaEventoFlota): Promise<EventoDiarioFlota> {
    if (!entrada.flotaId || typeof entrada.flotaId !== "string") {
      return Promise.reject(new ErrorDiarioFlota("flotaId obligatorio en evento del diario.", "PARAMETRO_INVALIDO"));
    }
    const tarea = this.colaEscritura.then(() => {
      verificarAncestrosSinSymlink(this.ruta);
      mkdirSync(path.dirname(this.ruta), { recursive: true, mode: 0o700 });
      verificarAncestrosSinSymlink(this.ruta);

      const seq = this.eventos.length + 1;
      const datosSanitizados = sanitizarValor(entrada.datos ?? {}) as Readonly<Record<string, unknown>>;
      const sinSha: Omit<EventoDiarioFlota, "sha256"> = {
        seq,
        ts: new Date().toISOString(),
        flotaId: entrada.flotaId,
        tipo: entrada.tipo,
        ...(entrada.nodoId !== undefined ? { nodoId: entrada.nodoId } : {}),
        datos: datosSanitizados,
        sha256Prev: this.ultimoHash,
      };
      const sha256 = calcularHashEvento(sinSha);
      const evento: EventoDiarioFlota = { ...sinSha, sha256 };
      const linea = `${jsonCanonico(evento)}\n`;

      const fd = openSync(
        this.ruta,
        constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
        0o600,
      );
      try {
        validarMetadatosFd(fd, this.ruta);
        writeSync(fd, linea, null, "utf8");
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }

      this.eventos.push(evento);
      this.ultimoHash = sha256;
      return evento;
    });
    this.colaEscritura = tarea.then(() => undefined, () => undefined);
    return tarea;
  }

  /** Lectura incremental con cursor `after` (`seq > after`) y paginación opcional `limite`. */
  leer(opciones: OpcionesLecturaDiario = {}): ResultadoLecturaDiario {
    const after = opciones.after ?? 0;
    if (!Number.isInteger(after) || after < 0) {
      throw new ErrorDiarioFlota(`after debe ser un entero >= 0 (recibido: ${String(after)}).`, "PARAMETRO_INVALIDO");
    }
    const limite = opciones.limite;
    if (limite !== undefined && (!Number.isInteger(limite) || limite <= 0)) {
      throw new ErrorDiarioFlota(`limite debe ser un entero > 0 (recibido: ${String(limite)}).`, "PARAMETRO_INVALIDO");
    }
    const filtrados = this.eventos.filter(
      (ev) => ev.seq > after && (opciones.flotaId === undefined || ev.flotaId === opciones.flotaId),
    );
    const recorte = limite !== undefined ? filtrados.slice(0, limite) : filtrados;
    const hayMas = limite !== undefined && filtrados.length > limite;
    const ultimoSeq = recorte.length > 0 ? recorte.at(-1)!.seq : after;
    return { eventos: recorte, ultimoSeq, hayMas };
  }

  /** Reconstruye el último estado conocido de cada nodo de una flota para reanudación exacta. */
  estadoNodos(flotaId: string): Map<string, EstadoNodoDiario> {
    const mapa = new Map<string, EstadoNodoDiario>();
    for (const ev of this.eventos) {
      if (ev.flotaId !== flotaId || !ev.nodoId) continue;
      if (ev.tipo === "nodo.iniciado") {
        mapa.set(ev.nodoId, { estado: "iniciado", seq: ev.seq });
      } else if (ev.tipo === "nodo.completado") {
        const coste = typeof ev.datos["costeUSD"] === "number" ? ev.datos["costeUSD"] : undefined;
        const dur = typeof ev.datos["duracionMs"] === "number" ? ev.datos["duracionMs"] : undefined;
        const verificado = typeof ev.datos["verificado"] === "boolean" ? ev.datos["verificado"] : undefined;
        mapa.set(ev.nodoId, {
          estado: "completado",
          resultado: ev.datos["resultado"],
          ...(verificado !== undefined ? { verificado } : {}),
          ...(coste !== undefined ? { costeUSD: coste } : {}),
          ...(dur !== undefined ? { duracionMs: dur } : {}),
          seq: ev.seq,
        });
      } else if (ev.tipo === "nodo.fallido") {
        const coste = typeof ev.datos["costeUSD"] === "number" ? ev.datos["costeUSD"] : undefined;
        const dur = typeof ev.datos["duracionMs"] === "number" ? ev.datos["duracionMs"] : undefined;
        mapa.set(ev.nodoId, {
          estado: "fallido",
          error: typeof ev.datos["error"] === "string" ? ev.datos["error"] : "fallo desconocido",
          ...(coste !== undefined ? { costeUSD: coste } : {}),
          ...(dur !== undefined ? { duracionMs: dur } : {}),
          seq: ev.seq,
        });
      }
    }
    return mapa;
  }

  /** Recupera la huella del grafo registrada al iniciar `flotaId`, si existe. */
  huellaGrafoRegistrada(flotaId: string): string | undefined {
    for (const ev of this.eventos) {
      if (ev.flotaId === flotaId && ev.tipo === "flota.iniciada" && typeof ev.datos["huellaGrafo"] === "string") {
        return ev.datos["huellaGrafo"];
      }
    }
    return undefined;
  }
}
